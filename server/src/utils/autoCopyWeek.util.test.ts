import test from 'node:test';
import assert from 'node:assert/strict';
import { buildVerbatimCopiedScheduleRows } from './autoCopyWeek.util';
import { formatYMD, getWeekByNumber, parseYMD } from './week2027.util';
import { resolveDepartmentWeekLock } from './weekLock.util';

test('buildVerbatimCopiedScheduleRows copies all shift codes and meals onto matching weekdays', () => {
  const week2 = getWeekByNumber(2, 2027)!;
  const week3 = getWeekByNumber(3, 2027)!;
  assert.ok(week2 && week3);

  const rows = buildVerbatimCopiedScheduleRows({
    prevWeek: week2,
    targetWeek: week3,
    actorUserId: 'user-1',
    prevRows: [
      {
        employeeId: 'emp-a',
        workDate: parseYMD(week2.days[0].date), // Mon
        shiftCode: 'A9',
        isWorking: true,
        workUnits: 1,
        hasLunch: true,
        hasDinner: false,
        isManualMealOverride: false,
        cellNote: 'Ca sáng',
      },
      {
        employeeId: 'emp-a',
        workDate: parseYMD(week2.days[6].date), // Sun
        shiftCode: 'NT',
        isWorking: false,
        workUnits: 0,
        hasLunch: false,
        hasDinner: false,
        isManualMealOverride: false,
        cellNote: null,
      },
    ],
  });

  assert.equal(rows.length, 2);
  assert.equal(formatYMD(rows[0].workDate as Date), week3.days[0].date);
  assert.equal(rows[0].shiftCode, 'A9');
  assert.equal(rows[0].hasLunch, true);
  assert.equal(rows[0].cellNote, 'Ca sáng');

  assert.equal(formatYMD(rows[1].workDate as Date), week3.days[6].date);
  assert.equal(rows[1].shiftCode, 'NT');
});

test('Tuesday cutoff lock blocks DEPARTMENT_MANAGER starting Tuesday next week while keeping Monday open', () => {
  const week2 = getWeekByNumber(2, 2027)!; // ends Sunday 2027-01-10
  const sundaySameDay = resolveDepartmentWeekLock({
    week: week2,
    todayYMD: week2.endDate,
    role: 'DEPARTMENT_MANAGER',
    canEditPastWeek: false,
  });
  assert.equal(sundaySameDay.canEdit, true);

  const mondayAfterSunday = resolveDepartmentWeekLock({
    week: week2,
    todayYMD: '2027-01-11',
    role: 'DEPARTMENT_MANAGER',
    canEditPastWeek: false,
  });
  assert.equal(mondayAfterSunday.lockMode, 'OPEN');
  assert.equal(mondayAfterSunday.canEdit, true);

  const tuesdayNextWeek = resolveDepartmentWeekLock({
    week: week2,
    todayYMD: '2027-01-12',
    role: 'DEPARTMENT_MANAGER',
    canEditPastWeek: false,
  });
  assert.equal(tuesdayNextWeek.lockMode, 'AUTO_PAST');
  assert.equal(tuesdayNextWeek.canEdit, false);

  const hrOrAdminOverride = resolveDepartmentWeekLock({
    week: week2,
    todayYMD: '2027-01-12',
    role: 'DEPARTMENT_MANAGER',
    canEditPastWeek: true,
  });
  assert.equal(hrOrAdminOverride.canEdit, true);
});
