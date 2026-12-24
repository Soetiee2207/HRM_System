import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveDepartmentWeekLock } from './weekLock.util';

test('resolveDepartmentWeekLock handles Tuesday AUTO_PAST, MANUAL_LOCKED, MANUAL_UNLOCKED and HR/ADMIN override', () => {
  const pastWeek = { endDate: '2027-01-03' }; // Sunday
  const activeWeek = { endDate: '2027-01-10' };
  const mondayNextWeek = '2027-01-04';
  const today = '2027-01-05'; // Tuesday next week => locked!

  // Monday of next week stays OPEN for department managers
  const mondayOpen = resolveDepartmentWeekLock({
    week: pastWeek,
    todayYMD: mondayNextWeek,
    role: 'DEPARTMENT_MANAGER',
  });
  assert.equal(mondayOpen.lockMode, 'OPEN');
  assert.equal(mondayOpen.canEdit, true);

  // Starting Tuesday of next week, past week is locked by default for manager
  const autoPast = resolveDepartmentWeekLock({
    week: pastWeek,
    todayYMD: today,
    role: 'DEPARTMENT_MANAGER',
  });
  assert.equal(autoPast.lockMode, 'AUTO_PAST');
  assert.equal(autoPast.canEdit, false);

  // Admin can temporarily unlock a past week for a department
  const unlocked = resolveDepartmentWeekLock({
    week: pastWeek,
    todayYMD: today,
    role: 'DEPARTMENT_MANAGER',
    lockRecord: { status: 'UNLOCKED', reason: 'Bổ sung công phép' },
  });
  assert.equal(unlocked.lockMode, 'MANUAL_UNLOCKED');
  assert.equal(unlocked.canEdit, true);
  assert.equal(unlocked.lockReason, 'Bổ sung công phép');

  // Admin can lock an active/future week early
  const lockedEarly = resolveDepartmentWeekLock({
    week: activeWeek,
    todayYMD: today,
    role: 'DEPARTMENT_MANAGER',
    lockRecord: { status: 'LOCKED', reason: 'Đã chốt báo bếp' },
  });
  assert.equal(lockedEarly.lockMode, 'MANUAL_LOCKED');
  assert.equal(lockedEarly.canEdit, false);

  // Admin and HR_MANAGER always have full edit permission
  const adminLocked = resolveDepartmentWeekLock({
    week: activeWeek,
    todayYMD: today,
    role: 'ADMIN',
    lockRecord: { status: 'LOCKED' },
  });
  assert.equal(adminLocked.lockMode, 'MANUAL_LOCKED');
  assert.equal(adminLocked.canEdit, true);

  const hrLocked = resolveDepartmentWeekLock({
    week: pastWeek,
    todayYMD: today,
    role: 'HR_MANAGER',
    lockRecord: { status: 'LOCKED' },
  });
  assert.equal(hrLocked.lockMode, 'MANUAL_LOCKED');
  assert.equal(hrLocked.canEdit, true);
});
