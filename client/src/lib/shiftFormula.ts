import type {
  DailyEntry,
  ShiftRule,
  WeekDayInfo,
  WeeklyDepartmentGroup,
  WeeklyEmployeeRow,
} from '@/types';

export const STANDARD_OFF_CODES = [
  'NT',
  '1/2 NT',
  'NBT',
  '1/2 NBT',
  'NBG',
  'NP',
  '1/2 NP',
  'NL',
  '1/2 NL',
  'NBL',
  '1/2 NBL',
  'NỐ',
  'NCỐ',
  'NKL',
  '1/2 NKL',
  'NBH',
  'NTS',
] as const;

export const OFF_CODE_LABELS: Record<string, string> = {
  NT: 'Nghỉ tuần',
  '1/2 NT': 'Nửa ngày nghỉ tuần (0 công)',
  NBT: 'Nghỉ bù tuần',
  '1/2 NBT': 'Nửa ngày nghỉ bù tuần (0 công)',
  NBG: 'Nghỉ bù giờ',
  NP: 'Nghỉ phép (1 công)',
  '1/2 NP': 'Nửa ngày nghỉ phép (1 công)',
  NL: 'Nghỉ lễ (1 công)',
  '1/2 NL': 'Nửa ngày nghỉ lễ (1 công)',
  NBL: 'Nghỉ bù lễ (1 công)',
  '1/2 NBL': 'Nửa ngày nghỉ bù lễ (1 công)',
  'NỐ': 'Nghỉ ốm',
  'NCỐ': 'Nghỉ con ốm',
  NKL: 'Nghỉ không lương',
  '1/2 NKL': 'Nửa ngày nghỉ không lương (0.5 công)',
  NBH: 'Nghỉ bảo hiểm',
  NTS: 'Nghỉ thai sản',
  NCD: 'Nghỉ chế độ',
  '1/2 NCD': 'Nửa ngày nghỉ chế độ',
};

export function normalizeShiftCode(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\.gán key/gi, ' gán key')
    .trim();
}

const OFF_SET = new Set([
  // 17 ký hiệu nghỉ chuẩn (cả dạng có dấu cách và viết liền cho 1/2 *)
  'NT',
  '1/2 NT',
  '1/2NT',
  'NBT',
  '1/2 NBT',
  '1/2NBT',
  'NBG',
  'NP',
  '1/2 NP',
  '1/2NP',
  'NL',
  '1/2 NL',
  '1/2NL',
  'NBL',
  '1/2 NBL',
  '1/2NBL',
  'NỐ',
  'NO',
  'NCỐ',
  'NCO',
  'NKL',
  '1/2 NKL',
  '1/2NKL',
  'NBH',
  'NTS',
  // Fallback tương thích mã cũ
  'P',
  '1/2P',
  'OL',
  'NB',
  'BL',
  'L',
  'TS',
  'BH',
  'NCD',
  '1/2 NCD',
  '1/2NCD',
  'CĐ',
  'CD',
]);

const OFF_DEFAULT_WORK_UNITS: Record<string, number> = {
  NP: 1.0,
  P: 1.0,
  NL: 1.0,
  L: 1.0,
  NBL: 1.0,
  BL: 1.0,
  '1/2 NP': 1.0,
  '1/2NP': 1.0,
  '1/2P': 1.0,
  '1/2 NL': 1.0,
  '1/2NL': 1.0,
  '1/2 NBL': 1.0,
  '1/2NBL': 1.0,
  '1/2 NKL': 0.5,
  '1/2NKL': 0.5,
  NCD: 1.0,
  '1/2 NCD': 1.0,
  '1/2NCD': 1.0,
};

export function getWeeklyOffWeightClient(rawCode: string | null | undefined): number {
  const upper = normalizeShiftCode(rawCode).toUpperCase();
  if (upper === 'NT') return 1.0;
  if (upper === '1/2 NT' || upper === '1/2NT') return 0.5;
  return 0;
}

export function isWeeklyOffCodeClient(rawCode: string | null | undefined): boolean {
  return getWeeklyOffWeightClient(rawCode) > 0;
}

export function isOffShiftCodeClient(rawCode: string | null | undefined): boolean {
  const upper = normalizeShiftCode(rawCode).toUpperCase();
  if (!upper) return false;
  if (upper === 'CT') return false;
  return OFF_SET.has(upper) || /^NB[-\s]?\d+(\.\d+)?$/i.test(upper);
}

export function requiresLeaveApprovalClient(rawCode: string | null | undefined): boolean {
  const upper = normalizeShiftCode(rawCode).toUpperCase();
  if (!upper) return false;
  if (isWeeklyOffCodeClient(upper)) return false;
  return isOffShiftCodeClient(upper);
}

/**
 * Đánh giá tức thì mã ca ở Frontend (đồng bộ 100% với server/src/utils/shiftFormula.util.ts)
 * để Optimistic UI nhảy số ĐI LÀM / BỮA TRƯA / BỮA TỐI trong 0ms.
 */
export function evaluateShiftClient(params: {
  departmentCode: string;
  rawShiftCode: string;
  shiftRules: ShiftRule[];
  includeInLunch: boolean;
  includeInDinner: boolean;
  manualMealOverride?: { hasLunch: boolean; hasDinner: boolean } | null;
  cellNote?: string | null;
}): DailyEntry {
  const normalizedCode = normalizeShiftCode(params.rawShiftCode);
  const upper = normalizedCode.toUpperCase();

  const compactUpper = upper.replace(/\s+/g, '');
  const matched = params.shiftRules.find((r) => {
    const rUpper = normalizeShiftCode(r.shiftCode).toUpperCase();
    return rUpper === upper || (rUpper.startsWith('1/2 ') && rUpper.replace(/\s+/g, '') === compactUpper);
  });

  let isWorking = false;
  let workUnits = 0;
  let hasLunch = false;
  let hasDinner = false;

  if (matched) {
    isWorking = matched.countsAsWork;
    workUnits = Number(matched.workDaysWeight);
    hasLunch = matched.countsAsLunch;
    hasDinner = matched.countsAsDinner;
  } else if (!normalizedCode || OFF_SET.has(upper) || /^NB[-\s]?\d+(\.\d+)?$/i.test(upper)) {
    isWorking = false;
    workUnits = OFF_DEFAULT_WORK_UNITS[upper] ?? 0;
    hasLunch = false;
    hasDinner = false;
  } else if (/^1\/2(HC|A|B)/i.test(upper)) {
    isWorking = true;
    workUnits = 0.5;
    hasLunch = upper.includes('HC') || (upper.includes('A') && params.departmentCode !== 'BP.Bảo dưỡng');
    hasDinner = upper.includes('B');
  } else if (/^HC/i.test(upper)) {
    isWorking = true;
    workUnits = upper.includes('1/2P') ? 0.5 : 1.0;
    hasLunch = true;
  } else if (/^G/i.test(upper)) {
    isWorking = true;
    workUnits = 1.0;
    if (params.departmentCode === 'BP.FO') {
      hasLunch = true;
      hasDinner = true;
    }
  } else if (/^C$/i.test(upper)) {
    isWorking = true;
    workUnits = 1.0;
  } else if (/^AB$/i.test(upper)) {
    isWorking = true;
    workUnits = 1.0;
    hasLunch = true;
    hasDinner = true;
  } else if (/^B/i.test(upper)) {
    isWorking = true;
    workUnits = 1.0;
    hasLunch = params.departmentCode === 'BP.TCKT';
    hasDinner = params.departmentCode !== 'BP.Bảo dưỡng';
  } else if (/^A/i.test(upper)) {
    isWorking = true;
    workUnits = 1.0;
    const m = upper.match(/^A(\d+(?:\.\d+)?)/);
    const hour = m ? parseFloat(m[1]) : 6;
    if (hour >= 12 || (hour >= 11 && params.departmentCode === 'BP.Nhà hàng')) {
      hasLunch = false;
      hasDinner = true;
    } else if (hour >= 11 && params.departmentCode === 'BP.BếpNH') {
      hasLunch = true;
      hasDinner = true;
    } else {
      hasLunch = true;
      hasDinner = false;
    }
  } else {
    isWorking = true;
    workUnits = 1.0;
  }

  if (params.manualMealOverride) {
    hasLunch = params.manualMealOverride.hasLunch;
    hasDinner = params.manualMealOverride.hasDinner;
  } else {
    if (!params.includeInLunch) hasLunch = false;
    if (!params.includeInDinner) hasDinner = false;
  }

  return {
    shiftCode: normalizedCode,
    isWorking,
    workUnits,
    hasLunch,
    hasDinner,
    isManualMealOverride: Boolean(params.manualMealOverride),
    cellNote: params.cellNote ?? null,
  };
}

export interface WeeklyOffSummary {
  totalOffDays: number;
  breakdown: Array<{ code: string; count: number }>;
  summaryText: string;
}

const STANDARD_OFF_ORDER = new Map<string, number>(
  STANDARD_OFF_CODES.map((c, idx) => [c, idx])
);

function formatOffCount(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

/**
 * Đếm tổng số ngày nghỉ tuần và phân rã từng loại nghỉ (VD: 1 NT, 1 NP -> Tổng 2 ngày nghỉ)
 * cho Optimistic UI 0ms trên bảng lịch tuần.
 */
export function computeEmployeeWeeklyOffSummary(
  emp: WeeklyEmployeeRow,
  days: WeekDayInfo[]
): WeeklyOffSummary {
  const counts = new Map<string, number>();
  let totalOffDays = 0;

  for (const d of days) {
    if (!d.inTargetYear) continue;
    const entry = emp.days[d.date];
    if (!entry || !entry.shiftCode) continue;

    const normalized = normalizeShiftCode(entry.shiftCode);
    const upper = normalized.toUpperCase();

    if (!entry.isWorking) {
      const compact = upper.replace(/\s+/g, '');
      if (upper === '1/2P' || compact === '1/2NP') {
        totalOffDays += 0.5;
        counts.set('NP', (counts.get('NP') ?? 0) + 0.5);
      } else if (compact === '1/2NT') {
        totalOffDays += 0.5;
        counts.set('NT', (counts.get('NT') ?? 0) + 0.5);
      } else if (compact === '1/2NBT') {
        totalOffDays += 0.5;
        counts.set('NBT', (counts.get('NBT') ?? 0) + 0.5);
      } else if (compact === '1/2NL') {
        totalOffDays += 0.5;
        counts.set('NL', (counts.get('NL') ?? 0) + 0.5);
      } else if (compact === '1/2NBL') {
        totalOffDays += 0.5;
        counts.set('NBL', (counts.get('NBL') ?? 0) + 0.5);
      } else if (compact === '1/2NKL') {
        totalOffDays += 0.5;
        counts.set('NKL', (counts.get('NKL') ?? 0) + 0.5);
      } else {
        const displayCode =
          upper === 'NO' ? 'NỐ' : upper === 'NCO' ? 'NCỐ' : normalized;
        totalOffDays += 1;
        counts.set(displayCode, (counts.get(displayCode) ?? 0) + 1);
      }
    } else if (upper.includes('1/2P')) {
      totalOffDays += 0.5;
      counts.set('NP', (counts.get('NP') ?? 0) + 0.5);
    }
  }

  const breakdown = Array.from(counts.entries())
    .map(([code, count]) => ({ code, count }))
    .sort((a, b) => {
      const orderA = STANDARD_OFF_ORDER.get(a.code.toUpperCase()) ?? 999;
      const orderB = STANDARD_OFF_ORDER.get(b.code.toUpperCase()) ?? 999;
      if (orderA !== orderB) return orderA - orderB;
      return a.code.localeCompare(b.code);
    });

  const summaryText = breakdown
    .map((b) => `${formatOffCount(b.count)} ${b.code}`)
    .join(', ');

  return { totalOffDays, breakdown, summaryText };
}

export interface DepartmentDailyTotals {
  work: number[];
  lunch: number[];
  dinner: number[];
  weekWorkTotal: number;
  weekOffTotal: number;
  weekLunchTotal: number;
  weekDinnerTotal: number;
}

export function computeDepartmentTotals(
  dept: WeeklyDepartmentGroup,
  days: WeekDayInfo[]
): DepartmentDailyTotals {
  const work = days.map(() => 0);
  const lunch = days.map((d) => (d.inTargetYear ? dept.extraLunchPerDay : 0));
  const dinner = days.map((d) => (d.inTargetYear ? dept.extraDinnerPerDay : 0));
  let weekOffTotal = 0;

  for (const emp of dept.employees) {
    weekOffTotal += computeEmployeeWeeklyOffSummary(emp, days).totalOffDays;
    days.forEach((d, idx) => {
      if (!d.inTargetYear) return;
      const entry = emp.days[d.date];
      if (!entry) return;
      if (entry.isWorking) work[idx] += 1;
      if (entry.hasLunch) lunch[idx] += 1;
      if (entry.hasDinner) dinner[idx] += 1;
    });
  }

  return {
    work,
    lunch,
    dinner,
    weekWorkTotal: work.reduce((a, b) => a + b, 0),
    weekOffTotal,
    weekLunchTotal: lunch.reduce((a, b) => a + b, 0),
    weekDinnerTotal: dinner.reduce((a, b) => a + b, 0),
  };
}

export function computeCompanyTotals(
  departments: WeeklyDepartmentGroup[],
  days: WeekDayInfo[]
): DepartmentDailyTotals {
  const work = days.map(() => 0);
  const lunch = days.map(() => 0);
  const dinner = days.map(() => 0);
  let weekOffTotal = 0;

  for (const dept of departments) {
    const dt = computeDepartmentTotals(dept, days);
    weekOffTotal += dt.weekOffTotal;
    days.forEach((_, idx) => {
      work[idx] += dt.work[idx];
      lunch[idx] += dt.lunch[idx];
      dinner[idx] += dt.dinner[idx];
    });
  }

  return {
    work,
    lunch,
    dinner,
    weekWorkTotal: work.reduce((a, b) => a + b, 0),
    weekOffTotal,
    weekLunchTotal: lunch.reduce((a, b) => a + b, 0),
    weekDinnerTotal: dinner.reduce((a, b) => a + b, 0),
  };
}

/**
 * Quy chuẩn màu sắc bảng:
 * - Ngày đi làm bình thường (HC, A, B, C, AB, G, CT, 1/2HC...): nền trắng sạch.
 * - NT, NP (và P, 1/2P): xanh lá cây tô đậm (dùng green-* để không bị đổi màu theo theme).
 * - Các ngày phát sinh nghỉ khác: tô màu nổi bật theo từng nhóm.
 */
export function getShiftCellTone(shiftCode: string): string {
  const code = normalizeShiftCode(shiftCode).toUpperCase();
  if (!code) return 'bg-white text-zinc-400';

  if (code === 'NT' || code === 'NP' || code === 'P') {
    return 'bg-green-600 text-white font-bold';
  }
  if (
    code === '1/2P' ||
    code === '1/2 NP' ||
    code === '1/2NP' ||
    code === '1/2 NT' ||
    code === '1/2NT' ||
    code.includes('1/2P')
  ) {
    return 'bg-green-500 text-white font-bold';
  }
  if (['NL', '1/2 NL', '1/2NL', 'NBL', '1/2 NBL', '1/2NBL', 'L', 'BL'].includes(code)) {
    return 'bg-sky-200 text-sky-950 font-semibold';
  }
  if (['NBT', '1/2 NBT', '1/2NBT', 'NBG', 'NB'].includes(code) || /^NB[-\s]?\d/i.test(code)) {
    return 'bg-amber-200 text-amber-950 font-semibold';
  }
  if (
    ['NỐ', 'NO', 'NCỐ', 'NCO', 'NKL', '1/2 NKL', '1/2NKL', 'NBH', 'NTS', 'OL', 'BH', 'TS', 'CĐ', 'CD'].includes(code)
  ) {
    return 'bg-rose-200 text-rose-950 font-semibold';
  }

  return 'bg-white text-slate-900 font-medium';
}

export const COMPANY_SHIFT_LEGEND = [
  { code: 'HC', toneCode: 'HC', desc: 'Hành chính' },
  { code: 'A / A4..A12', toneCode: 'A', desc: 'Ca sáng (3h00-5h30 + 8/8.5h hoặc theo giờ vào ca)' },
  { code: 'B / B13..B15', toneCode: 'B', desc: 'Ca chiều (11h00-19h30)' },
  { code: 'C', toneCode: 'C', desc: 'Ca đêm' },
  { code: 'AB', toneCode: 'A', desc: 'Ca từ 5h00 - Hết khách' },
  { code: 'G / G3..G5', toneCode: 'G', desc: 'Ca gãy' },
  { code: '1/2HC / 1/2A', toneCode: '1/2HC', desc: 'Đi làm nửa ca (0.5 công)' },
  { code: 'CT', toneCode: 'CT', desc: 'Đi công tác' },
  { code: 'NT', toneCode: 'NT', desc: 'Nghỉ tuần (0 công, xanh lá đậm)' },
  { code: '1/2 NT', toneCode: '1/2 NT', desc: 'Nửa ngày nghỉ tuần (0 công)' },
  { code: 'NBT', toneCode: 'NBT', desc: 'Nghỉ bù tuần (0 công)' },
  { code: '1/2 NBT', toneCode: '1/2 NBT', desc: 'Nửa ngày nghỉ bù tuần (0 công)' },
  { code: 'NBG', toneCode: 'NBG', desc: 'Nghỉ bù giờ (0 công)' },
  { code: 'NP', toneCode: 'NP', desc: 'Nghỉ phép (1 công, xanh lá đậm)' },
  { code: '1/2 NP', toneCode: '1/2 NP', desc: 'Nửa ngày nghỉ phép (1 công)' },
  { code: 'NL', toneCode: 'NL', desc: 'Nghỉ lễ (1 công)' },
  { code: '1/2 NL', toneCode: '1/2 NL', desc: 'Nửa ngày nghỉ lễ (1 công)' },
  { code: 'NBL', toneCode: 'NBL', desc: 'Nghỉ bù lễ (1 công)' },
  { code: '1/2 NBL', toneCode: '1/2 NBL', desc: 'Nửa ngày nghỉ bù lễ (1 công)' },
  { code: 'NỐ', toneCode: 'NỐ', desc: 'Nghỉ ốm (0 công)' },
  { code: 'NCỐ', toneCode: 'NCỐ', desc: 'Nghỉ con ốm (0 công)' },
  { code: 'NKL', toneCode: 'NKL', desc: 'Nghỉ không lương (0 công)' },
  { code: '1/2 NKL', toneCode: '1/2 NKL', desc: 'Nửa ngày nghỉ không lương (0.5 công)' },
  { code: 'NBH', toneCode: 'NBH', desc: 'Nghỉ bảo hiểm (0 công)' },
  { code: 'NTS', toneCode: 'NTS', desc: 'Nghỉ thai sản (0 công)' },
];
