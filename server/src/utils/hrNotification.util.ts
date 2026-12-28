import { Prisma, PrismaClient } from '@prisma/client';
import { prisma } from '../config/db';
import { runInBackground } from './background.util';
import { parseYMD } from './week2027.util';
import { dispatchPushForNotification } from '../modules/push/push.service';

type DbLike = Prisma.TransactionClient | PrismaClient;

export type HrNotificationCategory = 'LEAVE' | 'WORK_SHIFT' | 'OVERTIME';

export type HrNotificationEventType =
  | 'LEAVE_REQUEST_SUBMITTED'
  | 'LEAVE_REQUESTED'
  | 'LEAVE_AUTO_APPROVED'
  | 'LEAVE_APPROVED_BY_MANAGER'
  | 'LEAVE_FORWARDED_TO_HR'
  | 'LEAVE_REJECTED'
  | 'LEAVE_CANCELLED'
  | 'SCHEDULE_LEAVE_SELECTED'
  | 'SCHEDULE_LEAVE_CLEARED'
  | 'CADDIE_LEAVE_SUBMITTED'
  | 'CADDIE_LEAVE_CANCELLED'
  | 'CADDIE_LEAVE_AMENDED'
  | 'WORK_SHIFT_SELECTED'
  | 'WORK_SHIFT_CHANGED'
  | 'WORK_SHIFT_CLEARED'
  | 'WORK_SHIFT_ROW_FILLED'
  | 'WORK_SHIFT_BULK_FILLED'
  | 'WORK_SHIFT_BATCH_UPDATED'
  | 'OVERTIME_APPROVED_BY_MANAGER'
  | 'OVERTIME_SUBMITTED'
  | 'OVERTIME_UPDATED'
  | 'OVERTIME_DELETED';

export interface CreateHrNotificationInput {
  db?: DbLike;
  category?: HrNotificationCategory;
  eventType: HrNotificationEventType;
  referenceType: 'LeaveRequest' | 'OvertimeRecord' | 'DailySchedule' | 'Department';
  referenceId: string;
  departmentId?: string | null;
  departmentCode?: string | null;
  actorId?: string | null;
  actorName: string;
  employeeName: string;
  employeeCode?: string | null;
  workDate?: Date | string | null;
  shiftCode?: string | null;
  oldShiftCode?: string | null;
  title: string;
  message: string;
  skipPush?: boolean;
}

export function inferNotificationCategory(input: {
  category?: HrNotificationCategory;
  referenceType: CreateHrNotificationInput['referenceType'];
  eventType: string;
}): HrNotificationCategory {
  if (input.category) return input.category;
  if (input.referenceType === 'OvertimeRecord' || input.eventType.startsWith('OVERTIME_')) {
    return 'OVERTIME';
  }
  if (input.eventType.startsWith('WORK_SHIFT_')) {
    return 'WORK_SHIFT';
  }
  return 'LEAVE';
}

function normalizeWorkDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  if (value instanceof Date) return value;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return parseYMD(value);
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export async function createHrNotification(input: CreateHrNotificationInput): Promise<void> {
  const category = inferNotificationCategory(input);
  const workDateObj = normalizeWorkDate(input.workDate);

  const persistAndPush = async (client: DbLike, allowPush: boolean) => {
    const created = await client.hrNotification.create({
      data: {
        category,
        eventType: input.eventType,
        referenceType: input.referenceType,
        referenceId: input.referenceId,
        departmentId: input.departmentId ?? null,
        departmentCode: input.departmentCode ?? null,
        actorName: input.actorName.slice(0, 150),
        employeeName: input.employeeName.slice(0, 150),
        employeeCode: input.employeeCode?.slice(0, 30) ?? null,
        workDate: workDateObj,
        shiftCode: input.shiftCode?.slice(0, 40) ?? null,
        oldShiftCode: input.oldShiftCode?.slice(0, 40) ?? null,
        title: input.title.slice(0, 255),
        message: input.message,
      },
    });

    if (allowPush) {
      await dispatchPushForNotification({
        notificationId: created.id,
        category,
        departmentId: input.departmentId ?? null,
        actorId: input.actorId ?? null,
        title: input.title,
        message: input.message,
      });
    }
  };

  // Non-transactional notifications + Web Push run in background so HTTP responds immediately
  if (!input.db) {
    runInBackground('HrNotification', () => persistAndPush(prisma, !input.skipPush));
    return;
  }

  try {
    await persistAndPush(input.db, false);
  } catch (err) {
    console.error('[HrNotification] Failed to create notification:', err);
  }
}
