import type { LeaveLedgerRow } from '@/types';

export type LeaveLedgerDateScope = 'UP_TO_CURRENT_WEEK' | 'SINGLE_WEEK' | 'FULL_MONTH';

export interface DayColumnMeta {
  day: number;
  ymd: string;
  dayOfWeek: number; // 1 = Mon .. 7 = Sun
  weekdayLabel: string; // 'T2'..'CN'
  isSunday: boolean;
}

export interface MonthWeekBucket {
  index: number;
  label: string;
  shortLabel: string;
  days: number[];
  startYMD: string;
  endYMD: string;
  isCurrentWeek: boolean;
  isFutureWeek: boolean;
}

const WEEKDAY_SHORT_LABELS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function addDaysYMD(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

export function getClientCurrentWeekEndYMD(todayYMD?: string): string {
  if (!todayYMD || !/^\d{4}-\d{2}-\d{2}$/.test(todayYMD)) return '';
  const [y, m, d] = todayYMD.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const jsDay = dt.getUTCDay(); // 0=Sun..6=Sat
  const daysUntilSunday = jsDay === 0 ? 0 : 7 - jsDay;
  dt.setUTCDate(dt.getUTCDate() + daysUntilSunday);
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

export function getDayMeta(year: number, month: number, day: number): DayColumnMeta {
  const dt = new Date(Date.UTC(year, month - 1, day));
  const jsDay = dt.getUTCDay(); // 0=Sun..6=Sat
  const dayOfWeek = jsDay === 0 ? 7 : jsDay;
  return {
    day,
    ymd: `${year}-${pad2(month)}-${pad2(day)}`,
    dayOfWeek,
    weekdayLabel: WEEKDAY_SHORT_LABELS[dayOfWeek - 1],
    isSunday: dayOfWeek === 7,
  };
}

export function buildMonthWeeks(
  year: number,
  month: number,
  daysInMonth: number,
  currentWeekEndYMD?: string
): MonthWeekBucket[] {
  const buckets: MonthWeekBucket[] = [];
  const currentWeekStartYMD =
    currentWeekEndYMD && /^\d{4}-\d{2}-\d{2}$/.test(currentWeekEndYMD)
      ? addDaysYMD(currentWeekEndYMD, -6)
      : '';

  let currentDays: number[] = [];
  let startYMD = '';

  const flush = (endYMD: string) => {
    if (currentDays.length === 0) return;
    const index = buckets.length;
    const first = pad2(currentDays[0]);
    const last = pad2(currentDays[currentDays.length - 1]);
    const mStr = pad2(month);
    const range = currentDays.length === 1 ? `${first}/${mStr}` : `${first}–${last}/${mStr}`;
    const isCurrentWeek = Boolean(
      currentWeekEndYMD && startYMD <= currentWeekEndYMD && endYMD >= currentWeekStartYMD
    );
    const isFutureWeek = Boolean(currentWeekEndYMD && startYMD > currentWeekEndYMD);
    buckets.push({
      index,
      label: `Tuần ${index + 1} (${range})`,
      shortLabel: `T${index + 1} (${range})`,
      days: currentDays,
      startYMD,
      endYMD,
      isCurrentWeek,
      isFutureWeek,
    });
    currentDays = [];
    startYMD = '';
  };

  for (let d = 1; d <= daysInMonth; d++) {
    const meta = getDayMeta(year, month, d);
    if (currentDays.length === 0) startYMD = meta.ymd;
    currentDays.push(d);
    if (meta.isSunday || d === daysInMonth) {
      flush(meta.ymd);
    }
  }

  return buckets;
}

export function getDefaultWeekIndexForMonth(weeks: MonthWeekBucket[]): number {
  const found = weeks.find((w) => w.isCurrentWeek);
  return found ? found.index : 0;
}

export function getVisibleDaysForScope(params: {
  year: number;
  month: number;
  daysInMonth: number;
  scope: LeaveLedgerDateScope;
  selectedWeekIndex: number;
  currentWeekEndYMD?: string;
}): number[] {
  const { year, month, daysInMonth, scope, selectedWeekIndex, currentWeekEndYMD } = params;
  const fullMonth = Array.from({ length: daysInMonth }, (_, i) => i + 1);

  if (scope === 'FULL_MONTH') return fullMonth;

  if (scope === 'SINGLE_WEEK') {
    const weeks = buildMonthWeeks(year, month, daysInMonth, currentWeekEndYMD);
    return weeks[selectedWeekIndex]?.days ?? weeks[0]?.days ?? [];
  }

  // UP_TO_CURRENT_WEEK
  if (!currentWeekEndYMD || !/^\d{4}-\d{2}-\d{2}$/.test(currentWeekEndYMD)) {
    return fullMonth;
  }
  const mStr = pad2(month);
  return fullMonth.filter((d) => `${year}-${mStr}-${pad2(d)}` <= currentWeekEndYMD);
}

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
