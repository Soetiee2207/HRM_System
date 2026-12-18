import { Request, Response, Router } from 'express';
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
import {
  evaluateShift,
  normalizeShiftCode,
  requiresLeaveApprovalCode,
  ShiftRuleInput,
} from '../../utils/shiftFormula.util';
import { recordSystemLog } from '../../utils/systemLog.util';
import { resolveDepartmentWeekLock } from '../../utils/weekLock.util';
import { formatYMD, getTodayVN, getWeekByDate, isPastWeek, parseYMD } from '../../utils/week2027.util';

const router = Router();
router.use(authenticate, requireNonCaddie);

const LEAVE_INCLUDE = {
  employee: { select: { id: true, employeeCode: true, fullName: true, position: true } },
  department: { select: { id: true, code: true, name: true } },
  requestedBy: { select: { id: true, fullName: true, role: true } },
  deptReviewedBy: { select: { id: true, fullName: true, role: true } },
  hrReviewedBy: { select: { id: true, fullName: true, role: true } },
} as const;

const createLeaveRequestSchema = z.object({
  employeeId: z.string().uuid('Nhân sự không hợp lệ.'),
  workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày không đúng định dạng YYYY-MM-DD.'),
  requestedShiftCode: z.string().min(1, 'Vui lòng chọn mã nghỉ.').max(40),
  compOffHours: z.coerce.number().min(0.5).max(12).optional().nullable(),
  compOffSession: z.enum(['MORNING', 'AFTERNOON', 'FULL_DAY']).optional().nullable(),
  reason: z.string().trim().min(3, 'Vui lòng nhập lý do nghỉ (tối thiểu 3 ký tự).').max(500),
  applyImmediately: z.boolean().optional().default(false),
});

const approveNoteSchema = z.object({
  reviewNote: z.string().trim().max(255).optional().nullable(),
});

const rejectSchema = z.object({
  reviewNote: z.string().trim().min(3, 'Vui lòng nhập lý do từ chối (tối thiểu 3 ký tự).').max(255),
});

function formatCompOffSessionLabel(session: string | null | undefined): string {
  if (session === 'MORNING') return 'Buổi sáng';
  if (session === 'AFTERNOON') return 'Buổi chiều';
  if (session === 'FULL_DAY') return 'Cả ngày';
  return '';
}

function serializeLeaveRequest(lr: {
  id: string;
  employeeId: string;
  departmentId: string;
  workDate: Date;
  year: number;
  weekNumber: number;
  requestedShiftCode: string;
  previousShiftCode: string | null;
  compOffHours: Prisma.Decimal | number | null;
  compOffSession: string | null;
  reason: string;
  status: string;
  deptReviewedAt: Date | null;
  deptReviewNote: string | null;
  hrReviewedAt: Date | null;
  hrReviewNote: string | null;
  createdAt: Date;
  employee: { id: string; employeeCode: string; fullName: string; position: string };
  department: { id: string; code: string; name: string };
  requestedBy: { id: string; fullName: string; role: string } | null;
  deptReviewedBy: { id: string; fullName: string; role: string } | null;
  hrReviewedBy: { id: string; fullName: string; role: string } | null;
}) {
  return {
    ...lr,
    compOffHours: lr.compOffHours != null ? Number(lr.compOffHours) : null,
    workDate: formatYMD(lr.workDate),
    deptReviewedAt: lr.deptReviewedAt ? lr.deptReviewedAt.toISOString() : null,
    hrReviewedAt: lr.hrReviewedAt ? lr.hrReviewedAt.toISOString() : null,
    createdAt: lr.createdAt.toISOString(),
  };
}

function canReceiveHrNotifications(req: Request): boolean {
  if (!req.user) return false;
  return (
    isAdminOrHR(req.user.role) ||
    hasPermission(req.user, 'approvals.approve_all_depts') ||
    hasPermission(req.user, 'leave_ledger.manage')
  );
}

router.get(
  '/hr-notifications',
  asyncHandler(async (req, res) => {
    if (!canReceiveHrNotifications(req)) {
      return res.json({ success: true, data: { items: [], unreadCount: 0 } });
    }

    const unreadOnly = req.query.unreadOnly === 'true';
    const [items, unreadCount] = await Promise.all([
      prisma.hrNotification.findMany({
        where: unreadOnly ? { isRead: false } : {},
        orderBy: [{ isRead: 'asc' }, { createdAt: 'desc' }],
        take: 100,
      }),
      prisma.hrNotification.count({ where: { isRead: false } }),
    ]);

    res.json({
      success: true,
      data: {
        items: items.map((n) => ({
          ...n,
          readAt: n.readAt ? n.readAt.toISOString() : null,
          createdAt: n.createdAt.toISOString(),
        })),
        unreadCount,
      },
    });
  })
);

router.patch(
  '/hr-notifications/read-all',
  asyncHandler(async (req, res) => {
    if (!canReceiveHrNotifications(req)) {
      throw Errors.forbiddenRole('Chỉ Phòng HCNS hoặc Admin mới thao tác thông báo này.');
    }
    const result = await prisma.hrNotification.updateMany({
      where: { isRead: false },
      data: { isRead: true, readById: req.user!.id, readAt: new Date() },
    });
    res.json({ success: true, data: { updated: result.count } });
  })
);

router.patch(
  '/hr-notifications/:notifId/read',
  asyncHandler(async (req, res) => {
    if (!canReceiveHrNotifications(req)) {
      throw Errors.forbiddenRole('Chỉ Phòng HCNS hoặc Admin mới thao tác thông báo này.');
    }
    const notifId = String(req.params.notifId);
    const updated = await prisma.hrNotification.update({
      where: { id: notifId },
      data: { isRead: true, readById: req.user!.id, readAt: new Date() },
    });
    res.json({
      success: true,
      data: {
        ...updated,
        readAt: updated.readAt ? updated.readAt.toISOString() : null,
        createdAt: updated.createdAt.toISOString(),
      },
    });
  })
);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const requestedDeptId =
      typeof req.query.departmentId === 'string' ? req.query.departmentId : undefined;
    const scopedDeptId = resolveScopedDepartmentId(req, requestedDeptId);
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const weekNumber = req.query.weekNumber ? Number(req.query.weekNumber) : undefined;
    const fromDate = typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined;
    const toDate = typeof req.query.toDate === 'string' ? req.query.toDate : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

    const statusFilter =
      status === 'PENDING'
        ? { status: { in: ['PENDING_DEPT_MANAGER', 'PENDING_HR'] as ('PENDING_DEPT_MANAGER' | 'PENDING_HR')[] } }
        : status &&
            ['PENDING_DEPT_MANAGER', 'PENDING_HR', 'APPROVED', 'REJECTED', 'CANCELLED'].includes(status)
          ? { status: status as 'PENDING_DEPT_MANAGER' | 'PENDING_HR' | 'APPROVED' | 'REJECTED' | 'CANCELLED' }
          : {};

    const where = {
      ...(scopedDeptId ? { departmentId: scopedDeptId } : {}),
      ...statusFilter,
      ...(weekNumber ? { weekNumber } : {}),
      ...(fromDate || toDate
        ? {
            workDate: {
              ...(fromDate ? { gte: parseYMD(fromDate) } : {}),
              ...(toDate ? { lte: parseYMD(toDate) } : {}),
            },
          }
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
    };

    const scopeForCount = hasPermission(req.user, 'approvals.approve_all_depts')
      ? undefined
      : req.user!.departmentId ?? undefined;

    const [items, pendingDeptCount, pendingHrCount, approvedCount, rejectedCount] = await Promise.all([
      prisma.leaveRequest.findMany({
        where,
        include: LEAVE_INCLUDE,
        orderBy: [{ createdAt: 'desc' }],
        take: 250,
      }),
      prisma.leaveRequest.count({
        where: {
          status: 'PENDING_DEPT_MANAGER',
          ...(scopeForCount ? { departmentId: scopeForCount } : {}),
        },
      }),
      prisma.leaveRequest.count({
        where: {
          status: 'PENDING_HR',
          ...(scopeForCount ? { departmentId: scopeForCount } : {}),
        },
      }),
      prisma.leaveRequest.count({
        where: {
          status: 'APPROVED',
          ...(scopeForCount ? { departmentId: scopeForCount } : {}),
        },
      }),
      prisma.leaveRequest.count({
        where: {
          status: 'REJECTED',
          ...(scopeForCount ? { departmentId: scopeForCount } : {}),
        },
      }),
    ]);

    const pendingForMeCount = hasPermission(req.user, 'approvals.approve_leave_ot')
      ? pendingDeptCount + pendingHrCount
      : 0;

    res.json({
      success: true,
      data: {
        items: items.map(serializeLeaveRequest),
        pendingForMeCount,
        counts: {
          pendingDept: pendingDeptCount,
          pendingHr: pendingHrCount,
          pendingTotal: pendingDeptCount + pendingHrCount,
          approved: approvedCount,
          rejected: rejectedCount,
        },
      },
    });
  })
);

router.post(
  '/',
  requirePermission('approvals.submit_leave', 'approvals.approve_leave_ot'),
  asyncHandler(async (req, res) => {
    const body = createLeaveRequestSchema.parse(req.body);
    const today = getTodayVN();
    const targetYear = Number(body.workDate.slice(0, 4)) || 2027;
    const week = getWeekByDate(body.workDate, targetYear);
    if (!week) {
      throw Errors.validation(`Ngày nghỉ nằm ngoài phạm vi lịch tuần năm ${targetYear}.`);
    }

    const employee = await prisma.employee.findUnique({
      where: { id: body.employeeId },
      include: { department: { include: { shiftRules: true } } },
    });
    if (!employee) throw Errors.notFound('Không tìm thấy nhân sự.');

    resolveScopedDepartmentId(req, employee.departmentId);

    const canOverrideLock =
      hasPermission(req.user, 'schedules.edit_past_week') || isAdminOrHR(req.user!.role);
    const lockRecord = await prisma.weekDepartmentLock.findUnique({
      where: {
        uq_year_week_dept_lock: {
          year: week.year,
          weekNumber: week.weekNumber,
          departmentId: employee.departmentId,
        },
      },
    });
    const resolvedLock = resolveDepartmentWeekLock({
      week,
      todayYMD: today,
      role: req.user!.role,
      lockRecord,
      canEditPastWeek: hasPermission(req.user, 'schedules.edit_past_week') || req.user!.role === 'HR_MANAGER',
    });
    if (!resolvedLock.canEdit && !canOverrideLock) {
      throw Errors.weekLocked(
        `Tuần ${week.weekNumber} của bộ phận đã khóa sau Chủ Nhật. Bạn không thể tạo đơn nghỉ cho tuần cũ.`
      );
    }

    const normalizedCode = normalizeShiftCode(body.requestedShiftCode);
    if (!requiresLeaveApprovalCode(normalizedCode)) {
      throw Errors.validation(
        `Mã "${normalizedCode}" không thuộc nhóm mã nghỉ cần duyệt (NT được điền trực tiếp trên bảng tuần).`
      );
    }

    let canonicalCode = normalizedCode;
    if (!hasPermission(req.user, 'schedules.edit_all_depts')) {
      const matched = employee.department.shiftRules.find(
        (r) => normalizeShiftCode(r.shiftCode).toUpperCase() === normalizedCode.toUpperCase()
      );
      if (!matched) {
        throw Errors.validation(
          `Mã nghỉ "${normalizedCode}" không nằm trong danh mục chuẩn của ${employee.department.code}.`
        );
      }
      canonicalCode = matched.shiftCode;
    }

    const isNbg = canonicalCode.toUpperCase() === 'NBG';
    let compOffHoursVal: number | null = null;
    let compOffSessionVal: 'MORNING' | 'AFTERNOON' | 'FULL_DAY' | null = null;

    if (isNbg) {
      if (!body.compOffHours || !body.compOffSession) {
        throw Errors.validation(
          'Khi chọn Nghỉ bù giờ (NBG), vui lòng chọn số giờ nghỉ bù và buổi nghỉ bù (Sáng / Chiều / Cả ngày).'
        );
      }
      compOffHoursVal = Math.round(body.compOffHours * 10) / 10;
      compOffSessionVal = body.compOffSession;

      const pendingNbgs = await prisma.leaveRequest.findMany({
        where: {
          employeeId: employee.id,
          requestedShiftCode: 'NBG',
          status: { in: ['PENDING_DEPT_MANAGER', 'PENDING_HR'] },
        },
        select: { compOffHours: true },
      });
      const usedPending = pendingNbgs.reduce(
        (sum, item) => sum + (item.compOffHours ? Number(item.compOffHours) : 0),
        0
      );
      const availableHours = Math.max(
        0,
        Math.round((Number(employee.compOffBalance) - usedPending) * 100) / 100
      );
      if (compOffHoursVal > availableHours) {
        throw Errors.validation(
          `Số giờ nghỉ bù còn lại của ${employee.fullName} là ${availableHours}h (không đủ để nghỉ ${compOffHoursVal}h).`
        );
      }
    }

    const workDateObj = parseYMD(body.workDate);

    const existingPending = await prisma.leaveRequest.findFirst({
      where: {
        employeeId: employee.id,
        workDate: workDateObj,
        status: { in: ['PENDING_DEPT_MANAGER', 'PENDING_HR'] },
      },
    });
    if (existingPending) {
      throw Errors.conflict(
        `Nhân sự đã có đơn nghỉ "${existingPending.requestedShiftCode}" đang chờ duyệt ngày ${body.workDate}. Vui lòng duyệt hoặc hủy đơn cũ trước.`
      );
    }

    const existingSchedule = await prisma.dailySchedule.findUnique({
      where: {
        uq_employee_work_date: {
          employeeId: employee.id,
          workDate: workDateObj,
        },
      },
    });

    const canImmediateApprove =
      body.applyImmediately &&
      hasPermission(req.user, 'approvals.approve_leave_ot') &&
      (hasPermission(req.user, 'approvals.approve_all_depts') ||
        req.user!.departmentId === employee.departmentId);

    const pastWeekEdit = isPastWeek(week, today);

    if (canImmediateApprove) {
      const deptRules: ShiftRuleInput[] = employee.department.shiftRules.map((r) => ({
        shiftCode: r.shiftCode,
        category: r.category,
        countsAsWork: r.countsAsWork,
        workDaysWeight: Number(r.workDaysWeight),
        countsAsLunch: r.countsAsLunch,
        countsAsDinner: r.countsAsDinner,
        description: r.description,
      }));
      const evaluated = evaluateShift({
        departmentCode: employee.department.code,
        rawShiftCode: canonicalCode,
        departmentRules: deptRules,
        includeInLunch: employee.includeInLunch,
        includeInDinner: employee.includeInDinner,
      });

      const nbgNotePrefix =
        isNbg && compOffHoursVal
          ? `NBG ${compOffHoursVal}h (${formatCompOffSessionLabel(compOffSessionVal)}) — `
          : '';
      const finalCellNote = `${nbgNotePrefix}${body.reason.trim()}`.slice(0, 255);
      const isDeptMgr = !isAdminOrHR(req.user!.role);

      const created = await prisma.$transaction(async (tx) => {
        if (isNbg && compOffHoursVal) {
          await tx.employee.update({
            where: { id: employee.id },
            data: { compOffBalance: { decrement: new Prisma.Decimal(compOffHoursVal) } },
          });
        }

        const leave = await tx.leaveRequest.create({
          data: {
            employeeId: employee.id,
            departmentId: employee.departmentId,
            workDate: workDateObj,
            year: week.year,
            weekNumber: week.weekNumber,
            requestedShiftCode: evaluated.normalizedCode,
            previousShiftCode: existingSchedule?.shiftCode ?? null,
            compOffHours: compOffHoursVal != null ? new Prisma.Decimal(compOffHoursVal) : null,
            compOffSession: compOffSessionVal,
            reason: body.reason.trim(),
            status: 'APPROVED',
            requestedById: req.user!.id,
            deptReviewedById: req.user!.id,
            deptReviewedAt: new Date(),
            deptReviewNote: isDeptMgr
              ? 'Trưởng bộ phận phê duyệt & ghi nhận ngay'
              : 'Áp dụng trực tiếp bởi HCNS/Admin',
            ...(isDeptMgr
              ? {}
              : {
                  hrReviewedById: req.user!.id,
                  hrReviewedAt: new Date(),
                  hrReviewNote: 'Duyệt áp dụng ngay',
                }),
          },
          include: LEAVE_INCLUDE,
        });

        await tx.dailySchedule.upsert({
          where: {
            uq_employee_work_date: {
              employeeId: employee.id,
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
            cellNote: finalCellNote,
            updatedById: req.user!.id,
          },
          create: {
            employeeId: employee.id,
            workDate: workDateObj,
            shiftCode: evaluated.normalizedCode,
            isWorking: evaluated.isWorking,
            workUnits: evaluated.workUnits,
            hasLunch: evaluated.hasLunch,
            hasDinner: evaluated.hasDinner,
            isManualMealOverride: false,
            cellNote: finalCellNote,
            updatedById: req.user!.id,
          },
        });

        await tx.scheduleAuditLog.create({
          data: {
            employeeId: employee.id,
            workDate: workDateObj,
            year: week.year,
            weekNumber: week.weekNumber,
            action: 'LEAVE_APPROVED',
            oldShiftCode: existingSchedule?.shiftCode ?? null,
            newShiftCode: evaluated.normalizedCode,
            oldHasLunch: existingSchedule?.hasLunch ?? null,
            newHasLunch: evaluated.hasLunch,
            oldHasDinner: existingSchedule?.hasDinner ?? null,
            newHasDinner: evaluated.hasDinner,
            isPastWeekEdit: pastWeekEdit,
            summary: `Duyệt nghỉ ${evaluated.normalizedCode}: ${finalCellNote}`.slice(0, 255),
            changedById: req.user!.id,
          },
        });

        if (isDeptMgr) {
          await createHrNotification({
            db: tx,
            eventType: 'LEAVE_APPROVED_BY_MANAGER',
            referenceType: 'LeaveRequest',
            referenceId: leave.id,
            departmentId: employee.departmentId,
            departmentCode: employee.department.code,
            actorName: req.user!.fullName,
            employeeName: employee.fullName,
            employeeCode: employee.employeeCode,
            title: `${employee.department.code}: ${req.user!.fullName} đã duyệt nghỉ ${evaluated.normalizedCode} cho ${employee.fullName}`,
            message: `Ngày ${body.workDate} · Mã ${evaluated.normalizedCode} · Lý do: ${finalCellNote}. Lịch làm việc đã được tự động cập nhật (HCNS không cần duyệt lại).`,
          });
        }

        return leave;
      });

      await recordSystemLog({
        req,
        module: 'LEAVE_REQUESTS',
        action: 'APPROVE_LEAVE_IMMEDIATE',
        severity: pastWeekEdit ? 'WARNING' : 'INFO',
        targetType: 'LeaveRequest',
        targetId: created.id,
        targetLabel: `${employee.fullName} (${employee.employeeCode}) — ${body.workDate}`,
        summary: `Ghi nhận duyệt nghỉ ${created.requestedShiftCode} cho ${employee.fullName} ngày ${body.workDate}`,
        isPastWeekEdit: pastWeekEdit,
        metadata: { shiftCode: created.requestedShiftCode, compOffHours: compOffHoursVal, reason: body.reason },
      });

      return res.status(201).json({ success: true, data: serializeLeaveRequest(created) });
    }

    const created = await prisma.leaveRequest.create({
      data: {
        employeeId: employee.id,
        departmentId: employee.departmentId,
        workDate: workDateObj,
        year: week.year,
        weekNumber: week.weekNumber,
        requestedShiftCode: canonicalCode,
        previousShiftCode: existingSchedule?.shiftCode ?? null,
        compOffHours: compOffHoursVal != null ? new Prisma.Decimal(compOffHoursVal) : null,
        compOffSession: compOffSessionVal,
        reason: body.reason.trim(),
        status: 'PENDING_DEPT_MANAGER',
        requestedById: req.user!.id,
      },
      include: LEAVE_INCLUDE,
    });

    await recordSystemLog({
      req,
      module: 'LEAVE_REQUESTS',
      action: 'SUBMIT_LEAVE_REQUEST',
      targetType: 'LeaveRequest',
      targetId: created.id,
      targetLabel: `${employee.fullName} (${employee.employeeCode}) — ${body.workDate}`,
      summary: `Gửi đơn nghỉ ${canonicalCode} cho ${employee.fullName} ngày ${body.workDate}`,
      isPastWeekEdit: pastWeekEdit,
    });

    res.status(201).json({ success: true, data: serializeLeaveRequest(created) });
  })
);

async function approveLeaveToOfficial(req: Request, res: Response) {
  const body = approveNoteSchema.parse(req.body ?? {});
  const id = String(req.params.id);

  const existing = await prisma.leaveRequest.findUnique({
    where: { id },
    include: {
      employee: {
        include: { department: { include: { shiftRules: true } } },
      },
    },
  });
  if (!existing) throw Errors.notFound('Không tìm thấy đơn xin nghỉ.');

  if (existing.status !== 'PENDING_DEPT_MANAGER' && existing.status !== 'PENDING_HR') {
    throw Errors.validation('Đơn nghỉ này đã được xử lý trước đó.');
  }

  const canApproveDept =
    hasPermission(req.user, 'approvals.approve_all_depts') ||
    (req.user!.departmentId !== null && req.user!.departmentId === existing.departmentId);
  if (!canApproveDept) {
    throw Errors.forbiddenDepartment('Bạn chỉ có thể duyệt đơn nghỉ cho bộ phận của mình.');
  }

  const workDateYMD = formatYMD(existing.workDate);
  const today = getTodayVN();
  const week = getWeekByDate(workDateYMD, existing.year);
  const pastWeekEdit = week ? isPastWeek(week, today) : false;

  if (week) {
    const lockRecord = await prisma.weekDepartmentLock.findUnique({
      where: {
        uq_year_week_dept_lock: {
          year: existing.year,
          weekNumber: week.weekNumber,
          departmentId: existing.departmentId,
        },
      },
    });
    const resolvedLock = resolveDepartmentWeekLock({
      week,
      todayYMD: today,
      role: req.user!.role,
      lockRecord,
      canEditPastWeek:
        hasPermission(req.user, 'schedules.edit_past_week') || isAdminOrHR(req.user!.role),
    });
    if (!resolvedLock.canEdit) {
      throw Errors.weekLocked(
        `Tuần ${week.weekNumber} đã khóa sau Chủ Nhật. Chỉ Admin mới có thể duyệt ghi nhận vào tuần đã qua.`
      );
    }
  }

  const deptRules: ShiftRuleInput[] = existing.employee.department.shiftRules.map((r) => ({
    shiftCode: r.shiftCode,
    category: r.category,
    countsAsWork: r.countsAsWork,
    workDaysWeight: Number(r.workDaysWeight),
    countsAsLunch: r.countsAsLunch,
    countsAsDinner: r.countsAsDinner,
    description: r.description,
  }));

  const evaluated = evaluateShift({
    departmentCode: existing.employee.department.code,
    rawShiftCode: existing.requestedShiftCode,
    departmentRules: deptRules,
    includeInLunch: existing.employee.includeInLunch,
    includeInDinner: existing.employee.includeInDinner,
  });

  const isNbgApprove =
    existing.requestedShiftCode.toUpperCase() === 'NBG' &&
    existing.compOffHours != null &&
    Number(existing.compOffHours) > 0;
  const nbgHours = isNbgApprove ? Number(existing.compOffHours) : 0;

  if (isNbgApprove && Number(existing.employee.compOffBalance) < nbgHours) {
    throw Errors.validation(
      `Không thể duyệt NBG ${nbgHours}h vì quỹ nghỉ bù hiện tại của ${existing.employee.fullName} chỉ còn ${Number(existing.employee.compOffBalance)}h.`
    );
  }

  const nbgPrefix = isNbgApprove
    ? `NBG ${nbgHours}h (${formatCompOffSessionLabel(existing.compOffSession)}) — `
    : '';
  const finalNote = `${nbgPrefix}${existing.reason}`.slice(0, 255);
  const isDeptMgr = !isAdminOrHR(req.user!.role);

  const updated = await prisma.$transaction(async (tx) => {
    if (isNbgApprove) {
      await tx.employee.update({
        where: { id: existing.employeeId },
        data: { compOffBalance: { decrement: new Prisma.Decimal(nbgHours) } },
      });
    }

    const prevSchedule = await tx.dailySchedule.findUnique({
      where: {
        uq_employee_work_date: {
          employeeId: existing.employeeId,
          workDate: existing.workDate,
        },
      },
    });

    const leaveUpdated = await tx.leaveRequest.update({
      where: { id },
      data: {
        status: 'APPROVED',
        deptReviewedById: existing.deptReviewedById ?? req.user!.id,
        deptReviewedAt: existing.deptReviewedAt ?? new Date(),
        deptReviewNote:
          existing.deptReviewNote ??
          (body.reviewNote?.trim() ||
            (isDeptMgr ? 'Trưởng bộ phận duyệt ghi nhận ngay' : 'Admin/HCNS duyệt ghi nhận ngay')),
        ...(isDeptMgr
          ? {}
          : {
              hrReviewedById: req.user!.id,
              hrReviewedAt: new Date(),
              hrReviewNote: body.reviewNote?.trim() || 'Đã ghi nhận vào lịch',
            }),
      },
      include: LEAVE_INCLUDE,
    });

    await tx.dailySchedule.upsert({
      where: {
        uq_employee_work_date: {
          employeeId: existing.employeeId,
          workDate: existing.workDate,
        },
      },
      update: {
        shiftCode: evaluated.normalizedCode,
        isWorking: evaluated.isWorking,
        workUnits: evaluated.workUnits,
        hasLunch: evaluated.hasLunch,
        hasDinner: evaluated.hasDinner,
        isManualMealOverride: false,
        cellNote: finalNote,
        updatedById: req.user!.id,
      },
      create: {
        employeeId: existing.employeeId,
        workDate: existing.workDate,
        shiftCode: evaluated.normalizedCode,
        isWorking: evaluated.isWorking,
        workUnits: evaluated.workUnits,
        hasLunch: evaluated.hasLunch,
        hasDinner: evaluated.hasDinner,
        isManualMealOverride: false,
        cellNote: finalNote,
        updatedById: req.user!.id,
      },
    });

    await tx.scheduleAuditLog.create({
      data: {
        employeeId: existing.employeeId,
        workDate: existing.workDate,
        year: existing.year,
        weekNumber: existing.weekNumber,
        action: 'LEAVE_APPROVED',
        oldShiftCode: prevSchedule?.shiftCode ?? null,
        newShiftCode: evaluated.normalizedCode,
        oldHasLunch: prevSchedule?.hasLunch ?? null,
        newHasLunch: evaluated.hasLunch,
        oldHasDinner: prevSchedule?.hasDinner ?? null,
        newHasDinner: evaluated.hasDinner,
        isPastWeekEdit: pastWeekEdit,
        summary: `Duyệt nghỉ ${evaluated.normalizedCode}: ${finalNote}`.slice(0, 255),
        changedById: req.user!.id,
      },
    });

    if (isDeptMgr) {
      await createHrNotification({
        db: tx,
        eventType: 'LEAVE_APPROVED_BY_MANAGER',
        referenceType: 'LeaveRequest',
        referenceId: leaveUpdated.id,
        departmentId: existing.departmentId,
        departmentCode: existing.employee.department.code,
        actorName: req.user!.fullName,
        employeeName: existing.employee.fullName,
        employeeCode: existing.employee.employeeCode,
        title: `${existing.employee.department.code}: ${req.user!.fullName} đã duyệt nghỉ ${evaluated.normalizedCode} cho ${existing.employee.fullName}`,
        message: `Ngày ${workDateYMD} · Mã ${evaluated.normalizedCode} · Lý do: ${finalNote}. Hệ thống đã tự động ghi nhận vào lịch làm việc.`,
      });
    }

    return leaveUpdated;
  });

  await recordSystemLog({
    req,
    module: 'LEAVE_REQUESTS',
    action: 'APPROVE_LEAVE',
    severity: pastWeekEdit ? 'WARNING' : 'INFO',
    targetType: 'LeaveRequest',
    targetId: updated.id,
    targetLabel: `${existing.employee.fullName} (${existing.employee.employeeCode}) — ${workDateYMD}`,
    summary: `Duyệt 1 cấp đơn nghỉ ${evaluated.normalizedCode} của ${existing.employee.fullName} ngày ${workDateYMD}`,
    isPastWeekEdit: pastWeekEdit,
    metadata: { shiftCode: evaluated.normalizedCode, reviewNote: body.reviewNote ?? null },
  });

  res.json({ success: true, data: serializeLeaveRequest(updated) });
}

router.patch(
  '/:id/approve',
  requirePermission('approvals.approve_leave_ot'),
  asyncHandler(approveLeaveToOfficial)
);

router.patch(
  '/:id/dept-approve',
  requirePermission('approvals.approve_leave_ot'),
  asyncHandler(approveLeaveToOfficial)
);

router.patch(
  '/:id/hr-approve',
  requirePermission('approvals.approve_leave_ot'),
  asyncHandler(approveLeaveToOfficial)
);

router.patch(
  '/:id/reject',
  requirePermission('approvals.approve_leave_ot'),
  asyncHandler(async (req, res) => {
    const body = rejectSchema.parse(req.body);
    const id = String(req.params.id);

    const existing = await prisma.leaveRequest.findUnique({
      where: { id },
      include: { employee: { select: { employeeCode: true, fullName: true } } },
    });
    if (!existing) throw Errors.notFound('Không tìm thấy đơn xin nghỉ.');

    if (existing.status !== 'PENDING_DEPT_MANAGER' && existing.status !== 'PENDING_HR') {
      throw Errors.validation('Đơn nghỉ đã hoàn tất, không thể từ chối.');
    }

    const canReject =
      hasPermission(req.user, 'approvals.approve_all_depts') ||
      (req.user!.departmentId !== null && req.user!.departmentId === existing.departmentId);
    if (!canReject) {
      throw Errors.forbiddenDepartment('Bạn chỉ có thể từ chối đơn nghỉ của bộ phận mình.');
    }

    const isDeptMgr = !isAdminOrHR(req.user!.role);
    const updated = await prisma.leaveRequest.update({
      where: { id },
      data: {
        status: 'REJECTED',
        ...(isDeptMgr
          ? {
              deptReviewedById: req.user!.id,
              deptReviewedAt: new Date(),
              deptReviewNote: body.reviewNote.trim(),
            }
          : {
              hrReviewedById: req.user!.id,
              hrReviewedAt: new Date(),
              hrReviewNote: body.reviewNote.trim(),
            }),
      },
      include: LEAVE_INCLUDE,
    });

    await recordSystemLog({
      req,
      module: 'LEAVE_REQUESTS',
      action: 'REJECT_LEAVE',
      severity: 'INFO',
      targetType: 'LeaveRequest',
      targetId: updated.id,
      targetLabel: `${existing.employee.fullName} (${existing.employee.employeeCode}) — ${formatYMD(existing.workDate)}`,
      summary: `Từ chối đơn nghỉ ${existing.requestedShiftCode} của ${existing.employee.fullName}: ${body.reviewNote.trim()}`,
    });

    res.json({ success: true, data: serializeLeaveRequest(updated) });
  })
);

router.patch(
  '/:id/cancel',
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const existing = await prisma.leaveRequest.findUnique({
      where: { id },
      include: { employee: { select: { employeeCode: true, fullName: true } } },
    });
    if (!existing) throw Errors.notFound('Không tìm thấy đơn xin nghỉ.');

    if (existing.status !== 'PENDING_DEPT_MANAGER' && existing.status !== 'PENDING_HR') {
      throw Errors.validation('Chỉ có thể hủy đơn khi chưa được duyệt cuối hoặc từ chối.');
    }

    const canCancel =
      hasPermission(req.user, 'approvals.approve_all_depts') ||
      existing.requestedById === req.user!.id ||
      (hasPermission(req.user, 'approvals.approve_leave_ot') &&
        req.user!.departmentId === existing.departmentId);

    if (!canCancel) {
      throw Errors.forbiddenRole('Bạn không có quyền hủy đơn xin nghỉ này.');
    }

    const updated = await prisma.leaveRequest.update({
      where: { id },
      data: { status: 'CANCELLED' },
      include: LEAVE_INCLUDE,
    });

    await recordSystemLog({
      req,
      module: 'LEAVE_REQUESTS',
      action: 'CANCEL_LEAVE',
      targetType: 'LeaveRequest',
      targetId: updated.id,
      targetLabel: `${existing.employee.fullName} (${existing.employee.employeeCode})`,
      summary: `Hủy đơn nghỉ ${existing.requestedShiftCode} ngày ${formatYMD(existing.workDate)}`,
    });

    res.json({ success: true, data: serializeLeaveRequest(updated) });
  })
);

export const leaveRequestsRouter = router;
