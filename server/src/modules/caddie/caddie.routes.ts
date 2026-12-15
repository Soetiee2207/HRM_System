import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/db';
import { authenticate } from '../../middlewares/auth.middleware';
import { env } from '../../config/env';
import { requireRoles } from '../../middlewares/rbac.middleware';
import { asyncHandler } from '../../utils/asyncHandler';
import { Errors } from '../../utils/errors';
import {
  calculateEmployeeLeaveLedger,
  getAvailableLeaveAsOfDate,
  getContractDateYMD,
} from '../../utils/leaveBalance.util';
import { normalizeShiftCode } from '../../utils/shiftFormula.util';
import { assertMaxOneWeeklyOffPerWeek } from '../../utils/weeklyOffGuard.util';
import { resolveDepartmentWeekLock } from '../../utils/weekLock.util';
import { formatYMD, getActiveWeekNumber, getTodayVN, getWeekByDate, parseYMD } from '../../utils/week2027.util';
import { getDamVacWeather } from '../dashboard/dashboard.routes';

const router = Router();
router.use((_req, _res, next) => {
  if (env.ENABLE_CADDIE_PORTAL !== 'true') {
    return next(Errors.forbiddenRole('Cổng Caddie đang tạm đóng.'));
  }
  return next();
});
router.use(authenticate, requireRoles('CADDIE'));

const CADDIE_ALLOWED_LEAVE_CODES = new Set(['NP', '1/2P', 'NT', 'NKL', 'NỐ', 'NCỐ', 'NBT', 'NBG']);

const createCaddieLeaveSchema = z.object({
  workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày nghỉ phải đúng định dạng YYYY-MM-DD.'),
  requestedShiftCode: z.string().min(1, 'Vui lòng chọn loại nghỉ.').max(20),
  reason: z.string().trim().min(3, 'Vui lòng nhập lý do nghỉ (tối thiểu 3 ký tự).').max(500),
  autoConvertToUnpaid: z.boolean().optional().default(false),
});

function pad2(n: number) {
  return String(n).padStart(2, '0');
}

async function computeCaddieLeaveBalance(employeeId: string, year: number, asOfDateYMD: string) {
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
  if (!emp) throw Errors.notFound('Không tìm thấy hồ sơ Caddie.');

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

  const snapshot = getAvailableLeaveAsOfDate(calc, asOfDateYMD);
  return { emp, calc, snapshot };
}

router.get(
  '/overview',
  asyncHandler(async (req, res) => {
    const employeeId = req.user!.employeeId;
    if (!employeeId) throw Errors.forbiddenRole('Tài khoản chưa liên kết với hồ sơ Caddie.');

    const todayYMD = getTodayVN();
    const year = Number(req.query.year) || 2027;
    const asOfDateYMD = todayYMD.startsWith(`${year}-`) ? todayYMD : `${year}-12-31`;

    const [{ emp, calc, snapshot }, todaySchedule, todayPending, pendingRequestsCount, weather] =
      await Promise.all([
        computeCaddieLeaveBalance(employeeId, year, asOfDateYMD),
        prisma.dailySchedule.findUnique({
          where: { uq_employee_work_date: { employeeId, workDate: parseYMD(todayYMD) } },
        }),
        prisma.leaveRequest.findFirst({
          where: {
            employeeId,
            workDate: parseYMD(todayYMD),
            status: { in: ['PENDING_DEPT_MANAGER', 'PENDING_HR'] },
          },
        }),
        prisma.leaveRequest.count({
          where: {
            employeeId,
            status: { in: ['PENDING_DEPT_MANAGER', 'PENDING_HR'] },
          },
        }),
        getDamVacWeather(),
      ]);

    res.json({
      success: true,
      data: {
        profile: {
          employeeId: emp.id,
          employeeCode: emp.employeeCode,
          caddieNumber: emp.caddieNumber,
          fullName: emp.fullName,
          employmentType: emp.employmentType,
          departmentCode: emp.department.code,
          contractDate: emp.contractDate ? formatYMD(emp.contractDate) : null,
        },
        today: {
          date: todayYMD,
          weekNumber: getActiveWeekNumber(todayYMD, Number(todayYMD.slice(0, 4)) || 2027),
          shiftCode: todaySchedule?.shiftCode ?? null,
          isWorking: todaySchedule ? todaySchedule.isWorking : null,
          cellNote: todaySchedule?.cellNote ?? null,
          pendingRequest: todayPending
            ? {
                id: todayPending.id,
                requestedShiftCode: todayPending.requestedShiftCode,
                status: todayPending.status,
                reason: todayPending.reason,
              }
            : null,
        },
        leaveBalance: {
          year,
          availableNow: snapshot.availableNow,
          fullYearRemaining: snapshot.fullYearRemaining,
          remCarryOver: snapshot.remCarryOver,
          carryOverExpiryDate: calc.carryOverExpiryDateYMD,
          remSeniority: snapshot.remSeniority,
          remAccruedAnnual: snapshot.remAccruedAnnual,
          usedTotalYtd: calc.ytdTotals.TN,
          totalEntitlement: calc.totalEntitlement,
          isOutOfLeave: snapshot.availableNow <= 0,
        },
        pendingRequestsCount,
        weather,
      },
    });
  })
);

router.get(
  '/schedule',
  asyncHandler(async (req, res) => {
    const employeeId = req.user!.employeeId;
    if (!employeeId) throw Errors.forbiddenRole('Tài khoản chưa liên kết với hồ sơ Caddie.');

    const todayYMD = getTodayVN();
    const year = Number(req.query.year) || 2027;
    const defaultMonth = todayYMD.startsWith(`${year}-`) ? Number(todayYMD.slice(5, 7)) : 1;
    const month = Math.min(12, Math.max(1, Number(req.query.month) || defaultMonth));
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const startObj = parseYMD(`${year}-${pad2(month)}-01`);
    const endObj = parseYMD(`${year}-${pad2(month)}-${pad2(daysInMonth)}`);

    const [schedules, requests] = await Promise.all([
      prisma.dailySchedule.findMany({
        where: { employeeId, workDate: { gte: startObj, lte: endObj } },
        orderBy: { workDate: 'asc' },
      }),
      prisma.leaveRequest.findMany({
        where: {
          employeeId,
          workDate: { gte: startObj, lte: endObj },
          status: { in: ['PENDING_DEPT_MANAGER', 'PENDING_HR'] },
        },
      }),
    ]);

    const scheduleByDate = new Map(schedules.map((s) => [formatYMD(s.workDate), s]));
    const pendingByDate = new Map(requests.map((r) => [formatYMD(r.workDate), r]));

    const days = Array.from({ length: daysInMonth }, (_, i) => {
      const ymd = `${year}-${pad2(month)}-${pad2(i + 1)}`;
      const s = scheduleByDate.get(ymd);
      const p = pendingByDate.get(ymd);
      return {
        date: ymd,
        day: i + 1,
        shiftCode: s?.shiftCode ?? null,
        isWorking: s ? s.isWorking : null,
        cellNote: s?.cellNote ?? null,
        pendingRequest: p
          ? {
              id: p.id,
              requestedShiftCode: p.requestedShiftCode,
              status: p.status,
              reason: p.reason,
            }
          : null,
      };
    });

    res.json({
      success: true,
      data: {
        year,
        month,
        daysInMonth,
        today: todayYMD,
        days,
      },
    });
  })
);

router.get(
  '/leave-requests',
  asyncHandler(async (req, res) => {
    const employeeId = req.user!.employeeId;
    if (!employeeId) throw Errors.forbiddenRole('Tài khoản chưa liên kết với hồ sơ Caddie.');

    const items = await prisma.leaveRequest.findMany({
      where: { employeeId },
      include: {
        deptReviewedBy: { select: { fullName: true } },
        hrReviewedBy: { select: { fullName: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    res.json({
      success: true,
      data: items.map((r) => ({
        id: r.id,
        workDate: formatYMD(r.workDate),
        year: r.year,
        weekNumber: r.weekNumber,
        requestedShiftCode: r.requestedShiftCode,
        reason: r.reason,
        status: r.status,
        deptReviewNote: r.deptReviewNote,
        hrReviewNote: r.hrReviewNote,
        deptReviewedByName: r.deptReviewedBy?.fullName ?? null,
        hrReviewedByName: r.hrReviewedBy?.fullName ?? null,
        createdAt: r.createdAt.toISOString(),
      })),
    });
  })
);

router.post(
  '/leave-requests',
  asyncHandler(async (req, res) => {
    const employeeId = req.user!.employeeId;
    if (!employeeId) throw Errors.forbiddenRole('Tài khoản chưa liên kết với hồ sơ Caddie.');

    const body = createCaddieLeaveSchema.parse(req.body);
    const today = getTodayVN();
    const targetYear = Number(body.workDate.slice(0, 4)) || 2027;
    const week = getWeekByDate(body.workDate, targetYear);
    if (!week) {
      throw Errors.validation(`Ngày xin nghỉ nằm ngoài phạm vi lịch năm ${targetYear}.`);
    }

    const emp = await prisma.employee.findUnique({ where: { id: employeeId } });
    if (!emp || emp.status !== 'ACTIVE') {
      throw Errors.notFound('Không tìm thấy hồ sơ nhân sự đang hoạt động.');
    }

    const lockRecord = await prisma.weekDepartmentLock.findUnique({
      where: {
        uq_year_week_dept_lock: {
          year: week.year,
          weekNumber: week.weekNumber,
          departmentId: emp.departmentId,
        },
      },
    });
    const lockResolved = resolveDepartmentWeekLock({
      week,
      todayYMD: today,
      role: 'DEPARTMENT_MANAGER',
      lockRecord,
    });
    if (!lockResolved.canEdit) {
      throw Errors.weekLocked(
        `Tuần ${week.weekNumber} đã khóa hoặc đã kết thúc, không thể gửi đơn xin nghỉ cho tuần này.`
      );
    }

    let shiftCode = normalizeShiftCode(body.requestedShiftCode).toUpperCase();
    if (!CADDIE_ALLOWED_LEAVE_CODES.has(shiftCode)) {
      throw Errors.validation('Loại nghỉ không hợp lệ.');
    }

    const workDateObj = parseYMD(body.workDate);
    const existingPending = await prisma.leaveRequest.findFirst({
      where: {
        employeeId,
        workDate: workDateObj,
        status: { in: ['PENDING_DEPT_MANAGER', 'PENDING_HR'] },
      },
    });
    if (existingPending) {
      throw Errors.conflict(
        `Bạn đã có đơn nghỉ "${existingPending.requestedShiftCode}" đang chờ duyệt ngày ${body.workDate}.`
      );
    }

    if (shiftCode === 'NT') {
      await assertMaxOneWeeklyOffPerWeek({
        db: prisma,
        employeeId,
        workDateYMD: body.workDate,
        shiftCode: 'NT',
        year: week.year,
      });
    }

    let finalReason = body.reason.trim();
    let convertedToUnpaid = false;

    if (shiftCode === 'NP' || shiftCode === '1/2P') {
      const requestedDays = shiftCode === 'NP' ? 1 : 0.5;
      const { snapshot } = await computeCaddieLeaveBalance(employeeId, targetYear, body.workDate);

      if (snapshot.availableNow < requestedDays) {
        if (body.autoConvertToUnpaid) {
          shiftCode = 'NKL';
          convertedToUnpaid = true;
          finalReason = `${finalReason} [Hết phép tháng (còn ${snapshot.availableNow} ngày) -> Tự chuyển NKL]`.slice(
            0,
            500
          );
        } else {
          throw Errors.validation(
            `Bạn chỉ còn ${snapshot.availableNow} ngày phép khả dụng trong tháng này (không đủ ${requestedDays} ngày). Vui lòng xác nhận chuyển sang Nghỉ không lương (NKL).`,
            { code: 'OUT_OF_ANNUAL_LEAVE', availableNow: snapshot.availableNow }
          );
        }
      }
    }

    const existingSchedule = await prisma.dailySchedule.findUnique({
      where: { uq_employee_work_date: { employeeId, workDate: workDateObj } },
    });

    const created = await prisma.leaveRequest.create({
      data: {
        employeeId,
        departmentId: emp.departmentId,
        workDate: workDateObj,
        year: week.year,
        weekNumber: week.weekNumber,
        requestedShiftCode: shiftCode,
        previousShiftCode: existingSchedule?.shiftCode ?? null,
        reason: finalReason,
        status: 'PENDING_DEPT_MANAGER',
        requestedById: req.user!.id,
      },
    });

    res.status(201).json({
      success: true,
      data: {
        id: created.id,
        workDate: formatYMD(created.workDate),
        requestedShiftCode: created.requestedShiftCode,
        status: created.status,
        convertedToUnpaid,
        reason: created.reason,
      },
    });
  })
);

router.patch(
  '/leave-requests/:id/cancel',
  asyncHandler(async (req, res) => {
    const employeeId = req.user!.employeeId;
    const id = String(req.params.id);
    const existing = await prisma.leaveRequest.findUnique({ where: { id } });
    if (!existing || existing.employeeId !== employeeId) {
      throw Errors.notFound('Không tìm thấy đơn xin nghỉ của bạn.');
    }
    if (existing.status !== 'PENDING_DEPT_MANAGER' && existing.status !== 'PENDING_HR') {
      throw Errors.validation('Đơn đã được xử lý xong, không thể hủy.');
    }

    const updated = await prisma.leaveRequest.update({
      where: { id },
      data: { status: 'CANCELLED' },
    });

    res.json({ success: true, data: { id: updated.id, status: updated.status } });
  })
);

export const caddieRouter = router;
