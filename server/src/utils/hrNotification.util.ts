import { Prisma, PrismaClient } from '@prisma/client';
import { prisma } from '../config/db';

type DbLike = Prisma.TransactionClient | PrismaClient;

export interface CreateHrNotificationInput {
  db?: DbLike;
  eventType:
    | 'LEAVE_APPROVED_BY_MANAGER'
    | 'OVERTIME_APPROVED_BY_MANAGER'
    | 'CADDIE_LEAVE_SUBMITTED';
  referenceType: 'LeaveRequest' | 'OvertimeRecord';
  referenceId: string;
  departmentId?: string | null;
  departmentCode?: string | null;
  actorName: string;
  employeeName: string;
  employeeCode?: string | null;
  title: string;
  message: string;
}

export async function createHrNotification(input: CreateHrNotificationInput): Promise<void> {
  const client = input.db ?? prisma;
  try {
    await client.hrNotification.create({
      data: {
        eventType: input.eventType,
        referenceType: input.referenceType,
        referenceId: input.referenceId,
        departmentId: input.departmentId ?? null,
        departmentCode: input.departmentCode ?? null,
        actorName: input.actorName.slice(0, 150),
        employeeName: input.employeeName.slice(0, 150),
        employeeCode: input.employeeCode?.slice(0, 30) ?? null,
        title: input.title.slice(0, 255),
        message: input.message,
      },
    });
  } catch (err) {
    console.error('[HrNotification] Failed to create notification:', err);
  }
}
