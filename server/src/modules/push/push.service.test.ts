import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deriveDeviceLabel,
  resolvePushTargetUrl,
  shouldDeliverPushToSubscription,
  type PushCandidateSubscription,
} from './push.service';

function makeSub(
  overrides: Partial<PushCandidateSubscription> & {
    user?: Partial<PushCandidateSubscription['user']>;
  } = {}
): PushCandidateSubscription {
  return {
    id: 'sub-1',
    userId: 'user-1',
    endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
    p256dh: 'p256dh-key',
    auth: 'auth-key',
    notifyLeave: true,
    notifyWorkShift: true,
    notifyOvertime: true,
    ...overrides,
    user: {
      id: 'user-1',
      role: 'DEPARTMENT_MANAGER',
      departmentId: 'dept-1',
      isActive: true,
      useCustomPermissions: false,
      permissions: [],
      ...overrides.user,
    },
  };
}

test('resolvePushTargetUrl routes each notification category to its separated tab', () => {
  assert.equal(resolvePushTargetUrl('LEAVE'), '/leave-approvals?tab=LEAVE_NOTIFS');
  assert.equal(resolvePushTargetUrl('WORK_SHIFT'), '/leave-approvals?tab=WORK_NOTIFS');
  assert.equal(resolvePushTargetUrl('OVERTIME'), '/leave-approvals?tab=OT_NOTIFS');
});

test('shouldDeliverPushToSubscription skips actor, inactive users, caddies, and muted categories', () => {
  const manager = makeSub();
  assert.equal(
    shouldDeliverPushToSubscription(manager, {
      category: 'LEAVE',
      departmentId: 'dept-1',
      actorId: 'user-1',
    }),
    false
  );
  assert.equal(
    shouldDeliverPushToSubscription(makeSub({ user: { isActive: false } }), {
      category: 'LEAVE',
      departmentId: 'dept-1',
      actorId: 'other',
    }),
    false
  );
  assert.equal(
    shouldDeliverPushToSubscription(makeSub({ user: { role: 'CADDIE' } }), {
      category: 'LEAVE',
      departmentId: 'dept-1',
      actorId: 'other',
    }),
    false
  );
  assert.equal(
    shouldDeliverPushToSubscription(makeSub({ notifyWorkShift: false }), {
      category: 'WORK_SHIFT',
      departmentId: 'dept-1',
      actorId: 'other',
    }),
    false
  );
});

test('shouldDeliverPushToSubscription scopes DEPARTMENT_MANAGER to own dept and lets ADMIN/HR see all', () => {
  const deptMgr = makeSub({ user: { role: 'DEPARTMENT_MANAGER', departmentId: 'dept-1' } });
  assert.equal(
    shouldDeliverPushToSubscription(deptMgr, {
      category: 'LEAVE',
      departmentId: 'dept-1',
      actorId: 'other',
    }),
    true
  );
  assert.equal(
    shouldDeliverPushToSubscription(deptMgr, {
      category: 'LEAVE',
      departmentId: 'dept-2',
      actorId: 'other',
    }),
    false
  );

  const hr = makeSub({ user: { role: 'HR_MANAGER', departmentId: null } });
  assert.equal(
    shouldDeliverPushToSubscription(hr, {
      category: 'WORK_SHIFT',
      departmentId: 'dept-2',
      actorId: 'other',
    }),
    true
  );

  const admin = makeSub({ user: { role: 'ADMIN', departmentId: null } });
  assert.equal(
    shouldDeliverPushToSubscription(admin, {
      category: 'OVERTIME',
      departmentId: null,
      actorId: 'other',
    }),
    true
  );

  // Custom permissions without notifications.receive_overtime should block OVERTIME push
  const limitedMgr = makeSub({
    user: {
      role: 'DEPARTMENT_MANAGER',
      departmentId: 'dept-1',
      useCustomPermissions: true,
      permissions: ['notifications.receive_leave'],
    },
  });
  assert.equal(
    shouldDeliverPushToSubscription(limitedMgr, {
      category: 'LEAVE',
      departmentId: 'dept-1',
      actorId: 'other',
    }),
    true
  );
  assert.equal(
    shouldDeliverPushToSubscription(limitedMgr, {
      category: 'OVERTIME',
      departmentId: 'dept-1',
      actorId: 'other',
    }),
    false
  );
});

test('deriveDeviceLabel produces concise OS and browser labels', () => {
  assert.equal(
    deriveDeviceLabel(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36'
    ),
    'Windows · Chrome'
  );
  assert.equal(
    deriveDeviceLabel(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1'
    ),
    'iPhone · Safari'
  );
});
