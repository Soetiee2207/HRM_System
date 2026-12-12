import ExcelJS from 'exceljs';
import { PrismaClient } from '@prisma/client';
import {
  buildDefaultCarryOverExpiry,
  computeYearsOfService,
} from './leaveBalance.util';
import { formatYMD, getTodayVN, parseYMD } from './week2027.util';

export interface ParsedPhepNamRow {
  excelRow: number;
  fullName: string;
  employeeCode: string;
  position: string;
  deptCode: string;
  rawDeptCode: string;
  contractDateYMD: string | null;
  annualEntitlement: number;
  carryOverDays: number;
}

export interface ParsedPhepNamWorkbook {
  sheetName: string;
  totalDataRows: number;
  skippedCaddiesCount: number;
  rows: ParsedPhepNamRow[];
}

export interface ImportPlannedAction {
  action: 'UPDATE' | 'CREATE' | 'SKIP_MISSING_CODE';
  excelRow: number;
  employeeId: string | null;
  oldEmployeeCode: string | null;
  newEmployeeCode: string;
  fullName: string;
  deptCode: string;
  departmentId: string | null;
  position: string;
  nextPosition: string;
  contractDateYMD: string | null;
  yearsOfService: number | null;
  seniorityDays: number | null;
  annualEntitlement: number;
  carryOverDays: number;
}

export interface PhepNamImportPlan {
  sheetName: string;
  primaryYear: number;
  syncYears: number[];
  totalDataRows: number;
  acceptedRowsCount: number;
  skippedCaddiesCount: number;
  updateCount: number;
  createCount: number;
  skippedMissingCodeCount: number;
  duplicateCodesInFile: string[];
  unknownDepts: Array<{ excelRow: number; rawDeptCode: string; fullName: string }>;
  missingCodeRows: Array<{ excelRow: number; fullName: string; deptCode: string; matchedOldCode: string | null }>;
  missingContractDateRows: Array<{ excelRow: number; employeeCode: string; fullName: string; deptCode: string }>;
  dbOnlyEmployees: Array<{ employeeId: string; employeeCode: string; fullName: string; deptCode: string }>;
  actions: ImportPlannedAction[];
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function normalizeDeptCode(raw: string): string {
  return raw
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^BP\.\s*/i, 'BP.');
}

export function normalizePersonName(raw: string): string {
  return raw.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
}

export function isCaddieDepartment(normalizedDeptCode: string): boolean {
  return normalizedDeptCode.toUpperCase() === 'BP.CADDIE';
}

export function isCaddieManagerPosition(rawPosition: string): boolean {
  const pos = rawPosition.replace(/\s+/g, ' ').trim().toUpperCase();
  return (
    pos === 'TBP' ||
    pos === 'PBP' ||
    pos === 'TỔ TRƯỞNG' ||
    pos === 'TỔ PHÓ' ||
    pos === 'TRƯỞNG BỘ PHẬN' ||
    pos === 'PHÓ BỘ PHẬN'
  );
}

function getExcelCellString(cell: ExcelJS.Cell): string {
  const val = cell.value;
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return val.replace(/\s+/g, ' ').trim();
  if (typeof val === 'number') return String(val);
  if (val instanceof Date) return formatYMD(val);
  if (typeof val === 'object') {
    if ('result' in val && val.result !== undefined && val.result !== null) {
      if (val.result instanceof Date) return formatYMD(val.result);
      return String(val.result).replace(/\s+/g, ' ').trim();
    }
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText.map((r) => r.text).join('').replace(/\s+/g, ' ').trim();
    }
    if ('text' in val && typeof val.text === 'string') {
      return val.text.replace(/\s+/g, ' ').trim();
    }
    return '';
  }
  return String(val).replace(/\s+/g, ' ').trim();
}

function getExcelCellNumber(cell: ExcelJS.Cell): number | null {
  const val = cell.value;
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (typeof val === 'object' && 'result' in val && typeof val.result === 'number') {
    return Number.isFinite(val.result) ? val.result : null;
  }
  const str = getExcelCellString(cell);
  if (!str) return null;
  const n = Number(str);
  return Number.isFinite(n) ? n : null;
}

function isValidYMD(year: number, month: number, day: number): boolean {
  if (year < 1980 || year > 2035 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

export function parsePhepNamFullWorkbook(wb: ExcelJS.Workbook): ParsedPhepNamWorkbook {
  const sheet = wb.getWorksheet('FULL') || wb.worksheets[0];
  if (!sheet) {
    throw new Error('Không tìm thấy sheet FULL trong file Excel.');
  }

  const rows: ParsedPhepNamRow[] = [];
  let totalDataRows = 0;
  let skippedCaddiesCount = 0;

  for (let r = 6; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    const fullName = getExcelCellString(row.getCell(3)); // Cột C: HỌ VÀ TÊN
    const employeeCode = getExcelCellString(row.getCell(4)).toUpperCase(); // Cột D: MÃ NV
    const position = getExcelCellString(row.getCell(5)) || 'Nhân viên'; // Cột E: CHỨC DANH
    const rawDeptCode = getExcelCellString(row.getCell(6)); // Cột F: BỘ PHẬN

    if (!fullName && !employeeCode) continue;
    const upperName = fullName.toUpperCase();
    if (upperName.includes('HỌ') && upperName.includes('TÊN')) continue;

    totalDataRows += 1;
    const deptCode = normalizeDeptCode(rawDeptCode);

    // Quy tắc riêng BP.Caddie: chỉ giữ lại 2 quản lý (Tổ trưởng/TBP & Tổ phó/PBP)
    if (isCaddieDepartment(deptCode) && !isCaddieManagerPosition(position)) {
      skippedCaddiesCount += 1;
      continue;
    }

    // Đọc Ngày ký HĐLĐ từ cột G/H/I (ngày/tháng/năm) hoặc fallback cột J
    let contractDateYMD: string | null = null;
    const dNum = getExcelCellNumber(row.getCell(7));
    const mNum = getExcelCellNumber(row.getCell(8));
    const yNum = getExcelCellNumber(row.getCell(9));
    if (dNum !== null && mNum !== null && yNum !== null) {
      const dd = Math.trunc(dNum);
      const mm = Math.trunc(mNum);
      const yy = Math.trunc(yNum);
      if (isValidYMD(yy, mm, dd)) {
        contractDateYMD = `${yy}-${pad2(mm)}-${pad2(dd)}`;
      }
    }
    if (!contractDateYMD) {
      const jStr = getExcelCellString(row.getCell(10));
      if (/^\d{4}-\d{2}-\d{2}/.test(jStr)) {
        const ymd = jStr.slice(0, 10);
        const [yy, mm, dd] = ymd.split('-').map(Number);
        if (isValidYMD(yy, mm, dd)) {
          contractDateYMD = ymd;
        }
      }
    }

    const rawAnnual = getExcelCellNumber(row.getCell(12)); // Cột L: PHÉP NĂM
    const rawCarry = getExcelCellNumber(row.getCell(14)); // Cột N: PHÉP TỒN
    const annualEntitlement =
      rawAnnual !== null ? Math.max(0, Math.min(30, rawAnnual)) : 12;
    const carryOverDays =
      rawCarry !== null ? Math.max(0, Math.min(2, Math.round(rawCarry * 2) / 2)) : 0;

    rows.push({
      excelRow: r,
      fullName,
      employeeCode,
      position,
      deptCode,
      rawDeptCode,
      contractDateYMD,
      annualEntitlement,
      carryOverDays,
    });
  }

  return {
    sheetName: sheet.name,
    totalDataRows,
    skippedCaddiesCount,
    rows,
  };
}

export async function buildPhepNamImportPlan(params: {
  prisma: PrismaClient;
  workbook: ExcelJS.Workbook;
  primaryYear: number;
  syncYears?: number[];
  createMissing?: boolean;
}): Promise<PhepNamImportPlan> {
  const parsed = parsePhepNamFullWorkbook(params.workbook);
  const createMissing = params.createMissing !== false;
  const todayYMD = getTodayVN();
  const refDateYMD = todayYMD.startsWith(`${params.primaryYear}-`)
    ? todayYMD
    : `${params.primaryYear}-12-31`;

  const syncYears =
    params.syncYears && params.syncYears.length > 0
      ? Array.from(new Set(params.syncYears)).sort()
      : [params.primaryYear];

  const [departments, dbEmployees] = await Promise.all([
    params.prisma.department.findMany({
      select: { id: true, code: true, name: true },
    }),
    params.prisma.employee.findMany({
      include: {
        department: { select: { id: true, code: true } },
      },
      orderBy: [{ sortOrder: 'asc' }, { employeeCode: 'asc' }],
    }),
  ]);

  const deptByNormCode = new Map(
    departments.map((d) => [normalizeDeptCode(d.code).toUpperCase(), d])
  );

  // Khóa chính xác nhất: (normalizedDeptCode + normalizedFullName)
  const empByDeptAndName = new Map<string, (typeof dbEmployees)[number]>();
  const empByCode = new Map<string, (typeof dbEmployees)[number]>();
  for (const emp of dbEmployees) {
    const key = `${normalizeDeptCode(emp.department.code).toUpperCase()}::${normalizePersonName(emp.fullName)}`;
    if (!empByDeptAndName.has(key)) {
      empByDeptAndName.set(key, emp);
    }
    empByCode.set(emp.employeeCode.trim().toUpperCase(), emp);
  }

  const seenCodes = new Map<string, number>();
  const duplicateCodesSet = new Set<string>();
  const matchedDbIds = new Set<string>();
  const unknownDepts: PhepNamImportPlan['unknownDepts'] = [];
  const missingCodeRows: PhepNamImportPlan['missingCodeRows'] = [];
  const missingContractDateRows: PhepNamImportPlan['missingContractDateRows'] = [];
  const actions: ImportPlannedAction[] = [];

  for (const row of parsed.rows) {
    const dept = deptByNormCode.get(row.deptCode.toUpperCase()) ?? null;
    if (!dept) {
      unknownDepts.push({
        excelRow: row.excelRow,
        rawDeptCode: row.rawDeptCode,
        fullName: row.fullName,
      });
    }

    const deptNameKey = `${row.deptCode.toUpperCase()}::${normalizePersonName(row.fullName)}`;
    let existing = empByDeptAndName.get(deptNameKey);
    if (!existing && row.employeeCode) {
      const byCode = empByCode.get(row.employeeCode);
      if (byCode && normalizeDeptCode(byCode.department.code).toUpperCase() === row.deptCode.toUpperCase()) {
        existing = byCode;
      }
    }

    if (existing) {
      matchedDbIds.add(existing.id);
    }

    let resolvedCode = row.employeeCode;
    if (!resolvedCode) {
      missingCodeRows.push({
        excelRow: row.excelRow,
        fullName: row.fullName,
        deptCode: row.deptCode,
        matchedOldCode: existing?.employeeCode ?? null,
      });
      if (existing) {
        resolvedCode = existing.employeeCode;
      }
    }

    if (resolvedCode) {
      const prevCount = seenCodes.get(resolvedCode) ?? 0;
      if (prevCount >= 1) duplicateCodesSet.add(resolvedCode);
      seenCodes.set(resolvedCode, prevCount + 1);
    }

    const effectiveContractYMD =
      row.contractDateYMD ?? (existing?.contractDate ? formatYMD(existing.contractDate) : null);

    if (!row.contractDateYMD) {
      missingContractDateRows.push({
        excelRow: row.excelRow,
        employeeCode: resolvedCode || '(Thiếu)',
        fullName: row.fullName,
        deptCode: row.deptCode,
      });
    }

    const yearsOfService = effectiveContractYMD
      ? computeYearsOfService(effectiveContractYMD, refDateYMD)
      : null;
    const seniorityDays = yearsOfService !== null ? Math.floor(yearsOfService / 5) : null;

    if (!existing && (!resolvedCode || !dept || !createMissing)) {
      actions.push({
        action: 'SKIP_MISSING_CODE',
        excelRow: row.excelRow,
        employeeId: null,
        oldEmployeeCode: null,
        newEmployeeCode: resolvedCode || '(Thiếu)',
        fullName: row.fullName,
        deptCode: row.deptCode,
        departmentId: dept?.id ?? null,
        position: row.position,
        nextPosition: row.position,
        contractDateYMD: effectiveContractYMD,
        yearsOfService,
        seniorityDays,
        annualEntitlement: row.annualEntitlement,
        carryOverDays: row.carryOverDays,
      });
      continue;
    }

    if (existing) {
      const shouldUpdatePosition =
        !existing.position ||
        existing.position.trim().toLowerCase() === 'nhân viên';

      actions.push({
        action: 'UPDATE',
        excelRow: row.excelRow,
        employeeId: existing.id,
        oldEmployeeCode: existing.employeeCode,
        newEmployeeCode: resolvedCode,
        fullName: row.fullName,
        deptCode: dept?.code ?? row.deptCode,
        departmentId: dept?.id ?? existing.departmentId,
        position: existing.position,
        nextPosition: shouldUpdatePosition ? row.position : existing.position,
        contractDateYMD: effectiveContractYMD,
        yearsOfService,
        seniorityDays,
        annualEntitlement: row.annualEntitlement,
        carryOverDays: row.carryOverDays,
      });
    } else if (dept) {
      actions.push({
        action: 'CREATE',
        excelRow: row.excelRow,
        employeeId: null,
        oldEmployeeCode: null,
        newEmployeeCode: resolvedCode,
        fullName: row.fullName,
        deptCode: dept.code,
        departmentId: dept.id,
        position: row.position,
        nextPosition: row.position,
        contractDateYMD: effectiveContractYMD,
        yearsOfService,
        seniorityDays,
        annualEntitlement: row.annualEntitlement,
        carryOverDays: row.carryOverDays,
      });
    }
  }

  const dbOnlyEmployees = dbEmployees
    .filter((e) => !matchedDbIds.has(e.id))
    .map((e) => ({
      employeeId: e.id,
      employeeCode: e.employeeCode,
      fullName: e.fullName,
      deptCode: e.department.code,
    }));

  return {
    sheetName: parsed.sheetName,
    primaryYear: params.primaryYear,
    syncYears,
    totalDataRows: parsed.totalDataRows,
    acceptedRowsCount: parsed.rows.length,
    skippedCaddiesCount: parsed.skippedCaddiesCount,
    updateCount: actions.filter((a) => a.action === 'UPDATE').length,
    createCount: actions.filter((a) => a.action === 'CREATE').length,
    skippedMissingCodeCount: actions.filter((a) => a.action === 'SKIP_MISSING_CODE').length,
    duplicateCodesInFile: Array.from(duplicateCodesSet),
    unknownDepts,
    missingCodeRows,
    missingContractDateRows,
    dbOnlyEmployees,
    actions,
  };
}

export async function executePhepNamImportPlan(params: {
  prisma: PrismaClient;
  plan: PhepNamImportPlan;
  updatedById?: string | null;
}) {
  const { plan } = params;
  if (plan.duplicateCodesInFile.length > 0) {
    throw new Error(
      `Phát hiện Mã NV bị trùng trong file Excel: ${plan.duplicateCodesInFile.join(', ')}`
    );
  }

  const todayDate = parseYMD(getTodayVN());
  const updates = plan.actions.filter((a) => a.action === 'UPDATE' && a.employeeId);
  const creates = plan.actions.filter((a) => a.action === 'CREATE' && a.departmentId);

  return params.prisma.$transaction(
    async (tx) => {
      // Pass 1: Tạm đổi employeeCode các bản ghi cần đổi mã sang mã tạm để tránh đụng unique index
      for (const item of updates) {
        if (item.oldEmployeeCode !== item.newEmployeeCode && item.employeeId) {
          await tx.employee.update({
            where: { id: item.employeeId },
            data: { employeeCode: `TMP_${item.employeeId.slice(0, 20)}` },
          });
        }
      }

      // Pass 2: Cập nhật employeeCode thật + contractDate + position + cấu hình phép
      const touchedIds: Array<{ employeeId: string; annualEntitlement: number; carryOverDays: number }> = [];

      for (const item of updates) {
        if (!item.employeeId) continue;
        await tx.employee.update({
          where: { id: item.employeeId },
          data: {
            employeeCode: item.newEmployeeCode,
            position: item.nextPosition,
            ...(item.contractDateYMD ? { contractDate: parseYMD(item.contractDateYMD) } : {}),
          },
        });
        touchedIds.push({
          employeeId: item.employeeId,
          annualEntitlement: item.annualEntitlement,
          carryOverDays: item.carryOverDays,
        });
      }

      for (const item of creates) {
        if (!item.departmentId) continue;
        const created = await tx.employee.create({
          data: {
            employeeCode: item.newEmployeeCode,
            fullName: item.fullName,
            departmentId: item.departmentId,
            position: item.nextPosition,
            joinDate: item.contractDateYMD ? parseYMD(item.contractDateYMD) : todayDate,
            contractDate: item.contractDateYMD ? parseYMD(item.contractDateYMD) : null,
            employmentType: 'FULL_TIME',
            status: 'ACTIVE',
          },
        });
        touchedIds.push({
          employeeId: created.id,
          annualEntitlement: item.annualEntitlement,
          carryOverDays: item.carryOverDays,
        });
      }

      // Pass 3: Đồng bộ EmployeeAnnualLeaveConfig theo các năm cấu hình
      for (const t of touchedIds) {
        for (const y of plan.syncYears) {
          const isPrimary = y === plan.primaryYear;
          const expiryDate = buildDefaultCarryOverExpiry(y);
          await tx.employeeAnnualLeaveConfig.upsert({
            where: {
              uq_employee_leave_year: { employeeId: t.employeeId, year: y },
            },
            update: {
              annualEntitlement: t.annualEntitlement,
              ...(isPrimary ? { carryOverDays: t.carryOverDays } : {}),
              carryOverExpiryDate: expiryDate,
              updatedById: params.updatedById ?? null,
            },
            create: {
              employeeId: t.employeeId,
              year: y,
              annualEntitlement: t.annualEntitlement,
              carryOverDays: isPrimary ? t.carryOverDays : 0,
              carryOverExpiryDate: expiryDate,
              updatedById: params.updatedById ?? null,
            },
          });
        }
      }

      return {
        updatedEmployees: updates.length,
        createdEmployees: creates.length,
        configsSynced: touchedIds.length * plan.syncYears.length,
      };
    },
    { maxWait: 10000, timeout: 60000 }
  );
}
