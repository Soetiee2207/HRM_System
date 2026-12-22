import { Router } from 'express';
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
import { recordSystemLog } from '../../utils/systemLog.util';
import { formatYMD, getTodayVN, getWeekByDate, isPastWeek, parseYMD } from '../../utils/week2027.util';
import { sortEmployeesByPosition } from '../../utils/employeeSort.util';
import {
  aggregateOvertimeByEmployee,
  calculateOvertimeHours,
  groupCompOffIncrements,
  hasOvertimeOverlap,
} from './overtime.util';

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
  multiplier: z.coerce.number().min(1.0).max(4.0).optional().default(1.5),
  compensationType: z.enum(['COMP_OFF', 'PAID_OT']).optional().default('COMP_OFF'),
  reason: z.string().trim().min(3, 'Vui lòng nhập lý do/công việc tăng ca (tối thiểu 3 ký tự).').max(500),
  approveImmediately: z.boolean().optional().default(false),
});

const updateOvertimeSchema = z.object({
  startTime: hhmmSchema.optional(),
  endTime: hhmmSchema.optional(),
  multiplier: z.coerce.number().min(1.0).max(4.0).optional(),
  compensationType: z.enum(['COMP_OFF', 'PAID_OT']).optional(),
  reason: z.string().trim().min(3, 'Lý do tối thiểu 3 ký tự.').max(500).optional(),
});

const approveNoteSchema = z.object({
  reviewNote: z.string().trim().max(255).optional().nullable(),
});

const rejectNoteSchema = z.object({
  reviewNote: z.string().trim().min(3, 'Vui lòng nhập lý do từ chối (tối thiểu 3 ký tự).').max(255),
});

const batchApproveSchema = z.object({
  ids: z.array(z.string().uuid()).min(1, 'Vui lòng chọn ít nhất 1 phiếu tăng ca.').max(100),
  reviewNote: z.string().trim().max(255).optional().nullable(),
});

const batchRejectSchema = z.object({
  ids: z.array(z.string().uuid()).min(1, 'Vui lòng chọn ít nhất 1 phiếu tăng ca.').max(100),
  reviewNote: z.string().trim().min(3, 'Vui lòng nhập lý do từ chối (tối thiểu 3 ký tự).').max(255),
});

function pad2(n: number) {
  return String(n).padStart(2, '0');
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
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

  let dateFilter: { gte?: Date; lte?: Date } | undefined;
  if (month && month >= 1 && month <= 12) {
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    dateFilter = {
      gte: parseYMD(`${year}-${pad2(month)}-01`),
      lte: parseYMD(`${year}-${pad2(month)}-${pad2(daysInMonth)}`),
    };
  }

  return {
    year,
    month,
    scopedDeptId,
    where: {
      year,
      ...(scopedDeptId ? { departmentId: scopedDeptId } : {}),
      ...(weekNumber ? { weekNumber } : {}),
      ...(dateFilter ? { workDate: dateFilter } : {}),
      ...(status && ['PENDING_HR', 'APPROVED', 'REJECTED', 'CANCELLED'].includes(status)
        ? { status: status as 'PENDING_HR' | 'APPROVED' | 'REJECTED' | 'CANCELLED' }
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
    const { year, scopedDeptId, where } = buildOvertimeWhere(req);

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
          year,
          status: 'PENDING_HR',
          ...(scopedDeptId ? { departmentId: scopedDeptId } : {}),
        },
      }),
    ]);

    let pendingCount = 0;
    let approvedCount = 0;
    let rejectedCount = 0;
    let approvedHours = 0;
    let pendingHours = 0;
    let compOffHours = 0;
    let paidOtHours = 0;

    for (const r of items) {
      const h = Number(r.hours);
      if (r.status === 'PENDING_HR') {
        pendingCount += 1;
        pendingHours += h;
      } else if (r.status === 'APPROVED') {
        approvedCount += 1;
        approvedHours += h;
        if (r.compensationType === 'COMP_OFF') compOffHours += h;
        else paidOtHours += h;
      } else if (r.status === 'REJECTED') {
        rejectedCount += 1;
      }
    }

    res.json({
      success: true,
      data: {
        items: items.map(serializeOvertime),
        pendingForMeCount: hasPermission(req.user, 'overtime.approve')
          ? pendingHrGlobalCount
          : 0,
        summary: {
          totalRecords: items.length,
          pendingCount,
          approvedCount,
          rejectedCount,
          approvedHours: Math.round(approvedHours * 100) / 100,
          pendingHours: Math.round(pendingHours * 100) / 100,
          compOffHours: Math.round(compOffHours * 100) / 100,
          paidOtHours: Math.round(paidOtHours * 100) / 100,
        },
      },
    });
  })
);

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

async function buildOvertimeSummaryData(params: {
  year: number;
  month?: number;
  scopedDeptId?: string;
  onlyWithActivity?: boolean;
  search?: string;
}) {
  const search = params.search?.trim() ?? '';
  let dateFilter: { gte?: Date; lte?: Date } | undefined;
  if (params.month && params.month >= 1 && params.month <= 12) {
    const daysInMonth = new Date(Date.UTC(params.year, params.month, 0)).getUTCDate();
    dateFilter = {
      gte: parseYMD(`${params.year}-${pad2(params.month)}-01`),
      lte: parseYMD(`${params.year}-${pad2(params.month)}-${pad2(daysInMonth)}`),
    };
  }

  const [departments, otRecords, nbgLeaves] = await Promise.all([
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
        year: params.year,
        ...(params.scopedDeptId ? { departmentId: params.scopedDeptId } : {}),
        ...(dateFilter ? { workDate: dateFilter } : {}),
        status: { in: ['PENDING_HR', 'APPROVED'] },
      },
      select: {
        employeeId: true,
        hours: true,
        multiplier: true,
        compensationType: true,
        status: true,
      },
    }),
    prisma.leaveRequest.findMany({
      where: {
        year: params.year,
        ...(params.scopedDeptId ? { departmentId: params.scopedDeptId } : {}),
        ...(dateFilter ? { workDate: dateFilter } : {}),
        requestedShiftCode: 'NBG',
        status: 'APPROVED',
      },
      select: {
        employeeId: true,
        compOffHours: true,
      },
    }),
  ]);

  const aggMap = aggregateOvertimeByEmployee(
    otRecords.map((r) => ({
      employeeId: r.employeeId,
      hours: Number(r.hours),
      multiplier: Number(r.multiplier),
      compensationType: r.compensationType,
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
    totalApprovedHours: 0,
    pendingHours: 0,
    usedCompOffHoursInPeriod: 0,
    remainingCompOffBalance: 0,
  };

  const deptRows = departments
    .map((dept) => {
      const empRows = sortEmployeesByPosition(dept.employees)
        .map((emp) => {
          const agg = aggMap.get(emp.id) ?? {
            approvedCount: 0,
            pendingCount: 0,
            hours15x: 0,
            hours20x: 0,
            hours30x: 0,
            compOffHours: 0,
            paidOtHours: 0,
            totalApprovedHours: 0,
            pendingHours: 0,
          };
          const usedCompOffHoursInPeriod = usedNbgByEmp.get(emp.id) ?? 0;
          const remainingCompOffBalance = round2(Number(emp.compOffBalance));

          return {
            employeeId: emp.id,
            employeeCode: emp.employeeCode,
            fullName: emp.fullName,
            position: emp.position,
            departmentCode: dept.code,
            ...agg,
            usedCompOffHoursInPeriod,
            remainingCompOffBalance,
          };
        })
        .filter((row) => {
          if (!params.onlyWithActivity) return true;
          return (
            row.approvedCount > 0 ||
            row.pendingCount > 0 ||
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
          paidOtHours: round2(acc.paidOtHours + r.paidOtHours),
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
      companyTotals.hours20x = round2(companyTotals.hours20x + deptTotals.hours20x);
      companyTotals.hours30x = round2(companyTotals.hours30x + deptTotals.hours30x);
      companyTotals.compOffHours = round2(companyTotals.compOffHours + deptTotals.compOffHours);
      companyTotals.paidOtHours = round2(companyTotals.paidOtHours + deptTotals.paidOtHours);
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
        compOffBalance: true,
      },
    });
    if (!employee) throw Errors.notFound('Không tìm thấy nhân sự.');

    resolveScopedDepartmentId(req, employee.departmentId);

    const [otRows, nbgRequests] = await Promise.all([
      prisma.overtimeRecord.findMany({
        where: {
          employeeId,
          compensationType: 'COMP_OFF',
          status: { in: ['APPROVED', 'PENDING_HR'] },
        },
        select: { hours: true, status: true },
      }),
      prisma.leaveRequest.findMany({
        where: {
          employeeId,
          requestedShiftCode: 'NBG',
          status: { in: ['APPROVED', 'PENDING_DEPT_MANAGER', 'PENDING_HR'] },
        },
        select: { compOffHours: true, status: true },
      }),
    ]);

    let earnedApprovedHours = 0;
    let earnedPendingHours = 0;
    for (const r of otRows) {
      if (r.status === 'APPROVED') earnedApprovedHours += Number(r.hours);
      else earnedPendingHours += Number(r.hours);
    }

    let usedApprovedHours = 0;
    let usedPendingHours = 0;
    for (const lr of nbgRequests) {
      const h = lr.compOffHours ? Number(lr.compOffHours) : 0;
      if (lr.status === 'APPROVED') usedApprovedHours += h;
      else usedPendingHours += h;
    }

    const currentBalance = round2(Number(employee.compOffBalance));
    const availableHours = Math.max(0, round2(currentBalance - usedPendingHours));

    res.json({
      success: true,
      data: {
        employeeId: employee.id,
        employeeCode: employee.employeeCode,
        fullName: employee.fullName,
        currentBalance,
        earnedApprovedHours: round2(earnedApprovedHours),
        earnedPendingHours: round2(earnedPendingHours),
        usedApprovedHours: round2(usedApprovedHours),
        usedPendingHours: round2(usedPendingHours),
        availableHours,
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
      throw Errors.validation('Không có phiếu tăng ca nào đang chờ duyệt thuộc phạm vi của bạn.');
    }

    const validIds = records.map((r) => r.id);
    const compIncrements = groupCompOffIncrements(
      records.map((r) => ({
        employeeId: r.employeeId,
        hours: Number(r.hours),
        compensationType: r.compensationType,
      }))
    );

    const totalHoursApproved = round2(records.reduce((s, r) => s + Number(r.hours), 0));
    const isDeptMgr = !isAdminOrHR(req.user!.role);

    await prisma.$transaction(async (tx) => {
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

      for (const [empId, incHours] of compIncrements.entries()) {
        if (incHours > 0) {
          await tx.employee.update({
            where: { id: empId },
            data: { compOffBalance: { increment: new Prisma.Decimal(incHours) } },
          });
        }
      }

      if (isDeptMgr) {
        for (const rec of records) {
          await createHrNotification({
            db: tx,
            eventType: 'OVERTIME_APPROVED_BY_MANAGER',
            referenceType: 'OvertimeRecord',
            referenceId: rec.id,
            departmentId: rec.departmentId,
            departmentCode: rec.department.code,
            actorName: req.user!.fullName,
            employeeName: rec.employee.fullName,
            employeeCode: rec.employee.employeeCode,
            title: `${rec.department.code}: ${req.user!.fullName} đã duyệt tăng ca ${Number(rec.hours)}h cho ${rec.employee.fullName}`,
            message: `Ngày ${formatYMD(rec.workDate)} (${rec.startTime}–${rec.endTime}) · ${rec.compensationType === 'COMP_OFF' ? 'Cộng nghỉ bù' : 'Tính lương OT'}. Đã tự động ghi nhận chính thức.`,
          });
        }
      }
    });

    await recordSystemLog({
      req,
      module: 'OVERTIME',
      action: 'BATCH_APPROVE_OVERTIME',
      targetType: 'OvertimeRecord',
      targetLabel: `${records.length} phiếu tăng ca (${totalHoursApproved}h)`,
      summary: `Duyệt hàng loạt ${records.length} phiếu tăng ca (${totalHoursApproved}h)`,
      metadata: { ids: validIds, totalHoursApproved },
    });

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
      throw Errors.validation('Không có phiếu tăng ca nào đang chờ duyệt để từ chối.');
    }

    await recordSystemLog({
      req,
      module: 'OVERTIME',
      action: 'BATCH_REJECT_OVERTIME',
      severity: 'INFO',
      targetType: 'OvertimeRecord',
      targetLabel: `${result.count} phiếu tăng ca`,
      summary: `Từ chối hàng loạt ${result.count} phiếu tăng ca: ${body.reviewNote.trim()}`,
      metadata: { ids: uniqueIds, count: result.count },
    });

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

    const targetYear = Number(body.workDate.slice(0, 4)) || 2027;
    const week = getWeekByDate(body.workDate, targetYear);
    if (!week) {
      throw Errors.validation(`Ngày tăng ca nằm ngoài phạm vi lịch tuần năm ${targetYear}.`);
    }

    const today = getTodayVN();
    const pastWeekEdit = isPastWeek(week, today);
    const canEditPastWeek =
      hasPermission(req.user, 'schedules.edit_past_week') || isAdminOrHR(req.user!.role);
    if (pastWeekEdit && !canEditPastWeek) {
      throw Errors.weekLocked(
        `Tuần ${week.weekNumber} đã kết thúc sau Chủ Nhật. Bạn không thể đăng ký tăng ca cho tuần cũ.`
      );
    }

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
      resolveScopedDepartmentId(req, emp.departmentId);
    }

    const workDateObj = parseYMD(body.workDate);
    const existingSameDay = await prisma.overtimeRecord.findMany({
      where: {
        employeeId: { in: uniqueEmpIds },
        workDate: workDateObj,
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
            year: week.year,
            weekNumber: week.weekNumber,
            startTime: body.startTime,
            endTime: body.endTime,
            hours: new Prisma.Decimal(hours),
            multiplier: new Prisma.Decimal(body.multiplier),
            compensationType: body.compensationType,
            reason: body.reason.trim(),
            status: autoApprove ? 'APPROVED' : 'PENDING_HR',
            createdById: req.user!.id,
            ...(autoApprove
              ? {
                  reviewedById: req.user!.id,
                  reviewedAt: new Date(),
                  reviewNote: isDeptMgr
                    ? 'Trưởng bộ phận tạo & ghi nhận ngay'
                    : 'HCNS/Admin tạo & duyệt ngay',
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

        if (autoApprove && body.compensationType === 'COMP_OFF') {
          await tx.employee.update({
            where: { id: emp.id },
            data: { compOffBalance: { increment: new Prisma.Decimal(hours) } },
          });
        }

        if (autoApprove && isDeptMgr) {
          await createHrNotification({
            db: tx,
            eventType: 'OVERTIME_APPROVED_BY_MANAGER',
            referenceType: 'OvertimeRecord',
            referenceId: created.id,
            departmentId: emp.departmentId,
            departmentCode: emp.department.code,
            actorName: req.user!.fullName,
            employeeName: emp.fullName,
            employeeCode: emp.employeeCode,
            title: `${emp.department.code}: ${req.user!.fullName} đã duyệt tăng ca ${hours}h cho ${emp.fullName}`,
            message: `Ngày ${body.workDate} (${body.startTime}–${body.endTime}) · ${body.compensationType === 'COMP_OFF' ? 'Cộng nghỉ bù' : 'Tính lương OT'} · Lý do: ${body.reason.trim()}`,
          });
        }

        results.push(created);
      }
      return results;
    });

    await recordSystemLog({
      req,
      module: 'OVERTIME',
      action: autoApprove ? 'CREATE_OVERTIME_APPROVED' : 'CREATE_OVERTIME_PENDING',
      severity: pastWeekEdit ? 'WARNING' : 'INFO',
      targetType: 'OvertimeRecord',
      targetLabel: `${createdRecords.length} nhân sự — ${body.workDate} (${body.startTime}–${body.endTime})`,
      summary: `${autoApprove ? 'Ghi nhận ngay' : 'Đăng ký'} tăng ca ${hours}h cho ${createdRecords.length} nhân sự ngày ${body.workDate}`,
      isPastWeekEdit: pastWeekEdit,
      metadata: { hours, compensationType: body.compensationType, autoApprove },
    });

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

    const existing = await prisma.overtimeRecord.findUnique({ where: { id } });
    if (!existing) throw Errors.notFound('Không tìm thấy bản ghi tăng ca.');

    resolveScopedDepartmentId(req, existing.departmentId);
    const isPrivileged = isAdminOrHR(req.user!.role);

    if (!isPrivileged && existing.status !== 'PENDING_HR') {
      throw Errors.forbiddenRole('Chỉ sửa được bản ghi tăng ca khi đang ở trạng thái Chờ HCNS duyệt.');
    }
    if (existing.status === 'REJECTED' || existing.status === 'CANCELLED') {
      throw Errors.validation('Không thể chỉnh sửa bản ghi tăng ca đã bị từ chối hoặc hủy.');
    }

    const nextStart = body.startTime ?? existing.startTime;
    const nextEnd = body.endTime ?? existing.endTime;
    let nextHours: number;
    try {
      nextHours = calculateOvertimeHours(nextStart, nextEnd);
    } catch (err) {
      throw Errors.validation(err instanceof Error ? err.message : 'Khung giờ tăng ca không hợp lệ.');
    }

    const otherSameDay = await prisma.overtimeRecord.findMany({
      where: {
        id: { not: existing.id },
        employeeId: existing.employeeId,
        workDate: existing.workDate,
        status: { in: ['PENDING_HR', 'APPROVED'] },
      },
      select: { startTime: true, endTime: true },
    });
    if (hasOvertimeOverlap(otherSameDay, nextStart, nextEnd)) {
      throw Errors.conflict('Khung giờ tăng ca bị trùng với bản ghi khác trong cùng ngày.');
    }

    const nextCompType = body.compensationType ?? existing.compensationType;
    const oldCompHours =
      existing.status === 'APPROVED' && existing.compensationType === 'COMP_OFF'
        ? Number(existing.hours)
        : 0;
    const newCompHours =
      existing.status === 'APPROVED' && nextCompType === 'COMP_OFF' ? nextHours : 0;
    const compDelta = Math.round((newCompHours - oldCompHours) * 100) / 100;

    const updated = await prisma.$transaction(async (tx) => {
      if (compDelta !== 0) {
        await tx.employee.update({
          where: { id: existing.employeeId },
          data: { compOffBalance: { increment: new Prisma.Decimal(compDelta) } },
        });
      }
      return tx.overtimeRecord.update({
        where: { id },
        data: {
          startTime: nextStart,
          endTime: nextEnd,
          hours: new Prisma.Decimal(nextHours),
          multiplier:
            body.multiplier !== undefined ? new Prisma.Decimal(body.multiplier) : undefined,
          compensationType: nextCompType,
          reason: body.reason !== undefined ? body.reason.trim() : undefined,
        },
        include: {
          employee: { select: { id: true, employeeCode: true, fullName: true, position: true } },
          department: { select: { id: true, code: true, name: true } },
          createdBy: { select: { id: true, fullName: true, role: true } },
          reviewedBy: { select: { id: true, fullName: true, role: true } },
        },
      });
    });

    res.json({ success: true, data: serializeOvertime(updated) });
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const existing = await prisma.overtimeRecord.findUnique({ where: { id } });
    if (!existing) throw Errors.notFound('Không tìm thấy bản ghi tăng ca.');

    resolveScopedDepartmentId(req, existing.departmentId);
    const isPrivileged = isAdminOrHR(req.user!.role);

    if (!isPrivileged && existing.status !== 'PENDING_HR') {
      throw Errors.forbiddenRole('Bộ phận chỉ được xóa phiếu tăng ca khi đang chờ HCNS duyệt.');
    }

    await prisma.$transaction(async (tx) => {
      if (existing.status === 'APPROVED' && existing.compensationType === 'COMP_OFF') {
        await tx.employee.update({
          where: { id: existing.employeeId },
          data: {
            compOffBalance: { decrement: existing.hours },
          },
        });
      }
      await tx.overtimeRecord.delete({ where: { id } });
    });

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
        employee: { select: { id: true, employeeCode: true, fullName: true } },
        department: { select: { id: true, code: true } },
      },
    });
    if (!existing) throw Errors.notFound('Không tìm thấy bản ghi tăng ca.');
    if (existing.status !== 'PENDING_HR') {
      throw Errors.validation('Phiếu tăng ca này không còn ở trạng thái Chờ duyệt.');
    }

    const canApprove =
      hasPermission(req.user, 'overtime.approve_all_depts') ||
      (req.user!.departmentId !== null && req.user!.departmentId === existing.departmentId);
    if (!canApprove) {
      throw Errors.forbiddenDepartment('Bạn chỉ có thể duyệt phiếu tăng ca thuộc bộ phận của mình.');
    }

    const isDeptMgr = !isAdminOrHR(req.user!.role);

    const updated = await prisma.$transaction(async (tx) => {
      const rec = await tx.overtimeRecord.update({
        where: { id },
        data: {
          status: 'APPROVED',
          reviewedById: req.user!.id,
          reviewedAt: new Date(),
          reviewNote:
            body.reviewNote?.trim() ||
            (isDeptMgr ? 'Trưởng bộ phận phê duyệt & ghi nhận ngay' : null),
        },
        include: {
          employee: { select: { id: true, employeeCode: true, fullName: true, position: true } },
          department: { select: { id: true, code: true, name: true } },
          createdBy: { select: { id: true, fullName: true, role: true } },
          reviewedBy: { select: { id: true, fullName: true, role: true } },
        },
      });

      if (existing.compensationType === 'COMP_OFF') {
        await tx.employee.update({
          where: { id: existing.employeeId },
          data: { compOffBalance: { increment: existing.hours } },
        });
      }

      if (isDeptMgr) {
        await createHrNotification({
          db: tx,
          eventType: 'OVERTIME_APPROVED_BY_MANAGER',
          referenceType: 'OvertimeRecord',
          referenceId: rec.id,
          departmentId: existing.departmentId,
          departmentCode: existing.department.code,
          actorName: req.user!.fullName,
          employeeName: existing.employee.fullName,
          employeeCode: existing.employee.employeeCode,
          title: `${existing.department.code}: ${req.user!.fullName} đã duyệt tăng ca ${Number(existing.hours)}h cho ${existing.employee.fullName}`,
          message: `Ngày ${formatYMD(existing.workDate)} (${existing.startTime}–${existing.endTime}) · ${existing.compensationType === 'COMP_OFF' ? 'Cộng nghỉ bù' : 'Tính lương OT'}. Hệ thống đã ghi nhận ngay.`,
        });
      }

      return rec;
    });

    await recordSystemLog({
      req,
      module: 'OVERTIME',
      action: 'APPROVE_OVERTIME',
      targetType: 'OvertimeRecord',
      targetId: updated.id,
      targetLabel: `${existing.employee.fullName} (${existing.employee.employeeCode}) — ${formatYMD(existing.workDate)}`,
      summary: `Duyệt phiếu tăng ca ${Number(existing.hours)}h của ${existing.employee.fullName}`,
      metadata: { hours: Number(existing.hours), compensationType: existing.compensationType },
    });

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
    if (!existing) throw Errors.notFound('Không tìm thấy bản ghi tăng ca.');
    if (existing.status !== 'PENDING_HR') {
      throw Errors.validation('Chỉ có thể từ chối phiếu tăng ca đang chờ duyệt.');
    }

    const canReject =
      hasPermission(req.user, 'overtime.approve_all_depts') ||
      (req.user!.departmentId !== null && req.user!.departmentId === existing.departmentId);
    if (!canReject) {
      throw Errors.forbiddenDepartment('Bạn chỉ có thể từ chối phiếu tăng ca thuộc bộ phận của mình.');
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
      summary: `Từ chối phiếu tăng ca ${Number(existing.hours)}h của ${existing.employee.fullName}: ${body.reviewNote.trim()}`,
    });

    res.json({ success: true, data: serializeOvertime(updated) });
  })
);

router.get(
  '/export',
  asyncHandler(async (req, res) => {
    const { year, month, where } = buildOvertimeWhere(req);
    const items = await prisma.overtimeRecord.findMany({
      where,
      include: {
        employee: { select: { employeeCode: true, fullName: true, position: true } },
        department: { select: { code: true, name: true } },
        createdBy: { select: { fullName: true } },
        reviewedBy: { select: { fullName: true } },
      },
      orderBy: [{ department: { sortOrder: 'asc' } }, { workDate: 'asc' }, { startTime: 'asc' }],
    });

    const wb = new ExcelJS.Workbook();
    wb.creator = 'HRM System Đầm Vạc';
    const ws = wb.addWorksheet('Bảng tăng ca');

    const titlePeriod = month ? `THÁNG ${pad2(month)}/${year}` : `NĂM ${year}`;
    ws.mergeCells('A1:K1');
    ws.getCell('A1').value = `BẢNG TỔNG HỢP TĂNG CA LÀM VIỆC — ${titlePeriod}`;
    ws.getCell('A1').font = { name: 'Times New Roman', size: 13, bold: true };
    ws.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getRow(1).height = 28;

    const headers = [
      'STT',
      'Ngày',
      'Mã NV',
      'Họ và tên',
      'Bộ phận',
      'Từ giờ',
      'Đến giờ',
      'Số giờ',
      'Hệ số',
      'Hình thức',
      'Trạng thái / Lý do',
    ];
    const headerRow = ws.getRow(3);
    headers.forEach((h, i) => {
      const cell = headerRow.getCell(i + 1);
      cell.value = h;
      cell.font = { name: 'Times New Roman', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF047857' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.border = {
        top: { style: 'thin' },
        left: { style: 'thin' },
        bottom: { style: 'thin' },
        right: { style: 'thin' },
      };
    });
    headerRow.height = 24;

    const statusLabel = (s: string) =>
      s === 'APPROVED'
        ? 'Đã duyệt'
        : s === 'PENDING_HR'
          ? 'Chờ HCNS'
          : s === 'REJECTED'
            ? 'Từ chối'
            : 'Đã hủy';

    items.forEach((item, idx) => {
      const r = ws.getRow(4 + idx);
      const vals = [
        idx + 1,
        formatYMD(item.workDate),
        item.employee.employeeCode,
        item.employee.fullName,
        item.department.code,
        item.startTime,
        item.endTime,
        Number(item.hours),
        `${Number(item.multiplier)}x`,
        item.compensationType === 'COMP_OFF' ? 'Quy đổi nghỉ bù' : 'Tính công tăng ca',
        `[${statusLabel(item.status)}] ${item.reason}`,
      ];
      vals.forEach((v, cIdx) => {
        const cell = r.getCell(cIdx + 1);
        cell.value = v;
        cell.font = { name: 'Times New Roman', size: 10 };
        cell.alignment = {
          horizontal: [0, 1, 2, 5, 6, 7, 8].includes(cIdx) ? 'center' : 'left',
          vertical: 'middle',
          wrapText: cIdx === 10,
        };
        cell.border = {
          top: { style: 'thin' },
          left: { style: 'thin' },
          bottom: { style: 'thin' },
          right: { style: 'thin' },
        };
      });
    });

    ws.columns = [
      { width: 6 },
      { width: 12 },
      { width: 12 },
      { width: 24 },
      { width: 15 },
      { width: 9 },
      { width: 9 },
      { width: 9 },
      { width: 8 },
      { width: 18 },
      { width: 38 },
    ];

    // Sheet 2: Tổng hợp theo nhân sự
    const scopedDeptId =
      typeof req.query.departmentId === 'string' && req.query.departmentId
        ? resolveScopedDepartmentId(req, req.query.departmentId)
        : resolveScopedDepartmentId(req, undefined);
    const summaryData = await buildOvertimeSummaryData({
      year,
      month,
      scopedDeptId,
      onlyWithActivity: true,
      search: typeof req.query.search === 'string' ? req.query.search : '',
    });

    const wsSum = wb.addWorksheet('Tổng hợp theo nhân sự');
    wsSum.mergeCells('A1:N1');
    wsSum.getCell('A1').value = `BẢNG TỔNG HỢP GIỜ TĂNG CA & QUỸ NGHỈ BÙ — ${titlePeriod}`;
    wsSum.getCell('A1').font = { name: 'Times New Roman', size: 13, bold: true };
    wsSum.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };
    wsSum.getRow(1).height = 28;

    const sumHeaders = [
      'STT',
      'Mã NV',
      'Họ và tên',
      'Bộ phận',
      'Chức vụ',
      'Số lượt duyệt',
      'Giờ 1.5x',
      'Giờ 2.0x',
      'Giờ 3.0x',
      'Quy đổi nghỉ bù (h)',
      'Tính công OT (h)',
      'Tổng giờ duyệt',
      'NBG đã dùng (h)',
      'Quỹ bù còn lại (h)',
    ];
    const sumHeaderRow = wsSum.getRow(3);
    sumHeaderRow.height = 24;
    sumHeaders.forEach((h, i) => {
      const c = sumHeaderRow.getCell(i + 1);
      c.value = h;
      c.font = { name: 'Times New Roman', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF047857' } };
      c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      c.border = {
        top: { style: 'thin' },
        left: { style: 'thin' },
        bottom: { style: 'thin' },
        right: { style: 'thin' },
      };
    });

    let sumRowIdx = 4;
    let stt = 1;
    for (const dept of summaryData.departments) {
      for (const emp of dept.employees) {
        const r = wsSum.getRow(sumRowIdx);
        const vals = [
          stt++,
          emp.employeeCode,
          emp.fullName,
          emp.departmentCode,
          emp.position,
          emp.approvedCount,
          emp.hours15x,
          emp.hours20x,
          emp.hours30x,
          emp.compOffHours,
          emp.paidOtHours,
          { formula: `J${sumRowIdx}+K${sumRowIdx}`, result: emp.totalApprovedHours },
          emp.usedCompOffHoursInPeriod,
          emp.remainingCompOffBalance,
        ];
        vals.forEach((v, cIdx) => {
          const cell = r.getCell(cIdx + 1);
          cell.value = v;
          cell.font = { name: 'Times New Roman', size: 10, bold: cIdx === 11 || cIdx === 13 };
          cell.alignment = {
            horizontal: [2, 4].includes(cIdx) ? 'left' : 'center',
            vertical: 'middle',
          };
          cell.border = {
            top: { style: 'thin' },
            left: { style: 'thin' },
            bottom: { style: 'thin' },
            right: { style: 'thin' },
          };
        });
        sumRowIdx += 1;
      }
    }

    if (sumRowIdx > 4) {
      wsSum.mergeCells(`A${sumRowIdx}:E${sumRowIdx}`);
      const tRow = wsSum.getRow(sumRowIdx);
      tRow.getCell(1).value = 'TỔNG CỘNG';
      const cols = ['F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N'];
      cols.forEach((colLet, idx) => {
        tRow.getCell(6 + idx).value = {
          formula: `SUM(${colLet}4:${colLet}${sumRowIdx - 1})`,
        };
      });
      for (let c = 1; c <= 14; c++) {
        const cell = tRow.getCell(c);
        cell.font = { name: 'Times New Roman', size: 10, bold: true };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE4E4E7' } };
        cell.border = {
          top: { style: 'thin' },
          left: { style: 'thin' },
          bottom: { style: 'thin' },
          right: { style: 'thin' },
        };
        cell.alignment = { horizontal: c === 1 ? 'left' : 'center', vertical: 'middle' };
      }
    }

    wsSum.columns = [
      { width: 6 },
      { width: 11 },
      { width: 24 },
      { width: 14 },
      { width: 20 },
      { width: 11 },
      { width: 10 },
      { width: 10 },
      { width: 10 },
      { width: 15 },
      { width: 15 },
      { width: 14 },
      { width: 14 },
      { width: 15 },
    ];

    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const fileLabel = month ? `${pad2(month)}_${year}` : `${year}`;
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="BANG_TANG_CA_${fileLabel}.xlsx"`
    );
    res.send(buf);
  })
);

export const overtimeRouter = router;
