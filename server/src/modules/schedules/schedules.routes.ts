import { Router } from 'express';
import { z } from 'zod';
import { EmploymentType, Prisma, Role } from '@prisma/client';
import { prisma } from '../../config/db';
import { authenticate } from '../../middlewares/auth.middleware';
import { hasPermission, isAdminOrHR, requireNonCaddie, requirePermission, resolveScopedDepartmentId } from '../../middlewares/rbac.middleware';
import { asyncHandler } from '../../utils/asyncHandler';
import { autoCopyPreviousWeekIfEmpty } from '../../utils/autoCopyWeek.util';
import { chunkArray } from '../../utils/batch.util';
import { Errors } from '../../utils/errors';
import { createHrNotification } from '../../utils/hrNotification.util';
import { shouldShowInWeeklySchedule } from '../../utils/caddieFilter.util';
import { sortEmployeesByPosition } from '../../utils/employeeSort.util';
import { recordSystemLog } from '../../utils/systemLog.util';
import {
  formatYMD,
  getActiveWeekNumber,
  getTodayVN,
  getWeekByDate,
  getWeekByNumber,
  getWeeksOfYear,
  isPastWeek,
  parseYMD,
} from '../../utils/week2027.util';
import {
  evaluateShift,
  getWeeklyOffWeight,
  isWeeklyOffCode,
  normalizeShiftCode,
  requiresLeaveApprovalCode,
  ShiftRuleInput,
} from '../../utils/shiftFormula.util';
import { assertMaxOneWeeklyOffPerWeek } from '../../utils/weeklyOffGuard.util';
import { cancelActiveLeaveRequestsForCells } from '../../utils/leaveCancel.util';
import { resolveDepartmentWeekLock } from '../../utils/weekLock.util';
import {
  emitBdScheduleRangeAfterMutation,
  emitLockChangeToBotBd,
  emitWorkScheduleChangesToBotBd,
  getBotBdDepartmentCode,
  isBdDepartmentId,
} from '../integrations/bot-bd-sync.service';

const router = Router();
router.use(authenticate, requireNonCaddie);

const upsertCellSchema = z.object({
  employeeId: z.string().uuid(),
  workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày không đúng định dạng YYYY-MM-DD'),
  shiftCode: z.string().max(40).default(''),
  manualMealOverride: z
    .object({
      hasLunch: z.boolean(),
      hasDinner: z.boolean(),
    })
    .nullable()
    .optional(),
  cellNote: z.string().max(255).nullable().optional(),
});

const upsertWeeklyMetaSchema = z.object({
  employeeId: z.string().uuid(),
  year: z.coerce.number().int().default(2027),
  weekNumber: z.coerce.number().int().min(1).max(53),
  compOffText: z.string().max(50).nullable().optional(),
  annualLeaveText: z.string().max(50).nullable().optional(),
  note: z.string().max(255).nullable().optional(),
});

const bulkFillSchema = z.object({
  year: z.coerce.number().int().default(2027),
  weekNumber: z.coerce.number().int().min(1).max(53),
  departmentId: z.string().uuid().optional(),
  mode: z.enum(['COPY_PREVIOUS_WEEK', 'FILL_DEFAULT_HC', 'CLEAR_WEEK']),
  overwriteExisting: z.boolean().optional().default(false),
});

const rowFillSchema = z.object({
  employeeId: z.string().uuid(),
  year: z.coerce.number().int().default(2027),
  weekNumber: z.coerce.number().int().min(1).max(53),
  mode: z.enum(['COPY_PREVIOUS_WEEK', 'FILL_SHIFT_PATTERN', 'CLEAR_ROW']),
  workShiftCode: z.string().max(40).optional().default('HC'),
  offDayOfWeek: z.coerce.number().int().min(1).max(7).optional().default(7),
});

const weekLockUpdateSchema = z.object({
  year: z.coerce.number().int().default(2027),
  weekNumber: z.coerce.number().int().min(1).max(53),
  departmentId: z.string().uuid().optional().nullable(), // null/omitted = áp dụng tất cả bộ phận
  status: z.enum(['LOCKED', 'UNLOCKED', 'AUTO']),
  reason: z.string().max(255).nullable().optional(),
});

function userCanEditPastWeek(req: { user?: Express.Request['user'] }) {
  if (!req.user) return false;
  return (
    hasPermission(req.user, 'schedules.edit_past_week') ||
    (req.user.role === 'HR_MANAGER' && !req.user.useCustomPermissions)
  );
}

async function assertDeptWeekEditable(params: {
  req: { user?: Express.Request['user'] };
  userRole: Role;
  departmentId: string;
  week: { year: number; weekNumber: number; startDate: string; endDate: string };
  todayYMD: string;
}) {
  const canEditPastWeek = userCanEditPastWeek(params.req);
  if (canEditPastWeek) return;

  const lockRecord = await prisma.weekDepartmentLock.findUnique({
    where: {
      uq_year_week_dept_lock: {
        year: params.week.year,
        weekNumber: params.week.weekNumber,
        departmentId: params.departmentId,
      },
    },
  });
  const resolved = resolveDepartmentWeekLock({
    week: params.week,
    todayYMD: params.todayYMD,
    role: params.userRole,
    lockRecord,
    canEditPastWeek,
  });

  if (!resolved.canEdit) {
    const msg =
      resolved.lockMode === 'MANUAL_LOCKED'
        ? `Tuần ${params.week.weekNumber} của bộ phận đã được chốt sổ.${resolved.lockReason ? ` (${resolved.lockReason})` : ''}`
        : `Tuần ${params.week.weekNumber} (${params.week.startDate} - ${params.week.endDate}) đã khóa từ Thứ 3 tuần sau. Chỉ Phòng HCNS / Admin mới có thể chỉnh sửa.`;
    throw Errors.weekLocked(msg);
  }
}

function findMatchingDeptRule<T extends { shiftCode: string }>(
  rules: T[],
  rawShiftCode: string
): T | undefined {
  const normalizedUpper = normalizeShiftCode(rawShiftCode).toUpperCase();
  const compactUpper = normalizedUpper.replace(/\s+/g, '');
  return rules.find((r) => {
    const rUpper = normalizeShiftCode(r.shiftCode).toUpperCase();
    return rUpper === normalizedUpper || (rUpper.startsWith('1/2 ') && rUpper.replace(/\s+/g, '') === compactUpper);
  });
}

router.get(
  '/weeks',
  asyncHandler(async (req, res) => {
    const year = Number(req.query.year) || 2027;
    const today = getTodayVN();
    const activeWeek = getActiveWeekNumber(today, year);
    const weeks = getWeeksOfYear(year).map((w) => ({
      ...w,
      isCurrentWeek: w.weekNumber === activeWeek,
      isPastWeek: isPastWeek(w, today),
      isLockedForManager: isPastWeek(w, today),
    }));

    res.json({
      success: true,
      data: {
        year,
        serverToday: today,
        activeWeekNumber: activeWeek,
        weeks,
      },
    });
  })
);

function getAllowedScheduleDeptIds(req: { user?: Express.Request['user'] }): string[] | null {
  const user = req.user;
  if (!user) throw Errors.unauthorized();
  if (user.role === 'CADDIE') {
    throw Errors.forbiddenRole('Tài khoản Caddie không có quyền truy cập dữ liệu phòng ban.');
  }
  if (isAdminOrHR(user.role) || hasPermission(user, 'schedules.view_all_depts')) {
    return null; // null = được xem tất cả bộ phận
  }
  const set = new Set<string>();
  if (user.departmentId) set.add(user.departmentId);
  if (hasPermission(user, 'schedules.view_other_depts')) {
    for (const id of user.viewableDepartmentIds ?? []) {
      if (id) set.add(id);
    }
  }
  if (set.size === 0) {
    throw Errors.forbiddenDepartment('Tài khoản của bạn chưa được gán bộ phận quản lý.');
  }
  return Array.from(set);
}

router.get(
  '/viewable-departments',
  asyncHandler(async (req, res) => {
    const allowedIds = getAllowedScheduleDeptIds(req);
    const departments = await prisma.department.findMany({
      where: {
        isActive: true,
        ...(allowedIds ? { id: { in: allowedIds } } : {}),
      },
      select: { id: true, code: true, name: true, sortOrder: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });

    const canEditAll = hasPermission(req.user, 'schedules.edit_all_depts');
    res.json({
      success: true,
      data: departments.map((d) => ({
        ...d,
        isOwnDepartment: d.id === req.user!.departmentId,
        isReadOnly: !(canEditAll || d.id === req.user!.departmentId),
      })),
    });
  })
);

router.get(
  '/weekly',
  asyncHandler(async (req, res) => {
    const year = Number(req.query.year) || 2027;
    const today = getTodayVN();
    const requestedWeek = req.query.week ? Number(req.query.week) : getActiveWeekNumber(today, year);
    const week = getWeekByNumber(requestedWeek, year);
    if (!week) throw Errors.validation(`Tuần ${requestedWeek} không tồn tại trong năm ${year}.`);

    const requestedDeptId = typeof req.query.departmentId === 'string' ? req.query.departmentId : undefined;
    const allowedDeptIds = getAllowedScheduleDeptIds(req);
    if (requestedDeptId && allowedDeptIds && !allowedDeptIds.includes(requestedDeptId)) {
      throw Errors.forbiddenDepartment('Bạn không có quyền xem lịch của bộ phận này.');
    }
    const deptFilterWhere = requestedDeptId
      ? { id: requestedDeptId }
      : allowedDeptIds
        ? { id: { in: allowedDeptIds } }
        : {};
    const deptScopeRelWhere = requestedDeptId
      ? { departmentId: requestedDeptId }
      : allowedDeptIds
        ? { departmentId: { in: allowedDeptIds } }
        : {};
    const employmentType =
      typeof req.query.employmentType === 'string' ? req.query.employmentType : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

    const candidateDepts = await prisma.department.findMany({
      where: {
        isActive: true,
        ...deptFilterWhere,
      },
      select: { id: true },
    });

    const autoCopyResult = await autoCopyPreviousWeekIfEmpty({
      prisma,
      year,
      week,
      todayYMD: today,
      departmentIds: candidateDepts.map((d) => d.id),
      actorUserId: req.user!.id,
    });

    const [departments, locks, leaveRequests, overtimeRows] = await Promise.all([
      prisma.department.findMany({
        where: {
          isActive: true,
          ...deptFilterWhere,
        },
        include: {
          shiftRules: {
            select: {
              id: true,
              shiftCode: true,
              category: true,
              countsAsWork: true,
              workDaysWeight: true,
              countsAsLunch: true,
              countsAsDinner: true,
              description: true,
            },
            orderBy: [{ sortOrder: 'asc' }, { shiftCode: 'asc' }],
          },
          employees: {
            where: {
              status: 'ACTIVE',
              ...(employmentType &&
              Object.values(EmploymentType).includes(employmentType as EmploymentType)
                ? { employmentType: employmentType as EmploymentType }
                : {}),
              ...(search
                ? {
                    OR: [
                      { fullName: { contains: search, mode: 'insensitive' } },
                      { employeeCode: { contains: search, mode: 'insensitive' } },
                      { caddieNumber: { contains: search, mode: 'insensitive' } },
                      { position: { contains: search, mode: 'insensitive' } },
                      { teamName: { contains: search, mode: 'insensitive' } },
                    ],
                  }
                : {}),
            },
            include: {
              schedules: {
                where: {
                  workDate: {
                    gte: parseYMD(week.startDate),
                    lte: parseYMD(week.endDate),
                  },
                },
                select: {
                  workDate: true,
                  shiftCode: true,
                  isWorking: true,
                  workUnits: true,
                  hasLunch: true,
                  hasDinner: true,
                  isManualMealOverride: true,
                  cellNote: true,
                },
              },
              weeklyMetas: {
                where: { year, weekNumber: week.weekNumber },
                take: 1,
                select: {
                  compOffText: true,
                  annualLeaveText: true,
                  note: true,
                },
              },
            },
            orderBy: [{ sortOrder: 'asc' }, { employeeCode: 'asc' }],
          },
        },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      }),
      prisma.weekDepartmentLock.findMany({
        where: {
          year,
          weekNumber: week.weekNumber,
          ...deptScopeRelWhere,
        },
      }),
      prisma.leaveRequest.findMany({
        where: {
          year,
          weekNumber: week.weekNumber,
          status: { in: ['PENDING_DEPT_MANAGER', 'PENDING_HR', 'APPROVED'] },
          ...deptScopeRelWhere,
        },
        select: {
          id: true,
          employeeId: true,
          workDate: true,
          requestedShiftCode: true,
          previousShiftCode: true,
          compOffHours: true,
          compOffSession: true,
          reason: true,
          status: true,
          hrReviewedAt: true,
          hrReviewedBy: { select: { fullName: true } },
        },
      }),
      prisma.overtimeRecord.findMany({
        where: {
          year,
          weekNumber: week.weekNumber,
          status: { in: ['PENDING_HR', 'APPROVED'] },
          ...deptScopeRelWhere,
        },
        select: {
          id: true,
          employeeId: true,
          workDate: true,
          startTime: true,
          endTime: true,
          hours: true,
          status: true,
          reason: true,
        },
        orderBy: { startTime: 'asc' },
      }),
    ]);

    const pendingByEmpDate = new Map<
      string,
      {
        id: string;
        requestedShiftCode: string;
        compOffHours: number | null;
        compOffSession: string | null;
        reason: string;
        status: string;
      }
    >();
    const approvedByEmpDate = new Map<
      string,
      {
        id: string;
        requestedShiftCode: string;
        previousShiftCode: string | null;
        compOffHours: number | null;
        compOffSession: string | null;
        reason: string;
        hrReviewedAt: string | null;
        hrReviewedByName: string | null;
      }
    >();
    for (const lr of leaveRequests) {
      const key = `${lr.employeeId}_${formatYMD(lr.workDate)}`;
      if (lr.status === 'APPROVED') {
        approvedByEmpDate.set(key, {
          id: lr.id,
          requestedShiftCode: lr.requestedShiftCode,
          previousShiftCode: lr.previousShiftCode,
          compOffHours: lr.compOffHours != null ? Number(lr.compOffHours) : null,
          compOffSession: lr.compOffSession ?? null,
          reason: lr.reason,
          hrReviewedAt: lr.hrReviewedAt ? lr.hrReviewedAt.toISOString() : null,
          hrReviewedByName: lr.hrReviewedBy?.fullName ?? null,
        });
      } else {
        pendingByEmpDate.set(key, {
          id: lr.id,
          requestedShiftCode: lr.requestedShiftCode,
          compOffHours: lr.compOffHours != null ? Number(lr.compOffHours) : null,
          compOffSession: lr.compOffSession ?? null,
          reason: lr.reason,
          status: lr.status,
        });
      }
    }

    const overtimesByEmpDate = new Map<
      string,
      Array<{
        id: string;
        startTime: string;
        endTime: string;
        hours: number;
        status: string;
        reason: string;
      }>
    >();
    for (const ot of overtimeRows) {
      const key = `${ot.employeeId}_${formatYMD(ot.workDate)}`;
      const list = overtimesByEmpDate.get(key) ?? [];
      list.push({
        id: ot.id,
        startTime: ot.startTime,
        endTime: ot.endTime,
        hours: Number(ot.hours),
        status: ot.status,
        reason: ot.reason,
      });
      overtimesByEmpDate.set(key, list);
    }

    const lockByDeptId = new Map(locks.map((l) => [l.departmentId, l]));
    const pastWeek = isPastWeek(week, today);

    const canEditPast = userCanEditPastWeek(req);
    const canEditAnyPerm = hasPermission(req.user, 'schedules.edit');
    const canEditAllDeptsPerm = hasPermission(req.user, 'schedules.edit_all_depts');

    const payloadDepartments = departments.map((dept) => {
      const lockState = resolveDepartmentWeekLock({
        week,
        todayYMD: today,
        role: req.user!.role,
        lockRecord: lockByDeptId.get(dept.id),
        canEditPastWeek: canEditPast,
      });
      const canEditDeptScope =
        canEditAnyPerm && (dept.id === req.user!.departmentId || canEditAllDeptsPerm);

      return {
        id: dept.id,
        code: dept.code,
        name: dept.name,
        extraLunchPerDay: dept.extraLunchPerDay,
        extraDinnerPerDay: dept.extraDinnerPerDay,
        sortOrder: dept.sortOrder,
        lockMode: lockState.lockMode,
        isLockedForManager: lockState.isLockedForManager,
        canEdit: canEditDeptScope ? lockState.canEdit : false,
        lockReason: lockState.lockReason,
        shiftRules: dept.shiftRules.map((r) => ({
          id: r.id,
          shiftCode: r.shiftCode,
          category: r.category,
          countsAsWork: r.countsAsWork,
          workDaysWeight: Number(r.workDaysWeight),
          countsAsLunch: r.countsAsLunch,
          countsAsDinner: r.countsAsDinner,
          description: r.description,
        })),
        employees: sortEmployeesByPosition(
          dept.employees.filter((emp) => shouldShowInWeeklySchedule(dept.code, emp)),
          dept.code
        ).map((emp) => {
          const daysMap: Record<
            string,
            {
              shiftCode: string;
              isWorking: boolean;
              workUnits: number;
              hasLunch: boolean;
              hasDinner: boolean;
              isManualMealOverride: boolean;
              cellNote: string | null;
            }
          > = {};

          for (const s of emp.schedules) {
            const ymd = formatYMD(s.workDate);
            daysMap[ymd] = {
              shiftCode: s.shiftCode,
              isWorking: s.isWorking,
              workUnits: Number(s.workUnits),
              hasLunch: s.hasLunch,
              hasDinner: s.hasDinner,
              isManualMealOverride: s.isManualMealOverride,
              cellNote: s.cellNote,
            };
          }

          const meta = emp.weeklyMetas[0];
          const pendingLeavesMap: Record<
            string,
            {
              id: string;
              requestedShiftCode: string;
              compOffHours: number | null;
              compOffSession: string | null;
              reason: string;
              status: string;
            }
          > = {};
          const approvedLeavesMap: Record<
            string,
            {
              id: string;
              requestedShiftCode: string;
              previousShiftCode: string | null;
              compOffHours: number | null;
              compOffSession: string | null;
              reason: string;
              hrReviewedAt: string | null;
              hrReviewedByName: string | null;
            }
          > = {};
          const overtimesMap: Record<
            string,
            Array<{
              id: string;
              startTime: string;
              endTime: string;
              hours: number;
              status: string;
              reason: string;
            }>
          > = {};
          for (const d of week.days) {
            const p = pendingByEmpDate.get(`${emp.id}_${d.date}`);
            if (p) pendingLeavesMap[d.date] = p;
            const a = approvedByEmpDate.get(`${emp.id}_${d.date}`);
            const entry = daysMap[d.date];
            if (
              a &&
              entry &&
              !entry.isWorking &&
              entry.shiftCode.trim().toUpperCase() === a.requestedShiftCode.trim().toUpperCase()
            ) {
              approvedLeavesMap[d.date] = a;
            }
            const otList = overtimesByEmpDate.get(`${emp.id}_${d.date}`);
            if (otList && otList.length > 0) overtimesMap[d.date] = otList;
          }

          return {
            id: emp.id,
            employeeCode: emp.employeeCode,
            caddieNumber: emp.caddieNumber,
            employmentType: emp.employmentType,
            fullName: emp.fullName,
            teamName: emp.teamName,
            position: emp.position,
            includeInLunch: emp.includeInLunch,
            includeInDinner: emp.includeInDinner,
            days: daysMap,
            pendingLeaves: pendingLeavesMap,
            approvedLeaves: approvedLeavesMap,
            overtimes: overtimesMap,
            weeklyMeta: {
              compOffText: meta?.compOffText ?? '',
              annualLeaveText: meta?.annualLeaveText ?? '',
              note: meta?.note ?? '',
            },
          };
        }),
      };
    });

    const canEditAny = payloadDepartments.some((d) => d.canEdit);

    res.json({
      success: true,
      data: {
        serverToday: today,
        autoCopiedFromWeek: autoCopyResult.copiedFromWeek,
        autoCopiedDepartments: autoCopyResult.copiedDepartments.map((d) => d.code),
        week: {
          ...week,
          isPastWeek: pastWeek,
          canEdit: canEditAny,
        },
        departments: payloadDepartments,
      },
    });
  })
);

router.get(
  '/week-locks',
  requirePermission('schedules.lock_unlock'),
  asyncHandler(async (req, res) => {
    const year = Number(req.query.year) || 2027;
    const today = getTodayVN();
    const weekNumber = req.query.week ? Number(req.query.week) : getActiveWeekNumber(today, year);
    const week = getWeekByNumber(weekNumber, year);
    if (!week) throw Errors.validation('Tuần không hợp lệ.');

    const [departments, locks] = await Promise.all([
      prisma.department.findMany({
        where: { isActive: true },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      }),
      prisma.weekDepartmentLock.findMany({
        where: { year, weekNumber },
        include: { updatedBy: { select: { id: true, fullName: true, email: true } } },
      }),
    ]);

    const lockByDept = new Map(locks.map((l) => [l.departmentId, l]));

    res.json({
      success: true,
      data: {
        year,
        weekNumber,
        isPastWeek: isPastWeek(week, today),
        departments: departments.map((d) => {
          const rec = lockByDept.get(d.id);
          const resolved = resolveDepartmentWeekLock({
            week,
            todayYMD: today,
            role: 'DEPARTMENT_MANAGER',
            lockRecord: rec,
          });
          return {
            departmentId: d.id,
            departmentCode: d.code,
            departmentName: d.name,
            overrideStatus: rec?.status ?? 'AUTO',
            effectiveLockMode: resolved.lockMode,
            isLockedForManager: resolved.isLockedForManager,
            reason: rec?.reason ?? null,
            updatedAt: rec?.updatedAt ?? null,
            updatedBy: rec?.updatedBy ?? null,
          };
        }),
      },
    });
  })
);

router.put(
  '/week-lock',
  requirePermission('schedules.lock_unlock'),
  asyncHandler(async (req, res) => {
    const body = weekLockUpdateSchema.parse(req.body);
    const week = getWeekByNumber(body.weekNumber, body.year);
    if (!week) throw Errors.validation('Tuần không hợp lệ.');

    let targetDeptIds: string[] = [];
    if (body.departmentId) {
      targetDeptIds = [body.departmentId];
    } else {
      const activeDepts = await prisma.department.findMany({
        where: { isActive: true },
        select: { id: true },
      });
      targetDeptIds = activeDepts.map((d) => d.id);
    }

    if (body.status === 'AUTO') {
      await prisma.weekDepartmentLock.deleteMany({
        where: {
          year: body.year,
          weekNumber: body.weekNumber,
          departmentId: { in: targetDeptIds },
        },
      });
    } else {
      const lockStatus = body.status;
      const reason = body.reason?.trim() || null;
      await prisma.$transaction(
        targetDeptIds.map((deptId) =>
          prisma.weekDepartmentLock.upsert({
            where: {
              uq_year_week_dept_lock: {
                year: body.year,
                weekNumber: body.weekNumber,
                departmentId: deptId,
              },
            },
            update: {
              status: lockStatus,
              reason,
              updatedById: req.user!.id,
            },
            create: {
              year: body.year,
              weekNumber: body.weekNumber,
              departmentId: deptId,
              status: lockStatus,
              reason,
              updatedById: req.user!.id,
            },
          })
        )
      );
    }

    await recordSystemLog({
      req,
      module: 'SCHEDULES',
      action:
        body.status === 'LOCKED'
          ? 'LOCK_WEEK'
          : body.status === 'UNLOCKED'
            ? 'UNLOCK_WEEK'
            : 'RESET_WEEK_LOCK_AUTO',
      severity: body.status === 'UNLOCKED' ? 'WARNING' : 'INFO',
      targetType: 'WeekLock',
      targetId: `${body.year}-W${body.weekNumber}`,
      targetLabel: `Tuần ${body.weekNumber}/${body.year}`,
      summary: `Chỉnh khóa Tuần ${body.weekNumber}/${body.year} sang ${body.status} (${targetDeptIds.length} bộ phận)${body.reason ? `: ${body.reason}` : ''}`,
      metadata: { status: body.status, departmentIds: targetDeptIds, reason: body.reason ?? null },
    });

    if (!body.departmentId || (await isBdDepartmentId(body.departmentId))) {
      emitLockChangeToBotBd({
        lockType: 'WEEK',
        departmentCode: getBotBdDepartmentCode(),
        weekStart: week.startDate,
        year: body.year,
        weekNumber: body.weekNumber,
        status: body.status,
        reason: body.reason ?? null,
        updatedAt: new Date().toISOString(),
      });
    }

    res.json({ success: true, data: { updatedDepartments: targetDeptIds.length, status: body.status } });
  })
);

router.get(
  '/audit-logs',
  asyncHandler(async (req, res) => {
    const year = Number(req.query.year) || 2027;
    const weekNumber = req.query.week ? Number(req.query.week) : undefined;
    const requestedDeptId =
      typeof req.query.departmentId === 'string' ? req.query.departmentId : undefined;
    const allowedDeptIds = getAllowedScheduleDeptIds(req);
    if (requestedDeptId && allowedDeptIds && !allowedDeptIds.includes(requestedDeptId)) {
      throw Errors.forbiddenDepartment('Bạn không có quyền xem lịch sử sửa của bộ phận này.');
    }
    const employeeId = typeof req.query.employeeId === 'string' ? req.query.employeeId : undefined;
    const limit = Math.min(200, Math.max(10, Number(req.query.limit) || 100));

    const logs = await prisma.scheduleAuditLog.findMany({
      where: {
        year,
        ...(weekNumber ? { weekNumber } : {}),
        ...(employeeId ? { employeeId } : {}),
        ...(requestedDeptId
          ? { employee: { departmentId: requestedDeptId } }
          : allowedDeptIds
            ? { employee: { departmentId: { in: allowedDeptIds } } }
            : {}),
      },
      include: {
        employee: {
          select: {
            id: true,
            employeeCode: true,
            fullName: true,
            department: { select: { id: true, code: true } },
          },
        },
        changedBy: {
          select: { id: true, fullName: true, email: true, role: true },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });

    res.json({
      success: true,
      data: logs.map((l) => ({
        ...l,
        workDate: l.workDate ? formatYMD(l.workDate) : null,
      })),
    });
  })
);

router.put(
  '/cell',
  requirePermission('schedules.edit'),
  asyncHandler(async (req, res) => {
    const body = upsertCellSchema.parse(req.body);
    const today = getTodayVN();

    const week = getWeekByDate(body.workDate, 2027);
    if (!week) {
      throw Errors.validation('Ngày làm việc nằm ngoài phạm vi 53 tuần của lịch năm 2027.');
    }

    const workDateObj = parseYMD(body.workDate);
    const trimmedCode = body.shiftCode.trim();
    const isPrivileged = hasPermission(req.user, 'schedules.edit_all_depts');

    const [employee, existing] = await Promise.all([
      prisma.employee.findUnique({
        where: { id: body.employeeId },
        include: {
          department: {
            include: { shiftRules: true },
          },
        },
      }),
      prisma.dailySchedule.findUnique({
        where: {
          uq_employee_work_date: {
            employeeId: body.employeeId,
            workDate: workDateObj,
          },
        },
      }),
    ]);
    if (!employee) throw Errors.notFound('Không tìm thấy nhân sự.');

    // 1. Kiểm tra phân quyền bộ phận
    if (
      employee.departmentId !== req.user!.departmentId &&
      !isPrivileged
    ) {
      throw Errors.forbiddenDepartment('Bạn không có quyền sửa lịch của bộ phận khác.');
    }

    // 2. Kiểm tra khóa tuần (theo ngày hoặc khóa thủ công của Admin)
    await assertDeptWeekEditable({
      req,
      userRole: req.user!.role,
      departmentId: employee.departmentId,
      week,
      todayYMD: today,
    });

    // 3. Nếu không phải Admin/HCNS: cấm ghi đè suất ăn ngoại lệ & cấm nhập ký hiệu ngoài danh mục chuẩn của bộ phận
    if (!isPrivileged && body.manualMealOverride) {
      throw Errors.forbiddenRole('Chỉ Admin hoặc Phòng HCNS mới có quyền tùy chỉnh suất ăn ngoại lệ.');
    }

    const isNoteOnlySameShift = Boolean(
      existing &&
        trimmedCode &&
        existing.shiftCode.trim().toUpperCase() === trimmedCode.toUpperCase() &&
        body.cellNote !== undefined &&
        !body.manualMealOverride
    );

    if (!isNoteOnlySameShift) {
      // 4. Riêng Nghỉ bù giờ (NBG) cần nhập số giờ & buổi nghỉ bù để trừ quỹ giờ bù
      if (trimmedCode && trimmedCode.toUpperCase() === 'NBG') {
        throw Errors.validation(
          'Mã nghỉ bù giờ (NBG) cần nhập số giờ và buổi nghỉ bù để trừ quỹ giờ bù.'
        );
      }

      // 5. Luật mỗi tuần tối đa 1 ngày Nghỉ tuần (NT)
      await assertMaxOneWeeklyOffPerWeek({
        db: prisma,
        employeeId: employee.id,
        workDateYMD: body.workDate,
        shiftCode: trimmedCode,
        year: week.year,
      });
    }

    const pastWeekEdit = isPastWeek(week, today);

    if (!trimmedCode) {
      const cancelledLeaves = await prisma.$transaction(async (tx) => {
        const cancelled = await cancelActiveLeaveRequestsForCells(
          tx,
          [{ employeeId: employee.id, workDate: workDateObj, newShiftCode: null }],
          {
            cancelledById: req.user!.id,
            notePrefix: 'Tự động hủy do xóa ô ca trên lịch tuần',
          }
        );

        if (existing) {
          await tx.dailySchedule.delete({ where: { id: existing.id } });
          await tx.scheduleAuditLog.create({
            data: {
              employeeId: employee.id,
              workDate: workDateObj,
              year: week.year,
              weekNumber: week.weekNumber,
              action: 'CELL_DELETE',
              oldShiftCode: existing.shiftCode,
              newShiftCode: null,
              oldHasLunch: existing.hasLunch,
              newHasLunch: false,
              oldHasDinner: existing.hasDinner,
              newHasDinner: false,
              isPastWeekEdit: pastWeekEdit,
              summary:
                cancelled.length > 0
                  ? `Xóa ô ca & tự động hủy ${cancelled.length} đơn nghỉ`
                  : null,
              changedById: req.user!.id,
            },
          });
        }

        return cancelled;
      });

      const actorLabel = req.user!.nickname || req.user!.fullName;
      if (cancelledLeaves.length > 0) {
        const first = cancelledLeaves[0];
        const refundMsg =
          first.refundedCompOffHours > 0
            ? ` · Đã hoàn +${first.refundedCompOffHours}h quỹ bù giờ.`
            : '';
        await createHrNotification({
          category: 'LEAVE',
          eventType: 'LEAVE_CANCELLED',
          referenceType: 'LeaveRequest',
          referenceId: first.id,
          departmentId: employee.departmentId,
          departmentCode: employee.department.code,
          actorId: req.user!.id,
          actorName: actorLabel,
          employeeName: employee.fullName,
          employeeCode: employee.employeeCode,
          workDate: workDateObj,
          shiftCode: null,
          oldShiftCode: first.requestedShiftCode,
          title: `${employee.department.code}: ${actorLabel} đã hủy nghỉ ${first.requestedShiftCode} của ${employee.fullName}`,
          message: `Ngày ${body.workDate} · Xóa ô lịch nên đơn nghỉ (${first.previousStatus === 'APPROVED' ? 'đã duyệt' : 'chờ duyệt'}) đã tự động hủy${refundMsg}`,
        });
      } else if (existing) {
        const isLeaveClear = !existing.isWorking;
        await createHrNotification({
          category: isLeaveClear ? 'LEAVE' : 'WORK_SHIFT',
          eventType: isLeaveClear ? 'SCHEDULE_LEAVE_CLEARED' : 'WORK_SHIFT_CLEARED',
          referenceType: 'DailySchedule',
          referenceId: existing.id,
          departmentId: employee.departmentId,
          departmentCode: employee.department.code,
          actorId: req.user!.id,
          actorName: actorLabel,
          employeeName: employee.fullName,
          employeeCode: employee.employeeCode,
          workDate: workDateObj,
          shiftCode: null,
          oldShiftCode: existing.shiftCode,
          title: isLeaveClear
            ? `${employee.department.code}: ${actorLabel} đã xóa mã nghỉ ${existing.shiftCode} của ${employee.fullName}`
            : `${employee.department.code}: ${actorLabel} đã xóa ca ${existing.shiftCode} của ${employee.fullName}`,
          message: `Ngày ${body.workDate} (Tuần ${String(week.weekNumber).padStart(2, '0')}) · ${existing.shiftCode} → Trống.`,
        });
      }

      if (employee.department.code === getBotBdDepartmentCode()) {
        emitWorkScheduleChangesToBotBd([
          {
            employeeCode: employee.employeeCode,
            fullName: employee.fullName,
            workDate: body.workDate,
            shiftCode: '',
            deleted: true,
            updatedAt: new Date().toISOString(),
          },
        ]);
      }

      return res.json({
        success: true,
        data: {
          deleted: true,
          employeeId: employee.id,
          workDate: body.workDate,
          cancelledLeaveCount: cancelledLeaves.length,
        },
      });
    }

    let canonicalRawCode = trimmedCode;
    if (!isPrivileged && !isNoteOnlySameShift) {
      const matchedRule = findMatchingDeptRule(employee.department.shiftRules, trimmedCode);
      if (!matchedRule) {
        throw Errors.validation(
          `Ký hiệu "${trimmedCode}" không nằm trong danh mục ca/nghỉ chuẩn của ${employee.department.code}. Tài khoản bộ phận chỉ được chọn từ danh sách có sẵn.`
        );
      }
      canonicalRawCode = matchedRule.shiftCode;
    }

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
      rawShiftCode: canonicalRawCode,
      departmentRules: deptRules,
      includeInLunch: employee.includeInLunch,
      includeInDinner: employee.includeInDinner,
      manualMealOverride:
        isPrivileged && body.manualMealOverride
          ? {
              hasLunch: Boolean(body.manualMealOverride.hasLunch),
              hasDinner: Boolean(body.manualMealOverride.hasDinner),
            }
          : null,
    });

    const { saved, cancelledLeaves } = await prisma.$transaction(async (tx) => {
      const upserted = await tx.dailySchedule.upsert({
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
          isManualMealOverride: Boolean(isPrivileged && body.manualMealOverride),
          cellNote: body.cellNote !== undefined ? body.cellNote?.trim() || null : undefined,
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
          isManualMealOverride: Boolean(isPrivileged && body.manualMealOverride),
          cellNote: body.cellNote?.trim() || null,
          updatedById: req.user!.id,
        },
      });

      const cancelled = isNoteOnlySameShift
        ? []
        : await cancelActiveLeaveRequestsForCells(
            tx,
            [
              {
                employeeId: employee.id,
                workDate: workDateObj,
                newShiftCode: upserted.shiftCode,
              },
            ],
            {
              cancelledById: req.user!.id,
              skipLeaveShiftMatch: true,
              notePrefix: `Tự động hủy do đổi lịch sang ${upserted.shiftCode}`,
            }
          );

      // Đồng bộ đơn nghỉ APPROVED ngay khi ghi trực tiếp mã nghỉ (trừ NT / NBG) trên bảng lịch
      if (
        !isNoteOnlySameShift &&
        upserted.shiftCode &&
        requiresLeaveApprovalCode(upserted.shiftCode) &&
        upserted.shiftCode.toUpperCase() !== 'NBG'
      ) {
        const existingApprovedSame = await tx.leaveRequest.findFirst({
          where: {
            employeeId: employee.id,
            workDate: workDateObj,
            requestedShiftCode: upserted.shiftCode,
            status: 'APPROVED',
          },
          select: { id: true },
        });
        if (!existingApprovedSame) {
          const now = new Date();
          await tx.leaveRequest.create({
            data: {
              employeeId: employee.id,
              departmentId: employee.departmentId,
              workDate: workDateObj,
              year: week.year,
              weekNumber: week.weekNumber,
              requestedShiftCode: upserted.shiftCode,
              previousShiftCode: existing?.shiftCode ?? null,
              reason: upserted.cellNote?.trim() || 'Ghi nhận trực tiếp trên lịch làm việc',
              status: 'APPROVED',
              requestedById: req.user!.id,
              deptReviewedById: req.user!.id,
              deptReviewedAt: now,
              deptReviewNote: 'Tự động duyệt trên lịch làm việc',
              hrReviewedById: req.user!.id,
              hrReviewedAt: now,
              hrReviewNote: 'Tự động duyệt trên lịch làm việc',
            },
          });
        }
      }

      return { saved: upserted, cancelledLeaves: cancelled };
    });

    const changed =
      !existing ||
      existing.shiftCode !== saved.shiftCode ||
      existing.hasLunch !== saved.hasLunch ||
      existing.hasDinner !== saved.hasDinner ||
      (existing.cellNote ?? null) !== (saved.cellNote ?? null);

    const actorLabel = req.user!.nickname || req.user!.fullName;

    if (cancelledLeaves.length > 0 && saved.isWorking) {
      const first = cancelledLeaves[0];
      const refundMsg =
        first.refundedCompOffHours > 0
          ? ` · Đã hoàn +${first.refundedCompOffHours}h quỹ bù giờ.`
          : '';
      await createHrNotification({
        category: 'LEAVE',
        eventType: 'LEAVE_CANCELLED',
        referenceType: 'LeaveRequest',
        referenceId: first.id,
        departmentId: employee.departmentId,
        departmentCode: employee.department.code,
        actorId: req.user!.id,
        actorName: actorLabel,
        employeeName: employee.fullName,
        employeeCode: employee.employeeCode,
        workDate: workDateObj,
        shiftCode: saved.shiftCode,
        oldShiftCode: first.requestedShiftCode,
        title: `${employee.department.code}: ${actorLabel} đổi sang ${saved.shiftCode}, tự động hủy nghỉ ${first.requestedShiftCode} của ${employee.fullName}`,
        message: `Ngày ${body.workDate} · Đơn nghỉ (${first.previousStatus === 'APPROVED' ? 'đã duyệt' : 'chờ duyệt'}) đã được tự động hủy${refundMsg}`,
      });
    }

    if (changed) {
      const noteOnlyChanged =
        Boolean(existing) &&
        existing!.shiftCode === saved.shiftCode &&
        existing!.hasLunch === saved.hasLunch &&
        existing!.hasDinner === saved.hasDinner &&
        (existing!.cellNote ?? null) !== (saved.cellNote ?? null);

      await prisma.scheduleAuditLog.create({
        data: {
          employeeId: employee.id,
          workDate: workDateObj,
          year: week.year,
          weekNumber: week.weekNumber,
          action: 'CELL_UPDATE',
          oldShiftCode: existing?.shiftCode ?? null,
          newShiftCode: saved.shiftCode,
          oldHasLunch: existing?.hasLunch ?? null,
          newHasLunch: saved.hasLunch,
          oldHasDinner: existing?.hasDinner ?? null,
          newHasDinner: saved.hasDinner,
          isPastWeekEdit: pastWeekEdit,
          summary: noteOnlyChanged
            ? saved.cellNote
              ? `Cập nhật ghi chú ô ca: "${saved.cellNote}"`
              : 'Xóa ghi chú ô ca'
            : cancelledLeaves.length > 0
              ? `Đổi sang ${saved.shiftCode} & tự động hủy ${cancelledLeaves.length} đơn nghỉ`
              : null,
          changedById: req.user!.id,
        },
      });

      const shiftCodeChanged =
        !existing || existing.shiftCode.trim().toUpperCase() !== saved.shiftCode.trim().toUpperCase();
      if (shiftCodeChanged && !(cancelledLeaves.length > 0 && saved.isWorking)) {
        const isLeave = !saved.isWorking;
        const oldLabel = existing?.shiftCode ?? 'Trống';
        const noteSuffix = saved.cellNote ? ` · Ghi chú: ${saved.cellNote}` : '';
        const replaceSuffix =
          cancelledLeaves.length > 0
            ? ` (thay thế đơn ${cancelledLeaves[0].requestedShiftCode}${
                cancelledLeaves[0].refundedCompOffHours > 0
                  ? `, hoàn +${cancelledLeaves[0].refundedCompOffHours}h`
                  : ''
              })`
            : '';
        await createHrNotification({
          category: isLeave ? 'LEAVE' : 'WORK_SHIFT',
          eventType: isLeave
            ? 'SCHEDULE_LEAVE_SELECTED'
            : existing
              ? 'WORK_SHIFT_CHANGED'
              : 'WORK_SHIFT_SELECTED',
          referenceType: 'DailySchedule',
          referenceId: saved.id,
          departmentId: employee.departmentId,
          departmentCode: employee.department.code,
          actorId: req.user!.id,
          actorName: actorLabel,
          employeeName: employee.fullName,
          employeeCode: employee.employeeCode,
          workDate: workDateObj,
          shiftCode: saved.shiftCode,
          oldShiftCode: existing?.shiftCode ?? null,
          title: isLeave
            ? `${employee.department.code}: ${actorLabel} đã ghi nhận nghỉ ${saved.shiftCode} cho ${employee.fullName}`
            : existing
              ? `${employee.department.code}: ${actorLabel} đã đổi ca ${oldLabel} → ${saved.shiftCode} cho ${employee.fullName}`
              : `${employee.department.code}: ${actorLabel} đã xếp ca ${saved.shiftCode} cho ${employee.fullName}`,
          message: `Ngày ${body.workDate} (Tuần ${String(week.weekNumber).padStart(2, '0')}) · ${oldLabel} → ${saved.shiftCode}${replaceSuffix}${noteSuffix}.`,
        });
      }
    }

    if (employee.department.code === getBotBdDepartmentCode()) {
      emitWorkScheduleChangesToBotBd([
        {
          employeeCode: employee.employeeCode,
          fullName: employee.fullName,
          workDate: body.workDate,
          shiftCode: saved.shiftCode,
          cellNote: saved.cellNote,
          hasLunch: saved.hasLunch,
          hasDinner: saved.hasDinner,
          isManualMealOverride: saved.isManualMealOverride,
          updatedAt: saved.updatedAt.toISOString(),
        },
      ]);
    }

    res.json({
      success: true,
      data: {
        id: saved.id,
        employeeId: saved.employeeId,
        workDate: body.workDate,
        shiftCode: saved.shiftCode,
        isWorking: saved.isWorking,
        workUnits: Number(saved.workUnits),
        hasLunch: saved.hasLunch,
        hasDinner: saved.hasDinner,
        isManualMealOverride: saved.isManualMealOverride,
        cellNote: saved.cellNote,
        cancelledLeaveCount: cancelledLeaves.length,
      },
    });
  })
);

router.put(
  '/weekly-meta',
  requirePermission('schedules.edit'),
  asyncHandler(async (req, res) => {
    const body = upsertWeeklyMetaSchema.parse(req.body);
    const today = getTodayVN();

    const employee = await prisma.employee.findUnique({ where: { id: body.employeeId } });
    if (!employee) throw Errors.notFound('Không tìm thấy nhân sự.');

    if (
      employee.departmentId !== req.user!.departmentId &&
      !hasPermission(req.user, 'schedules.edit_all_depts')
    ) {
      throw Errors.forbiddenDepartment('Bạn không có quyền sửa ghi chú lịch của bộ phận khác.');
    }

    const week = getWeekByNumber(body.weekNumber, body.year);
    if (!week) throw Errors.validation('Tuần không hợp lệ.');

    await assertDeptWeekEditable({
      req,
      userRole: req.user!.role,
      departmentId: employee.departmentId,
      week,
      todayYMD: today,
    });

    const saved = await prisma.weeklyEmployeeMeta.upsert({
      where: {
        uq_employee_year_week: {
          employeeId: employee.id,
          year: body.year,
          weekNumber: body.weekNumber,
        },
      },
      update: {
        ...(body.compOffText !== undefined ? { compOffText: body.compOffText?.trim() || null } : {}),
        ...(body.annualLeaveText !== undefined ? { annualLeaveText: body.annualLeaveText?.trim() || null } : {}),
        ...(body.note !== undefined ? { note: body.note?.trim() || null } : {}),
      },
      create: {
        employeeId: employee.id,
        year: body.year,
        weekNumber: body.weekNumber,
        compOffText: body.compOffText?.trim() || null,
        annualLeaveText: body.annualLeaveText?.trim() || null,
        note: body.note?.trim() || null,
      },
    });

    res.json({ success: true, data: saved });
  })
);

router.post(
  '/bulk-fill',
  requirePermission('schedules.edit'),
  asyncHandler(async (req, res) => {
    const body = bulkFillSchema.parse(req.body);
    const today = getTodayVN();

    const week = getWeekByNumber(body.weekNumber, body.year);
    if (!week) throw Errors.validation('Tuần không hợp lệ.');

    const canEditAllDepts = hasPermission(req.user, 'schedules.edit_all_depts');
    const scopedDeptId = canEditAllDepts
      ? body.departmentId || undefined
      : req.user!.departmentId ?? undefined;

    if (!canEditAllDepts && !scopedDeptId) {
      throw Errors.forbiddenDepartment('Tài khoản chưa được gán bộ phận phụ trách.');
    }
    if (!canEditAllDepts && body.departmentId && body.departmentId !== req.user!.departmentId) {
      throw Errors.forbiddenDepartment('Bạn chỉ được phép sửa lịch bộ phận của mình.');
    }

    if (scopedDeptId) {
      await assertDeptWeekEditable({
        req,
        userRole: req.user!.role,
        departmentId: scopedDeptId,
        week,
        todayYMD: today,
      });
    } else {
      // Toàn công ty: cần quyền sửa tuần cũ nếu là tuần quá khứ
      if (isPastWeek(week, today) && !userCanEditPastWeek(req)) {
        throw Errors.weekLocked('Tuần đã kết thúc. Không thể chỉnh sửa hàng loạt tuần cũ.');
      }
    }

    const allEmployees = await prisma.employee.findMany({
      where: {
        status: 'ACTIVE',
        ...(scopedDeptId ? { departmentId: scopedDeptId } : {}),
      },
      include: {
        department: { include: { shiftRules: true } },
      },
    });
    const employees = allEmployees.filter((emp) =>
      shouldShowInWeeklySchedule(emp.department.code, emp)
    );

    if (employees.length === 0) {
      return res.json({ success: true, data: { affected: 0 } });
    }

    const employeeIds = employees.map((e) => e.id);
    const startDateObj = parseYMD(week.startDate);
    const endDateObj = parseYMD(week.endDate);
    const pastWeekEdit = isPastWeek(week, today);

    if (body.mode === 'CLEAR_WEEK') {
      const deleted = await prisma.$transaction(async (tx) => {
        const del = await tx.dailySchedule.deleteMany({
          where: {
            employeeId: { in: employeeIds },
            workDate: { gte: startDateObj, lte: endDateObj },
          },
        });
        const targets: Array<{ employeeId: string; workDate: Date; newShiftCode: null }> = [];
        for (const empId of employeeIds) {
          for (const d of week.days) {
            if (!d.inTargetYear) continue;
            targets.push({ employeeId: empId, workDate: parseYMD(d.date), newShiftCode: null });
          }
        }
        await cancelActiveLeaveRequestsForCells(tx, targets, {
          cancelledById: req.user!.id,
          notePrefix: `Tự động hủy do xóa trắng Tuần ${body.weekNumber}`,
        });
        return del;
      });
      if (deleted.count > 0) {
        const auditData = employees.map((emp) => ({
          employeeId: emp.id,
          year: body.year,
          weekNumber: body.weekNumber,
          action: 'BULK_FILL' as const,
          isPastWeekEdit: pastWeekEdit,
          summary: `Xóa trắng lịch Tuần ${body.weekNumber}`,
          changedById: req.user!.id,
        }));
        for (const chunk of chunkArray(auditData, 500)) {
          await prisma.scheduleAuditLog.createMany({ data: chunk });
        }
        await recordSystemLog({
          req,
          module: 'SCHEDULES',
          action: 'CLEAR_WEEK',
          severity: 'WARNING',
          targetType: 'WeekSchedule',
          targetId: `${body.year}-W${body.weekNumber}`,
          targetLabel: `Tuần ${body.weekNumber}/${body.year}`,
          summary: `Xóa trắng ${deleted.count} ô lịch Tuần ${body.weekNumber}/${body.year}`,
          isPastWeekEdit: pastWeekEdit,
        });
      }
      return res.json({ success: true, data: { affected: deleted.count } });
    }

    const existingKeys = new Set<string>();
    const existingWeeklyOffEmpIds = new Set<string>();
    if (!body.overwriteExisting) {
      const existing = await prisma.dailySchedule.findMany({
        where: {
          employeeId: { in: employeeIds },
          workDate: { gte: startDateObj, lte: endDateObj },
        },
        select: { employeeId: true, workDate: true, shiftCode: true },
      });
      for (const ex of existing) {
        existingKeys.add(`${ex.employeeId}_${formatYMD(ex.workDate)}`);
        if (isWeeklyOffCode(ex.shiftCode)) {
          existingWeeklyOffEmpIds.add(ex.employeeId);
        }
      }
    }

    const prevWeekMap = new Map<string, string>();
    if (body.mode === 'COPY_PREVIOUS_WEEK') {
      const prevWeek = getWeekByNumber(body.weekNumber - 1, body.year);
      if (!prevWeek) {
        throw Errors.validation('Không có tuần liền trước để sao chép.');
      }
      const prevRows = await prisma.dailySchedule.findMany({
        where: {
          employeeId: { in: employeeIds },
          workDate: { gte: parseYMD(prevWeek.startDate), lte: parseYMD(prevWeek.endDate) },
        },
      });
      for (const r of prevRows) {
        const ymd = formatYMD(r.workDate);
        const dayObj = prevWeek.days.find((d) => d.date === ymd);
        if (dayObj) {
          prevWeekMap.set(`${r.employeeId}_${dayObj.dayOfWeek}`, r.shiftCode);
        }
      }
    }

    const rowsToCreate: Prisma.DailyScheduleCreateManyInput[] = [];
    const touchedEmpIds = new Set<string>();

    for (const emp of employees) {
      const deptRules: ShiftRuleInput[] = emp.department.shiftRules.map((r) => ({
        shiftCode: r.shiftCode,
        category: r.category,
        countsAsWork: r.countsAsWork,
        workDaysWeight: Number(r.workDaysWeight),
        countsAsLunch: r.countsAsLunch,
        countsAsDinner: r.countsAsDinner,
        description: r.description,
      }));

      let empHasWeeklyOff = !body.overwriteExisting && existingWeeklyOffEmpIds.has(emp.id);

      for (const day of week.days) {
        if (!day.inTargetYear) continue;
        const key = `${emp.id}_${day.date}`;
        if (!body.overwriteExisting && existingKeys.has(key)) continue;

        let targetCode =
          body.mode === 'COPY_PREVIOUS_WEEK'
            ? prevWeekMap.get(`${emp.id}_${day.dayOfWeek}`) ?? ''
            : day.dayOfWeek === 7
              ? 'NT'
              : 'HC';

        if (!targetCode) continue;
        // Không copy tự động các mã nghỉ cần duyệt (chỉ copy ca làm việc & tối đa 1 NT/tuần)
        if (requiresLeaveApprovalCode(targetCode)) {
          continue;
        }
        if (isWeeklyOffCode(targetCode)) {
          if (empHasWeeklyOff) {
            if (body.mode === 'FILL_DEFAULT_HC') targetCode = 'HC';
            else continue;
          } else {
            empHasWeeklyOff = true;
          }
        }

        const ev = evaluateShift({
          departmentCode: emp.department.code,
          rawShiftCode: targetCode,
          departmentRules: deptRules,
          includeInLunch: emp.includeInLunch,
          includeInDinner: emp.includeInDinner,
        });

        touchedEmpIds.add(emp.id);
        rowsToCreate.push({
          employeeId: emp.id,
          workDate: parseYMD(day.date),
          shiftCode: ev.normalizedCode,
          isWorking: ev.isWorking,
          workUnits: ev.workUnits,
          hasLunch: ev.hasLunch,
          hasDinner: ev.hasDinner,
          isManualMealOverride: false,
          updatedById: req.user!.id,
        });
      }
    }

    if (rowsToCreate.length > 0) {
      await prisma.$transaction(async (tx) => {
        if (body.overwriteExisting) {
          await tx.dailySchedule.deleteMany({
            where: {
              employeeId: { in: employeeIds },
              workDate: { gte: startDateObj, lte: endDateObj },
            },
          });
          await cancelActiveLeaveRequestsForCells(
            tx,
            rowsToCreate.map((r) => ({
              employeeId: r.employeeId,
              workDate: r.workDate as Date,
              newShiftCode: r.shiftCode,
            })),
            {
              cancelledById: req.user!.id,
              skipLeaveShiftMatch: true,
              notePrefix: `Tự động hủy do điền lại hàng loạt Tuần ${body.weekNumber}`,
            }
          );
        }
        for (const chunk of chunkArray(rowsToCreate, 500)) {
          await tx.dailySchedule.createMany({
            data: chunk,
            skipDuplicates: true,
          });
        }

        const label =
          body.mode === 'COPY_PREVIOUS_WEEK' ? 'Copy tuần trước' : 'Điền chuẩn HC/NT';
        const auditData = Array.from(touchedEmpIds).map((empId) => ({
          employeeId: empId,
          year: body.year,
          weekNumber: body.weekNumber,
          action: 'BULK_FILL' as const,
          isPastWeekEdit: pastWeekEdit,
          summary: `${label} (Tuần ${body.weekNumber})`,
          changedById: req.user!.id,
        }));
        for (const chunk of chunkArray(auditData, 500)) {
          await tx.scheduleAuditLog.createMany({ data: chunk });
        }
      });

      const actorLabel = req.user!.nickname || req.user!.fullName;
      const modeLabel =
        body.mode === 'COPY_PREVIOUS_WEEK' ? 'sao chép tuần trước' : 'điền chuẩn HC/NT';
      const targetDept = scopedDeptId
        ? await prisma.department.findUnique({ where: { id: scopedDeptId }, select: { id: true, code: true, name: true } })
        : null;
      await createHrNotification({
        category: 'WORK_SHIFT',
        eventType: 'WORK_SHIFT_BULK_FILLED',
        referenceType: 'Department',
        referenceId: targetDept?.id ?? req.user!.id,
        departmentId: targetDept?.id ?? null,
        departmentCode: targetDept?.code ?? 'ALL',
        actorId: req.user!.id,
        actorName: actorLabel,
        employeeName: targetDept ? `${targetDept.name} (${touchedEmpIds.size} NV)` : `Toàn công ty (${touchedEmpIds.size} NV)`,
        employeeCode: null,
        workDate: startDateObj,
        shiftCode: body.mode === 'COPY_PREVIOUS_WEEK' ? 'COPY' : 'HC/NT',
        oldShiftCode: null,
        title: `${targetDept?.code ?? 'ALL'}: ${actorLabel} đã ${modeLabel} Tuần ${String(body.weekNumber).padStart(2, '0')} (${touchedEmpIds.size} NV)`,
        message: `Đã cập nhật ${rowsToCreate.length} ô lịch từ ${week.startDate} đến ${week.endDate}.`,
      });
      emitBdScheduleRangeAfterMutation({
        employeeIds: Array.from(touchedEmpIds),
        startDate: week.startDate,
        endDate: week.endDate,
      });
    }

    res.json({ success: true, data: { affected: rowsToCreate.length } });
  })
);

router.post(
  '/row-fill',
  requirePermission('schedules.edit'),
  asyncHandler(async (req, res) => {
    const body = rowFillSchema.parse(req.body);
    const today = getTodayVN();

    const week = getWeekByNumber(body.weekNumber, body.year);
    if (!week) throw Errors.validation('Tuần không hợp lệ.');

    const employee = await prisma.employee.findUnique({
      where: { id: body.employeeId },
      include: { department: { include: { shiftRules: true } } },
    });
    if (!employee) throw Errors.notFound('Không tìm thấy nhân sự.');

    if (
      employee.departmentId !== req.user!.departmentId &&
      !hasPermission(req.user, 'schedules.edit_all_depts')
    ) {
      throw Errors.forbiddenDepartment('Bạn không có quyền sửa lịch của bộ phận khác.');
    }

    await assertDeptWeekEditable({
      req,
      userRole: req.user!.role,
      departmentId: employee.departmentId,
      week,
      todayYMD: today,
    });

    const isPrivileged = hasPermission(req.user, 'schedules.edit_all_depts');
    let canonicalWorkCode = body.workShiftCode || 'HC';

    if (body.mode === 'FILL_SHIFT_PATTERN' && canonicalWorkCode.toUpperCase() === 'NBG') {
      throw Errors.validation(
        'Mã nghỉ bù giờ (NBG) không hỗ trợ điền mẫu cả tuần vì cần nhập số giờ nghỉ bù riêng.'
      );
    }

    if (!isPrivileged && body.mode === 'FILL_SHIFT_PATTERN') {
      const matched = findMatchingDeptRule(employee.department.shiftRules, canonicalWorkCode);
      if (!matched) {
        throw Errors.validation(
          `Ký hiệu "${canonicalWorkCode}" không thuộc danh mục ca chuẩn của ${employee.department.code}.`
        );
      }
      canonicalWorkCode = matched.shiftCode;
    }

    const startDateObj = parseYMD(week.startDate);
    const endDateObj = parseYMD(week.endDate);
    const pastWeekEdit = isPastWeek(week, today);

    if (body.mode === 'CLEAR_ROW') {
      const deleted = await prisma.$transaction(async (tx) => {
        const del = await tx.dailySchedule.deleteMany({
          where: {
            employeeId: employee.id,
            workDate: { gte: startDateObj, lte: endDateObj },
          },
        });
        await cancelActiveLeaveRequestsForCells(
          tx,
          week.days
            .filter((d) => d.inTargetYear)
            .map((d) => ({
              employeeId: employee.id,
              workDate: parseYMD(d.date),
              newShiftCode: null,
            })),
          {
            cancelledById: req.user!.id,
            notePrefix: `Tự động hủy do xóa lịch Tuần ${body.weekNumber}`,
          }
        );
        if (del.count > 0) {
          await tx.scheduleAuditLog.create({
            data: {
              employeeId: employee.id,
              year: body.year,
              weekNumber: body.weekNumber,
              action: 'ROW_FILL',
              isPastWeekEdit: pastWeekEdit,
              summary: `Xóa lịch Tuần ${body.weekNumber} của nhân sự`,
              changedById: req.user!.id,
            },
          });
        }
        return del;
      });
      return res.json({ success: true, data: { affected: deleted.count } });
    }

    const prevMap = new Map<number, string>();
    if (body.mode === 'COPY_PREVIOUS_WEEK') {
      const prevWeek = getWeekByNumber(body.weekNumber - 1, body.year);
      if (!prevWeek) throw Errors.validation('Không có tuần liền trước để sao chép.');
      const prevRows = await prisma.dailySchedule.findMany({
        where: {
          employeeId: employee.id,
          workDate: { gte: parseYMD(prevWeek.startDate), lte: parseYMD(prevWeek.endDate) },
        },
      });
      for (const r of prevRows) {
        const ymd = formatYMD(r.workDate);
        const dayObj = prevWeek.days.find((d) => d.date === ymd);
        if (dayObj) prevMap.set(dayObj.dayOfWeek, r.shiftCode);
      }
    }

    const deptRules: ShiftRuleInput[] = employee.department.shiftRules.map((r) => ({
      shiftCode: r.shiftCode,
      category: r.category,
      countsAsWork: r.countsAsWork,
      workDaysWeight: Number(r.workDaysWeight),
      countsAsLunch: r.countsAsLunch,
      countsAsDinner: r.countsAsDinner,
      description: r.description,
    }));

    const rowsToCreate: Prisma.DailyScheduleCreateManyInput[] = [];
    let rowWeeklyOffWeight = 0;
    for (const day of week.days) {
      if (!day.inTargetYear) continue;
      const targetCode =
        body.mode === 'COPY_PREVIOUS_WEEK'
          ? prevMap.get(day.dayOfWeek) ?? ''
          : day.dayOfWeek === body.offDayOfWeek
            ? 'NT'
            : canonicalWorkCode;

      if (!targetCode) continue;
      if (body.mode === 'COPY_PREVIOUS_WEEK' && requiresLeaveApprovalCode(targetCode)) continue;
      if (targetCode.toUpperCase() === 'NBG') continue;
      const offW = getWeeklyOffWeight(targetCode);
      if (offW > 0) {
        if (rowWeeklyOffWeight + offW > 1.0) continue;
        rowWeeklyOffWeight += offW;
      }

      const ev = evaluateShift({
        departmentCode: employee.department.code,
        rawShiftCode: targetCode,
        departmentRules: deptRules,
        includeInLunch: employee.includeInLunch,
        includeInDinner: employee.includeInDinner,
      });

      rowsToCreate.push({
        employeeId: employee.id,
        workDate: parseYMD(day.date),
        shiftCode: ev.normalizedCode,
        isWorking: ev.isWorking,
        workUnits: ev.workUnits,
        hasLunch: ev.hasLunch,
        hasDinner: ev.hasDinner,
        isManualMealOverride: false,
        updatedById: req.user!.id,
      });
    }

    await prisma.$transaction(async (tx) => {
      await tx.dailySchedule.deleteMany({
        where: {
          employeeId: employee.id,
          workDate: { gte: startDateObj, lte: endDateObj },
        },
      });
      await cancelActiveLeaveRequestsForCells(
        tx,
        week.days
          .filter((d) => d.inTargetYear)
          .map((d) => {
            const match = rowsToCreate.find((r) => formatYMD(r.workDate as Date) === d.date);
            return {
              employeeId: employee.id,
              workDate: parseYMD(d.date),
              newShiftCode: match?.shiftCode ?? null,
            };
          }),
        {
          cancelledById: req.user!.id,
          skipLeaveShiftMatch: true,
          notePrefix: `Tự động hủy do điền lại lịch Tuần ${body.weekNumber}`,
        }
      );
      if (rowsToCreate.length > 0) {
        await tx.dailySchedule.createMany({ data: rowsToCreate, skipDuplicates: true });
        await tx.scheduleAuditLog.create({
          data: {
            employeeId: employee.id,
            year: body.year,
            weekNumber: body.weekNumber,
            action: 'ROW_FILL',
            newShiftCode: body.mode === 'FILL_SHIFT_PATTERN' ? canonicalWorkCode : null,
            isPastWeekEdit: pastWeekEdit,
            summary:
              body.mode === 'COPY_PREVIOUS_WEEK'
                ? `Copy tuần trước cho nhân sự (Tuần ${body.weekNumber})`
                : `Điền nhanh ca ${canonicalWorkCode} / CN NT (Tuần ${body.weekNumber})`,
            changedById: req.user!.id,
          },
        });
      }
    });

    if (rowsToCreate.length > 0) {
      const actorLabel = req.user!.nickname || req.user!.fullName;
      const modeDesc =
        body.mode === 'COPY_PREVIOUS_WEEK'
          ? 'sao chép tuần trước'
          : `điền nhanh ca ${canonicalWorkCode}`;
      await createHrNotification({
        category: 'WORK_SHIFT',
        eventType: 'WORK_SHIFT_ROW_FILLED',
        referenceType: 'DailySchedule',
        referenceId: employee.id,
        departmentId: employee.departmentId,
        departmentCode: employee.department.code,
        actorId: req.user!.id,
        actorName: actorLabel,
        employeeName: employee.fullName,
        employeeCode: employee.employeeCode,
        workDate: startDateObj,
        shiftCode: body.mode === 'FILL_SHIFT_PATTERN' ? canonicalWorkCode : 'COPY',
        oldShiftCode: null,
        title: `${employee.department.code}: ${actorLabel} đã ${modeDesc} Tuần ${String(body.weekNumber).padStart(2, '0')} cho ${employee.fullName}`,
        message: `Đã cập nhật ${rowsToCreate.length} ngày từ ${week.startDate} đến ${week.endDate}.`,
      });
      if (employee.department.code === getBotBdDepartmentCode()) {
        emitBdScheduleRangeAfterMutation({
          employeeIds: [employee.id],
          startDate: week.startDate,
          endDate: week.endDate,
        });
      }
    }

    res.json({ success: true, data: { affected: rowsToCreate.length } });
  })
);

const batchCellsSchema = z.object({
  items: z
    .array(
      z.object({
        employeeId: z.string().uuid(),
        workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày không đúng định dạng YYYY-MM-DD'),
      })
    )
    .min(1, 'Vui lòng chọn ít nhất 1 ô.')
    .max(350, 'Tối đa 350 ô mỗi lần cập nhật hàng loạt.'),
  shiftCode: z.string().max(40).default(''),
  cellNote: z.string().max(255).nullable().optional(),
});

router.post(
  '/batch-cells',
  requirePermission('schedules.edit'),
  asyncHandler(async (req, res) => {
    const body = batchCellsSchema.parse(req.body);
    const today = getTodayVN();
    const canEditAllDepts = hasPermission(req.user, 'schedules.edit_all_depts');
    const canEditPastWeek = userCanEditPastWeek(req);
    const trimmedCode = body.shiftCode.trim();
    const normalizedNote =
      body.cellNote !== undefined
        ? body.cellNote?.trim()
          ? body.cellNote.trim().slice(0, 255)
          : null
        : undefined;

    if (trimmedCode && trimmedCode.toUpperCase() === 'NBG') {
      throw Errors.validation(
        'Mã nghỉ bù giờ (NBG) không hỗ trợ sửa hàng loạt vì cần nhập số giờ nghỉ bù riêng cho từng nhân sự.'
      );
    }

    // Deduplicate target cells
    const uniqueMap = new Map<string, { employeeId: string; workDate: string }>();
    for (const item of body.items) {
      uniqueMap.set(`${item.employeeId}_${item.workDate}`, item);
    }
    const items = Array.from(uniqueMap.values());
    const employeeIds = Array.from(new Set(items.map((i) => i.employeeId)));

    const employees = await prisma.employee.findMany({
      where: { id: { in: employeeIds } },
      include: { department: { include: { shiftRules: true } } },
    });
    const empMap = new Map(employees.map((e) => [e.id, e]));

    // Resolve weeks and cache department locks
    const weekCache = new Map<string, ReturnType<typeof getWeekByDate>>();
    const getCachedWeek = (ymd: string) => {
      if (!weekCache.has(ymd)) {
        const y = Number(ymd.slice(0, 4)) || 2027;
        weekCache.set(ymd, getWeekByDate(ymd, y));
      }
      return weekCache.get(ymd)!;
    };

    const lockCache = new Map<string, boolean>();
    const canEditDeptWeek = async (deptId: string, week: NonNullable<ReturnType<typeof getWeekByDate>>) => {
      if (canEditPastWeek) return true;
      const cacheKey = `${week.year}_${week.weekNumber}_${deptId}`;
      if (lockCache.has(cacheKey)) return lockCache.get(cacheKey)!;
      const lockRecord = await prisma.weekDepartmentLock.findUnique({
        where: {
          uq_year_week_dept_lock: {
            year: week.year,
            weekNumber: week.weekNumber,
            departmentId: deptId,
          },
        },
      });
      const resolved = resolveDepartmentWeekLock({
        week,
        todayYMD: today,
        role: req.user!.role,
        lockRecord,
        canEditPastWeek,
      });
      lockCache.set(cacheKey, resolved.canEdit);
      return resolved.canEdit;
    };

    // Preload existing schedules in the date range for NT guard and note preservation
    const allDates = items.map((i) => i.workDate).sort();
    const minDate = parseYMD(allDates[0]);
    const maxDate = parseYMD(allDates[allDates.length - 1]);
    // Extend range by +/- 6 days so weekly-off (NT) check covers full weeks
    const extMin = new Date(minDate.getTime() - 6 * 86400000);
    const extMax = new Date(maxDate.getTime() + 6 * 86400000);

    const existingRows = await prisma.dailySchedule.findMany({
      where: {
        employeeId: { in: employeeIds },
        workDate: { gte: extMin, lte: extMax },
      },
      select: { employeeId: true, workDate: true, shiftCode: true, cellNote: true },
    });

    const existingByKey = new Map<string, { shiftCode: string; cellNote: string | null }>();
    const weeklyOffWeightsByEmpWeek = new Map<string, Map<string, number>>();
    for (const row of existingRows) {
      const ymd = formatYMD(row.workDate);
      existingByKey.set(`${row.employeeId}_${ymd}`, {
        shiftCode: row.shiftCode,
        cellNote: row.cellNote,
      });
      const offW = getWeeklyOffWeight(row.shiftCode);
      if (offW > 0) {
        const w = getCachedWeek(ymd);
        if (w) {
          const wkKey = `${row.employeeId}_${w.year}_${w.weekNumber}`;
          if (!weeklyOffWeightsByEmpWeek.has(wkKey)) weeklyOffWeightsByEmpWeek.set(wkKey, new Map());
          weeklyOffWeightsByEmpWeek.get(wkKey)!.set(ymd, offW);
        }
      }
    }

    const toDeletePairs: Array<{ employeeId: string; workDate: Date }> = [];
    const toInsertRows: Prisma.DailyScheduleCreateManyInput[] = [];
    const leaveRequestsToCreate: Prisma.LeaveRequestCreateManyInput[] = [];
    const auditLogs: Prisma.ScheduleAuditLogCreateManyInput[] = [];
    const batchNow = new Date();
    const isApprovalLeaveBatch = Boolean(
      trimmedCode && requiresLeaveApprovalCode(trimmedCode) && trimmedCode.toUpperCase() !== 'NBG'
    );
    const skippedReasons: string[] = [];
    let skippedCount = 0;
    const touchedEmpIds = new Set<string>();
    const touchedDeptCodes = new Set<string>();
    const touchedDeptIds = new Set<string>();
    let sampleWeek: NonNullable<ReturnType<typeof getWeekByDate>> | null = null;
    const targetWeeklyOffWeight = trimmedCode ? getWeeklyOffWeight(trimmedCode) : 0;
    const isTargetWeeklyOff = targetWeeklyOffWeight > 0;

    for (const item of items) {
      const emp = empMap.get(item.employeeId);
      if (!emp) {
        skippedCount++;
        if (skippedReasons.length < 10) skippedReasons.push('Không tìm thấy nhân sự.');
        continue;
      }
      if (emp.departmentId !== req.user!.departmentId && !canEditAllDepts) {
        skippedCount++;
        if (skippedReasons.length < 10) {
          skippedReasons.push(`${emp.fullName}: không có quyền sửa bộ phận ${emp.department.code}.`);
        }
        continue;
      }
      const week = getCachedWeek(item.workDate);
      if (!week) {
        skippedCount++;
        continue;
      }
      const editable = await canEditDeptWeek(emp.departmentId, week);
      if (!editable) {
        skippedCount++;
        if (skippedReasons.length < 10) {
          skippedReasons.push(
            `${emp.fullName} (${item.workDate}): Tuần ${week.weekNumber} đã khóa từ Thứ 3 tuần sau.`
          );
        }
        continue;
      }

      const key = `${emp.id}_${item.workDate}`;
      const existing = existingByKey.get(key);
      const workDateObj = parseYMD(item.workDate);
      const pastWeekEdit = isPastWeek(week, today);

      if (!trimmedCode) {
        if (existing) {
          toDeletePairs.push({ employeeId: emp.id, workDate: workDateObj });
          const wkKey = `${emp.id}_${week.year}_${week.weekNumber}`;
          weeklyOffWeightsByEmpWeek.get(wkKey)?.delete(item.workDate);
          touchedEmpIds.add(emp.id);
          touchedDeptCodes.add(emp.department.code);
          touchedDeptIds.add(emp.departmentId);
          sampleWeek = sampleWeek ?? week;
          auditLogs.push({
            employeeId: emp.id,
            workDate: workDateObj,
            year: week.year,
            weekNumber: week.weekNumber,
            action: 'CELL_DELETE',
            oldShiftCode: existing.shiftCode,
            newShiftCode: null,
            isPastWeekEdit: pastWeekEdit,
            summary: 'Xóa ca hàng loạt',
            changedById: req.user!.id,
          });
        }
        continue;
      }

      // Check shift rule for non-privileged managers
      let effectiveCode = trimmedCode;
      if (!canEditAllDepts) {
        const matched = findMatchingDeptRule(emp.department.shiftRules, trimmedCode);
        if (!matched) {
          skippedCount++;
          if (skippedReasons.length < 10) {
            skippedReasons.push(
              `${emp.fullName}: ký hiệu "${trimmedCode}" không thuộc danh mục chuẩn ${emp.department.code}.`
            );
          }
          continue;
        }
        effectiveCode = matched.shiftCode;
      }

      // Enforce max 1.0 weekly off (NT=1.0, 1/2 NT=0.5) per employee per week
      const wkKey = `${emp.id}_${week.year}_${week.weekNumber}`;
      const ntMap = weeklyOffWeightsByEmpWeek.get(wkKey) ?? new Map<string, number>();
      if (isTargetWeeklyOff) {
        let otherWeight = 0;
        let firstConflictDate: string | null = null;
        for (const [dt, w] of ntMap.entries()) {
          if (dt === item.workDate) continue;
          otherWeight += w;
          if (!firstConflictDate) firstConflictDate = dt;
        }
        if (otherWeight + targetWeeklyOffWeight > 1.0) {
          skippedCount++;
          if (skippedReasons.length < 10) {
            skippedReasons.push(
              `${emp.fullName} (${item.workDate}): vượt quá 1 ngày NT trong Tuần ${week.weekNumber} (đã có vào ${firstConflictDate}).`
            );
          }
          continue;
        }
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
      const ev = evaluateShift({
        departmentCode: emp.department.code,
        rawShiftCode: effectiveCode,
        departmentRules: deptRules,
        includeInLunch: emp.includeInLunch,
        includeInDinner: emp.includeInDinner,
      });

      if (existing) {
        toDeletePairs.push({ employeeId: emp.id, workDate: workDateObj });
      }
      if (isTargetWeeklyOff) {
        ntMap.set(item.workDate, targetWeeklyOffWeight);
        weeklyOffWeightsByEmpWeek.set(wkKey, ntMap);
      } else {
        ntMap.delete(item.workDate);
      }

      toInsertRows.push({
        employeeId: emp.id,
        workDate: workDateObj,
        shiftCode: ev.normalizedCode,
        isWorking: ev.isWorking,
        workUnits: ev.workUnits,
        hasLunch: ev.hasLunch,
        hasDinner: ev.hasDinner,
        isManualMealOverride: false,
        cellNote: normalizedNote !== undefined ? normalizedNote : (existing?.cellNote ?? null),
        updatedById: req.user!.id,
      });

      if (isApprovalLeaveBatch && requiresLeaveApprovalCode(ev.normalizedCode)) {
        leaveRequestsToCreate.push({
          employeeId: emp.id,
          departmentId: emp.departmentId,
          workDate: workDateObj,
          year: week.year,
          weekNumber: week.weekNumber,
          requestedShiftCode: ev.normalizedCode,
          previousShiftCode: existing?.shiftCode ?? null,
          reason:
            (normalizedNote !== undefined ? normalizedNote : existing?.cellNote) ||
            'Ghi nhận hàng loạt trên lịch làm việc',
          status: 'APPROVED',
          requestedById: req.user!.id,
          deptReviewedById: req.user!.id,
          deptReviewedAt: batchNow,
          deptReviewNote: 'Tự động duyệt hàng loạt trên lịch làm việc',
          hrReviewedById: req.user!.id,
          hrReviewedAt: batchNow,
          hrReviewNote: 'Tự động duyệt hàng loạt trên lịch làm việc',
        });
      }

      touchedEmpIds.add(emp.id);
      touchedDeptCodes.add(emp.department.code);
      touchedDeptIds.add(emp.departmentId);
      sampleWeek = sampleWeek ?? week;

      auditLogs.push({
        employeeId: emp.id,
        workDate: workDateObj,
        year: week.year,
        weekNumber: week.weekNumber,
        action: 'CELL_UPDATE',
        oldShiftCode: existing?.shiftCode ?? null,
        newShiftCode: ev.normalizedCode,
        newHasLunch: ev.hasLunch,
        newHasDinner: ev.hasDinner,
        isPastWeekEdit: pastWeekEdit,
        summary: `Sửa hàng loạt → ${ev.normalizedCode}`,
        changedById: req.user!.id,
      });
    }

    const updatedCount = trimmedCode ? toInsertRows.length : toDeletePairs.length;

    let cancelledLeaveCount = 0;
    if (toDeletePairs.length > 0 || toInsertRows.length > 0) {
      cancelledLeaveCount = await prisma.$transaction(async (tx) => {
        // Delete replaced/cleared cells in chunks
        for (const chunk of chunkArray(toDeletePairs, 100)) {
          await tx.dailySchedule.deleteMany({
            where: { OR: chunk },
          });
        }
        for (const chunk of chunkArray(toInsertRows, 250)) {
          await tx.dailySchedule.createMany({ data: chunk, skipDuplicates: true });
        }
        for (const chunk of chunkArray(auditLogs, 250)) {
          await tx.scheduleAuditLog.createMany({ data: chunk });
        }
        const cancelTargets = trimmedCode
          ? toInsertRows.map((r) => ({
              employeeId: r.employeeId,
              workDate: r.workDate as Date,
              newShiftCode: r.shiftCode,
            }))
          : toDeletePairs.map((p) => ({
              employeeId: p.employeeId,
              workDate: p.workDate,
              newShiftCode: null,
            }));
        const cancelled = await cancelActiveLeaveRequestsForCells(tx, cancelTargets, {
          cancelledById: req.user!.id,
          skipLeaveShiftMatch: Boolean(trimmedCode && !isApprovalLeaveBatch),
          notePrefix: trimmedCode
            ? `Tự động hủy do sửa hàng loạt sang ${trimmedCode}`
            : 'Tự động hủy do xóa ca hàng loạt',
        });
        for (const chunk of chunkArray(leaveRequestsToCreate, 250)) {
          await tx.leaveRequest.createMany({ data: chunk });
        }
        return cancelled.length;
      });

      const actorLabel = req.user!.nickname || req.user!.fullName;
      const singleDeptId = touchedDeptIds.size === 1 ? Array.from(touchedDeptIds)[0] : null;
      const deptCodeLabel =
        touchedDeptCodes.size === 1 ? Array.from(touchedDeptCodes)[0] : 'ALL';
      const isLeaveBatch = Boolean(
        trimmedCode && (isTargetWeeklyOff || requiresLeaveApprovalCode(trimmedCode))
      );

      await recordSystemLog({
        req,
        module: 'SCHEDULES',
        action: 'BATCH_CELLS_UPDATE',
        severity: 'INFO',
        targetType: 'WeekSchedule',
        targetId: sampleWeek ? `${sampleWeek.year}-W${sampleWeek.weekNumber}` : 'BATCH',
        targetLabel: `Sửa hàng loạt ${updatedCount} ô`,
        summary: `${actorLabel} sửa hàng loạt ${updatedCount} ô (${touchedEmpIds.size} NV) → ${trimmedCode || 'Xóa ca'}`,
      });

      await createHrNotification({
        category: isLeaveBatch ? 'LEAVE' : 'WORK_SHIFT',
        eventType: isLeaveBatch ? 'SCHEDULE_LEAVE_SELECTED' : 'WORK_SHIFT_BATCH_UPDATED',
        referenceType: singleDeptId ? 'Department' : 'DailySchedule',
        referenceId: singleDeptId ?? req.user!.id,
        departmentId: singleDeptId,
        departmentCode: deptCodeLabel,
        actorId: req.user!.id,
        actorName: actorLabel,
        employeeName: `${touchedEmpIds.size} nhân sự (${updatedCount} ô)`,
        employeeCode: null,
        workDate: minDate,
        shiftCode: trimmedCode || null,
        oldShiftCode: null,
        title: `${deptCodeLabel}: ${actorLabel} sửa hàng loạt ${updatedCount} ô → ${trimmedCode || 'Xóa ca'}`,
        message: `${sampleWeek ? `Tuần ${String(sampleWeek.weekNumber).padStart(2, '0')} · ` : ''}Đã cập nhật ${updatedCount} ô (${touchedEmpIds.size} NV)${skippedCount > 0 ? `, bỏ qua ${skippedCount} ô` : ''}.`,
      });
      emitBdScheduleRangeAfterMutation({
        employeeIds: Array.from(touchedEmpIds),
        startDate: formatYMD(minDate),
        endDate: formatYMD(maxDate),
        cleared: !trimmedCode,
      });
    }

    res.json({
      success: true,
      data: {
        updatedCount,
        skippedCount,
        skippedReasons,
        cancelledLeaveCount,
      },
    });
  })
);

export const schedulesRouter = router;
