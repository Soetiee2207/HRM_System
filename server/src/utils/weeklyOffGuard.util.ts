import { Prisma, PrismaClient } from '@prisma/client';
import { Errors } from './errors';
import { getWeeklyOffWeight } from './shiftFormula.util';
import { formatDMY, formatYMD, getWeekByDate, parseYMD } from './week2027.util';

type DbLike = PrismaClient | Prisma.TransactionClient;

/**
 * Pure helper kiểm tra xem nhân sự đã vượt quá 1.0 ngày Nghỉ tuần (NT=1.0, 1/2 NT=0.5) trong tuần chưa.
 * Trả về ngày xung đột đầu tiên nếu tổng trọng số > 1.0, hoặc null nếu hợp lệ.
 */
export function findExistingWeeklyOffDate(
  entries: Array<{ workDate: string; shiftCode: string }>,
  excludeDateYMD: string,
  incomingShiftCode = 'NT'
): string | null {
  const incomingWeight = getWeeklyOffWeight(incomingShiftCode);
  if (incomingWeight <= 0) return null;

  let existingWeight = 0;
  let firstConflictDate: string | null = null;
  for (const entry of entries) {
    if (entry.workDate === excludeDateYMD) continue;
    const w = getWeeklyOffWeight(entry.shiftCode);
    if (w > 0) {
      existingWeight += w;
      if (!firstConflictDate) firstConflictDate = entry.workDate;
    }
  }
  return existingWeight + incomingWeight > 1.0 ? firstConflictDate : null;
}

/**
 * Ràng buộc nghiệp vụ: mỗi nhân sự mỗi tuần chỉ được tối đa 1.0 ngày Nghỉ tuần (NT=1.0, 1/2 NT=0.5).
 */
export async function assertMaxOneWeeklyOffPerWeek(params: {
  db: DbLike;
  employeeId: string;
  workDateYMD: string;
  shiftCode: string;
  year?: number;
}) {
  const incomingWeight = getWeeklyOffWeight(params.shiftCode);
  if (incomingWeight <= 0) return;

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
    params.workDateYMD,
    params.shiftCode
  );

  if (conflictYMD) {
    throw Errors.validation(
      `Mỗi tuần mỗi nhân sự chỉ được tối đa 1 ngày Nghỉ tuần (NT = 1, 1/2 NT = 0.5). Nhân sự này đã có nghỉ tuần vào ngày ${formatDMY(conflictYMD)} (Tuần ${String(week.weekNumber).padStart(2, '0')}).`
    );
  }
}
