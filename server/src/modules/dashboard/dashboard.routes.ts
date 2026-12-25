import { Router } from 'express';
import { prisma } from '../../config/db';
import { authenticate } from '../../middlewares/auth.middleware';
import { requireNonCaddie, resolveScopedDepartmentId } from '../../middlewares/rbac.middleware';
import { asyncHandler } from '../../utils/asyncHandler';
import {
  calculateEmployeeLeaveLedger,
  getAvailableLeaveAsOfDate,
  getContractDateYMD,
} from '../../utils/leaveBalance.util';
import { formatYMD, getActiveWeekNumber, getTodayVN, parseYMD } from '../../utils/week2027.util';
import { sortEmployeesByPosition } from '../../utils/employeeSort.util';

const router = Router();
router.use(authenticate);

const OFF_CODE_LABELS: Record<string, string> = {
  NT: 'Nghỉ tuần',
  NBT: 'Nghỉ bù tuần',
  NBG: 'Nghỉ bù giờ',
  NP: 'Nghỉ phép',
  NL: 'Nghỉ lễ',
  NBL: 'Nghỉ bù lễ',
  'NỐ': 'Nghỉ ốm',
  'NCỐ': 'Nghỉ con ốm',
  NKL: 'Nghỉ không lương',
  NBH: 'Nghỉ bảo hiểm',
  NTS: 'Nghỉ thai sản',
  P: 'Nghỉ phép',
  '1/2P': 'Nghỉ nửa ngày phép',
};

function mapWmoWeatherCodeVi(code: number): string {
  if (code === 0) return 'Trời quang đãng';
  if (code === 1) return 'Ít mây, nắng nhẹ';
  if (code === 2) return 'Có mây rải rác';
  if (code === 3) return 'Nhiều mây';
  if (code === 45 || code === 48) return 'Có sương mù';
  if (code >= 51 && code <= 57) return 'Mưa phùn nhẹ';
  if (code >= 61 && code <= 63) return 'Mưa nhỏ / mưa vừa';
  if (code >= 65 && code <= 67) return 'Mưa to';
  if (code >= 80 && code <= 82) return 'Mưa rào';
  if (code >= 95) return 'Có dông';
  return 'Thời tiết ổn định';
}

let weatherCache: {
  expiresAt: number;
  data: {
    location: string;
    temperatureC: number;
    weatherCode: number;
    description: string;
    tempMinC: number;
    tempMaxC: number;
    precipitationProbability: number | null;
    updatedAt: string;
  } | null;
} | null = null;

export async function getDamVacWeather() {
  const now = Date.now();
  if (weatherCache && weatherCache.expiresAt > now) {
    return weatherCache.data;
  }

  try {
    const url =
      'https://api.open-meteo.com/v1/forecast?latitude=21.3089&longitude=105.6049&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Asia%2FHo_Chi_Minh&forecast_days=1';
    const resp = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const json = (await resp.json()) as {
      current?: { temperature_2m?: number; weather_code?: number };
      daily?: {
        temperature_2m_max?: number[];
        temperature_2m_min?: number[];
        precipitation_probability_max?: Array<number | null>;
      };
    };

    const temp = json.current?.temperature_2m;
    const code = json.current?.weather_code ?? 0;
    if (typeof temp !== 'number') {
      return null;
    }

    const payload = {
      location: 'Đầm Vạc, Vĩnh Yên',
      temperatureC: Math.round(temp),
      weatherCode: code,
      description: mapWmoWeatherCodeVi(code),
      tempMinC: Math.round(json.daily?.temperature_2m_min?.[0] ?? temp),
      tempMaxC: Math.round(json.daily?.temperature_2m_max?.[0] ?? temp),
      precipitationProbability: json.daily?.precipitation_probability_max?.[0] ?? null,
      updatedAt: new Date().toISOString(),
    };
    weatherCache = { expiresAt: now + 30 * 60 * 1000, data: payload };
    return payload;
  } catch {
    return weatherCache?.data ?? null;
  }
}

router.get(
  '/weather',
  asyncHandler(async (_req, res) => {
    const data = await getDamVacWeather();
    res.json({ success: true, data });
  })
);

router.get(
  '/today',
  requireNonCaddie,
  asyncHandler(async (req, res) => {
    const todayYMD = getTodayVN();
    const targetDate =
      typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
        ? req.query.date
        : todayYMD;
    const requestedDeptId =
      typeof req.query.departmentId === 'string' ? req.query.departmentId : undefined;
    const scopedDeptId = resolveScopedDepartmentId(req, requestedDeptId);

    const dateObj = parseYMD(targetDate);
    const targetYear = Number(targetDate.slice(0, 4)) || 2027;
    const weekNumber = getActiveWeekNumber(targetDate, targetYear);

    const userPendingDept =
      req.user!.role === 'DEPARTMENT_MANAGER' ? req.user!.departmentId ?? undefined : undefined;

    const [departments, approvedLeaves, pendingApprovalsCount] = await Promise.all([
      prisma.department.findMany({
        where: {
          isActive: true,
          ...(scopedDeptId ? { id: scopedDeptId } : {}),
        },
        include: {
          employees: {
            where: { status: 'ACTIVE' },
            include: {
              schedules: {
                where: { workDate: dateObj },
                take: 1,
              },
            },
            orderBy: [{ sortOrder: 'asc' }, { employeeCode: 'asc' }],
          },
        },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      }),
      prisma.leaveRequest.findMany({
        where: {
          workDate: dateObj,
          status: 'APPROVED',
          ...(scopedDeptId ? { departmentId: scopedDeptId } : {}),
        },
        select: { employeeId: true, reason: true },
      }),
      req.user!.role === 'DEPARTMENT_MANAGER'
        ? prisma.leaveRequest.count({
            where: {
              status: 'PENDING_DEPT_MANAGER',
              ...(userPendingDept ? { departmentId: userPendingDept } : {}),
            },
          })
        : req.user!.role === 'HR_MANAGER'
          ? prisma.leaveRequest.count({ where: { status: 'PENDING_HR' } })
          : prisma.leaveRequest.count({
              where: { status: { in: ['PENDING_DEPT_MANAGER', 'PENDING_HR'] } },
            }),
    ]);

    const reasonByEmpId = new Map(approvedLeaves.map((l) => [l.employeeId, l.reason]));

    let totalActiveEmployees = 0;
    let workingCount = 0;
    let offCount = 0;
    let unscheduledCount = 0;
    let lunchCount = 0;
    let dinnerCount = 0;

    const offList: Array<{
      employeeId: string;
      employeeCode: string;
      fullName: string;
      position: string;
      departmentCode: string;
      shiftCode: string;
      shiftLabel: string;
      reason: string | null;
    }> = [];

    const workingList: Array<{
      employeeId: string;
      employeeCode: string;
      fullName: string;
      position: string;
      departmentCode: string;
      shiftCode: string;
      hasLunch: boolean;
      hasDinner: boolean;
    }> = [];

    for (const dept of departments) {
      let deptHasAnySchedule = false;
      for (const emp of sortEmployeesByPosition(dept.employees, dept.code)) {
        totalActiveEmployees += 1;
        const entry = emp.schedules[0];
        if (!entry) {
          unscheduledCount += 1;
          continue;
        }
        deptHasAnySchedule = true;
        if (entry.hasLunch) lunchCount += 1;
        if (entry.hasDinner) dinnerCount += 1;

        if (entry.isWorking) {
          workingCount += 1;
          workingList.push({
            employeeId: emp.id,
            employeeCode: emp.employeeCode,
            fullName: emp.fullName,
            position: emp.position,
            departmentCode: dept.code,
            shiftCode: entry.shiftCode,
            hasLunch: entry.hasLunch,
            hasDinner: entry.hasDinner,
          });
        } else {
          offCount += 1;
          const upper = entry.shiftCode.toUpperCase();
          offList.push({
            employeeId: emp.id,
            employeeCode: emp.employeeCode,
            fullName: emp.fullName,
            position: emp.position,
            departmentCode: dept.code,
            shiftCode: entry.shiftCode,
            shiftLabel: OFF_CODE_LABELS[upper] ?? entry.shiftCode,
            reason: entry.cellNote ?? reasonByEmpId.get(emp.id) ?? null,
          });
        }
      }

      if (deptHasAnySchedule) {
        lunchCount += dept.extraLunchPerDay;
        dinnerCount += dept.extraDinnerPerDay;
      }
    }

    const departmentScope =
      scopedDeptId && departments.length === 1
        ? { id: departments[0].id, code: departments[0].code, name: departments[0].name }
        : null;

    res.json({
      success: true,
      data: {
        date: targetDate,
        weekNumber,
        departmentScope,
        summary: {
          totalActiveEmployees,
          workingCount,
          offCount,
          unscheduledCount,
          lunchCount,
          dinnerCount,
          pendingApprovalsCount,
        },
        offList,
        workingList,
      },
    });
  })
);

router.get(
  '/leave-lookup',
  requireNonCaddie,
  asyncHandler(async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const requestedDeptId =
      typeof req.query.departmentId === 'string' ? req.query.departmentId : undefined;
    const scopedDeptId = resolveScopedDepartmentId(req, requestedDeptId);
    const todayYMD = getTodayVN();
    const year = Number(req.query.year) || 2027;
    const asOfDateYMD = todayYMD.startsWith(`${year}-`) ? todayYMD : `${year}-12-31`;

    const employees = await prisma.employee.findMany({
      where: {
        status: 'ACTIVE',
        ...(scopedDeptId ? { departmentId: scopedDeptId } : {}),
        ...(q
          ? {
              OR: [
                { fullName: { contains: q, mode: 'insensitive' } },
                { employeeCode: { contains: q, mode: 'insensitive' } },
                { position: { contains: q, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      include: {
        department: { select: { id: true, code: true, name: true, sortOrder: true } },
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
      orderBy: [
        { department: { sortOrder: 'asc' } },
        { sortOrder: 'asc' },
        { employeeCode: 'asc' },
      ],
      take: 15,
    });

    const items = employees.map((emp) => {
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

      const snapshotNow = getAvailableLeaveAsOfDate(calc, asOfDateYMD);
      return {
        employeeId: emp.id,
        employeeCode: emp.employeeCode,
        fullName: emp.fullName,
        position: emp.position,
        departmentCode: emp.department.code,
        departmentName: emp.department.name,
        availableNow: snapshotNow.availableNow,
        fullYearRemaining: snapshotNow.fullYearRemaining,
        remCarryOver: snapshotNow.remCarryOver,
        carryOverExpiryDate: calc.carryOverExpiryDateYMD,
        remSeniority: snapshotNow.remSeniority,
        remAccruedAnnual: snapshotNow.remAccruedAnnual,
        usedTotalYtd: calc.ytdTotals.TN,
        totalEntitlement: calc.totalEntitlement,
        compOffBalance: Number(emp.compOffBalance),
        isOverdrawn: snapshotNow.isOverdrawn,
      };
    });

    res.json({ success: true, data: items });
  })
);

export const dashboardRouter = router;
