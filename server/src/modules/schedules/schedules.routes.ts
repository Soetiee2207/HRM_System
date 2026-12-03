import { Router } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/db';
import { authenticate } from '../../middlewares/auth.middleware';
import { resolveScopedDepartmentId } from '../../middlewares/rbac.middleware';
import { asyncHandler } from '../../utils/asyncHandler';
import { chunkArray } from '../../utils/batch.util';
import { Errors } from '../../utils/errors';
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
import { evaluateShift, ShiftRuleInput } from '../../utils/shiftFormula.util';

const router = Router();
router.use(authenticate);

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

router.get(
  '/weekly',
  asyncHandler(async (req, res) => {
    const year = Number(req.query.year) || 2027;
    const today = getTodayVN();
    const requestedWeek = req.query.week ? Number(req.query.week) : getActiveWeekNumber(today, year);
    const week = getWeekByNumber(requestedWeek, year);
    if (!week) throw Errors.validation(`Tuần ${requestedWeek} không tồn tại trong năm ${year}.`);

    const requestedDeptId = typeof req.query.departmentId === 'string' ? req.query.departmentId : undefined;
    const scopedDeptId = resolveScopedDepartmentId(req, requestedDeptId);
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

    const departments = await prisma.department.findMany({
      where: {
        isActive: true,
        ...(scopedDeptId ? { id: scopedDeptId } : {}),
      },
      include: {
        shiftRules: {
          orderBy: [{ sortOrder: 'asc' }, { shiftCode: 'asc' }],
        },
        employees: {
          where: {
            status: 'ACTIVE',
            ...(search
              ? {
                  OR: [
                    { fullName: { contains: search, mode: 'insensitive' } },
                    { employeeCode: { contains: search, mode: 'insensitive' } },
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
            },
            weeklyMetas: {
              where: { year, weekNumber: week.weekNumber },
              take: 1,
            },
          },
          orderBy: [{ sortOrder: 'asc' }, { employeeCode: 'asc' }],
        },
      },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });

    const pastWeek = isPastWeek(week, today);
    const canEdit = req.user!.role === 'ADMIN' || !pastWeek;

    const payloadDepartments = departments.map((dept) => ({
      id: dept.id,
      code: dept.code,
      name: dept.name,
      extraLunchPerDay: dept.extraLunchPerDay,
      extraDinnerPerDay: dept.extraDinnerPerDay,
      sortOrder: dept.sortOrder,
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
      employees: dept.employees.map((emp) => {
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

        return {
          id: emp.id,
          employeeCode: emp.employeeCode,
          fullName: emp.fullName,
          teamName: emp.teamName,
          position: emp.position,
          includeInLunch: emp.includeInLunch,
          includeInDinner: emp.includeInDinner,
          days: daysMap,
          weeklyMeta: {
            compOffText: meta?.compOffText ?? '',
            annualLeaveText: meta?.annualLeaveText ?? '',
            note: meta?.note ?? '',
          },
        };
      }),
    }));

    res.json({
      success: true,
      data: {
        serverToday: today,
        week: {
          ...week,
          isPastWeek: pastWeek,
          canEdit,
        },
        departments: payloadDepartments,
      },
    });
  })
);

router.put(
  '/cell',
  asyncHandler(async (req, res) => {
    const body = upsertCellSchema.parse(req.body);
    const today = getTodayVN();

    if (body.workDate < '2027-01-01' || body.workDate > '2027-12-31') {
      throw Errors.validation('Chỉ được phép cập nhật lịch làm việc trong phạm vi năm 2027.');
    }

    const employee = await prisma.employee.findUnique({
      where: { id: body.employeeId },
      include: {
        department: {
          include: { shiftRules: true },
        },
      },
    });
    if (!employee) throw Errors.notFound('Không tìm thấy nhân sự.');

    // 1. Kiểm tra phân quyền bộ phận
    resolveScopedDepartmentId(req, employee.departmentId);

    // 2. Kiểm tra khóa tuần quá khứ (chỉ Admin được sửa tuần đã qua)
    const week = getWeekByDate(body.workDate, 2027);
    if (!week) throw Errors.validation('Ngày làm việc không hợp lệ.');

    if (req.user!.role !== 'ADMIN' && isPastWeek(week, today)) {
      throw Errors.weekLocked(
        `Tuần ${week.weekNumber} (${week.startDate} - ${week.endDate}) đã kết thúc. Chỉ Admin mới có quyền chỉnh sửa.`
      );
    }

    const workDateObj = parseYMD(body.workDate);
    const trimmedCode = body.shiftCode.trim();

    if (!trimmedCode) {
      await prisma.dailySchedule.deleteMany({
        where: { employeeId: employee.id, workDate: workDateObj },
      });
      return res.json({
        success: true,
        data: { deleted: true, employeeId: employee.id, workDate: body.workDate },
      });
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
      rawShiftCode: trimmedCode,
      departmentRules: deptRules,
      includeInLunch: employee.includeInLunch,
      includeInDinner: employee.includeInDinner,
      manualMealOverride: body.manualMealOverride
        ? {
            hasLunch: Boolean(body.manualMealOverride.hasLunch),
            hasDinner: Boolean(body.manualMealOverride.hasDinner),
          }
        : null,
    });

    const saved = await prisma.dailySchedule.upsert({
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
        isManualMealOverride: Boolean(body.manualMealOverride),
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
        isManualMealOverride: Boolean(body.manualMealOverride),
        cellNote: body.cellNote?.trim() || null,
        updatedById: req.user!.id,
      },
    });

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
      },
    });
  })
);

router.put(
  '/weekly-meta',
  asyncHandler(async (req, res) => {
    const body = upsertWeeklyMetaSchema.parse(req.body);
    const today = getTodayVN();

    const employee = await prisma.employee.findUnique({ where: { id: body.employeeId } });
    if (!employee) throw Errors.notFound('Không tìm thấy nhân sự.');

    resolveScopedDepartmentId(req, employee.departmentId);

    const week = getWeekByNumber(body.weekNumber, body.year);
    if (!week) throw Errors.validation('Tuần không hợp lệ.');

    if (req.user!.role !== 'ADMIN' && isPastWeek(week, today)) {
      throw Errors.weekLocked();
    }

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
  asyncHandler(async (req, res) => {
    const body = bulkFillSchema.parse(req.body);
    const today = getTodayVN();

    const week = getWeekByNumber(body.weekNumber, body.year);
    if (!week) throw Errors.validation('Tuần không hợp lệ.');

    if (req.user!.role !== 'ADMIN' && isPastWeek(week, today)) {
      throw Errors.weekLocked();
    }

    const scopedDeptId = resolveScopedDepartmentId(req, body.departmentId);

    const employees = await prisma.employee.findMany({
      where: {
        status: 'ACTIVE',
        ...(scopedDeptId ? { departmentId: scopedDeptId } : {}),
      },
      include: {
        department: { include: { shiftRules: true } },
      },
    });

    if (employees.length === 0) {
      return res.json({ success: true, data: { affected: 0 } });
    }

    const employeeIds = employees.map((e) => e.id);
    const startDateObj = parseYMD(week.startDate);
    const endDateObj = parseYMD(week.endDate);

    if (body.mode === 'CLEAR_WEEK') {
      const deleted = await prisma.dailySchedule.deleteMany({
        where: {
          employeeId: { in: employeeIds },
          workDate: { gte: startDateObj, lte: endDateObj },
        },
      });
      return res.json({ success: true, data: { affected: deleted.count } });
    }

    // Load existing entries if overwriteExisting === false
    const existingKeys = new Set<string>();
    if (!body.overwriteExisting) {
      const existing = await prisma.dailySchedule.findMany({
        where: {
          employeeId: { in: employeeIds },
          workDate: { gte: startDateObj, lte: endDateObj },
        },
        select: { employeeId: true, workDate: true },
      });
      for (const ex of existing) {
        existingKeys.add(`${ex.employeeId}_${formatYMD(ex.workDate)}`);
      }
    }

    // Previous week map if COPY_PREVIOUS_WEEK
    const prevWeekMap = new Map<string, string>(); // key: `${empId}_${dayOfWeek}` -> shiftCode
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

      for (const day of week.days) {
        if (!day.inTargetYear) continue;
        const key = `${emp.id}_${day.date}`;
        if (!body.overwriteExisting && existingKeys.has(key)) continue;

        const targetCode =
          body.mode === 'COPY_PREVIOUS_WEEK'
            ? prevWeekMap.get(`${emp.id}_${day.dayOfWeek}`) ?? ''
            : day.dayOfWeek === 7
              ? 'NT'
              : 'HC';

        if (!targetCode) continue;

        const ev = evaluateShift({
          departmentCode: emp.department.code,
          rawShiftCode: targetCode,
          departmentRules: deptRules,
          includeInLunch: emp.includeInLunch,
          includeInDinner: emp.includeInDinner,
        });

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
        }
        for (const chunk of chunkArray(rowsToCreate, 500)) {
          await tx.dailySchedule.createMany({
            data: chunk,
            skipDuplicates: true,
          });
        }
      });
    }

    res.json({ success: true, data: { affected: rowsToCreate.length } });
  })
);

export const schedulesRouter = router;
