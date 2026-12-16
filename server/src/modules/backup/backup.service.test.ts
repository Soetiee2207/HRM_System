import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import {
  computeBackupChecksum,
  isGzipBuffer,
  parseAndValidateBackupBuffer,
  serializeBackupPayload,
} from './backup.service';
import { BackupDataPayload, BackupPayloadV2 } from './backup.types';

function makeSampleData(): BackupDataPayload {
  return {
    departments: [{ id: 'dept-1', code: 'BP.HCNS', name: 'Hành chính - Nhân sự' }],
    shiftRules: [{ id: 'rule-1', departmentId: 'dept-1', shiftCode: 'HC' }],
    employees: [{ id: 'emp-1', employeeCode: 'NV001', fullName: 'Nguyễn Văn A', departmentId: 'dept-1' }],
    users: [],
    schedules: [{ id: 'sch-1', employeeId: 'emp-1', workDate: '2027-01-01T00:00:00.000Z', shiftCode: 'HC' }],
    weeklyMetas: [{ id: 'meta-1', employeeId: 'emp-1', year: 2027, weekNumber: 1, note: 'OK' }],
    weekLocks: [{ id: 'lock-1', year: 2027, weekNumber: 1, departmentId: 'dept-1', status: 'LOCKED' }],
    scheduleAuditLogs: [{ id: 'log-1', employeeId: 'emp-1', year: 2027, weekNumber: 1, action: 'CELL_UPDATE' }],
    overtimeRecords: [],
    timesheetEntries: [],
    timesheetPeriodLocks: [],
  };
}

function makeSamplePayloadV2(): BackupPayloadV2 {
  const data = makeSampleData();
  return {
    schemaVersion: 2,
    app: 'hrm-schedule-system',
    exportedAt: '2027-01-15T16:00:00.000Z',
    year: 2027,
    options: { includeUsers: false, includeAuditLogs: true },
    counts: {
      departments: 1,
      shiftRules: 1,
      employees: 1,
      users: 0,
      schedules: 1,
      weeklyMetas: 1,
      weekLocks: 1,
      scheduleAuditLogs: 1,
      overtimeRecords: 0,
      timesheetEntries: 0,
      timesheetPeriodLocks: 0,
    },
    checksum: computeBackupChecksum(data),
    data,
  };
}

test('serializeBackupPayload and parseAndValidateBackupBuffer support gzip and valid SHA-256 checksum', () => {
  const payload = makeSamplePayloadV2();
  const gzBuf = serializeBackupPayload(payload, 'gzip');
  assert.equal(isGzipBuffer(gzBuf), true);

  const parsed = parseAndValidateBackupBuffer(gzBuf);
  assert.equal(parsed.schemaVersion, 2);
  assert.equal(parsed.year, 2027);
  assert.equal(parsed.checksumValid, true);
  assert.equal(parsed.counts.schedules, 1);
  assert.equal(parsed.counts.scheduleAuditLogs, 1);
});

test('serializeBackupPayload supports plain JSON format', () => {
  const payload = makeSamplePayloadV2();
  const jsonBuf = serializeBackupPayload(payload, 'json');
  assert.equal(isGzipBuffer(jsonBuf), false);

  const parsed = parseAndValidateBackupBuffer(jsonBuf);
  assert.equal(parsed.checksumValid, true);
  assert.equal(parsed.counts.departments, 1);
});

test('parseAndValidateBackupBuffer detects tampered data via checksum mismatch', () => {
  const payload = makeSamplePayloadV2();
  payload.data.employees[0].fullName = 'Tampered Name';
  const tamperedBuf = serializeBackupPayload(payload, 'gzip');

  const parsed = parseAndValidateBackupBuffer(tamperedBuf);
  assert.equal(parsed.checksumValid, false);
});

test('parseAndValidateBackupBuffer maintains backward compatibility with v1 backup format', () => {
  const v1Payload = {
    exportedAt: '2027-01-05T10:00:00.000Z',
    year: 2027,
    counts: {
      departments: 1,
      shiftRules: 1,
      employees: 1,
      schedules: 1,
      weeklyMetas: 0,
      weekLocks: 0,
    },
    data: {
      departments: [{ id: 'dept-1', code: 'BP.HCNS' }],
      shiftRules: [{ id: 'rule-1', shiftCode: 'HC' }],
      employees: [{ id: 'emp-1', employeeCode: 'NV001' }],
      schedules: [{ id: 'sch-1', employeeId: 'emp-1', workDate: '2027-01-01', shiftCode: 'HC' }],
      weeklyMetas: [],
      weekLocks: [],
    },
  };

  const parsed = parseAndValidateBackupBuffer(Buffer.from(JSON.stringify(v1Payload), 'utf8'));
  assert.equal(parsed.schemaVersion, 1);
  assert.equal(parsed.checksumValid, null);
  assert.equal(parsed.counts.scheduleAuditLogs, 0);
  assert.equal(parsed.counts.overtimeRecords, 0);
  assert.equal(parsed.counts.timesheetEntries, 0);
  assert.equal(parsed.counts.schedules, 1);
});

test('parseAndValidateBackupBuffer rejects invalid JSON, broken schema, and oversized gzip payloads', () => {
  assert.throws(() => parseAndValidateBackupBuffer(Buffer.from('not-json', 'utf8')));

  const invalidSchema = Buffer.from(JSON.stringify({ year: 2027, data: {} }), 'utf8');
  assert.throws(() => parseAndValidateBackupBuffer(invalidSchema));

  const bigJson = Buffer.from(JSON.stringify(makeSamplePayloadV2()), 'utf8');
  const bigGz = zlib.gzipSync(bigJson);
  assert.throws(() => parseAndValidateBackupBuffer(bigGz, 64));
});
