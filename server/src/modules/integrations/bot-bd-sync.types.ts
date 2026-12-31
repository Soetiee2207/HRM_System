import { z } from 'zod';

export const SYNC_ORIGIN_SCHEMA = z.enum(['BOT_BAODUONG', 'HRM_SYSTEM']);
export const SYNC_TOPIC_SCHEMA = z.enum([
  'LOCKS',
  'WORK_SCHEDULE',
  'TIMESHEET',
  'OVERTIME',
  'LEAVE_REQUEST',
  'LEAVE_CONFIG',
  'SHIFT_RULES',
  'EMPLOYEES',
]);

export const lockEventPayloadSchema = z.discriminatedUnion('lockType', [
  z.object({
    lockType: z.literal('WEEK'),
    departmentCode: z.string().trim().min(1),
    weekStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    weekKey: z.string().trim().min(1).optional(),
    year: z.number().int().min(2000).max(2100).optional(),
    weekNumber: z.number().int().min(1).max(53).optional(),
    status: z.enum(['LOCKED', 'UNLOCKED', 'AUTO']),
    reason: z.string().max(255).nullish(),
    updatedAt: z.string(),
  }),
  z.object({
    lockType: z.literal('TIMESHEET'),
    departmentCode: z.string().trim().min(1).nullish(),
    year: z.number().int().min(2000).max(2100),
    month: z.number().int().min(1).max(12),
    periodKey: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
    isLocked: z.boolean(),
    note: z.string().max(255).nullish(),
    updatedAt: z.string(),
  }),
  z.object({
    lockType: z.literal('OVERTIME'),
    departmentCode: z.string().trim().min(1).nullish(),
    year: z.number().int().min(2000).max(2100),
    month: z.number().int().min(1).max(12),
    isLocked: z.boolean(),
    note: z.string().max(255).nullish(),
    updatedAt: z.string(),
  }),
]);
export type LockEventPayload = z.infer<typeof lockEventPayloadSchema>;

export const workScheduleCellEventSchema = z.object({
  employeeCode: z.string().trim().min(1),
  fullName: z.string().trim().min(1).optional(),
  workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  shiftCode: z.string().max(40),
  cellNote: z.string().max(255).nullish(),
  hasLunch: z.boolean().nullish(),
  hasDinner: z.boolean().nullish(),
  isManualMealOverride: z.boolean().optional(),
  deleted: z.boolean().optional(),
  updatedAt: z.string(),
});
export type WorkScheduleCellEventPayload = z.infer<typeof workScheduleCellEventSchema>;

export const timesheetCellEventSchema = z.object({
  employeeCode: z.string().trim().min(1),
  fullName: z.string().trim().min(1).optional(),
  workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  symbol: z.string().max(20).optional(),
  sourceCode: z.string().max(40).nullish(),
  note: z.string().max(255).nullish(),
  isManualOverride: z.boolean().optional(),
  deleted: z.boolean().optional(),
  updatedAt: z.string(),
});
export type TimesheetCellEventPayload = z.infer<typeof timesheetCellEventSchema>;

export const syncEventEnvelopeSchema = z.object({
  eventId: z.string().trim().min(1).max(120),
  origin: SYNC_ORIGIN_SCHEMA,
  topic: SYNC_TOPIC_SCHEMA,
  occurredAt: z.string(),
  payload: z.unknown(),
});
export type SyncEventEnvelope = z.infer<typeof syncEventEnvelopeSchema>;

export const syncBatchBodySchema = z.object({
  events: z.array(syncEventEnvelopeSchema).min(1).max(500),
});

export const workScheduleBatchPayloadSchema = z.object({
  items: z.array(workScheduleCellEventSchema).min(1).max(500),
});

export const timesheetBatchPayloadSchema = z.object({
  items: z.array(timesheetCellEventSchema).min(1).max(500),
});

export const overtimeSyncItemSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('OVERTIME_RECORD'),
    externalSyncId: z.string().trim().min(1).max(120),
    employeeCode: z.string().trim().min(1),
    fullName: z.string().trim().min(1).optional(),
    workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    startTime: z.string().max(10).nullish(),
    endTime: z.string().max(10).nullish(),
    hours: z.number().nonnegative().max(24),
    workDescription: z.string().max(500),
    status: z.enum(['PENDING', 'APPROVED', 'REJECTED']),
    rejectionReason: z.string().max(500).nullish(),
    deleted: z.boolean().optional(),
    updatedAt: z.string(),
  }),
  z.object({
    kind: z.literal('COMP_OFF_DEDUCT'),
    externalSyncId: z.string().trim().min(1).max(120),
    employeeCode: z.string().trim().min(1),
    fullName: z.string().trim().min(1).optional(),
    workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    hours: z.number().nonnegative().max(200),
    reason: z.string().max(500),
    status: z.enum(['PENDING', 'APPROVED', 'REJECTED']),
    rejectionReason: z.string().max(500).nullish(),
    deleted: z.boolean().optional(),
    updatedAt: z.string(),
  }),
  z.object({
    kind: z.literal('CARRYOVER'),
    employeeCode: z.string().trim().min(1),
    fullName: z.string().trim().min(1).optional(),
    year: z.number().int().min(2000).max(2100),
    carryOverHours: z.number().min(-500).max(500),
    note: z.string().max(255).nullish(),
    updatedAt: z.string(),
  }),
]);
export type OvertimeSyncItemPayload = z.infer<typeof overtimeSyncItemSchema>;

export const overtimeBatchPayloadSchema = z.object({
  items: z.array(overtimeSyncItemSchema).min(1).max(500),
});

export const leaveRequestSyncItemSchema = z.object({
  externalSyncId: z.string().trim().min(1).max(120),
  employeeCode: z.string().trim().min(1),
  fullName: z.string().trim().min(1).optional(),
  workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  requestedShiftCode: z.string().trim().min(1).max(40),
  leaveType: z
    .enum([
      'WEEKLY',
      'ANNUAL',
      'UNPAID',
      'COMPENSATORY',
      'HOLIDAY_COMP',
      'WEEKLY_COMP',
      'INSURANCE',
      'MATERNITY',
      'BUSINESS_TRIP',
      'HOLIDAY',
      'REGIME',
    ])
    .optional(),
  session: z.enum(['MORNING', 'AFTERNOON', 'FULL_DAY']).optional(),
  compOffHours: z.number().nonnegative().max(24).nullish(),
  reason: z.string().max(1000).nullish(),
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED']),
  reviewNote: z.string().max(500).nullish(),
  deleted: z.boolean().optional(),
  updatedAt: z.string(),
});
export type LeaveRequestSyncItemPayload = z.infer<typeof leaveRequestSyncItemSchema>;

export const leaveRequestBatchPayloadSchema = z.object({
  items: z.array(leaveRequestSyncItemSchema).min(1).max(500),
});

export const leaveConfigSyncItemSchema = z.object({
  employeeCode: z.string().trim().min(1),
  fullName: z.string().trim().min(1).optional(),
  year: z.number().int().min(2000).max(2100),
  contractDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
  annualEntitlementDays: z.number().min(0).max(40).optional(),
  seniorityDaysOverride: z.number().min(0).max(20).nullish(),
  carryOverDays: z.number().min(0).max(10).optional(),
  carryOverExpiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
  notes: z.string().max(500).nullish(),
  updatedAt: z.string(),
});
export type LeaveConfigSyncItemPayload = z.infer<typeof leaveConfigSyncItemSchema>;

export const leaveConfigBatchPayloadSchema = z.object({
  items: z.array(leaveConfigSyncItemSchema).min(1).max(500),
});

export const shiftRuleSyncItemSchema = z.object({
  shiftCode: z.string().trim().min(1).max(40),
  category: z.enum([
    'WORK',
    'WEEKLY_OFF',
    'ANNUAL_LEAVE',
    'COMP_OFF',
    'HOLIDAY',
    'UNPAID_LEAVE',
    'SICK_LEAVE',
    'BUSINESS_TRIP',
  ]),
  countsAsWork: z.boolean(),
  workDaysWeight: z.number().min(0).max(3),
  countsAsLunch: z.boolean(),
  countsAsDinner: z.boolean(),
  timesheetSymbol: z.string().max(20).nullish(),
  leaveLedgerBucket: z.string().max(20).nullish(),
  description: z.string().max(255).nullish(),
  sortOrder: z.number().int().min(0).max(9999).default(0),
  isActive: z.boolean().optional(),
});
export type ShiftRuleSyncItemPayload = z.infer<typeof shiftRuleSyncItemSchema>;

export const shiftRulesPayloadSchema = z.object({
  departmentCode: z.string().trim().min(1),
  mode: z.enum(['REPLACE_ALL', 'MEAL_CONFIG_ONLY']).default('REPLACE_ALL'),
  mealConfig: z
    .object({
      extraLunchPerDay: z.number().int().min(0).max(500),
      extraDinnerPerDay: z.number().int().min(0).max(500),
    })
    .optional(),
  rules: z.array(shiftRuleSyncItemSchema).optional(),
  updatedAt: z.string(),
});
export type ShiftRulesSyncPayload = z.infer<typeof shiftRulesPayloadSchema>;

export const employeeSyncItemSchema = z.object({
  employeeCode: z.string().trim().min(1).max(40),
  previousEmployeeCode: z.string().trim().max(40).nullish(),
  fullName: z.string().trim().min(1).max(150),
  position: z.string().max(120).nullish(),
  teamName: z.string().max(100).nullish(),
  phone: z.string().max(30).nullish(),
  contractDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
  includeInLunch: z.boolean().optional(),
  includeInDinner: z.boolean().optional(),
  isActive: z.boolean(),
  hrmStatus: z.enum(['ACTIVE', 'MATERNITY_LEAVE', 'INACTIVE', 'RESIGNED']).optional(),
  sortOrder: z.number().int().min(0).optional(),
  deleted: z.boolean().optional(),
  updatedAt: z.string(),
});
export type EmployeeSyncItemPayload = z.infer<typeof employeeSyncItemSchema>;

export const employeesBatchPayloadSchema = z.object({
  items: z.array(employeeSyncItemSchema).min(1).max(500),
});

export function isIgnoredEmployeeCode(code: string | null | undefined): boolean {
  if (!code) return true;
  const norm = code.trim().toLowerCase();
  return norm === '' || norm === 'admin';
}

export function verifySyncSecretConstantTime(
  provided: string | string[] | undefined,
  expected: string | null | undefined,
): boolean {
  if (!expected || expected.trim().length === 0) return false;
  const raw = Array.isArray(provided) ? provided[0] : provided;
  if (!raw || raw.trim().length === 0) return false;
  const a = Buffer.from(raw.trim(), 'utf8');
  const b = Buffer.from(expected.trim(), 'utf8');
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i]! ^ b[i]!;
  }
  return diff === 0;
}
