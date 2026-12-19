import crypto from 'node:crypto';
import zlib from 'node:zlib';
import {
  AuditAction,
  EmployeeStatus,
  EmploymentType,
  Gender,
  OvertimeCompensationType,
  OvertimeStatus,
  Prisma,
  Role,
  ShiftCategory,
  WeekLockStatus,
} from '@prisma/client';
import { prisma } from '../../config/db';
import { chunkArray } from '../../utils/batch.util';
import { Errors } from '../../utils/errors';
import { parseYMD } from '../../utils/week2027.util';
import {
  BackupCounts,
  BackupDataPayload,
  BackupFormat,
  BackupOptions,
  BackupPayloadV2,
  backupFileSchema,
  ParsedBackupResult,
  RestoreExecutionResult,
  RestoreMode,
  RestorePreviewResult,
} from './backup.types';

const DEFAULT_MAX_DECOMPRESSED_BYTES = 30 * 1024 * 1024; // 30MB

export function getYearScheduleDateRange(year: number) {
  return {
    startDate: parseYMD(`${year - 1}-12-28`),
    endDate: parseYMD(`${year + 1}-01-03`),
  };
}

export function computeBackupChecksum(data: BackupDataPayload): string {
  const normalized = JSON.parse(JSON.stringify(data));
  return crypto.createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
}

export function isGzipBuffer(buffer: Buffer): boolean {
  return buffer.length >= 2 && buffer[0] === 0x1f && buffer[1] === 0x8b;
}

export function serializeBackupPayload(
  payload: BackupPayloadV2,
  format: BackupFormat = 'gzip'
): Buffer {
  const jsonBuf = Buffer.from(JSON.stringify(payload), 'utf8');
  if (format === 'json') {
    return jsonBuf;
  }
  return zlib.gzipSync(jsonBuf, { level: 6 });
}

export function parseAndValidateBackupBuffer(
  buffer: Buffer,
  maxDecompressedBytes = DEFAULT_MAX_DECOMPRESSED_BYTES
): ParsedBackupResult {
  if (!buffer || buffer.length === 0) {
    throw Errors.validation('File sao lưu rỗng.');
  }

  let rawJsonText: string;
  if (isGzipBuffer(buffer)) {
    try {
      const decompressed = zlib.gunzipSync(buffer, {
        maxOutputLength: maxDecompressedBytes,
      });
      rawJsonText = decompressed.toString('utf8');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('buffer') || msg.includes('length') || msg.includes('maxOutputLength')) {
        throw Errors.validation('File nén vượt quá dung lượng giải nén tối đa cho phép.');
      }
      throw Errors.validation('Không thể giải nén file .gz. File có thể bị hỏng.');
    }
  } else {
    if (buffer.length > maxDecompressedBytes) {
      throw Errors.validation('File sao lưu vượt quá dung lượng tối đa cho phép.');
    }
    rawJsonText = buffer.toString('utf8');
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawJsonText);
  } catch {
    throw Errors.validation('Nội dung file không phải JSON hợp lệ.');
  }

  const validated = backupFileSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw Errors.validation(
      'Cấu trúc file sao lưu không đúng định dạng HRM Backup.',
      validated.error.flatten()
    );
  }

  const raw = validated.data;
  const schemaVersion: 1 | 2 = raw.schemaVersion === 2 ? 2 : 1;

  const data: BackupDataPayload = {
    departments: raw.data.departments,
    shiftRules: raw.data.shiftRules,
    employees: raw.data.employees,
    users: raw.data.users ?? [],
    schedules: raw.data.schedules,
    weeklyMetas: raw.data.weeklyMetas,
    weekLocks: raw.data.weekLocks,
    scheduleAuditLogs: raw.data.scheduleAuditLogs ?? [],
    overtimeRecords: raw.data.overtimeRecords ?? [],
    timesheetEntries: raw.data.timesheetEntries ?? [],
    timesheetEmployeeNotes: raw.data.timesheetEmployeeNotes ?? [],
    timesheetPeriodLocks: raw.data.timesheetPeriodLocks ?? [],
  };

  let checksumValid: boolean | null = null;
  if (raw.checksum) {
    const expected = computeBackupChecksum(data);
    checksumValid = raw.checksum.toLowerCase() === expected.toLowerCase();
    if (!checksumValid && parsedJson && typeof parsedJson === 'object' && 'data' in parsedJson) {
      const rawData = (parsedJson as { data: BackupDataPayload }).data;
      checksumValid =
        raw.checksum.toLowerCase() === computeBackupChecksum(rawData).toLowerCase();
    }
  } else if (schemaVersion === 2) {
    checksumValid = false;
  }

  const counts: BackupCounts = {
    departments: data.departments.length,
    shiftRules: data.shiftRules.length,
    employees: data.employees.length,
    users: data.users.length,
    schedules: data.schedules.length,
    weeklyMetas: data.weeklyMetas.length,
    weekLocks: data.weekLocks.length,
    scheduleAuditLogs: data.scheduleAuditLogs.length,
    overtimeRecords: data.overtimeRecords?.length ?? 0,
    timesheetEntries: data.timesheetEntries?.length ?? 0,
    timesheetEmployeeNotes: data.timesheetEmployeeNotes?.length ?? 0,
    timesheetPeriodLocks: data.timesheetPeriodLocks?.length ?? 0,
  };

  return {
    schemaVersion,
    exportedAt: raw.exportedAt,
    year: raw.year,
    checksum: raw.checksum ?? null,
    checksumValid,
    counts,
    data,
  };
}

export async function createBackupSnapshot(
  options: BackupOptions = {}
): Promise<BackupPayloadV2> {
  const year = options.year ?? 2027;
  const includeUsers = options.includeUsers === true;
  const includeAuditLogs = options.includeAuditLogs !== false;
  const { startDate, endDate } = getYearScheduleDateRange(year);

  const [
    departments,
    shiftRules,
    employees,
    users,
    schedules,
    weeklyMetas,
    weekLocks,
    scheduleAuditLogs,
    overtimeRecords,
    timesheetEntries,
    timesheetEmployeeNotes,
    timesheetPeriodLocks,
  ] = await Promise.all([
    prisma.department.findMany({ orderBy: { sortOrder: 'asc' } }),
    prisma.departmentShiftRule.findMany({ orderBy: { sortOrder: 'asc' } }),
    prisma.employee.findMany({ orderBy: [{ departmentId: 'asc' }, { sortOrder: 'asc' }] }),
    includeUsers
      ? prisma.user.findMany({
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            email: true,
            fullName: true,
            nickname: true,
            theme: true,
            role: true,
            departmentId: true,
            employeeId: true,
            isActive: true,
            lastLoginAt: true,
            createdAt: true,
            updatedAt: true,
          },
        })
      : Promise.resolve([]),
    prisma.dailySchedule.findMany({
      where: { workDate: { gte: startDate, lte: endDate } },
    }),
    prisma.weeklyEmployeeMeta.findMany({ where: { year } }),
    prisma.weekDepartmentLock.findMany({ where: { year } }),
    includeAuditLogs
      ? prisma.scheduleAuditLog.findMany({
          where: { year },
          orderBy: { createdAt: 'asc' },
        })
      : Promise.resolve([]),
    prisma.overtimeRecord.findMany({
      where: { year },
      orderBy: [{ workDate: 'asc' }, { createdAt: 'asc' }],
    }),
    prisma.timesheetEntry.findMany({
      where: { periodYear: year },
      orderBy: [{ workDate: 'asc' }],
    }),
    prisma.timesheetEmployeeNote.findMany({
      where: { periodYear: year },
      orderBy: [{ periodMonth: 'asc' }],
    }),
    prisma.timesheetPeriodLock.findMany({
      where: { year },
      orderBy: [{ month: 'asc' }],
    }),
  ]);

  const normalizedData = JSON.parse(
    JSON.stringify({
      departments,
      shiftRules,
      employees,
      users,
      schedules,
      weeklyMetas,
      weekLocks,
      scheduleAuditLogs,
      overtimeRecords,
      timesheetEntries,
      timesheetEmployeeNotes,
      timesheetPeriodLocks,
    })
  ) as BackupDataPayload;

  const checksum = computeBackupChecksum(normalizedData);

  return {
    schemaVersion: 2,
    app: 'hrm-schedule-system',
    exportedAt: new Date().toISOString(),
    year,
    options: {
      includeUsers,
      includeAuditLogs,
    },
    counts: {
      departments: normalizedData.departments.length,
      shiftRules: normalizedData.shiftRules.length,
      employees: normalizedData.employees.length,
      users: normalizedData.users.length,
      schedules: normalizedData.schedules.length,
      weeklyMetas: normalizedData.weeklyMetas.length,
      weekLocks: normalizedData.weekLocks.length,
      scheduleAuditLogs: normalizedData.scheduleAuditLogs.length,
      overtimeRecords: normalizedData.overtimeRecords?.length ?? 0,
      timesheetEntries: normalizedData.timesheetEntries?.length ?? 0,
      timesheetEmployeeNotes: normalizedData.timesheetEmployeeNotes?.length ?? 0,
      timesheetPeriodLocks: normalizedData.timesheetPeriodLocks?.length ?? 0,
    },
    checksum,
    data: normalizedData,
  };
}

export async function getCurrentDbCounts(year: number): Promise<BackupCounts> {
  const { startDate, endDate } = getYearScheduleDateRange(year);
  const [
    departments,
    shiftRules,
    employees,
    users,
    schedules,
    weeklyMetas,
    weekLocks,
    scheduleAuditLogs,
    overtimeRecords,
    timesheetEntries,
    timesheetEmployeeNotes,
    timesheetPeriodLocks,
  ] = await Promise.all([
    prisma.department.count(),
    prisma.departmentShiftRule.count(),
    prisma.employee.count(),
    prisma.user.count(),
    prisma.dailySchedule.count({ where: { workDate: { gte: startDate, lte: endDate } } }),
    prisma.weeklyEmployeeMeta.count({ where: { year } }),
    prisma.weekDepartmentLock.count({ where: { year } }),
    prisma.scheduleAuditLog.count({ where: { year } }),
    prisma.overtimeRecord.count({ where: { year } }),
    prisma.timesheetEntry.count({ where: { periodYear: year } }),
    prisma.timesheetEmployeeNote.count({ where: { periodYear: year } }),
    prisma.timesheetPeriodLock.count({ where: { year } }),
  ]);

  return {
    departments,
    shiftRules,
    employees,
    users,
    schedules,
    weeklyMetas,
    weekLocks,
    scheduleAuditLogs,
    overtimeRecords,
    timesheetEntries,
    timesheetEmployeeNotes,
    timesheetPeriodLocks,
  };
}

export async function previewBackupRestore(buffer: Buffer): Promise<RestorePreviewResult> {
  const parsed = parseAndValidateBackupBuffer(buffer);
  const currentDbCounts = await getCurrentDbCounts(parsed.year);

  return {
    schemaVersion: parsed.schemaVersion,
    exportedAt: parsed.exportedAt,
    year: parsed.year,
    checksum: parsed.checksum,
    checksumValid: parsed.checksumValid,
    fileCounts: parsed.counts,
    currentDbCounts,
  };
}

function asString(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : v == null ? fallback : String(v);
}

function asOptionalString(v: unknown): string | null {
  if (v == null || v === '') return null;
  return String(v);
}

function asBoolean(v: unknown, fallback = false): boolean {
  if (typeof v === 'boolean') return v;
  if (v === 'true') return true;
  if (v === 'false') return false;
  return fallback;
}

function asNumber(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function asDate(v: unknown): Date | null {
  if (!v) return null;
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d;
}

export async function executeBackupRestore(params: {
  buffer: Buffer;
  mode: RestoreMode;
  confirmText?: string;
}): Promise<RestoreExecutionResult> {
  const startedAt = Date.now();
  const parsed = parseAndValidateBackupBuffer(params.buffer);

  if (parsed.checksumValid === false) {
    throw Errors.validation(
      'Mã kiểm tra toàn vẹn (SHA-256) không khớp. File sao lưu có thể đã bị sửa hoặc hỏng.'
    );
  }

  if (params.mode === 'REPLACE_YEAR') {
    const expectedConfirm = `RESTORE-${parsed.year}`;
    if ((params.confirmText ?? '').trim().toUpperCase() !== expectedConfirm) {
      throw Errors.validation(
        `Chế độ thay thế toàn bộ năm yêu cầu nhập đúng mã xác nhận "${expectedConfirm}".`
      );
    }
  }

  const existingUsers = await prisma.user.findMany({ select: { id: true } });
  const existingUserIds = new Set(existingUsers.map((u) => u.id));

  // 1. Departments (with ID remap by code to prevent UUID collision on freshly seeded DBs)
  const deptIdMap = new Map<string, string>();
  const existingDepts = await prisma.department.findMany({ select: { id: true, code: true } });
  const deptById = new Map(existingDepts.map((d) => [d.id, d]));
  const deptByCode = new Map(existingDepts.map((d) => [d.code, d]));

  let restoredDepts = 0;
  for (const raw of parsed.data.departments) {
    const srcId = asString(raw.id);
    const code = asString(raw.code);
    if (!code) continue;

    const existing = (srcId && deptById.get(srcId)) || deptByCode.get(code);
    const payload = {
      code,
      name: asString(raw.name, code),
      description: asOptionalString(raw.description),
      extraLunchPerDay: asNumber(raw.extraLunchPerDay, 0),
      extraDinnerPerDay: asNumber(raw.extraDinnerPerDay, 0),
      sortOrder: asNumber(raw.sortOrder, 0),
      isActive: asBoolean(raw.isActive, true),
    };

    if (existing) {
      await prisma.department.update({
        where: { id: existing.id },
        data: payload,
      });
      if (srcId) deptIdMap.set(srcId, existing.id);
    } else {
      const created = await prisma.department.create({
        data: {
          ...(srcId ? { id: srcId } : {}),
          ...payload,
        },
      });
      if (srcId) deptIdMap.set(srcId, created.id);
    }
    restoredDepts += 1;
  }

  // 2. Shift rules
  let restoredRules = 0;
  for (const chunk of chunkArray(parsed.data.shiftRules, 50)) {
    await Promise.all(
      chunk.map(async (raw) => {
        const srcDeptId = asOptionalString(raw.departmentId);
        const mappedDeptId = srcDeptId ? (deptIdMap.get(srcDeptId) ?? srcDeptId) : null;
        const shiftCode = asString(raw.shiftCode);
        if (!shiftCode) return;

        const data = {
          category: (asString(raw.category, 'WORK') as ShiftCategory) || 'WORK',
          countsAsWork: asBoolean(raw.countsAsWork, true),
          workDaysWeight: new Prisma.Decimal(asNumber(raw.workDaysWeight, 1)),
          countsAsLunch: asBoolean(raw.countsAsLunch, false),
          countsAsDinner: asBoolean(raw.countsAsDinner, false),
          description: asOptionalString(raw.description),
          sortOrder: asNumber(raw.sortOrder, 0),
        };

        if (mappedDeptId === null) {
          const existingGlobal = await prisma.departmentShiftRule.findFirst({
            where: { departmentId: null, shiftCode },
            select: { id: true },
          });
          if (existingGlobal) {
            await prisma.departmentShiftRule.update({ where: { id: existingGlobal.id }, data });
          } else {
            await prisma.departmentShiftRule.create({
              data: { departmentId: null, shiftCode, ...data },
            });
          }
        } else {
          await prisma.departmentShiftRule.upsert({
            where: {
              uq_dept_shift_code: {
                departmentId: mappedDeptId,
                shiftCode,
              },
            },
            update: data,
            create: {
              departmentId: mappedDeptId,
              shiftCode,
              ...data,
            },
          });
        }
        restoredRules += 1;
      })
    );
  }

  // 3. Employees (with ID remap by employeeCode)
  const empIdMap = new Map<string, string>();
  const existingEmps = await prisma.employee.findMany({ select: { id: true, employeeCode: true } });
  const empById = new Map(existingEmps.map((e) => [e.id, e]));
  const empByCode = new Map(existingEmps.map((e) => [e.employeeCode, e]));

  let restoredEmps = 0;
  for (const chunk of chunkArray(parsed.data.employees, 50)) {
    await Promise.all(
      chunk.map(async (raw) => {
        const srcId = asString(raw.id);
        const employeeCode = asString(raw.employeeCode);
        const srcDeptId = asString(raw.departmentId);
        const mappedDeptId = deptIdMap.get(srcDeptId) ?? srcDeptId;
        if (!employeeCode || !mappedDeptId) return;

        const existing = (srcId && empById.get(srcId)) || empByCode.get(employeeCode);
        const genderRaw = asOptionalString(raw.gender);
        const data = {
          employeeCode,
          fullName: asString(raw.fullName),
          departmentId: mappedDeptId,
          teamName: asOptionalString(raw.teamName),
          position: asString(raw.position, 'Nhân viên'),
          email: asOptionalString(raw.email),
          phone: asOptionalString(raw.phone),
          gender: genderRaw ? (genderRaw as Gender) : null,
          dateOfBirth: asDate(raw.dateOfBirth),
          nationalId: asOptionalString(raw.nationalId),
          address: asOptionalString(raw.address),
          joinDate: asDate(raw.joinDate) ?? new Date(),
          resignDate: asDate(raw.resignDate),
          employmentType: (asString(raw.employmentType, 'FULL_TIME') as EmploymentType) || 'FULL_TIME',
          status: (asString(raw.status, 'ACTIVE') as EmployeeStatus) || 'ACTIVE',
          includeInLunch: asBoolean(raw.includeInLunch, true),
          includeInDinner: asBoolean(raw.includeInDinner, true),
          compOffBalance: new Prisma.Decimal(asNumber(raw.compOffBalance, 0)),
          annualLeaveBalance: new Prisma.Decimal(asNumber(raw.annualLeaveBalance, 0)),
          sortOrder: asNumber(raw.sortOrder, 0),
          notes: asOptionalString(raw.notes),
        };

        if (existing) {
          await prisma.employee.update({ where: { id: existing.id }, data });
          if (srcId) empIdMap.set(srcId, existing.id);
        } else {
          const created = await prisma.employee.create({
            data: {
              ...(srcId ? { id: srcId } : {}),
              ...data,
            },
          });
          if (srcId) empIdMap.set(srcId, created.id);
        }
        restoredEmps += 1;
      })
    );
  }

  // 4. Optional REPLACE_YEAR wipe for target year transactional tables
  const { startDate, endDate } = getYearScheduleDateRange(parsed.year);
  if (params.mode === 'REPLACE_YEAR') {
    await prisma.$transaction([
      prisma.timesheetPeriodLock.deleteMany({ where: { year: parsed.year } }),
      prisma.timesheetEmployeeNote.deleteMany({ where: { periodYear: parsed.year } }),
      prisma.timesheetEntry.deleteMany({ where: { periodYear: parsed.year } }),
      prisma.overtimeRecord.deleteMany({ where: { year: parsed.year } }),
      prisma.scheduleAuditLog.deleteMany({ where: { year: parsed.year } }),
      prisma.weekDepartmentLock.deleteMany({ where: { year: parsed.year } }),
      prisma.weeklyEmployeeMeta.deleteMany({ where: { year: parsed.year } }),
      prisma.dailySchedule.deleteMany({
        where: { workDate: { gte: startDate, lte: endDate } },
      }),
    ]);
  }

  // 5. DailySchedules
  let restoredSchedules = 0;
  const preparedSchedules = parsed.data.schedules
    .map((raw) => {
      const srcEmpId = asString(raw.employeeId);
      const employeeId = empIdMap.get(srcEmpId) ?? srcEmpId;
      const workDate = asDate(raw.workDate);
      const shiftCode = asString(raw.shiftCode);
      if (!employeeId || !workDate || !shiftCode) return null;

      const rawUpdatedBy = asOptionalString(raw.updatedById);
      const updatedById = rawUpdatedBy && existingUserIds.has(rawUpdatedBy) ? rawUpdatedBy : null;

      return {
        employeeId,
        workDate,
        shiftCode,
        isWorking: asBoolean(raw.isWorking, true),
        workUnits: new Prisma.Decimal(asNumber(raw.workUnits, 1)),
        hasLunch: asBoolean(raw.hasLunch, false),
        hasDinner: asBoolean(raw.hasDinner, false),
        isManualMealOverride: asBoolean(raw.isManualMealOverride, false),
        cellNote: asOptionalString(raw.cellNote),
        updatedById,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  if (params.mode === 'REPLACE_YEAR') {
    for (const chunk of chunkArray(preparedSchedules, 500)) {
      const res = await prisma.dailySchedule.createMany({
        data: chunk,
        skipDuplicates: true,
      });
      restoredSchedules += res.count;
    }
  } else {
    for (const chunk of chunkArray(preparedSchedules, 50)) {
      await Promise.all(
        chunk.map(async (item) => {
          await prisma.dailySchedule.upsert({
            where: {
              uq_employee_work_date: {
                employeeId: item.employeeId,
                workDate: item.workDate,
              },
            },
            update: {
              shiftCode: item.shiftCode,
              isWorking: item.isWorking,
              workUnits: item.workUnits,
              hasLunch: item.hasLunch,
              hasDinner: item.hasDinner,
              isManualMealOverride: item.isManualMealOverride,
              cellNote: item.cellNote,
              updatedById: item.updatedById,
            },
            create: item,
          });
          restoredSchedules += 1;
        })
      );
    }
  }

  // 6. WeeklyEmployeeMetas
  let restoredMetas = 0;
  const preparedMetas = parsed.data.weeklyMetas
    .map((raw) => {
      const srcEmpId = asString(raw.employeeId);
      const employeeId = empIdMap.get(srcEmpId) ?? srcEmpId;
      const year = asNumber(raw.year, parsed.year);
      const weekNumber = asNumber(raw.weekNumber, 0);
      if (!employeeId || !weekNumber) return null;

      return {
        employeeId,
        year,
        weekNumber,
        compOffText: asOptionalString(raw.compOffText),
        annualLeaveText: asOptionalString(raw.annualLeaveText),
        note: asOptionalString(raw.note),
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  if (params.mode === 'REPLACE_YEAR') {
    for (const chunk of chunkArray(preparedMetas, 500)) {
      const res = await prisma.weeklyEmployeeMeta.createMany({
        data: chunk,
        skipDuplicates: true,
      });
      restoredMetas += res.count;
    }
  } else {
    for (const chunk of chunkArray(preparedMetas, 50)) {
      await Promise.all(
        chunk.map(async (item) => {
          await prisma.weeklyEmployeeMeta.upsert({
            where: {
              uq_employee_year_week: {
                employeeId: item.employeeId,
                year: item.year,
                weekNumber: item.weekNumber,
              },
            },
            update: {
              compOffText: item.compOffText,
              annualLeaveText: item.annualLeaveText,
              note: item.note,
            },
            create: item,
          });
          restoredMetas += 1;
        })
      );
    }
  }

  // 7. WeekDepartmentLocks
  let restoredLocks = 0;
  for (const chunk of chunkArray(parsed.data.weekLocks, 50)) {
    await Promise.all(
      chunk.map(async (raw) => {
        const srcDeptId = asString(raw.departmentId);
        const departmentId = deptIdMap.get(srcDeptId) ?? srcDeptId;
        const year = asNumber(raw.year, parsed.year);
        const weekNumber = asNumber(raw.weekNumber, 0);
        if (!departmentId || !weekNumber) return;

        const rawUpdatedBy = asOptionalString(raw.updatedById);
        const updatedById = rawUpdatedBy && existingUserIds.has(rawUpdatedBy) ? rawUpdatedBy : null;
        const status = (asString(raw.status, 'LOCKED') as WeekLockStatus) || 'LOCKED';
        const reason = asOptionalString(raw.reason);

        await prisma.weekDepartmentLock.upsert({
          where: {
            uq_year_week_dept_lock: {
              year,
              weekNumber,
              departmentId,
            },
          },
          update: { status, reason, updatedById },
          create: { year, weekNumber, departmentId, status, reason, updatedById },
        });
        restoredLocks += 1;
      })
    );
  }

  // 8. ScheduleAuditLogs
  let restoredLogs = 0;
  const preparedLogs = parsed.data.scheduleAuditLogs
    .map((raw) => {
      const srcEmpId = asString(raw.employeeId);
      const employeeId = empIdMap.get(srcEmpId) ?? srcEmpId;
      const year = asNumber(raw.year, parsed.year);
      const weekNumber = asNumber(raw.weekNumber, 0);
      if (!employeeId || !weekNumber) return null;

      const rawChangedBy = asOptionalString(raw.changedById);
      const changedById = rawChangedBy && existingUserIds.has(rawChangedBy) ? rawChangedBy : null;

      return {
        ...(asOptionalString(raw.id) ? { id: asString(raw.id) } : {}),
        employeeId,
        workDate: asDate(raw.workDate),
        year,
        weekNumber,
        action: (asString(raw.action, 'CELL_UPDATE') as AuditAction) || 'CELL_UPDATE',
        oldShiftCode: asOptionalString(raw.oldShiftCode),
        newShiftCode: asOptionalString(raw.newShiftCode),
        oldHasLunch: raw.oldHasLunch == null ? null : asBoolean(raw.oldHasLunch),
        newHasLunch: raw.newHasLunch == null ? null : asBoolean(raw.newHasLunch),
        oldHasDinner: raw.oldHasDinner == null ? null : asBoolean(raw.oldHasDinner),
        newHasDinner: raw.newHasDinner == null ? null : asBoolean(raw.newHasDinner),
        isPastWeekEdit: asBoolean(raw.isPastWeekEdit, false),
        summary: asOptionalString(raw.summary),
        changedById,
        ...(asDate(raw.createdAt) ? { createdAt: asDate(raw.createdAt)! } : {}),
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  for (const chunk of chunkArray(preparedLogs, 500)) {
    const res = await prisma.scheduleAuditLog.createMany({
      data: chunk,
      skipDuplicates: true,
    });
    restoredLogs += res.count;
  }

  // 9. OvertimeRecords
  let restoredOvertimes = 0;
  const fallbackUserId = existingUsers[0]?.id;
  if (fallbackUserId) {
    const preparedOvertimes = (parsed.data.overtimeRecords ?? [])
      .map((raw) => {
        const srcEmpId = asString(raw.employeeId);
        const employeeId = empIdMap.get(srcEmpId) ?? srcEmpId;
        const srcDeptId = asString(raw.departmentId);
        const departmentId = deptIdMap.get(srcDeptId) ?? srcDeptId;
        const workDate = asDate(raw.workDate);
        const year = asNumber(raw.year, parsed.year);
        const weekNumber = asNumber(raw.weekNumber, 0);
        const startTime = asString(raw.startTime);
        const endTime = asString(raw.endTime);
        if (!employeeId || !departmentId || !workDate || !weekNumber || !startTime || !endTime) {
          return null;
        }

        const rawCreatedBy = asOptionalString(raw.createdById);
        const createdById =
          rawCreatedBy && existingUserIds.has(rawCreatedBy) ? rawCreatedBy : fallbackUserId;
        const rawReviewedBy = asOptionalString(raw.reviewedById);
        const reviewedById =
          rawReviewedBy && existingUserIds.has(rawReviewedBy) ? rawReviewedBy : null;

        return {
          ...(asOptionalString(raw.id) ? { id: asString(raw.id) } : {}),
          employeeId,
          departmentId,
          workDate,
          year,
          weekNumber,
          startTime,
          endTime,
          hours: new Prisma.Decimal(asNumber(raw.hours, 1)),
          multiplier: new Prisma.Decimal(asNumber(raw.multiplier, 1.5)),
          compensationType:
            (asString(raw.compensationType, 'COMP_OFF') as OvertimeCompensationType) || 'COMP_OFF',
          reason: asString(raw.reason, 'Tăng ca'),
          status: (asString(raw.status, 'PENDING_HR') as OvertimeStatus) || 'PENDING_HR',
          createdById,
          reviewedById,
          reviewedAt: asDate(raw.reviewedAt),
          reviewNote: asOptionalString(raw.reviewNote),
          ...(asDate(raw.createdAt) ? { createdAt: asDate(raw.createdAt)! } : {}),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    for (const chunk of chunkArray(preparedOvertimes, 500)) {
      const res = await prisma.overtimeRecord.createMany({
        data: chunk,
        skipDuplicates: true,
      });
      restoredOvertimes += res.count;
    }
  }

  // 10. TimesheetEntries & TimesheetPeriodLocks
  let restoredTimesheetEntries = 0;
  const preparedTsEntries = (parsed.data.timesheetEntries ?? [])
    .map((raw) => {
      const srcEmpId = asString(raw.employeeId);
      const employeeId = empIdMap.get(srcEmpId) ?? srcEmpId;
      const workDate = asDate(raw.workDate);
      const periodYear = asNumber(raw.periodYear, parsed.year);
      const periodMonth = asNumber(raw.periodMonth, 0);
      const symbol = asString(raw.symbol);
      if (!employeeId || !workDate || !periodMonth) return null;

      const rawUpdatedBy = asOptionalString(raw.updatedById);
      const updatedById = rawUpdatedBy && existingUserIds.has(rawUpdatedBy) ? rawUpdatedBy : null;

      return {
        employeeId,
        workDate,
        periodYear,
        periodMonth,
        symbol,
        sourceCode: asOptionalString(raw.sourceCode),
        workValue: new Prisma.Decimal(asNumber(raw.workValue, 0)),
        leaveValue: new Prisma.Decimal(asNumber(raw.leaveValue, 0)),
        holidayValue: new Prisma.Decimal(asNumber(raw.holidayValue, 0)),
        isManualOverride: asBoolean(raw.isManualOverride, false),
        note: asOptionalString(raw.note),
        updatedById,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  if (params.mode === 'REPLACE_YEAR') {
    for (const chunk of chunkArray(preparedTsEntries, 500)) {
      const res = await prisma.timesheetEntry.createMany({
        data: chunk,
        skipDuplicates: true,
      });
      restoredTimesheetEntries += res.count;
    }
  } else {
    for (const chunk of chunkArray(preparedTsEntries, 50)) {
      await Promise.all(
        chunk.map(async (item) => {
          await prisma.timesheetEntry.upsert({
            where: {
              uq_timesheet_emp_date: {
                employeeId: item.employeeId,
                workDate: item.workDate,
              },
            },
            update: {
              periodYear: item.periodYear,
              periodMonth: item.periodMonth,
              symbol: item.symbol,
              sourceCode: item.sourceCode,
              workValue: item.workValue,
              leaveValue: item.leaveValue,
              holidayValue: item.holidayValue,
              isManualOverride: item.isManualOverride,
              note: item.note,
              updatedById: item.updatedById,
            },
            create: item,
          });
          restoredTimesheetEntries += 1;
        })
      );
    }
  }

  let restoredTsNotes = 0;
  const preparedTsNotes = (parsed.data.timesheetEmployeeNotes ?? [])
    .map((raw) => {
      const srcEmpId = asString(raw.employeeId);
      const employeeId = empIdMap.get(srcEmpId) ?? srcEmpId;
      const periodYear = asNumber(raw.periodYear, parsed.year);
      const periodMonth = asNumber(raw.periodMonth, 0);
      if (!employeeId || !periodMonth) return null;

      const rawUpdatedBy = asOptionalString(raw.updatedById);
      const updatedById = rawUpdatedBy && existingUserIds.has(rawUpdatedBy) ? rawUpdatedBy : null;

      return {
        employeeId,
        periodYear,
        periodMonth,
        note: asOptionalString(raw.note),
        updatedById,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  if (params.mode === 'REPLACE_YEAR') {
    for (const chunk of chunkArray(preparedTsNotes, 500)) {
      const res = await prisma.timesheetEmployeeNote.createMany({
        data: chunk,
        skipDuplicates: true,
      });
      restoredTsNotes += res.count;
    }
  } else {
    for (const chunk of chunkArray(preparedTsNotes, 50)) {
      await Promise.all(
        chunk.map(async (item) => {
          await prisma.timesheetEmployeeNote.upsert({
            where: {
              uq_timesheet_emp_note: {
                employeeId: item.employeeId,
                periodYear: item.periodYear,
                periodMonth: item.periodMonth,
              },
            },
            update: {
              note: item.note,
              updatedById: item.updatedById,
            },
            create: item,
          });
          restoredTsNotes += 1;
        })
      );
    }
  }

  let restoredTsLocks = 0;
  for (const raw of parsed.data.timesheetPeriodLocks ?? []) {
    const year = asNumber(raw.year, parsed.year);
    const month = asNumber(raw.month, 0);
    if (!month) continue;
    const rawUpdatedBy = asOptionalString(raw.updatedById);
    const updatedById = rawUpdatedBy && existingUserIds.has(rawUpdatedBy) ? rawUpdatedBy : null;
    await prisma.timesheetPeriodLock.upsert({
      where: { uq_timesheet_period_lock: { year, month } },
      update: {
        isLocked: asBoolean(raw.isLocked, true),
        note: asOptionalString(raw.note),
        updatedById,
      },
      create: {
        year,
        month,
        isLocked: asBoolean(raw.isLocked, true),
        note: asOptionalString(raw.note),
        updatedById,
      },
    });
    restoredTsLocks += 1;
  }

  // Reference Role so TypeScript unused import check is avoided if needed later
  void (undefined as unknown as Role | undefined);

  return {
    mode: params.mode,
    year: parsed.year,
    durationMs: Date.now() - startedAt,
    restored: {
      departments: restoredDepts,
      shiftRules: restoredRules,
      employees: restoredEmps,
      users: 0,
      schedules: restoredSchedules,
      weeklyMetas: restoredMetas,
      weekLocks: restoredLocks,
      scheduleAuditLogs: restoredLogs,
      overtimeRecords: restoredOvertimes,
      timesheetEntries: restoredTimesheetEntries,
      timesheetEmployeeNotes: restoredTsNotes,
      timesheetPeriodLocks: restoredTsLocks,
    },
  };
}
