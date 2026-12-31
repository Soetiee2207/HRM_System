import { Router } from 'express';
import { z } from 'zod';
import multer from 'multer';
import ExcelJS from 'exceljs';
import { EmployeeStatus, EmploymentType } from '@prisma/client';
import { prisma } from '../../config/db';
import { authenticate } from '../../middlewares/auth.middleware';
import { requireNonCaddie, requirePermission, resolveScopedDepartmentId } from '../../middlewares/rbac.middleware';
import { asyncHandler } from '../../utils/asyncHandler';
import { Errors } from '../../utils/errors';
import { recordSystemLog } from '../../utils/systemLog.util';
import {
  buildDefaultCarryOverExpiry,
  calculateEmployeeLeaveLedger,
  getContractDateYMD,
} from '../../utils/leaveBalance.util';
import {
  buildPhepNamImportPlan,
  executePhepNamImportPlan,
} from '../../utils/phepNamImport.util';
import { formatDMY, formatYMD, getCurrentWeekEndYMD, getTodayVN, getWeekByDate, parseYMD } from '../../utils/week2027.util';
import { resolveDepartmentWeekLock } from '../../utils/weekLock.util';
import {
  emitLeaveConfigChangesToBotBd,
  emitWorkScheduleChangesToBotBd,
  getBotBdDepartmentCode,
} from '../integrations/bot-bd-sync.service';
import { evaluateShift, type ShiftRuleInput } from '../../utils/shiftFormula.util';
import { sortEmployeesWithDepartment } from '../../utils/employeeSort.util';
import {
  EXCEL_COLOR_PALETTE,
  getScheduleExcelCellStyle,
} from '../../utils/excelColors.util';

const router = Router();
router.use(authenticate, requireNonCaddie);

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

const updateNoteSchema = z.object({
  year: z.coerce.number().int().min(2024).max(2035),
  notes: z.string().trim().max(255, 'Ghi chú tối đa 255 ký tự.').nullable(),
});

const upsertLeaveCellSchema = z.object({
  employeeId: z.string().uuid('Nhân sự không hợp lệ.'),
  workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày không đúng định dạng YYYY-MM-DD.'),
  shiftCode: z.string().trim().max(40).optional().default(''),
  cellNote: z.string().trim().max(255, 'Ghi chú tối đa 255 ký tự.').nullable().optional(),
  year: z.coerce.number().int().min(2024).max(2035).optional(),
  month: z.coerce.number().int().min(1).max(12).optional(),
  includeFuture: z.boolean().optional(),
});

const rolloverSchema = z.object({
  fromYear: z.coerce.number().int().min(2024).max(2034),
  toYear: z.coerce.number().int().min(2025).max(2035),
});

async function buildLeaveLedgerRows(params: {
  year: number;
  month: number;
  departmentId?: string;
  employeeId?: string;
  status?: string;
  employmentType?: string;
  search?: string;
  includeFuture?: boolean;
}) {
  if (params.month < 1 || params.month > 12) {
    throw Errors.validation('Tháng phải nằm trong khoảng 1..12.');
  }

  const todayYMD = getTodayVN();
  const currentWeekEndYMD = getCurrentWeekEndYMD(todayYMD);
  const asOfDateYMD =
    todayYMD.startsWith(`${params.year}-`) ? todayYMD : `${params.year}-12-31`;

  const yearStart = parseYMD(`${params.year}-01-01`);
  const yearEnd = parseYMD(`${params.year}-12-31`);
  const scheduleCutoffEnd = params.includeFuture
    ? yearEnd
    : parseYMD(
        currentWeekEndYMD < `${params.year}-12-31` ? currentWeekEndYMD : `${params.year}-12-31`
      );
  const daysInMonth = new Date(Date.UTC(params.year, params.month, 0)).getUTCDate();
  const monthStart = parseYMD(`${params.year}-${pad2(params.month)}-01`);
  const monthEnd = parseYMD(`${params.year}-${pad2(params.month)}-${pad2(daysInMonth)}`);

  const employees = await prisma.employee.findMany({
    where: {
      ...(params.employeeId ? { id: params.employeeId } : {}),
      ...(params.departmentId ? { departmentId: params.departmentId } : {}),
      ...(params.status && Object.values(EmployeeStatus).includes(params.status as EmployeeStatus)
        ? { status: params.status as EmployeeStatus }
        : {}),
      ...(params.employmentType &&
      Object.values(EmploymentType).includes(params.employmentType as EmploymentType)
        ? { employmentType: params.employmentType as EmploymentType }
        : {}),
      ...(params.search
        ? {
            OR: [
              { fullName: { contains: params.search, mode: 'insensitive' } },
              { employeeCode: { contains: params.search, mode: 'insensitive' } },
              { caddieNumber: { contains: params.search, mode: 'insensitive' } },
              { position: { contains: params.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    },
    select: {
      id: true,
      employeeCode: true,
      caddieNumber: true,
      fullName: true,
      position: true,
      teamName: true,
      sortOrder: true,
      employmentType: true,
      status: true,
      joinDate: true,
      contractDate: true,
      department: { select: { id: true, code: true, name: true, sortOrder: true } },
      annualLeaveConfigs: {
        where: { year: params.year },
        take: 1,
        select: {
          annualEntitlement: true,
          seniorityDaysOverride: true,
          carryOverDays: true,
          carryOverExpiryDate: true,
          notes: true,
        },
      },
      schedules: {
        where: {
          workDate: { gte: yearStart, lte: scheduleCutoffEnd },
          OR: [
            { workDate: { gte: monthStart, lte: monthEnd } },
            { isWorking: false },
            { shiftCode: { contains: '1/2P', mode: 'insensitive' } },
          ],
        },
        select: {
          workDate: true,
          shiftCode: true,
          cellNote: true,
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

  const sortedEmployees = sortEmployeesWithDepartment(employees);
  const targetMonthPrefix = `${params.year}-${pad2(params.month)}-`;

  const rows = sortedEmployees.map((emp) => {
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
      caddieNumber: emp.caddieNumber,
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

  return {
    year: params.year,
    month: params.month,
    daysInMonth,
    todayDate: todayYMD,
    currentWeekEndDate: currentWeekEndYMD,
    rows,
  };
}

router.get(
  '/',
  requirePermission('leave_ledger.view'),
  asyncHandler(async (req, res) => {
    const year = Number(req.query.year) || 2027;
    const month = Number(req.query.month) || 1;
    const requestedDeptId =
      typeof req.query.departmentId === 'string' ? req.query.departmentId : undefined;
    const scopedDeptId = resolveScopedDepartmentId(req, requestedDeptId);
    const status = typeof req.query.status === 'string' ? req.query.status : 'ACTIVE';
    const employmentType =
      typeof req.query.employmentType === 'string' ? req.query.employmentType : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const includeFuture = req.query.includeFuture === 'true';

    const result = await buildLeaveLedgerRows({
      year,
      month,
      departmentId: scopedDeptId,
      status: status === 'ALL' ? undefined : status,
      employmentType,
      search,
      includeFuture,
    });

    res.json({
      success: true,
      data: {
        year: result.year,
        month: result.month,
        daysInMonth: result.daysInMonth,
        todayDate: result.todayDate,
        currentWeekEndDate: result.currentWeekEndDate,
        rows: result.rows.map(({ _fullCalc, ...rest }) => rest),
      },
    });
  })
);

router.get(
  '/employee/:employeeId',
  requirePermission('leave_ledger.view'),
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
          caddieNumber: emp.caddieNumber,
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
  requirePermission('leave_ledger.edit', 'leave_ledger.manage'),
  asyncHandler(async (req, res) => {
    const employeeId = String(req.params.employeeId);
    const body = updateConfigSchema.parse(req.body);

    const emp = await prisma.employee.findUnique({
      where: { id: employeeId },
      include: { department: { select: { code: true } } },
    });
    if (!emp) throw Errors.notFound('Không tìm thấy nhân sự.');

    resolveScopedDepartmentId(req, emp.departmentId);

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

    await recordSystemLog({
      req,
      module: 'LEAVE_LEDGER',
      action: 'UPDATE_LEAVE_CONFIG',
      targetType: 'Employee',
      targetId: employeeId,
      targetLabel: `${emp.fullName} (${emp.employeeCode}) — ${body.year}`,
      summary: `Cập nhật cấu hình phép năm ${body.year} cho ${emp.fullName} (phép tồn: ${Number(saved.carryOverDays)} ngày)`,
      metadata: {
        year: body.year,
        annualEntitlement: Number(saved.annualEntitlement),
        carryOverDays: Number(saved.carryOverDays),
      },
    });

    const { emitLeaveConfigChangesToBotBd, getBotBdDepartmentCode } = await import(
      '../integrations/bot-bd-sync.service'
    );
    if (emp.department?.code === getBotBdDepartmentCode()) {
      emitLeaveConfigChangesToBotBd([
        {
          employeeCode: emp.employeeCode,
          fullName: emp.fullName,
          year: body.year,
          contractDate: body.contractDate ?? (emp.contractDate ? formatYMD(emp.contractDate) : null),
          annualEntitlementDays: Number(saved.annualEntitlement),
          seniorityDaysOverride:
            saved.seniorityDaysOverride !== null ? Number(saved.seniorityDaysOverride) : null,
          carryOverDays: Number(saved.carryOverDays),
          carryOverExpiryDate: formatYMD(saved.carryOverExpiryDate),
          notes: saved.notes,
          updatedAt: saved.updatedAt.toISOString(),
        },
      ]);
    }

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

router.patch(
  '/note/:employeeId',
  requirePermission('leave_ledger.edit', 'leave_ledger.manage'),
  asyncHandler(async (req, res) => {
    const employeeId = String(req.params.employeeId);
    const body = updateNoteSchema.parse(req.body);

    const emp = await prisma.employee.findUnique({
      where: { id: employeeId },
      include: { department: { select: { code: true } } },
    });
    if (!emp) throw Errors.notFound('Không tìm thấy nhân sự.');

    resolveScopedDepartmentId(req, emp.departmentId);

    const normalizedNote = body.notes && body.notes.trim().length > 0 ? body.notes.trim() : null;
    const saved = await prisma.employeeAnnualLeaveConfig.upsert({
      where: {
        uq_employee_leave_year: { employeeId, year: body.year },
      },
      update: {
        notes: normalizedNote,
        updatedById: req.user!.id,
      },
      create: {
        employeeId,
        year: body.year,
        annualEntitlement: 12,
        carryOverDays: 0,
        carryOverExpiryDate: buildDefaultCarryOverExpiry(body.year),
        notes: normalizedNote,
        updatedById: req.user!.id,
      },
    });

    void recordSystemLog({
      req,
      module: 'LEAVE_LEDGER',
      action: normalizedNote ? 'UPDATE_LEAVE_NOTE' : 'DELETE_LEAVE_NOTE',
      targetType: 'Employee',
      targetId: employeeId,
      targetLabel: `${emp.fullName} (${emp.employeeCode}) — ${body.year}`,
      summary: normalizedNote
        ? `Cập nhật ghi chú bảng phép năm ${body.year} cho ${emp.fullName}: "${normalizedNote}"`
        : `Xóa ghi chú bảng phép năm ${body.year} của ${emp.fullName}`,
    }).catch((err) => {
      console.error('[SystemLog] background write failed:', err);
    });

    const { emitLeaveConfigChangesToBotBd, getBotBdDepartmentCode } = await import(
      '../integrations/bot-bd-sync.service'
    );
    if (emp.department?.code === getBotBdDepartmentCode()) {
      emitLeaveConfigChangesToBotBd([
        {
          employeeCode: emp.employeeCode,
          fullName: emp.fullName,
          year: body.year,
          notes: saved.notes,
          updatedAt: saved.updatedAt.toISOString(),
        },
      ]);
    }

    res.json({
      success: true,
      data: {
        employeeId,
        year: body.year,
        notes: saved.notes ?? null,
      },
    });
  })
);

router.put(
  '/cell',
  requirePermission('leave_ledger.edit', 'leave_ledger.manage'),
  asyncHandler(async (req, res) => {
    const body = upsertLeaveCellSchema.parse(req.body);
    const emp = await prisma.employee.findUnique({
      where: { id: body.employeeId },
      include: {
        department: {
          include: {
            shiftRules: true,
          },
        },
      },
    });
    if (!emp) throw Errors.notFound('Không tìm thấy nhân sự.');

    resolveScopedDepartmentId(req, emp.departmentId);

    const canOverrideLock =
      req.user!.role === 'ADMIN' || req.user!.role === 'HR_MANAGER';
    if (!canOverrideLock) {
      const targetYearGuess = Number(body.workDate.slice(0, 4)) || 2027;
      const week =
        getWeekByDate(body.workDate, targetYearGuess) ??
        getWeekByDate(body.workDate, targetYearGuess + 1);
      if (week) {
        const lockRec = await prisma.weekDepartmentLock.findUnique({
          where: {
            uq_year_week_dept_lock: {
              year: week.year,
              weekNumber: week.weekNumber,
              departmentId: emp.departmentId,
            },
          },
        });
        const resolved = resolveDepartmentWeekLock({
          week,
          todayYMD: getTodayVN(),
          role: req.user!.role,
          lockRecord: lockRec,
          canEditPastWeek: false,
        });
        if (!resolved.canEdit) {
          throw Errors.weekLocked(
            `Tuần ${week.weekNumber} của ${emp.department.code} đang khóa. Không thể sửa ô trên Bảng phép năm.`,
          );
        }
      }
    }

    const workDateObj = parseYMD(body.workDate);
    const trimmedCode = body.shiftCode.trim();

    const existing = await prisma.dailySchedule.findUnique({
      where: {
        uq_employee_work_date: {
          employeeId: emp.id,
          workDate: workDateObj,
        },
      },
    });

    const targetYear = body.year ?? Number(body.workDate.slice(0, 4));
    const targetMonth = body.month ?? Number(body.workDate.slice(5, 7));
    const currentWeekEndYMD = getCurrentWeekEndYMD();
    const shouldIncludeFuture = body.includeFuture ?? body.workDate > currentWeekEndYMD;

    if (!trimmedCode) {
      if (existing) {
        await prisma.dailySchedule.delete({ where: { id: existing.id } });
        if (emp.department.code === getBotBdDepartmentCode()) {
          await emitWorkScheduleChangesToBotBd([
            {
              employeeCode: emp.employeeCode,
              fullName: emp.fullName,
              workDate: body.workDate,
              shiftCode: '',
              deleted: true,
              updatedAt: new Date().toISOString(),
            },
          ]);
        }
        void recordSystemLog({
          req,
          module: 'LEAVE_LEDGER',
          action: 'DELETE_LEAVE_CELL',
          targetType: 'DailySchedule',
          targetId: existing.id,
          targetLabel: `${emp.fullName} (${emp.employeeCode}) — ${body.workDate}`,
          summary: `Xóa ô ngày ${body.workDate} (mã cũ: ${existing.shiftCode}) trên Bảng phép năm`,
        }).catch((err) => {
          console.error('[SystemLog] background write failed:', err);
        });
      }
      const single = await buildLeaveLedgerRows({
        year: targetYear,
        month: targetMonth,
        employeeId: emp.id,
        includeFuture: shouldIncludeFuture,
      });
      const updatedRow = single.rows[0]
        ? (({ _fullCalc, ...rest }) => rest)(single.rows[0])
        : null;
      return res.json({
        success: true,
        data: { deleted: true, employeeId: emp.id, workDate: body.workDate, updatedRow },
      });
    }

    const deptRules: ShiftRuleInput[] = emp.department.shiftRules.map((r) => ({
      shiftCode: r.shiftCode,
      category: r.category,
      countsAsWork: r.countsAsWork,
      workDaysWeight: Number(r.workDaysWeight),
      countsAsLunch: r.countsAsLunch,
      countsAsDinner: r.countsAsDinner,
      description: r.description,
    }));

    const evaluated = evaluateShift({
      departmentCode: emp.department.code,
      rawShiftCode: trimmedCode,
      departmentRules: deptRules,
      includeInLunch: emp.includeInLunch,
      includeInDinner: emp.includeInDinner,
      manualMealOverride: null,
    });

    const resolvedNote =
      body.cellNote !== undefined
        ? body.cellNote && body.cellNote.trim().length > 0
          ? body.cellNote.trim()
          : null
        : existing?.cellNote ?? null;

    const saved = await prisma.dailySchedule.upsert({
      where: {
        uq_employee_work_date: {
          employeeId: emp.id,
          workDate: workDateObj,
        },
      },
      update: {
        shiftCode: evaluated.normalizedCode,
        isWorking: evaluated.isWorking,
        workUnits: evaluated.workUnits,
        hasLunch: evaluated.hasLunch,
        hasDinner: evaluated.hasDinner,
        isManualMealOverride: false,
        cellNote: resolvedNote,
        updatedById: req.user!.id,
      },
      create: {
        employeeId: emp.id,
        workDate: workDateObj,
        shiftCode: evaluated.normalizedCode,
        isWorking: evaluated.isWorking,
        workUnits: evaluated.workUnits,
        hasLunch: evaluated.hasLunch,
        hasDinner: evaluated.hasDinner,
        isManualMealOverride: false,
        cellNote: resolvedNote,
        updatedById: req.user!.id,
      },
    });

    if (emp.department.code === getBotBdDepartmentCode()) {
      await emitWorkScheduleChangesToBotBd([
        {
          employeeCode: emp.employeeCode,
          fullName: emp.fullName,
          workDate: body.workDate,
          shiftCode: saved.shiftCode,
          cellNote: saved.cellNote ?? null,
          hasLunch: saved.hasLunch,
          hasDinner: saved.hasDinner,
          isManualMealOverride: false,
          updatedAt: saved.updatedAt.toISOString(),
        },
      ]);
    }

    void recordSystemLog({
      req,
      module: 'LEAVE_LEDGER',
      action: 'UPDATE_LEAVE_CELL',
      targetType: 'DailySchedule',
      targetId: saved.id,
      targetLabel: `${emp.fullName} (${emp.employeeCode}) — ${body.workDate}`,
      summary: `Cập nhật ô ${body.workDate} trên Bảng phép năm: ${existing?.shiftCode || 'Trống'} → ${saved.shiftCode}${resolvedNote ? ` (Ghi chú: "${resolvedNote}")` : ''}`,
    }).catch((err) => {
      console.error('[SystemLog] background write failed:', err);
    });

    const single = await buildLeaveLedgerRows({
      year: targetYear,
      month: targetMonth,
      employeeId: emp.id,
      includeFuture: shouldIncludeFuture,
    });
    const updatedRow = single.rows[0]
      ? (({ _fullCalc, ...rest }) => rest)(single.rows[0])
      : null;

    res.json({
      success: true,
      data: {
        employeeId: saved.employeeId,
        workDate: body.workDate,
        shiftCode: saved.shiftCode,
        cellNote: saved.cellNote ?? null,
        updatedRow,
      },
    });
  })
);

router.post(
  '/rollover',
  requirePermission('leave_ledger.manage'),
  asyncHandler(async (req, res) => {
    const body = rolloverSchema.parse(req.body);
    if (body.toYear !== body.fromYear + 1) {
      throw Errors.validation('Năm chuyển tiếp phải là năm kế tiếp (toYear = fromYear + 1).');
    }

    const fromData = await buildLeaveLedgerRows({
      year: body.fromYear,
      month: 12,
      status: 'ACTIVE',
      includeFuture: true,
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

    const bdDeptCode = getBotBdDepartmentCode();
    const bdRolloverItems = fromData.rows
      .filter((r) => r.departmentCode === bdDeptCode)
      .map((r) => {
        const yearEndRemaining = r._fullCalc.months[11].fullYearRemainingEndOfMonth;
        const carryOverNext = Math.max(0, Math.min(2, Math.round(yearEndRemaining * 2) / 2));
        return {
          employeeCode: r.employeeCode,
          fullName: r.fullName,
          year: body.toYear,
          contractDate: r.contractDate,
          annualEntitlementDays: 12,
          carryOverDays: carryOverNext,
          carryOverExpiryDate: `${body.toYear}-03-31`,
          notes: `Chốt chuyển tồn từ ${body.fromYear}`,
          updatedAt: new Date().toISOString(),
        };
      });
    if (bdRolloverItems.length > 0) {
      await emitLeaveConfigChangesToBotBd(bdRolloverItems);
    }

    await recordSystemLog({
      req,
      module: 'LEAVE_LEDGER',
      action: 'ROLLOVER_CARRYOVER',
      severity: 'WARNING',
      targetType: 'LeaveLedger',
      targetLabel: `${body.fromYear} → ${body.toYear}`,
      summary: `Chốt chuyển tồn phép năm ${body.fromYear} sang ${body.toYear} cho ${updatedCount} nhân sự`,
      metadata: { fromYear: body.fromYear, toYear: body.toYear, updatedCount },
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

router.post(
  '/import-excel',
  requirePermission('leave_ledger.manage'),
  upload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) {
      throw Errors.validation('Vui lòng chọn file Excel bảng phép (.xlsx).');
    }
    const year = Number(req.body.year) || 2027;
    const dryRun = req.body.dryRun === 'true' || req.body.dryRun === true;
    const createMissing = req.body.createMissing !== 'false' && req.body.createMissing !== false;

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(req.file.buffer as unknown as ArrayBuffer);

    const plan = await buildPhepNamImportPlan({
      prisma,
      workbook: wb,
      primaryYear: year,
      syncYears: [year],
      createMissing,
    });

    if (!dryRun) {
      await executePhepNamImportPlan({
        prisma,
        plan,
        updatedById: req.user!.id,
      });
      const bdDeptCode = getBotBdDepartmentCode();
      const bdConfigs = await prisma.employeeAnnualLeaveConfig.findMany({
        where: { year, employee: { department: { code: bdDeptCode } } },
        include: { employee: { select: { employeeCode: true, fullName: true, contractDate: true } } },
      });
      if (bdConfigs.length > 0) {
        await emitLeaveConfigChangesToBotBd(
          bdConfigs.map((c) => ({
            employeeCode: c.employee.employeeCode,
            fullName: c.employee.fullName,
            year: c.year,
            contractDate: c.employee.contractDate ? formatYMD(c.employee.contractDate) : null,
            annualEntitlementDays: Number(c.annualEntitlement),
            seniorityDaysOverride:
              c.seniorityDaysOverride !== null ? Number(c.seniorityDaysOverride) : null,
            carryOverDays: Number(c.carryOverDays),
            carryOverExpiryDate: formatYMD(c.carryOverExpiryDate),
            notes: c.notes,
            updatedAt: c.updatedAt.toISOString(),
          })),
        );
      }
      await recordSystemLog({
        req,
        module: 'LEAVE_LEDGER',
        action: 'IMPORT_LEAVE_LEDGER_EXCEL',
        severity: 'WARNING',
        targetType: 'LeaveLedger',
        targetLabel: req.file.originalname,
        summary: `Import bảng phép năm ${year} từ ${req.file.originalname} (cập nhật ${plan.updateCount}, tạo mới ${plan.createCount})`,
        metadata: { year, updateCount: plan.updateCount, createCount: plan.createCount },
      });
    }

    res.json({
      success: true,
      data: {
        dryRun,
        year,
        sheetName: plan.sheetName,
        totalDataRows: plan.totalDataRows,
        skippedCaddiesCount: plan.skippedCaddiesCount,
        matchedCount: plan.updateCount + plan.createCount,
        updateCount: plan.updateCount,
        createCount: plan.createCount,
        unmatchedCount: plan.skippedMissingCodeCount + plan.unknownDepts.length,
        duplicateCodesInFile: plan.duplicateCodesInFile,
        missingContractDateCount: plan.missingContractDateRows.length,
        preview: plan.actions
          .filter((a) => a.action !== 'SKIP_MISSING_CODE')
          .slice(0, 60)
          .map((a) => ({
            action: a.action,
            oldEmployeeCode: a.oldEmployeeCode,
            employeeCode: a.newEmployeeCode,
            fullName: a.fullName,
            deptCode: a.deptCode,
            contractDateYMD: a.contractDateYMD,
            seniorityDays: a.seniorityDays,
            annualEntitlement: a.annualEntitlement,
            carryOverDays: a.carryOverDays,
          })),
        unmatched: plan.missingCodeRows.slice(0, 20),
      },
    });
  })
);

router.get(
  '/export-excel',
  requirePermission('leave_ledger.view'),
  asyncHandler(async (req, res) => {
    const year = Number(req.query.year) || 2027;
    const month = Number(req.query.month) || 1;
    const requestedDeptId =
      typeof req.query.departmentId === 'string' ? req.query.departmentId : undefined;
    const scopedDeptId = resolveScopedDepartmentId(req, requestedDeptId);
    const includeFuture = req.query.includeFuture !== 'false';

    const data = await buildLeaveLedgerRows({
      year,
      month,
      departmentId: scopedDeptId,
      status: 'ACTIVE',
      includeFuture,
    });

    const rawStartDay = req.query.startDay !== undefined ? Number(req.query.startDay) : NaN;
    const rawEndDay = req.query.endDay !== undefined ? Number(req.query.endDay) : NaN;
    const hasDayRange =
      Number.isInteger(rawStartDay) &&
      Number.isInteger(rawEndDay) &&
      rawStartDay >= 1 &&
      rawEndDay >= rawStartDay;
    const clampedStart = hasDayRange ? Math.min(rawStartDay, data.daysInMonth) : 1;
    const clampedEnd = hasDayRange ? Math.min(rawEndDay, data.daysInMonth) : data.daysInMonth;
    const exportDays = Array.from(
      { length: Math.max(0, clampedEnd - clampedStart + 1) },
      (_, i) => clampedStart + i
    );
    const isPartialRange = exportDays.length > 0 && exportDays.length < data.daysInMonth;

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
    const dayHeaders = exportDays.map((d) => String(d));
    const hasCumulativeCol = month >= 2;
    const cumulativeHeader = `TN1${month}`;
    const summaryHeaders = [
      'TN',
      ...(hasCumulativeCol ? [cumulativeHeader] : []),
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
      'GHI CHÚ',
    ];
    const allHeaders = [...fixedHeaders, ...dayHeaders, ...summaryHeaders];

    ws.mergeCells(1, 1, 1, allHeaders.length);
    const rangeSuffix = isPartialRange
      ? ` (${pad2(exportDays[0])}/${pad2(month)} – ${pad2(exportDays[exportDays.length - 1])}/${pad2(month)}/${year})`
      : '';
    ws.getCell(1, 1).value = `BẢNG THEO DÕI PHÉP NĂM ${year} — THÁNG ${pad2(month)}/${year}${rangeSuffix}`;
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
      if (idx >= 9 && idx < 9 + exportDays.length) return { width: 5.5 };
      if (idx === allHeaders.length - 1) return { width: 24 };
      return { width: 8 };
    });

    const getAnnualLeaveDayWeight = (rawCode?: string | null): number => {
      const code = (rawCode ?? '').trim().toUpperCase();
      if (!code) return 0;
      if (code === 'NP' || code === 'P' || code === 'P1') return 1;
      if (
        code === '1/2P' ||
        code === '1/2 NP' ||
        code === '1/2NP' ||
        code === '0.5P' ||
        code === '0,5P' ||
        code.includes('1/2P') ||
        code.includes('1/2 NP') ||
        code.includes('1/2NP') ||
        code.includes('NỬA PHÉP')
      ) {
        return 0.5;
      }
      return 0;
    };

    type DeptGroup = {
      departmentId: string;
      departmentCode: string;
      departmentName: string;
      rows: typeof data.rows;
    };
    const deptGroups: DeptGroup[] = [];
    const deptMap = new Map<string, DeptGroup>();
    for (const r of data.rows) {
      let g = deptMap.get(r.departmentId);
      if (!g) {
        g = {
          departmentId: r.departmentId,
          departmentCode: r.departmentCode,
          departmentName: r.departmentName,
          rows: [],
        };
        deptMap.set(r.departmentId, g);
        deptGroups.push(g);
      }
      g.rows.push(r);
    }

    const totalCols = allHeaders.length;
    const tnColIndex = 9 + exportDays.length;
    const pcColIndex = tnColIndex + (hasCumulativeCol ? 2 : 1);
    const makeEmptySummary = () => ({
      daily: Array<number>(exportDays.length).fill(0),
      TN: 0,
      TN1x: 0,
      PC_M: 0,
      PC_Y: 0,
      NL: 0,
      NBL: 0,
      NT: 0,
      NBT: 0,
      NBG: 0,
      NO: 0,
      NCO: 0,
      NBH: 0,
      NTS: 0,
      NKL: 0,
    });
    const companyTotal = makeEmptySummary();

    let curRowIdx = 4;
    deptGroups.forEach((group, gIdx) => {
      // Department header strip
      ws.mergeCells(curRowIdx, 1, curRowIdx, totalCols);
      const deptHeaderRow = ws.getRow(curRowIdx);
      deptHeaderRow.height = 20;
      const dhCell = deptHeaderRow.getCell(1);
      dhCell.value = `${group.departmentCode} — ${group.departmentName} (${group.rows.length} NV)`;
      dhCell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF064E3B' } };
      dhCell.alignment = { horizontal: 'left', vertical: 'middle' };
      for (let c = 1; c <= totalCols; c++) {
        const cell = deptHeaderRow.getCell(c);
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE6F4EA' } };
        cell.border = border;
      }
      curRowIdx++;

      const deptTotal = makeEmptySummary();

      group.rows.forEach((row, idx) => {
        const r = ws.getRow(curRowIdx);
        r.height = 19;
        const displayName = row.caddieNumber
          ? `${row.fullName} (#${row.caddieNumber})`
          : row.fullName;
        const vals: Array<string | number> = [
          idx + 1,
          row.employeeCode,
          displayName,
          row.departmentCode,
          formatDMY(row.contractDate),
          row.config.annualEntitlement,
          row.config.seniorityDays,
          row.config.carryOverDays,
          row.config.totalEntitlement,
        ];

        exportDays.forEach((d, dIdx) => {
          const ymd = `${year}-${pad2(month)}-${pad2(d)}`;
          const entry = row.monthDays[ymd];
          const code = entry ? entry.shiftCode : '';
          vals.push(code);
          const w = getAnnualLeaveDayWeight(code);
          if (w > 0) {
            deptTotal.daily[dIdx] += w;
            companyTotal.daily[dIdx] += w;
          }
        });

        const sm = row.selectedMonthSummary;
        deptTotal.TN += sm.usedAnnualInMonth;
        deptTotal.TN1x += sm.cumulativeUsedAnnual;
        deptTotal.PC_M += sm.availableEndOfMonth;
        deptTotal.PC_Y += sm.fullYearRemainingEndOfMonth;
        deptTotal.NL += sm.counts.NL;
        deptTotal.NBL += sm.counts.NBL;
        deptTotal.NT += sm.counts.NT;
        deptTotal.NBT += sm.counts.NBT;
        deptTotal.NBG += sm.counts.NBG;
        deptTotal.NO += sm.counts.NO;
        deptTotal.NCO += sm.counts.NCO;
        deptTotal.NBH += sm.counts.NBH;
        deptTotal.NTS += sm.counts.NTS;
        deptTotal.NKL += sm.counts.NKL;

        companyTotal.TN += sm.usedAnnualInMonth;
        companyTotal.TN1x += sm.cumulativeUsedAnnual;
        companyTotal.PC_M += sm.availableEndOfMonth;
        companyTotal.PC_Y += sm.fullYearRemainingEndOfMonth;
        companyTotal.NL += sm.counts.NL;
        companyTotal.NBL += sm.counts.NBL;
        companyTotal.NT += sm.counts.NT;
        companyTotal.NBT += sm.counts.NBT;
        companyTotal.NBG += sm.counts.NBG;
        companyTotal.NO += sm.counts.NO;
        companyTotal.NCO += sm.counts.NCO;
        companyTotal.NBH += sm.counts.NBH;
        companyTotal.NTS += sm.counts.NTS;
        companyTotal.NKL += sm.counts.NKL;

        vals.push(
          sm.usedAnnualInMonth,
          ...(hasCumulativeCol ? [sm.cumulativeUsedAnnual] : []),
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
          sm.counts.NKL,
          row.config.notes ?? ''
        );

        vals.forEach((v, cIdx) => {
          const cell = r.getCell(cIdx + 1);
          cell.value = v;
          cell.border = border;
          cell.alignment = {
            horizontal: cIdx === 2 || cIdx === totalCols - 1 ? 'left' : 'center',
            vertical: 'middle',
          };
          const dayEndCol = 9 + exportDays.length;
          if (cIdx >= 9 && cIdx < dayEndCol) {
            const style = getScheduleExcelCellStyle(String(v ?? ''));
            cell.fill = {
              type: 'pattern',
              pattern: 'solid',
              fgColor: { argb: style.fillArgb },
            };
            cell.font = {
              name: 'Arial',
              size: 9,
              bold: style.bold,
              color: { argb: style.fontArgb },
            };
          } else if (cIdx === 8) {
            cell.fill = {
              type: 'pattern',
              pattern: 'solid',
              fgColor: { argb: EXCEL_COLOR_PALETTE.emerald50 },
            };
            cell.font = {
              name: 'Arial',
              size: 9,
              bold: true,
              color: { argb: EXCEL_COLOR_PALETTE.emerald900 },
            };
          } else if (cIdx === pcColIndex || cIdx === pcColIndex + 1) {
            cell.fill = {
              type: 'pattern',
              pattern: 'solid',
              fgColor: {
                argb:
                  typeof v === 'number' && v < 0
                    ? EXCEL_COLOR_PALETTE.red100
                    : EXCEL_COLOR_PALETTE.emerald50,
              },
            };
            cell.font = {
              name: 'Arial',
              size: 9,
              bold: true,
              color: {
                argb:
                  typeof v === 'number' && v < 0
                    ? EXCEL_COLOR_PALETTE.red800
                    : EXCEL_COLOR_PALETTE.emerald900,
              },
            };
          } else if (cIdx === tnColIndex || (hasCumulativeCol && cIdx === tnColIndex + 1)) {
            cell.fill = {
              type: 'pattern',
              pattern: 'solid',
              fgColor: { argb: EXCEL_COLOR_PALETTE.amber50 },
            };
            cell.font = {
              name: 'Arial',
              size: 9,
              bold: true,
              color: { argb: EXCEL_COLOR_PALETTE.amber900 },
            };
          } else {
            cell.font = { name: 'Arial', size: 9, bold: cIdx === 8 || cIdx === pcColIndex };
          }
        });
        curRowIdx++;
      });

      // Department total row (annual leave count per day)
      const sumRow = ws.getRow(curRowIdx);
      sumRow.height = 20;
      const sumVals: Array<string | number> = [
        '',
        '',
        `TỔNG NGHỈ PHÉP — ${group.departmentCode}`,
        `${group.rows.length} NV`,
        '',
        '',
        '',
        '',
        '',
        ...deptTotal.daily.map((v) => (v > 0 ? v : '')),
        deptTotal.TN,
        ...(hasCumulativeCol ? [deptTotal.TN1x] : []),
        deptTotal.PC_M,
        deptTotal.PC_Y,
        deptTotal.NL || '',
        deptTotal.NBL || '',
        deptTotal.NT || '',
        deptTotal.NBT || '',
        deptTotal.NBG || '',
        deptTotal.NO || '',
        deptTotal.NCO || '',
        deptTotal.NBH || '',
        deptTotal.NTS || '',
        deptTotal.NKL || '',
        '',
      ];
      sumVals.forEach((v, cIdx) => {
        const cell = sumRow.getCell(cIdx + 1);
        cell.value = v;
        cell.font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FF064E3B' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD1FAE5' } };
        cell.border = border;
        cell.alignment = {
          horizontal: cIdx === 2 ? 'left' : 'center',
          vertical: 'middle',
        };
      });
      curRowIdx++;

      // Spacer row between departments
      if (gIdx < deptGroups.length - 1) {
        const spacer = ws.getRow(curRowIdx);
        spacer.height = 12;
        curRowIdx++;
      }
    });

    if (deptGroups.length > 1) {
      const grandRow = ws.getRow(curRowIdx);
      grandRow.height = 22;
      const grandVals: Array<string | number> = [
        '',
        '',
        'TỔNG TOÀN CÔNG TY',
        `${data.rows.length} NV`,
        '',
        '',
        '',
        '',
        '',
        ...companyTotal.daily.map((v) => (v > 0 ? v : '')),
        companyTotal.TN,
        ...(hasCumulativeCol ? [companyTotal.TN1x] : []),
        companyTotal.PC_M,
        companyTotal.PC_Y,
        companyTotal.NL || '',
        companyTotal.NBL || '',
        companyTotal.NT || '',
        companyTotal.NBT || '',
        companyTotal.NBG || '',
        companyTotal.NO || '',
        companyTotal.NCO || '',
        companyTotal.NBH || '',
        companyTotal.NTS || '',
        companyTotal.NKL || '',
        '',
      ];
      grandVals.forEach((v, cIdx) => {
        const cell = grandRow.getCell(cIdx + 1);
        cell.value = v;
        cell.font = { name: 'Arial', size: 9.5, bold: true, color: { argb: 'FF09090B' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE4E4E7' } };
        cell.border = border;
        cell.alignment = {
          horizontal: cIdx === 2 ? 'left' : 'center',
          vertical: 'middle',
        };
      });
    }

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
