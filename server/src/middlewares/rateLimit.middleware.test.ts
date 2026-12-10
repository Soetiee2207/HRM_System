import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertLoginAllowed,
  clearLoginFailures,
  recordLoginFailure,
  resetRateLimitStoreForTest,
} from './rateLimit.middleware';

test('login rate limiter blocks after 10 failed attempts for same IP+email and resets on success', () => {
  resetRateLimitStoreForTest();
  const ip = '192.168.1.10';
  const email = 'admin@damvacgolf.vn';
  const now = 1_700_000_000_000;

  for (let i = 0; i < 10; i++) {
    assertLoginAllowed(ip, email, now + i * 1000);
    recordLoginFailure(ip, email, now + i * 1000);
  }

  assert.throws(() => assertLoginAllowed(ip, email, now + 11_000), {
    statusCode: 429,
    code: 'TOO_MANY_REQUESTS',
  });

  // Clearing on success unlocks account for that IP+email
  clearLoginFailures(ip, email);
  assert.doesNotThrow(() => assertLoginAllowed(ip, email, now + 12_000));

  // Window expiry unlocks automatically after 15 minutes
  for (let i = 0; i < 10; i++) {
    recordLoginFailure(ip, email, now);
  }
  assert.doesNotThrow(() => assertLoginAllowed(ip, email, now + 15 * 60 * 1000 + 1));
});
