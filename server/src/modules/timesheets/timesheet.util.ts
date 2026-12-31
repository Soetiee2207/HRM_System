import { normalizeShiftCode } from '../../utils/shiftFormula.util';
import { formatDMY, formatYMD, getCurrentWeekEndYMD, parseYMD } from '../../utils/week2027.util';

export { getCurrentWeekEndYMD };

export interface TimesheetDayInfo {
  date: string; // YYYY-MM-DD
  dayNumber: number;
  monthNumber: number;
  dayOfWeek: number; // 1=Mon .. 7=Sun
  dayLabel: string; // T2 .. CN
  isSunday: boolean;
}

export interface TimesheetPeriodInfo {
  year: number;
  month: number;
  startDate: string;
  endDate: string;
  label: string;
  totalDays: number;
  sundayCount: number;
  standardWorkDays: number;
  days: TimesheetDayInfo[];
}

export interface TimesheetCellComputed {
  symbol: string;
  sourceCode: string | null;
  workValue: number;
  leaveValue: number;
  holidayValue: number;
}

export type TimesheetMismatchStatus = 'MATCH' | 'UNDER' | 'OVER';

export interface TimesheetEmployeeTotals {
  standardWorkDays: number;
  workedDays: number;
  paidLeaveDays: number;
  holidayDays: number;
  unpaidOffDays: number;
  otherOffDays: number;
  actualWorkDays: number;
  variance: number;
  mismatchStatus: TimesheetMismatchStatus;
}

const DAY_SHORT_LABELS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

const UNPAID_O_CODES = new Set([
  'NT',
  'XNT',
  'XNBT',
  'NBH',
  'BH',
  'NỐ',
  'Ố',
  'NO',
  'NCỐ',
  'CỐ',
  'NCO',
  'NTS',
  'TS',
  'NKL',
  'KL',
  'OL',
  'O',
  '0',
]);

const CADDIE_O_CODES = new Set(['NT', 'XNT', '1/2 NT', '1/2NT', 'NBT', 'XNBT', '1/2 NBT', '1/2NBT']);

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function getTimesheetPeriod(year: number, month: number): TimesheetPeriodInfo {
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    throw new Error('Tháng chấm công phải nằm trong khoảng 1..12.');
  }

  const start =
    month === 1
      ? new Date(Date.UTC(year - 1, 11, 21))
      : new Date(Date.UTC(year, month - 2, 21));
  const end = new Date(Date.UTC(year, month - 1, 20));

  const days: TimesheetDayInfo[] = [];
  const cursor = new Date(start.getTime());
  while (cursor.getTime() <= end.getTime()) {
    const jsDay = cursor.getUTCDay(); // 0=Sun..6=Sat
    const dayOfWeek = jsDay === 0 ? 7 : jsDay;
    const isSunday = dayOfWeek === 7;
    days.push({
      date: formatYMD(cursor),
      dayNumber: cursor.getUTCDate(),
      monthNumber: cursor.getUTCMonth() + 1,
      dayOfWeek,
      dayLabel: DAY_SHORT_LABELS[dayOfWeek - 1],
      isSunday,
    });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  const totalDays = days.length;
  const sundayCount = days.filter((d) => d.isSunday).length;
  const standardWorkDays = totalDays - sundayCount;
  const startDate = formatYMD(start);
  const endDate = formatYMD(end);
  const padMonth = String(month).padStart(2, '0');

  return {
    year,
    month,
    startDate,
    endDate,
    label: `Kỳ T${padMonth}/${year} (${formatDMY(startDate)} – ${formatDMY(endDate)})`,
    totalDays,
    sundayCount,
    standardWorkDays,
    days,
  };
}

export function mapScheduleToTimesheetCell(schedule: {
  shiftCode: string;
  isWorking: boolean;
  workUnits: number;
  isCaddie?: boolean;
}): TimesheetCellComputed {
  const raw = normalizeShiftCode(schedule.shiftCode);
  const upper = raw.toUpperCase();

  if (!upper) {
    return { symbol: '', sourceCode: null, workValue: 0, leaveValue: 0, holidayValue: 0 };
  }

  // Riêng bộ phận Caddie: XNT, NT, NBT (và XNBT) đều ghi nhận ký hiệu 'O' trong bảng chấm công
  if (schedule.isCaddie && CADDIE_O_CODES.has(upper)) {
    return { symbol: 'O', sourceCode: raw, workValue: 0, leaveValue: 0, holidayValue: 0 };
  }

  if (
    upper === '1/2P' ||
    upper === 'P1/2' ||
    upper === '1/2 NP' ||
    upper === '1/2NP' ||
    upper.includes('1/2P') ||
    upper.includes('P1/2')
  ) {
    return {
      symbol: '1/2P',
      sourceCode: raw,
      workValue: 0.5,
      leaveValue: 0.5,
      holidayValue: 0,
    };
  }

  if (upper === '1/2 NL' || upper === '1/2NL') {
    return {
      symbol: '1/2L',
      sourceCode: raw,
      workValue: 0.5,
      leaveValue: 0,
      holidayValue: 0.5,
    };
  }

  if (upper === '1/2 NBL' || upper === '1/2NBL') {
    return {
      symbol: '1/2BL',
      sourceCode: raw,
      workValue: 0.5,
      leaveValue: 0,
      holidayValue: 0.5,
    };
  }

  if (upper === '1/2 NKL' || upper === '1/2NKL') {
    return {
      symbol: '1/2',
      sourceCode: raw,
      workValue: 0.5,
      leaveValue: 0,
      holidayValue: 0,
    };
  }

  if (upper === '1/2 NT' || upper === '1/2NT') {
    return {
      symbol: 'O',
      sourceCode: raw,
      workValue: 0,
      leaveValue: 0,
      holidayValue: 0,
    };
  }

  if (upper === '1/2 NBT' || upper === '1/2NBT') {
    return {
      symbol: schedule.isCaddie ? 'O' : 'BT',
      sourceCode: raw,
      workValue: 0,
      leaveValue: 0,
      holidayValue: 0,
    };
  }

  // Ca làm việc thực tế (bao gồm cả ca chiều 'B', ca sáng 'A', ca đêm 'C', HC, CT...) luôn chấm '+' hoặc '1/2'
  if (schedule.isWorking && schedule.workUnits > 0) {
    if (schedule.workUnits <= 0.5) {
      return { symbol: '1/2', sourceCode: raw, workValue: 0.5, leaveValue: 0, holidayValue: 0 };
    }
    return { symbol: '+', sourceCode: raw, workValue: 1.0, leaveValue: 0, holidayValue: 0 };
  }

  if (upper === 'NP' || upper === 'P') {
    return { symbol: 'P', sourceCode: raw, workValue: 0, leaveValue: 1.0, holidayValue: 0 };
  }

  if (upper === 'NL' || upper === 'L') {
    return { symbol: 'L', sourceCode: raw, workValue: 0, leaveValue: 0, holidayValue: 1.0 };
  }

  if (upper === 'NBL' || upper === 'BL') {
    return { symbol: 'BL', sourceCode: raw, workValue: 0, leaveValue: 0, holidayValue: 1.0 };
  }

  if (upper === 'NBT' || upper === 'BT') {
    return { symbol: 'BT', sourceCode: raw, workValue: 0, leaveValue: 0, holidayValue: 0 };
  }

  if (upper === 'NBG' || upper === 'NB' || upper === 'B' || /^NB[-\s]?\d+(\.\d+)?$/i.test(upper)) {
    return { symbol: 'NBG', sourceCode: raw, workValue: 1.0, leaveValue: 0, holidayValue: 0 };
  }

  // Paid regime/custom off codes (e.g. NCD / 1/2 NCD configured with workDaysWeight > 0)
  if (!schedule.isWorking && schedule.workUnits > 0) {
    if (upper === '1/2 NCD' || upper === '1/2NCD' || upper === '1/2 CĐ' || upper === '1/2CĐ') {
      return {
        symbol: '1/2NCD',
        sourceCode: raw,
        workValue: 0.5,
        leaveValue: round1(Math.max(0, schedule.workUnits - 0.5)),
        holidayValue: 0,
      };
    }
    if (upper === 'NCD' || upper === 'CĐ' || upper === 'CD') {
      return {
        symbol: 'NCD',
        sourceCode: raw,
        workValue: 0,
        leaveValue: round1(schedule.workUnits),
        holidayValue: 0,
      };
    }
    return {
      symbol: schedule.workUnits <= 0.5 ? '1/2' : raw,
      sourceCode: raw,
      workValue: 0,
      leaveValue: round1(schedule.workUnits),
      holidayValue: 0,
    };
  }

  if (UNPAID_O_CODES.has(upper)) {
    return { symbol: 'O', sourceCode: raw, workValue: 0, leaveValue: 0, holidayValue: 0 };
  }

  return { symbol: 'O', sourceCode: raw, workValue: 0, leaveValue: 0, holidayValue: 0 };
}

export function evaluateManualTimesheetSymbol(
  rawSymbol: string,
  sourceCode?: string | null
): TimesheetCellComputed {
  const trimmed = rawSymbol.trim().toUpperCase();
  const cleanSource = sourceCode?.trim() || null;

  if (!trimmed) {
    return { symbol: '', sourceCode: cleanSource, workValue: 0, leaveValue: 0, holidayValue: 0 };
  }

  if (trimmed === '+') {
    return { symbol: '+', sourceCode: cleanSource ?? '+', workValue: 1.0, leaveValue: 0, holidayValue: 0 };
  }
  if (trimmed === '1/2') {
    return { symbol: '1/2', sourceCode: cleanSource ?? '1/2', workValue: 0.5, leaveValue: 0, holidayValue: 0 };
  }
  if (trimmed === 'P') {
    return { symbol: 'P', sourceCode: cleanSource ?? 'NP', workValue: 0, leaveValue: 1.0, holidayValue: 0 };
  }
  if (trimmed === '1/2P' || trimmed === 'P1/2') {
    return { symbol: '1/2P', sourceCode: cleanSource ?? '1/2P', workValue: 0.5, leaveValue: 0.5, holidayValue: 0 };
  }
  if (trimmed === 'O' || trimmed === '0') {
    return { symbol: 'O', sourceCode: cleanSource ?? 'NT', workValue: 0, leaveValue: 0, holidayValue: 0 };
  }
  if (trimmed === 'L') {
    return { symbol: 'L', sourceCode: cleanSource ?? 'NL', workValue: 0, leaveValue: 0, holidayValue: 1.0 };
  }
  if (trimmed === '1/2L') {
    return { symbol: '1/2L', sourceCode: cleanSource ?? '1/2 NL', workValue: 0.5, leaveValue: 0, holidayValue: 0.5 };
  }
  if (trimmed === 'BL') {
    return { symbol: 'BL', sourceCode: cleanSource ?? 'NBL', workValue: 0, leaveValue: 0, holidayValue: 1.0 };
  }
  if (trimmed === '1/2BL') {
    return { symbol: '1/2BL', sourceCode: cleanSource ?? '1/2 NBL', workValue: 0.5, leaveValue: 0, holidayValue: 0.5 };
  }
  if (trimmed === 'BT') {
    return { symbol: 'BT', sourceCode: cleanSource ?? 'NBT', workValue: 0, leaveValue: 0, holidayValue: 0 };
  }
  if (trimmed === 'NBG' || trimmed === 'B' || /^NB[-\s]?\d+(\.\d+)?$/i.test(trimmed)) {
    return { symbol: 'NBG', sourceCode: cleanSource ?? 'NBG', workValue: 1.0, leaveValue: 0, holidayValue: 0 };
  }
  if (trimmed === 'NCD' || trimmed === 'CĐ' || trimmed === 'CD') {
    return { symbol: 'NCD', sourceCode: cleanSource ?? 'NCD', workValue: 0, leaveValue: 1.0, holidayValue: 0 };
  }
  if (trimmed === '1/2NCD' || trimmed === '1/2 NCD' || trimmed === '1/2CĐ' || trimmed === '1/2CD') {
    return { symbol: '1/2NCD', sourceCode: cleanSource ?? '1/2 NCD', workValue: 0.5, leaveValue: 0.5, holidayValue: 0 };
  }
  if (trimmed === '1/2P/O') {
    return { symbol: '1/2P/O', sourceCode: cleanSource ?? '1/2P/O', workValue: 0, leaveValue: 0.5, holidayValue: 0 };
  }
  if (trimmed === '1/2P/B') {
    return { symbol: '1/2P/B', sourceCode: cleanSource ?? '1/2P/B', workValue: 0, leaveValue: 0.5, holidayValue: 0 };
  }

  throw new Error(
    `Ký hiệu chấm công "${rawSymbol}" không hợp lệ. Chỉ chấp nhận: +, 1/2, P, 1/2P, O, L, 1/2L, BL, 1/2BL, BT, NBG, NCD, 1/2NCD.`
  );
}

export function computeEmployeeTimesheetTotals(
  cells: Array<{
    symbol: string;
    workValue: number;
    leaveValue: number;
    holidayValue: number;
  }>,
  standardWorkDays: number
): TimesheetEmployeeTotals {
  let workedDays = 0;
  let paidLeaveDays = 0;
  let holidayDays = 0;
  let unpaidOffDays = 0;
  let otherOffDays = 0;

  for (const c of cells) {
    workedDays += c.workValue;
    paidLeaveDays += c.leaveValue;
    holidayDays += c.holidayValue;
    if (c.symbol === 'O') {
      unpaidOffDays += 1;
    } else if (c.symbol === 'BT') {
      otherOffDays += 1;
    }
  }

  workedDays = round1(workedDays);
  paidLeaveDays = round1(paidLeaveDays);
  holidayDays = round1(holidayDays);
  const actualWorkDays = round1(workedDays + paidLeaveDays + holidayDays);
  const variance = round1(actualWorkDays - standardWorkDays);
  const mismatchStatus: TimesheetMismatchStatus =
    variance < 0 ? 'UNDER' : variance > 0 ? 'OVER' : 'MATCH';

  return {
    standardWorkDays,
    workedDays,
    paidLeaveDays,
    holidayDays,
    unpaidOffDays,
    otherOffDays,
    actualWorkDays,
    variance,
    mismatchStatus,
  };
}
