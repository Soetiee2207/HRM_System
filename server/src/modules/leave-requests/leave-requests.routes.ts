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
import { dispatchPushForNotification } from '../push/push.service';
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

const batchApproveSchema = z.object({
  ids: z.array(z.string().uuid()).min(1, 'Vui lòng chọn ít nhất 1 đơn nghỉ.').max(100),
  reviewNote: z.string().trim().max(255).optional().nullable(),
});

const readAllNotificationsSchema = z.object({
  category: z.enum(['LEAVE', 'WORK_SHIFT', 'OVERTIME', 'ALL']).optional(),
  departmentId: z.string().uuid().optional().nullable(),
});

function canViewAllNotifications(req: Request): boolean {
  if (!req.user) return false;
  return (
    isAdminOrHR(req.user.role) ||
    hasPermission(req.user, 'notifications.view_all_depts') ||
    hasPermission(req.user, 'notifications.view_hr')
  );
}

function getAllowedNotificationCategories(req: Request): Array<'LEAVE' | 'WORK_SHIFT' | 'OVERTIME'> {
  if (!req.user) return [];
  if (isAdminOrHR(req.user.role) || hasPermission(req.user, 'notifications.view_hr')) {
    return ['LEAVE', 'WORK_SHIFT', 'OVERTIME'];
  }
  const cats: Array<'LEAVE' | 'WORK_SHIFT' | 'OVERTIME'> = [];
  if (hasPermission(req.user, 'notifications.receive_leave')) cats.push('LEAVE');
  if (hasPermission(req.user, 'notifications.receive_work_shift')) cats.push('WORK_SHIFT');
  if (hasPermission(req.user, 'notifications.receive_overtime')) cats.push('OVERTIME');
  return cats;
}

function canReceiveHrNotifications(req: Request): boolean {
  return getAllowedNotificationCategories(req).length > 0;
}

function resolveNotificationDeptScope(req: Request, requestedDeptId?: string | null): string | undefined {
  if (canViewAllNotifications(req)) {
    return requestedDeptId || undefined;
  }
  return req.user?.departmentId ?? '__NO_DEPT__';
}

function serializeNotification(n: {
  id: string;
  category: string;
  eventType: string;
  referenceType: string;
  referenceId: string;
  departmentId: string | null;
  departmentCode: string | null;
  actorName: string;
  employeeName: string;
  employeeCode: string | null;
  workDate: Date | null;
  shiftCode: string | null;
  oldShiftCode: string | null;
  title: string;
  message: string;
  isRead: boolean;
  readById: string | null;
  readAt: Date | null;
  createdAt: Date;
}) {
  return {
    ...n,
    workDate: n.workDate ? formatYMD(n.workDate) : null,
    readAt: n.readAt ? n.readAt.toISOString() : null,
    createdAt: n.createdAt.toISOString(),
  };
}

router.get(
  '/hr-notifications',
  asyncHandler(async (req, res) => {
    if (!canReceiveHrNotifications(req)) {
      return res.json({
        success: true,
        data: {
          items: [],
          total: 0,
          hasMore: false,
          unreadCount: 0,
          counts: {
            unreadTotal: 0,
            unreadLeave: 0,
            unreadWorkShift: 0,
            unreadOvertime: 0,
            totalLeave: 0,
            totalWorkShift: 0,
            totalOvertime: 0,
          },
        },
      });
    }

    const allowedCategories = getAllowedNotificationCategories(req);
    const rawCategory = typeof req.query.category === 'string' ? req.query.category.toUpperCase() : 'ALL';
    const category =
      rawCategory === 'LEAVE' || rawCategory === 'WORK_SHIFT' || rawCategory === 'OVERTIME'
        ? rawCategory
        : undefined;

    if (category && !allowedCategories.includes(category)) {
      return res.json({
        success: true,
        data: {
          items: [],
          total: 0,
          hasMore: false,
          unreadCount: 0,
          counts: {
            unreadTotal: 0,
            unreadLeave: 0,
            unreadWorkShift: 0,
            unreadOvertime: 0,
            totalLeave: 0,
            totalWorkShift: 0,
            totalOvertime: 0,
          },
        },
      });
    }

    const requestedDeptId =
      typeof req.query.departmentId === 'string' && req.query.departmentId.trim()
        ? req.query.departmentId.trim()
        : undefined;
    const deptScope = resolveNotificationDeptScope(req, requestedDeptId);
    if (deptScope === '__NO_DEPT__') {
      return res.json({
        success: true,
        data: {
          items: [],
          total: 0,
          hasMore: false,
          unreadCount: 0,
          counts: {
            unreadTotal: 0,
            unreadLeave: 0,
            unreadWorkShift: 0,
            unreadOvertime: 0,
            totalLeave: 0,
            totalWorkShift: 0,
            totalOvertime: 0,
          },
        },
      });
    }

    const unreadOnly = req.query.unreadOnly === 'true';
    const rawIsRead = typeof req.query.isRead === 'string' ? req.query.isRead.toLowerCase() : unreadOnly ? 'unread' : 'all';
    const isReadFilter =
      rawIsRead === 'unread' ? { isRead: false } : rawIsRead === 'read' ? { isRead: true } : {};

    const fromDate =
      typeof req.query.fromDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.fromDate)
        ? req.query.fromDate
        : undefined;
    const toDate =
      typeof req.query.toDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.toDate)
        ? req.query.toDate
        : undefined;

    const shiftCode = typeof req.query.shiftCode === 'string' ? req.query.shiftCode.trim() : '';
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
    const offset = Math.max(0, Number(req.query.offset) || 0);

    const baseScopeWhere: Prisma.HrNotificationWhereInput = {
      ...(deptScope ? { departmentId: deptScope } : {}),
      category: { in: allowedCategories },
    };

    const andConditions: Prisma.HrNotificationWhereInput[] = [];
    if (fromDate || toDate) {
      const startObj = fromDate ? parseYMD(fromDate) : undefined;
      const endObj = toDate ? parseYMD(toDate) : undefined;
      const createdEnd = toDate ? new Date(`${toDate}T23:59:59.999+07:00`) : undefined;
      const createdStart = fromDate ? new Date(`${fromDate}T00:00:00.000+07:00`) : undefined;
      andConditions.push({
        OR: [
          {
            workDate: {
              ...(startObj ? { gte: startObj } : {}),
              ...(endObj ? { lte: endObj } : {}),
            },
          },
          {
            workDate: null,
            createdAt: {
              ...(createdStart ? { gte: createdStart } : {}),
              ...(createdEnd ? { lte: createdEnd } : {}),
            },
          },
        ],
      });
    }
    if (shiftCode) {
      andConditions.push({
        OR: [
          { shiftCode: { contains: shiftCode, mode: 'insensitive' } },
          { oldShiftCode: { contains: shiftCode, mode: 'insensitive' } },
        ],
      });
    }
    if (search) {
      andConditions.push({
        OR: [
          { employeeName: { contains: search, mode: 'insensitive' } },
          { employeeCode: { contains: search, mode: 'insensitive' } },
          { actorName: { contains: search, mode: 'insensitive' } },
          { title: { contains: search, mode: 'insensitive' } },
          { message: { contains: search, mode: 'insensitive' } },
          { shiftCode: { contains: search, mode: 'insensitive' } },
        ],
      });
    }

    const listWhere: Prisma.HrNotificationWhereInput = {
      ...baseScopeWhere,
      ...(category ? { category } : {}),
      ...isReadFilter,
      ...(andConditions.length > 0 ? { AND: andConditions } : {}),
    };

    const [
      items,
      total,
      unreadLeave,
      unreadWorkShift,
      unreadOvertime,
      totalLeave,
      totalWorkShift,
      totalOvertime,
    ] = await Promise.all([
      prisma.hrNotification.findMany({
        where: listWhere,
        orderBy: [{ isRead: 'asc' }, { createdAt: 'desc' }],
        take: limit,
        skip: offset,
      }),
      prisma.hrNotification.count({ where: listWhere }),
      prisma.hrNotification.count({
        where: { ...baseScopeWhere, category: 'LEAVE', isRead: false },
      }),
      prisma.hrNotification.count({
        where: { ...baseScopeWhere, category: 'WORK_SHIFT', isRead: false },
      }),
      prisma.hrNotification.count({
        where: { ...baseScopeWhere, category: 'OVERTIME', isRead: false },
      }),
      prisma.hrNotification.count({ where: { ...baseScopeWhere, category: 'LEAVE' } }),
      prisma.hrNotification.count({ where: { ...baseScopeWhere, category: 'WORK_SHIFT' } }),
      prisma.hrNotification.count({ where: { ...baseScopeWhere, category: 'OVERTIME' } }),
    ]);

    const unreadTotal = unreadLeave + unreadWorkShift + unreadOvertime;

    res.json({
      success: true,
      data: {
        items: items.map(serializeNotification),
        total,
        hasMore: offset + items.length < total,
        unreadCount: unreadTotal,
        counts: {
          unreadTotal,
          unreadLeave,
          unreadWorkShift,
          unreadOvertime,
          totalLeave,
          totalWorkShift,
          totalOvertime,
        },
      },
    });
  })
);

router.patch(
  '/hr-notifications/read-all',
  asyncHandler(async (req, res) => {
    if (!canReceiveHrNotifications(req) || (!hasPermission(req.user, 'notifications.mark_read') && !hasPermission(req.user, 'notifications.view_hr'))) {
      throw Errors.forbiddenRole('Bạn không có quyền đánh dấu đã đọc thông báo.');
    }
    const allowedCategories = getAllowedNotificationCategories(req);
    const parsed = readAllNotificationsSchema.parse({
      category:
        typeof req.body?.category === 'string'
          ? req.body.category
          : typeof req.query.category === 'string'
            ? req.query.category
            : undefined,
      departmentId:
        typeof req.body?.departmentId === 'string'
          ? req.body.departmentId
          : typeof req.query.departmentId === 'string'
            ? req.query.departmentId
            : undefined,
    });

    const deptScope = resolveNotificationDeptScope(req, parsed.departmentId);
    if (deptScope === '__NO_DEPT__') {
      return res.json({ success: true, data: { updated: 0 } });
    }

    const categoryFilter =
      parsed.category && parsed.category !== 'ALL'
        ? { category: allowedCategories.includes(parsed.category) ? parsed.category : '__NONE__' }
        : { category: { in: allowedCategories } };

    const result = await prisma.hrNotification.updateMany({
      where: {
        isRead: false,
        ...(deptScope ? { departmentId: deptScope } : {}),
        ...categoryFilter,
      },
      data: { isRead: true, readById: req.user!.id, readAt: new Date() },
    });
    res.json({ success: true, data: { updated: result.count } });
  })
);

router.patch(
  '/hr-notifications/:notifId/read',
  asyncHandler(async (req, res) => {
    if (!canReceiveHrNotifications(req) || (!hasPermission(req.user, 'notifications.mark_read') && !hasPermission(req.user, 'notifications.view_hr'))) {
      throw Errors.forbiddenRole('Bạn không có quyền đánh dấu đã đọc thông báo.');
    }
    const allowedCategories = getAllowedNotificationCategories(req);
    const notifId = String(req.params.notifId);
    const existing = await prisma.hrNotification.findUnique({ where: { id: notifId } });
    if (!existing) throw Errors.notFound('Không tìm thấy thông báo.');
    if (!canViewAllNotifications(req) && existing.departmentId !== req.user!.departmentId) {
      throw Errors.forbiddenDepartment('Bạn chỉ được thao tác thông báo của bộ phận mình.');
    }
    const updated = await prisma.hrNotification.update({
      where: { id: notifId },
      data: { isRead: true, readById: req.user!.id, readAt: new Date() },
    });
    res.json({
      success: true,
      data: serializeNotification(updated),
    });
  })
);

router.patch(
  '/hr-notifications/:notifId/unread',
  asyncHandler(async (req, res) => {
    if (!canReceiveHrNotifications(req) || (!hasPermission(req.user, 'notifications.mark_read') && !hasPermission(req.user, 'notifications.view_hr'))) {
      throw Errors.forbiddenRole('Bạn không có quyền đánh dấu đã đọc thông báo.');
    }
    const allowedCategories = getAllowedNotificationCategories(req);
    const notifId = String(req.params.notifId);
    const existing = await prisma.hrNotification.findUnique({ where: { id: notifId } });
    if (!existing) throw Errors.notFound('Không tìm thấy thông báo.');
    if (!canViewAllNotifications(req) && existing.departmentId !== req.user!.departmentId) {
      throw Errors.forbiddenDepartment('Bạn chỉ được thao tác thông báo của bộ phận mình.');
    }
    const updated = await prisma.hrNotification.update({
      where: { id: notifId },
      data: { isRead: false, readById: null, readAt: null },
    });
    res.json({
      success: true,
      data: serializeNotification(updated),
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

    const scopeForCount = hasPermission(req.user, 'leave_requests.approve_all_depts')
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

    const pendingForMeCount = hasPermission(req.user, 'leave_requests.approve')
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
  requirePermission('leave_requests.submit', 'leave_requests.approve'),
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

    const canHrConfirm = hasPermission(req.user, 'leave_requests.hr_confirm');
    const canImmediateApprove =
      body.applyImmediately &&
      canHrConfirm &&
      hasPermission(req.user, 'leave_requests.approve') &&
      (hasPermission(req.user, 'leave_requests.approve_all_depts') ||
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

        await createHrNotification({
          db: tx,
          skipPush: true,
          category: 'LEAVE',
          eventType: 'LEAVE_APPROVED_BY_MANAGER',
          referenceType: 'LeaveRequest',
          referenceId: leave.id,
          departmentId: employee.departmentId,
          departmentCode: employee.department.code,
          actorId: req.user!.id,
          actorName: req.user!.nickname || req.user!.fullName,
          employeeName: employee.fullName,
          employeeCode: employee.employeeCode,
          workDate: workDateObj,
          shiftCode: evaluated.normalizedCode,
          oldShiftCode: existingSchedule?.shiftCode ?? null,
          title: `${employee.department.code}: ${req.user!.nickname || req.user!.fullName} đã duyệt nghỉ ${evaluated.normalizedCode} cho ${employee.fullName}`,
          message: `Ngày ${body.workDate} · Mã ${evaluated.normalizedCode} · Lý do: ${finalCellNote}. Lịch làm việc đã được tự động cập nhật.`,
        });

        return leave;
      });

      await dispatchPushForNotification({
        notificationId: created.id,
        category: 'LEAVE',
        departmentId: employee.departmentId,
        actorId: req.user!.id,
        title: `${employee.department.code}: ${req.user!.nickname || req.user!.fullName} đã duyệt nghỉ ${created.requestedShiftCode} cho ${employee.fullName}`,
        message: `Ngày ${body.workDate} · Mã ${created.requestedShiftCode} · Lý do: ${finalCellNote}.`,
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

    const actorLabel = req.user!.nickname || req.user!.fullName;
    await createHrNotification({
      category: 'LEAVE',
      eventType: 'LEAVE_REQUEST_SUBMITTED',
      referenceType: 'LeaveRequest',
      referenceId: created.id,
      departmentId: employee.departmentId,
      departmentCode: employee.department.code,
      actorId: req.user!.id,
      actorName: actorLabel,
      employeeName: employee.fullName,
      employeeCode: employee.employeeCode,
      workDate: workDateObj,
      shiftCode: canonicalCode,
      oldShiftCode: existingSchedule?.shiftCode ?? null,
      title: `${employee.department.code}: ${actorLabel} đã gửi đơn nghỉ ${canonicalCode} cho ${employee.fullName}`,
      message: `Ngày ${body.workDate} · Lý do: ${body.reason.trim()}. Đang chờ phê duyệt.`,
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
    hasPermission(req.user, 'leave_requests.approve_all_depts') ||
    (req.user!.departmentId !== null && req.user!.departmentId === existing.departmentId);
  if (!canApproveDept) {
    throw Errors.forbiddenDepartment('Bạn chỉ có thể duyệt đơn nghỉ cho bộ phận của mình.');
  }

  // Quy chế mới: Trừ NT, mọi loại nghỉ khác đều bắt buộc tài khoản Phòng HCNS xác nhận mới được APPROVED
  const canHrConfirm = hasPermission(req.user, 'leave_requests.hr_confirm');
  const isNtLeave = existing.requestedShiftCode.trim().toUpperCase() === 'NT';
  if (!canHrConfirm && !isNtLeave) {
    if (existing.status === 'PENDING_DEPT_MANAGER') {
      const forwarded = await prisma.leaveRequest.update({
        where: { id },
        data: {
          status: 'PENDING_HR',
          deptReviewedById: req.user!.id,
          deptReviewedAt: new Date(),
          deptReviewNote: body.reviewNote?.trim() || 'Đã duyệt bước bộ phận — chuyển HCNS xác nhận',
        },
        include: {
          employee: { select: { id: true, employeeCode: true, fullName: true, position: true } },
          department: { select: { id: true, code: true, name: true } },
          requestedBy: { select: { id: true, fullName: true, role: true } },
          deptReviewedBy: { select: { id: true, fullName: true, role: true } },
          hrReviewedBy: { select: { id: true, fullName: true, role: true } },
        },
      });
      await createHrNotification({
        category: 'LEAVE',
        eventType: 'LEAVE_FORWARDED_TO_HR',
        referenceType: 'LeaveRequest',
        referenceId: forwarded.id,
        departmentId: existing.departmentId,
        departmentCode: existing.employee.department.code,
        actorName: req.user!.nickname || req.user!.fullName,
        actorId: req.user!.id,
        employeeName: existing.employee.fullName,
        employeeCode: existing.employee.employeeCode,
        workDate: existing.workDate,
        shiftCode: existing.requestedShiftCode,
        oldShiftCode: existing.previousShiftCode,
        title: `${existing.employee.department.code}: Chờ HCNS xác nhận nghỉ ${existing.requestedShiftCode} — ${existing.employee.fullName}`,
        message: `Ngày ${formatYMD(existing.workDate)} · Đã duyệt bước bộ phận, chờ Phòng HCNS xác nhận cuối.`,
      });
      return res.json({ success: true, data: serializeLeaveRequest(forwarded) });
    }
    throw Errors.forbiddenRole(
      'Đơn nghỉ này đang chờ tài khoản Phòng HCNS xác nhận duyệt cuối. Chỉ HCNS mới được chốt duyệt.'
    );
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
        `Tuần ${week.weekNumber} đã khóa từ Thứ 3 tuần sau. Chỉ Phòng HCNS / Admin mới có thể duyệt ghi nhận vào tuần đã khóa.`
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

    await createHrNotification({
      db: tx,
      skipPush: true,
      category: 'LEAVE',
      eventType: 'LEAVE_APPROVED_BY_MANAGER',
      referenceType: 'LeaveRequest',
      referenceId: leaveUpdated.id,
      departmentId: existing.departmentId,
      departmentCode: existing.employee.department.code,
      actorId: req.user!.id,
      actorName: req.user!.nickname || req.user!.fullName,
      employeeName: existing.employee.fullName,
      employeeCode: existing.employee.employeeCode,
      workDate: existing.workDate,
      shiftCode: evaluated.normalizedCode,
      oldShiftCode: prevSchedule?.shiftCode ?? null,
      title: `${existing.employee.department.code}: ${req.user!.nickname || req.user!.fullName} đã duyệt nghỉ ${evaluated.normalizedCode} cho ${existing.employee.fullName}`,
      message: `Ngày ${workDateYMD} · Mã ${evaluated.normalizedCode} · Lý do: ${finalNote}. Hệ thống đã tự động ghi nhận vào lịch làm việc.`,
    });

    return leaveUpdated;
  });

  await dispatchPushForNotification({
    notificationId: updated.id,
    category: 'LEAVE',
    departmentId: existing.departmentId,
    actorId: req.user!.id,
    title: `${existing.employee.department.code}: ${req.user!.nickname || req.user!.fullName} đã duyệt nghỉ ${evaluated.normalizedCode} cho ${existing.employee.fullName}`,
    message: `Ngày ${workDateYMD} · Mã ${evaluated.normalizedCode} · Lý do: ${finalNote}.`,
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

router.post(
  '/batch-approve',
  requirePermission('leave_requests.hr_confirm'),
  asyncHandler(async (req, res) => {
    const body = batchApproveSchema.parse(req.body ?? {});
    const uniqueIds = Array.from(new Set(body.ids));

    const requests = await prisma.leaveRequest.findMany({
      where: {
        id: { in: uniqueIds },
        status: { in: ['PENDING_DEPT_MANAGER', 'PENDING_HR'] },
      },
      include: {
        employee: {
          include: { department: { include: { shiftRules: true } } },
        },
      },
    });

    if (requests.length === 0) {
      throw Errors.validation('Không có đơn nghỉ chờ duyệt hợp lệ trong danh sách đã chọn.');
    }

    const canApproveAll = hasPermission(req.user, 'leave_requests.approve_all_depts');
    const canEditPast =
      hasPermission(req.user, 'schedules.edit_past_week') || isAdminOrHR(req.user!.role);
    const today = getTodayVN();
    const isDeptMgr = !isAdminOrHR(req.user!.role);
    const actorLabel = req.user!.nickname || req.user!.fullName;

    let approvedCount = 0;
    const skipped: Array<{ id: string; reason: string }> = [];

    for (const existing of requests) {
      if (!canApproveAll && req.user!.departmentId !== existing.departmentId) {
        skipped.push({ id: existing.id, reason: 'Không thuộc bộ phận phụ trách.' });
        continue;
      }

      const workDateYMD = formatYMD(existing.workDate);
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
          canEditPastWeek: canEditPast,
        });
        if (!resolvedLock.canEdit) {
          skipped.push({ id: existing.id, reason: `Tuần ${week.weekNumber} đã khóa.` });
          continue;
        }
      }

      const isNbgApprove =
        existing.requestedShiftCode.toUpperCase() === 'NBG' &&
        existing.compOffHours != null &&
        Number(existing.compOffHours) > 0;
      const nbgHours = isNbgApprove ? Number(existing.compOffHours) : 0;

      if (isNbgApprove && Number(existing.employee.compOffBalance) < nbgHours) {
        skipped.push({
          id: existing.id,
          reason: `${existing.employee.fullName} không đủ quỹ bù giờ (${Number(existing.employee.compOffBalance)}h).`,
        });
        continue;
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
      const nbgPrefix = isNbgApprove
        ? `NBG ${nbgHours}h (${formatCompOffSessionLabel(existing.compOffSession)}) — `
        : '';
      const finalNote = `${nbgPrefix}${existing.reason}`.slice(0, 255);

      await prisma.$transaction(async (tx) => {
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
        await tx.leaveRequest.update({
          where: { id: existing.id },
          data: {
            status: 'APPROVED',
            deptReviewedById: existing.deptReviewedById ?? req.user!.id,
            deptReviewedAt: existing.deptReviewedAt ?? new Date(),
            deptReviewNote:
              existing.deptReviewNote ??
              (body.reviewNote?.trim() || (isDeptMgr ? 'Duyệt hàng loạt bởi Trưởng BP' : 'Duyệt hàng loạt')),
            ...(isDeptMgr
              ? {}
              : {
                  hrReviewedById: req.user!.id,
                  hrReviewedAt: new Date(),
                  hrReviewNote: body.reviewNote?.trim() || 'Duyệt hàng loạt',
                }),
          },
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
            summary: `Duyệt nghỉ hàng loạt ${evaluated.normalizedCode}: ${finalNote}`.slice(0, 255),
            changedById: req.user!.id,
          },
        });
      await createHrNotification({
        db: tx,
        skipPush: true,
        category: 'LEAVE',
        eventType: 'LEAVE_APPROVED_BY_MANAGER',
        referenceType: 'LeaveRequest',
        referenceId: existing.id,
        departmentId: existing.departmentId,
        departmentCode: existing.employee.department.code,
        actorId: req.user!.id,
        actorName: actorLabel,
        employeeName: existing.employee.fullName,
        employeeCode: existing.employee.employeeCode,
        workDate: existing.workDate,
        shiftCode: evaluated.normalizedCode,
        oldShiftCode: prevSchedule?.shiftCode ?? null,
        title: `${existing.employee.department.code}: ${actorLabel} đã duyệt nghỉ ${evaluated.normalizedCode} cho ${existing.employee.fullName}`,
        message: `Ngày ${workDateYMD} · Mã ${evaluated.normalizedCode} · Lý do: ${finalNote}.`,
      });
    });
    approvedCount += 1;
    }

    if (approvedCount > 0) {
      const sampleDeptId = canApproveAll ? null : req.user!.departmentId;
      await dispatchPushForNotification({
        category: 'LEAVE',
        departmentId: sampleDeptId,
        actorId: req.user!.id,
        title: `${actorLabel} đã duyệt hàng loạt ${approvedCount} đơn nghỉ phép`,
        message: `Mở trang Duyệt & Thông báo Lịch làm việc để xem chi tiết.`,
      });
    }

    await recordSystemLog({
      req,
      module: 'LEAVE_REQUESTS',
      action: 'BATCH_APPROVE_LEAVE',
      targetType: 'LeaveRequest',
      targetLabel: `${approvedCount} đơn`,
      summary: `Duyệt hàng loạt ${approvedCount} đơn nghỉ phép${skipped.length > 0 ? ` (bỏ qua ${skipped.length})` : ''}`,
      metadata: { requested: uniqueIds.length, approvedCount, skipped },
    });

    res.json({ success: true, data: { approvedCount, skipped } });
  })
);

router.patch(
  '/:id/approve',
  requirePermission('leave_requests.approve'),
  asyncHandler(approveLeaveToOfficial)
);

router.patch(
  '/:id/dept-approve',
  requirePermission('leave_requests.approve'),
  asyncHandler(approveLeaveToOfficial)
);

router.patch(
  '/:id/hr-approve',
  requirePermission('leave_requests.approve'),
  asyncHandler(approveLeaveToOfficial)
);

router.patch(
  '/:id/reject',
  requirePermission('leave_requests.approve'),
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
      hasPermission(req.user, 'leave_requests.approve_all_depts') ||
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

    const rejectActor = req.user!.nickname || req.user!.fullName;
    await createHrNotification({
      category: 'LEAVE',
      eventType: 'LEAVE_REJECTED',
      referenceType: 'LeaveRequest',
      referenceId: updated.id,
      departmentId: existing.departmentId,
      departmentCode: updated.department.code,
      actorId: req.user!.id,
      actorName: rejectActor,
      employeeName: existing.employee.fullName,
      employeeCode: existing.employee.employeeCode,
      workDate: existing.workDate,
      shiftCode: existing.requestedShiftCode,
      oldShiftCode: existing.previousShiftCode,
      title: `${updated.department.code}: ${rejectActor} đã từ chối nghỉ ${existing.requestedShiftCode} của ${existing.employee.fullName}`,
      message: `Ngày ${formatYMD(existing.workDate)} · Lý do từ chối: ${body.reviewNote.trim()}.`,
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
      hasPermission(req.user, 'leave_requests.approve_all_depts') ||
      existing.requestedById === req.user!.id ||
      (hasPermission(req.user, 'leave_requests.approve') &&
        req.user!.departmentId === existing.departmentId);

    if (!canCancel) {
      throw Errors.forbiddenRole('Bạn không có quyền hủy đơn xin nghỉ này.');
    }

    const updated = await prisma.leaveRequest.update({
      where: { id },
      data: { status: 'CANCELLED' },
      include: LEAVE_INCLUDE,
    });

    const cancelActor = req.user!.nickname || req.user!.fullName;
    await createHrNotification({
      category: 'LEAVE',
      eventType: 'LEAVE_CANCELLED',
      referenceType: 'LeaveRequest',
      referenceId: updated.id,
      departmentId: existing.departmentId,
      departmentCode: updated.department.code,
      actorId: req.user!.id,
      actorName: cancelActor,
      employeeName: existing.employee.fullName,
      employeeCode: existing.employee.employeeCode,
      workDate: existing.workDate,
      shiftCode: null,
      oldShiftCode: existing.requestedShiftCode,
      title: `${updated.department.code}: ${cancelActor} đã hủy đơn nghỉ ${existing.requestedShiftCode} của ${existing.employee.fullName}`,
      message: `Ngày ${formatYMD(existing.workDate)} đã được hủy trước khi duyệt.`,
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
