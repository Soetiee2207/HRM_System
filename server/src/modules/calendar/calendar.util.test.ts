import test from 'node:test';
import assert from 'node:assert/strict';
import {
  countDaysInclusive,
  doesEventApplyToDepartment,
  enumerateDatesInclusive,
  getVietnamPublicHolidays,
} from './calendar.util';

test('getVietnamPublicHolidays returns solar + lunar holidays for 2027', () => {
  const list = getVietnamPublicHolidays(2027);
  assert.equal(list.length, 6);
  assert.equal(list[0].startDate, '2027-01-01');
  assert.ok(list.some((h) => h.title.includes('Tết Nguyên Đán') && h.startDate === '2027-02-05'));
  assert.ok(list.some((h) => h.startDate === '2027-04-30'));
  assert.ok(list.some((h) => h.startDate === '2027-09-02' && h.endDate === '2027-09-03'));
});

test('enumerateDatesInclusive and countDaysInclusive handle single and multi-day ranges', () => {
  assert.equal(countDaysInclusive('2027-04-30', '2027-04-30'), 1);
  assert.equal(countDaysInclusive('2027-04-30', '2027-05-02'), 3);
  assert.equal(countDaysInclusive('2027-05-02', '2027-04-30'), 0);

  assert.deepEqual(enumerateDatesInclusive('2027-04-30', '2027-05-02'), [
    '2027-04-30',
    '2027-05-01',
    '2027-05-02',
  ]);
});

test('doesEventApplyToDepartment respects company-wide vs specific department scoping', () => {
  assert.equal(
    doesEventApplyToDepartment({ isCompanyWide: true, departmentIds: [] }, 'dept-1'),
    true
  );
  assert.equal(
    doesEventApplyToDepartment({ isCompanyWide: false, departmentIds: ['dept-1', 'dept-2'] }, 'dept-2'),
    true
  );
  assert.equal(
    doesEventApplyToDepartment({ isCompanyWide: false, departmentIds: ['dept-1'] }, 'dept-3'),
    false
  );
  assert.equal(
    doesEventApplyToDepartment({ isCompanyWide: false, departmentIds: ['dept-1'] }, null),
    false
  );
});
