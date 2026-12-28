import type {
  TimesheetCellData,
  TimesheetEmployeeTotals,
  TimesheetMismatchStatus,
} from '@/types';

export const TIMESHEET_O_OPTIONS = [
  { sourceCode: 'NT', label: 'O (NT)', desc: 'Nghỉ tuần' },
  { sourceCode: 'NBT', label: 'O (NBT)', desc: 'Nghỉ bù tuần (Caddie)' },
  { sourceCode: 'NBH', label: 'O (BH)', desc: 'Nghỉ bảo hiểm' },
  { sourceCode: 'NỐ', label: 'O (Ố)', desc: 'Nghỉ ốm' },
  { sourceCode: 'NCỐ', label: 'O (CỐ)', desc: 'Nghỉ con ốm' },
  { sourceCode: 'NTS', label: 'O (TS)', desc: 'Nghỉ thai sản' },
  { sourceCode: 'NKL', label: 'O (KL)', desc: 'Nghỉ không lương' },
] as const;

export const TIMESHEET_LEGEND = [
  { symbol: '+', label: 'Đi làm đủ ngày công (1.0 công)', tone: 'bg-white border border-zinc-300 text-slate-900' },
  { symbol: '1/2', label: 'Đi làm nửa ngày công (0.5 công)', tone: 'bg-white border border-zinc-300 text-slate-900' },
  { symbol: 'P', label: 'Nghỉ phép năm (1.0 phép — xanh lá đậm)', tone: 'bg-green-600 text-white' },
  { symbol: '1/2P', label: 'Làm nửa ngày + Nghỉ phép nửa ngày (xanh lá đậm)', tone: 'bg-green-500 text-white' },
  { symbol: 'O', label: 'O (NT/XNT) xanh lá đậm; O (NBT) vàng cam; O khác hồng đỏ', tone: 'bg-rose-200 text-rose-950' },
  { symbol: 'L', label: 'Nghỉ lễ hưởng nguyên lương (1.0 công)', tone: 'bg-sky-200 text-sky-950' },
  { symbol: '1/2L', label: 'Nửa ngày nghỉ lễ (0.5 làm + 0.5 lễ = 1.0 công)', tone: 'bg-sky-200 text-sky-950' },
  { symbol: 'BL', label: 'Nghỉ bù lễ (1.0 công)', tone: 'bg-sky-200 text-sky-950' },
  { symbol: '1/2BL', label: 'Nửa ngày nghỉ bù lễ (0.5 làm + 0.5 bù lễ = 1.0 công)', tone: 'bg-sky-200 text-sky-950' },
  { symbol: 'BT', label: 'Nghỉ bù tuần', tone: 'bg-amber-200 text-amber-950' },
  { symbol: 'NBG', label: 'Nghỉ bù giờ (tính 1.0 công như bình thường)', tone: 'bg-amber-200 text-amber-950' },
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
  if (trimmed === '1/2L') {
    return { symbol: '1/2L', sourceCode: cleanSource ?? '1/2 NL', workValue: 0.5, leaveValue: 0, holidayValue: 0.5 };
  }
  if (trimmed === 'BL') {
    return { symbol: 'BL', sourceCode: cleanSource ?? 'NBL', workValue: 0, leaveValue: 0, holidayValue: 1 };
  }
  if (trimmed === '1/2BL') {
    return { symbol: '1/2BL', sourceCode: cleanSource ?? '1/2 NBL', workValue: 0.5, leaveValue: 0, holidayValue: 0.5 };
  }
  if (trimmed === 'BT') {
    return { symbol: 'BT', sourceCode: cleanSource ?? 'NBT', workValue: 0, leaveValue: 0, holidayValue: 0 };
  }
  if (trimmed === 'NBG' || trimmed === 'B') {
    return { symbol: 'NBG', sourceCode: cleanSource ?? 'NBG', workValue: 1, leaveValue: 0, holidayValue: 0 };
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
    else if (c.symbol === 'BT') otherOffDays += 1;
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

export function getTimesheetCellTone(
  symbol: string,
  _isSunday: boolean,
  isMismatchRow: boolean,
  sourceCode?: string | null
): string {
  const s = symbol.trim().toUpperCase();
  const src = (sourceCode ?? '').trim().toUpperCase();

  if (!s) {
    if (isMismatchRow) return 'text-red-400';
    return 'bg-white text-zinc-400';
  }
  if (s === '+' || s === '1/2') {
    return isMismatchRow
      ? 'text-slate-900 font-semibold'
      : 'bg-white text-slate-900 font-semibold';
  }
  if (s === 'P') return 'bg-green-600 text-white font-bold';
  if (s === '1/2P') return 'bg-green-500 text-white font-bold';
  if (s === 'O' && (src === 'NT' || src === 'XNT')) return 'bg-green-600 text-white font-bold';
  if (s === 'O' && (src === '1/2 NT' || src === '1/2NT')) return 'bg-green-500 text-white font-bold';
  if (s === 'O' && (src === 'NBT' || src === 'XNBT' || src === '1/2 NBT' || src === '1/2NBT')) return 'bg-amber-200 text-amber-950 font-semibold';
  if (s === 'O') return 'bg-rose-200 text-rose-950 font-semibold';
  if (s === 'L' || s === '1/2L' || s === 'BL' || s === '1/2BL') return 'bg-sky-200 text-sky-950 font-bold';
  if (s === '1/2' && (src === '1/2 NKL' || src === '1/2NKL')) return 'bg-rose-200 text-rose-950 font-semibold';
  if (s === 'BT' || s === 'NBG' || s === 'B') return 'bg-amber-200 text-amber-950 font-semibold';
  return isMismatchRow ? 'text-zinc-800' : 'bg-white text-zinc-800';
}
