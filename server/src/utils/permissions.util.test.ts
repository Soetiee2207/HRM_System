import test from 'node:test';
import assert from 'node:assert/strict';
import {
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
  assert.equal(perms.includes('system.view_logs'), true);
  assert.equal(perms.includes('system.backup_restore'), true);
  assert.equal(perms.includes('schedules.edit_past_week'), true);
  assert.equal(perms.includes('caddie.self_service'), false);
});

test('Role defaults match 1-tier approval and Sunday past-week lock policies', () => {
  const hrPerms = getDefaultPermissionsForRole('HR_MANAGER');
  assert.equal(hrPerms.includes('leave_ledger.edit'), true);
  assert.equal(hrPerms.includes('leave_ledger.manage'), true);
  assert.equal(hrPerms.includes('employees.manage'), true);
  assert.equal(hrPerms.includes('timesheets.manage'), true);
  assert.equal(hrPerms.includes('users.manage'), false);

  const mgrPerms = getDefaultPermissionsForRole('DEPARTMENT_MANAGER');
  assert.equal(mgrPerms.includes('approvals.approve_leave_ot'), true);
  assert.equal(mgrPerms.includes('schedules.edit'), true);
  assert.equal(mgrPerms.includes('schedules.edit_past_week'), false);
  assert.equal(mgrPerms.includes('schedules.edit_all_depts'), false);
  assert.equal(mgrPerms.includes('leave_ledger.edit'), false);

  const caddiePerms = getDefaultPermissionsForRole('CADDIE');
  assert.deepEqual(caddiePerms, ['caddie.self_service']);
});

test('Custom permission override sanitizes invalid keys and replaces role defaults when enabled', () => {
  const sanitized = sanitizePermissions([
    'reports.view',
    'unknown.perm.key',
    'employees.manage',
    'reports.view',
  ]);
  assert.deepEqual(sanitized, ['reports.view', 'employees.manage']);

  const custom = resolveEffectivePermissions('DEPARTMENT_MANAGER', true, [
    'schedules.edit',
    'employees.manage',
    'leave_ledger.edit',
  ]);
  assert.deepEqual(custom, ['schedules.edit', 'leave_ledger.edit', 'employees.manage']);
  assert.equal(hasEffectivePermission(custom, 'employees.manage'), true);
  assert.equal(hasEffectivePermission(custom, 'leave_ledger.edit'), true);
  assert.equal(hasEffectivePermission(custom, 'leave_ledger.manage'), false);
  assert.equal(hasEffectivePermission(custom, 'users.manage'), false);

  const reverted = resolveEffectivePermissions('DEPARTMENT_MANAGER', false, ['employees.manage']);
  assert.equal(reverted.includes('employees.manage'), false);
  assert.equal(reverted.includes('approvals.approve_leave_ot'), true);
});

test('Grouped catalog covers every key in PERMISSION_KEYS', () => {
  const groups = getGroupedPermissionCatalog();
  const flattenedKeys = groups.flatMap((g) => g.items.map((i) => i.key));
  assert.equal(flattenedKeys.length, PERMISSION_KEYS.length);
});
