import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/db';
import { authenticate } from '../../middlewares/auth.middleware';
import { isAdminOrHR, requireAdminOrHR, requireNonCaddie, resolveScopedDepartmentId } from '../../middlewares/rbac.middleware';
import { asyncHandler } from '../../utils/asyncHandler';
import { Errors } from '../../utils/errors';
import {
  evaluateShift,
  normalizeShiftCode,
  requiresLeaveApprovalCode,
  ShiftRuleInput,
} from '../../utils/shiftFormula.util';
import { resolveDepartmentWeekLock } from '../../utils/weekLock.util';
import { formatYMD, getTodayVN, getWeekByDate, isPastWeek, parseYMD } from '../../utils/week2027.util';

const router = Router();
router.use(authenticate, requireNonCaddie);

const createLeaveRequestSchema = z.object({
  employeeId: z.string().uuid('Nhân sự không hợp lệ.'),
  workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày không đúng định dạng YYYY-MM-DD.'),
  requestedShiftCode: z.string().min(1, 'Vui lòng chọn mã nghỉ.').max(40),
  reason: z.string().trim().min(3, 'Vui lòng nhập lý do nghỉ (tối thiểu 3 ký tự).').max(500),
  applyImmediately: z.boolean().optional().default(false),
});

const approveNoteSchema = z.object({
  reviewNote: z.string().trim().max(255).optional().nullable(),
});

const rejectSchema = z.object({
  reviewNote: z.string().trim().min(3, 'Vui lòng nhập lý do từ chối (tối thiểu 3 ký tự).').max(255),
});

function serializeLeaveRequest(lr: {
  id: string;
  employeeId: string;
  departmentId: string;
  workDate: Date;
  year: number;
  weekNumber: number;
  requestedShiftCode: string;
  previousShiftCode: string | null;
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
    workDate: formatYMD(lr.workDate),
    deptReviewedAt: lr.deptReviewedAt ? lr.deptReviewedAt.toISOString() : null,
    hrReviewedAt: lr.hrReviewedAt ? lr.hrReviewedAt.toISOString() : null,
    createdAt: lr.createdAt.toISOString(),
  };
}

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

    const where = {
      ...(scopedDeptId ? { departmentId: scopedDeptId } : {}),
      ...(status &&
      ['PENDING_DEPT_MANAGER', 'PENDING_HR', 'APPROVED', 'REJECTED', 'CANCELLED'].includes(status)
        ? { status: status as 'PENDING_DEPT_MANAGER' | 'PENDING_HR' | 'APPROVED' | 'REJECTED' | 'CANCELLED' }
        : {}),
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

    const userDeptScope = req.user!.role === 'DEPARTMENT_MANAGER' ? req.user!.departmentId ?? undefined : undefined;

    const [items, pendingDeptCount, pendingHrCount, approvedCount, rejectedCount] = await Promise.all([
      prisma.leaveRequest.findMany({
        where,
        include: {
          employee: { select: { id: true, employeeCode: true, fullName: true, position: true } },
          department: { select: { id: true, code: true, name: true } },
          requestedBy: { select: { id: true, fullName: true, role: true } },
          deptReviewedBy: { select: { id: true, fullName: true, role: true } },
          hrReviewedBy: { select: { id: true, fullName: true, role: true } },
        },
        orderBy: [{ createdAt: 'desc' }],
        take: 250,
      }),
      prisma.leaveRequest.count({
        where: {
          status: 'PENDING_DEPT_MANAGER',
          ...(userDeptScope ? { departmentId: userDeptScope } : {}),
        },
      }),
      prisma.leaveRequest.count({
        where: {
          status: 'PENDING_HR',
          ...(userDeptScope ? { departmentId: userDeptScope } : {}),
        },
      }),
      prisma.leaveRequest.count({
        where: {
          status: 'APPROVED',
          ...(userDeptScope ? { departmentId: userDeptScope } : {}),
        },
      }),
      prisma.leaveRequest.count({
        where: {
          status: 'REJECTED',
          ...(userDeptScope ? { departmentId: userDeptScope } : {}),
        },
      }),
    ]);

    const pendingForMeCount =
      req.user!.role === 'DEPARTMENT_MANAGER'
        ? pendingDeptCount
        : req.user!.role === 'HR_MANAGER'
          ? pendingHrCount
          : pendingDeptCount + pendingHrCount;

    res.json({
      success: true,
      data: {
        items: items.map(serializeLeaveRequest),
        pendingForMeCount,
        counts: {
          pendingDept: pendingDeptCount,
          pendingHr: pendingHrCount,
          approved: approvedCount,
          rejected: rejectedCount,
        },
      },
    });
  })
);

router.post(
  '/',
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

    const isPrivileged = isAdminOrHR(req.user!.role);
    if (!isPrivileged) {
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
      });
      if (!resolvedLock.canEdit) {
        throw Errors.weekLocked(
          `Tuần ${week.weekNumber} của bộ phận đã khóa. Chỉ Admin hoặc Phòng HCNS mới có quyền tạo/sửa đơn nghỉ.`
        );
      }
    }

    const normalizedCode = normalizeShiftCode(body.requestedShiftCode);
    if (!requiresLeaveApprovalCode(normalizedCode)) {
      throw Errors.validation(
        `Mã "${normalizedCode}" không thuộc nhóm mã nghỉ cần duyệt 2 cấp (NT được điền trực tiếp trên bảng tuần).`
      );
    }

    let canonicalCode = normalizedCode;
    if (!isPrivileged) {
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

    if (body.applyImmediately && isPrivileged) {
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
      const pastWeekEdit = isPastWeek(week, today);

      const created = await prisma.$transaction(async (tx) => {
        const leave = await tx.leaveRequest.create({
          data: {
            employeeId: employee.id,
            departmentId: employee.departmentId,
            workDate: workDateObj,
            year: week.year,
            weekNumber: week.weekNumber,
            requestedShiftCode: evaluated.normalizedCode,
            previousShiftCode: existingSchedule?.shiftCode ?? null,
            reason: body.reason.trim(),
            status: 'APPROVED',
            requestedById: req.user!.id,
            deptReviewedById: req.user!.id,
            deptReviewedAt: new Date(),
            deptReviewNote: 'Áp dụng trực tiếp bởi HCNS/Admin',
            hrReviewedById: req.user!.id,
            hrReviewedAt: new Date(),
            hrReviewNote: 'Duyệt áp dụng ngay',
          },
          include: {
            employee: { select: { id: true, employeeCode: true, fullName: true, position: true } },
            department: { select: { id: true, code: true, name: true } },
            requestedBy: { select: { id: true, fullName: true, role: true } },
            deptReviewedBy: { select: { id: true, fullName: true, role: true } },
            hrReviewedBy: { select: { id: true, fullName: true, role: true } },
          },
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
            cellNote: body.reason.trim(),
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
            cellNote: body.reason.trim(),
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
            summary: `Duyệt nghỉ ${evaluated.normalizedCode}: ${body.reason.trim()}`.slice(0, 255),
            changedById: req.user!.id,
          },
        });

        return leave;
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
        reason: body.reason.trim(),
        status: 'PENDING_DEPT_MANAGER',
        requestedById: req.user!.id,
      },
      include: {
        employee: { select: { id: true, employeeCode: true, fullName: true, position: true } },
        department: { select: { id: true, code: true, name: true } },
        requestedBy: { select: { id: true, fullName: true, role: true } },
        deptReviewedBy: { select: { id: true, fullName: true, role: true } },
        hrReviewedBy: { select: { id: true, fullName: true, role: true } },
      },
    });

    res.status(201).json({ success: true, data: serializeLeaveRequest(created) });
  })
);

router.patch(
  '/:id/dept-approve',
  asyncHandler(async (req, res) => {
    const body = approveNoteSchema.parse(req.body ?? {});
    const id = String(req.params.id);

    const existing = await prisma.leaveRequest.findUnique({ where: { id } });
    if (!existing) throw Errors.notFound('Không tìm thấy đơn xin nghỉ.');

    if (existing.status !== 'PENDING_DEPT_MANAGER') {
      throw Errors.validation('Đơn nghỉ này không còn ở trạng thái Chờ Trưởng bộ phận duyệt.');
    }

    const canApproveDept =
      req.user!.role === 'ADMIN' ||
      (req.user!.departmentId !== null && req.user!.departmentId === existing.departmentId);
    if (!canApproveDept) {
      throw Errors.forbiddenDepartment('Bạn chỉ có thể duyệt đơn nghỉ cấp 1 cho bộ phận của mình.');
    }

    const updated = await prisma.leaveRequest.update({
      where: { id },
      data: {
        status: 'PENDING_HR',
        deptReviewedById: req.user!.id,
        deptReviewedAt: new Date(),
        deptReviewNote: body.reviewNote?.trim() || null,
      },
      include: {
        employee: { select: { id: true, employeeCode: true, fullName: true, position: true } },
        department: { select: { id: true, code: true, name: true } },
        requestedBy: { select: { id: true, fullName: true, role: true } },
        deptReviewedBy: { select: { id: true, fullName: true, role: true } },
        hrReviewedBy: { select: { id: true, fullName: true, role: true } },
      },
    });

    res.json({ success: true, data: serializeLeaveRequest(updated) });
  })
);

router.patch(
  '/:id/hr-approve',
  requireAdminOrHR,
  asyncHandler(async (req, res) => {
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

    if (existing.status !== 'PENDING_HR') {
      if (!(req.user!.role === 'ADMIN' && existing.status === 'PENDING_DEPT_MANAGER')) {
        throw Errors.validation('Đơn nghỉ phải được Trưởng bộ phận duyệt (Cấp 1) trước khi Phòng HCNS duyệt cuối.');
      }
    }

    const workDateYMD = formatYMD(existing.workDate);
    const today = getTodayVN();
    const week = getWeekByDate(workDateYMD, existing.year);
    const pastWeekEdit = week ? isPastWeek(week, today) : false;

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

    const updated = await prisma.$transaction(async (tx) => {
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
          hrReviewedById: req.user!.id,
          hrReviewedAt: new Date(),
          hrReviewNote: body.reviewNote?.trim() || null,
          ...(existing.deptReviewedById
            ? {}
            : {
                deptReviewedById: req.user!.id,
                deptReviewedAt: new Date(),
                deptReviewNote: 'Admin duyệt khẩn cấp',
              }),
        },
        include: {
          employee: { select: { id: true, employeeCode: true, fullName: true, position: true } },
          department: { select: { id: true, code: true, name: true } },
          requestedBy: { select: { id: true, fullName: true, role: true } },
          deptReviewedBy: { select: { id: true, fullName: true, role: true } },
          hrReviewedBy: { select: { id: true, fullName: true, role: true } },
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
          cellNote: existing.reason,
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
          cellNote: existing.reason,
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
          summary: `Duyệt nghỉ ${evaluated.normalizedCode}: ${existing.reason}`.slice(0, 255),
          changedById: req.user!.id,
        },
      });

      return leaveUpdated;
    });

    res.json({ success: true, data: serializeLeaveRequest(updated) });
  })
);

router.patch(
  '/:id/reject',
  asyncHandler(async (req, res) => {
    const body = rejectSchema.parse(req.body);
    const id = String(req.params.id);

    const existing = await prisma.leaveRequest.findUnique({ where: { id } });
    if (!existing) throw Errors.notFound('Không tìm thấy đơn xin nghỉ.');

    if (existing.status === 'PENDING_DEPT_MANAGER') {
      const canReject =
        req.user!.role === 'ADMIN' ||
        (req.user!.departmentId !== null && req.user!.departmentId === existing.departmentId);
      if (!canReject) {
        throw Errors.forbiddenDepartment('Bạn chỉ có thể từ chối đơn thuộc bộ phận mình.');
      }
      const updated = await prisma.leaveRequest.update({
        where: { id },
        data: {
          status: 'REJECTED',
          deptReviewedById: req.user!.id,
          deptReviewedAt: new Date(),
          deptReviewNote: body.reviewNote.trim(),
        },
        include: {
          employee: { select: { id: true, employeeCode: true, fullName: true, position: true } },
          department: { select: { id: true, code: true, name: true } },
          requestedBy: { select: { id: true, fullName: true, role: true } },
          deptReviewedBy: { select: { id: true, fullName: true, role: true } },
          hrReviewedBy: { select: { id: true, fullName: true, role: true } },
        },
      });
      return res.json({ success: true, data: serializeLeaveRequest(updated) });
    }

    if (existing.status === 'PENDING_HR') {
      if (!isAdminOrHR(req.user!.role)) {
        throw Errors.forbiddenRole('Chỉ Phòng HCNS hoặc Admin mới có quyền từ chối đơn ở bước duyệt cuối.');
      }
      const updated = await prisma.leaveRequest.update({
        where: { id },
        data: {
          status: 'REJECTED',
          hrReviewedById: req.user!.id,
          hrReviewedAt: new Date(),
          hrReviewNote: body.reviewNote.trim(),
        },
        include: {
          employee: { select: { id: true, employeeCode: true, fullName: true, position: true } },
          department: { select: { id: true, code: true, name: true } },
          requestedBy: { select: { id: true, fullName: true, role: true } },
          deptReviewedBy: { select: { id: true, fullName: true, role: true } },
          hrReviewedBy: { select: { id: true, fullName: true, role: true } },
        },
      });
      return res.json({ success: true, data: serializeLeaveRequest(updated) });
    }

    throw Errors.validation('Đơn nghỉ đã hoàn tất, không thể từ chối.');
  })
);

router.patch(
  '/:id/cancel',
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const existing = await prisma.leaveRequest.findUnique({ where: { id } });
    if (!existing) throw Errors.notFound('Không tìm thấy đơn xin nghỉ.');

    if (existing.status !== 'PENDING_DEPT_MANAGER' && existing.status !== 'PENDING_HR') {
      throw Errors.validation('Chỉ có thể hủy đơn khi chưa được duyệt cuối hoặc từ chối.');
    }

    const canCancel =
      isAdminOrHR(req.user!.role) ||
      existing.requestedById === req.user!.id ||
      (req.user!.role === 'DEPARTMENT_MANAGER' &&
        req.user!.departmentId === existing.departmentId &&
        existing.status === 'PENDING_DEPT_MANAGER');

    if (!canCancel) {
      throw Errors.forbiddenRole('Bạn không có quyền hủy đơn xin nghỉ này.');
    }

    const updated = await prisma.leaveRequest.update({
      where: { id },
      data: { status: 'CANCELLED' },
      include: {
        employee: { select: { id: true, employeeCode: true, fullName: true, position: true } },
        department: { select: { id: true, code: true, name: true } },
        requestedBy: { select: { id: true, fullName: true, role: true } },
        deptReviewedBy: { select: { id: true, fullName: true, role: true } },
        hrReviewedBy: { select: { id: true, fullName: true, role: true } },
      },
    });

    res.json({ success: true, data: serializeLeaveRequest(updated) });
  })
);

export const leaveRequestsRouter = router;
