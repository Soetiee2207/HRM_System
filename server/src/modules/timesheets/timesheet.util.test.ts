import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeEmployeeTimesheetTotals,
  evaluateManualTimesheetSymbol,
  getCurrentWeekEndYMD,
  getTimesheetPeriod,
  mapScheduleToTimesheetCell,
} from './timesheet.util';

test('getTimesheetPeriod(2027, 1) covers 2026-12-21 to 2027-01-20 with 27 standard work days', () => {
  const period = getTimesheetPeriod(2027, 1);
  assert.equal(period.startDate, '2026-12-21');
  assert.equal(period.endDate, '2027-01-20');
  assert.equal(period.totalDays, 31);
  assert.equal(period.sundayCount, 4); // 2026-12-27, 2027-01-03, 2027-01-10, 2027-01-17
  assert.equal(period.standardWorkDays, 27);
});

test('getTimesheetPeriod(2027, 3) covers 2027-02-21 to 2027-03-20 with 28 days and 24 standard work days', () => {
  const period = getTimesheetPeriod(2027, 3);
  assert.equal(period.startDate, '2027-02-21');
  assert.equal(period.endDate, '2027-03-20');
  assert.equal(period.totalDays, 28);
  assert.equal(period.sundayCount, 4);
  assert.equal(period.standardWorkDays, 24);
});

test('mapScheduleToTimesheetCell maps work shifts, unpaid O codes, P, 1/2P, and holidays accurately', () => {
  for (const workCode of ['HC', 'A', 'B', 'C', 'G4.5', 'CT']) {
    const cell = mapScheduleToTimesheetCell({ shiftCode: workCode, isWorking: true, workUnits: 1 });
    assert.equal(cell.symbol, '+');
    assert.equal(cell.workValue, 1);
  }

  const halfWork = mapScheduleToTimesheetCell({ shiftCode: '1/2HC', isWorking: true, workUnits: 0.5 });
  assert.equal(halfWork.symbol, '1/2');
  assert.equal(halfWork.workValue, 0.5);

  for (const offCode of ['NT', 'NBH', 'NỐ', 'NCỐ', 'NTS', 'NKL', 'BH', 'Ố', 'CỐ', 'TS', 'KL']) {
    const cell = mapScheduleToTimesheetCell({ shiftCode: offCode, isWorking: false, workUnits: 0 });
    assert.equal(cell.symbol, 'O');
    assert.equal(cell.workValue, 0);
    assert.equal(cell.leaveValue, 0);
    assert.equal(cell.sourceCode, offCode);
  }

  const annualLeave = mapScheduleToTimesheetCell({ shiftCode: 'NP', isWorking: false, workUnits: 0 });
  assert.equal(annualLeave.symbol, 'P');
  assert.equal(annualLeave.leaveValue, 1);

  const halfLeave = mapScheduleToTimesheetCell({ shiftCode: 'HC 1/2P', isWorking: true, workUnits: 0.5 });
  assert.equal(halfLeave.symbol, '1/2P');
  assert.equal(halfLeave.workValue, 0.5);
  assert.equal(halfLeave.leaveValue, 0.5);

  const holiday = mapScheduleToTimesheetCell({ shiftCode: 'NL', isWorking: false, workUnits: 0 });
  assert.equal(holiday.symbol, 'L');
  assert.equal(holiday.holidayValue, 1);
});

test('computeEmployeeTimesheetTotals detects MATCH, UNDER, and OVER against standardWorkDays', () => {
  const plus = evaluateManualTimesheetSymbol('+');
  const p = evaluateManualTimesheetSymbol('P');
  const o = evaluateManualTimesheetSymbol('O', 'NT');

  const exactCells = [...Array(25).fill(plus), ...Array(2).fill(p), ...Array(4).fill(o)];
  const exact = computeEmployeeTimesheetTotals(exactCells, 27);
  assert.equal(exact.workedDays, 25);
  assert.equal(exact.paidLeaveDays, 2);
  assert.equal(exact.unpaidOffDays, 4);
  assert.equal(exact.actualWorkDays, 27);
  assert.equal(exact.variance, 0);
  assert.equal(exact.mismatchStatus, 'MATCH');

  const underCells = [...Array(24).fill(plus), p, ...Array(6).fill(o)];
  const under = computeEmployeeTimesheetTotals(underCells, 27);
  assert.equal(under.actualWorkDays, 25);
  assert.equal(under.variance, -2);
  assert.equal(under.mismatchStatus, 'UNDER');

  const overCells = [...Array(28).fill(plus), ...Array(3).fill(o)];
  const over = computeEmployeeTimesheetTotals(overCells, 27);
  assert.equal(over.actualWorkDays, 28);
  assert.equal(over.variance, 1);
  assert.equal(over.mismatchStatus, 'OVER');
});

test('Caddie XNT, NT, NBT, and XNBT always map to O while non-caddie NBT stays BT', () => {
  for (const code of ['XNT', 'NT', 'NBT', 'XNBT']) {
    const caddieCell = mapScheduleToTimesheetCell({
      shiftCode: code,
      isWorking: false,
      workUnits: 0,
      isCaddie: true,
    });
    assert.equal(caddieCell.symbol, 'O');
    assert.equal(caddieCell.workValue, 0);
    assert.equal(caddieCell.leaveValue, 0);
    assert.equal(caddieCell.holidayValue, 0);
    assert.equal(caddieCell.sourceCode, code);
  }

  const normalNbt = mapScheduleToTimesheetCell({
    shiftCode: 'NBT',
    isWorking: false,
    workUnits: 0,
    isCaddie: false,
  });
  assert.equal(normalNbt.symbol, 'BT');

  const normalXnt = mapScheduleToTimesheetCell({
    shiftCode: 'XNT',
    isWorking: false,
    workUnits: 0,
    isCaddie: false,
  });
  assert.equal(normalXnt.symbol, 'O');
});

test('Half-day off codes and NBL map to exact paid/unpaid timesheet values', () => {
  const nbl = mapScheduleToTimesheetCell({ shiftCode: 'NBL', isWorking: false, workUnits: 1 });
  assert.equal(nbl.symbol, 'BL');
  assert.equal(nbl.holidayValue, 1);

  const halfNp = mapScheduleToTimesheetCell({ shiftCode: '1/2 NP', isWorking: false, workUnits: 1 });
  assert.equal(halfNp.symbol, '1/2P');
  assert.equal(halfNp.workValue, 0.5);
  assert.equal(halfNp.leaveValue, 0.5);

  const halfNl = mapScheduleToTimesheetCell({ shiftCode: '1/2 NL', isWorking: false, workUnits: 1 });
  assert.equal(halfNl.symbol, '1/2L');
  assert.equal(halfNl.workValue, 0.5);
  assert.equal(halfNl.holidayValue, 0.5);

  const halfNbl = mapScheduleToTimesheetCell({ shiftCode: '1/2 NBL', isWorking: false, workUnits: 1 });
  assert.equal(halfNbl.symbol, '1/2BL');
  assert.equal(halfNbl.workValue, 0.5);
  assert.equal(halfNbl.holidayValue, 0.5);

  const halfNkl = mapScheduleToTimesheetCell({ shiftCode: '1/2 NKL', isWorking: false, workUnits: 0.5 });
  assert.equal(halfNkl.symbol, '1/2');
  assert.equal(halfNkl.workValue, 0.5);

  const halfNt = mapScheduleToTimesheetCell({ shiftCode: '1/2 NT', isWorking: false, workUnits: 0 });
  assert.equal(halfNt.symbol, 'O');
  assert.equal(halfNt.workValue, 0);

  const halfNbt = mapScheduleToTimesheetCell({ shiftCode: '1/2 NBT', isWorking: false, workUnits: 0 });
  assert.equal(halfNbt.symbol, 'BT');
  assert.equal(halfNbt.workValue, 0);

  const halfNbtCaddie = mapScheduleToTimesheetCell({
    shiftCode: '1/2 NBT',
    isWorking: false,
    workUnits: 0,
    isCaddie: true,
  });
  assert.equal(halfNbtCaddie.symbol, 'O');

  const totals = computeEmployeeTimesheetTotals([nbl, halfNp, halfNl, halfNbl, halfNkl, halfNt, halfNbt], 4.5);
  assert.equal(totals.actualWorkDays, 4.5);
  assert.equal(totals.mismatchStatus, 'MATCH');
});

test('getCurrentWeekEndYMD returns Sunday of current Mon-Sun week', () => {
  assert.equal(getCurrentWeekEndYMD('2026-12-28'), '2027-01-03');
  assert.equal(getCurrentWeekEndYMD('2026-12-30'), '2027-01-03');
  assert.equal(getCurrentWeekEndYMD('2027-01-03'), '2027-01-03');
  assert.equal(getCurrentWeekEndYMD('2027-01-04'), '2027-01-10');
});

test('NBG maps to NBG symbol with 1.0 full work unit and counts toward actualWorkDays', () => {
  for (const code of ['NBG', 'NB', 'B', 'NB-4', 'NB 8']) {
    const mapped = mapScheduleToTimesheetCell({ shiftCode: code, isWorking: false, workUnits: 0 });
    assert.equal(mapped.symbol, 'NBG');
    assert.equal(mapped.workValue, 1.0);
    assert.equal(mapped.leaveValue, 0);
    assert.equal(mapped.holidayValue, 0);
  }

  const manualNbg = evaluateManualTimesheetSymbol('NBG');
  assert.equal(manualNbg.symbol, 'NBG');
  assert.equal(manualNbg.workValue, 1.0);

  const manualLegacyB = evaluateManualTimesheetSymbol('B');
  assert.equal(manualLegacyB.symbol, 'NBG');
  assert.equal(manualLegacyB.workValue, 1.0);

  const plus = evaluateManualTimesheetSymbol('+');
  const totals = computeEmployeeTimesheetTotals([plus, manualNbg], 2);
  assert.equal(totals.workedDays, 2);
  assert.equal(totals.actualWorkDays, 2);
  assert.equal(totals.otherOffDays, 0);
  assert.equal(totals.mismatchStatus, 'MATCH');
});
