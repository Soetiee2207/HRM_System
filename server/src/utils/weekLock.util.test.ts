import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveDepartmentWeekLock } from './weekLock.util';

test('resolveDepartmentWeekLock handles AUTO_PAST, MANUAL_LOCKED, MANUAL_UNLOCKED and ADMIN override', () => {
  const pastWeek = { endDate: '2027-01-03' };
  const activeWeek = { endDate: '2027-01-10' };
  const today = '2027-01-04';

  // Past week locked by default for manager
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
