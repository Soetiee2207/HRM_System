import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EXCEL_COLOR_PALETTE,
  getOvertimeCalendarExcelCellStyle,
  getScheduleExcelCellStyle,
  getTimesheetExcelCellStyle,
} from './excelColors.util';

test('getScheduleExcelCellStyle matches web palette for work shifts, NT/NP, and leave groups', () => {
  assert.equal(getScheduleExcelCellStyle('HC').fillArgb, EXCEL_COLOR_PALETTE.white);
  assert.equal(getScheduleExcelCellStyle('A').fillArgb, EXCEL_COLOR_PALETTE.white);
  assert.equal(getScheduleExcelCellStyle('NT').fillArgb, EXCEL_COLOR_PALETTE.green600);
  assert.equal(getScheduleExcelCellStyle('NT').fontArgb, EXCEL_COLOR_PALETTE.white);
  assert.equal(getScheduleExcelCellStyle('XNT').fillArgb, EXCEL_COLOR_PALETTE.green600);
  assert.equal(getScheduleExcelCellStyle('NP').fillArgb, EXCEL_COLOR_PALETTE.green600);
  assert.equal(getScheduleExcelCellStyle('1/2P').fillArgb, EXCEL_COLOR_PALETTE.green500);
  assert.equal(getScheduleExcelCellStyle('1/2 NP').fillArgb, EXCEL_COLOR_PALETTE.green500);
  assert.equal(getScheduleExcelCellStyle('1/2 NT').fillArgb, EXCEL_COLOR_PALETTE.green500);
  assert.equal(getScheduleExcelCellStyle('NL').fillArgb, EXCEL_COLOR_PALETTE.sky200);
  assert.equal(getScheduleExcelCellStyle('1/2 NL').fillArgb, EXCEL_COLOR_PALETTE.sky200);
  assert.equal(getScheduleExcelCellStyle('1/2 NBL').fillArgb, EXCEL_COLOR_PALETTE.sky200);
  assert.equal(getScheduleExcelCellStyle('NBT').fillArgb, EXCEL_COLOR_PALETTE.amber200);
  assert.equal(getScheduleExcelCellStyle('1/2 NBT').fillArgb, EXCEL_COLOR_PALETTE.amber200);
  assert.equal(getScheduleExcelCellStyle('NBG').fillArgb, EXCEL_COLOR_PALETTE.amber200);
  assert.equal(getScheduleExcelCellStyle('NỐ').fillArgb, EXCEL_COLOR_PALETTE.rose200);
  assert.equal(getScheduleExcelCellStyle('NKL').fillArgb, EXCEL_COLOR_PALETTE.rose200);
  assert.equal(getScheduleExcelCellStyle('1/2 NKL').fillArgb, EXCEL_COLOR_PALETTE.rose200);
});

test('getTimesheetExcelCellStyle preserves leave colors even on mismatch rows', () => {
  const pOnMismatch = getTimesheetExcelCellStyle('P', 'NP', { isMismatchRow: true });
  assert.equal(pOnMismatch.fillArgb, EXCEL_COLOR_PALETTE.green600);
  assert.equal(pOnMismatch.fontArgb, EXCEL_COLOR_PALETTE.white);

  const oNt = getTimesheetExcelCellStyle('O', 'NT', { isMismatchRow: true });
  assert.equal(oNt.fillArgb, EXCEL_COLOR_PALETTE.green600);

  const oXnt = getTimesheetExcelCellStyle('O', 'XNT', { isMismatchRow: true });
  assert.equal(oXnt.fillArgb, EXCEL_COLOR_PALETTE.green600);

  const oNbt = getTimesheetExcelCellStyle('O', 'NBT', { isMismatchRow: true });
  assert.equal(oNbt.fillArgb, EXCEL_COLOR_PALETTE.amber200);

  const oSick = getTimesheetExcelCellStyle('O', 'NỐ', { isMismatchRow: true });
  assert.equal(oSick.fillArgb, EXCEL_COLOR_PALETTE.rose200);

  const plusOnMismatch = getTimesheetExcelCellStyle('+', 'HC', { isMismatchRow: true });
  assert.equal(plusOnMismatch.fillArgb, EXCEL_COLOR_PALETTE.red100);
});

test('getOvertimeCalendarExcelCellStyle matches OvertimePage web palette', () => {
  assert.equal(
    getOvertimeCalendarExcelCellStyle({ overtimeHours: 2, compOffHours: 0 }).fillArgb,
    EXCEL_COLOR_PALETTE.emerald100
  );
  assert.equal(
    getOvertimeCalendarExcelCellStyle({ overtimeHours: 0, compOffHours: 4 }).fillArgb,
    EXCEL_COLOR_PALETTE.amber100
  );
  assert.equal(
    getOvertimeCalendarExcelCellStyle({ overtimeHours: 2, compOffHours: 2 }).fillArgb,
    EXCEL_COLOR_PALETTE.amber100
  );
  assert.equal(
    getOvertimeCalendarExcelCellStyle({ overtimeHours: 0, compOffHours: 0, isSunday: true })
      .fillArgb,
    EXCEL_COLOR_PALETTE.rose50
  );
});
