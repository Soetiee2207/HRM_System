import { Request } from 'express';
import { LogSeverity, Prisma } from '@prisma/client';
import { prisma } from '../config/db';
import { getClientIp } from '../middlewares/rateLimit.middleware';

export interface RecordSystemLogInput {
  req?: Request;
  actorId?: string | null;
  actorEmail?: string | null;
  actorName?: string | null;
  actorRole?: string | null;
  departmentId?: string | null;
  departmentCode?: string | null;
  module: string;
  action: string;
  severity?: LogSeverity;
  targetType?: string | null;
  targetId?: string | null;
  targetLabel?: string | null;
  summary: string;
  metadata?: Record<string, unknown> | null;
  isPastWeekEdit?: boolean;
}

export async function recordSystemLog(input: RecordSystemLogInput): Promise<void> {
  try {
    const reqUser = input.req?.user;
    const rawUserAgent = input.req?.headers['user-agent'];
    const userAgent =
      typeof rawUserAgent === 'string' ? rawUserAgent.slice(0, 250) : null;
    const ipAddress = input.req ? getClientIp(input.req).slice(0, 64) : null;

    await prisma.systemLog.create({
      data: {
        actorId: input.actorId !== undefined ? input.actorId : reqUser?.id ?? null,
        actorEmail:
          input.actorEmail !== undefined ? input.actorEmail : reqUser?.email ?? null,
        actorName:
          input.actorName !== undefined ? input.actorName : reqUser?.fullName ?? null,
        actorRole:
          input.actorRole !== undefined ? input.actorRole : reqUser?.role ?? null,
        departmentId:
          input.departmentId !== undefined
            ? input.departmentId
            : reqUser?.departmentId ?? null,
        departmentCode:
          input.departmentCode !== undefined
            ? input.departmentCode
            : reqUser?.departmentCode ?? null,
        module: input.module,
        action: input.action,
        severity: input.severity ?? 'INFO',
        targetType: input.targetType ?? null,
        targetId: input.targetId ?? null,
        targetLabel: input.targetLabel ?? null,
        summary: input.summary,
        metadata:
          input.metadata !== undefined && input.metadata !== null
            ? (input.metadata as Prisma.InputJsonValue)
            : Prisma.JsonNull,
        ipAddress,
        userAgent,
        isPastWeekEdit: Boolean(input.isPastWeekEdit),
      },
    });
  } catch (err) {
    console.error('[SystemLog] Failed to record log:', err);
  }
}
