import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatRealtimeSnapshot,
  normalizeRealtimeTopics,
  sanitizeRealtimeSummary,
} from './realtime.service';
import { resolveRealtimeMutationRule } from './realtime.middleware';
import { inferNotificationCategory } from '../../utils/hrNotification.util';

test('normalizeRealtimeTopics deduplicates and keeps only valid topics', () => {
  const out = normalizeRealtimeTopics(['schedules', 'leave_ledger', 'schedules', 'timesheets']);
  assert.deepEqual(out, ['schedules', 'leave_ledger', 'timesheets']);
});

test('sanitizeRealtimeSummary trims whitespace and caps length at 200 chars', () => {
  assert.equal(sanitizeRealtimeSummary('   '), null);
  assert.equal(sanitizeRealtimeSummary(null), null);
  assert.equal(sanitizeRealtimeSummary('  Zalo   Bot:\n báo   nghỉ  '), 'Zalo Bot: báo nghỉ');
  const longText = 'A'.repeat(250);
  assert.equal(sanitizeRealtimeSummary(longText)?.length, 200);
});

test('formatRealtimeSnapshot maps valid rows to ISO strings and ignores unknown topics', () => {
  const now = new Date('2026-12-23T02:00:00.000Z');
  const updatedAt = new Date('2026-12-23T01:59:55.000Z');
  const snap = formatRealtimeSnapshot(
    [
      {
        topic: 'schedules',
        version: 4,
        lastActorId: 'u-1',
        lastSummary: 'Cập nhật lịch tuần',
        updatedAt,
      },
      {
        topic: 'unknown_topic',
        version: 9,
        lastActorId: null,
        lastSummary: null,
        updatedAt,
      },
    ],
    now
  );

  assert.equal(snap.serverTime, '2026-12-23T02:00:00.000Z');
  assert.deepEqual(snap.revisions.schedules, {
    version: 4,
    lastActorId: 'u-1',
    lastSummary: 'Cập nhật lịch tuần',
    updatedAt: '2026-12-23T01:59:55.000Z',
  });
  assert.equal('unknown_topic' in snap.revisions, false);
});

test('resolveRealtimeMutationRule matches mutating domain routes and skips GET or excluded paths', () => {
  assert.equal(resolveRealtimeMutationRule('GET', '/api/v1/schedules/week'), null);
  assert.equal(resolveRealtimeMutationRule('POST', '/api/v1/zalo-bot/simulate'), null);
  assert.equal(resolveRealtimeMutationRule('POST', '/api/v1/zalo-bot/test'), null);
  assert.equal(resolveRealtimeMutationRule('POST', '/api/v1/auth/login'), null);

  const sched = resolveRealtimeMutationRule('PUT', '/api/v1/schedules/cell?week=1');
  assert.ok(sched);
  assert.ok(sched.topics.includes('schedules'));
  assert.ok(sched.topics.includes('leave_ledger'));
  assert.ok(sched.topics.includes('notifications'));

  const lr = resolveRealtimeMutationRule('PATCH', '/api/v1/leave-requests/123/approve');
  assert.ok(lr);
  assert.ok(lr.topics.includes('leave_requests'));
  assert.ok(lr.topics.includes('notifications'));

  const botCfg = resolveRealtimeMutationRule('PUT', '/api/v1/zalo-bot/config');
  assert.ok(botCfg);
  assert.deepEqual(botCfg.topics, ['zalo_bot']);
});

test('inferNotificationCategory separates LEAVE, WORK_SHIFT, and OVERTIME cleanly', () => {
  assert.equal(
    inferNotificationCategory({
      referenceType: 'DailySchedule',
      eventType: 'WORK_SHIFT_SELECTED',
    }),
    'WORK_SHIFT'
  );
  assert.equal(
    inferNotificationCategory({
      referenceType: 'DailySchedule',
      eventType: 'SCHEDULE_LEAVE_SELECTED',
    }),
    'LEAVE'
  );
  assert.equal(
    inferNotificationCategory({
      referenceType: 'LeaveRequest',
      eventType: 'LEAVE_APPROVED_BY_MANAGER',
    }),
    'LEAVE'
  );
  assert.equal(
    inferNotificationCategory({
      referenceType: 'OvertimeRecord',
      eventType: 'OVERTIME_APPROVED_BY_MANAGER',
    }),
    'OVERTIME'
  );
  assert.equal(
    inferNotificationCategory({
      category: 'WORK_SHIFT',
      referenceType: 'Department',
      eventType: 'WORK_SHIFT_BULK_FILLED',
    }),
    'WORK_SHIFT'
  );
});
