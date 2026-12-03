import type { DailyEntry, ShiftRule, WeeklyDepartmentGroup, WeekDayInfo } from '@/types';

export function normalizeShiftCode(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\.gán key/gi, ' gán key')
    .trim();
}

const OFF_SET = new Set([
  'NT',
  'NP',
  'P',
  '1/2P',
  'OL',
  'NB',
  'NBT',
  'BL',
  'NBL',
  'L',
  'TS',
  'BH',
  'NỐ',
  'NO',
  'CĐ',
  'CD',
]);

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

export interface DepartmentDailyTotals {
  work: number[];
  lunch: number[];
  dinner: number[];
  weekWorkTotal: number;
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

  for (const emp of dept.employees) {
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

  for (const dept of departments) {
    const dt = computeDepartmentTotals(dept, days);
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
    weekLunchTotal: lunch.reduce((a, b) => a + b, 0),
    weekDinnerTotal: dinner.reduce((a, b) => a + b, 0),
  };
}

/**
 * Trả về class màu pastel phẳng, tối giản theo đúng docs/05-ui-ux-design-spec.md
 */
export function getShiftCellTone(shiftCode: string): string {
  const code = normalizeShiftCode(shiftCode).toUpperCase();
  if (!code) return 'bg-white text-zinc-400';
  if (code === 'NT') return 'bg-zinc-100 text-zinc-500';
  if (['NP', 'P', '1/2P', 'NB', 'NBT', 'BL', 'NBL', 'L'].includes(code) || /^NB-/.test(code)) {
    return 'bg-amber-50 text-amber-800';
  }
  if (['OL', 'NỐ', 'NO', 'BH', 'TS', 'CĐ', 'CD'].includes(code)) {
    return 'bg-red-50 text-red-700';
  }
  if (code.startsWith('HC') || code === '1/2HC') {
    return 'bg-white text-zinc-950 font-medium';
  }
  if (code.startsWith('A') || code === '1/2A') {
    return 'bg-emerald-50/70 text-emerald-800 font-medium';
  }
  if (code.startsWith('B') || code === 'C') {
    return 'bg-blue-50/70 text-blue-800 font-medium';
  }
  if (code.startsWith('G')) {
    return 'bg-slate-50 text-slate-700 font-medium';
  }
  return 'bg-white text-zinc-900';
}

export const COMPANY_SHIFT_LEGEND = [
  { code: 'HC', desc: 'Hành chính' },
  { code: 'A / A4..A12', desc: 'Ca sáng (3h00-5h30 + 8/8.5h hoặc theo giờ vào ca)' },
  { code: 'B / B13..B15', desc: 'Ca chiều (11h00-19h30)' },
  { code: 'AB', desc: 'Ca từ 5h00 - Hết khách' },
  { code: 'G / G3..G5', desc: 'Ca gãy' },
  { code: 'C', desc: 'Ca đêm (Bảo trì)' },
  { code: '1/2HC / 1/2A', desc: 'Đi làm nửa ca (0.5 công)' },
  { code: 'NT', desc: 'Nghỉ tuần' },
  { code: 'NP / P / 1/2P', desc: 'Nghỉ phép năm' },
  { code: 'NB / NB-*', desc: 'Nghỉ bù (theo ngày hoặc số giờ)' },
  { code: 'BL / NBL', desc: 'Nghỉ bù lễ' },
  { code: 'OL', desc: 'Nghỉ không lương' },
  { code: 'NỐ / BH / TS / CĐ', desc: 'Nghỉ ốm / Bảo hiểm / Thai sản / Chế độ' },
  { code: 'L / CT', desc: 'Nghỉ lễ / Công tác' },
];
