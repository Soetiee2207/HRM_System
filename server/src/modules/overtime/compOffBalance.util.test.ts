import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCompOffBalanceFromRecords,
  computePeriodOpeningBalance,
} from './compOffBalance.util';

test('computeCompOffBalanceFromRecords includes carry-over hours in currentBalance and availableHours', () => {
  // Đỗ Thị Thúy Lợi (1004): TC tồn 1.5h, 0h tăng ca, 0h trừ bù
  const loi = computeCompOffBalanceFromRecords({
    carryOvers: [{ carryOverHours: 1.5 }],
    overtimeRecords: [],
    nbgLeaves: [],
  });
  assert.equal(loi.carryOverHours, 1.5);
  assert.equal(loi.currentBalance, 1.5);
  assert.equal(loi.availableHours, 1.5);

  // Nguyễn Thị Ngọc Ánh (1005): TC tồn 37.5h + OT 6h approved + 2h pending deduct + 1.5h pending NBG
  const anh = computeCompOffBalanceFromRecords({
    carryOvers: [{ carryOverHours: 37.5 }],
    overtimeRecords: [
      { hours: 6, status: 'APPROVED', entryType: 'OVERTIME' },
      { hours: 2, status: 'PENDING_HR', entryType: 'COMP_OFF_DEDUCT' },
    ],
    nbgLeaves: [{ compOffHours: 1.5, status: 'PENDING_HR' }],
  });
  assert.equal(anh.carryOverHours, 37.5);
  assert.equal(anh.earnedApprovedHours, 6);
  assert.equal(anh.usedApprovedHours, 0);
  assert.equal(anh.usedPendingHours, 3.5);
  assert.equal(anh.currentBalance, 43.5);
  assert.equal(anh.availableHours, 40);
});

test('computeCompOffBalanceFromRecords subtracts approved deductions and NBG leaves and clamps availableHours to >= 0', () => {
  const b = computeCompOffBalanceFromRecords({
    carryOvers: [{ carryOverHours: 1.5 }],
    overtimeRecords: [
      { hours: 4, status: 'APPROVED', entryType: 'OVERTIME' },
      { hours: 2, status: 'APPROVED', entryType: 'COMP_OFF_DEDUCT' },
      { hours: 5, status: 'PENDING_HR', entryType: 'COMP_OFF_DEDUCT' },
    ],
    nbgLeaves: [{ compOffHours: 1.5, status: 'APPROVED' }],
  });
  assert.equal(b.currentBalance, 2); // 1.5 + 4 - 2 - 1.5
  assert.equal(b.availableHours, 0); // max(0, 2 - 5)
});

test('computePeriodOpeningBalance carries forward net balance without double-counting carry-over', () => {
  // T01: carryOver=1.5, used 1.5h in T01 -> opening balance for T02 must be 0!
  const t02Opening = computePeriodOpeningBalance({
    carryOverHours: 1.5,
    priorOvertimeApprovedHours: 0,
    priorDeductApprovedHours: 1.5,
    priorNbgApprovedHours: 0,
  });
  assert.equal(t02Opening, 0);

  // T03: carryOver=37.5, earned 6h in T01, deducted 4h in T02, NBG 2h in T02 -> opening 37.5
  const t03Opening = computePeriodOpeningBalance({
    carryOverHours: 37.5,
    priorOvertimeApprovedHours: 6,
    priorDeductApprovedHours: 4,
    priorNbgApprovedHours: 2,
  });
  assert.equal(t03Opening, 37.5);
});
