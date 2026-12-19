import { z } from 'zod';

export type BackupFormat = 'gzip' | 'json';
export type RestoreMode = 'MERGE_UPSERT' | 'REPLACE_YEAR';

export interface BackupOptions {
  year?: number;
  includeUsers?: boolean;
  includeAuditLogs?: boolean;
}

export interface BackupCounts {
  departments: number;
  shiftRules: number;
  employees: number;
  users: number;
  schedules: number;
  weeklyMetas: number;
  weekLocks: number;
  scheduleAuditLogs: number;
  overtimeRecords: number;
  timesheetEntries: number;
  timesheetEmployeeNotes?: number;
  timesheetPeriodLocks: number;
}

export interface BackupDataPayload {
  departments: Array<Record<string, unknown>>;
  shiftRules: Array<Record<string, unknown>>;
  employees: Array<Record<string, unknown>>;
  users: Array<Record<string, unknown>>;
  schedules: Array<Record<string, unknown>>;
  weeklyMetas: Array<Record<string, unknown>>;
  weekLocks: Array<Record<string, unknown>>;
  scheduleAuditLogs: Array<Record<string, unknown>>;
  overtimeRecords?: Array<Record<string, unknown>>;
  timesheetEntries?: Array<Record<string, unknown>>;
  timesheetEmployeeNotes?: Array<Record<string, unknown>>;
  timesheetPeriodLocks?: Array<Record<string, unknown>>;
}

export interface BackupPayloadV2 {
  schemaVersion: 2;
  app: 'hrm-schedule-system';
  exportedAt: string;
  year: number;
  options: {
    includeUsers: boolean;
    includeAuditLogs: boolean;
  };
  counts: BackupCounts;
  checksum: string;
  data: BackupDataPayload;
}

export interface ParsedBackupResult {
  schemaVersion: 1 | 2;
  exportedAt: string;
  year: number;
  checksum: string | null;
  checksumValid: boolean | null;
  counts: BackupCounts;
  data: BackupDataPayload;
}

export interface RestorePreviewResult {
  schemaVersion: 1 | 2;
  exportedAt: string;
  year: number;
  checksum: string | null;
  checksumValid: boolean | null;
  fileCounts: BackupCounts;
  currentDbCounts: BackupCounts;
}

export interface RestoreExecutionResult {
  mode: RestoreMode;
  year: number;
  durationMs: number;
  restored: BackupCounts;
}

const recordArraySchema = z.array(z.record(z.unknown()));

export const backupFileSchema = z.object({
  schemaVersion: z.union([z.literal(1), z.literal(2)]).optional(),
  app: z.string().optional(),
  exportedAt: z.string().min(1),
  year: z.coerce.number().int().min(2020).max(2100),
  options: z
    .object({
      includeUsers: z.boolean().optional(),
      includeAuditLogs: z.boolean().optional(),
    })
    .optional(),
  counts: z.record(z.number()).optional(),
  checksum: z.string().optional(),
  data: z.object({
    departments: recordArraySchema,
    shiftRules: recordArraySchema,
    employees: recordArraySchema,
    users: recordArraySchema.optional().default([]),
    schedules: recordArraySchema,
    weeklyMetas: recordArraySchema,
    weekLocks: recordArraySchema,
    scheduleAuditLogs: recordArraySchema.optional().default([]),
    overtimeRecords: recordArraySchema.optional().default([]),
    timesheetEntries: recordArraySchema.optional().default([]),
    timesheetEmployeeNotes: recordArraySchema.optional().default([]),
    timesheetPeriodLocks: recordArraySchema.optional().default([]),
  }),
});
