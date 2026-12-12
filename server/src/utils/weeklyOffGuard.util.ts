import { Prisma, PrismaClient } from '@prisma/client';
import { Errors } from './errors';
import { isWeeklyOffCode } from './shiftFormula.util';
import { formatDMY, formatYMD, getWeekByDate, parseYMD } from './week2027.util';

type DbLike = PrismaClient | Prisma.TransactionClient;

/**
 * Pure helper kiểm tra xem nhân sự đã có ngày Nghỉ tuần (NT) nào khác trong tuần chưa.
 */
export function findExistingWeeklyOffDate(
  entries: Array<{ workDate: string; shiftCode: string }>,
  excludeDateYMD: string
): string | null {
  for (const entry of entries) {
    if (entry.workDate === excludeDateYMD) continue;
    if (isWeeklyOffCode(entry.shiftCode)) {
      return entry.workDate;
    }
  }
  return null;
}

/**
 * Ràng buộc nghiệp vụ: mỗi nhân sự mỗi tuần chỉ được có tối đa 1 ngày Nghỉ tuần (NT).
 */
export async function assertMaxOneWeeklyOffPerWeek(params: {
  db: DbLike;
  employeeId: string;
  workDateYMD: string;
  shiftCode: string;
  year?: number;
}) {
  if (!isWeeklyOffCode(params.shiftCode)) return;

  const year = params.year ?? (Number(params.workDateYMD.slice(0, 4)) || 2027);
  const week = getWeekByDate(params.workDateYMD, year);
  if (!week) return;

  const weekEntries = await params.db.dailySchedule.findMany({
    where: {
      employeeId: params.employeeId,
      workDate: {
        gte: parseYMD(week.startDate),
        lte: parseYMD(week.endDate),
      },
    },
    select: {
      workDate: true,
      shiftCode: true,
    },
  });

  const conflictYMD = findExistingWeeklyOffDate(
    weekEntries.map((e) => ({
      workDate: formatYMD(e.workDate),
      shiftCode: e.shiftCode,
    })),
    params.workDateYMD
  );

  if (conflictYMD) {
    throw Errors.validation(
      `Mỗi tuần mỗi nhân sự chỉ được tối đa 1 ngày Nghỉ tuần (NT). Nhân sự này đã có NT vào ngày ${formatDMY(conflictYMD)} (Tuần ${String(week.weekNumber).padStart(2, '0')}).`
    );
  }
}
