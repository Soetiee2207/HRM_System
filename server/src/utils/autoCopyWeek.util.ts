import { Prisma, PrismaClient } from '@prisma/client';
import { chunkArray } from './batch.util';
import { recordSystemLog } from './systemLog.util';
import { formatYMD, getWeekByNumber, isPastWeek, parseYMD, WeekInfo } from './week2027.util';

export interface AutoCopyTargetDepartment {
  id: string;
  code: string;
  name: string;
}

export interface AutoCopyWeekResult {
  copiedFromWeek: number | null;
  copiedDepartments: AutoCopyTargetDepartment[];
  createdRows: number;
}

/**
 * Pure helper mapping previous week DailySchedule rows verbatim onto matching dayOfWeek
 * slots of the target week.
 */
export function buildVerbatimCopiedScheduleRows(params: {
  prevWeek: WeekInfo;
  targetWeek: WeekInfo;
  prevRows: Array<{
    employeeId: string;
    workDate: Date;
    shiftCode: string;
    isWorking: boolean;
    workUnits: Prisma.Decimal | number;
    hasLunch: boolean;
    hasDinner: boolean;
    isManualMealOverride: boolean;
    cellNote: string | null;
  }>;
  actorUserId: string;
}): Prisma.DailyScheduleCreateManyInput[] {
  const prevDayByYmd = new Map<string, number>();
  for (const d of params.prevWeek.days) {
    prevDayByYmd.set(d.date, d.dayOfWeek);
  }

  const targetDateByDow = new Map<number, string>();
  for (const d of params.targetWeek.days) {
    if (d.inTargetYear) {
      targetDateByDow.set(d.dayOfWeek, d.date);
    }
  }

  const rows: Prisma.DailyScheduleCreateManyInput[] = [];
  for (const prevRow of params.prevRows) {
    const prevYmd = formatYMD(prevRow.workDate);
    const dow = prevDayByYmd.get(prevYmd);
    if (!dow) continue;
    const targetYmd = targetDateByDow.get(dow);
    if (!targetYmd) continue;

    rows.push({
      employeeId: prevRow.employeeId,
      workDate: parseYMD(targetYmd),
      shiftCode: prevRow.shiftCode,
      isWorking: prevRow.isWorking,
      workUnits: prevRow.workUnits,
      hasLunch: prevRow.hasLunch,
      hasDinner: prevRow.hasDinner,
      isManualMealOverride: prevRow.isManualMealOverride,
      cellNote: prevRow.cellNote,
      updatedById: params.actorUserId,
    });
  }

  return rows;
}

/**
 * Automatically copies the previous week's schedule verbatim for any active target department
 * that currently has 0 schedule cells in targetWeek (unless explicitly cleared via CLEAR_WEEK),
 * only for open (current or upcoming) weeks.
 */
export async function autoCopyPreviousWeekIfEmpty(params: {
  prisma: PrismaClient;
  year: number;
  week: WeekInfo;
  todayYMD: string;
  departmentIds: string[];
  actorUserId: string;
}): Promise<AutoCopyWeekResult> {
  if (params.week.weekNumber <= 1 || params.departmentIds.length === 0) {
    return { copiedFromWeek: null, copiedDepartments: [], copiedRows: 0 } as unknown as AutoCopyWeekResult & {
      copiedRows?: number;
    };
  }

  // Never auto-copy into already ended past weeks
  if (isPastWeek(params.week, params.todayYMD)) {
    return { copiedFromWeek: null, copiedDepartments: [], createdRows: 0 };
  }

  const prevWeek = getWeekByNumber(params.week.weekNumber - 1, params.year);
  if (!prevWeek) {
    return { copiedFromWeek: null, copiedDepartments: [], createdRows: 0 };
  }

  const targetStart = parseYMD(params.week.startDate);
  const targetEnd = parseYMD(params.week.endDate);
  const prevStart = parseYMD(prevWeek.startDate);
  const prevEnd = parseYMD(prevWeek.endDate);

  const departments = await params.prisma.department.findMany({
    where: { id: { in: params.departmentIds }, isActive: true },
    select: {
      id: true,
      code: true,
      name: true,
      employees: {
        where: { status: 'ACTIVE' },
        select: { id: true },
      },
    },
  });

  const allEmpIds = departments.flatMap((d) => d.employees.map((e) => e.id));
  if (allEmpIds.length === 0) {
    return { copiedFromWeek: null, copiedDepartments: [], createdRows: 0 };
  }

  // Existing count per department in target week
  const [targetExistingRows, clearAuditRows, autoCopyAuditRows, prevAllRows] = await Promise.all([
    params.prisma.dailySchedule.findMany({
      where: {
        employeeId: { in: allEmpIds },
        workDate: { gte: targetStart, lte: targetEnd },
      },
      select: { employeeId: true },
    }),
    params.prisma.scheduleAuditLog.findMany({
      where: {
        year: params.year,
        weekNumber: params.week.weekNumber,
        action: 'BULK_FILL',
        summary: { startsWith: 'Xóa trắng lịch' },
        employeeId: { in: allEmpIds },
      },
      select: { employeeId: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
    }),
    params.prisma.scheduleAuditLog.findMany({
      where: {
        year: params.year,
        weekNumber: params.week.weekNumber,
        action: 'AUTO_COPY_WEEK',
        employeeId: { in: allEmpIds },
      },
      select: { employeeId: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
    }),
    params.prisma.dailySchedule.findMany({
      where: {
        employeeId: { in: allEmpIds },
        workDate: { gte: prevStart, lte: prevEnd },
      },
      select: {
        employeeId: true,
        workDate: true,
        shiftCode: true,
        isWorking: true,
        workUnits: true,
        hasLunch: true,
        hasDinner: true,
        isManualMealOverride: true,
        cellNote: true,
      },
    }),
  ]);

  const targetEmpSet = new Set(targetExistingRows.map((r) => r.employeeId));
  const empToDept = new Map<string, string>();
  for (const d of departments) {
    for (const e of d.employees) {
      empToDept.set(e.id, d.id);
    }
  }

  const lastClearByDept = new Map<string, number>();
  for (const c of clearAuditRows) {
    if (!c.employeeId) continue;
    const deptId = empToDept.get(c.employeeId);
    if (!deptId) continue;
    const ts = c.createdAt.getTime();
    if (!lastClearByDept.has(deptId) || ts > lastClearByDept.get(deptId)!) {
      lastClearByDept.set(deptId, ts);
    }
  }

  const lastAutoByDept = new Map<string, number>();
  for (const a of autoCopyAuditRows) {
    if (!a.employeeId) continue;
    const deptId = empToDept.get(a.employeeId);
    if (!deptId) continue;
    const ts = a.createdAt.getTime();
    if (!lastAutoByDept.has(deptId) || ts > lastAutoByDept.get(deptId)!) {
      lastAutoByDept.set(deptId, ts);
    }
  }

  const prevRowsByEmp = new Map<string, typeof prevAllRows>();
  for (const r of prevAllRows) {
    const list = prevRowsByEmp.get(r.employeeId) ?? [];
    list.push(r);
    prevRowsByEmp.set(r.employeeId, list);
  }

  const allRowsToInsert: Prisma.DailyScheduleCreateManyInput[] = [];
  const copiedDepartments: AutoCopyTargetDepartment[] = [];
  const auditLogsToCreate: Prisma.ScheduleAuditLogCreateManyInput[] = [];

  for (const dept of departments) {
    if (dept.employees.length === 0) continue;
    const hasAnyTargetData = dept.employees.some((e) => targetEmpSet.has(e.id));
    if (hasAnyTargetData) continue;

    // Respect explicit CLEAR_WEEK done more recently than any auto-copy
    const clearTs = lastClearByDept.get(dept.id) ?? 0;
    const autoTs = lastAutoByDept.get(dept.id) ?? 0;
    if (clearTs > 0 && clearTs >= autoTs) continue;

    const deptPrevRows = dept.employees.flatMap((e) => prevRowsByEmp.get(e.id) ?? []);
    if (deptPrevRows.length === 0) continue;

    const deptRowsToInsert = buildVerbatimCopiedScheduleRows({
      prevWeek,
      targetWeek: params.week,
      prevRows: deptPrevRows,
      actorUserId: params.actorUserId,
    });
    if (deptRowsToInsert.length === 0) continue;

    allRowsToInsert.push(...deptRowsToInsert);
    copiedDepartments.push({ id: dept.id, code: dept.code, name: dept.name });
    auditLogsToCreate.push({
      employeeId: dept.employees[0].id,
      year: params.year,
      weekNumber: params.week.weekNumber,
      action: 'AUTO_COPY_WEEK',
      isPastWeekEdit: false,
      summary: `Tự động sao chép nguyên văn từ Tuần ${prevWeek.weekNumber} sang Tuần ${params.week.weekNumber} (${dept.code}, ${deptRowsToInsert.length} ô)`,
      changedById: params.actorUserId,
    });
  }

  if (allRowsToInsert.length === 0) {
    return { copiedFromWeek: null, copiedDepartments: [], createdRows: 0 };
  }

  await params.prisma.$transaction(async (tx) => {
    for (const chunk of chunkArray(allRowsToInsert, 500)) {
      await tx.dailySchedule.createMany({
        data: chunk,
        skipDuplicates: true,
      });
    }
    if (auditLogsToCreate.length > 0) {
      await tx.scheduleAuditLog.createMany({ data: auditLogsToCreate });
    }
  });

  await recordSystemLog({
    actorId: params.actorUserId,
    module: 'SCHEDULES',
    action: 'AUTO_COPY_WEEK',
    targetType: 'WeekSchedule',
    targetId: `${params.year}-W${params.week.weekNumber}`,
    targetLabel: `Tuần ${params.week.weekNumber}/${params.year}`,
    summary: `Tự động copy nguyên văn Tuần ${prevWeek.weekNumber} → Tuần ${params.week.weekNumber} cho ${copiedDepartments.map((d) => d.code).join(', ')} (${allRowsToInsert.length} ô)`,
    metadata: {
      fromWeek: prevWeek.weekNumber,
      toWeek: params.week.weekNumber,
      departments: copiedDepartments.map((d) => d.code),
      createdRows: allRowsToInsert.length,
    },
  });

  const { emitBdScheduleRangeAfterMutation, getBotBdDepartmentCode } = await import(
    '../modules/integrations/bot-bd-sync.service'
  );
  const bdCode = getBotBdDepartmentCode();
  const bdDeptCopied = copiedDepartments.find((d) => d.code === bdCode);
  if (bdDeptCopied) {
    const bdEmpIds = departments
      .find((d) => d.id === bdDeptCopied.id)
      ?.employees.map((e) => e.id) ?? [];
    if (bdEmpIds.length > 0) {
      await emitBdScheduleRangeAfterMutation({
        employeeIds: bdEmpIds,
        startDate: params.week.startDate,
        endDate: params.week.endDate,
      });
    }
  }

  return {
    copiedFromWeek: prevWeek.weekNumber,
    copiedDepartments,
    createdRows: allRowsToInsert.length,
  };
}
