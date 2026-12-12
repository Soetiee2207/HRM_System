import type {
  DailyEntry,
  ShiftRule,
  WeekDayInfo,
  WeeklyDepartmentGroup,
  WeeklyEmployeeRow,
} from '@/types';

export const STANDARD_OFF_CODES = [
  'NT',
  'NBT',
  'NBG',
  'NP',
  'NL',
  'NBL',
  'NỐ',
  'NCỐ',
  'NKL',
  'NBH',
  'NTS',
] as const;

export const OFF_CODE_LABELS: Record<string, string> = {
  NT: 'Nghỉ tuần',
  NBT: 'Nghỉ bù tuần',
  NBG: 'Nghỉ bù giờ',
  NP: 'Nghỉ phép',
  NL: 'Nghỉ lễ',
  NBL: 'Nghỉ bù lễ',
  'NỐ': 'Nghỉ ốm',
  'NCỐ': 'Nghỉ con ốm',
  NKL: 'Nghỉ không lương',
  NBH: 'Nghỉ bảo hiểm',
  NTS: 'Nghỉ thai sản',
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
  // 11 ký hiệu nghỉ chuẩn
  'NT',
  'NBT',
  'NBG',
  'NP',
  'NL',
  'NBL',
  'NỐ',
  'NO',
  'NCỐ',
  'NCO',
  'NKL',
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
  'CĐ',
  'CD',
]);

export function isWeeklyOffCodeClient(rawCode: string | null | undefined): boolean {
  return normalizeShiftCode(rawCode).toUpperCase() === 'NT';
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
  if (upper === 'NT') return false;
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

  const matched = params.shiftRules.find(
    (r) => normalizeShiftCode(r.shiftCode).toUpperCase() === upper
  );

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
    workUnits = 0;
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
      if (upper === '1/2P') {
        totalOffDays += 0.5;
        counts.set('NP', (counts.get('NP') ?? 0) + 0.5);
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
 * Trả về class màu pastel phẳng, tối giản theo đúng docs/05-ui-ux-design-spec.md & docs/10
 * Trong đó Ca đêm C luôn dùng nền vàng nổi bật (yellow-200) tách biệt hoàn toàn với ca B và nhóm nghỉ.
 */
export function getShiftCellTone(shiftCode: string): string {
  const code = normalizeShiftCode(shiftCode).toUpperCase();
  if (!code) return 'bg-white text-zinc-400';
  if (code === 'C') {
    return 'bg-yellow-300 text-yellow-950 font-bold ring-1 ring-inset ring-yellow-400/70';
  }
  if (code === 'NT') return 'bg-slate-200/75 text-slate-700 font-medium';
  if (
    ['NP', 'NBT', 'NBG', 'NL', 'NBL', 'P', '1/2P', 'NB', 'BL', 'L'].includes(code) ||
    /^NB[-\s]?\d/i.test(code)
  ) {
    return 'bg-orange-100/90 text-orange-900 font-medium';
  }
  if (
    ['NỐ', 'NO', 'NCỐ', 'NCO', 'NKL', 'NBH', 'NTS', 'OL', 'BH', 'TS', 'CĐ', 'CD'].includes(code)
  ) {
    return 'bg-rose-100/90 text-rose-800 font-medium';
  }
  if (code === 'CT') {
    return 'bg-cyan-100/85 text-cyan-900 font-medium';
  }
  if (code.startsWith('HC') || code === '1/2HC') {
    return 'bg-white text-slate-900 font-medium';
  }
  if (code.startsWith('A') || code === '1/2A') {
    return 'bg-emerald-100/90 text-emerald-900 font-medium';
  }
  if (code.startsWith('B')) {
    return 'bg-sky-100/90 text-sky-900 font-medium';
  }
  if (code.startsWith('G')) {
    return 'bg-violet-100/85 text-violet-900 font-medium';
  }
  return 'bg-white text-slate-900';
}

export const COMPANY_SHIFT_LEGEND = [
  { code: 'HC', toneCode: 'HC', desc: 'Hành chính' },
  { code: 'A / A4..A12', toneCode: 'A', desc: 'Ca sáng (3h00-5h30 + 8/8.5h hoặc theo giờ vào ca)' },
  { code: 'B / B13..B15', toneCode: 'B', desc: 'Ca chiều (11h00-19h30)' },
  { code: 'C', toneCode: 'C', desc: 'Ca đêm (màu vàng)' },
  { code: 'AB', toneCode: 'A', desc: 'Ca từ 5h00 - Hết khách' },
  { code: 'G / G3..G5', toneCode: 'G', desc: 'Ca gãy' },
  { code: '1/2HC / 1/2A', toneCode: '1/2HC', desc: 'Đi làm nửa ca (0.5 công)' },
  { code: 'CT', toneCode: 'CT', desc: 'Đi công tác' },
  { code: 'NT', toneCode: 'NT', desc: 'Nghỉ tuần' },
  { code: 'NBT', toneCode: 'NBT', desc: 'Nghỉ bù tuần' },
  { code: 'NBG', toneCode: 'NBG', desc: 'Nghỉ bù giờ' },
  { code: 'NP', toneCode: 'NP', desc: 'Nghỉ phép' },
  { code: 'NL', toneCode: 'NL', desc: 'Nghỉ lễ' },
  { code: 'NBL', toneCode: 'NBL', desc: 'Nghỉ bù lễ' },
  { code: 'NỐ', toneCode: 'NỐ', desc: 'Nghỉ ốm' },
  { code: 'NCỐ', toneCode: 'NCỐ', desc: 'Nghỉ con ốm' },
  { code: 'NKL', toneCode: 'NKL', desc: 'Nghỉ không lương' },
  { code: 'NBH', toneCode: 'NBH', desc: 'Nghỉ bảo hiểm' },
  { code: 'NTS', toneCode: 'NTS', desc: 'Nghỉ thai sản' },
];
