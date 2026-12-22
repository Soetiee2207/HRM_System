import type { LeaveLedgerRow } from '@/types';

export interface LeaveLedgerTotals {
  dailyAnnualLeave: number[];
  dailyAnyOffCount: number[];
  dailyBreakdown: Array<Record<string, number>>;
  TN: number;
  TN1x: number;
  PC: number;
  NL: number;
  NBL: number;
  NT: number;
  NBT: number;
  NO: number;
  NCO: number;
  NBH: number;
  NTS: number;
  NKL: number;
}

export interface LeaveLedgerDepartmentGroup {
  departmentId: string;
  departmentCode: string;
  departmentName: string;
  rows: LeaveLedgerRow[];
  totals: LeaveLedgerTotals;
}

export function getAnnualLeaveDayWeight(rawCode?: string | null): number {
  const code = (rawCode ?? '').trim().toUpperCase();
  if (!code) return 0;
  if (code === 'NP' || code === 'P' || code === 'P1') return 1;
  if (
    code === '1/2P' ||
    code === '0.5P' ||
    code === '0,5P' ||
    code.includes('1/2P') ||
    code.includes('NỬA PHÉP')
  ) {
    return 0.5;
  }
  return 0;
}

const KNOWN_OFF_CODES = new Set([
  'NP',
  'P',
  'P1',
  '1/2P',
  '0.5P',
  '0,5P',
  'NT',
  'NBT',
  'NBG',
  'NB',
  'NL',
  'NBL',
  'NỐ',
  'NO',
  'NCỐ',
  'NCO',
  'NBH',
  'NTS',
  'NKL',
  'O',
  'OFF',
]);

function isAnyOffCode(rawCode?: string | null): boolean {
  const code = (rawCode ?? '').trim().toUpperCase();
  if (!code) return false;
  if (getAnnualLeaveDayWeight(code) > 0) return true;
  if (KNOWN_OFF_CODES.has(code)) return true;
  return /^N[A-ZỐÂĂĐÊÔƠƯ]/i.test(code);
}

function createEmptyTotals(daysCount: number): LeaveLedgerTotals {
  return {
    dailyAnnualLeave: Array<number>(daysCount).fill(0),
    dailyAnyOffCount: Array<number>(daysCount).fill(0),
    dailyBreakdown: Array.from({ length: daysCount }, () => ({})),
    TN: 0,
    TN1x: 0,
    PC: 0,
    NL: 0,
    NBL: 0,
    NT: 0,
    NBT: 0,
    NO: 0,
    NCO: 0,
    NBH: 0,
    NTS: 0,
    NKL: 0,
  };
}

function accumulateRow(
  totals: LeaveLedgerTotals,
  row: LeaveLedgerRow,
  daysArray: number[],
  year: number,
  month: number,
  summaryMode: 'MONTH' | 'YTD'
) {
  const padMonth = String(month).padStart(2, '0');
  for (let i = 0; i < daysArray.length; i++) {
    const d = daysArray[i];
    const ymd = `${year}-${padMonth}-${String(d).padStart(2, '0')}`;
    const code = row.monthDays[ymd]?.shiftCode?.trim();
    if (!code) continue;

    const w = getAnnualLeaveDayWeight(code);
    if (w > 0) {
      totals.dailyAnnualLeave[i] += w;
    }
    if (isAnyOffCode(code)) {
      totals.dailyAnyOffCount[i] += 1;
      const upper = code.toUpperCase();
      totals.dailyBreakdown[i][upper] = (totals.dailyBreakdown[i][upper] ?? 0) + 1;
    }
  }

  const sm = row.selectedMonthSummary;
  totals.TN += sm.usedAnnualInMonth;
  totals.TN1x += sm.cumulativeUsedAnnual;

  if (summaryMode === 'MONTH') {
    totals.PC += sm.availableEndOfMonth;
    totals.NL += sm.counts.NL;
    totals.NBL += sm.counts.NBL;
    totals.NT += sm.counts.NT;
    totals.NBT += sm.counts.NBT;
    totals.NO += sm.counts.NO;
    totals.NCO += sm.counts.NCO;
    totals.NBH += sm.counts.NBH;
    totals.NTS += sm.counts.NTS;
    totals.NKL += sm.counts.NKL;
  } else {
    totals.PC += row.ytdSummary.fullYearRemaining;
    totals.NL += row.ytdSummary.NL;
    totals.NBL += row.ytdSummary.NBL;
    totals.NT += row.ytdSummary.NT;
    totals.NBT += row.ytdSummary.NBT;
    totals.NO += row.ytdSummary.NO;
    totals.NCO += row.ytdSummary.NCO;
    totals.NBH += row.ytdSummary.NBH;
    totals.NTS += row.ytdSummary.NTS;
    totals.NKL += row.ytdSummary.NKL;
  }
}

export function groupLeaveLedgerByDepartment(
  rows: LeaveLedgerRow[],
  daysArray: number[],
  year: number,
  month: number,
  summaryMode: 'MONTH' | 'YTD'
): {
  groups: LeaveLedgerDepartmentGroup[];
  companyTotals: LeaveLedgerTotals;
} {
  const groups: LeaveLedgerDepartmentGroup[] = [];
  const map = new Map<string, LeaveLedgerDepartmentGroup>();
  const companyTotals = createEmptyTotals(daysArray.length);

  for (const row of rows) {
    let g = map.get(row.departmentId);
    if (!g) {
      g = {
        departmentId: row.departmentId,
        departmentCode: row.departmentCode,
        departmentName: row.departmentName,
        rows: [],
        totals: createEmptyTotals(daysArray.length),
      };
      map.set(row.departmentId, g);
      groups.push(g);
    }
    g.rows.push(row);
    accumulateRow(g.totals, row, daysArray, year, month, summaryMode);
    accumulateRow(companyTotals, row, daysArray, year, month, summaryMode);
  }

  return { groups, companyTotals };
}

export function buildDailyLeaveTooltip(
  day: number,
  month: number,
  annualTotal: number,
  breakdown: Record<string, number>
): string {
  const padD = String(day).padStart(2, '0');
  const padM = String(month).padStart(2, '0');
  const parts = Object.entries(breakdown).sort((a, b) => a[0].localeCompare(b[0], 'vi'));
  if (parts.length === 0) return `Ngày ${padD}/${padM}: Không có người nghỉ`;
  const annStr = Number.isInteger(annualTotal) ? String(annualTotal) : annualTotal.toFixed(1);
  const detail = parts.map(([code, count]) => `${code}: ${count}`).join(', ');
  return `Ngày ${padD}/${padM}: ${annStr} ngày nghỉ phép · Chi tiết: ${detail}`;
}
