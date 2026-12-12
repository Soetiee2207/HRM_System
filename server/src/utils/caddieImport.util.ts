import bcrypt from 'bcryptjs';
import ExcelJS from 'exceljs';
import { PrismaClient, ShiftCategory } from '@prisma/client';
import { chunkArray } from './batch.util';
import { buildDefaultCarryOverExpiry } from './leaveBalance.util';
import {
  isCaddieDepartment,
  isCaddieManagerPosition,
  normalizeDeptCode,
} from './phepNamImport.util';
import { formatYMD, getTodayVN, parseYMD } from './week2027.util';

export interface ParsedCaddieRecord {
  sourceSheet: 'FULL' | 'PART';
  excelRow: number;
  fullName: string;
  employeeCode: string;
  caddieNumber: string;
  employmentType: 'FULL_TIME' | 'PART_TIME';
  position: string;
  contractDateYMD: string | null;
  annualEntitlement: number;
  seniorityDaysOverride: number | null;
  carryOverDays: number;
}

export interface ParsedCaddieWorkbook {
  fullTimeCaddies: ParsedCaddieRecord[];
  partTimeCaddies: ParsedCaddieRecord[];
  duplicateCaddieNumbers: string[];
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function normalizeCaddieNumber(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined) return '';
  const cleaned = String(raw).replace(/\s+/g, '').trim().toUpperCase();
  if (!cleaned) return '';
  if (/^\d+$/.test(cleaned)) {
    const num = Number(cleaned);
    return num < 10 ? pad2(num) : String(num);
  }
  return cleaned;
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

export function parseCaddiesFromWorkbook(wb: ExcelJS.Workbook): ParsedCaddieWorkbook {
  const fullSheet = wb.getWorksheet('FULL');
  const partSheet = wb.getWorksheet('PART');

  const fullTimeCaddies: ParsedCaddieRecord[] = [];
  const partTimeCaddies: ParsedCaddieRecord[] = [];
  const seenCaddieNo = new Set<string>();
  const duplicateSet = new Set<string>();

  if (fullSheet) {
    for (let r = 6; r <= fullSheet.rowCount; r++) {
      const row = fullSheet.getRow(r);
      const rawDept = getExcelCellString(row.getCell(6));
      const deptCode = normalizeDeptCode(rawDept);
      if (!isCaddieDepartment(deptCode)) continue;

      const fullName = getExcelCellString(row.getCell(3));
      const empCode = getExcelCellString(row.getCell(4)).toUpperCase();
      const rawPos = getExcelCellString(row.getCell(5));
      if (!fullName && !empCode) continue;
      if (isCaddieManagerPosition(rawPos)) continue; // 2 quản lý đã ở luồng chính

      const caddieNumber = normalizeCaddieNumber(rawPos || empCode);
      if (!caddieNumber) continue;
      if (seenCaddieNo.has(caddieNumber)) duplicateSet.add(caddieNumber);
      seenCaddieNo.add(caddieNumber);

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
          if (isValidYMD(yy, mm, dd)) contractDateYMD = ymd;
        }
      }

      const rawAnnual = getExcelCellNumber(row.getCell(12));
      const rawCarry = getExcelCellNumber(row.getCell(14));
      const annualEntitlement =
        rawAnnual !== null ? Math.max(0, Math.min(30, rawAnnual)) : 12;
      const carryOverDays =
        rawCarry !== null ? Math.max(0, Math.min(2, Math.round(rawCarry * 2) / 2)) : 0;

      fullTimeCaddies.push({
        sourceSheet: 'FULL',
        excelRow: r,
        fullName,
        employeeCode: empCode || `CAD-FT-${caddieNumber}`,
        caddieNumber,
        employmentType: 'FULL_TIME',
        position: 'Caddie (Full-time)',
        contractDateYMD,
        annualEntitlement,
        seniorityDaysOverride: null,
        carryOverDays,
      });
    }
  }

  if (partSheet) {
    for (let r = 5; r <= partSheet.rowCount; r++) {
      const row = partSheet.getRow(r);
      const fullName = getExcelCellString(row.getCell(3)); // C: HỌ VÀ TÊN
      const rawCadNo = getExcelCellString(row.getCell(4)); // D: SỐ CAD
      if (!fullName && !rawCadNo) continue;
      if (fullName.toUpperCase().includes('HỌ') && fullName.toUpperCase().includes('TÊN')) continue;

      const caddieNumber = normalizeCaddieNumber(rawCadNo);
      if (!caddieNumber || !fullName) continue;
      if (seenCaddieNo.has(caddieNumber)) duplicateSet.add(caddieNumber);
      seenCaddieNo.add(caddieNumber);

      const rawTp = getExcelCellNumber(row.getCell(5)); // E: TP
      const annualEntitlement = rawTp !== null ? Math.max(0, Math.min(30, rawTp)) : 0;

      partTimeCaddies.push({
        sourceSheet: 'PART',
        excelRow: r,
        fullName,
        employeeCode: `CAD-${caddieNumber}`,
        caddieNumber,
        employmentType: 'PART_TIME',
        position: 'Caddie (Part-time)',
        contractDateYMD: null,
        annualEntitlement,
        seniorityDaysOverride: 0,
        carryOverDays: 0,
      });
    }
  }

  return {
    fullTimeCaddies,
    partTimeCaddies,
    duplicateCaddieNumbers: Array.from(duplicateSet),
  };
}

const DEFAULT_CADDIE_SHIFT_RULES: Array<{
  shiftCode: string;
  category: ShiftCategory;
  countsAsWork: boolean;
  workDaysWeight: number;
  countsAsLunch: boolean;
  countsAsDinner: boolean;
  description: string;
}> = [
  { shiftCode: 'HC', category: 'WORK', countsAsWork: true, workDaysWeight: 1, countsAsLunch: true, countsAsDinner: false, description: 'Hành chính' },
  { shiftCode: 'A', category: 'WORK', countsAsWork: true, workDaysWeight: 1, countsAsLunch: true, countsAsDinner: false, description: 'Ca sáng' },
  { shiftCode: 'B', category: 'WORK', countsAsWork: true, workDaysWeight: 1, countsAsLunch: false, countsAsDinner: true, description: 'Ca chiều' },
  { shiftCode: 'C', category: 'WORK', countsAsWork: true, workDaysWeight: 1, countsAsLunch: false, countsAsDinner: false, description: 'Ca đêm' },
  { shiftCode: 'NT', category: 'WEEKLY_OFF', countsAsWork: false, workDaysWeight: 0, countsAsLunch: false, countsAsDinner: false, description: 'Nghỉ tuần' },
  { shiftCode: 'NP', category: 'ANNUAL_LEAVE', countsAsWork: false, workDaysWeight: 0, countsAsLunch: false, countsAsDinner: false, description: 'Nghỉ phép' },
  { shiftCode: '1/2P', category: 'ANNUAL_LEAVE', countsAsWork: false, workDaysWeight: 0, countsAsLunch: false, countsAsDinner: false, description: 'Nghỉ nửa ngày phép' },
  { shiftCode: 'NBT', category: 'COMP_OFF', countsAsWork: false, workDaysWeight: 0, countsAsLunch: false, countsAsDinner: false, description: 'Nghỉ bù tuần' },
  { shiftCode: 'NBG', category: 'COMP_OFF', countsAsWork: false, workDaysWeight: 0, countsAsLunch: false, countsAsDinner: false, description: 'Nghỉ bù giờ' },
  { shiftCode: 'NL', category: 'HOLIDAY', countsAsWork: false, workDaysWeight: 0, countsAsLunch: false, countsAsDinner: false, description: 'Nghỉ lễ' },
  { shiftCode: 'NBL', category: 'COMP_OFF', countsAsWork: false, workDaysWeight: 0, countsAsLunch: false, countsAsDinner: false, description: 'Nghỉ bù lễ' },
  { shiftCode: 'NỐ', category: 'SICK_LEAVE', countsAsWork: false, workDaysWeight: 0, countsAsLunch: false, countsAsDinner: false, description: 'Nghỉ ốm' },
  { shiftCode: 'NCỐ', category: 'SICK_LEAVE', countsAsWork: false, workDaysWeight: 0, countsAsLunch: false, countsAsDinner: false, description: 'Nghỉ con ốm' },
  { shiftCode: 'NKL', category: 'UNPAID_LEAVE', countsAsWork: false, workDaysWeight: 0, countsAsLunch: false, countsAsDinner: false, description: 'Nghỉ không lương' },
  { shiftCode: 'NBH', category: 'SICK_LEAVE', countsAsWork: false, workDaysWeight: 0, countsAsLunch: false, countsAsDinner: false, description: 'Nghỉ bảo hiểm' },
  { shiftCode: 'NTS', category: 'SICK_LEAVE', countsAsWork: false, workDaysWeight: 0, countsAsLunch: false, countsAsDinner: false, description: 'Nghỉ thai sản' },
  { shiftCode: 'CT', category: 'BUSINESS_TRIP', countsAsWork: true, workDaysWeight: 1, countsAsLunch: false, countsAsDinner: false, description: 'Đi công tác' },
];

export async function applyCaddiesImport(params: {
  prisma: PrismaClient;
  parsed: ParsedCaddieWorkbook;
  primaryYear?: number;
  syncYears?: number[];
  sampleCaddieNumber?: string;
  samplePin?: string;
}) {
  const { parsed } = params;
  if (parsed.duplicateCaddieNumbers.length > 0) {
    throw new Error(
      `Phát hiện số Caddie bị trùng trong Excel: ${parsed.duplicateCaddieNumbers.join(', ')}`
    );
  }

  const primaryYear = params.primaryYear ?? 2026;
  const syncYears = params.syncYears?.length ? params.syncYears : [2026, 2027];
  const sampleCadNo = normalizeCaddieNumber(params.sampleCaddieNumber ?? '01');
  const samplePin = params.samplePin ?? '1234';
  const todayDate = parseYMD(getTodayVN());

  const allCaddies = [...parsed.fullTimeCaddies, ...parsed.partTimeCaddies];

  const caddieDept = await params.prisma.department.upsert({
    where: { code: 'BP.Caddie' },
    update: { isActive: true },
    create: {
      code: 'BP.Caddie',
      name: 'Bộ phận Caddie',
      sortOrder: 12,
      isActive: true,
    },
  });

  const existingRuleCount = await params.prisma.departmentShiftRule.count({
    where: { departmentId: caddieDept.id },
  });
  if (existingRuleCount === 0) {
    await params.prisma.departmentShiftRule.createMany({
      data: DEFAULT_CADDIE_SHIFT_RULES.map((r, i) => ({
        departmentId: caddieDept.id,
        ...r,
        sortOrder: i + 1,
      })),
      skipDuplicates: true,
    });
  }

  const existingEmps = await params.prisma.employee.findMany({
    where: {
      OR: [
        { departmentId: caddieDept.id },
        { employeeCode: { in: allCaddies.map((c) => c.employeeCode) } },
        { caddieNumber: { in: allCaddies.map((c) => c.caddieNumber) } },
      ],
    },
    select: { id: true, employeeCode: true, caddieNumber: true, sortOrder: true },
  });

  const byCode = new Map(existingEmps.map((e) => [e.employeeCode.toUpperCase(), e]));
  const byCadNo = new Map(
    existingEmps
      .filter((e) => e.caddieNumber)
      .map((e) => [normalizeCaddieNumber(e.caddieNumber), e])
  );

  let createdCount = 0;
  let updatedCount = 0;

  const toUpdate: Array<{ id: string; rec: ParsedCaddieRecord }> = [];
  const toCreate: Array<{ rec: ParsedCaddieRecord; sortOrder: number }> = [];

  for (let idx = 0; idx < allCaddies.length; idx++) {
    const rec = allCaddies[idx];
    const existing =
      byCadNo.get(rec.caddieNumber) ?? byCode.get(rec.employeeCode.toUpperCase());
    if (existing) {
      toUpdate.push({ id: existing.id, rec });
    } else {
      toCreate.push({ rec, sortOrder: 10 + idx });
    }
  }

  for (const chunk of chunkArray(toUpdate, 25)) {
    await Promise.all(
      chunk.map(({ id, rec }) =>
        params.prisma.employee.update({
          where: { id },
          data: {
            employeeCode: rec.employeeCode,
            caddieNumber: rec.caddieNumber,
            fullName: rec.fullName,
            departmentId: caddieDept.id,
            position: rec.position,
            employmentType: rec.employmentType,
            status: 'ACTIVE',
            ...(rec.contractDateYMD ? { contractDate: parseYMD(rec.contractDateYMD) } : {}),
          },
        })
      )
    );
    updatedCount += chunk.length;
  }

  if (toCreate.length > 0) {
    for (const chunk of chunkArray(toCreate, 100)) {
      const res = await params.prisma.employee.createMany({
        data: chunk.map(({ rec, sortOrder }) => ({
          employeeCode: rec.employeeCode,
          caddieNumber: rec.caddieNumber,
          fullName: rec.fullName,
          departmentId: caddieDept.id,
          position: rec.position,
          employmentType: rec.employmentType,
          status: 'ACTIVE',
          joinDate: rec.contractDateYMD ? parseYMD(rec.contractDateYMD) : todayDate,
          contractDate: rec.contractDateYMD ? parseYMD(rec.contractDateYMD) : null,
          includeInLunch: false,
          includeInDinner: false,
          sortOrder,
        })),
        skipDuplicates: true,
      });
      createdCount += res.count;
    }
  }

  const dbAllSynced = await params.prisma.employee.findMany({
    where: {
      departmentId: caddieDept.id,
      caddieNumber: { in: allCaddies.map((c) => c.caddieNumber) },
    },
    select: { id: true, caddieNumber: true },
  });
  const empIdByCadNo = new Map(
    dbAllSynced
      .filter((e) => e.caddieNumber)
      .map((e) => [normalizeCaddieNumber(e.caddieNumber), e.id])
  );

  const configTasks: Array<() => Promise<unknown>> = [];
  for (const rec of allCaddies) {
    const employeeId = empIdByCadNo.get(rec.caddieNumber);
    if (!employeeId) continue;
    for (const y of syncYears) {
      const isPrimary = y === primaryYear;
      const expiry = buildDefaultCarryOverExpiry(y);
      configTasks.push(() =>
        params.prisma.employeeAnnualLeaveConfig.upsert({
          where: {
            uq_employee_leave_year: { employeeId, year: y },
          },
          update: {
            annualEntitlement: rec.annualEntitlement,
            seniorityDaysOverride: rec.seniorityDaysOverride,
            ...(isPrimary ? { carryOverDays: rec.carryOverDays } : {}),
            carryOverExpiryDate: expiry,
          },
          create: {
            employeeId,
            year: y,
            annualEntitlement: rec.annualEntitlement,
            seniorityDaysOverride: rec.seniorityDaysOverride,
            carryOverDays: isPrimary ? rec.carryOverDays : 0,
            carryOverExpiryDate: expiry,
          },
        })
      );
    }
  }

  for (const chunk of chunkArray(configTasks, 25)) {
    await Promise.all(chunk.map((fn) => fn()));
  }

  // Khởi tạo sẵn tài khoản mẫu cho Caddie (VD: 01 / PIN 1234)
  let sampleAccountEmail: string | null = null;
  const sampleEmp = await params.prisma.employee.findUnique({
    where: { caddieNumber: sampleCadNo },
  });
  if (sampleEmp) {
    const email = `caddie-${sampleCadNo.toLowerCase()}@damvacgolf.local`;
    const passwordHash = await bcrypt.hash(samplePin, 10);
    await params.prisma.user.upsert({
      where: { email },
      update: {
        fullName: sampleEmp.fullName,
        role: 'CADDIE',
        departmentId: caddieDept.id,
        employeeId: sampleEmp.id,
        passwordHash,
        isActive: true,
      },
      create: {
        email,
        passwordHash,
        fullName: sampleEmp.fullName,
        role: 'CADDIE',
        departmentId: caddieDept.id,
        employeeId: sampleEmp.id,
        isActive: true,
      },
    });
    sampleAccountEmail = email;
  }

  return {
    caddieDepartmentId: caddieDept.id,
    createdCount,
    updatedCount,
    totalSynced: allCaddies.length,
    sampleCaddieNumber: sampleCadNo,
    sampleAccountEmail,
    sampleEmployeeName: sampleEmp?.fullName ?? null,
  };
}
