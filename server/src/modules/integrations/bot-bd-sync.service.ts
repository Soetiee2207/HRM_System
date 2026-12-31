import crypto from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/db';
import { env } from '../../config/env';
import { formatDMY, formatYMD, getTodayVN, getWeekByDate, parseYMD } from '../../utils/week2027.util';
import { resolveDepartmentWeekLock } from '../../utils/weekLock.util';
import { createHrNotification } from '../../utils/hrNotification.util';
import { evaluateShift, normalizeShiftCode, type ShiftRuleInput } from '../../utils/shiftFormula.util';
import { evaluateManualTimesheetSymbol } from '../timesheets/timesheet.util';
import { bumpRealtimeTopics } from '../realtime/realtime.service';
import { recomputeEmployeeCompOffBalance } from '../overtime/compOffBalance.util';
import {
  employeesBatchPayloadSchema,
  isIgnoredEmployeeCode,
  leaveConfigBatchPayloadSchema,
  leaveRequestBatchPayloadSchema,
  lockEventPayloadSchema,
  overtimeBatchPayloadSchema,
  shiftRulesPayloadSchema,
  timesheetBatchPayloadSchema,
  workScheduleBatchPayloadSchema,
  type EmployeeSyncItemPayload,
  type LeaveConfigSyncItemPayload,
  type LeaveRequestSyncItemPayload,
  type LockEventPayload,
  type OvertimeSyncItemPayload,
  type ShiftRulesSyncPayload,
  type SyncEventEnvelope,
  type TimesheetCellEventPayload,
  type WorkScheduleCellEventPayload,
} from './bot-bd-sync.types';

const BACKOFF_MS = [2_000, 5_000, 15_000, 60_000, 180_000];
const MAX_ATTEMPTS = 10;

export function isBotBdSyncConfigured(): boolean {
  return Boolean(env.BOT_BD_SYNC_BASE_URL?.trim() && env.HRM_SYNC_SECRET?.trim());
}

export function isBotBdSyncEnabled(): boolean {
  return env.BOT_BD_SYNC_ENABLED === 'true' && isBotBdSyncConfigured();
}

export function getBotBdDepartmentCode(): string {
  return env.BOT_BD_DEPARTMENT_CODE?.trim() || 'BP.Bảo dưỡng';
}

export const getBdDepartmentCode = getBotBdDepartmentCode;

async function resolveBdDepartment() {
  const code = getBotBdDepartmentCode();
  const dept = await prisma.department.findFirst({
    where: {
      OR: [{ code }, { code: { equals: code, mode: 'insensitive' } }],
    },
    include: { shiftRules: true },
  });
  return dept;
}

export async function isBdDepartmentId(departmentId: string | null | undefined): Promise<boolean> {
  if (!departmentId) return false;
  const dept = await resolveBdDepartment();
  return Boolean(dept && dept.id === departmentId);
}

function normalizePersonNameKey(name: string | null | undefined): string {
  if (!name) return '';
  return name.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi-VN');
}

async function resolveBdEmployeeByCodeOrName(
  bdDeptId: string,
  employeeCode: string,
  fullName?: string,
) {
  const byCode = await prisma.employee.findFirst({
    where: {
      departmentId: bdDeptId,
      employeeCode: { equals: employeeCode.trim(), mode: 'insensitive' },
    },
  });
  if (byCode) return byCode;
  if (fullName?.trim()) {
    const targetName = normalizePersonNameKey(fullName);
    const deptEmps = await prisma.employee.findMany({ where: { departmentId: bdDeptId } });
    const matches = deptEmps.filter((e) => normalizePersonNameKey(e.fullName) === targetName);
    if (matches.length === 1) {
      console.warn(
        `[BotBdSync] Matched BD employee by normalized fullName "${fullName}" (code mismatch: "${employeeCode}" vs "${matches[0]!.employeeCode}")`,
      );
      return matches[0]!;
    }
  }
  return null;
}

export async function pushEventsToBotBd(events: SyncEventEnvelope[]): Promise<void> {
  if (!isBotBdSyncEnabled() || events.length === 0) return;

  const baseUrl = env.BOT_BD_SYNC_BASE_URL!.replace(/\/+$/, '');
  const secret = env.HRM_SYNC_SECRET!;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);

  try {
    const resp = await fetch(`${baseUrl}/api/integrations/hrm/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Sync-Secret': secret,
        'X-Sync-Origin': 'HRM_SYSTEM',
        'X-Sync-Event-Id': events[0]!.eventId,
      },
      body: JSON.stringify({ events }),
      signal: controller.signal,
    });
    if (!resp.ok) {
      const errText = await resp.text();
      throw new Error(`Bot BD sync HTTP ${resp.status}: ${errText.slice(0, 300)}`);
    }
  } catch (err) {
    // Persist failed outbound events in sync_outbox_events for later flush/reconcile
    const msg = err instanceof Error ? err.message : String(err);
    const nextRetryAt = new Date(Date.now() + BACKOFF_MS[0]!);
    await Promise.allSettled(
      events.map((ev) =>
        prisma.syncOutboxEvent.upsert({
          where: { eventId: ev.eventId },
          update: {
            status: 'FAILED',
            attempts: { increment: 1 },
            lastError: msg.slice(0, 1000),
            nextRetryAt,
          },
          create: {
            eventId: ev.eventId,
            topic: ev.topic,
            payloadJson: JSON.stringify(ev),
            status: 'FAILED',
            attempts: 1,
            lastError: msg.slice(0, 1000),
            nextRetryAt,
          },
        }),
      ),
    );
  } finally {
    clearTimeout(timer);
  }
}

export async function emitLockChangeToBotBd(payload: LockEventPayload): Promise<void> {
  if (!isBotBdSyncEnabled()) return;
  const nowIso = new Date().toISOString();
  const envelope: SyncEventEnvelope = {
    eventId: `hrm:${crypto.randomUUID()}`,
    origin: 'HRM_SYSTEM',
    topic: 'LOCKS',
    occurredAt: nowIso,
    payload,
  };
  await pushEventsToBotBd([envelope]).catch(() => undefined);
}

export async function emitWorkScheduleChangesToBotBd(
  items: WorkScheduleCellEventPayload[],
): Promise<void> {
  if (!isBotBdSyncEnabled()) return;
  const filtered = items.filter((it) => !isIgnoredEmployeeCode(it.employeeCode));
  if (filtered.length === 0) return;
  const nowIso = new Date().toISOString();
  const envelope: SyncEventEnvelope = {
    eventId: `hrm:${crypto.randomUUID()}`,
    origin: 'HRM_SYSTEM',
    topic: 'WORK_SCHEDULE',
    occurredAt: nowIso,
    payload: { items: filtered },
  };
  await pushEventsToBotBd([envelope]).catch(() => undefined);
}

export async function emitTimesheetChangesToBotBd(
  items: TimesheetCellEventPayload[],
): Promise<void> {
  if (!isBotBdSyncEnabled()) return;
  const filtered = items.filter((it) => !isIgnoredEmployeeCode(it.employeeCode));
  if (filtered.length === 0) return;
  const nowIso = new Date().toISOString();
  const envelope: SyncEventEnvelope = {
    eventId: `hrm:${crypto.randomUUID()}`,
    origin: 'HRM_SYSTEM',
    topic: 'TIMESHEET',
    occurredAt: nowIso,
    payload: { items: filtered },
  };
  await pushEventsToBotBd([envelope]).catch(() => undefined);
}

export async function emitOvertimeChangesToBotBd(items: OvertimeSyncItemPayload[]): Promise<void> {
  if (!isBotBdSyncEnabled()) return;
  const filtered = items.filter((it) => !isIgnoredEmployeeCode(it.employeeCode));
  if (filtered.length === 0) return;
  const nowIso = new Date().toISOString();
  const envelope: SyncEventEnvelope = {
    eventId: `hrm:${crypto.randomUUID()}`,
    origin: 'HRM_SYSTEM',
    topic: 'OVERTIME',
    occurredAt: nowIso,
    payload: { items: filtered },
  };
  await pushEventsToBotBd([envelope]).catch(() => undefined);
}

export async function emitShiftRulesToBotBd(
  departmentId: string,
  mode: 'REPLACE_ALL' | 'MEAL_CONFIG_ONLY' = 'REPLACE_ALL',
): Promise<void> {
  if (!isBotBdSyncEnabled()) return;
  const bdDept = await resolveBdDepartment();
  if (!bdDept || bdDept.id !== departmentId) return;
  const sortedRules = [...bdDept.shiftRules].sort((a, b) =>
    a.sortOrder !== b.sortOrder ? a.sortOrder - b.sortOrder : a.shiftCode.localeCompare(b.shiftCode),
  );
  const payload: ShiftRulesSyncPayload = {
    departmentCode: 'BD',
    mode,
    mealConfig: {
      extraLunchPerDay: bdDept.extraLunchPerDay,
      extraDinnerPerDay: bdDept.extraDinnerPerDay,
    },
    rules:
      mode === 'REPLACE_ALL'
        ? sortedRules.map((r) => ({
            shiftCode: r.shiftCode,
            category: r.category,
            countsAsWork: r.countsAsWork,
            workDaysWeight: Number(r.workDaysWeight),
            countsAsLunch: r.countsAsLunch,
            countsAsDinner: r.countsAsDinner,
            description: r.description,
            sortOrder: r.sortOrder,
            isActive: true,
          }))
        : undefined,
    updatedAt: new Date().toISOString(),
  };
  const envelope: SyncEventEnvelope = {
    eventId: `hrm:${crypto.randomUUID()}`,
    origin: 'HRM_SYSTEM',
    topic: 'SHIFT_RULES',
    occurredAt: payload.updatedAt,
    payload,
  };
  await pushEventsToBotBd([envelope]).catch(() => undefined);
}

export async function emitEmployeesToBotBd(items: EmployeeSyncItemPayload[]): Promise<void> {
  if (!isBotBdSyncEnabled()) return;
  const filtered = items.filter((it) => !isIgnoredEmployeeCode(it.employeeCode));
  if (filtered.length === 0) return;
  const nowIso = new Date().toISOString();
  const envelope: SyncEventEnvelope = {
    eventId: `hrm:${crypto.randomUUID()}`,
    origin: 'HRM_SYSTEM',
    topic: 'EMPLOYEES',
    occurredAt: nowIso,
    payload: { items: filtered },
  };
  await pushEventsToBotBd([envelope]).catch(() => undefined);
}

export function mapHrmEmployeeToSyncItem(
  e: {
    employeeCode: string;
    fullName: string;
    position: string | null;
    teamName: string | null;
    phone: string | null;
    contractDate: Date | null;
    includeInLunch: boolean;
    includeInDinner: boolean;
    status: 'ACTIVE' | 'MATERNITY_LEAVE' | 'INACTIVE' | 'RESIGNED';
    sortOrder: number;
    updatedAt: Date;
  },
  options?: { previousEmployeeCode?: string | null; deleted?: boolean; forceInactive?: boolean },
): EmployeeSyncItemPayload {
  const isActive = options?.forceInactive ? false : e.status === 'ACTIVE' || e.status === 'MATERNITY_LEAVE';
  return {
    employeeCode: e.employeeCode,
    previousEmployeeCode: options?.previousEmployeeCode ?? null,
    fullName: e.fullName,
    position: e.position ?? null,
    teamName: e.teamName ?? null,
    phone: e.phone ?? null,
    contractDate: e.contractDate ? formatYMD(e.contractDate) : null,
    includeInLunch: e.includeInLunch,
    includeInDinner: e.includeInDinner,
    isActive,
    hrmStatus: options?.forceInactive ? 'INACTIVE' : e.status,
    sortOrder: e.sortOrder,
    deleted: options?.deleted,
    updatedAt: options?.deleted ? new Date().toISOString() : e.updatedAt.toISOString(),
  };
}

export async function emitAllBdMetaToBotBd(): Promise<{
  shiftRulesSent: number;
  employeesSent: number;
}> {
  const bdDept = await resolveBdDepartment();
  if (!bdDept) {
    throw new Error(`Không tìm thấy bộ phận "${getBotBdDepartmentCode()}" trên HRM_System.`);
  }
  await emitShiftRulesToBotBd(bdDept.id, 'REPLACE_ALL');
  const emps = await prisma.employee.findMany({
    where: { departmentId: bdDept.id },
    orderBy: [{ sortOrder: 'asc' }, { employeeCode: 'asc' }],
  });
  const items = emps
    .filter((e) => !isIgnoredEmployeeCode(e.employeeCode))
    .map((e) => mapHrmEmployeeToSyncItem(e));
  if (items.length > 0) {
    await emitEmployeesToBotBd(items);
  }
  return { shiftRulesSent: bdDept.shiftRules.length, employeesSent: items.length };
}

export function mapHrmOvertimeToSyncItem(
  r: {
    id: string;
    externalSyncId?: string | null;
    entryType: string;
    compensationType?: string | null;
    workDate: Date;
    startTime: string;
    endTime: string;
    hours: Prisma.Decimal | number;
    reason: string;
    status: string;
    reviewNote: string | null;
    updatedAt: Date;
    employee: { employeeCode: string; fullName: string };
    department: { code: string };
  },
  options?: { deleted?: boolean },
): OvertimeSyncItemPayload | null {
  if (r.department.code !== getBotBdDepartmentCode()) return null;
  if (isIgnoredEmployeeCode(r.employee.employeeCode)) return null;
  if (r.entryType === 'OVERTIME' && r.compensationType && r.compensationType !== 'COMP_OFF') {
    return null;
  }
  const extId = r.externalSyncId ?? `hrm-ot:${r.id}`;
  const status: 'PENDING' | 'APPROVED' | 'REJECTED' =
    r.status === 'PENDING_HR' ? 'PENDING' : r.status === 'REJECTED' ? 'REJECTED' : 'APPROVED';
  if (r.entryType === 'COMP_OFF_DEDUCT') {
    return {
      kind: 'COMP_OFF_DEDUCT',
      externalSyncId: extId,
      employeeCode: r.employee.employeeCode,
      fullName: r.employee.fullName,
      workDate: formatYMD(r.workDate),
      hours: Number(r.hours),
      reason: r.reason,
      status,
      rejectionReason: r.reviewNote,
      deleted: options?.deleted,
      updatedAt: options?.deleted ? new Date().toISOString() : r.updatedAt.toISOString(),
    };
  }
  return {
    kind: 'OVERTIME_RECORD',
    externalSyncId: extId,
    employeeCode: r.employee.employeeCode,
    fullName: r.employee.fullName,
    workDate: formatYMD(r.workDate),
    startTime: r.startTime,
    endTime: r.endTime,
    hours: Number(r.hours),
    workDescription: r.reason,
    status,
    rejectionReason: r.reviewNote,
    deleted: options?.deleted,
    updatedAt: options?.deleted ? new Date().toISOString() : r.updatedAt.toISOString(),
  };
}

export async function emitLeaveRequestChangesToBotBd(
  items: LeaveRequestSyncItemPayload[],
): Promise<void> {
  if (!isBotBdSyncEnabled()) return;
  const filtered = items.filter((it) => !isIgnoredEmployeeCode(it.employeeCode));
  if (filtered.length === 0) return;
  const nowIso = new Date().toISOString();
  const envelope: SyncEventEnvelope = {
    eventId: `hrm:${crypto.randomUUID()}`,
    origin: 'HRM_SYSTEM',
    topic: 'LEAVE_REQUEST',
    occurredAt: nowIso,
    payload: { items: filtered },
  };
  await pushEventsToBotBd([envelope]).catch(() => undefined);
}

export async function emitLeaveConfigChangesToBotBd(
  items: LeaveConfigSyncItemPayload[],
): Promise<void> {
  if (!isBotBdSyncEnabled()) return;
  const filtered = items.filter((it) => !isIgnoredEmployeeCode(it.employeeCode));
  if (filtered.length === 0) return;
  const nowIso = new Date().toISOString();
  const envelope: SyncEventEnvelope = {
    eventId: `hrm:${crypto.randomUUID()}`,
    origin: 'HRM_SYSTEM',
    topic: 'LEAVE_CONFIG',
    occurredAt: nowIso,
    payload: { items: filtered },
  };
  await pushEventsToBotBd([envelope]).catch(() => undefined);
}

export function mapHrmLeaveToSyncItem(
  lr: {
    id: string;
    externalSyncId?: string | null;
    workDate: Date;
    requestedShiftCode: string;
    compOffHours: Prisma.Decimal | number | null;
    reason: string;
    status: string;
    hrReviewNote?: string | null;
    deptReviewNote?: string | null;
    updatedAt: Date;
    employee: { employeeCode: string; fullName: string };
    department: { code: string };
  },
  options?: { deleted?: boolean },
): LeaveRequestSyncItemPayload | null {
  if (lr.department.code !== getBotBdDepartmentCode()) return null;
  if (isIgnoredEmployeeCode(lr.employee.employeeCode)) return null;
  const status: LeaveRequestSyncItemPayload['status'] =
    lr.status === 'APPROVED'
      ? 'APPROVED'
      : lr.status === 'REJECTED'
        ? 'REJECTED'
        : lr.status === 'CANCELLED'
          ? 'CANCELLED'
          : 'PENDING';
  return {
    externalSyncId: lr.externalSyncId ?? `hrm-lr:${lr.id}`,
    employeeCode: lr.employee.employeeCode,
    fullName: lr.employee.fullName,
    workDate: formatYMD(lr.workDate),
    requestedShiftCode: lr.requestedShiftCode,
    compOffHours: lr.compOffHours !== null && lr.compOffHours !== undefined ? Number(lr.compOffHours) : null,
    reason: lr.reason,
    status,
    reviewNote: lr.hrReviewNote ?? lr.deptReviewNote ?? null,
    deleted: options?.deleted,
    updatedAt: options?.deleted ? new Date().toISOString() : lr.updatedAt.toISOString(),
  };
}

export async function emitBdLeaveRequestsByIds(ids: string[]): Promise<void> {
  if (!isBotBdSyncEnabled() || ids.length === 0) return;
  try {
    const bdDept = await resolveBdDepartment();
    if (!bdDept) return;
    const rows = await prisma.leaveRequest.findMany({
      where: { id: { in: ids }, departmentId: bdDept.id },
      include: {
        employee: { select: { employeeCode: true, fullName: true } },
        department: { select: { code: true } },
      },
    });
    const items = rows
      .map((r) => mapHrmLeaveToSyncItem(r))
      .filter((x): x is LeaveRequestSyncItemPayload => Boolean(x));
    if (items.length > 0) await emitLeaveRequestChangesToBotBd(items);
  } catch {
    // Non-fatal; outbox captures HTTP errors
  }
}

export async function emitBdOvertimeRecordsByIds(ids: string[]): Promise<void> {
  if (!isBotBdSyncEnabled() || ids.length === 0) return;
  try {
    const bdDept = await resolveBdDepartment();
    if (!bdDept) return;
    const rows = await prisma.overtimeRecord.findMany({
      where: { id: { in: ids }, departmentId: bdDept.id },
      include: {
        employee: { select: { employeeCode: true, fullName: true } },
        department: { select: { code: true } },
      },
    });
    const items = rows
      .map((r) => mapHrmOvertimeToSyncItem(r))
      .filter((x): x is OvertimeSyncItemPayload => Boolean(x));
    if (items.length > 0) await emitOvertimeChangesToBotBd(items);
  } catch {
    // Non-fatal; outbox captures HTTP errors
  }
}

async function resolveSystemActorUserId(): Promise<string> {
  const admin = await prisma.user.findFirst({
    where: { role: 'ADMIN', isActive: true },
    select: { id: true },
  });
  if (admin) return admin.id;
  const anyUser = await prisma.user.findFirst({ select: { id: true } });
  if (!anyUser) {
    throw new Error('Không tìm thấy tài khoản User nào trên HRM_System để gán createdById.');
  }
  return anyUser.id;
}

export async function emitBdScheduleRangeAfterMutation(params: {
  employeeIds: string[];
  startDate: string;
  endDate: string;
  cleared?: boolean;
}): Promise<void> {
  if (!isBotBdSyncEnabled() || params.employeeIds.length === 0) return;
  try {
    const bdDept = await resolveBdDepartment();
    if (!bdDept) return;
    const bdEmps = await prisma.employee.findMany({
      where: { id: { in: params.employeeIds }, departmentId: bdDept.id },
      select: { id: true, employeeCode: true, fullName: true },
    });
    if (bdEmps.length === 0) return;
    const nowIso = new Date().toISOString();
    if (params.cleared) {
      const items: WorkScheduleCellEventPayload[] = [];
      let cur = parseYMD(params.startDate);
      const end = parseYMD(params.endDate);
      while (cur.getTime() <= end.getTime()) {
        const ymd = formatYMD(cur);
        for (const e of bdEmps) {
          items.push({ employeeCode: e.employeeCode, fullName: e.fullName, workDate: ymd, shiftCode: '', deleted: true, updatedAt: nowIso });
        }
        cur = new Date(cur.getTime() + 86_400_000);
      }
      await emitWorkScheduleChangesToBotBd(items);
      return;
    }
    const rows = await prisma.dailySchedule.findMany({
      where: {
        employeeId: { in: bdEmps.map((e) => e.id) },
        workDate: { gte: parseYMD(params.startDate), lte: parseYMD(params.endDate) },
      },
      include: { employee: { select: { employeeCode: true, fullName: true } } },
    });
    if (rows.length > 0) {
      await emitWorkScheduleChangesToBotBd(
        rows.map((r) => ({
          employeeCode: r.employee.employeeCode,
          fullName: r.employee.fullName,
          workDate: formatYMD(r.workDate),
          shiftCode: r.shiftCode,
          cellNote: r.cellNote,
          hasLunch: r.hasLunch,
          hasDinner: r.hasDinner,
          isManualMealOverride: r.isManualMealOverride,
          updatedAt: r.updatedAt.toISOString(),
        })),
      );
    }
  } catch {
    // Non-fatal
  }
}

export async function flushBotBdOutbox(limit = 50): Promise<{ sent: number; failed: number }> {
  if (!isBotBdSyncEnabled()) return { sent: 0, failed: 0 };
  const now = new Date();
  const rows = await prisma.syncOutboxEvent.findMany({
    where: {
      status: { in: ['PENDING', 'FAILED'] },
      OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }],
    },
    orderBy: { createdAt: 'asc' },
    take: limit,
  });
  if (rows.length === 0) return { sent: 0, failed: 0 };

  const baseUrl = env.BOT_BD_SYNC_BASE_URL!.replace(/\/+$/, '');
  const secret = env.HRM_SYNC_SECRET!;
  const events: SyncEventEnvelope[] = rows.map((r) => JSON.parse(r.payloadJson) as SyncEventEnvelope);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const resp = await fetch(`${baseUrl}/api/integrations/hrm/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Sync-Secret': secret,
        'X-Sync-Origin': 'HRM_SYSTEM',
        'X-Sync-Event-Id': events[0]!.eventId,
      },
      body: JSON.stringify({ events }),
      signal: controller.signal,
    });
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}: ${(await resp.text()).slice(0, 300)}`);
    }
    await prisma.syncOutboxEvent.updateMany({
      where: { id: { in: rows.map((r) => r.id) } },
      data: { status: 'SENT', processedAt: new Date(), nextRetryAt: null, lastError: null },
    });
    return { sent: rows.length, failed: 0 };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    for (const r of rows) {
      const nextAttempts = r.attempts + 1;
      const deadLetter = nextAttempts >= MAX_ATTEMPTS;
      const delay = BACKOFF_MS[Math.min(nextAttempts - 1, BACKOFF_MS.length - 1)]!;
      await prisma.syncOutboxEvent.update({
        where: { id: r.id },
        data: {
          status: deadLetter ? 'DEAD_LETTER' : 'FAILED',
          attempts: nextAttempts,
          lastError: msg.slice(0, 1000),
          nextRetryAt: deadLetter ? null : new Date(Date.now() + delay),
        },
      });
    }
    return { sent: 0, failed: rows.length };
  } finally {
    clearTimeout(timer);
  }
}

export async function handleInboundFromBotBd(events: SyncEventEnvelope[]) {
  const bdDept = await resolveBdDepartment();
  const results: Array<{ eventId: string; topic: string; status: string; appliedCount?: number; message?: string }> = [];
  const touchedTopics = new Set<
    | 'schedules'
    | 'timesheets'
    | 'overtime'
    | 'leave_requests'
    | 'leave_ledger'
    | 'notifications'
    | 'departments'
    | 'employees'
  >();
  const SYNC_ACTOR_NAME = 'Đồng bộ Bot Bảo Dưỡng';

  for (const ev of events) {
    // Idempotency check (no duplicates / no infinite sync loop)
    try {
      await prisma.syncInboxEvent.create({
        data: {
          eventId: ev.eventId,
          origin: ev.origin,
          topic: ev.topic,
        },
      });
    } catch (err: unknown) {
      if ((err as { code?: string })?.code === 'P2002') {
        results.push({ eventId: ev.eventId, topic: ev.topic, status: 'DUPLICATE' });
        continue;
      }
      throw err;
    }

    if (!bdDept) {
      results.push({
        eventId: ev.eventId,
        topic: ev.topic,
        status: 'ERROR',
        message: `Không tìm thấy bộ phận "${getBotBdDepartmentCode()}" trên HRM_System.`,
      });
      continue;
    }

    try {
      if (ev.topic === 'LOCKS') {
        const p = lockEventPayloadSchema.parse(ev.payload);
        if (p.lockType === 'WEEK') {
          const yearGuess = Number(p.weekStart.slice(0, 4)) || 2027;
          const week = getWeekByDate(p.weekStart, yearGuess) ?? getWeekByDate(p.weekStart, yearGuess + 1);
          if (!week) throw new Error(`Không tìm thấy tuần HRM cho ngày ${p.weekStart}`);
          if (p.status === 'AUTO') {
            await prisma.weekDepartmentLock.deleteMany({
              where: { year: week.year, weekNumber: week.weekNumber, departmentId: bdDept.id },
            });
          } else {
            await prisma.weekDepartmentLock.upsert({
              where: {
                uq_year_week_dept_lock: {
                  year: week.year,
                  weekNumber: week.weekNumber,
                  departmentId: bdDept.id,
                },
              },
              update: { status: p.status, reason: p.reason ?? null },
              create: {
                year: week.year,
                weekNumber: week.weekNumber,
                departmentId: bdDept.id,
                status: p.status,
                reason: p.reason ?? null,
              },
            });
          }
          touchedTopics.add('schedules');
        } else if (p.lockType === 'TIMESHEET') {
          await prisma.timesheetPeriodLock.upsert({
            where: { uq_timesheet_period_lock: { year: p.year, month: p.month } },
            update: { isLocked: p.isLocked, note: p.note ?? null },
            create: { year: p.year, month: p.month, isLocked: p.isLocked, note: p.note ?? null },
          });
          touchedTopics.add('timesheets');
        } else {
          await prisma.overtimePeriodLock.upsert({
            where: { uq_overtime_period_lock: { year: p.year, month: p.month } },
            update: { isLocked: p.isLocked, note: p.note ?? null },
            create: { year: p.year, month: p.month, isLocked: p.isLocked, note: p.note ?? null },
          });
          touchedTopics.add('overtime');
        }
        results.push({ eventId: ev.eventId, topic: ev.topic, status: 'APPLIED', appliedCount: 1 });
      } else if (ev.topic === 'WORK_SCHEDULE') {
        const { items } = workScheduleBatchPayloadSchema.parse(ev.payload);
        const deptRules: ShiftRuleInput[] = bdDept.shiftRules.map((r) => ({
          shiftCode: r.shiftCode,
          category: r.category,
          countsAsWork: r.countsAsWork,
          workDaysWeight: Number(r.workDaysWeight),
          countsAsLunch: r.countsAsLunch,
          countsAsDinner: r.countsAsDinner,
          description: r.description,
        }));
        let applied = 0;
        let lockedSkipped = 0;
        let firstWorkDateObj: Date | null = null;
        let lastShiftCode: string | null = null;
        const singleMode = items.length === 1;
        for (const item of items) {
          if (isIgnoredEmployeeCode(item.employeeCode)) continue;
          const emp = await resolveBdEmployeeByCodeOrName(bdDept.id, item.employeeCode, item.fullName);
          if (!emp) continue;

          const yearGuess = Number(item.workDate.slice(0, 4)) || 2027;
          const week = getWeekByDate(item.workDate, yearGuess) ?? getWeekByDate(item.workDate, yearGuess + 1);
          if (week) {
            const lockRec = await prisma.weekDepartmentLock.findUnique({
              where: {
                uq_year_week_dept_lock: {
                  year: week.year,
                  weekNumber: week.weekNumber,
                  departmentId: bdDept.id,
                },
              },
            });
            const resolvedLock = resolveDepartmentWeekLock({
              week,
              todayYMD: getTodayVN(),
              role: 'DEPARTMENT_MANAGER',
              lockRecord: lockRec,
              canEditPastWeek: false,
            });
            if (!resolvedLock.canEdit) {
              lockedSkipped += 1;
              continue;
            }
          }

          const workDateObj = parseYMD(item.workDate);
          if (!firstWorkDateObj) firstWorkDateObj = workDateObj;
          const existingSchedule = singleMode
            ? await prisma.dailySchedule.findUnique({
                where: { uq_employee_work_date: { employeeId: emp.id, workDate: workDateObj } },
                select: { id: true, shiftCode: true, isWorking: true },
              })
            : null;

          if (item.deleted || !item.shiftCode.trim()) {
            await prisma.dailySchedule.deleteMany({
              where: { employeeId: emp.id, workDate: workDateObj },
            });
            lastShiftCode = null;
            if (singleMode) {
              const isLeaveClear = existingSchedule ? !existingSchedule.isWorking : false;
              await createHrNotification({
                category: isLeaveClear ? 'LEAVE' : 'WORK_SHIFT',
                eventType: isLeaveClear ? 'SCHEDULE_LEAVE_CLEARED' : 'WORK_SHIFT_CLEARED',
                referenceType: 'DailySchedule',
                referenceId: existingSchedule?.id ?? emp.id,
                departmentId: bdDept.id,
                departmentCode: bdDept.code,
                actorName: SYNC_ACTOR_NAME,
                employeeName: emp.fullName,
                employeeCode: emp.employeeCode,
                workDate: workDateObj,
                shiftCode: null,
                oldShiftCode: existingSchedule?.shiftCode ?? null,
                title: `${bdDept.code}: ${SYNC_ACTOR_NAME} đã xóa ca ${existingSchedule?.shiftCode ?? ''} của ${emp.fullName}`,
                message: `Ngày ${formatDMY(item.workDate)} · ${existingSchedule?.shiftCode ?? '(trống)'} → Trống.`,
              });
              touchedTopics.add('notifications');
            }
          } else {
            const evShift = evaluateShift({
              departmentCode: bdDept.code,
              rawShiftCode: item.shiftCode,
              departmentRules: deptRules,
              includeInLunch: emp.includeInLunch,
              includeInDinner: emp.includeInDinner,
              manualMealOverride:
                item.isManualMealOverride &&
                typeof item.hasLunch === 'boolean' &&
                typeof item.hasDinner === 'boolean'
                  ? { hasLunch: item.hasLunch, hasDinner: item.hasDinner }
                  : null,
            });
            const savedSched = await prisma.dailySchedule.upsert({
              where: { uq_employee_work_date: { employeeId: emp.id, workDate: workDateObj } },
              update: {
                shiftCode: evShift.normalizedCode,
                isWorking: evShift.isWorking,
                workUnits: new Prisma.Decimal(evShift.workUnits),
                hasLunch: evShift.hasLunch,
                hasDinner: evShift.hasDinner,
                isManualMealOverride: Boolean(item.isManualMealOverride),
                cellNote: item.cellNote ?? null,
              },
              create: {
                employeeId: emp.id,
                workDate: workDateObj,
                shiftCode: evShift.normalizedCode,
                isWorking: evShift.isWorking,
                workUnits: new Prisma.Decimal(evShift.workUnits),
                hasLunch: evShift.hasLunch,
                hasDinner: evShift.hasDinner,
                isManualMealOverride: Boolean(item.isManualMealOverride),
                cellNote: item.cellNote ?? null,
              },
            });
            lastShiftCode = savedSched.shiftCode;
            if (singleMode) {
              const isLeave = !savedSched.isWorking;
              const oldLabel = existingSchedule?.shiftCode || 'Trống';
              await createHrNotification({
                category: isLeave ? 'LEAVE' : 'WORK_SHIFT',
                eventType: isLeave
                  ? 'SCHEDULE_LEAVE_SELECTED'
                  : existingSchedule
                    ? 'WORK_SHIFT_CHANGED'
                    : 'WORK_SHIFT_SELECTED',
                referenceType: 'DailySchedule',
                referenceId: savedSched.id,
                departmentId: bdDept.id,
                departmentCode: bdDept.code,
                actorName: SYNC_ACTOR_NAME,
                employeeName: emp.fullName,
                employeeCode: emp.employeeCode,
                workDate: workDateObj,
                shiftCode: savedSched.shiftCode,
                oldShiftCode: existingSchedule?.shiftCode ?? null,
                title: isLeave
                  ? `${bdDept.code}: ${SYNC_ACTOR_NAME} ghi nhận nghỉ ${savedSched.shiftCode} cho ${emp.fullName}`
                  : existingSchedule
                    ? `${bdDept.code}: ${SYNC_ACTOR_NAME} đổi ca ${oldLabel} → ${savedSched.shiftCode} cho ${emp.fullName}`
                    : `${bdDept.code}: ${SYNC_ACTOR_NAME} xếp ca ${savedSched.shiftCode} cho ${emp.fullName}`,
                message: `Ngày ${formatDMY(item.workDate)} · ${oldLabel} → ${savedSched.shiftCode}${item.cellNote ? ` · ${item.cellNote}` : ''}.`,
              });
              touchedTopics.add('notifications');
            }
          }
          applied += 1;
        }
        if (applied > 0) {
          touchedTopics.add('schedules');
          if (!singleMode) {
            await createHrNotification({
              category: 'WORK_SHIFT',
              eventType: 'WORK_SHIFT_BATCH_UPDATED',
              referenceType: 'Department',
              referenceId: bdDept.id,
              departmentId: bdDept.id,
              departmentCode: bdDept.code,
              actorName: SYNC_ACTOR_NAME,
              employeeName: `${bdDept.name} (${applied} ô)`,
              workDate: firstWorkDateObj,
              shiftCode: lastShiftCode,
              title: `${bdDept.code}: ${SYNC_ACTOR_NAME} đã đồng bộ ${applied} ô lịch làm việc`,
              message: `Cập nhật hàng loạt ${applied} ô lịch từ Bot Bảo Dưỡng.`,
            });
            touchedTopics.add('notifications');
          }
        }
        results.push({
          eventId: ev.eventId,
          topic: ev.topic,
          status: lockedSkipped > 0 && applied === 0 ? 'LOCKED' : 'APPLIED',
          appliedCount: applied,
          ...(lockedSkipped > 0 ? { message: `Bỏ qua ${lockedSkipped} ô thuộc tuần đã khóa.` } : {}),
        });
      } else if (ev.topic === 'TIMESHEET') {
        const { items } = timesheetBatchPayloadSchema.parse(ev.payload);
        let applied = 0;
        let lockedSkipped = 0;
        for (const item of items) {
          if (isIgnoredEmployeeCode(item.employeeCode)) continue;
          const emp = await resolveBdEmployeeByCodeOrName(bdDept.id, item.employeeCode, item.fullName);
          if (!emp) continue;
          const y = Number(item.workDate.slice(0, 4));
          const m = Number(item.workDate.slice(5, 7));
          const d = Number(item.workDate.slice(8, 10));
          const periodYear = d <= 20 ? y : m === 12 ? y + 1 : y;
          const periodMonth = d <= 20 ? m : m === 12 ? 1 : m + 1;

          const lock = await prisma.timesheetPeriodLock.findUnique({
            where: { uq_timesheet_period_lock: { year: periodYear, month: periodMonth } },
          });
          if (lock?.isLocked) {
            lockedSkipped += 1;
            continue;
          }

          const workDateObj = parseYMD(item.workDate);
          if (item.deleted || !item.symbol?.trim()) {
            await prisma.timesheetEntry.deleteMany({
              where: { employeeId: emp.id, workDate: workDateObj },
            });
          } else {
            const computed = evaluateManualTimesheetSymbol(item.symbol, item.sourceCode);
            await prisma.timesheetEntry.upsert({
              where: { uq_timesheet_emp_date: { employeeId: emp.id, workDate: workDateObj } },
              update: {
                periodYear,
                periodMonth,
                symbol: computed.symbol,
                sourceCode: computed.sourceCode,
                workValue: new Prisma.Decimal(computed.workValue),
                leaveValue: new Prisma.Decimal(computed.leaveValue),
                holidayValue: new Prisma.Decimal(computed.holidayValue),
                isManualOverride: true,
                note: item.note ?? null,
              },
              create: {
                employeeId: emp.id,
                workDate: workDateObj,
                periodYear,
                periodMonth,
                symbol: computed.symbol,
                sourceCode: computed.sourceCode,
                workValue: new Prisma.Decimal(computed.workValue),
                leaveValue: new Prisma.Decimal(computed.leaveValue),
                holidayValue: new Prisma.Decimal(computed.holidayValue),
                isManualOverride: true,
                note: item.note ?? null,
              },
            });
          }
          applied += 1;
        }
        if (applied > 0) touchedTopics.add('timesheets');
        results.push({
          eventId: ev.eventId,
          topic: ev.topic,
          status: lockedSkipped > 0 && applied === 0 ? 'LOCKED' : 'APPLIED',
          appliedCount: applied,
          ...(lockedSkipped > 0 ? { message: `Bỏ qua ${lockedSkipped} ô thuộc kỳ công đã khóa.` } : {}),
        });
      } else if (ev.topic === 'OVERTIME') {
        const { items } = overtimeBatchPayloadSchema.parse(ev.payload);
        const systemUserId = await resolveSystemActorUserId();
        let applied = 0;
        let lockedSkipped = 0;

        for (const item of items) {
          if (isIgnoredEmployeeCode(item.employeeCode)) continue;
          const emp = await resolveBdEmployeeByCodeOrName(bdDept.id, item.employeeCode, item.fullName);
          if (!emp) continue;

          if (item.kind === 'CARRYOVER') {
            const savedCo = await prisma.$transaction(async (tx) => {
              const co = await tx.employeeOvertimeCarryOver.upsert({
                where: { uq_emp_ot_carryover_year: { employeeId: emp.id, year: item.year } },
                create: {
                  employeeId: emp.id,
                  year: item.year,
                  carryOverHours: new Prisma.Decimal(item.carryOverHours),
                  note: item.note ?? null,
                  updatedById: systemUserId,
                },
                update: {
                  carryOverHours: new Prisma.Decimal(item.carryOverHours),
                  note: item.note ?? null,
                  updatedById: systemUserId,
                },
              });
              await recomputeEmployeeCompOffBalance(tx, emp.id);
              return co;
            });
            await createHrNotification({
              category: 'OVERTIME',
              eventType: 'OVERTIME_UPDATED',
              referenceType: 'OvertimeRecord',
              referenceId: savedCo.id,
              departmentId: bdDept.id,
              departmentCode: bdDept.code,
              actorName: SYNC_ACTOR_NAME,
              employeeName: emp.fullName,
              employeeCode: emp.employeeCode,
              shiftCode: `${item.carryOverHours}h`,
              title: `${bdDept.code}: ${SYNC_ACTOR_NAME} cập nhật tồn giờ bù năm ${item.year} cho ${emp.fullName}`,
              message: `Số giờ tồn năm ${item.year}: ${item.carryOverHours}h${item.note ? ` · ${item.note}` : ''}.`,
            });
            touchedTopics.add('notifications');
            applied += 1;
            continue;
          }

          const y = Number(item.workDate.slice(0, 4));
          const m = Number(item.workDate.slice(5, 7));
          const otLock = await prisma.overtimePeriodLock.findUnique({
            where: { uq_overtime_period_lock: { year: y, month: m } },
          });
          if (otLock?.isLocked) {
            lockedSkipped += 1;
            continue;
          }

          const existing = await prisma.overtimeRecord.findUnique({
            where: { externalSyncId: item.externalSyncId },
          });

          if (item.deleted) {
            if (existing) {
              await prisma.$transaction(async (tx) => {
                await tx.overtimeRecord.delete({ where: { id: existing.id } });
                await recomputeEmployeeCompOffBalance(tx, emp.id);
              });
              const isDeduct = existing.entryType === 'COMP_OFF_DEDUCT';
              await createHrNotification({
                category: 'OVERTIME',
                eventType: 'OVERTIME_DELETED',
                referenceType: 'OvertimeRecord',
                referenceId: existing.id,
                departmentId: bdDept.id,
                departmentCode: bdDept.code,
                actorName: SYNC_ACTOR_NAME,
                employeeName: emp.fullName,
                employeeCode: emp.employeeCode,
                workDate: existing.workDate,
                shiftCode: isDeduct ? `-${Number(existing.hours)}h` : `+${Number(existing.hours)}h`,
                title: `${bdDept.code}: ${SYNC_ACTOR_NAME} đã xóa ${isDeduct ? 'trừ bù giờ' : 'tăng ca'} ${Number(existing.hours)}h của ${emp.fullName}`,
                message: `Ngày ${formatDMY(item.workDate)} · Lý do cũ: ${existing.reason}.`,
              });
              touchedTopics.add('notifications');
              applied += 1;
            }
            continue;
          }

          const hrmStatus =
            item.status === 'PENDING' ? 'PENDING_HR' : item.status === 'REJECTED' ? 'REJECTED' : 'APPROVED';
          const entryType = item.kind === 'COMP_OFF_DEDUCT' ? 'COMP_OFF_DEDUCT' : 'OVERTIME';
          const reason = item.kind === 'COMP_OFF_DEDUCT' ? item.reason : item.workDescription;
          const startTime =
            item.kind === 'OVERTIME_RECORD' && item.startTime ? item.startTime.slice(0, 5) : '00:00';
          const endTime =
            item.kind === 'OVERTIME_RECORD' && item.endTime ? item.endTime.slice(0, 5) : '00:00';
          const week = getWeekByDate(item.workDate, y) ?? getWeekByDate(item.workDate, y + 1);
          const workDateObj = parseYMD(item.workDate);

          const savedOt = await prisma.$transaction(async (tx) => {
            const rec = await tx.overtimeRecord.upsert({
              where: { externalSyncId: item.externalSyncId },
              create: {
                employeeId: emp.id,
                departmentId: bdDept.id,
                workDate: workDateObj,
                year: week?.year ?? y,
                weekNumber: week?.weekNumber ?? 1,
                startTime,
                endTime,
                hours: new Prisma.Decimal(item.hours),
                multiplier: new Prisma.Decimal(1.0),
                entryType,
                compensationType: 'COMP_OFF',
                reason,
                status: hrmStatus,
                reviewNote: item.rejectionReason ?? null,
                externalSyncId: item.externalSyncId,
                createdById: systemUserId,
              },
              update: {
                workDate: workDateObj,
                year: week?.year ?? y,
                weekNumber: week?.weekNumber ?? 1,
                startTime,
                endTime,
                hours: new Prisma.Decimal(item.hours),
                entryType,
                reason,
                status: hrmStatus,
                reviewNote: item.rejectionReason ?? null,
              },
            });
            await recomputeEmployeeCompOffBalance(tx, emp.id);
            return rec;
          });
          const isDeduct = entryType === 'COMP_OFF_DEDUCT';
          const typeLabel = isDeduct ? 'trừ bù giờ' : 'tăng ca';
          const otEventType = existing
            ? 'OVERTIME_UPDATED'
            : hrmStatus === 'APPROVED'
              ? 'OVERTIME_APPROVED_BY_MANAGER'
              : 'OVERTIME_SUBMITTED';
          await createHrNotification({
            category: 'OVERTIME',
            eventType: otEventType,
            referenceType: 'OvertimeRecord',
            referenceId: savedOt.id,
            departmentId: bdDept.id,
            departmentCode: bdDept.code,
            actorName: SYNC_ACTOR_NAME,
            employeeName: emp.fullName,
            employeeCode: emp.employeeCode,
            workDate: workDateObj,
            shiftCode: isDeduct ? `-${item.hours}h` : `+${item.hours}h`,
            title: `${bdDept.code}: ${SYNC_ACTOR_NAME} ${existing ? `đã cập nhật ${typeLabel}` : hrmStatus === 'APPROVED' ? `đã ghi nhận ${typeLabel}` : `đã gửi phiếu ${typeLabel}`} ${item.hours}h cho ${emp.fullName}`,
            message: `Ngày ${formatDMY(item.workDate)}${!isDeduct && startTime !== '00:00' ? ` (${startTime}–${endTime})` : ''} · ${reason}.`,
          });
          touchedTopics.add('notifications');
          applied += 1;
        }

        if (applied > 0) touchedTopics.add('overtime');
        results.push({
          eventId: ev.eventId,
          topic: ev.topic,
          status: lockedSkipped > 0 && applied === 0 ? 'LOCKED' : 'APPLIED',
          appliedCount: applied,
          ...(lockedSkipped > 0 ? { message: `Bỏ qua ${lockedSkipped} phiếu thuộc kỳ tăng ca đã khóa.` } : {}),
        });
      } else if (ev.topic === 'LEAVE_REQUEST') {
        const { items } = leaveRequestBatchPayloadSchema.parse(ev.payload);
        const systemUserId = await resolveSystemActorUserId();
        let applied = 0;
        let lockedSkipped = 0;

        for (const item of items) {
          if (isIgnoredEmployeeCode(item.employeeCode)) continue;
          const emp = await resolveBdEmployeeByCodeOrName(bdDept.id, item.employeeCode, item.fullName);
          if (!emp) continue;

          const y = Number(item.workDate.slice(0, 4)) || 2027;
          const week = getWeekByDate(item.workDate, y) ?? getWeekByDate(item.workDate, y + 1);
          if (week) {
            const lockRec = await prisma.weekDepartmentLock.findUnique({
              where: {
                uq_year_week_dept_lock: {
                  year: week.year,
                  weekNumber: week.weekNumber,
                  departmentId: bdDept.id,
                },
              },
            });
            const resolvedLock = resolveDepartmentWeekLock({
              week,
              todayYMD: getTodayVN(),
              role: 'DEPARTMENT_MANAGER',
              lockRecord: lockRec,
              canEditPastWeek: false,
            });
            if (!resolvedLock.canEdit) {
              lockedSkipped += 1;
              continue;
            }
          }

          const existing = await prisma.leaveRequest.findUnique({
            where: { externalSyncId: item.externalSyncId },
          });
          if (item.deleted) {
            if (existing) {
              await prisma.$transaction(async (tx) => {
                await tx.leaveRequest.delete({ where: { id: existing.id } });
                if (existing.requestedShiftCode === 'NBG') {
                  await recomputeEmployeeCompOffBalance(tx, emp.id);
                }
                const curSched = await tx.dailySchedule.findUnique({
                  where: { uq_employee_work_date: { employeeId: emp.id, workDate: existing.workDate } },
                });
                if (
                  curSched &&
                  normalizeShiftCode(curSched.shiftCode).toUpperCase() ===
                    normalizeShiftCode(existing.requestedShiftCode).toUpperCase()
                ) {
                  await tx.dailySchedule.delete({ where: { id: curSched.id } });
                  touchedTopics.add('schedules');
                }
              });
              await createHrNotification({
                category: 'LEAVE',
                eventType: 'LEAVE_CANCELLED',
                referenceType: 'LeaveRequest',
                referenceId: existing.id,
                departmentId: bdDept.id,
                departmentCode: bdDept.code,
                actorName: SYNC_ACTOR_NAME,
                employeeName: emp.fullName,
                employeeCode: emp.employeeCode,
                workDate: existing.workDate,
                shiftCode: null,
                oldShiftCode: existing.requestedShiftCode,
                title: `${bdDept.code}: ${SYNC_ACTOR_NAME} đã xóa đơn nghỉ ${existing.requestedShiftCode} của ${emp.fullName}`,
                message: `Ngày ${formatDMY(item.workDate)} · Đơn nghỉ đã bị xóa bên Bot Bảo Dưỡng.`,
              });
              touchedTopics.add('notifications');
              applied += 1;
            }
            continue;
          }

          const hrmStatus =
            item.status === 'APPROVED'
              ? 'APPROVED'
              : item.status === 'REJECTED'
                ? 'REJECTED'
                : item.status === 'CANCELLED'
                  ? 'CANCELLED'
                  : 'PENDING_HR';
          const workDateObj = parseYMD(item.workDate);

          const savedLeave = await prisma.$transaction(async (tx) => {
            const lr = await tx.leaveRequest.upsert({
              where: { externalSyncId: item.externalSyncId },
              create: {
                employeeId: emp.id,
                departmentId: bdDept.id,
                workDate: workDateObj,
                year: week?.year ?? y,
                weekNumber: week?.weekNumber ?? 1,
                requestedShiftCode: item.requestedShiftCode,
                compOffHours:
                  item.compOffHours !== null && item.compOffHours !== undefined
                    ? new Prisma.Decimal(item.compOffHours)
                    : null,
                reason: item.reason?.trim() || 'Đồng bộ từ Bot Bảo Dưỡng',
                status: hrmStatus,
                requestedById: systemUserId,
                hrReviewNote: item.reviewNote ?? null,
                externalSyncId: item.externalSyncId,
              },
              update: {
                workDate: workDateObj,
                year: week?.year ?? y,
                weekNumber: week?.weekNumber ?? 1,
                requestedShiftCode: item.requestedShiftCode,
                compOffHours:
                  item.compOffHours !== null && item.compOffHours !== undefined
                    ? new Prisma.Decimal(item.compOffHours)
                    : null,
                reason: item.reason?.trim() || 'Đồng bộ từ Bot Bảo Dưỡng',
                status: hrmStatus,
                hrReviewNote: item.reviewNote ?? null,
              },
            });
            if (item.requestedShiftCode === 'NBG') {
              await recomputeEmployeeCompOffBalance(tx, emp.id);
            }
            // Keep HRM daily_schedules in sync with Bot BD leave request status (no outbound echo!)
            if (hrmStatus === 'APPROVED') {
              const deptRules: ShiftRuleInput[] = bdDept.shiftRules.map((r) => ({
                shiftCode: r.shiftCode,
                category: r.category,
                countsAsWork: r.countsAsWork,
                workDaysWeight: Number(r.workDaysWeight),
                countsAsLunch: r.countsAsLunch,
                countsAsDinner: r.countsAsDinner,
                description: r.description,
              }));
              const evShift = evaluateShift({
                departmentCode: bdDept.code,
                rawShiftCode: item.requestedShiftCode,
                departmentRules: deptRules,
                includeInLunch: emp.includeInLunch,
                includeInDinner: emp.includeInDinner,
              });
              await tx.dailySchedule.upsert({
                where: { uq_employee_work_date: { employeeId: emp.id, workDate: workDateObj } },
                update: {
                  shiftCode: evShift.normalizedCode,
                  isWorking: evShift.isWorking,
                  workUnits: new Prisma.Decimal(evShift.workUnits),
                  hasLunch: evShift.hasLunch,
                  hasDinner: evShift.hasDinner,
                  isManualMealOverride: false,
                  cellNote: item.reason?.trim() || null,
                },
                create: {
                  employeeId: emp.id,
                  workDate: workDateObj,
                  shiftCode: evShift.normalizedCode,
                  isWorking: evShift.isWorking,
                  workUnits: new Prisma.Decimal(evShift.workUnits),
                  hasLunch: evShift.hasLunch,
                  hasDinner: evShift.hasDinner,
                  isManualMealOverride: false,
                  cellNote: item.reason?.trim() || null,
                },
              });
              touchedTopics.add('schedules');
            } else if (
              existing?.status === 'APPROVED' &&
              (hrmStatus === 'CANCELLED' || hrmStatus === 'REJECTED')
            ) {
              const curSched = await tx.dailySchedule.findUnique({
                where: { uq_employee_work_date: { employeeId: emp.id, workDate: workDateObj } },
              });
              if (
                curSched &&
                normalizeShiftCode(curSched.shiftCode).toUpperCase() ===
                  normalizeShiftCode(existing.requestedShiftCode).toUpperCase()
              ) {
                await tx.dailySchedule.delete({ where: { id: curSched.id } });
                touchedTopics.add('schedules');
              }
            }
            return lr;
          });
          const lrEventType =
            hrmStatus === 'APPROVED'
              ? 'LEAVE_APPROVED_BY_MANAGER'
              : hrmStatus === 'REJECTED'
                ? 'LEAVE_REJECTED'
                : hrmStatus === 'CANCELLED'
                  ? 'LEAVE_CANCELLED'
                  : 'LEAVE_REQUEST_SUBMITTED';
          const lrActionLabel =
            hrmStatus === 'APPROVED'
              ? 'đã duyệt nghỉ'
              : hrmStatus === 'REJECTED'
                ? 'đã từ chối nghỉ'
                : hrmStatus === 'CANCELLED'
                  ? 'đã hủy nghỉ'
                  : 'đã gửi đơn nghỉ';
          await createHrNotification({
            category: 'LEAVE',
            eventType: lrEventType,
            referenceType: 'LeaveRequest',
            referenceId: savedLeave.id,
            departmentId: bdDept.id,
            departmentCode: bdDept.code,
            actorName: SYNC_ACTOR_NAME,
            employeeName: emp.fullName,
            employeeCode: emp.employeeCode,
            workDate: workDateObj,
            shiftCode: hrmStatus === 'CANCELLED' ? null : item.requestedShiftCode,
            oldShiftCode: existing?.requestedShiftCode ?? null,
            title: `${bdDept.code}: ${SYNC_ACTOR_NAME} ${lrActionLabel} ${item.requestedShiftCode} cho ${emp.fullName}`,
            message: `Ngày ${formatDMY(item.workDate)} · Lý do: ${item.reason?.trim() || 'Đồng bộ từ Bot Bảo Dưỡng'}${item.reviewNote ? ` · Ghi chú: ${item.reviewNote}` : ''}.`,
          });
          touchedTopics.add('notifications');
          applied += 1;
        }
        if (applied > 0) touchedTopics.add('leave_requests');
        results.push({
          eventId: ev.eventId,
          topic: ev.topic,
          status: lockedSkipped > 0 && applied === 0 ? 'LOCKED' : 'APPLIED',
          appliedCount: applied,
          ...(lockedSkipped > 0 ? { message: `Bỏ qua ${lockedSkipped} đơn thuộc tuần đã khóa.` } : {}),
        });
      } else if (ev.topic === 'LEAVE_CONFIG') {
        const { items } = leaveConfigBatchPayloadSchema.parse(ev.payload);
        let applied = 0;
        for (const item of items) {
          if (isIgnoredEmployeeCode(item.employeeCode)) continue;
          const emp = await resolveBdEmployeeByCodeOrName(bdDept.id, item.employeeCode, item.fullName);
          if (!emp) continue;
          await prisma.$transaction(async (tx) => {
            if (item.contractDate !== undefined) {
              await tx.employee.update({
                where: { id: emp.id },
                data: { contractDate: item.contractDate ? parseYMD(item.contractDate) : null },
              });
            }
            await tx.employeeAnnualLeaveConfig.upsert({
              where: { uq_employee_leave_year: { employeeId: emp.id, year: item.year } },
              create: {
                employeeId: emp.id,
                year: item.year,
                annualEntitlement: new Prisma.Decimal(item.annualEntitlementDays ?? 12),
                seniorityDaysOverride:
                  item.seniorityDaysOverride !== null && item.seniorityDaysOverride !== undefined
                    ? new Prisma.Decimal(item.seniorityDaysOverride)
                    : null,
                carryOverDays: new Prisma.Decimal(Math.max(0, Math.min(2, item.carryOverDays ?? 0))),
                carryOverExpiryDate: parseYMD(item.carryOverExpiryDate ?? `${item.year}-03-31`),
                notes: item.notes ?? null,
              },
              update: {
                ...(item.annualEntitlementDays !== undefined
                  ? { annualEntitlement: new Prisma.Decimal(item.annualEntitlementDays) }
                  : {}),
                ...(item.seniorityDaysOverride !== undefined
                  ? {
                      seniorityDaysOverride:
                        item.seniorityDaysOverride !== null
                          ? new Prisma.Decimal(item.seniorityDaysOverride)
                          : null,
                    }
                  : {}),
                ...(item.carryOverDays !== undefined
                  ? { carryOverDays: new Prisma.Decimal(Math.max(0, Math.min(2, item.carryOverDays))) }
                  : {}),
                ...(item.carryOverExpiryDate
                  ? { carryOverExpiryDate: parseYMD(item.carryOverExpiryDate) }
                  : {}),
                ...(item.notes !== undefined ? { notes: item.notes ?? null } : {}),
              },
            });
          });
          applied += 1;
        }
        if (applied > 0) touchedTopics.add('leave_ledger');
        results.push({ eventId: ev.eventId, topic: ev.topic, status: 'APPLIED', appliedCount: applied });
      } else if (ev.topic === 'SHIFT_RULES') {
        const p = shiftRulesPayloadSchema.parse(ev.payload);
        let appliedCount = 0;
        await prisma.$transaction(async (tx) => {
          if (p.mealConfig) {
            await tx.department.update({
              where: { id: bdDept.id },
              data: {
                extraLunchPerDay: Math.max(0, Math.round(p.mealConfig.extraLunchPerDay)),
                extraDinnerPerDay: Math.max(0, Math.round(p.mealConfig.extraDinnerPerDay)),
              },
            });
            appliedCount += 1;
          }
          if (p.mode === 'REPLACE_ALL' && p.rules && p.rules.length > 0) {
            const activeRules = p.rules.filter((r) => r.isActive !== false);
            await tx.departmentShiftRule.deleteMany({ where: { departmentId: bdDept.id } });
            await tx.departmentShiftRule.createMany({
              data: activeRules.map((r, idx) => ({
                departmentId: bdDept.id,
                shiftCode: r.shiftCode.trim(),
                category: r.category,
                countsAsWork: r.countsAsWork,
                workDaysWeight: new Prisma.Decimal(r.workDaysWeight),
                countsAsLunch: r.countsAsLunch,
                countsAsDinner: r.countsAsDinner,
                description: r.description?.trim() || null,
                sortOrder: r.sortOrder ?? idx + 1,
              })),
            });
            appliedCount += activeRules.length;
          }
        });
        touchedTopics.add('departments');
        touchedTopics.add('schedules');
        touchedTopics.add('timesheets');
        touchedTopics.add('leave_ledger');
        results.push({ eventId: ev.eventId, topic: ev.topic, status: 'APPLIED', appliedCount });
      } else if (ev.topic === 'EMPLOYEES') {
        const { items } = employeesBatchPayloadSchema.parse(ev.payload);
        let applied = 0;
        for (const item of items) {
          if (isIgnoredEmployeeCode(item.employeeCode)) continue;
          const prevCode = item.previousEmployeeCode?.trim();
          let existing = prevCode
            ? await prisma.employee.findFirst({
                where: {
                  departmentId: bdDept.id,
                  employeeCode: { equals: prevCode, mode: 'insensitive' },
                },
              })
            : null;
          if (!existing) {
            existing = await resolveBdEmployeeByCodeOrName(
              bdDept.id,
              item.employeeCode,
              item.fullName,
            );
          }

          if (item.deleted) {
            if (existing) {
              await prisma.employee.update({
                where: { id: existing.id },
                data: { status: 'RESIGNED', resignDate: new Date() },
              });
              applied += 1;
            }
            continue;
          }

          if (!existing) {
            // Check code conflict across other departments before creating
            const globalDup = await prisma.employee.findFirst({
              where: { employeeCode: { equals: item.employeeCode.trim(), mode: 'insensitive' } },
            });
            if (globalDup) continue;
            await prisma.employee.create({
              data: {
                employeeCode: item.employeeCode.trim().toUpperCase(),
                fullName: item.fullName.trim(),
                departmentId: bdDept.id,
                position: item.position?.trim() || 'Nhân viên',
                teamName: item.teamName?.trim() || null,
                phone: item.phone?.trim() || null,
                contractDate: item.contractDate ? parseYMD(item.contractDate) : null,
                includeInLunch: item.includeInLunch ?? true,
                includeInDinner: item.includeInDinner ?? true,
                status: item.hrmStatus ?? (item.isActive ? 'ACTIVE' : 'INACTIVE'),
                sortOrder: item.sortOrder ?? 0,
              },
            });
            applied += 1;
          } else {
            await prisma.employee.update({
              where: { id: existing.id },
              data: {
                employeeCode: item.employeeCode.trim().toUpperCase(),
                fullName: item.fullName.trim(),
                ...(item.position !== undefined ? { position: item.position?.trim() || 'Nhân viên' } : {}),
                ...(item.teamName !== undefined ? { teamName: item.teamName?.trim() || null } : {}),
                ...(item.phone !== undefined ? { phone: item.phone?.trim() || null } : {}),
                ...(item.contractDate !== undefined
                  ? { contractDate: item.contractDate ? parseYMD(item.contractDate) : null }
                  : {}),
                ...(item.includeInLunch !== undefined ? { includeInLunch: item.includeInLunch } : {}),
                ...(item.includeInDinner !== undefined ? { includeInDinner: item.includeInDinner } : {}),
                ...(item.sortOrder !== undefined ? { sortOrder: item.sortOrder } : {}),
                status:
                  item.hrmStatus ??
                  (item.isActive
                    ? existing.status === 'MATERNITY_LEAVE'
                      ? 'MATERNITY_LEAVE'
                      : 'ACTIVE'
                    : existing.status === 'RESIGNED'
                      ? 'RESIGNED'
                      : 'INACTIVE'),
              },
            });
            applied += 1;
          }
        }
        if (applied > 0) {
          touchedTopics.add('employees');
          touchedTopics.add('schedules');
        }
        results.push({ eventId: ev.eventId, topic: ev.topic, status: 'APPLIED', appliedCount: applied });
      } else {
        results.push({
          eventId: ev.eventId,
          topic: ev.topic,
          status: 'SKIPPED',
          message: `Topic ${ev.topic} will be handled in Phase 3/4.`,
        });
      }
    } catch (err) {
      results.push({
        eventId: ev.eventId,
        topic: ev.topic,
        status: 'ERROR',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (touchedTopics.size > 0) {
    void bumpRealtimeTopics(Array.from(touchedTopics), { summary: 'BOT_BAODUONG_SYNC' }).catch(
      () => undefined,
    );
  }
  return results;
}

export async function getBdSnapshot(from: string, to: string) {
  const bdDept = await resolveBdDepartment();
  if (!bdDept) {
    throw new Error(`Không tìm thấy bộ phận "${getBotBdDepartmentCode()}" trên HRM_System.`);
  }
  const fromObj = parseYMD(from);
  const toObj = parseYMD(to);

  const [weekLocksRaw, tsLocksRaw, otLocksRaw, schedulesRaw, timesheetsRaw, overtimeRaw, carryOversRaw, leaveRequestsRaw, leaveConfigsRaw, employeesRaw] = await Promise.all([
    prisma.weekDepartmentLock.findMany({ where: { departmentId: bdDept.id } }),
    prisma.timesheetPeriodLock.findMany(),
    prisma.overtimePeriodLock.findMany(),
    prisma.dailySchedule.findMany({
      where: {
        employee: { departmentId: bdDept.id },
        workDate: { gte: fromObj, lte: toObj },
      },
      include: { employee: { select: { employeeCode: true, fullName: true } } },
    }),
    prisma.timesheetEntry.findMany({
      where: {
        employee: { departmentId: bdDept.id },
        workDate: { gte: fromObj, lte: toObj },
        isManualOverride: true,
      },
      include: { employee: { select: { employeeCode: true, fullName: true } } },
    }),
    prisma.overtimeRecord.findMany({
      where: {
        departmentId: bdDept.id,
        workDate: { gte: fromObj, lte: toObj },
      },
      include: { employee: { select: { employeeCode: true, fullName: true } } },
    }),
    prisma.employeeOvertimeCarryOver.findMany({
      where: { employee: { departmentId: bdDept.id } },
      include: { employee: { select: { employeeCode: true, fullName: true } } },
    }),
    prisma.leaveRequest.findMany({
      where: {
        departmentId: bdDept.id,
        workDate: { gte: fromObj, lte: toObj },
      },
      include: {
        employee: { select: { employeeCode: true, fullName: true } },
        department: { select: { code: true } },
      },
    }),
    prisma.employeeAnnualLeaveConfig.findMany({
      where: { employee: { departmentId: bdDept.id } },
      include: { employee: { select: { employeeCode: true, fullName: true, contractDate: true } } },
    }),
    prisma.employee.findMany({
      where: { departmentId: bdDept.id },
      orderBy: [{ sortOrder: 'asc' }, { employeeCode: 'asc' }],
    }),
  ]);

  const weekLocks = weekLocksRaw
    .map((l) => {
      const w = getWeekByDate(`${l.year}-01-01`, l.year);
      void w;
      const start = getWeekStartByNumber(l.year, l.weekNumber);
      if (!start) return null;
      return {
        weekStart: start,
        year: l.year,
        weekNumber: l.weekNumber,
        status: l.status,
        reason: l.reason,
        updatedAt: l.updatedAt.toISOString(),
      };
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  return {
    departmentCode: bdDept.code,
    from,
    to,
    weekLocks,
    timesheetLocks: tsLocksRaw.map((l) => ({
      year: l.year,
      month: l.month,
      isLocked: l.isLocked,
      note: l.note,
      updatedAt: l.updatedAt.toISOString(),
    })),
    overtimeLocks: otLocksRaw.map((l) => ({
      year: l.year,
      month: l.month,
      isLocked: l.isLocked,
      note: l.note,
      updatedAt: l.updatedAt.toISOString(),
    })),
    schedules: schedulesRaw
      .filter((s) => !isIgnoredEmployeeCode(s.employee.employeeCode))
      .map((s) => ({
        employeeCode: s.employee.employeeCode,
        fullName: s.employee.fullName,
        workDate: formatYMD(s.workDate),
        shiftCode: s.shiftCode,
        cellNote: s.cellNote,
        hasLunch: s.hasLunch,
        hasDinner: s.hasDinner,
        isManualMealOverride: s.isManualMealOverride,
        updatedAt: s.updatedAt.toISOString(),
      })),
    timesheets: timesheetsRaw
      .filter((t) => !isIgnoredEmployeeCode(t.employee.employeeCode))
      .map((t) => ({
        employeeCode: t.employee.employeeCode,
        fullName: t.employee.fullName,
        workDate: formatYMD(t.workDate),
        symbol: t.symbol,
        sourceCode: t.sourceCode,
        note: t.note,
        isManualOverride: t.isManualOverride,
        updatedAt: t.updatedAt.toISOString(),
      })),
    overtime: [
      ...carryOversRaw
        .filter((co) => !isIgnoredEmployeeCode(co.employee.employeeCode))
        .map((co) => ({
          kind: 'CARRYOVER' as const,
          employeeCode: co.employee.employeeCode,
          fullName: co.employee.fullName,
          year: co.year,
          carryOverHours: Number(co.carryOverHours),
          note: co.note,
          updatedAt: co.updatedAt.toISOString(),
        })),
      ...overtimeRaw
        .filter(
          (r) =>
            !isIgnoredEmployeeCode(r.employee.employeeCode) &&
            (r.entryType === 'COMP_OFF_DEDUCT' || r.compensationType === 'COMP_OFF'),
        )
        .map((r) => {
          const extId = r.externalSyncId ?? `hrm-ot:${r.id}`;
          const status = (r.status === 'PENDING_HR' ? 'PENDING' : r.status === 'REJECTED' ? 'REJECTED' : 'APPROVED') as
            | 'PENDING'
            | 'APPROVED'
            | 'REJECTED';
          if (r.entryType === 'COMP_OFF_DEDUCT') {
            return {
              kind: 'COMP_OFF_DEDUCT' as const,
              externalSyncId: extId,
              employeeCode: r.employee.employeeCode,
              fullName: r.employee.fullName,
              workDate: formatYMD(r.workDate),
              hours: Number(r.hours),
              reason: r.reason,
              status,
              rejectionReason: r.reviewNote,
              updatedAt: r.updatedAt.toISOString(),
            };
          }
          return {
            kind: 'OVERTIME_RECORD' as const,
            externalSyncId: extId,
            employeeCode: r.employee.employeeCode,
            fullName: r.employee.fullName,
            workDate: formatYMD(r.workDate),
            startTime: r.startTime,
            endTime: r.endTime,
            hours: Number(r.hours),
            workDescription: r.reason,
            status,
            rejectionReason: r.reviewNote,
            updatedAt: r.updatedAt.toISOString(),
          };
        }),
    ],
    leaveRequests: leaveRequestsRaw
      .map((lr) => mapHrmLeaveToSyncItem(lr))
      .filter((x): x is LeaveRequestSyncItemPayload => Boolean(x)),
    leaveConfigs: leaveConfigsRaw
      .filter((c) => !isIgnoredEmployeeCode(c.employee.employeeCode))
      .map((c) => ({
        employeeCode: c.employee.employeeCode,
        fullName: c.employee.fullName,
        year: c.year,
        contractDate: c.employee.contractDate ? formatYMD(c.employee.contractDate) : null,
        annualEntitlementDays: Number(c.annualEntitlement),
        seniorityDaysOverride:
          c.seniorityDaysOverride !== null ? Number(c.seniorityDaysOverride) : null,
        carryOverDays: Number(c.carryOverDays),
        carryOverExpiryDate: formatYMD(c.carryOverExpiryDate),
        notes: c.notes,
        updatedAt: c.updatedAt.toISOString(),
      })),
    mealConfig: {
      extraLunchPerDay: bdDept.extraLunchPerDay,
      extraDinnerPerDay: bdDept.extraDinnerPerDay,
      updatedAt: bdDept.updatedAt.toISOString(),
    },
    shiftRules: [...bdDept.shiftRules]
      .sort((a, b) =>
        a.sortOrder !== b.sortOrder ? a.sortOrder - b.sortOrder : a.shiftCode.localeCompare(b.shiftCode),
      )
      .map((r) => ({
        shiftCode: r.shiftCode,
        category: r.category,
        countsAsWork: r.countsAsWork,
        workDaysWeight: Number(r.workDaysWeight),
        countsAsLunch: r.countsAsLunch,
        countsAsDinner: r.countsAsDinner,
        description: r.description,
        sortOrder: r.sortOrder,
        isActive: true,
      })),
    employees: employeesRaw
      .filter((e) => !isIgnoredEmployeeCode(e.employeeCode))
      .map((e) => mapHrmEmployeeToSyncItem(e)),
  };
}

function getWeekStartByNumber(year: number, weekNumber: number): string | null {
  const jan1 = new Date(Date.UTC(year, 0, 1));
  const jan1MonIdx = (jan1.getUTCDay() + 6) % 7;
  const firstMonday = new Date(jan1.getTime() - jan1MonIdx * 86_400_000);
  const target = new Date(firstMonday.getTime() + (weekNumber - 1) * 7 * 86_400_000);
  return formatYMD(target);
}
