import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getWeeksOfYear,
  getWeekByDate,
  getActiveWeekNumber,
  getCurrentWeekEndYMD,
  isDateLockedForNonAdmin,
} from './week2027.util';

test('getWeeksOfYear(2027) generates 53 full Monday-Sunday weeks covering 2027', () => {
  const weeks = getWeeksOfYear(2027);
  assert.equal(weeks.length, 53);

  // Week 1: Full Mon 28/12/2026 - Sun 03/01/2027
  assert.equal(weeks[0].weekNumber, 1);
  assert.equal(weeks[0].startDate, '2026-12-28');
  assert.equal(weeks[0].endDate, '2027-01-03');
  assert.equal(weeks[0].gridStartDate, '2026-12-28');
  assert.equal(weeks[0].gridEndDate, '2027-01-03');
  assert.equal(weeks[0].days.length, 7);
  assert.equal(weeks[0].days.every((d) => d.inTargetYear), true);

  // Week 2: Mon 04/01/2027 - Sun 10/01/2027
  assert.equal(weeks[1].startDate, '2027-01-04');
  assert.equal(weeks[1].endDate, '2027-01-10');

  // Week 53: Full Mon 27/12/2027 - Sun 02/01/2028
  const last = weeks[weeks.length - 1];
  assert.equal(last.weekNumber, 53);
  assert.equal(last.startDate, '2027-12-27');
  assert.equal(last.endDate, '2028-01-02');
});

test('getActiveWeekNumber auto-selects current week or Week 1 before 2027', () => {
  assert.equal(getActiveWeekNumber('2026-12-03', 2027), 1);
  assert.equal(getActiveWeekNumber('2027-01-01', 2027), 1);
  assert.equal(getActiveWeekNumber('2027-01-03', 2027), 1);
  assert.equal(getActiveWeekNumber('2027-01-04', 2027), 2);
  assert.equal(getActiveWeekNumber('2027-12-31', 2027), 53);
  assert.equal(getActiveWeekNumber('2028-01-05', 2027), 53);
});

test('isDateLockedForNonAdmin locks starting Tuesday of next week (Monday stays open)', () => {
  // Week 1 ends Sunday 2027-01-03 -> Monday 2027-01-04 is STILL OPEN, Tuesday 2027-01-05 is LOCKED
  assert.equal(isDateLockedForNonAdmin('2027-01-02', '2027-01-03', 2027), false); // Sunday
  assert.equal(isDateLockedForNonAdmin('2027-01-02', '2027-01-04', 2027), false); // Monday next week
  assert.equal(isDateLockedForNonAdmin('2027-01-02', '2027-01-05', 2027), true);  // Tuesday next week -> LOCKED!
  assert.equal(isDateLockedForNonAdmin('2027-01-02', '2027-01-10', 2027), true);
  // Week 2 itself is editable
  assert.equal(isDateLockedForNonAdmin('2027-01-04', '2027-01-05', 2027), false);
  assert.equal(isDateLockedForNonAdmin('2027-01-10', '2027-01-05', 2027), false);
  // Future week 3 is editable
  assert.equal(isDateLockedForNonAdmin('2027-01-12', '2027-01-05', 2027), false);
  // On 2026-12-03, Week 1 is not locked
  assert.equal(isDateLockedForNonAdmin('2027-01-01', '2026-12-03', 2027), false);

  const w = getWeekByDate('2027-01-04', 2027);
  assert.equal(w?.weekNumber, 2);
});

test('getCurrentWeekEndYMD returns Sunday of current Mon-Sun week', () => {
  assert.equal(getCurrentWeekEndYMD('2026-12-28'), '2027-01-03'); // Monday
  assert.equal(getCurrentWeekEndYMD('2026-12-30'), '2027-01-03'); // Wednesday across year
  assert.equal(getCurrentWeekEndYMD('2027-01-03'), '2027-01-03'); // Sunday
  assert.equal(getCurrentWeekEndYMD('2027-01-04'), '2027-01-10'); // Next Monday
});
