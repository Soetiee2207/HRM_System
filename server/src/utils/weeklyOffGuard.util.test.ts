import test from 'node:test';
import assert from 'node:assert/strict';
import { findExistingWeeklyOffDate } from './weeklyOffGuard.util';
import { isWeeklyOffCode, requiresLeaveApprovalCode } from './shiftFormula.util';

test('findExistingWeeklyOffDate enforces max 1 NT per week while allowing editing same date', () => {
  const entries = [
    { workDate: '2027-01-04', shiftCode: 'HC' },
    { workDate: '2027-01-06', shiftCode: 'NT' },
    { workDate: '2027-01-08', shiftCode: 'NP' },
  ];

  assert.equal(findExistingWeeklyOffDate(entries, '2027-01-06'), null);
  assert.equal(findExistingWeeklyOffDate(entries, '2027-01-07'), '2027-01-06');
});

test('requiresLeaveApprovalCode exempts NT and work shifts while requiring approval for other off codes', () => {
  assert.equal(isWeeklyOffCode('NT'), true);
  assert.equal(isWeeklyOffCode('nt'), true);
  assert.equal(requiresLeaveApprovalCode('NT'), false);
  assert.equal(requiresLeaveApprovalCode('HC'), false);
  assert.equal(requiresLeaveApprovalCode('A6'), false);
  assert.equal(requiresLeaveApprovalCode('CT'), false);

  for (const code of ['NP', '1/2P', 'NBT', 'NBG', 'NL', 'NBL', 'NỐ', 'NCỐ', 'NKL', 'NBH', 'NTS']) {
    assert.equal(requiresLeaveApprovalCode(code), true, `Expected ${code} to require approval`);
  }
});
