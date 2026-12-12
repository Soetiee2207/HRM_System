import { Router } from 'express';
import { z } from 'zod';
import multer from 'multer';
import ExcelJS from 'exceljs';
import { EmployeeStatus } from '@prisma/client';
import { prisma } from '../../config/db';
import { authenticate } from '../../middlewares/auth.middleware';
import { requireAdminOrHR, resolveScopedDepartmentId } from '../../middlewares/rbac.middleware';
import { asyncHandler } from '../../utils/asyncHandler';
import { Errors } from '../../utils/errors';
import {
  buildDefaultCarryOverExpiry,
  calculateEmployeeLeaveLedger,
  getContractDateYMD,
} from '../../utils/leaveBalance.util';
import { formatDMY, formatYMD, getTodayVN, parseYMD } from '../../utils/week2027.util';

const router = Router();
router.use(authenticate);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 4 * 1024 * 1024 },
});

function pad2(n: number) {
  return String(n).padStart(2, '0');
}

const updateConfigSchema = z.object({
  year: z.coerce.number().int().min(2024).max(2035),
  contractDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày ký HĐLĐ phải đúng định dạng YYYY-MM-DD')
    .nullable()
    .optional(),
  annualEntitlement: z.coerce.number().min(0).max(30).optional(),
  seniorityDaysOverride: z.coerce.number().min(0).max(20).nullable().optional(),
  carryOverDays: z.coerce
    .number()
    .min(0, 'Phép tồn không được âm.')
    .max(2, 'Mỗi năm chỉ được giữ tối đa 2 ngày phép tồn năm trước.')
    .optional(),
  carryOverExpiryDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Hạn phép tồn phải đúng định dạng YYYY-MM-DD')
    .optional(),
  notes: z.string().max(255).nullable().optional(),
});

const rolloverSchema = z.object({
  fromYear: z.coerce.number().int().min(2024).max(2034),
  toYear: z.coerce.number().int().min(2025).max(2035),
});

async function buildLeaveLedgerRows(params: {
  year: number;
  month: number;
  departmentId?: string;
  status?: string;
  search?: string;
}) {
  if (params.month < 1 || params.month > 12) {
    throw Errors.validation('Tháng phải nằm trong khoảng 1..12.');
  }

  const todayYMD = getTodayVN();
  const asOfDateYMD =
    todayYMD.startsWith(`${params.year}-`) ? todayYMD : `${params.year}-12-31`;

  const yearStart = parseYMD(`${params.year}-01-01`);
  const yearEnd = parseYMD(`${params.year}-12-31`);

  const employees = await prisma.employee.findMany({
    where: {
      ...(params.departmentId ? { departmentId: params.departmentId } : {}),
      ...(params.status && Object.values(EmployeeStatus).includes(params.status as EmployeeStatus)
        ? { status: params.status as EmployeeStatus }
        : {}),
      ...(params.search
        ? {
            OR: [
              { fullName: { contains: params.search, mode: 'insensitive' } },
              { employeeCode: { contains: params.search, mode: 'insensitive' } },
              { position: { contains: params.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    },
    include: {
      department: { select: { id: true, code: true, name: true, sortOrder: true } },
      annualLeaveConfigs: {
        where: { year: params.year },
        take: 1,
      },
      schedules: {
        where: {
          workDate: { gte: yearStart, lte: yearEnd },
        },
        orderBy: { workDate: 'asc' },
      },
    },
    orderBy: [
      { department: { sortOrder: 'asc' } },
      { sortOrder: 'asc' },
      { employeeCode: 'asc' },
    ],
  });

  const targetMonthPrefix = `${params.year}-${pad2(params.month)}-`;

  const rows = employees.map((emp) => {
    const cfg = emp.annualLeaveConfigs[0];
    const contractYMD = getContractDateYMD(emp);
    const expiryYMD = cfg
      ? formatYMD(cfg.carryOverExpiryDate)
      : `${params.year}-03-31`;

    const scheduleInputs = emp.schedules.map((s) => ({
      workDate: formatYMD(s.workDate),
      shiftCode: s.shiftCode,
      note: s.cellNote,
    }));

    const calc = calculateEmployeeLeaveLedger(
      {
        year: params.year,
        contractDateYMD: contractYMD,
        annualEntitlement: cfg ? Number(cfg.annualEntitlement) : null,
        seniorityDaysOverride:
          cfg?.seniorityDaysOverride !== null && cfg?.seniorityDaysOverride !== undefined
            ? Number(cfg.seniorityDaysOverride)
            : null,
        carryOverDays: cfg ? Number(cfg.carryOverDays) : 0,
        carryOverExpiryDateYMD: expiryYMD,
        asOfDateYMD,
      },
      scheduleInputs
    );

    const monthDays: Record<string, { shiftCode: string; note: string | null }> = {};
    for (const s of scheduleInputs) {
      if (s.workDate.startsWith(targetMonthPrefix)) {
        monthDays[s.workDate] = { shiftCode: s.shiftCode, note: s.note ?? null };
      }
    }

    const selectedMonthSummary = calc.months[params.month - 1];
    const decSnap = calc.months[11];

    return {
      employeeId: emp.id,
      employeeCode: emp.employeeCode,
      fullName: emp.fullName,
      position: emp.position,
      departmentId: emp.department.id,
      departmentCode: emp.department.code,
      departmentName: emp.department.name,
      employmentType: emp.employmentType,
      status: emp.status,
      contractDate: contractYMD,
      yearsOfService: calc.yearsOfService,
      config: {
        year: params.year,
        annualEntitlement: calc.annualEntitlement,
        seniorityDays: calc.seniorityDays,
        seniorityDaysOverride:
          cfg?.seniorityDaysOverride !== null && cfg?.seniorityDaysOverride !== undefined
            ? Number(cfg.seniorityDaysOverride)
            : null,
        carryOverDays: calc.carryOverDays,
        carryOverExpiryDate: calc.carryOverExpiryDateYMD,
        totalEntitlement: calc.totalEntitlement,
        notes: cfg?.notes ?? null,
      },
      monthDays,
      selectedMonthSummary,
      ytdSummary: {
        TN: calc.ytdTotals.TN,
        PC: selectedMonthSummary.availableEndOfMonth,
        fullYearRemaining: decSnap.fullYearRemainingEndOfMonth,
        NL: calc.ytdTotals.NL,
        NBL: calc.ytdTotals.NBL,
        NT: calc.ytdTotals.NT,
        NBT: calc.ytdTotals.NBT,
        NBG: calc.ytdTotals.NBG,
        NO: calc.ytdTotals.NO,
        NCO: calc.ytdTotals.NCO,
        NBH: calc.ytdTotals.NBH,
        NTS: calc.ytdTotals.NTS,
        NKL: calc.ytdTotals.NKL,
        expiredCarryOver: calc.ytdTotals.expiredCarryOver,
        isOverdrawn: decSnap.isOverdrawn,
      },
      _fullCalc: calc,
    };
  });

  const daysInMonth = new Date(Date.UTC(params.year, params.month, 0)).getUTCDate();
  return {
    year: params.year,
    month: params.month,
    daysInMonth,
    rows,
  };
}

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const year = Number(req.query.year) || 2027;
    const month = Number(req.query.month) || 1;
    const requestedDeptId =
      typeof req.query.departmentId === 'string' ? req.query.departmentId : undefined;
    const scopedDeptId = resolveScopedDepartmentId(req, requestedDeptId);
    const status = typeof req.query.status === 'string' ? req.query.status : 'ACTIVE';
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

    const result = await buildLeaveLedgerRows({
      year,
      month,
      departmentId: scopedDeptId,
      status: status === 'ALL' ? undefined : status,
      search,
    });

    res.json({
      success: true,
      data: {
        year: result.year,
        month: result.month,
        daysInMonth: result.daysInMonth,
        rows: result.rows.map(({ _fullCalc, ...rest }) => rest),
      },
    });
  })
);

router.get(
  '/employee/:employeeId',
  asyncHandler(async (req, res) => {
    const employeeId = String(req.params.employeeId);
    const year = Number(req.query.year) || 2027;
    const todayYMD = getTodayVN();
    const asOfDateYMD = todayYMD.startsWith(`${year}-`) ? todayYMD : `${year}-12-31`;

    const emp = await prisma.employee.findUnique({
      where: { id: employeeId },
      include: {
        department: { select: { id: true, code: true, name: true } },
        annualLeaveConfigs: { where: { year }, take: 1 },
        schedules: {
          where: {
            workDate: {
              gte: parseYMD(`${year}-01-01`),
              lte: parseYMD(`${year}-12-31`),
            },
          },
          orderBy: { workDate: 'asc' },
        },
      },
    });
    if (!emp) throw Errors.notFound('Không tìm thấy nhân sự.');

    resolveScopedDepartmentId(req, emp.departmentId);

    const cfg = emp.annualLeaveConfigs[0];
    const calc = calculateEmployeeLeaveLedger(
      {
        year,
        contractDateYMD: getContractDateYMD(emp),
        annualEntitlement: cfg ? Number(cfg.annualEntitlement) : null,
        seniorityDaysOverride:
          cfg?.seniorityDaysOverride !== null && cfg?.seniorityDaysOverride !== undefined
            ? Number(cfg.seniorityDaysOverride)
            : null,
        carryOverDays: cfg ? Number(cfg.carryOverDays) : 0,
        carryOverExpiryDateYMD: cfg ? formatYMD(cfg.carryOverExpiryDate) : `${year}-03-31`,
        asOfDateYMD,
      },
      emp.schedules.map((s) => ({
        workDate: formatYMD(s.workDate),
        shiftCode: s.shiftCode,
        note: s.cellNote,
      }))
    );

    res.json({
      success: true,
      data: {
        employee: {
          id: emp.id,
          employeeCode: emp.employeeCode,
          fullName: emp.fullName,
          position: emp.position,
          department: emp.department,
        },
        calculation: calc,
      },
    });
  })
);

router.put(
  '/config/:employeeId',
  requireAdminOrHR,
  asyncHandler(async (req, res) => {
    const employeeId = String(req.params.employeeId);
    const body = updateConfigSchema.parse(req.body);

    const emp = await prisma.employee.findUnique({ where: { id: employeeId } });
    if (!emp) throw Errors.notFound('Không tìm thấy nhân sự.');

    const saved = await prisma.$transaction(async (tx) => {
      if (body.contractDate !== undefined) {
        await tx.employee.update({
          where: { id: employeeId },
          data: { contractDate: body.contractDate ? parseYMD(body.contractDate) : null },
        });
      }

      const existing = await tx.employeeAnnualLeaveConfig.findUnique({
        where: {
          uq_employee_leave_year: { employeeId, year: body.year },
        },
      });

      const expiryDate = body.carryOverExpiryDate
        ? parseYMD(body.carryOverExpiryDate)
        : existing?.carryOverExpiryDate ?? buildDefaultCarryOverExpiry(body.year);

      return tx.employeeAnnualLeaveConfig.upsert({
        where: {
          uq_employee_leave_year: { employeeId, year: body.year },
        },
        update: {
          ...(body.annualEntitlement !== undefined ? { annualEntitlement: body.annualEntitlement } : {}),
          ...(body.seniorityDaysOverride !== undefined
            ? { seniorityDaysOverride: body.seniorityDaysOverride }
            : {}),
          ...(body.carryOverDays !== undefined ? { carryOverDays: body.carryOverDays } : {}),
          carryOverExpiryDate: expiryDate,
          ...(body.notes !== undefined ? { notes: body.notes?.trim() || null } : {}),
          updatedById: req.user!.id,
        },
        create: {
          employeeId,
          year: body.year,
          annualEntitlement: body.annualEntitlement ?? 12,
          seniorityDaysOverride: body.seniorityDaysOverride ?? null,
          carryOverDays: body.carryOverDays ?? 0,
          carryOverExpiryDate: expiryDate,
          notes: body.notes?.trim() || null,
          updatedById: req.user!.id,
        },
      });
    });

    res.json({
      success: true,
      data: {
        ...saved,
        annualEntitlement: Number(saved.annualEntitlement),
        seniorityDaysOverride:
          saved.seniorityDaysOverride !== null ? Number(saved.seniorityDaysOverride) : null,
        carryOverDays: Number(saved.carryOverDays),
        carryOverExpiryDate: formatYMD(saved.carryOverExpiryDate),
      },
    });
  })
);

router.post(
  '/rollover',
  requireAdminOrHR,
  asyncHandler(async (req, res) => {
    const body = rolloverSchema.parse(req.body);
    if (body.toYear !== body.fromYear + 1) {
      throw Errors.validation('Năm chuyển tiếp phải là năm kế tiếp (toYear = fromYear + 1).');
    }

    const fromData = await buildLeaveLedgerRows({
      year: body.fromYear,
      month: 12,
      status: 'ACTIVE',
    });

    const nextExpiry = buildDefaultCarryOverExpiry(body.toYear);
    let updatedCount = 0;

    await prisma.$transaction(async (tx) => {
      for (const row of fromData.rows) {
        const yearEndRemaining = row._fullCalc.months[11].fullYearRemainingEndOfMonth;
        const carryOverNext = Math.max(0, Math.min(2, Math.round(yearEndRemaining * 2) / 2));

        await tx.employeeAnnualLeaveConfig.upsert({
          where: {
            uq_employee_leave_year: { employeeId: row.employeeId, year: body.toYear },
          },
          update: {
            carryOverDays: carryOverNext,
            carryOverExpiryDate: nextExpiry,
            updatedById: req.user!.id,
          },
          create: {
            employeeId: row.employeeId,
            year: body.toYear,
            annualEntitlement: 12,
            carryOverDays: carryOverNext,
            carryOverExpiryDate: nextExpiry,
            notes: `Chốt chuyển tồn từ ${body.fromYear}`,
            updatedById: req.user!.id,
          },
        });
        updatedCount += 1;
      }
    });

    res.json({
      success: true,
      data: {
        fromYear: body.fromYear,
        toYear: body.toYear,
        updatedCount,
        carryOverExpiryDate: `${body.toYear}-03-31`,
      },
    });
  })
);

function getExcelCellString(cell: ExcelJS.Cell): string {
  const val = cell.value;
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'number') return String(val);
  if (val instanceof Date) return formatYMD(val);
  if (typeof val === 'object') {
    if ('result' in val && val.result !== undefined && val.result !== null) {
      if (val.result instanceof Date) return formatYMD(val.result);
      return String(val.result).trim();
    }
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText.map((r) => r.text).join('').trim();
    }
    if ('text' in val && typeof val.text === 'string') return val.text.trim();
  }
  return String(val).trim();
}

function getExcelCellNumber(cell: ExcelJS.Cell): number | null {
  const val = cell.value;
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (typeof val === 'object' && 'result' in val && typeof val.result === 'number') {
    return Number.isFinite(val.result) ? val.result : null;
  }
  const n = Number(getExcelCellString(cell));
  return Number.isFinite(n) ? n : null;
}

router.post(
  '/import-excel',
  requireAdminOrHR,
  upload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) {
      throw Errors.validation('Vui lòng chọn file Excel bảng phép (.xlsx).');
    }
    const year = Number(req.body.year) || 2027;
    const dryRun = req.body.dryRun === 'true' || req.body.dryRun === true;

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(req.file.buffer as unknown as ArrayBuffer);

    const employees = await prisma.employee.findMany({
      select: { id: true, employeeCode: true, fullName: true },
    });
    const empByCode = new Map(employees.map((e) => [e.employeeCode.trim().toUpperCase(), e]));
    const empByName = new Map(employees.map((e) => [e.fullName.trim().toLowerCase(), e]));

    const sheet = wb.getWorksheet('FULL') || wb.worksheets[0];
    if (!sheet) throw Errors.validation('Không tìm thấy sheet dữ liệu trong file Excel.');

    const matched: Array<{
      employeeId: string;
      employeeCode: string;
      fullName: string;
      contractDateYMD: string | null;
      annualEntitlement: number;
      carryOverDays: number;
    }> = [];
    const unmatched: Array<{ row: number; code: string; fullName: string }> = [];

    for (let r = 5; r <= sheet.rowCount; r++) {
      const row = sheet.getRow(r);
      const name = getExcelCellString(row.getCell(3)); // Cột C: HỌ VÀ TÊN
      const code = getExcelCellString(row.getCell(4)); // Cột D: MÃ NV
      if (!name && !code) continue;
      if (name.toUpperCase().includes('HỌ') && name.toUpperCase().includes('TÊN')) continue;

      const emp =
        (code ? empByCode.get(code.toUpperCase()) : undefined) ||
        (name ? empByName.get(name.toLowerCase()) : undefined);
      if (!emp) {
        if (name) unmatched.push({ row: r, code, fullName: name });
        continue;
      }

      // Ngày ký HĐLĐ: thử lấy cột G/H/I (ngày/tháng/năm) hoặc cột J (date/formula)
      let contractDateYMD: string | null = null;
      const dayN = getExcelCellNumber(row.getCell(7));
      const monthN = getExcelCellNumber(row.getCell(8));
      const yearN = getExcelCellNumber(row.getCell(9));
      if (dayN && monthN && yearN && yearN >= 1980 && yearN <= 2035) {
        contractDateYMD = `${Math.trunc(yearN)}-${pad2(Math.trunc(monthN))}-${pad2(Math.trunc(dayN))}`;
      } else {
        const jStr = getExcelCellString(row.getCell(10));
        if (/^\d{4}-\d{2}-\d{2}$/.test(jStr)) contractDateYMD = jStr;
      }

      const rawAnnual = getExcelCellNumber(row.getCell(12)); // Cột L: PHÉP NĂM
      const rawCarryOver = getExcelCellNumber(row.getCell(14)); // Cột N: PHÉP TỒN
      const annualEntitlement = rawAnnual !== null ? Math.max(0, Math.min(30, rawAnnual)) : 12;
      const carryOverDays = rawCarryOver !== null ? Math.max(0, Math.min(2, rawCarryOver)) : 0;

      matched.push({
        employeeId: emp.id,
        employeeCode: emp.employeeCode,
        fullName: emp.fullName,
        contractDateYMD,
        annualEntitlement,
        carryOverDays,
      });
    }

    if (!dryRun && matched.length > 0) {
      const expiryDate = buildDefaultCarryOverExpiry(year);
      await prisma.$transaction(async (tx) => {
        for (const item of matched) {
          if (item.contractDateYMD) {
            await tx.employee.update({
              where: { id: item.employeeId },
              data: { contractDate: parseYMD(item.contractDateYMD) },
            });
          }
          await tx.employeeAnnualLeaveConfig.upsert({
            where: {
              uq_employee_leave_year: { employeeId: item.employeeId, year },
            },
            update: {
              annualEntitlement: item.annualEntitlement,
              carryOverDays: item.carryOverDays,
              carryOverExpiryDate: expiryDate,
              updatedById: req.user!.id,
            },
            create: {
              employeeId: item.employeeId,
              year,
              annualEntitlement: item.annualEntitlement,
              carryOverDays: item.carryOverDays,
              carryOverExpiryDate: expiryDate,
              updatedById: req.user!.id,
            },
          });
        }
      });
    }

    res.json({
      success: true,
      data: {
        dryRun,
        year,
        matchedCount: matched.length,
        unmatchedCount: unmatched.length,
        preview: matched.slice(0, 50),
        unmatched: unmatched.slice(0, 30),
      },
    });
  })
);

router.get(
  '/export-excel',
  asyncHandler(async (req, res) => {
    const year = Number(req.query.year) || 2027;
    const month = Number(req.query.month) || 1;
    const requestedDeptId =
      typeof req.query.departmentId === 'string' ? req.query.departmentId : undefined;
    const scopedDeptId = resolveScopedDepartmentId(req, requestedDeptId);

    const data = await buildLeaveLedgerRows({
      year,
      month,
      departmentId: scopedDeptId,
      status: 'ACTIVE',
    });

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(`Phep_T${pad2(month)}_${year}`, {
      pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });

    const fixedHeaders = [
      'STT',
      'MÃ NV',
      'HỌ VÀ TÊN',
      'BỘ PHẬN',
      'NGÀY HĐLĐ',
      'PHÉP NĂM',
      'THÂM NIÊN',
      'P.TỒN',
      'TỔNG PHÉP',
    ];
    const dayHeaders = Array.from({ length: data.daysInMonth }, (_, i) => String(i + 1));
    const summaryHeaders = [
      'TN',
      'PC (THÁNG)',
      'PC (CẢ NĂM)',
      'NL',
      'NBL',
      'NT',
      'NBT',
      'NBG',
      'NỐ',
      'NCỐ',
      'NBH',
      'NTS',
      'NKL',
    ];
    const allHeaders = [...fixedHeaders, ...dayHeaders, ...summaryHeaders];

    ws.mergeCells(1, 1, 1, allHeaders.length);
    ws.getCell(1, 1).value = `BẢNG THEO DÕI PHÉP NĂM ${year} — THÁNG ${pad2(month)}/${year}`;
    ws.getCell(1, 1).font = { name: 'Arial', size: 13, bold: true };
    ws.getCell(1, 1).alignment = { horizontal: 'center', vertical: 'middle' };

    const border: Partial<ExcelJS.Borders> = {
      top: { style: 'thin', color: { argb: 'FFD4D4D8' } },
      left: { style: 'thin', color: { argb: 'FFD4D4D8' } },
      bottom: { style: 'thin', color: { argb: 'FFD4D4D8' } },
      right: { style: 'thin', color: { argb: 'FFD4D4D8' } },
    };

    const hRow = ws.getRow(3);
    hRow.height = 24;
    allHeaders.forEach((h, i) => {
      const c = hRow.getCell(i + 1);
      c.value = h;
      c.font = { name: 'Arial', size: 9, bold: true };
      c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFECFDF5' } };
      c.border = border;
    });

    ws.columns = allHeaders.map((_, idx) => {
      if (idx === 0) return { width: 5 };
      if (idx === 1) return { width: 9 };
      if (idx === 2) return { width: 24 };
      if (idx === 3) return { width: 14 };
      if (idx === 4) return { width: 12 };
      if (idx >= 5 && idx <= 8) return { width: 10 };
      if (idx >= 9 && idx < 9 + data.daysInMonth) return { width: 5.5 };
      return { width: 8 };
    });

    data.rows.forEach((row, idx) => {
      const r = ws.getRow(idx + 4);
      r.height = 19;
      const vals: Array<string | number> = [
        idx + 1,
        row.employeeCode,
        row.fullName,
        row.departmentCode,
        formatDMY(row.contractDate),
        row.config.annualEntitlement,
        row.config.seniorityDays,
        row.config.carryOverDays,
        row.config.totalEntitlement,
      ];

      for (let d = 1; d <= data.daysInMonth; d++) {
        const ymd = `${year}-${pad2(month)}-${pad2(d)}`;
        const entry = row.monthDays[ymd];
        vals.push(entry ? entry.shiftCode : '');
      }

      const sm = row.selectedMonthSummary;
      vals.push(
        sm.usedAnnualInMonth,
        sm.availableEndOfMonth,
        sm.fullYearRemainingEndOfMonth,
        sm.counts.NL,
        sm.counts.NBL,
        sm.counts.NT,
        sm.counts.NBT,
        sm.counts.NBG,
        sm.counts.NO,
        sm.counts.NCO,
        sm.counts.NBH,
        sm.counts.NTS,
        sm.counts.NKL
      );

      vals.forEach((v, cIdx) => {
        const cell = r.getCell(cIdx + 1);
        cell.value = v;
        cell.font = { name: 'Arial', size: 9, bold: cIdx === 8 || cIdx === 9 + data.daysInMonth + 1 };
        cell.border = border;
        cell.alignment = {
          horizontal: cIdx === 2 ? 'left' : 'center',
          vertical: 'middle',
        };
      });
    });

    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const filename = `BANG_PHEP_THANG_${pad2(month)}_${year}.xlsx`;
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buf);
  })
);

export const leaveLedgerRouter = router;
