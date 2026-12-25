import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateEmployeeLeaveLedger,
  classifyLeaveLedgerCode,
  getAvailableLeaveAsOfDate,
} from './leaveBalance.util';

test('Customer example: carry-over (max 2) expires after 31/03, deducts carry-over -> seniority -> accrued annual (1/month)', () => {
  // Nhân viên A năm 2026: Phép tồn 2025 = 2, Thâm niên = 1 (6 năm làm việc), Phép năm = 12 (Tổng = 15)
  const calc = calculateEmployeeLeaveLedger(
    {
      year: 2026,
      contractDateYMD: '2020-01-01',
      carryOverDays: 2,
      carryOverExpiryDateYMD: '2026-03-31',
      asOfDateYMD: '2026-12-31',
    },
    [
      // Tháng 1: nghỉ 1 ngày NP (15/01) -> trừ 1 phép tồn
      { workDate: '2026-01-15', shiftCode: 'NP' },
      // Tháng 2 & 3: không nghỉ NP (nhưng có nghỉ NT và NỐ không trừ phép)
      { workDate: '2026-02-08', shiftCode: 'NT' },
      { workDate: '2026-03-10', shiftCode: 'NỐ' },
      // Tháng 4: nghỉ 2 ngày NP (10/04, 11/04) -> tồn còn lại (1) đã hủy về 0 sau 31/03 -> trừ 1 thâm niên -> trừ 1 phép năm
      { workDate: '2026-04-10', shiftCode: 'NP' },
      { workDate: '2026-04-11', shiftCode: 'NP' },
    ]
  );

  assert.equal(calc.seniorityDays, 1);
  assert.equal(calc.carryOverDays, 2);
  assert.equal(calc.totalEntitlement, 15);

  // Tháng 1: trừ 1 tồn -> còn 1 tồn, 1 thâm niên, 1 phép năm cộng dồn => khả dụng cuối T1 = 3
  const m1 = calc.months[0];
  assert.equal(m1.deductedCarryOver, 1);
  assert.equal(m1.carryOverEnd, 1);
  assert.equal(m1.seniorityEnd, 1);
  assert.equal(m1.annualAccruedEnd, 1);
  assert.equal(m1.availableEndOfMonth, 3);

  // Tháng 2: phép năm cộng dồn thành 2 -> khả dụng cuối T2 = 1 + 1 + 2 = 4
  const m2 = calc.months[1];
  assert.equal(m2.counts.NT, 1);
  assert.equal(m2.annualAccruedEnd, 2);
  assert.equal(m2.availableEndOfMonth, 4);

  // Tháng 3: phép năm cộng dồn thành 3 -> khả dụng cuối T3 = 1 + 1 + 3 = 5
  const m3 = calc.months[2];
  assert.equal(m3.counts.NO, 1);
  assert.equal(m3.annualAccruedEnd, 3);
  assert.equal(m3.availableEndOfMonth, 5);

  // Tháng 4: 1 ngày phép tồn chưa dùng hết bị hủy về 0; cộng dồn phép năm lên 4; nghỉ 2 ngày -> trừ 1 thâm niên (về 0) & trừ 1 phép năm (còn 3)
  const m4 = calc.months[3];
  assert.equal(m4.expiredCarryOver, 1);
  assert.equal(m4.carryOverEnd, 0);
  assert.equal(m4.deductedSeniority, 1);
  assert.equal(m4.seniorityEnd, 0);
  assert.equal(m4.deductedAnnual, 1);
  assert.equal(m4.annualAccruedEnd, 3);
  assert.equal(m4.availableEndOfMonth, 3);
  assert.equal(m4.fullYearRemainingEndOfMonth, 11); // 3 khả dụng T4 + 8 tháng (T5..T12)
});

test('Carry-over is strictly capped at 2 days and supports half-day 1/2P on 31/03 before expiry', () => {
  const calc = calculateEmployeeLeaveLedger(
    {
      year: 2026,
      contractDateYMD: '2024-01-01',
      carryOverDays: 5, // vượt quá 2 -> chỉ được tối đa 2
      carryOverExpiryDateYMD: '2026-03-31',
      asOfDateYMD: '2026-12-31',
    },
    [
      // Nghỉ 1/2P đúng ngày 31/03 vẫn được trừ từ phép tồn
      { workDate: '2026-03-31', shiftCode: '1/2P' },
      // Nghỉ NP ngày 01/04 thì 1.5 ngày tồn còn lại đã về 0, trừ vào phép năm tích lũy (4 - 1 = 3)
      { workDate: '2026-04-01', shiftCode: 'NP' },
    ]
  );

  assert.equal(calc.carryOverDays, 2);
  assert.equal(calc.months[2].deductedCarryOver, 0.5);
  assert.equal(calc.months[2].carryOverEnd, 1.5);
  assert.equal(calc.months[3].expiredCarryOver, 1.5);
  assert.equal(calc.months[3].deductedAnnual, 1);
  assert.equal(calc.months[3].annualAccruedEnd, 3);
  assert.equal(calc.ytdTotals.TN, 1.5);

  const availApr15 = getAvailableLeaveAsOfDate(calc, '2026-04-15');
  assert.equal(availApr15.remCarryOver, 0);
  assert.equal(availApr15.availableNow, 3);
});

test('classifyLeaveLedgerCode maps all standard off codes and Excel legacy codes accurately', () => {
  assert.deepEqual(classifyLeaveLedgerCode('NP'), { TN: 1 });
  assert.deepEqual(classifyLeaveLedgerCode('1/2P'), { TN: 0.5 });
  assert.deepEqual(classifyLeaveLedgerCode('1/2 NP'), { TN: 0.5 });
  assert.deepEqual(classifyLeaveLedgerCode('1/2NP'), { TN: 0.5 });
  assert.deepEqual(classifyLeaveLedgerCode('HC 1/2P'), { TN: 0.5 });
  assert.deepEqual(classifyLeaveLedgerCode('NT'), { NT: 1 });
  assert.deepEqual(classifyLeaveLedgerCode('1/2 NT'), { NT: 0.5 });
  assert.deepEqual(classifyLeaveLedgerCode('NL'), { NL: 1 });
  assert.deepEqual(classifyLeaveLedgerCode('1/2 NL'), { NL: 0.5 });
  assert.deepEqual(classifyLeaveLedgerCode('NBL'), { NBL: 1 });
  assert.deepEqual(classifyLeaveLedgerCode('1/2 NBL'), { NBL: 0.5 });
  assert.deepEqual(classifyLeaveLedgerCode('NBT'), { NBT: 1 });
  assert.deepEqual(classifyLeaveLedgerCode('1/2 NBT'), { NBT: 0.5 });
  assert.deepEqual(classifyLeaveLedgerCode('NBG'), { NBG: 1 });
  assert.deepEqual(classifyLeaveLedgerCode('NỐ'), { NO: 1 });
  assert.deepEqual(classifyLeaveLedgerCode('NCỐ'), { NCO: 1 });
  assert.deepEqual(classifyLeaveLedgerCode('NBH'), { NBH: 1 });
  assert.deepEqual(classifyLeaveLedgerCode('NTS'), { NTS: 1 });
  assert.deepEqual(classifyLeaveLedgerCode('NKL'), { NKL: 1 });
  assert.deepEqual(classifyLeaveLedgerCode('1/2 NKL'), { NKL: 0.5 });
  assert.deepEqual(classifyLeaveLedgerCode('OL'), { NKL: 1 });
});

test('cumulativeUsedAnnual accumulates from January across TN12, TN13, TN14 including 1/2P', () => {
  const calc = calculateEmployeeLeaveLedger(
    {
      year: 2027,
      contractDateYMD: '2023-01-01',
      annualEntitlement: 12,
      carryOverDays: 0,
      carryOverExpiryDateYMD: '2027-03-31',
      asOfDateYMD: '2027-12-31',
    },
    [
      { workDate: '2027-01-10', shiftCode: 'NP' },
      { workDate: '2027-02-05', shiftCode: '1/2P' },
      { workDate: '2027-02-15', shiftCode: 'NP' },
      { workDate: '2027-03-20', shiftCode: 'NP' },
      { workDate: '2027-04-02', shiftCode: '1/2P' },
    ]
  );

  assert.equal(calc.months[0].usedAnnualInMonth, 1);
  assert.equal(calc.months[0].cumulativeUsedAnnual, 1);
  assert.equal(calc.months[1].usedAnnualInMonth, 1.5);
  assert.equal(calc.months[1].cumulativeUsedAnnual, 2.5); // TN12
  assert.equal(calc.months[2].usedAnnualInMonth, 1);
  assert.equal(calc.months[2].cumulativeUsedAnnual, 3.5); // TN13
  assert.equal(calc.months[3].usedAnnualInMonth, 0.5);
  assert.equal(calc.months[3].cumulativeUsedAnnual, 4); // TN14
  assert.equal(calc.months[4].usedAnnualInMonth, 0);
  assert.equal(calc.months[4].cumulativeUsedAnnual, 4); // TN15
});
