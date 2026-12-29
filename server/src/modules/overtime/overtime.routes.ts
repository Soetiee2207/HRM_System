import { Request, Router } from 'express';
import ExcelJS from 'exceljs';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/db';
import { authenticate } from '../../middlewares/auth.middleware';
import {
  hasPermission,
  isAdminOrHR,
  requireNonCaddie,
  requirePermission,
  resolveScopedDepartmentId,
} from '../../middlewares/rbac.middleware';
import { asyncHandler } from '../../utils/asyncHandler';
import { Errors } from '../../utils/errors';
import { createHrNotification } from '../../utils/hrNotification.util';
import { dispatchPushForNotification } from '../push/push.service';
import { recordSystemLog } from '../../utils/systemLog.util';
import { formatDMY, formatYMD, getWeekByDate, parseYMD } from '../../utils/week2027.util';
import { sortEmployeesByPosition } from '../../utils/employeeSort.util';
import { getTimesheetPeriod } from '../timesheets/timesheet.util';
import {
  EXCEL_COLOR_PALETTE,
  getOvertimeCalendarExcelCellStyle,
} from '../../utils/excelColors.util';
import {
  aggregateOvertimeByEmployee,
  calculateOvertimeHours,
  getOvertimePeriodKey,
  hasOvertimeOverlap,
} from './overtime.util';
import {
  computePeriodOpeningBalance,
  getEmployeeCompOffBreakdown,
  recomputeEmployeeCompOffBalance,
} from './compOffBalance.util';

const router = Router();
router.use(authenticate, requireNonCaddie);

const hhmmSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):([0-5]\d)$/, 'Giờ phải đúng định dạng HH:mm (VD: 17:30).');

const createOvertimeSchema = z.object({
  employeeIds: z.array(z.string().uuid()).min(1, 'Vui lòng chọn ít nhất 1 nhân sự.').max(50),
  workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày không đúng định dạng YYYY-MM-DD.'),
  startTime: hhmmSchema,
  endTime: hhmmSchema,
  reason: z.string().trim().min(3, 'Vui lòng nhập lý do tăng ca (tối thiểu 3 ký tự).').max(500),
  approveImmediately: z.boolean().optional().default(false),
});

const createDeductSchema = z.object({
  employeeIds: z.array(z.string().uuid()).min(1, 'Vui lòng chọn ít nhất 1 nhân sự.').max(50),
  workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày không đúng định dạng YYYY-MM-DD.'),
  hours: z.coerce.number().min(0.5, 'Tối thiểu 0.5 giờ.').max(24, 'Tối đa 24 giờ.'),
  reason: z.string().trim().min(3, 'Vui lòng nhập lý do trừ bù giờ (tối thiểu 3 ký tự).').max(500),
  approveImmediately: z.boolean().optional().default(false),
  allowNegative: z.boolean().optional().default(false),
});

const updateOvertimeSchema = z.object({
  employeeId: z.string().uuid('Nhân sự không hợp lệ.').optional(),
  workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày không đúng định dạng YYYY-MM-DD.').optional(),
  startTime: hhmmSchema.optional(),
  endTime: hhmmSchema.optional(),
  hours: z.coerce.number().min(0.5, 'Tối thiểu 0.5 giờ.').max(24, 'Tối đa 24 giờ.').optional(),
  reason: z.string().trim().min(3, 'Lý do tối thiểu 3 ký tự.').max(500).optional(),
});

const approveNoteSchema = z.object({
  reviewNote: z.string().trim().max(255).optional().nullable(),
});

const rejectNoteSchema = z.object({
  reviewNote: z.string().trim().min(3, 'Vui lòng nhập lý do từ chối (tối thiểu 3 ký tự).').max(255),
});

const batchApproveSchema = z.object({
  ids: z.array(z.string().uuid()).min(1, 'Vui lòng chọn ít nhất 1 phiếu.').max(100),
  reviewNote: z.string().trim().max(255).optional().nullable(),
});

const batchRejectSchema = z.object({
  ids: z.array(z.string().uuid()).min(1, 'Vui lòng chọn ít nhất 1 phiếu.').max(100),
  reviewNote: z.string().trim().min(3, 'Vui lòng nhập lý do từ chối (tối thiểu 3 ký tự).').max(255),
});

const periodLockSchema = z.object({
  year: z.coerce.number().int().min(2025).max(2035),
  month: z.coerce.number().int().min(1).max(12),
  isLocked: z.boolean(),
  note: z.string().trim().max(255).optional().nullable(),
});

const carryoverUpsertSchema = z.object({
  employeeId: z.string().uuid('Nhân sự không hợp lệ.'),
  year: z.coerce.number().int().min(2025).max(2035),
  carryOverHours: z.coerce.number().min(-500, 'Giá trị không hợp lệ.').max(2000, 'Tối đa 2000 giờ.'),
  note: z.string().trim().max(255).optional().nullable(),
});

function pad2(n: number) {
  return String(n).padStart(2, '0');
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

function getDateRangeForOvertimeFilter(year: number, month?: number) {
  if (month && month >= 1 && month <= 12) {
    const period = getTimesheetPeriod(year, month);
    return {
      period,
      gte: parseYMD(period.startDate),
      lte: parseYMD(period.endDate),
    };
  }
  // Full overtime year follows 21/12/(year-1) -> 20/12/year
  return {
    period: null,
    gte: parseYMD(`${year - 1}-12-21`),
    lte: parseYMD(`${year}-12-20`),
  };
}

async function assertOvertimePeriodUnlocked(workDateYMD: string) {
  const { year, month } = getOvertimePeriodKey(workDateYMD);
  const lock = await prisma.overtimePeriodLock.findUnique({
    where: { uq_overtime_period_lock: { year, month } },
  });
  if (lock?.isLocked) {
    const p = getTimesheetPeriod(year, month);
    throw Errors.weekLocked(
      `Kỳ Tăng ca & Nghỉ bù T${pad2(month)}/${year} (${formatDMY(p.startDate)} – ${formatDMY(p.endDate)}) đã bị chốt khóa.`
    );
  }
}

function serializeOvertime(rec: {
  id: string;
  employeeId: string;
  departmentId: string;
  workDate: Date;
  year: number;
  weekNumber: number;
  startTime: string;
  endTime: string;
  hours: Prisma.Decimal;
  multiplier: Prisma.Decimal;
  entryType: string;
  compensationType: string;
  reason: string;
  status: string;
  reviewedAt: Date | null;
  reviewNote: string | null;
  createdAt: Date;
  employee: { id: string; employeeCode: string; fullName: string; position: string };
  department: { id: string; code: string; name: string };
  createdBy: { id: string; fullName: string; role: string } | null;
  reviewedBy: { id: string; fullName: string; role: string } | null;
}) {
  return {
    id: rec.id,
    employeeId: rec.employeeId,
    departmentId: rec.departmentId,
    workDate: formatYMD(rec.workDate),
    year: rec.year,
    weekNumber: rec.weekNumber,
    startTime: rec.startTime,
    endTime: rec.endTime,
    hours: Number(rec.hours),
    multiplier: Number(rec.multiplier),
    entryType: rec.entryType,
    compensationType: rec.compensationType,
    reason: rec.reason,
    status: rec.status,
    reviewedAt: rec.reviewedAt ? rec.reviewedAt.toISOString() : null,
    reviewNote: rec.reviewNote,
    createdAt: rec.createdAt.toISOString(),
    employee: rec.employee,
    department: rec.department,
    createdBy: rec.createdBy,
    reviewedBy: rec.reviewedBy,
  };
}

function buildOvertimeWhere(req: {
  user?: { role: string; departmentId: string | null };
  query: Record<string, unknown>;
}) {
  const year = Number(req.query.year) || 2027;
  const month = req.query.month ? Number(req.query.month) : undefined;
  const weekNumber = req.query.weekNumber ? Number(req.query.weekNumber) : undefined;
  const requestedDeptId =
    typeof req.query.departmentId === 'string' ? req.query.departmentId : undefined;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const scopedDeptId = resolveScopedDepartmentId(req as any, requestedDeptId);
  const status = typeof req.query.status === 'string' ? req.query.status : undefined;
  const entryType = typeof req.query.entryType === 'string' ? req.query.entryType : undefined;
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

  const range = getDateRangeForOvertimeFilter(year, month);

  return {
    year,
    month,
    period: range.period,
    scopedDeptId,
    where: {
      workDate: { gte: range.gte, lte: range.lte },
      ...(scopedDeptId ? { departmentId: scopedDeptId } : {}),
      ...(weekNumber ? { weekNumber } : {}),
      ...(status && ['PENDING_HR', 'APPROVED', 'REJECTED', 'CANCELLED'].includes(status)
        ? { status: status as 'PENDING_HR' | 'APPROVED' | 'REJECTED' | 'CANCELLED' }
        : {}),
      ...(entryType && ['OVERTIME', 'COMP_OFF_DEDUCT'].includes(entryType)
        ? { entryType: entryType as 'OVERTIME' | 'COMP_OFF_DEDUCT' }
        : {}),
      ...(search
        ? {
            OR: [
              { employee: { fullName: { contains: search, mode: 'insensitive' as const } } },
              { employee: { employeeCode: { contains: search, mode: 'insensitive' as const } } },
              { reason: { contains: search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    },
  };
}

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { year, month, period, scopedDeptId, where } = buildOvertimeWhere(req);
    const range = getDateRangeForOvertimeFilter(year, month);

    const [items, pendingHrGlobalCount] = await Promise.all([
      prisma.overtimeRecord.findMany({
        where,
        include: {
          employee: { select: { id: true, employeeCode: true, fullName: true, position: true } },
          department: { select: { id: true, code: true, name: true } },
          createdBy: { select: { id: true, fullName: true, role: true } },
          reviewedBy: { select: { id: true, fullName: true, role: true } },
        },
        orderBy: [{ workDate: 'desc' }, { createdAt: 'desc' }],
        take: 400,
      }),
      prisma.overtimeRecord.count({
        where: {
          workDate: { gte: range.gte, lte: range.lte },
          status: 'PENDING_HR',
          ...(scopedDeptId ? { departmentId: scopedDeptId } : {}),
        },
      }),
    ]);

    let pendingCount = 0;
    let approvedCount = 0;
    let rejectedCount = 0;
    let approvedHours = 0;
    let deductedHours = 0;
    let pendingHours = 0;

    for (const r of items) {
      const h = Number(r.hours);
      if (r.status === 'PENDING_HR') {
        pendingCount += 1;
        pendingHours += h;
      } else if (r.status === 'APPROVED') {
        approvedCount += 1;
        if (r.entryType === 'COMP_OFF_DEDUCT') deductedHours += h;
        else approvedHours += h;
      } else if (r.status === 'REJECTED') {
        rejectedCount += 1;
      }
    }

    res.json({
      success: true,
      data: {
        items: items.map(serializeOvertime),
        period: period
          ? {
              year: period.year,
              month: period.month,
              startDate: period.startDate,
              endDate: period.endDate,
              label: period.label,
            }
          : null,
        pendingForMeCount: hasPermission(req.user, 'overtime.approve')
          ? pendingHrGlobalCount
          : 0,
        summary: {
          totalRecords: items.length,
          pendingCount,
          approvedCount,
          rejectedCount,
          approvedHours: round2(approvedHours),
          deductedHours: round2(deductedHours),
          pendingHours: round2(pendingHours),
          compOffHours: round2(approvedHours),
          paidOtHours: 0,
        },
      },
    });
  })
);

async function buildOvertimeSummaryData(params: {
  year: number;
  month?: number;
  scopedDeptId?: string;
  onlyWithActivity?: boolean;
  search?: string;
}) {
  const search = params.search?.trim() ?? '';
  const range = getDateRangeForOvertimeFilter(params.year, params.month);
  const cycleStartDt = parseYMD(`${params.year - 1}-12-21`);
  const needsPriorBalance = Boolean(params.month && params.month > 1 && range.gte > cycleStartDt);

  const [departments, otRecords, nbgLeaves, carryOvers, priorOtRecords, priorNbgLeaves] =
    await Promise.all([
      prisma.department.findMany({
        where: {
          isActive: true,
          ...(params.scopedDeptId ? { id: params.scopedDeptId } : {}),
        },
        include: {
          employees: {
            where: {
              status: 'ACTIVE',
              ...(search
                ? {
                    OR: [
                      { fullName: { contains: search, mode: 'insensitive' } },
                      { employeeCode: { contains: search, mode: 'insensitive' } },
                      { position: { contains: search, mode: 'insensitive' } },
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
              compOffBalance: true,
            },
            orderBy: [{ sortOrder: 'asc' }, { employeeCode: 'asc' }],
          },
        },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      }),
      prisma.overtimeRecord.findMany({
        where: {
          workDate: { gte: range.gte, lte: range.lte },
          ...(params.scopedDeptId ? { departmentId: params.scopedDeptId } : {}),
          status: { in: ['PENDING_HR', 'APPROVED'] },
        },
        select: {
          employeeId: true,
          hours: true,
          multiplier: true,
          compensationType: true,
          entryType: true,
          status: true,
        },
      }),
      prisma.leaveRequest.findMany({
        where: {
          workDate: { gte: range.gte, lte: range.lte },
          ...(params.scopedDeptId ? { departmentId: params.scopedDeptId } : {}),
          requestedShiftCode: 'NBG',
          status: 'APPROVED',
        },
        select: {
          employeeId: true,
          compOffHours: true,
        },
      }),
      prisma.employeeOvertimeCarryOver.findMany({
        where: {
          year: params.year,
          ...(params.scopedDeptId ? { employee: { departmentId: params.scopedDeptId } } : {}),
        },
        select: { employeeId: true, carryOverHours: true, note: true },
      }),
      needsPriorBalance
        ? prisma.overtimeRecord.findMany({
            where: {
              workDate: { gte: cycleStartDt, lt: range.gte },
              ...(params.scopedDeptId ? { departmentId: params.scopedDeptId } : {}),
              status: 'APPROVED',
            },
            select: { employeeId: true, hours: true, entryType: true },
          })
        : Promise.resolve([]),
      needsPriorBalance
        ? prisma.leaveRequest.findMany({
            where: {
              workDate: { gte: cycleStartDt, lt: range.gte },
              ...(params.scopedDeptId ? { departmentId: params.scopedDeptId } : {}),
              requestedShiftCode: 'NBG',
              status: 'APPROVED',
            },
            select: { employeeId: true, compOffHours: true },
          })
        : Promise.resolve([]),
    ]);

  const priorOtByEmp = new Map<string, number>();
  const priorDeductByEmp = new Map<string, number>();
  for (const r of priorOtRecords) {
    const h = Number(r.hours);
    if (r.entryType === 'COMP_OFF_DEDUCT') {
      priorDeductByEmp.set(r.employeeId, round2((priorDeductByEmp.get(r.employeeId) ?? 0) + h));
    } else {
      priorOtByEmp.set(r.employeeId, round2((priorOtByEmp.get(r.employeeId) ?? 0) + h));
    }
  }
  const priorNbgByEmp = new Map<string, number>();
  for (const lr of priorNbgLeaves) {
    const h = lr.compOffHours ? Number(lr.compOffHours) : 0;
    if (h > 0) {
      priorNbgByEmp.set(lr.employeeId, round2((priorNbgByEmp.get(lr.employeeId) ?? 0) + h));
    }
  }

  const carryOverByEmp = new Map<string, { hours: number; note: string | null }>();
  for (const co of carryOvers) {
    carryOverByEmp.set(co.employeeId, {
      hours: round2(Number(co.carryOverHours)),
      note: co.note ?? null,
    });
  }

  const aggMap = aggregateOvertimeByEmployee(
    otRecords.map((r) => ({
      employeeId: r.employeeId,
      hours: Number(r.hours),
      multiplier: Number(r.multiplier),
      compensationType: r.compensationType,
      entryType: r.entryType,
      status: r.status,
    }))
  );

  const usedNbgByEmp = new Map<string, number>();
  for (const lr of nbgLeaves) {
    const h = lr.compOffHours ? Number(lr.compOffHours) : 0;
    if (h > 0) {
      usedNbgByEmp.set(lr.employeeId, round2((usedNbgByEmp.get(lr.employeeId) ?? 0) + h));
    }
  }

  const companyTotals = {
    employeeCount: 0,
    approvedCount: 0,
    pendingCount: 0,
    hours15x: 0,
    hours20x: 0,
    hours30x: 0,
    compOffHours: 0,
    paidOtHours: 0,
    deductedHours: 0,
    totalCarryOverHours: 0,
    remainingPeriodHours: 0,
    totalApprovedHours: 0,
    pendingHours: 0,
    usedCompOffHoursInPeriod: 0,
    remainingCompOffBalance: 0,
  };

  const deptRows = departments
    .map((dept) => {
      const empRows = sortEmployeesByPosition(dept.employees, dept.code)
        .map((emp) => {
          const agg = aggMap.get(emp.id) ?? {
            approvedCount: 0,
            pendingCount: 0,
            hours15x: 0,
            hours20x: 0,
            hours30x: 0,
            compOffHours: 0,
            paidOtHours: 0,
            deductedHours: 0,
            totalApprovedHours: 0,
            pendingHours: 0,
          };
          const co = carryOverByEmp.get(emp.id);
          const carryOverHours = co?.hours ?? 0;
          const openingBalanceHours = computePeriodOpeningBalance({
            carryOverHours,
            priorOvertimeApprovedHours: priorOtByEmp.get(emp.id) ?? 0,
            priorDeductApprovedHours: priorDeductByEmp.get(emp.id) ?? 0,
            priorNbgApprovedHours: priorNbgByEmp.get(emp.id) ?? 0,
          });
          const usedCompOffHoursInPeriod = round2(
            (usedNbgByEmp.get(emp.id) ?? 0) + agg.deductedHours
          );
          const remainingPeriodHours = round2(
            openingBalanceHours + agg.totalApprovedHours - usedCompOffHoursInPeriod
          );
          const remainingCompOffBalance = round2(Number(emp.compOffBalance));

          return {
            employeeId: emp.id,
            employeeCode: emp.employeeCode,
            fullName: emp.fullName,
            position: emp.position,
            departmentCode: dept.code,
            ...agg,
            carryOverHours,
            openingBalanceHours,
            carryOverNote: co?.note ?? null,
            usedCompOffHoursInPeriod,
            remainingPeriodHours,
            remainingCompOffBalance,
          };
        })
        .filter((row) => {
          if (!params.onlyWithActivity) return true;
          return (
            row.approvedCount > 0 ||
            row.pendingCount > 0 ||
            row.carryOverHours !== 0 ||
            row.usedCompOffHoursInPeriod > 0 ||
            row.remainingCompOffBalance > 0
          );
        });

      const deptTotals = empRows.reduce(
        (acc, r) => ({
          approvedCount: acc.approvedCount + r.approvedCount,
          pendingCount: acc.pendingCount + r.pendingCount,
          hours15x: round2(acc.hours15x + r.hours15x),
          hours20x: round2(acc.hours20x + r.hours20x),
          hours30x: round2(acc.hours30x + r.hours30x),
          compOffHours: round2(acc.compOffHours + r.compOffHours),
          paidOtHours: 0,
          deductedHours: round2(acc.deductedHours + r.deductedHours),
          totalCarryOverHours: round2(acc.totalCarryOverHours + r.carryOverHours),
          remainingPeriodHours: round2(acc.remainingPeriodHours + r.remainingPeriodHours),
          totalApprovedHours: round2(acc.totalApprovedHours + r.totalApprovedHours),
          pendingHours: round2(acc.pendingHours + r.pendingHours),
          usedCompOffHoursInPeriod: round2(
            acc.usedCompOffHoursInPeriod + r.usedCompOffHoursInPeriod
          ),
          remainingCompOffBalance: round2(acc.remainingCompOffBalance + r.remainingCompOffBalance),
        }),
        {
          approvedCount: 0,
          pendingCount: 0,
          hours15x: 0,
          hours20x: 0,
          hours30x: 0,
          compOffHours: 0,
          paidOtHours: 0,
          deductedHours: 0,
          totalCarryOverHours: 0,
          remainingPeriodHours: 0,
          totalApprovedHours: 0,
          pendingHours: 0,
          usedCompOffHoursInPeriod: 0,
          remainingCompOffBalance: 0,
        }
      );

      companyTotals.employeeCount += empRows.length;
      companyTotals.approvedCount += deptTotals.approvedCount;
      companyTotals.pendingCount += deptTotals.pendingCount;
      companyTotals.hours15x = round2(companyTotals.hours15x + deptTotals.hours15x);
      companyTotals.compOffHours = round2(companyTotals.compOffHours + deptTotals.compOffHours);
      companyTotals.deductedHours = round2(companyTotals.deductedHours + deptTotals.deductedHours);
      companyTotals.totalCarryOverHours = round2(
        companyTotals.totalCarryOverHours + deptTotals.totalCarryOverHours
      );
      companyTotals.remainingPeriodHours = round2(
        companyTotals.remainingPeriodHours + deptTotals.remainingPeriodHours
      );
      companyTotals.totalApprovedHours = round2(
        companyTotals.totalApprovedHours + deptTotals.totalApprovedHours
      );
      companyTotals.pendingHours = round2(companyTotals.pendingHours + deptTotals.pendingHours);
      companyTotals.usedCompOffHoursInPeriod = round2(
        companyTotals.usedCompOffHoursInPeriod + deptTotals.usedCompOffHoursInPeriod
      );
      companyTotals.remainingCompOffBalance = round2(
        companyTotals.remainingCompOffBalance + deptTotals.remainingCompOffBalance
      );

      return {
        departmentId: dept.id,
        code: dept.code,
        name: dept.name,
        totals: deptTotals,
        employees: empRows,
      };
    })
    .filter((d) => d.employees.length > 0);

  return {
    year: params.year,
    month: params.month ?? 0,
    startDate: formatYMD(range.gte),
    endDate: formatYMD(range.lte),
    periodLabel: range.period ? range.period.label : `Năm ${params.year}`,
    departments: deptRows,
    companyTotals,
  };
}

router.get(
  '/summary',
  asyncHandler(async (req, res) => {
    const year = Number(req.query.year) || 2027;
    const month = req.query.month ? Number(req.query.month) : 0;
    const requestedDeptId =
      typeof req.query.departmentId === 'string' ? req.query.departmentId : undefined;
    const scopedDeptId = resolveScopedDepartmentId(req, requestedDeptId);
    const onlyWithActivity = req.query.onlyWithActivity === 'true';
    const search = typeof req.query.search === 'string' ? req.query.search : '';

    const data = await buildOvertimeSummaryData({
      year,
      month,
      scopedDeptId,
      onlyWithActivity,
      search,
    });

    res.json({ success: true, data });
  })
);

async function buildOvertimeCalendarData(params: {
  year: number;
  month: number;
  departmentId?: string;
  search?: string;
}) {
  const period = getTimesheetPeriod(params.year, params.month);
  const startDt = parseYMD(period.startDate);
  const endDt = parseYMD(period.endDate);
  const cycleStartDt = parseYMD(`${params.year - 1}-12-21`);
  const needsPriorBalance = params.month > 1 && startDt > cycleStartDt;
  const search = params.search?.trim() ?? '';

  const [lock, departments, otRecords, nbgLeaves, nbgSchedules, carryOvers, priorOtRecords, priorNbgLeaves] =
    await Promise.all([
      prisma.overtimePeriodLock.findUnique({
        where: { uq_overtime_period_lock: { year: params.year, month: params.month } },
        include: { updatedBy: { select: { fullName: true } } },
      }),
      prisma.department.findMany({
        where: {
          isActive: true,
          ...(params.departmentId ? { id: params.departmentId } : {}),
        },
        include: {
          employees: {
            where: {
              status: 'ACTIVE',
              ...(search
                ? {
                    OR: [
                      { fullName: { contains: search, mode: 'insensitive' } },
                      { employeeCode: { contains: search, mode: 'insensitive' } },
                      { caddieNumber: { contains: search, mode: 'insensitive' } },
                      { position: { contains: search, mode: 'insensitive' } },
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
              compOffBalance: true,
            },
            orderBy: [{ sortOrder: 'asc' }, { employeeCode: 'asc' }],
          },
        },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      }),
      prisma.overtimeRecord.findMany({
        where: {
          workDate: { gte: startDt, lte: endDt },
          status: 'APPROVED',
          ...(params.departmentId ? { departmentId: params.departmentId } : {}),
        },
        select: {
          employeeId: true,
          workDate: true,
          startTime: true,
          endTime: true,
          hours: true,
          entryType: true,
          reason: true,
        },
      }),
      prisma.leaveRequest.findMany({
        where: {
          workDate: { gte: startDt, lte: endDt },
          requestedShiftCode: 'NBG',
          status: 'APPROVED',
          ...(params.departmentId ? { departmentId: params.departmentId } : {}),
        },
        select: {
          employeeId: true,
          workDate: true,
          compOffHours: true,
          reason: true,
        },
      }),
      prisma.dailySchedule.findMany({
        where: {
          workDate: { gte: startDt, lte: endDt },
          shiftCode: 'NBG',
          ...(params.departmentId ? { employee: { departmentId: params.departmentId } } : {}),
        },
        select: {
          employeeId: true,
          workDate: true,
        },
      }),
      prisma.employeeOvertimeCarryOver.findMany({
        where: {
          year: params.year,
          ...(params.departmentId ? { employee: { departmentId: params.departmentId } } : {}),
        },
        select: { employeeId: true, carryOverHours: true, note: true },
      }),
      needsPriorBalance
        ? prisma.overtimeRecord.findMany({
            where: {
              workDate: { gte: cycleStartDt, lt: startDt },
              status: 'APPROVED',
              ...(params.departmentId ? { departmentId: params.departmentId } : {}),
            },
            select: { employeeId: true, hours: true, entryType: true },
          })
        : Promise.resolve([]),
      needsPriorBalance
        ? prisma.leaveRequest.findMany({
            where: {
              workDate: { gte: cycleStartDt, lt: startDt },
              requestedShiftCode: 'NBG',
              status: 'APPROVED',
              ...(params.departmentId ? { departmentId: params.departmentId } : {}),
            },
            select: { employeeId: true, compOffHours: true },
          })
        : Promise.resolve([]),
    ]);

  const priorOtByEmp = new Map<string, number>();
  const priorDeductByEmp = new Map<string, number>();
  for (const r of priorOtRecords) {
    const h = Number(r.hours);
    if (r.entryType === 'COMP_OFF_DEDUCT') {
      priorDeductByEmp.set(r.employeeId, round2((priorDeductByEmp.get(r.employeeId) ?? 0) + h));
    } else {
      priorOtByEmp.set(r.employeeId, round2((priorOtByEmp.get(r.employeeId) ?? 0) + h));
    }
  }
  const priorNbgByEmp = new Map<string, number>();
  for (const lr of priorNbgLeaves) {
    const h = lr.compOffHours ? Number(lr.compOffHours) : 0;
    if (h > 0) {
      priorNbgByEmp.set(lr.employeeId, round2((priorNbgByEmp.get(lr.employeeId) ?? 0) + h));
    }
  }

  const carryOverByEmp = new Map<string, { hours: number; note: string | null }>();
  for (const co of carryOvers) {
    carryOverByEmp.set(co.employeeId, {
      hours: round2(Number(co.carryOverHours)),
      note: co.note ?? null,
    });
  }

  type CellData = {
    overtimeHours: number;
    compOffHours: number;
    nbgFromSchedule: boolean;
    details: string[];
  };
  const cellMap = new Map<string, Record<string, CellData>>();

  const ensureCell = (empId: string, ymd: string): CellData => {
    let empCells = cellMap.get(empId);
    if (!empCells) {
      empCells = {};
      cellMap.set(empId, empCells);
    }
    if (!empCells[ymd]) {
      empCells[ymd] = {
        overtimeHours: 0,
        compOffHours: 0,
        nbgFromSchedule: false,
        details: [],
      };
    }
    return empCells[ymd];
  };

  for (const r of otRecords) {
    const ymd = formatYMD(r.workDate);
    const cell = ensureCell(r.employeeId, ymd);
    const h = Number(r.hours);
    if (r.entryType === 'COMP_OFF_DEDUCT') {
      cell.compOffHours = round2(cell.compOffHours + h);
      cell.details.push(`Trừ bù -${h}h: ${r.reason}`);
    } else {
      cell.overtimeHours = round2(cell.overtimeHours + h);
      cell.details.push(`Tăng ca +${h}h (${r.startTime}-${r.endTime}): ${r.reason}`);
    }
  }

  const nbgLeaveSet = new Set<string>();
  for (const lr of nbgLeaves) {
    const ymd = formatYMD(lr.workDate);
    nbgLeaveSet.add(`${lr.employeeId}:${ymd}`);
    const cell = ensureCell(lr.employeeId, ymd);
    const h = lr.compOffHours ? Number(lr.compOffHours) : 8;
    cell.compOffHours = round2(cell.compOffHours + h);
    cell.details.push(`Nghỉ bù giờ (NBG) -${h}h${lr.reason ? `: ${lr.reason}` : ''}`);
  }

  for (const sch of nbgSchedules) {
    const ymd = formatYMD(sch.workDate);
    const key = `${sch.employeeId}:${ymd}`;
    if (nbgLeaveSet.has(key)) continue;
    const cell = ensureCell(sch.employeeId, ymd);
    if (cell.compOffHours === 0) {
      cell.nbgFromSchedule = true;
      cell.details.push('Lịch ca ghi nhận NBG (chưa có số giờ trừ bù cụ thể)');
    }
  }

  const companyTotals = {
    employeeCount: 0,
    totalCarryOverHours: 0,
    totalOvertimeHours: 0,
    totalCompOffHours: 0,
    remainingHours: 0,
  };

  const deptResults = departments
    .map((dept) => {
      const sortedEmps = sortEmployeesByPosition(dept.employees, dept.code);
      let deptCarry = 0;
      let deptOt = 0;
      let deptComp = 0;

      const empRows = sortedEmps.map((emp) => {
        const cells = cellMap.get(emp.id) ?? {};
        const co = carryOverByEmp.get(emp.id);
        const carryOverHours = co?.hours ?? 0;
        const openingBalanceHours = computePeriodOpeningBalance({
          carryOverHours,
          priorOvertimeApprovedHours: priorOtByEmp.get(emp.id) ?? 0,
          priorDeductApprovedHours: priorDeductByEmp.get(emp.id) ?? 0,
          priorNbgApprovedHours: priorNbgByEmp.get(emp.id) ?? 0,
        });
        let empOt = 0;
        let empComp = 0;
        for (const c of Object.values(cells)) {
          empOt = round2(empOt + c.overtimeHours);
          empComp = round2(empComp + c.compOffHours);
        }
        const rem = round2(openingBalanceHours + empOt - empComp);
        deptCarry = round2(deptCarry + openingBalanceHours);
        deptOt = round2(deptOt + empOt);
        deptComp = round2(deptComp + empComp);

        return {
          employeeId: emp.id,
          employeeCode: emp.employeeCode,
          caddieNumber: emp.caddieNumber,
          fullName: emp.fullName,
          position: emp.position,
          departmentCode: dept.code,
          compOffBalance: round2(Number(emp.compOffBalance)),
          carryOverHours,
          openingBalanceHours,
          carryOverNote: co?.note ?? null,
          cells,
          totalOvertimeHours: empOt,
          totalCompOffHours: empComp,
          remainingHours: rem,
        };
      });

      const deptRem = round2(deptCarry + deptOt - deptComp);
      companyTotals.employeeCount += empRows.length;
      companyTotals.totalCarryOverHours = round2(companyTotals.totalCarryOverHours + deptCarry);
      companyTotals.totalOvertimeHours = round2(companyTotals.totalOvertimeHours + deptOt);
      companyTotals.totalCompOffHours = round2(companyTotals.totalCompOffHours + deptComp);
      companyTotals.remainingHours = round2(
        companyTotals.totalCarryOverHours +
          companyTotals.totalOvertimeHours -
          companyTotals.totalCompOffHours
      );

      return {
        departmentId: dept.id,
        code: dept.code,
        name: dept.name,
        employeeCount: empRows.length,
        totals: {
          totalCarryOverHours: deptCarry,
          totalOvertimeHours: deptOt,
          totalCompOffHours: deptComp,
          remainingHours: deptRem,
        },
        employees: empRows,
      };
    })
    .filter((d) => d.employees.length > 0);

  return {
    period: {
      year: period.year,
      month: period.month,
      startDate: period.startDate,
      endDate: period.endDate,
      label: period.label,
      days: period.days,
    },
    lock: {
      isLocked: Boolean(lock?.isLocked),
      note: lock?.note ?? null,
      updatedAt: lock?.updatedAt ? lock.updatedAt.toISOString() : null,
      updatedByName: lock?.updatedBy?.fullName ?? null,
    },
    departments: deptResults,
    companyTotals,
  };
}

function resolveOvertimeDeptScope(
  req: Request,
  requestedDepartmentId?: string | null
): string | undefined {
  if (!req.user) throw Errors.unauthorized();
  if (req.user.role === 'CADDIE') {
    throw Errors.forbiddenRole('Tài khoản Caddie không có quyền truy cập dữ liệu tăng ca.');
  }
  if (isAdminOrHR(req.user.role) || hasPermission(req.user, 'overtime.approve_all_depts')) {
    return requestedDepartmentId || undefined;
  }
  if (!req.user.departmentId) {
    throw Errors.forbiddenDepartment('Tài khoản của bạn chưa được gán bộ phận quản lý.');
  }
  if (requestedDepartmentId && requestedDepartmentId !== req.user.departmentId) {
    throw Errors.forbiddenDepartment('Bạn chỉ được xem dữ liệu tăng ca & nghỉ bù của bộ phận mình.');
  }
  return req.user.departmentId;
}

router.get(
  '/calendar',
  requirePermission('overtime.view_calendar', 'overtime.view', 'overtime.approve'),
  asyncHandler(async (req, res) => {
    const year = Number(req.query.year) || 2027;
    const month = Math.min(12, Math.max(1, Number(req.query.month) || 1));
    const requestedDeptId =
      typeof req.query.departmentId === 'string' && req.query.departmentId
        ? req.query.departmentId
        : undefined;
    const departmentId = resolveOvertimeDeptScope(req, requestedDeptId);
    const search = typeof req.query.search === 'string' ? req.query.search : '';

    const data = await buildOvertimeCalendarData({ year, month, departmentId, search });
    res.json({ success: true, data });
  })
);

router.put(
  '/carryover',
  requirePermission('overtime.manage_carryover'),
  asyncHandler(async (req, res) => {
    const body = carryoverUpsertSchema.parse(req.body);
    const employee = await prisma.employee.findUnique({
      where: { id: body.employeeId },
      select: { id: true, fullName: true, employeeCode: true, departmentId: true, department: { select: { code: true } } },
    });
    if (!employee) throw Errors.notFound('Không tìm thấy nhân sự.');
    resolveOvertimeDeptScope(req, employee.departmentId);

    const roundedHours = round2(body.carryOverHours);
    const { upserted, breakdown } = await prisma.$transaction(async (tx) => {
      const saved = await tx.employeeOvertimeCarryOver.upsert({
        where: {
          uq_emp_ot_carryover_year: {
            employeeId: body.employeeId,
            year: body.year,
          },
        },
        create: {
          employeeId: body.employeeId,
          year: body.year,
          carryOverHours: roundedHours,
          note: body.note?.trim() || null,
          updatedById: req.user!.id,
        },
        update: {
          carryOverHours: roundedHours,
          note: body.note !== undefined ? body.note?.trim() || null : undefined,
          updatedById: req.user!.id,
        },
      });
      const bal = await recomputeEmployeeCompOffBalance(tx, body.employeeId);
      return { upserted: saved, breakdown: bal };
    });

    await recordSystemLog({
      req,
      module: 'OVERTIME',
      action: 'UPSERT_OVERTIME_CARRYOVER',
      targetType: 'EmployeeOvertimeCarryOver',
      targetId: upserted.id,
      targetLabel: `${employee.fullName} (${body.year})`,
      summary: `Cập nhật TC tồn năm trước cho ${employee.fullName} (${employee.employeeCode}) năm ${body.year}: ${roundedHours}h (Quỹ bù mới: ${breakdown.currentBalance}h)`,
    });

    const { emitOvertimeChangesToBotBd, getBotBdDepartmentCode } = await import(
      '../integrations/bot-bd-sync.service'
    );
    if (employee.department?.code === getBotBdDepartmentCode()) {
      emitOvertimeChangesToBotBd([
        {
          kind: 'CARRYOVER',
          employeeCode: employee.employeeCode,
          fullName: employee.fullName,
          year: body.year,
          carryOverHours: roundedHours,
          note: body.note?.trim() || null,
          updatedAt: new Date().toISOString(),
        },
      ]);
    }

    res.json({
      success: true,
      data: {
        employeeId: upserted.employeeId,
        year: upserted.year,
        carryOverHours: Number(upserted.carryOverHours),
        compOffBalance: breakdown.currentBalance,
        availableHours: breakdown.availableHours,
        note: upserted.note,
      },
    });
  })
);

router.patch(
  '/period-lock',
  requirePermission('overtime.lock'),
  asyncHandler(async (req, res) => {
    const body = periodLockSchema.parse(req.body);
    const updated = await prisma.overtimePeriodLock.upsert({
      where: { uq_overtime_period_lock: { year: body.year, month: body.month } },
      create: {
        year: body.year,
        month: body.month,
        isLocked: body.isLocked,
        note: body.note ?? null,
        updatedById: req.user!.id,
      },
      update: {
        isLocked: body.isLocked,
        note: body.note ?? null,
        updatedById: req.user!.id,
      },
      include: { updatedBy: { select: { fullName: true } } },
    });

    await recordSystemLog({
      req,
      module: 'OVERTIME',
      action: body.isLocked ? 'LOCK_OVERTIME_PERIOD' : 'UNLOCK_OVERTIME_PERIOD',
      targetType: 'OvertimePeriodLock',
      targetLabel: `Kỳ T${pad2(body.month)}/${body.year}`,
      summary: `${body.isLocked ? 'Chốt khóa' : 'Mở khóa'} kỳ Tăng ca & Nghỉ bù T${pad2(body.month)}/${body.year}`,
    });

    const { emitLockChangeToBotBd } = await import('../integrations/bot-bd-sync.service');
    emitLockChangeToBotBd({
      lockType: 'OVERTIME',
      departmentCode: null,
      year: body.year,
      month: body.month,
      isLocked: updated.isLocked,
      note: updated.note,
      updatedAt: updated.updatedAt.toISOString(),
    });

    res.json({
      success: true,
      data: {
        isLocked: updated.isLocked,
        note: updated.note,
        updatedAt: updated.updatedAt.toISOString(),
        updatedByName: updated.updatedBy?.fullName ?? null,
      },
    });
  })
);

router.get(
  '/calendar/export-excel',
  requirePermission('overtime.view_calendar', 'overtime.view', 'overtime.approve'),
  asyncHandler(async (req, res) => {
    const year = Number(req.query.year) || 2027;
    const month = Math.min(12, Math.max(1, Number(req.query.month) || 1));
    const requestedDeptId =
      typeof req.query.departmentId === 'string' && req.query.departmentId
        ? req.query.departmentId
        : undefined;
    const departmentId = resolveOvertimeDeptScope(req, requestedDeptId);
    const search = typeof req.query.search === 'string' ? req.query.search : '';

    const data = await buildOvertimeCalendarData({ year, month, departmentId, search });
    const days = data.period.days;
    const totalCols = 3 + days.length + 4;

    const wb = new ExcelJS.Workbook();
    wb.creator = 'HRM System Đầm Vạc';
    const ws = wb.addWorksheet('Lịch TC & Nghỉ bù');

    ws.mergeCells(1, 1, 1, totalCols);
    ws.getCell(1, 1).value = `LỊCH TĂNG CA & NGHỈ BÙ GIỜ — ${data.period.label.toUpperCase()}`;
    ws.getCell(1, 1).font = { name: 'Times New Roman', size: 13, bold: true };
    ws.getCell(1, 1).alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getRow(1).height = 28;

    const headerRow = ws.getRow(3);
    const leftHeaders = ['TT', 'Họ và tên', 'Mã NV'];
    const rightHeaders = ['TC tồn', 'Tổng giờ TC', 'Tổng giờ bù', 'Tổng giờ còn'];
    leftHeaders.forEach((h, i) => {
      headerRow.getCell(i + 1).value = h;
    });
    days.forEach((d, i) => {
      headerRow.getCell(4 + i).value = `${pad2(d.dayNumber)}\n${d.dayLabel}`;
    });
    rightHeaders.forEach((h, i) => {
      headerRow.getCell(4 + days.length + i).value = h;
    });
    headerRow.height = 30;

    for (let c = 1; c <= totalCols; c++) {
      const cell = headerRow.getCell(c);
      cell.font = { name: 'Times New Roman', size: 9, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF047857' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.border = {
        top: { style: 'thin' },
        left: { style: 'thin' },
        bottom: { style: 'thin' },
        right: { style: 'thin' },
      };
    }

    let rIdx = 4;
    let stt = 1;
    const sumCarryCol = 4 + days.length;
    const sumOtCol = sumCarryCol + 1;
    const sumCompCol = sumOtCol + 1;
    const sumRemCol = sumOtCol + 2;

    for (const dept of data.departments) {
      // Department header row
      ws.mergeCells(rIdx, 1, rIdx, totalCols);
      const dCell = ws.getCell(rIdx, 1);
      dCell.value = `${dept.code} — ${dept.name} (${dept.employeeCount} nhân sự)`;
      dCell.font = { name: 'Times New Roman', size: 10, bold: true, color: { argb: 'FF065F46' } };
      dCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD1FAE5' } };
      dCell.alignment = { horizontal: 'left', vertical: 'middle' };
      ws.getRow(rIdx).height = 20;
      rIdx += 1;

      for (const emp of dept.employees) {
        const row = ws.getRow(rIdx);
        row.getCell(1).value = stt++;
        row.getCell(2).value = emp.fullName;
        row.getCell(3).value = emp.employeeCode;

        days.forEach((d, di) => {
          const c = emp.cells[d.date];
          const cell = row.getCell(4 + di);
          if (c) {
            const parts: string[] = [];
            if (c.overtimeHours > 0) parts.push(`+${c.overtimeHours}`);
            if (c.compOffHours > 0) parts.push(`-${c.compOffHours}`);
            else if (c.nbgFromSchedule) parts.push('NBG');
            cell.value = parts.join('\n');
          }
          const style = getOvertimeCalendarExcelCellStyle({
            overtimeHours: c?.overtimeHours ?? 0,
            compOffHours: c?.compOffHours ?? 0,
            nbgFromSchedule: c?.nbgFromSchedule,
            isSunday: d.isSunday,
          });
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: style.fillArgb },
          };
          cell.font = {
            name: 'Times New Roman',
            size: 9,
            bold: style.bold,
            color: { argb: style.fontArgb },
          };
        });

        row.getCell(sumCarryCol).value = emp.carryOverHours;
        row.getCell(sumOtCol).value = emp.totalOvertimeHours;
        row.getCell(sumCompCol).value = emp.totalCompOffHours;
        row.getCell(sumRemCol).value = emp.remainingHours;

        for (let c = 1; c <= totalCols; c++) {
          const cell = row.getCell(c);
          if (c < 4) {
            cell.font = { name: 'Times New Roman', size: 9, bold: false };
          } else if (c === sumCarryCol) {
            cell.font = {
              name: 'Times New Roman',
              size: 9,
              bold: true,
              color: { argb: 'FF3730A3' },
            };
            cell.fill = {
              type: 'pattern',
              pattern: 'solid',
              fgColor: { argb: 'FFEEF2FF' },
            };
          } else if (c === sumOtCol) {
            cell.font = {
              name: 'Times New Roman',
              size: 9,
              bold: true,
              color: { argb: EXCEL_COLOR_PALETTE.emerald900 },
            };
            cell.fill = {
              type: 'pattern',
              pattern: 'solid',
              fgColor: { argb: EXCEL_COLOR_PALETTE.emerald50 },
            };
          } else if (c === sumCompCol) {
            cell.font = {
              name: 'Times New Roman',
              size: 9,
              bold: true,
              color: { argb: EXCEL_COLOR_PALETTE.amber900 },
            };
            cell.fill = {
              type: 'pattern',
              pattern: 'solid',
              fgColor: { argb: EXCEL_COLOR_PALETTE.amber50 },
            };
          } else if (c === sumRemCol) {
            const isNeg = emp.remainingHours < 0;
            cell.font = {
              name: 'Times New Roman',
              size: 9,
              bold: true,
              color: {
                argb: isNeg ? EXCEL_COLOR_PALETTE.red800 : EXCEL_COLOR_PALETTE.emerald900,
              },
            };
            cell.fill = {
              type: 'pattern',
              pattern: 'solid',
              fgColor: {
                argb: isNeg ? EXCEL_COLOR_PALETTE.red100 : EXCEL_COLOR_PALETTE.emerald100,
              },
            };
          }
          cell.alignment = {
            horizontal: c === 2 ? 'left' : 'center',
            vertical: 'middle',
            wrapText: true,
          };
          cell.border = {
            top: { style: 'thin' },
            left: { style: 'thin' },
            bottom: { style: 'thin' },
            right: { style: 'thin' },
          };
        }
        rIdx += 1;
      }

      // Department totals row
      ws.mergeCells(rIdx, 1, rIdx, 3 + days.length);
      const dtRow = ws.getRow(rIdx);
      dtRow.getCell(1).value = `Tổng ${dept.code} (${dept.employeeCount} người)`;
      dtRow.getCell(sumCarryCol).value = dept.totals.totalCarryOverHours;
      dtRow.getCell(sumOtCol).value = dept.totals.totalOvertimeHours;
      dtRow.getCell(sumCompCol).value = dept.totals.totalCompOffHours;
      dtRow.getCell(sumRemCol).value = dept.totals.remainingHours;
      for (let c = 1; c <= totalCols; c++) {
        const cell = dtRow.getCell(c);
        cell.font = { name: 'Times New Roman', size: 9, bold: true };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFECFDF5' } };
        cell.alignment = { horizontal: c === 1 ? 'right' : 'center', vertical: 'middle' };
        cell.border = {
          top: { style: 'thin' },
          left: { style: 'thin' },
          bottom: { style: 'thin' },
          right: { style: 'thin' },
        };
      }
      rIdx += 1;
    }

    // Company grand total row (chỉ hiển thị khi xem nhiều bộ phận)
    if (data.departments.length > 1) {
      ws.mergeCells(rIdx, 1, rIdx, 3 + days.length);
      const ctRow = ws.getRow(rIdx);
      ctRow.getCell(1).value = `TỔNG TOÀN CÔNG TY (${data.companyTotals.employeeCount} nhân sự)`;
      ctRow.getCell(sumCarryCol).value = data.companyTotals.totalCarryOverHours;
      ctRow.getCell(sumOtCol).value = data.companyTotals.totalOvertimeHours;
      ctRow.getCell(sumCompCol).value = data.companyTotals.totalCompOffHours;
      ctRow.getCell(sumRemCol).value = data.companyTotals.remainingHours;
      for (let c = 1; c <= totalCols; c++) {
        const cell = ctRow.getCell(c);
        cell.font = { name: 'Times New Roman', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF064E3B' } };
        cell.alignment = { horizontal: c === 1 ? 'right' : 'center', vertical: 'middle' };
        cell.border = {
          top: { style: 'thin' },
          left: { style: 'thin' },
          bottom: { style: 'thin' },
          right: { style: 'thin' },
        };
      }
    }

    ws.getColumn(1).width = 5;
    ws.getColumn(2).width = 24;
    ws.getColumn(3).width = 10;
    for (let i = 0; i < days.length; i++) ws.getColumn(4 + i).width = 6;
    ws.getColumn(sumCarryCol).width = 10;
    ws.getColumn(sumOtCol).width = 12;
    ws.getColumn(sumCompCol).width = 12;
    ws.getColumn(sumRemCol).width = 12;

    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="LICH_TANG_CA_NGHI_BU_T${pad2(month)}_${year}.xlsx"`
    );
    res.send(buf);
  })
);

router.get(
  '/comp-off-balance/:employeeId',
  asyncHandler(async (req, res) => {
    const employeeId = String(req.params.employeeId);
    const employee = await prisma.employee.findUnique({
      where: { id: employeeId },
      select: {
        id: true,
        employeeCode: true,
        fullName: true,
        departmentId: true,
      },
    });
    if (!employee) throw Errors.notFound('Không tìm thấy nhân sự.');

    resolveOvertimeDeptScope(req, employee.departmentId);

    const breakdown = await getEmployeeCompOffBreakdown(prisma, employeeId);

    res.json({
      success: true,
      data: {
        employeeId: employee.id,
        employeeCode: employee.employeeCode,
        fullName: employee.fullName,
        carryOverHours: breakdown.carryOverHours,
        currentBalance: breakdown.currentBalance,
        earnedApprovedHours: breakdown.earnedApprovedHours,
        earnedPendingHours: breakdown.earnedPendingHours,
        usedApprovedHours: breakdown.usedApprovedHours,
        usedPendingHours: breakdown.usedPendingHours,
        availableHours: breakdown.availableHours,
      },
    });
  })
);

router.post(
  '/batch-approve',
  requirePermission('overtime.approve'),
  asyncHandler(async (req, res) => {
    const body = batchApproveSchema.parse(req.body);
    const uniqueIds = Array.from(new Set(body.ids));
    const scopeDeptId = hasPermission(req.user, 'overtime.approve_all_depts')
      ? undefined
      : req.user!.departmentId ?? undefined;

    const records = await prisma.overtimeRecord.findMany({
      where: {
        id: { in: uniqueIds },
        status: 'PENDING_HR',
        ...(scopeDeptId ? { departmentId: scopeDeptId } : {}),
      },
      include: {
        employee: { select: { id: true, employeeCode: true, fullName: true } },
        department: { select: { id: true, code: true } },
      },
    });

    if (records.length === 0) {
      throw Errors.validation('Không có phiếu nào đang chờ duyệt thuộc phạm vi của bạn.');
    }

    for (const rec of records) {
      await assertOvertimePeriodUnlocked(formatYMD(rec.workDate));
    }

    const validIds = records.map((r) => r.id);
    const affectedEmpIds = Array.from(new Set(records.map((r) => r.employeeId)));
    const totalHoursApproved = round2(records.reduce((s, r) => s + Number(r.hours), 0));
    const isDeptMgr = !isAdminOrHR(req.user!.role);

    await prisma.$transaction(async (tx) => {
      if (req.user!.role !== 'ADMIN') {
        const deductByEmp = new Map<string, number>();
        const otByEmp = new Map<string, number>();
        for (const rec of records) {
          const h = Number(rec.hours);
          if (rec.entryType === 'COMP_OFF_DEDUCT') {
            deductByEmp.set(rec.employeeId, round2((deductByEmp.get(rec.employeeId) ?? 0) + h));
          } else {
            otByEmp.set(rec.employeeId, round2((otByEmp.get(rec.employeeId) ?? 0) + h));
          }
        }
        for (const [empId, deductTotal] of deductByEmp.entries()) {
          const bal = await getEmployeeCompOffBreakdown(tx, empId);
          const projected = round2(bal.currentBalance + (otByEmp.get(empId) ?? 0) - deductTotal);
          if (projected < 0) {
            const empName = records.find((r) => r.employeeId === empId)?.employee.fullName ?? '';
            throw Errors.validation(
              `Không đủ quỹ bù giờ để duyệt trừ bù cho ${empName} (hiện còn ${bal.currentBalance}h).`
            );
          }
        }
      }

      await tx.overtimeRecord.updateMany({
        where: { id: { in: validIds } },
        data: {
          status: 'APPROVED',
          reviewedById: req.user!.id,
          reviewedAt: new Date(),
          reviewNote:
            body.reviewNote?.trim() ||
            (isDeptMgr ? 'Duyệt hàng loạt bởi Trưởng bộ phận' : 'Duyệt hàng loạt bởi HCNS/Admin'),
        },
      });

      for (const empId of affectedEmpIds) {
        await recomputeEmployeeCompOffBalance(tx, empId);
      }
    });

    const actorLabel = req.user!.nickname || req.user!.fullName;
    for (const rec of records) {
      const isDeduct = rec.entryType === 'COMP_OFF_DEDUCT';
      await createHrNotification({
        category: 'OVERTIME',
        eventType: 'OVERTIME_APPROVED_BY_MANAGER',
        referenceType: 'OvertimeRecord',
        referenceId: rec.id,
        departmentId: rec.departmentId,
        departmentCode: rec.department.code,
        actorId: req.user!.id,
        actorName: actorLabel,
        employeeName: rec.employee.fullName,
        employeeCode: rec.employee.employeeCode,
        workDate: rec.workDate,
        shiftCode: isDeduct ? `-${Number(rec.hours)}h` : `+${Number(rec.hours)}h`,
        title: `${rec.department.code}: ${actorLabel} đã duyệt ${isDeduct ? 'trừ bù' : 'tăng ca'} ${Number(rec.hours)}h cho ${rec.employee.fullName}`,
        message: `Ngày ${formatYMD(rec.workDate)} · ${isDeduct ? 'Trừ quỹ bù giờ' : 'Cộng quỹ bù giờ'}.`,
      });
    }

    await recordSystemLog({
      req,
      module: 'OVERTIME',
      action: 'BATCH_APPROVE_OVERTIME',
      targetType: 'OvertimeRecord',
      targetLabel: `${records.length} phiếu (${totalHoursApproved}h)`,
      summary: `Duyệt hàng loạt ${records.length} phiếu tăng ca/trừ bù (${totalHoursApproved}h)`,
      metadata: { ids: validIds, totalHoursApproved },
    });

    const { emitBdOvertimeRecordsByIds } = await import('../integrations/bot-bd-sync.service');
    emitBdOvertimeRecordsByIds(validIds);

    res.json({
      success: true,
      data: {
        approvedCount: records.length,
        skippedCount: uniqueIds.length - records.length,
        totalHoursApproved,
      },
    });
  })
);

router.post(
  '/batch-reject',
  requirePermission('overtime.approve'),
  asyncHandler(async (req, res) => {
    const body = batchRejectSchema.parse(req.body);
    const uniqueIds = Array.from(new Set(body.ids));
    const scopeDeptId = hasPermission(req.user, 'overtime.approve_all_depts')
      ? undefined
      : req.user!.departmentId ?? undefined;

    const result = await prisma.overtimeRecord.updateMany({
      where: {
        id: { in: uniqueIds },
        status: 'PENDING_HR',
        ...(scopeDeptId ? { departmentId: scopeDeptId } : {}),
      },
      data: {
        status: 'REJECTED',
        reviewedById: req.user!.id,
        reviewedAt: new Date(),
        reviewNote: body.reviewNote.trim(),
      },
    });

    if (result.count === 0) {
      throw Errors.validation('Không có phiếu nào đang chờ duyệt để từ chối.');
    }

    await recordSystemLog({
      req,
      module: 'OVERTIME',
      action: 'BATCH_REJECT_OVERTIME',
      severity: 'INFO',
      targetType: 'OvertimeRecord',
      targetLabel: `${result.count} phiếu`,
      summary: `Từ chối hàng loạt ${result.count} phiếu: ${body.reviewNote.trim()}`,
      metadata: { ids: uniqueIds, count: result.count },
    });

    const { emitBdOvertimeRecordsByIds } = await import('../integrations/bot-bd-sync.service');
    emitBdOvertimeRecordsByIds(uniqueIds);

    res.json({
      success: true,
      data: {
        rejectedCount: result.count,
        skippedCount: uniqueIds.length - result.count,
      },
    });
  })
);

router.post(
  '/',
  requirePermission('overtime.submit', 'overtime.approve'),
  asyncHandler(async (req, res) => {
    const body = createOvertimeSchema.parse(req.body);
    let hours: number;
    try {
      hours = calculateOvertimeHours(body.startTime, body.endTime);
    } catch (err) {
      throw Errors.validation(err instanceof Error ? err.message : 'Khung giờ tăng ca không hợp lệ.');
    }

    await assertOvertimePeriodUnlocked(body.workDate);

    const targetYear = Number(body.workDate.slice(0, 4)) || 2027;
    const week = getWeekByDate(body.workDate, targetYear);
    const uniqueEmpIds = Array.from(new Set(body.employeeIds));
    const employees = await prisma.employee.findMany({
      where: { id: { in: uniqueEmpIds } },
      select: {
        id: true,
        fullName: true,
        employeeCode: true,
        departmentId: true,
        status: true,
        department: { select: { code: true } },
      },
    });
    if (employees.length !== uniqueEmpIds.length) {
      throw Errors.notFound('Một hoặc nhiều nhân sự được chọn không tồn tại.');
    }

    for (const emp of employees) {
      resolveOvertimeDeptScope(req, emp.departmentId);
    }

    const workDateObj = parseYMD(body.workDate);
    const existingSameDay = await prisma.overtimeRecord.findMany({
      where: {
        employeeId: { in: uniqueEmpIds },
        workDate: workDateObj,
        entryType: 'OVERTIME',
        status: { in: ['PENDING_HR', 'APPROVED'] },
      },
      select: { employeeId: true, startTime: true, endTime: true },
    });

    for (const emp of employees) {
      const empRanges = existingSameDay.filter((r) => r.employeeId === emp.id);
      if (hasOvertimeOverlap(empRanges, body.startTime, body.endTime)) {
        throw Errors.conflict(
          `Nhân sự ${emp.fullName} (${emp.employeeCode}) đã có khung giờ tăng ca bị trùng trong ngày ${body.workDate}.`
        );
      }
    }

    const canApproveOt = hasPermission(req.user, 'overtime.approve');
    const autoApprove = canApproveOt && body.approveImmediately;
    const isDeptMgr = !isAdminOrHR(req.user!.role);

    const createdRecords = await prisma.$transaction(async (tx) => {
      const results = [];
      for (const emp of employees) {
        const created = await tx.overtimeRecord.create({
          data: {
            employeeId: emp.id,
            departmentId: emp.departmentId,
            workDate: workDateObj,
            year: week?.year ?? targetYear,
            weekNumber: week?.weekNumber ?? 1,
            startTime: body.startTime,
            endTime: body.endTime,
            hours: new Prisma.Decimal(hours),
            multiplier: new Prisma.Decimal(1.0),
            entryType: 'OVERTIME',
            compensationType: 'COMP_OFF',
            reason: body.reason.trim(),
            status: autoApprove ? 'APPROVED' : 'PENDING_HR',
            createdById: req.user!.id,
            ...(autoApprove
              ? {
                  reviewedById: req.user!.id,
                  reviewedAt: new Date(),
                  reviewNote: isDeptMgr ? 'Tạo & ghi nhận ngay' : 'HCNS/Admin tạo & duyệt ngay',
                }
              : {}),
          },
          include: {
            employee: { select: { id: true, employeeCode: true, fullName: true, position: true } },
            department: { select: { id: true, code: true, name: true } },
            createdBy: { select: { id: true, fullName: true, role: true } },
            reviewedBy: { select: { id: true, fullName: true, role: true } },
          },
        });

        if (autoApprove) {
          await recomputeEmployeeCompOffBalance(tx, emp.id);
        }

        results.push(created);
      }
      return results;
    });

    const otActorLabel = req.user!.nickname || req.user!.fullName;
    for (const created of createdRecords) {
      await createHrNotification({
        category: 'OVERTIME',
        eventType: autoApprove ? 'OVERTIME_APPROVED_BY_MANAGER' : 'OVERTIME_SUBMITTED',
        referenceType: 'OvertimeRecord',
        referenceId: created.id,
        departmentId: created.departmentId,
        departmentCode: created.department.code,
        actorId: req.user!.id,
        actorName: otActorLabel,
        employeeName: created.employee.fullName,
        employeeCode: created.employee.employeeCode,
        workDate: workDateObj,
        shiftCode: `+${hours}h`,
        title: `${created.department.code}: ${otActorLabel} ${autoApprove ? 'đã ghi nhận tăng ca' : 'đã gửi phiếu tăng ca'} ${hours}h cho ${created.employee.fullName}`,
        message: `Ngày ${body.workDate} (${body.startTime}–${body.endTime}) · Cộng quỹ bù giờ · ${body.reason.trim()}`,
      });
    }

    await recordSystemLog({
      req,
      module: 'OVERTIME',
      action: autoApprove ? 'CREATE_OVERTIME_APPROVED' : 'CREATE_OVERTIME_PENDING',
      targetType: 'OvertimeRecord',
      targetLabel: `${createdRecords.length} nhân sự — ${body.workDate}`,
      summary: `${autoApprove ? 'Ghi nhận ngay' : 'Đăng ký'} tăng ca ${hours}h cho ${createdRecords.length} nhân sự ngày ${body.workDate}`,
      metadata: { hours, entryType: 'OVERTIME', autoApprove },
    });

    const { emitOvertimeChangesToBotBd, mapHrmOvertimeToSyncItem } = await import(
      '../integrations/bot-bd-sync.service'
    );
    const syncItems = createdRecords
      .map((r) => mapHrmOvertimeToSyncItem(r))
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
    if (syncItems.length > 0) emitOvertimeChangesToBotBd(syncItems);

    res.status(201).json({
      success: true,
      data: {
        createdCount: createdRecords.length,
        items: createdRecords.map(serializeOvertime),
      },
    });
  })
);

router.post(
  '/deduct',
  requirePermission('overtime.deduct_comp_off', 'overtime.approve'),
  asyncHandler(async (req, res) => {
    const body = createDeductSchema.parse(req.body);
    await assertOvertimePeriodUnlocked(body.workDate);

    const hours = round2(body.hours);
    const targetYear = Number(body.workDate.slice(0, 4)) || 2027;
    const week = getWeekByDate(body.workDate, targetYear);
    const uniqueEmpIds = Array.from(new Set(body.employeeIds));

    const employees = await prisma.employee.findMany({
      where: { id: { in: uniqueEmpIds } },
      select: {
        id: true,
        fullName: true,
        employeeCode: true,
        departmentId: true,
        compOffBalance: true,
        department: { select: { code: true } },
      },
    });
    if (employees.length !== uniqueEmpIds.length) {
      throw Errors.notFound('Một hoặc nhiều nhân sự được chọn không tồn tại.');
    }

    const canOverrideNegative = req.user!.role === 'ADMIN' && body.allowNegative;
    for (const emp of employees) {
      resolveOvertimeDeptScope(req, emp.departmentId);
      if (!canOverrideNegative) {
        const bal = await getEmployeeCompOffBreakdown(prisma, emp.id);
        if (hours > bal.availableHours) {
          throw Errors.validation(
            `Quỹ bù giờ khả dụng của ${emp.fullName} chỉ còn ${bal.availableHours}h (TC tồn ${bal.carryOverHours}h + TC duyệt ${bal.earnedApprovedHours}h − Đã dùng/chờ ${round2(bal.usedApprovedHours + bal.usedPendingHours)}h), không đủ để trừ ${hours}h.`
          );
        }
      }
    }

    const workDateObj = parseYMD(body.workDate);
    const canApproveOt = hasPermission(req.user, 'overtime.approve');
    const autoApprove = canApproveOt && body.approveImmediately;
    const isDeptMgr = !isAdminOrHR(req.user!.role);

    const createdRecords = await prisma.$transaction(async (tx) => {
      const results = [];
      for (const emp of employees) {
        const created = await tx.overtimeRecord.create({
          data: {
            employeeId: emp.id,
            departmentId: emp.departmentId,
            workDate: workDateObj,
            year: week?.year ?? targetYear,
            weekNumber: week?.weekNumber ?? 1,
            startTime: '00:00',
            endTime: '00:00',
            hours: new Prisma.Decimal(hours),
            multiplier: new Prisma.Decimal(1.0),
            entryType: 'COMP_OFF_DEDUCT',
            compensationType: 'COMP_OFF',
            reason: body.reason.trim(),
            status: autoApprove ? 'APPROVED' : 'PENDING_HR',
            createdById: req.user!.id,
            ...(autoApprove
              ? {
                  reviewedById: req.user!.id,
                  reviewedAt: new Date(),
                  reviewNote: isDeptMgr ? 'Tạo & trừ bù ngay' : 'HCNS/Admin tạo & duyệt trừ bù',
                }
              : {}),
          },
          include: {
            employee: { select: { id: true, employeeCode: true, fullName: true, position: true } },
            department: { select: { id: true, code: true, name: true } },
            createdBy: { select: { id: true, fullName: true, role: true } },
            reviewedBy: { select: { id: true, fullName: true, role: true } },
          },
        });

        if (autoApprove) {
          await recomputeEmployeeCompOffBalance(tx, emp.id);
        }

        results.push(created);
      }
      return results;
    });

    const deductActorLabel = req.user!.nickname || req.user!.fullName;
    for (const created of createdRecords) {
      await createHrNotification({
        category: 'OVERTIME',
        eventType: autoApprove ? 'OVERTIME_APPROVED_BY_MANAGER' : 'OVERTIME_SUBMITTED',
        referenceType: 'OvertimeRecord',
        referenceId: created.id,
        departmentId: created.departmentId,
        departmentCode: created.department.code,
        actorId: req.user!.id,
        actorName: deductActorLabel,
        employeeName: created.employee.fullName,
        employeeCode: created.employee.employeeCode,
        workDate: workDateObj,
        shiftCode: `-${hours}h`,
        title: `${created.department.code}: ${deductActorLabel} ${autoApprove ? 'đã trừ bù' : 'đã tạo phiếu trừ bù'} ${hours}h cho ${created.employee.fullName}`,
        message: `Ngày ${body.workDate} · Lý do: ${body.reason.trim()}`,
      });
    }

    await recordSystemLog({
      req,
      module: 'OVERTIME',
      action: autoApprove ? 'CREATE_COMP_OFF_DEDUCT_APPROVED' : 'CREATE_COMP_OFF_DEDUCT_PENDING',
      targetType: 'OvertimeRecord',
      targetLabel: `${createdRecords.length} nhân sự — ${body.workDate}`,
      summary: `${autoApprove ? 'Trừ bù ngay' : 'Tạo phiếu trừ bù'} ${hours}h cho ${createdRecords.length} nhân sự ngày ${body.workDate}`,
      metadata: { hours, entryType: 'COMP_OFF_DEDUCT', autoApprove },
    });

    const { emitOvertimeChangesToBotBd, mapHrmOvertimeToSyncItem } = await import(
      '../integrations/bot-bd-sync.service'
    );
    const syncItems = createdRecords
      .map((r) => mapHrmOvertimeToSyncItem(r))
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
    if (syncItems.length > 0) emitOvertimeChangesToBotBd(syncItems);

    res.status(201).json({
      success: true,
      data: {
        createdCount: createdRecords.length,
        items: createdRecords.map(serializeOvertime),
      },
    });
  })
);

router.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const body = updateOvertimeSchema.parse(req.body);

    const existing = await prisma.overtimeRecord.findUnique({
      where: { id },
      include: {
        employee: { select: { id: true, employeeCode: true, fullName: true } },
        department: { select: { id: true, code: true } },
      },
    });
    if (!existing) throw Errors.notFound('Không tìm thấy phiếu.');

    const oldWorkDateYMD = formatYMD(existing.workDate);
    await assertOvertimePeriodUnlocked(oldWorkDateYMD);
    resolveOvertimeDeptScope(req, existing.departmentId);

    if (existing.status === 'REJECTED' || existing.status === 'CANCELLED') {
      throw Errors.validation('Không thể sửa phiếu đã bị từ chối hoặc hủy.');
    }

    // Resolve target employee (if changed)
    let nextEmployeeId = existing.employeeId;
    let nextDepartmentId = existing.departmentId;
    let nextEmpName = existing.employee.fullName;
    let nextEmpCode = existing.employee.employeeCode;
    let nextDeptCode = existing.department.code;
    const isEmployeeChanged = Boolean(body.employeeId && body.employeeId !== existing.employeeId);

    if (isEmployeeChanged && body.employeeId) {
      const targetEmp = await prisma.employee.findUnique({
        where: { id: body.employeeId },
        select: {
          id: true,
          employeeCode: true,
          fullName: true,
          status: true,
          departmentId: true,
          department: { select: { id: true, code: true } },
        },
      });
      if (!targetEmp || targetEmp.status !== 'ACTIVE') {
        throw Errors.validation('Nhân sự mới không tồn tại hoặc đã nghỉ việc.');
      }
      resolveOvertimeDeptScope(req, targetEmp.departmentId);
      nextEmployeeId = targetEmp.id;
      nextDepartmentId = targetEmp.departmentId;
      nextEmpName = targetEmp.fullName;
      nextEmpCode = targetEmp.employeeCode;
      nextDeptCode = targetEmp.department.code;
    }

    // Resolve target work date (if changed)
    const nextWorkDateYMD = body.workDate ?? oldWorkDateYMD;
    const isDateChanged = nextWorkDateYMD !== oldWorkDateYMD;
    let nextWorkDate = existing.workDate;
    let nextYear = existing.year;
    let nextWeekNumber = existing.weekNumber;
    if (isDateChanged) {
      await assertOvertimePeriodUnlocked(nextWorkDateYMD);
      nextWorkDate = parseYMD(nextWorkDateYMD);
      const targetYear = Number(nextWorkDateYMD.slice(0, 4)) || existing.year;
      const week = getWeekByDate(nextWorkDateYMD, targetYear);
      nextYear = week?.year ?? targetYear;
      nextWeekNumber = week?.weekNumber ?? existing.weekNumber;
    }

    const isDeduct = existing.entryType === 'COMP_OFF_DEDUCT';
    let nextStart = existing.startTime;
    let nextEnd = existing.endTime;
    let nextHours = Number(existing.hours);
    const oldHours = Number(existing.hours);

    if (isDeduct) {
      if (body.hours !== undefined) nextHours = round2(body.hours);
    } else {
      nextStart = body.startTime ?? existing.startTime;
      nextEnd = body.endTime ?? existing.endTime;
      try {
        nextHours = calculateOvertimeHours(nextStart, nextEnd);
      } catch (err) {
        throw Errors.validation(err instanceof Error ? err.message : 'Khung giờ tăng ca không hợp lệ.');
      }
      const otherSameDay = await prisma.overtimeRecord.findMany({
        where: {
          id: { not: existing.id },
          employeeId: nextEmployeeId,
          workDate: nextWorkDate,
          entryType: 'OVERTIME',
          status: { in: ['PENDING_HR', 'APPROVED'] },
        },
        select: { startTime: true, endTime: true },
      });
      if (hasOvertimeOverlap(otherSameDay, nextStart, nextEnd)) {
        throw Errors.conflict('Khung giờ tăng ca bị trùng với phiếu khác trong cùng ngày.');
      }
    }

    const needsBalanceCheck =
      isDeduct &&
      existing.status === 'APPROVED' &&
      req.user!.role !== 'ADMIN' &&
      (isEmployeeChanged || nextHours > oldHours);

    const updated = await prisma.$transaction(async (tx) => {
      if (needsBalanceCheck) {
        const bd = await getEmployeeCompOffBreakdown(tx, nextEmployeeId);
        // When staying on the same employee, add back the old approved deduction before checking the new amount
        const baseAvailable = isEmployeeChanged
          ? bd.currentBalance
          : round2(bd.currentBalance + oldHours);
        if (nextHours > baseAvailable) {
          throw Errors.validation(
            `Nhân viên ${nextEmpName} (${nextEmpCode}) chỉ còn ${baseAvailable}h quỹ bù giờ, không đủ để trừ ${nextHours}h.`
          );
        }
      }

      const rec = await tx.overtimeRecord.update({
        where: { id },
        data: {
          employeeId: nextEmployeeId,
          departmentId: nextDepartmentId,
          workDate: nextWorkDate,
          year: nextYear,
          weekNumber: nextWeekNumber,
          startTime: nextStart,
          endTime: nextEnd,
          hours: new Prisma.Decimal(nextHours),
          multiplier: new Prisma.Decimal(1.0),
          compensationType: 'COMP_OFF',
          reason: body.reason !== undefined ? body.reason.trim() : undefined,
        },
        include: {
          employee: { select: { id: true, employeeCode: true, fullName: true, position: true } },
          department: { select: { id: true, code: true, name: true } },
          createdBy: { select: { id: true, fullName: true, role: true } },
          reviewedBy: { select: { id: true, fullName: true, role: true } },
        },
      });

      if (existing.status === 'APPROVED') {
        await recomputeEmployeeCompOffBalance(tx, existing.employeeId);
        if (isEmployeeChanged) {
          await recomputeEmployeeCompOffBalance(tx, nextEmployeeId);
        }
      }
      return rec;
    });

    const actorLabel = req.user!.nickname || req.user!.fullName;
    const typeLabel = isDeduct ? 'trừ bù giờ' : 'tăng ca';
    const nextReason = body.reason !== undefined ? body.reason.trim() : existing.reason;
    const changeParts: string[] = [];
    if (isEmployeeChanged) {
      changeParts.push(`NV: ${existing.employee.fullName} → ${nextEmpName}`);
    }
    if (isDateChanged) {
      changeParts.push(`Ngày: ${oldWorkDateYMD} → ${nextWorkDateYMD}`);
    }
    if (isDeduct) {
      if (nextHours !== oldHours) changeParts.push(`Giờ: ${oldHours}h → ${nextHours}h`);
    } else if (nextStart !== existing.startTime || nextEnd !== existing.endTime) {
      changeParts.push(`Khung giờ: ${existing.startTime}–${existing.endTime} → ${nextStart}–${nextEnd} (${nextHours}h)`);
    }
    if (nextReason !== existing.reason) {
      changeParts.push(`Lý do: ${nextReason}`);
    }
    const changeSummary = changeParts.length > 0 ? changeParts.join(' · ') : `Cập nhật phiếu ${typeLabel}`;

    await Promise.allSettled([
      createHrNotification({
        category: 'OVERTIME',
        eventType: 'OVERTIME_UPDATED',
        referenceType: 'OvertimeRecord',
        referenceId: updated.id,
        departmentId: updated.departmentId,
        departmentCode: nextDeptCode,
        actorId: req.user!.id,
        actorName: actorLabel,
        employeeName: updated.employee.fullName,
        employeeCode: updated.employee.employeeCode,
        workDate: nextWorkDate,
        shiftCode: isDeduct ? `-${nextHours}h` : `+${nextHours}h`,
        title: `${nextDeptCode}: ${actorLabel} đã sửa phiếu ${typeLabel} của ${updated.employee.fullName}`,
        message: `${changeSummary}`,
      }),
      recordSystemLog({
        req,
        module: 'OVERTIME',
        action: isDeduct ? 'UPDATE_COMP_OFF_DEDUCT' : 'UPDATE_OVERTIME',
        targetType: 'OvertimeRecord',
        targetId: updated.id,
        targetLabel: `${nextEmpCode} — ${nextWorkDateYMD}`,
        summary: `Sửa phiếu ${typeLabel}: ${changeSummary}`,
        metadata: {
          before: {
            employeeId: existing.employeeId,
            employeeName: existing.employee.fullName,
            workDate: oldWorkDateYMD,
            startTime: existing.startTime,
            endTime: existing.endTime,
            hours: oldHours,
            reason: existing.reason,
          },
          after: {
            employeeId: nextEmployeeId,
            employeeName: nextEmpName,
            workDate: nextWorkDateYMD,
            startTime: nextStart,
            endTime: nextEnd,
            hours: nextHours,
            reason: nextReason,
          },
        },
      }),
    ]);

    const { emitOvertimeChangesToBotBd, mapHrmOvertimeToSyncItem } = await import(
      '../integrations/bot-bd-sync.service'
    );
    const syncItem = mapHrmOvertimeToSyncItem(updated);
    if (syncItem) emitOvertimeChangesToBotBd([syncItem]);

    res.json({ success: true, data: serializeOvertime(updated) });
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const existing = await prisma.overtimeRecord.findUnique({
      where: { id },
      include: {
        employee: { select: { id: true, employeeCode: true, fullName: true } },
        department: { select: { id: true, code: true } },
      },
    });
    if (!existing) throw Errors.notFound('Không tìm thấy phiếu.');

    const workDateYMD = formatYMD(existing.workDate);
    await assertOvertimePeriodUnlocked(workDateYMD);
    resolveOvertimeDeptScope(req, existing.departmentId);

    await prisma.$transaction(async (tx) => {
      await tx.overtimeRecord.delete({ where: { id } });
      if (existing.status === 'APPROVED') {
        await recomputeEmployeeCompOffBalance(tx, existing.employeeId);
      }
    });

    const { emitOvertimeChangesToBotBd, mapHrmOvertimeToSyncItem } = await import(
      '../integrations/bot-bd-sync.service'
    );
    const deletedSyncItem = mapHrmOvertimeToSyncItem(existing, { deleted: true });
    if (deletedSyncItem) emitOvertimeChangesToBotBd([deletedSyncItem]);

    const actorLabel = req.user!.nickname || req.user!.fullName;
    const isDeduct = existing.entryType === 'COMP_OFF_DEDUCT';
    const typeLabel = isDeduct ? 'trừ bù giờ' : 'tăng ca';
    const hoursNum = Number(existing.hours);

    await Promise.allSettled([
      createHrNotification({
        category: 'OVERTIME',
        eventType: 'OVERTIME_DELETED',
        referenceType: 'OvertimeRecord',
        referenceId: existing.id,
        departmentId: existing.departmentId,
        departmentCode: existing.department.code,
        actorId: req.user!.id,
        actorName: actorLabel,
        employeeName: existing.employee.fullName,
        employeeCode: existing.employee.employeeCode,
        workDate: existing.workDate,
        shiftCode: isDeduct ? `-${hoursNum}h` : `+${hoursNum}h`,
        title: `${existing.department.code}: ${actorLabel} đã xóa phiếu ${typeLabel} (${hoursNum}h) của ${existing.employee.fullName}`,
        message: `Ngày ${workDateYMD} · Trạng thái cũ: ${existing.status} · Lý do cũ: ${existing.reason}`,
      }),
      recordSystemLog({
        req,
        module: 'OVERTIME',
        action: isDeduct ? 'DELETE_COMP_OFF_DEDUCT' : 'DELETE_OVERTIME',
        targetType: 'OvertimeRecord',
        targetId: existing.id,
        targetLabel: `${existing.employee.employeeCode} — ${workDateYMD}`,
        summary: `Xóa phiếu ${typeLabel} ${hoursNum}h của ${existing.employee.fullName} (${workDateYMD})`,
        metadata: {
          entryType: existing.entryType,
          status: existing.status,
          hours: hoursNum,
          workDate: workDateYMD,
          startTime: existing.startTime,
          endTime: existing.endTime,
          reason: existing.reason,
        },
      }),
    ]);

    res.json({ success: true, data: { deletedId: id } });
  })
);

router.patch(
  '/:id/approve',
  requirePermission('overtime.approve'),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const body = approveNoteSchema.parse(req.body ?? {});

    const existing = await prisma.overtimeRecord.findUnique({
      where: { id },
      include: {
        employee: { select: { id: true, employeeCode: true, fullName: true, compOffBalance: true } },
        department: { select: { id: true, code: true } },
      },
    });
    if (!existing) throw Errors.notFound('Không tìm thấy phiếu.');
    if (existing.status !== 'PENDING_HR') {
      throw Errors.validation('Phiếu này không còn ở trạng thái Chờ duyệt.');
    }

    await assertOvertimePeriodUnlocked(formatYMD(existing.workDate));

    const canApprove =
      hasPermission(req.user, 'overtime.approve_all_depts') ||
      (req.user!.departmentId !== null && req.user!.departmentId === existing.departmentId);
    if (!canApprove) {
      throw Errors.forbiddenDepartment('Bạn chỉ có thể duyệt phiếu thuộc bộ phận của mình.');
    }

    const isDeduct = existing.entryType === 'COMP_OFF_DEDUCT';
    const isDeptMgr = !isAdminOrHR(req.user!.role);

    const updated = await prisma.$transaction(async (tx) => {
      if (isDeduct && req.user!.role !== 'ADMIN') {
        const bal = await getEmployeeCompOffBreakdown(tx, existing.employeeId);
        if (Number(existing.hours) > bal.currentBalance) {
          throw Errors.validation(
            `Không đủ quỹ bù giờ để duyệt trừ bù cho ${existing.employee.fullName} (hiện còn ${bal.currentBalance}h).`
          );
        }
      }

      const rec = await tx.overtimeRecord.update({
        where: { id },
        data: {
          status: 'APPROVED',
          reviewedById: req.user!.id,
          reviewedAt: new Date(),
          reviewNote:
            body.reviewNote?.trim() || (isDeptMgr ? 'Trưởng bộ phận phê duyệt' : null),
        },
        include: {
          employee: { select: { id: true, employeeCode: true, fullName: true, position: true } },
          department: { select: { id: true, code: true, name: true } },
          createdBy: { select: { id: true, fullName: true, role: true } },
          reviewedBy: { select: { id: true, fullName: true, role: true } },
        },
      });

      await recomputeEmployeeCompOffBalance(tx, existing.employeeId);
      return rec;
    });

    const singleActorLabel = req.user!.nickname || req.user!.fullName;
    await createHrNotification({
      category: 'OVERTIME',
      eventType: 'OVERTIME_APPROVED_BY_MANAGER',
      referenceType: 'OvertimeRecord',
      referenceId: updated.id,
      departmentId: existing.departmentId,
      departmentCode: existing.department.code,
      actorId: req.user!.id,
      actorName: singleActorLabel,
      employeeName: existing.employee.fullName,
      employeeCode: existing.employee.employeeCode,
      workDate: existing.workDate,
      shiftCode: isDeduct ? `-${Number(existing.hours)}h` : `+${Number(existing.hours)}h`,
      title: `${existing.department.code}: ${singleActorLabel} đã duyệt ${isDeduct ? 'trừ bù' : 'tăng ca'} ${Number(existing.hours)}h cho ${existing.employee.fullName}`,
      message: `Ngày ${formatYMD(existing.workDate)} · ${isDeduct ? 'Trừ quỹ bù giờ' : 'Cộng quỹ bù giờ'}.`,
    });

    await recordSystemLog({
      req,
      module: 'OVERTIME',
      action: isDeduct ? 'APPROVE_COMP_OFF_DEDUCT' : 'APPROVE_OVERTIME',
      targetType: 'OvertimeRecord',
      targetId: updated.id,
      targetLabel: `${existing.employee.fullName} (${existing.employee.employeeCode}) — ${formatYMD(existing.workDate)}`,
      summary: `Duyệt phiếu ${isDeduct ? 'trừ bù' : 'tăng ca'} ${Number(existing.hours)}h của ${existing.employee.fullName}`,
    });

    const { emitOvertimeChangesToBotBd, mapHrmOvertimeToSyncItem } = await import(
      '../integrations/bot-bd-sync.service'
    );
    const approvedItem = mapHrmOvertimeToSyncItem(updated);
    if (approvedItem) emitOvertimeChangesToBotBd([approvedItem]);

    res.json({ success: true, data: serializeOvertime(updated) });
  })
);

router.patch(
  '/:id/reject',
  requirePermission('overtime.approve'),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const body = rejectNoteSchema.parse(req.body);

    const existing = await prisma.overtimeRecord.findUnique({
      where: { id },
      include: { employee: { select: { employeeCode: true, fullName: true } } },
    });
    if (!existing) throw Errors.notFound('Không tìm thấy phiếu.');
    if (existing.status !== 'PENDING_HR') {
      throw Errors.validation('Chỉ có thể từ chối phiếu đang chờ duyệt.');
    }

    const canReject =
      hasPermission(req.user, 'overtime.approve_all_depts') ||
      (req.user!.departmentId !== null && req.user!.departmentId === existing.departmentId);
    if (!canReject) {
      throw Errors.forbiddenDepartment('Bạn chỉ có thể từ chối phiếu thuộc bộ phận của mình.');
    }

    const updated = await prisma.overtimeRecord.update({
      where: { id },
      data: {
        status: 'REJECTED',
        reviewedById: req.user!.id,
        reviewedAt: new Date(),
        reviewNote: body.reviewNote.trim(),
      },
      include: {
        employee: { select: { id: true, employeeCode: true, fullName: true, position: true } },
        department: { select: { id: true, code: true, name: true } },
        createdBy: { select: { id: true, fullName: true, role: true } },
        reviewedBy: { select: { id: true, fullName: true, role: true } },
      },
    });

    await recordSystemLog({
      req,
      module: 'OVERTIME',
      action: 'REJECT_OVERTIME',
      targetType: 'OvertimeRecord',
      targetId: updated.id,
      targetLabel: `${existing.employee.fullName} (${existing.employee.employeeCode}) — ${formatYMD(existing.workDate)}`,
      summary: `Từ chối phiếu ${Number(existing.hours)}h của ${existing.employee.fullName}: ${body.reviewNote.trim()}`,
    });

    const { emitOvertimeChangesToBotBd, mapHrmOvertimeToSyncItem } = await import(
      '../integrations/bot-bd-sync.service'
    );
    const rejectedItem = mapHrmOvertimeToSyncItem(updated);
    if (rejectedItem) emitOvertimeChangesToBotBd([rejectedItem]);

    res.json({ success: true, data: serializeOvertime(updated) });
  })
);

router.get(
  '/export',
  asyncHandler(async (req, res) => {
    const { year, month, period, where } = buildOvertimeWhere(req);
    const items = await prisma.overtimeRecord.findMany({
      where,
      include: {
        employee: { select: { employeeCode: true, fullName: true, position: true } },
        department: { select: { code: true, name: true } },
      },
      orderBy: [{ department: { sortOrder: 'asc' } }, { workDate: 'asc' }, { startTime: 'asc' }],
    });

    const wb = new ExcelJS.Workbook();
    wb.creator = 'HRM System Đầm Vạc';
    const ws = wb.addWorksheet('Phiếu TC & Trừ bù');

    const titlePeriod = period ? period.label.toUpperCase() : `NĂM ${year}`;
    ws.mergeCells('A1:I1');
    ws.getCell('A1').value = `BẢNG TĂNG CA & TRỪ BÙ GIỜ — ${titlePeriod}`;
    ws.getCell('A1').font = { name: 'Times New Roman', size: 13, bold: true };
    ws.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getRow(1).height = 28;

    const headers = ['STT', 'Ngày', 'Loại phiếu', 'Mã NV', 'Họ và tên', 'Bộ phận', 'Khung giờ', 'Số giờ', 'Trạng thái / Lý do'];
    const headerRow = ws.getRow(3);
    headers.forEach((h, i) => {
      const cell = headerRow.getCell(i + 1);
      cell.value = h;
      cell.font = { name: 'Times New Roman', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF047857' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
      cell.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
    });

    const statusLabel = (s: string) =>
      s === 'APPROVED' ? 'Đã duyệt' : s === 'PENDING_HR' ? 'Chờ duyệt' : s === 'REJECTED' ? 'Từ chối' : 'Đã hủy';

    items.forEach((item, idx) => {
      const r = ws.getRow(4 + idx);
      const isDeduct = item.entryType === 'COMP_OFF_DEDUCT';
      const vals = [
        idx + 1,
        formatYMD(item.workDate),
        isDeduct ? 'Trừ bù giờ' : 'Tăng ca (+bù)',
        item.employee.employeeCode,
        item.employee.fullName,
        item.department.code,
        isDeduct ? '—' : `${item.startTime}–${item.endTime}`,
        isDeduct ? -Number(item.hours) : Number(item.hours),
        `[${statusLabel(item.status)}] ${item.reason}`,
      ];
      vals.forEach((v, cIdx) => {
        const cell = r.getCell(cIdx + 1);
        cell.value = v;
        cell.font = {
          name: 'Times New Roman',
          size: 10,
          bold: cIdx === 2 || cIdx === 7,
          color: {
            argb:
              cIdx === 2 || cIdx === 7
                ? isDeduct
                  ? EXCEL_COLOR_PALETTE.amber900
                  : EXCEL_COLOR_PALETTE.blue900
                : EXCEL_COLOR_PALETTE.slate900,
          },
        };
        if (cIdx === 2 || cIdx === 7) {
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: {
              argb: isDeduct ? EXCEL_COLOR_PALETTE.amber100 : EXCEL_COLOR_PALETTE.blue100,
            },
          };
        }
        cell.alignment = { horizontal: [0, 1, 2, 3, 5, 6, 7].includes(cIdx) ? 'center' : 'left', vertical: 'middle', wrapText: cIdx === 8 };
        cell.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
      });
    });

    ws.columns = [
      { width: 6 },
      { width: 12 },
      { width: 14 },
      { width: 11 },
      { width: 24 },
      { width: 14 },
      { width: 14 },
      { width: 10 },
      { width: 38 },
    ];

    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const fileLabel = month ? `T${pad2(month)}_${year}` : `${year}`;
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="TANG_CA_TRU_BU_${fileLabel}.xlsx"`);
    res.send(buf);
  })
);

export const overtimeRouter = router;
