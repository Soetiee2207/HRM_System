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

  // Allow two 1/2 NT (0.5 + 0.5 = 1.0), block NT + 1/2 NT (1.5)
  const halfEntries = [
    { workDate: '2027-01-04', shiftCode: '1/2 NT' },
    { workDate: '2027-01-06', shiftCode: 'HC' },
  ];
  assert.equal(findExistingWeeklyOffDate(halfEntries, '2027-01-06', '1/2 NT'), null);
  assert.equal(findExistingWeeklyOffDate(halfEntries, '2027-01-06', 'NT'), '2027-01-04');
  assert.equal(findExistingWeeklyOffDate(entries, '2027-01-07', '1/2 NT'), '2027-01-06');
});

test('requiresLeaveApprovalCode exempts NT, 1/2 NT and work shifts while requiring approval for other off codes', () => {
  assert.equal(isWeeklyOffCode('NT'), true);
  assert.equal(isWeeklyOffCode('nt'), true);
  assert.equal(isWeeklyOffCode('1/2 NT'), true);
  assert.equal(isWeeklyOffCode('1/2NT'), true);
  assert.equal(requiresLeaveApprovalCode('NT'), false);
  assert.equal(requiresLeaveApprovalCode('1/2 NT'), false);
  assert.equal(requiresLeaveApprovalCode('1/2NT'), false);
  assert.equal(requiresLeaveApprovalCode('HC'), false);
  assert.equal(requiresLeaveApprovalCode('A6'), false);
  assert.equal(requiresLeaveApprovalCode('CT'), false);

  for (const code of [
    'NP', '1/2 NP', '1/2P', 'NBT', '1/2 NBT', 'NBG', 'NL', '1/2 NL',
    'NBL', '1/2 NBL', 'NỐ', 'NCỐ', 'NKL', '1/2 NKL', 'NBH', 'NTS',
  ]) {
    assert.equal(requiresLeaveApprovalCode(code), true, `Expected ${code} to require approval`);
  }
});
