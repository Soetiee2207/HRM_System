import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyPermissionDependencies,
  getDefaultPermissionsForRole,
  getGroupedPermissionCatalog,
  hasEffectivePermission,
  PERMISSION_KEYS,
  resolveEffectivePermissions,
  sanitizePermissions,
} from './permissions.util';

test('ADMIN always receives all administrative permissions regardless of custom override flags', () => {
  const perms = resolveEffectivePermissions('ADMIN', true, ['reports.view']);
  assert.equal(perms.includes('users.manage'), true);
  assert.equal(perms.includes('zalo_bot.manage'), true);
  assert.equal(perms.includes('system.view_logs'), true);
  assert.equal(perms.includes('system.backup_restore'), true);
  assert.equal(perms.includes('schedules.edit_past_week'), true);
  assert.equal(perms.includes('timesheets.lock'), true);
  assert.equal(perms.includes('employees.delete'), true);
  assert.equal(perms.includes('caddie.self_service'), false);
});

test('Role defaults match separated modules and Sunday past-week lock policies', () => {
  const hrPerms = getDefaultPermissionsForRole('HR_MANAGER');
  assert.equal(hrPerms.includes('notifications.view_hr'), true);
  assert.equal(hrPerms.includes('notifications.receive_leave'), true);
  assert.equal(hrPerms.includes('notifications.receive_work_shift'), true);
  assert.equal(hrPerms.includes('notifications.receive_overtime'), true);
  assert.equal(hrPerms.includes('notifications.view_all_depts'), true);
  assert.equal(hrPerms.includes('notifications.mark_read'), true);
  assert.equal(hrPerms.includes('leave_requests.hr_confirm'), true);
  assert.equal(hrPerms.includes('overtime.manage_carryover'), true);
  assert.equal(hrPerms.includes('schedules.edit_past_week'), true);
  assert.equal(hrPerms.includes('leave_ledger.view_all_depts'), true);
  assert.equal(hrPerms.includes('leave_ledger.edit'), true);
  assert.equal(hrPerms.includes('leave_ledger.manage'), true);
  assert.equal(hrPerms.includes('timesheets.view'), true);
  assert.equal(hrPerms.includes('timesheets.edit'), true);
  assert.equal(hrPerms.includes('timesheets.lock'), true);
  assert.equal(hrPerms.includes('employees.manage'), true);
  assert.equal(hrPerms.includes('employees.delete'), true);
  assert.equal(hrPerms.includes('users.manage'), false);
  assert.equal(hrPerms.includes('zalo_bot.manage'), false);

  const mgrPerms = getDefaultPermissionsForRole('DEPARTMENT_MANAGER');
  assert.equal(mgrPerms.includes('schedules.view'), true);
  assert.equal(mgrPerms.includes('schedules.edit'), true);
  assert.equal(mgrPerms.includes('leave_requests.approve'), true);
  assert.equal(mgrPerms.includes('leave_requests.hr_confirm'), false);
  assert.equal(mgrPerms.includes('overtime.manage_carryover'), false);
  assert.equal(mgrPerms.includes('notifications.receive_leave'), true);
  assert.equal(mgrPerms.includes('notifications.receive_work_shift'), true);
  assert.equal(mgrPerms.includes('notifications.receive_overtime'), true);
  assert.equal(mgrPerms.includes('notifications.view_all_depts'), false);
  assert.equal(mgrPerms.includes('notifications.mark_read'), true);
  assert.equal(mgrPerms.includes('overtime.view'), true);
  assert.equal(mgrPerms.includes('overtime.view_calendar'), true);
  assert.equal(mgrPerms.includes('overtime.deduct_comp_off'), true);
  assert.equal(mgrPerms.includes('overtime.approve'), true);
  assert.equal(mgrPerms.includes('overtime.lock'), false);
  assert.equal(mgrPerms.includes('leave_ledger.view'), true);
  assert.equal(mgrPerms.includes('employees.view'), true);
  assert.equal(mgrPerms.includes('schedules.edit_past_week'), false);
  assert.equal(mgrPerms.includes('schedules.edit_all_depts'), false);
  assert.equal(mgrPerms.includes('leave_ledger.edit'), false);
  assert.equal(mgrPerms.includes('timesheets.view'), false);

  const caddiePerms = getDefaultPermissionsForRole('CADDIE');
  assert.deepEqual(caddiePerms, ['caddie.self_service']);
});

test('Legacy permission keys expand cleanly and dependencies are applied automatically', () => {
  const expanded = sanitizePermissions([
    'timesheets.manage',
    'approvals.approve_leave_ot',
    'unknown.perm.key',
  ]);
  assert.equal(expanded.includes('timesheets.view'), true);
  assert.equal(expanded.includes('timesheets.edit'), true);
  assert.equal(expanded.includes('timesheets.lock'), true);
  assert.equal(expanded.includes('leave_requests.approve'), true);
  assert.equal(expanded.includes('overtime.approve'), true);

  const withDeps = applyPermissionDependencies(['leave_ledger.edit', 'employees.delete']);
  assert.equal(withDeps.includes('leave_ledger.view'), true);
  assert.equal(withDeps.includes('employees.manage'), true);
  assert.equal(withDeps.includes('employees.view'), true);

  const custom = resolveEffectivePermissions('DEPARTMENT_MANAGER', true, [
    'schedules.edit',
    'timesheets.view',
  ]);
  assert.equal(hasEffectivePermission(custom, 'schedules.view'), true);
  assert.equal(hasEffectivePermission(custom, 'schedules.edit'), true);
  assert.equal(hasEffectivePermission(custom, 'timesheets.view'), true);
  assert.equal(hasEffectivePermission(custom, 'timesheets.edit'), false);
  assert.equal(hasEffectivePermission(custom, 'users.manage'), false);
});

test('Grouped catalog covers every key in PERMISSION_KEYS', () => {
  const groups = getGroupedPermissionCatalog();
  const flattenedKeys = groups.flatMap((g) => g.items.map((i) => i.key));
  assert.equal(flattenedKeys.length, PERMISSION_KEYS.length);
});
