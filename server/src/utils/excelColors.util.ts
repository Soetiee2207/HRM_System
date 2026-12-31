import { normalizeShiftCode } from './shiftFormula.util';

export interface ExcelCellVisualStyle {
  fillArgb: string; // e.g. 'FF16A34A'
  fontArgb: string; // e.g. 'FFFFFFFF'
  bold: boolean;
}

/**
 * Shared ARGB color palette matching web Tailwind classes 1-to-1:
 * - Normal work shifts / empty: white bg, dark slate text
 * - NT / XNT / NP / P / O(NT|XNT): bg-green-600 text-white font-bold
 * - 1/2P / HC 1/2P: bg-green-500 text-white font-bold
 * - NL / NBL / L / BL: bg-sky-200 text-sky-950 font-semibold
 * - NBT / XNBT / NBG / NB / BT / B / O(NBT|XNBT): bg-amber-200 text-amber-950 font-semibold
 * - NỐ / NCỐ / NKL / NBH / NTS / O(other): bg-rose-200 text-rose-950 font-semibold
 * - Sunday empty: bg-rose-50 text-rose-700
 * - Mismatch row base (only for empty/work cells — never overrides leave colors): bg-red-50
 */
export const EXCEL_COLOR_PALETTE = {
  white: 'FFFFFFFF',
  slate900: 'FF0F172A',
  slate600: 'FF475569',
  green600: 'FF16A34A',
  green500: 'FF22C55E',
  sky200: 'FFBAE6FD',
  sky950: 'FF082F49',
  amber200: 'FFFDE68A',
  amber950: 'FF451A03',
  rose200: 'FFFECDD3',
  rose950: 'FF4C0519',
  rose50: 'FFFFF1F2',
  rose700: 'FFBE123C',
  red100: 'FFFEE2E2',
  red800: 'FF991B1B',
  blue100: 'FFDBEAFE',
  blue900: 'FF1E3A8A',
  amber100: 'FFFEF3C7',
  amber900: 'FF78350F',
  violet100: 'FFEDE9FE',
  violet900: 'FF4C1D95',
  emerald100: 'FFD1FAE5',
  emerald900: 'FF064E3B',
  emerald50: 'FFECFDF5',
  sky50: 'FFF0F9FF',
  amber50: 'FFFFFBEB',
  zinc100: 'FFF4F4F5',
  zinc200: 'FFE4E4E7',
} as const;

/**
 * Matching cell style for Weekly Schedule & Annual Leave Ledger exports.
 */
export function getScheduleExcelCellStyle(
  rawShiftCode: string | null | undefined,
  options?: { isSunday?: boolean }
): ExcelCellVisualStyle {
  const code = normalizeShiftCode(rawShiftCode).toUpperCase();
  if (!code) {
    return options?.isSunday
      ? {
          fillArgb: EXCEL_COLOR_PALETTE.rose50,
          fontArgb: EXCEL_COLOR_PALETTE.rose700,
          bold: false,
        }
      : {
          fillArgb: EXCEL_COLOR_PALETTE.white,
          fontArgb: EXCEL_COLOR_PALETTE.slate900,
          bold: false,
        };
  }

  if (code === 'NT' || code === 'XNT' || code === 'NP' || code === 'P' || code === 'P1') {
    return {
      fillArgb: EXCEL_COLOR_PALETTE.green600,
      fontArgb: EXCEL_COLOR_PALETTE.white,
      bold: true,
    };
  }
  if (
    code === '1/2P' ||
    code === 'P1/2' ||
    code === '1/2 NP' ||
    code === '1/2NP' ||
    code === '1/2 NT' ||
    code === '1/2NT' ||
    code.includes('1/2P') ||
    code.includes('0.5P') ||
    code.includes('0,5P')
  ) {
    return {
      fillArgb: EXCEL_COLOR_PALETTE.green500,
      fontArgb: EXCEL_COLOR_PALETTE.white,
      bold: true,
    };
  }
  if (['NL', '1/2 NL', '1/2NL', 'NBL', '1/2 NBL', '1/2NBL', 'L', 'BL'].includes(code)) {
    return {
      fillArgb: EXCEL_COLOR_PALETTE.sky200,
      fontArgb: EXCEL_COLOR_PALETTE.sky950,
      bold: true,
    };
  }
  if (['NBT', 'XNBT', '1/2 NBT', '1/2NBT', 'NBG', 'NB', 'BT', 'B'].includes(code) || /^NB[-\s]?\d/i.test(code)) {
    return {
      fillArgb: EXCEL_COLOR_PALETTE.amber200,
      fontArgb: EXCEL_COLOR_PALETTE.amber950,
      bold: true,
    };
  }
  if (
    ['NCD', '1/2 NCD', '1/2NCD', 'CĐ', 'CD'].includes(code)
  ) {
    return {
      fillArgb: EXCEL_COLOR_PALETTE.violet100,
      fontArgb: EXCEL_COLOR_PALETTE.violet900,
      bold: true,
    };
  }
  if (
    ['NỐ', 'NO', 'NCỐ', 'NCO', 'NKL', '1/2 NKL', '1/2NKL', 'NBH', 'NTS', 'OL', 'BH', 'TS'].includes(code)
  ) {
    return {
      fillArgb: EXCEL_COLOR_PALETTE.rose200,
      fontArgb: EXCEL_COLOR_PALETTE.rose950,
      bold: true,
    };
  }

  // Normal working shifts (HC, A*, B*, C, AB, G*, CT, 1/2HC...) -> clean white background
  return {
    fillArgb: EXCEL_COLOR_PALETTE.white,
    fontArgb: EXCEL_COLOR_PALETTE.slate900,
    bold: false,
  };
}

/**
 * Matching cell style for Monthly Timesheet export.
 * Never lets mismatch row background override leave/holiday/off-day colors.
 */
export function getTimesheetExcelCellStyle(
  symbol: string | null | undefined,
  sourceCode: string | null | undefined,
  options?: { isSunday?: boolean; isMismatchRow?: boolean }
): ExcelCellVisualStyle {
  const s = (symbol ?? '').trim().toUpperCase();
  const src = normalizeShiftCode(sourceCode).toUpperCase();

  if (s === 'P') {
    return {
      fillArgb: EXCEL_COLOR_PALETTE.green600,
      fontArgb: EXCEL_COLOR_PALETTE.white,
      bold: true,
    };
  }
  if (s === '1/2P') {
    return {
      fillArgb: EXCEL_COLOR_PALETTE.green500,
      fontArgb: EXCEL_COLOR_PALETTE.white,
      bold: true,
    };
  }
  if (s === 'O' && (src === 'NT' || src === 'XNT')) {
    return {
      fillArgb: EXCEL_COLOR_PALETTE.green600,
      fontArgb: EXCEL_COLOR_PALETTE.white,
      bold: true,
    };
  }
  if (s === 'O' && (src === '1/2 NT' || src === '1/2NT')) {
    return {
      fillArgb: EXCEL_COLOR_PALETTE.green500,
      fontArgb: EXCEL_COLOR_PALETTE.white,
      bold: true,
    };
  }
  if (s === 'O' && (src === 'NBT' || src === 'XNBT' || src === '1/2 NBT' || src === '1/2NBT')) {
    return {
      fillArgb: EXCEL_COLOR_PALETTE.amber200,
      fontArgb: EXCEL_COLOR_PALETTE.amber950,
      bold: true,
    };
  }
  if (s === 'O') {
    return {
      fillArgb: EXCEL_COLOR_PALETTE.rose200,
      fontArgb: EXCEL_COLOR_PALETTE.rose950,
      bold: true,
    };
  }
  if (s === 'L' || s === '1/2L' || s === 'BL' || s === '1/2BL') {
    return {
      fillArgb: EXCEL_COLOR_PALETTE.sky200,
      fontArgb: EXCEL_COLOR_PALETTE.sky950,
      bold: true,
    };
  }
  if (s === '1/2' && (src === '1/2 NKL' || src === '1/2NKL')) {
    return {
      fillArgb: EXCEL_COLOR_PALETTE.rose200,
      fontArgb: EXCEL_COLOR_PALETTE.rose950,
      bold: true,
    };
  }
  if (s === 'NCD' || s === '1/2NCD' || s === 'CĐ') {
    return {
      fillArgb: EXCEL_COLOR_PALETTE.violet100,
      fontArgb: EXCEL_COLOR_PALETTE.violet900,
      bold: true,
    };
  }
  if (s === 'BT' || s === 'NBG' || s === 'B') {
    return {
      fillArgb: EXCEL_COLOR_PALETTE.amber200,
      fontArgb: EXCEL_COLOR_PALETTE.amber950,
      bold: true,
    };
  }

  // Empty or '+' / '1/2' working cells
  if (options?.isMismatchRow) {
    return {
      fillArgb: EXCEL_COLOR_PALETTE.red100,
      fontArgb: s ? EXCEL_COLOR_PALETTE.slate900 : EXCEL_COLOR_PALETTE.red800,
      bold: Boolean(s),
    };
  }
  if (options?.isSunday && !s) {
    return {
      fillArgb: EXCEL_COLOR_PALETTE.rose50,
      fontArgb: EXCEL_COLOR_PALETTE.rose700,
      bold: false,
    };
  }
  return {
    fillArgb: EXCEL_COLOR_PALETTE.white,
    fontArgb: EXCEL_COLOR_PALETTE.slate900,
    bold: Boolean(s),
  };
}

/**
 * Matching cell style for Overtime & Comp-Off Calendar export.
 */
export function getOvertimeCalendarExcelCellStyle(params: {
  overtimeHours: number;
  compOffHours: number;
  nbgFromSchedule?: boolean;
  isSunday?: boolean;
}): ExcelCellVisualStyle {
  const hasOt = params.overtimeHours > 0;
  const hasComp = params.compOffHours > 0 || Boolean(params.nbgFromSchedule);

  // Match OvertimePage.tsx web colors 1-to-1
  if (hasOt && hasComp) {
    return {
      fillArgb: EXCEL_COLOR_PALETTE.amber100,
      fontArgb: EXCEL_COLOR_PALETTE.amber900,
      bold: true,
    };
  }
  if (hasOt) {
    return {
      fillArgb: EXCEL_COLOR_PALETTE.emerald100,
      fontArgb: EXCEL_COLOR_PALETTE.emerald900,
      bold: true,
    };
  }
  if (hasComp) {
    return {
      fillArgb: EXCEL_COLOR_PALETTE.amber100,
      fontArgb: EXCEL_COLOR_PALETTE.amber900,
      bold: true,
    };
  }
  if (params.isSunday) {
    return {
      fillArgb: EXCEL_COLOR_PALETTE.rose50,
      fontArgb: EXCEL_COLOR_PALETTE.rose700,
      bold: false,
    };
  }
  return {
    fillArgb: EXCEL_COLOR_PALETTE.white,
    fontArgb: EXCEL_COLOR_PALETTE.slate900,
    bold: false,
  };
}
