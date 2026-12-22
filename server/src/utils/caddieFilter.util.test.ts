import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldShowInWeeklySchedule } from './caddieFilter.util';

test('shouldShowInWeeklySchedule keeps all employees in non-caddie departments', () => {
  assert.equal(
    shouldShowInWeeklySchedule('BP.HCNS', { caddieNumber: null, position: 'Nhân viên' }),
    true
  );
  assert.equal(
    shouldShowInWeeklySchedule('BP.FO', { caddieNumber: '05', position: 'Lễ tân' }),
    true
  );
});

test('shouldShowInWeeklySchedule keeps only managers in BP.Caddie and hides numbered caddies', () => {
  assert.equal(
    shouldShowInWeeklySchedule('BP.Caddie', { caddieNumber: null, position: 'Tổ trưởng' }),
    true
  );
  assert.equal(
    shouldShowInWeeklySchedule('BP.Caddie', { caddieNumber: null, position: 'Tổ phó' }),
    true
  );
  assert.equal(
    shouldShowInWeeklySchedule('BP.Caddie', { caddieNumber: null, position: 'TBP' }),
    true
  );
  assert.equal(
    shouldShowInWeeklySchedule('BP.Caddie', { caddieNumber: '01', position: 'Caddie' }),
    false
  );
  assert.equal(
    shouldShowInWeeklySchedule('BP.Caddie', { caddieNumber: '12', position: 'Nhân viên' }),
    false
  );
});
