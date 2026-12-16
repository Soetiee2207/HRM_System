import type {
  TimesheetCellData,
  TimesheetEmployeeTotals,
  TimesheetMismatchStatus,
} from '@/types';

export const TIMESHEET_O_OPTIONS = [
  { sourceCode: 'NT', label: 'O (NT)', desc: 'Nghỉ tuần' },
  { sourceCode: 'NBH', label: 'O (BH)', desc: 'Nghỉ bảo hiểm' },
  { sourceCode: 'NỐ', label: 'O (Ố)', desc: 'Nghỉ ốm' },
  { sourceCode: 'NCỐ', label: 'O (CỐ)', desc: 'Nghỉ con ốm' },
  { sourceCode: 'NTS', label: 'O (TS)', desc: 'Nghỉ thai sản' },
  { sourceCode: 'NKL', label: 'O (KL)', desc: 'Nghỉ không lương' },
] as const;

export const TIMESHEET_LEGEND = [
  { symbol: '+', label: 'Đi làm đủ ngày công (1.0 công)', tone: 'bg-emerald-100 text-emerald-900' },
  { symbol: '1/2', label: 'Đi làm nửa ngày công (0.5 công)', tone: 'bg-teal-100 text-teal-900' },
  { symbol: 'P', label: 'Nghỉ phép năm (1.0 phép — tính công)', tone: 'bg-orange-100 text-orange-900' },
  { symbol: '1/2P', label: 'Làm nửa ngày + Nghỉ phép nửa ngày (0.5 công + 0.5 phép)', tone: 'bg-amber-100 text-amber-900' },
  { symbol: 'O', label: 'Không tính công: NT / BH / Ố / CỐ / TS / KL', tone: 'bg-slate-200 text-slate-800' },
  { symbol: 'L', label: 'Nghỉ lễ hưởng nguyên lương (1.0 công)', tone: 'bg-sky-100 text-sky-900' },
  { symbol: 'BL', label: 'Nghỉ bù lễ', tone: 'bg-indigo-100 text-indigo-900' },
  { symbol: 'BT', label: 'Nghỉ bù tuần', tone: 'bg-indigo-100 text-indigo-900' },
  { symbol: 'B', label: 'Nghỉ bù giờ', tone: 'bg-indigo-100 text-indigo-900' },
] as const;

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function evaluateManualTimesheetSymbolClient(
  rawSymbol: string,
  sourceCode?: string | null
): {
  symbol: string;
  sourceCode: string | null;
  workValue: number;
  leaveValue: number;
  holidayValue: number;
} {
  const trimmed = rawSymbol.trim().toUpperCase();
  const cleanSource = sourceCode?.trim() || null;

  if (!trimmed) {
    return { symbol: '', sourceCode: cleanSource, workValue: 0, leaveValue: 0, holidayValue: 0 };
  }
  if (trimmed === '+') {
    return { symbol: '+', sourceCode: cleanSource ?? '+', workValue: 1, leaveValue: 0, holidayValue: 0 };
  }
  if (trimmed === '1/2') {
    return { symbol: '1/2', sourceCode: cleanSource ?? '1/2', workValue: 0.5, leaveValue: 0, holidayValue: 0 };
  }
  if (trimmed === 'P') {
    return { symbol: 'P', sourceCode: cleanSource ?? 'NP', workValue: 0, leaveValue: 1, holidayValue: 0 };
  }
  if (trimmed === '1/2P' || trimmed === 'P1/2') {
    return { symbol: '1/2P', sourceCode: cleanSource ?? '1/2P', workValue: 0.5, leaveValue: 0.5, holidayValue: 0 };
  }
  if (trimmed === 'O' || trimmed === '0') {
    return { symbol: 'O', sourceCode: cleanSource ?? 'NT', workValue: 0, leaveValue: 0, holidayValue: 0 };
  }
  if (trimmed === 'L') {
    return { symbol: 'L', sourceCode: cleanSource ?? 'NL', workValue: 0, leaveValue: 0, holidayValue: 1 };
  }
  if (trimmed === 'BL') {
    return { symbol: 'BL', sourceCode: cleanSource ?? 'NBL', workValue: 0, leaveValue: 0, holidayValue: 0 };
  }
  if (trimmed === 'BT') {
    return { symbol: 'BT', sourceCode: cleanSource ?? 'NBT', workValue: 0, leaveValue: 0, holidayValue: 0 };
  }
  if (trimmed === 'B') {
    return { symbol: 'B', sourceCode: cleanSource ?? 'NBG', workValue: 0, leaveValue: 0, holidayValue: 0 };
  }

  return { symbol: trimmed, sourceCode: cleanSource, workValue: 0, leaveValue: 0, holidayValue: 0 };
}

export function computeEmployeeTimesheetTotalsClient(
  days: Record<string, TimesheetCellData>,
  standardWorkDays: number,
  overtimeHours = 0
): TimesheetEmployeeTotals {
  let workedDays = 0;
  let paidLeaveDays = 0;
  let holidayDays = 0;
  let unpaidOffDays = 0;
  let otherOffDays = 0;

  for (const c of Object.values(days)) {
    if (!c) continue;
    workedDays += c.workValue;
    paidLeaveDays += c.leaveValue;
    holidayDays += c.holidayValue;
    if (c.symbol === 'O') unpaidOffDays += 1;
    else if (c.symbol === 'BL' || c.symbol === 'BT' || c.symbol === 'B') otherOffDays += 1;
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
    overtimeHours,
  };
}

export function getTimesheetCellTone(symbol: string, isSunday: boolean, isMismatchRow: boolean): string {
  const s = symbol.trim().toUpperCase();
  if (!s) {
    if (isMismatchRow) return 'text-red-400';
    return isSunday ? 'bg-rose-50/40 text-zinc-400' : 'text-zinc-400';
  }
  if (s === '+') {
    return isMismatchRow ? 'text-emerald-900 font-semibold' : 'bg-emerald-50/60 text-emerald-900 font-semibold';
  }
  if (s === '1/2') return 'bg-teal-50 text-teal-900 font-semibold';
  if (s === 'P') return 'bg-orange-100/90 text-orange-900 font-bold';
  if (s === '1/2P') return 'bg-amber-100/90 text-amber-900 font-bold';
  if (s === 'O') return 'bg-slate-200/80 text-slate-800 font-semibold';
  if (s === 'L') return 'bg-sky-100 text-sky-900 font-bold';
  if (s === 'BL' || s === 'BT' || s === 'B') return 'bg-indigo-100/80 text-indigo-900 font-semibold';
  return 'text-zinc-800';
}
