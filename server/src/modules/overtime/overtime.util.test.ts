import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateOvertimeByEmployee,
  calculateOvertimeHours,
  getOvertimePeriodKey,
  groupCompOffIncrements,
  hasOvertimeOverlap,
  parseHHMMToMinutes,
} from './overtime.util';

test('parseHHMMToMinutes parses valid 24h times and rejects invalid strings', () => {
  assert.equal(parseHHMMToMinutes('00:00'), 0);
  assert.equal(parseHHMMToMinutes('17:30'), 17 * 60 + 30);
  assert.equal(parseHHMMToMinutes('23:59'), 23 * 60 + 59);

  assert.throws(() => parseHHMMToMinutes('24:00'));
  assert.throws(() => parseHHMMToMinutes('17:65'));
  assert.throws(() => parseHHMMToMinutes('5pm'));
});

test('calculateOvertimeHours handles same-day and overnight shifts accurately', () => {
  assert.equal(calculateOvertimeHours('17:30', '20:00'), 2.5);
  assert.equal(calculateOvertimeHours('18:00', '19:45'), 1.75);
  assert.equal(calculateOvertimeHours('22:00', '01:30'), 3.5);
});

test('calculateOvertimeHours rejects equal times or >16 hour sessions', () => {
  assert.throws(() => calculateOvertimeHours('17:30', '17:30'));
  assert.throws(() => calculateOvertimeHours('06:00', '23:00'));
});

test('hasOvertimeOverlap detects overlapping intervals including overnight shifts', () => {
  const existing = [{ startTime: '17:30', endTime: '20:00' }];
  assert.equal(hasOvertimeOverlap(existing, '19:00', '21:00'), true);
  assert.equal(hasOvertimeOverlap(existing, '16:00', '18:00'), true);
  assert.equal(hasOvertimeOverlap(existing, '20:00', '22:00'), false);

  const overnightExisting = [{ startTime: '22:00', endTime: '01:30' }];
  assert.equal(hasOvertimeOverlap(overnightExisting, '23:00', '02:00'), true);
  assert.equal(hasOvertimeOverlap(overnightExisting, '17:30', '22:00'), false);

  // 00:00-00:00 deduct markers do not block overtime overlap
  assert.equal(hasOvertimeOverlap([{ startTime: '00:00', endTime: '00:00' }], '17:30', '19:30'), false);
});

test('getOvertimePeriodKey maps dates to 21->20 cycle accurately', () => {
  assert.deepEqual(getOvertimePeriodKey('2026-12-20'), { year: 2026, month: 12 });
  assert.deepEqual(getOvertimePeriodKey('2026-12-21'), { year: 2027, month: 1 });
  assert.deepEqual(getOvertimePeriodKey('2027-01-20'), { year: 2027, month: 1 });
  assert.deepEqual(getOvertimePeriodKey('2027-01-21'), { year: 2027, month: 2 });
});

test('aggregateOvertimeByEmployee treats all OT as 1x COMP_OFF and tracks COMP_OFF_DEDUCT separately', () => {
  const map = aggregateOvertimeByEmployee([
    { employeeId: 'e1', hours: 2.5, multiplier: 1.0, compensationType: 'COMP_OFF', entryType: 'OVERTIME', status: 'APPROVED' },
    { employeeId: 'e1', hours: 3.0, multiplier: 1.0, compensationType: 'COMP_OFF', entryType: 'OVERTIME', status: 'APPROVED' },
    { employeeId: 'e1', hours: 2.0, multiplier: 1.0, compensationType: 'COMP_OFF', entryType: 'COMP_OFF_DEDUCT', status: 'APPROVED' },
    { employeeId: 'e1', hours: 4.0, multiplier: 1.0, compensationType: 'COMP_OFF', entryType: 'OVERTIME', status: 'PENDING_HR' },
    { employeeId: 'e1', hours: 2.0, multiplier: 1.0, compensationType: 'COMP_OFF', entryType: 'OVERTIME', status: 'REJECTED' },
  ]);

  const e1 = map.get('e1');
  assert.ok(e1);
  assert.equal(e1.approvedCount, 3);
  assert.equal(e1.pendingCount, 1);
  assert.equal(e1.compOffHours, 5.5);
  assert.equal(e1.totalApprovedHours, 5.5);
  assert.equal(e1.deductedHours, 2.0);
  assert.equal(e1.pendingHours, 4.0);
});

test('groupCompOffIncrements adds OVERTIME and subtracts COMP_OFF_DEDUCT accurately', () => {
  const inc = groupCompOffIncrements([
    { employeeId: 'e1', hours: 2.5, compensationType: 'COMP_OFF', entryType: 'OVERTIME' },
    { employeeId: 'e1', hours: 1.5, compensationType: 'COMP_OFF', entryType: 'OVERTIME' },
    { employeeId: 'e1', hours: 1.0, compensationType: 'COMP_OFF', entryType: 'COMP_OFF_DEDUCT' },
    { employeeId: 'e2', hours: 4.0, compensationType: 'COMP_OFF', entryType: 'COMP_OFF_DEDUCT' },
  ]);

  assert.equal(inc.get('e1'), 3.0);
  assert.equal(inc.get('e2'), -4.0);
});
