import { ShiftCategory } from '@prisma/client';

export interface ShiftRuleInput {
  shiftCode: string;
  category: ShiftCategory;
  countsAsWork: boolean;
  workDaysWeight: number;
  countsAsLunch: boolean;
  countsAsDinner: boolean;
  description?: string | null;
}

export interface ShiftEvaluationResult {
  normalizedCode: string;
  category: ShiftCategory;
  isWorking: boolean;
  workUnits: number;
  hasLunch: boolean;
  hasDinner: boolean;
}

export interface DepartmentSeedDefinition {
  code: string;
  name: string;
  email: string;
  managerName: string;
  extraLunchPerDay: number;
  extraDinnerPerDay: number;
  sortOrder: number;
  rules: ShiftRuleInput[];
}

export function normalizeShiftCode(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\.gán key/gi, ' gán key')
    .trim();
}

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

const LEGACY_OFF_MAP: Record<string, string> = {
  // 17 mã chuẩn (bao gồm biến thể chữ hoa/không dấu/không dấu cách gõ nhầm)
  NT: 'NT',
  '1/2 NT': '1/2 NT',
  '1/2NT': '1/2 NT',
  NBT: 'NBT',
  '1/2 NBT': '1/2 NBT',
  '1/2NBT': '1/2 NBT',
  NBG: 'NBG',
  NP: 'NP',
  '1/2 NP': '1/2 NP',
  '1/2NP': '1/2 NP',
  NL: 'NL',
  '1/2 NL': '1/2 NL',
  '1/2NL': '1/2 NL',
  NBL: 'NBL',
  '1/2 NBL': '1/2 NBL',
  '1/2NBL': '1/2 NBL',
  'NỐ': 'NỐ',
  NO: 'NỐ',
  'NCỐ': 'NCỐ',
  NCO: 'NCỐ',
  NKL: 'NKL',
  '1/2 NKL': '1/2 NKL',
  '1/2NKL': '1/2 NKL',
  NBH: 'NBH',
  NTS: 'NTS',
  NCD: 'NCD',
  '1/2 NCD': '1/2 NCD',
  '1/2NCD': '1/2 NCD',
  'CĐ': 'NCD',
  CD: 'NCD',
  // Quy đổi từ mã cũ / mã ngắn bên Bot BD sang bộ mã chuẩn HRM
  BL: 'NBL',
  '1/2BL': '1/2 NBL',
  '1/2 BL': '1/2 NBL',
  '1/2BT': '1/2 NBT',
  '1/2 BT': '1/2 NBT',
  BT: 'NBT',
  OL: 'NKL',
  '1/2OL': '1/2 NKL',
  '1/2 OL': '1/2 NKL',
  L: 'NL',
  '1/2L': '1/2 NL',
  '1/2 L': '1/2 NL',
  '1/2L-C': '1/2 NL',
  BH: 'NBH',
  TS: 'NTS',
  P: 'NP',
  NB: 'NBG',
};

/**
 * Quy đổi mã nghỉ cũ / mã ngắn bên BD (BL, OL, 1/2OL, L, 1/2L, BH, TS, P, NB, NB-3..8, CĐ)
 * sang bộ mã nghỉ chuẩn bên HRM (NBL, NKL, 1/2 NKL, NL, 1/2 NL, NBH, NTS, NP, NBG, NCD).
 * Các mã ca đi làm (HC, A, B, C, G, ...) và "1/2P" giữ nguyên theo convention HRM.
 */
export function mapLegacyOffCode(rawCode: string | null | undefined): string {
  const normalized = normalizeShiftCode(rawCode);
  if (!normalized) return '';
  const upper = normalized.toUpperCase();
  if (LEGACY_OFF_MAP[upper]) {
    return LEGACY_OFF_MAP[upper];
  }
  if (/^NB[-\s]?\d+(\.\d+)?$/i.test(upper)) {
    return 'NBG';
  }
  return normalized;
}

export function getWeeklyOffWeight(rawCode: string | null | undefined): number {
  const upper = normalizeShiftCode(rawCode).toUpperCase();
  if (upper === 'NT') return 1.0;
  if (upper === '1/2 NT' || upper === '1/2NT') return 0.5;
  return 0;
}

export function isWeeklyOffCode(rawCode: string | null | undefined): boolean {
  return getWeeklyOffWeight(rawCode) > 0;
}

export function isOffShiftCode(
  rawCode: string | null | undefined,
  departmentRules?: ShiftRuleInput[],
): boolean {
  const upper = normalizeShiftCode(rawCode).toUpperCase();
  if (!upper) return false;
  if (upper === 'CT') return false;
  if (departmentRules && departmentRules.length > 0) {
    const compact = upper.replace(/\s+/g, '');
    const matched = departmentRules.find((r) => {
      const rUpper = normalizeShiftCode(r.shiftCode).toUpperCase();
      return rUpper === upper || (rUpper.startsWith('1/2 ') && rUpper.replace(/\s+/g, '') === compact);
    });
    if (matched) {
      return matched.category !== 'WORK' && matched.category !== 'BUSINESS_TRIP';
    }
  }
  if (OFF_CODE_CATEGORIES[upper]) return true;
  if (/^NB[-\s]?\d+(\.\d+)?$/i.test(upper)) return true;
  return false;
}

export function requiresLeaveApprovalCode(
  rawCode: string | null | undefined,
  departmentRules?: ShiftRuleInput[],
): boolean {
  const upper = normalizeShiftCode(rawCode).toUpperCase();
  if (!upper) return false;
  if (isWeeklyOffCode(upper)) return false;
  return isOffShiftCode(upper, departmentRules);
}

const OFF_CODE_CATEGORIES: Record<string, ShiftCategory> = {
  // Bộ 17 ký hiệu nghỉ chuẩn (cả dạng có dấu cách và viết liền cho 1/2 *)
  NT: 'WEEKLY_OFF',
  '1/2 NT': 'WEEKLY_OFF',
  '1/2NT': 'WEEKLY_OFF',
  NBT: 'COMP_OFF',
  '1/2 NBT': 'COMP_OFF',
  '1/2NBT': 'COMP_OFF',
  NBG: 'COMP_OFF',
  NP: 'ANNUAL_LEAVE',
  '1/2 NP': 'ANNUAL_LEAVE',
  '1/2NP': 'ANNUAL_LEAVE',
  NL: 'HOLIDAY',
  '1/2 NL': 'HOLIDAY',
  '1/2NL': 'HOLIDAY',
  NBL: 'COMP_OFF',
  '1/2 NBL': 'COMP_OFF',
  '1/2NBL': 'COMP_OFF',
  'NỐ': 'SICK_LEAVE',
  NO: 'SICK_LEAVE',
  'NCỐ': 'SICK_LEAVE',
  NCO: 'SICK_LEAVE',
  NKL: 'UNPAID_LEAVE',
  '1/2 NKL': 'UNPAID_LEAVE',
  '1/2NKL': 'UNPAID_LEAVE',
  NBH: 'SICK_LEAVE',
  NTS: 'SICK_LEAVE',
  // Tương thích mã cũ (Admin nhập tay hoặc dữ liệu trước migration)
  P: 'ANNUAL_LEAVE',
  '1/2P': 'ANNUAL_LEAVE',
  OL: 'UNPAID_LEAVE',
  NB: 'COMP_OFF',
  BL: 'COMP_OFF',
  L: 'HOLIDAY',
  TS: 'SICK_LEAVE',
  BH: 'SICK_LEAVE',
  NCD: 'SICK_LEAVE',
  '1/2 NCD': 'SICK_LEAVE',
  '1/2NCD': 'SICK_LEAVE',
  'CĐ': 'SICK_LEAVE',
  CD: 'SICK_LEAVE',
};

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

const COMMON_OFF_RULES: ShiftRuleInput[] = [
  { shiftCode: 'NT', category: 'WEEKLY_OFF', countsAsWork: false, workDaysWeight: 0, countsAsLunch: false, countsAsDinner: false, description: 'Nghỉ tuần' },
  { shiftCode: '1/2 NT', category: 'WEEKLY_OFF', countsAsWork: false, workDaysWeight: 0, countsAsLunch: false, countsAsDinner: false, description: 'Nửa ngày nghỉ tuần (0 công)' },
  { shiftCode: 'NBT', category: 'COMP_OFF', countsAsWork: false, workDaysWeight: 0, countsAsLunch: false, countsAsDinner: false, description: 'Nghỉ bù tuần' },
  { shiftCode: '1/2 NBT', category: 'COMP_OFF', countsAsWork: false, workDaysWeight: 0, countsAsLunch: false, countsAsDinner: false, description: 'Nửa ngày nghỉ bù tuần (0 công)' },
  { shiftCode: 'NBG', category: 'COMP_OFF', countsAsWork: false, workDaysWeight: 0, countsAsLunch: false, countsAsDinner: false, description: 'Nghỉ bù giờ' },
  { shiftCode: 'NP', category: 'ANNUAL_LEAVE', countsAsWork: false, workDaysWeight: 1.0, countsAsLunch: false, countsAsDinner: false, description: 'Nghỉ phép (1 công)' },
  { shiftCode: '1/2 NP', category: 'ANNUAL_LEAVE', countsAsWork: false, workDaysWeight: 1.0, countsAsLunch: false, countsAsDinner: false, description: 'Nửa ngày nghỉ phép (1 công)' },
  { shiftCode: 'NL', category: 'HOLIDAY', countsAsWork: false, workDaysWeight: 1.0, countsAsLunch: false, countsAsDinner: false, description: 'Nghỉ lễ (1 công)' },
  { shiftCode: '1/2 NL', category: 'HOLIDAY', countsAsWork: false, workDaysWeight: 1.0, countsAsLunch: false, countsAsDinner: false, description: 'Nửa ngày nghỉ lễ (1 công)' },
  { shiftCode: 'NBL', category: 'COMP_OFF', countsAsWork: false, workDaysWeight: 1.0, countsAsLunch: false, countsAsDinner: false, description: 'Nghỉ bù lễ (1 công)' },
  { shiftCode: '1/2 NBL', category: 'COMP_OFF', countsAsWork: false, workDaysWeight: 1.0, countsAsLunch: false, countsAsDinner: false, description: 'Nửa ngày nghỉ bù lễ (1 công)' },
  { shiftCode: 'NỐ', category: 'SICK_LEAVE', countsAsWork: false, workDaysWeight: 0, countsAsLunch: false, countsAsDinner: false, description: 'Nghỉ ốm' },
  { shiftCode: 'NCỐ', category: 'SICK_LEAVE', countsAsWork: false, workDaysWeight: 0, countsAsLunch: false, countsAsDinner: false, description: 'Nghỉ con ốm' },
  { shiftCode: 'NKL', category: 'UNPAID_LEAVE', countsAsWork: false, workDaysWeight: 0, countsAsLunch: false, countsAsDinner: false, description: 'Nghỉ không lương' },
  { shiftCode: '1/2 NKL', category: 'UNPAID_LEAVE', countsAsWork: false, workDaysWeight: 0.5, countsAsLunch: false, countsAsDinner: false, description: 'Nửa ngày nghỉ không lương (0.5 công)' },
  { shiftCode: 'NBH', category: 'SICK_LEAVE', countsAsWork: false, workDaysWeight: 0, countsAsLunch: false, countsAsDinner: false, description: 'Nghỉ bảo hiểm' },
  { shiftCode: 'NTS', category: 'SICK_LEAVE', countsAsWork: false, workDaysWeight: 0, countsAsLunch: false, countsAsDinner: false, description: 'Nghỉ thai sản' },
  { shiftCode: 'CT', category: 'BUSINESS_TRIP', countsAsWork: true, workDaysWeight: 1.0, countsAsLunch: false, countsAsDinner: false, description: 'Đi công tác' },
];

function wRule(
  shiftCode: string,
  countsAsLunch: boolean,
  countsAsDinner: boolean,
  workDaysWeight = 1.0,
  description?: string
): ShiftRuleInput {
  return {
    shiftCode,
    category: 'WORK',
    countsAsWork: true,
    workDaysWeight,
    countsAsLunch,
    countsAsDinner,
    description,
  };
}

/**
 * 11 Bộ phận thực tế của Công ty CP Khu nghỉ dưỡng và Sân golf Đầm Vạc
 * kèm bảng quy tắc mã ca đối chiếu trực tiếp từ file CA TỔNG TUẦN 49.
 */
export const DEFAULT_DEPARTMENTS: DepartmentSeedDefinition[] = [
  {
    code: 'BP.HCNS',
    name: 'Bộ phận Hành chính - Nhân sự',
    email: 'hcns@damvacgolf.vn',
    managerName: 'Trưởng BP.HCNS',
    extraLunchPerDay: 0,
    extraDinnerPerDay: 0,
    sortOrder: 1,
    rules: [
      wRule('HC', true, false, 1.0, 'Hành chính'),
      wRule('1/2HC', true, false, 0.5, 'Hành chính nửa ngày'),
      wRule('A', true, false, 1.0, 'Ca sáng'),
      wRule('A6', true, false, 1.0, 'Ca sáng 6h'),
      wRule('A9', true, false, 1.0, 'Ca sáng 9h'),
      wRule('B', false, true, 1.0, 'Ca chiều (11h00-19h30)'),
      wRule('B14', false, true, 1.0, 'Ca chiều 14h'),
      wRule('C', false, false, 1.0, 'Ca đêm'),
      ...COMMON_OFF_RULES,
    ],
  },
  {
    code: 'BP.Mua hàng',
    name: 'Bộ phận Mua hàng',
    email: 'muahang@damvacgolf.vn',
    managerName: 'Trưởng BP.Mua hàng',
    extraLunchPerDay: 0,
    extraDinnerPerDay: 0,
    sortOrder: 2,
    rules: [
      wRule('HC', true, false, 1.0, 'Hành chính'),
      wRule('A', true, false, 1.0, 'Ca sáng'),
      wRule('B', false, true, 1.0, 'Ca chiều'),
      wRule('C', false, false, 1.0, 'Ca đêm'),
      ...COMMON_OFF_RULES,
    ],
  },
  {
    code: 'BP.TCKT',
    name: 'Bộ phận Tài chính - Kế toán',
    email: 'tckt@damvacgolf.vn',
    managerName: 'Trưởng BP.TCKT',
    extraLunchPerDay: 0,
    extraDinnerPerDay: 1, // Theo công thức dòng 31 Excel gốc: =COUNTIF(D32:D39,"B")+1
    sortOrder: 3,
    rules: [
      wRule('HC', true, false, 1.0, 'Hành chính'),
      wRule('HCNH', true, false, 1.0, 'Hành chính Nhà hàng'),
      wRule('B', true, true, 1.0, 'Ca chiều TCKT (ăn trưa + tối)'),
      wRule('C', false, false, 1.0, 'Ca đêm'),
      ...COMMON_OFF_RULES,
    ],
  },
  {
    code: 'BP.Bảo trì',
    name: 'Bộ phận Bảo trì',
    email: 'baotri@damvacgolf.vn',
    managerName: 'Trưởng BP.Bảo trì',
    extraLunchPerDay: 0,
    extraDinnerPerDay: 0,
    sortOrder: 4,
    rules: [
      wRule('HC', true, false, 1.0, 'Hành chính'),
      wRule('HC 1/2P', true, false, 0.5, 'Hành chính + nửa ngày phép'),
      wRule('A', true, false, 1.0, 'Ca sáng'),
      wRule('A5', true, false, 1.0, 'Ca sáng 5h'),
      wRule('B', false, true, 1.0, 'Ca chiều'),
      wRule('C', false, false, 1.0, 'Ca đêm'),
      wRule('G', false, false, 1.0, 'Ca gãy'),
      ...COMMON_OFF_RULES,
    ],
  },
  {
    code: 'BP.Bảo dưỡng',
    name: 'Bộ phận Bảo dưỡng sân cỏ',
    email: 'baoduong@damvacgolf.vn',
    managerName: 'Trưởng BP.Bảo dưỡng',
    extraLunchPerDay: 0,
    extraDinnerPerDay: 0,
    sortOrder: 5,
    rules: [
      wRule('HC', true, false, 1.0, 'Hành chính (có ăn trưa)'),
      wRule('G', false, false, 1.0, 'Ca gãy'),
      wRule('G1', false, false, 1.0, 'Ca gãy 1'),
      wRule('G2', false, false, 1.0, 'Ca gãy 2'),
      wRule('G3', false, false, 1.0, 'Ca gãy 3'),
      wRule('G4', false, false, 1.0, 'Ca gãy 4'),
      wRule('G4.5', false, false, 1.0, 'Ca gãy 4.5'),
      wRule('G5', false, false, 1.0, 'Ca gãy 5'),
      wRule('G5-9', false, false, 1.0, 'Ca gãy 5-9'),
      wRule('G4-9', false, false, 1.0, 'Ca gãy 4-9'),
      wRule('G6', false, false, 1.0, 'Ca gãy 6'),
      wRule('G6-9.5', false, false, 1.0, 'Ca gãy 6-9.5'),
      wRule('G7', false, false, 1.0, 'Ca gãy 7'),
      wRule('G11', false, false, 1.0, 'Ca gãy 11'),
      wRule('G5.11', false, false, 1.0, 'Ca gãy 5.11'),
      wRule('1/2A', false, false, 0.5, 'Nửa ca sáng'),
      wRule('B', false, false, 1.0, 'Ca chiều'),
      wRule('C', false, false, 1.0, 'Ca đêm'),
      ...COMMON_OFF_RULES,
    ],
  },
  {
    code: 'BP.Kinh doanh',
    name: 'Bộ phận Kinh doanh',
    email: 'kinhdoanh@damvacgolf.vn',
    managerName: 'Trưởng BP.Kinh doanh',
    extraLunchPerDay: 0,
    extraDinnerPerDay: 0,
    sortOrder: 6,
    rules: [
      wRule('HC', true, false, 1.0, 'Hành chính'),
      wRule('A', true, false, 1.0, 'Ca sáng'),
      wRule('A7', true, false, 1.0, 'Ca 7h'),
      wRule('A7.5', true, false, 1.0, 'Ca 7h30'),
      wRule('A9', true, false, 1.0, 'Ca 9h'),
      wRule('A9.5', true, false, 1.0, 'Ca 9h30'),
      wRule('A10', true, false, 1.0, 'Ca 10h'),
      wRule('A10.5', true, false, 1.0, 'Ca 10h30'),
      wRule('B', false, true, 1.0, 'Ca chiều'),
      wRule('C', false, false, 1.0, 'Ca đêm'),
      ...COMMON_OFF_RULES,
    ],
  },
  {
    code: 'BP.FO',
    name: 'Bộ phận Tiền sảnh (FO)',
    email: 'fo@damvacgolf.vn',
    managerName: 'Trưởng BP.FO',
    extraLunchPerDay: 0,
    extraDinnerPerDay: 0,
    sortOrder: 7,
    rules: [
      wRule('HC', true, false, 1.0, 'Hành chính'),
      wRule('A', true, false, 1.0, 'Ca sáng'),
      wRule('ALT', true, false, 1.0, 'Ca sáng Lễ tân'),
      wRule('ABK', true, false, 1.0, 'Ca sáng Booking'),
      wRule('ALTTN', true, false, 1.0, 'Ca sáng LT-TN'),
      wRule('A5', true, false, 1.0, 'Ca 5h'),
      wRule('A5.5', true, false, 1.0, 'Ca 5h30'),
      wRule('A5.5LTTN', true, false, 1.0, 'Ca 5h30 LT-TN'),
      wRule('A10', true, false, 1.0, 'Ca 10h'),
      wRule('A10.5', true, false, 1.0, 'Ca 10h30'),
      wRule('A10.5 LT', true, false, 1.0, 'Ca 10h30 Lễ tân'),
      wRule('A10.5 gán key', true, false, 1.0, 'Ca 10h30 gán key'),
      wRule('A11', true, false, 1.0, 'Ca 11h'),
      wRule('A11 gán key', true, false, 1.0, 'Ca 11h gán key'),
      wRule('A11.5 gán key', true, false, 1.0, 'Ca 11h30 gán key'),
      wRule('B11', true, false, 1.0, 'Ca B11 (ăn trưa)'),
      wRule('G5', true, true, 1.0, 'Ca gãy Locker (ăn trưa + tối)'),
      wRule('A12', false, true, 1.0, 'Ca 12h (ăn tối)'),
      wRule('A12BK', false, true, 1.0, 'Ca 12h Booking (ăn tối)'),
      wRule('B', false, true, 1.0, 'Ca chiều'),
      wRule('BLT', false, true, 1.0, 'Ca chiều Lễ tân'),
      wRule('BBK', false, true, 1.0, 'Ca chiều Booking'),
      wRule('BBKLT', false, true, 1.0, 'Ca chiều BK-LT'),
      wRule('BBK gán key', false, true, 1.0, 'Ca chiều BK gán key'),
      wRule('B13', false, true, 1.0, 'Ca 13h'),
      wRule('B13.5', false, true, 1.0, 'Ca 13h30'),
      wRule('B14', false, true, 1.0, 'Ca 14h'),
      wRule('C', false, false, 1.0, 'Ca đêm'),
      ...COMMON_OFF_RULES,
    ],
  },
  {
    code: 'BP.Điều hành',
    name: 'Bộ phận Điều hành Golf',
    email: 'dieuhanh@damvacgolf.vn',
    managerName: 'Trưởng BP.Điều hành',
    extraLunchPerDay: 0,
    extraDinnerPerDay: 0,
    sortOrder: 8,
    rules: [
      wRule('HC', true, false, 1.0, 'Hành chính'),
      wRule('A', true, false, 1.0, 'Ca sáng'),
      wRule('A7', true, false, 1.0, 'Ca 7h'),
      wRule('A8', true, false, 1.0, 'Ca 8h'),
      wRule('A10', false, false, 1.0, 'Ca 10h'),
      wRule('B', false, true, 1.0, 'Ca chiều'),
      wRule('B10', false, true, 1.0, 'Ca chiều 10h'),
      wRule('B11', false, true, 1.0, 'Ca chiều 11h'),
      wRule('C', false, false, 1.0, 'Ca đêm'),
      ...COMMON_OFF_RULES,
    ],
  },
  {
    code: 'BP.Nhà hàng',
    name: 'Bộ phận Nhà hàng',
    email: 'nhahang@damvacgolf.vn',
    managerName: 'Trưởng BP.Nhà hàng',
    extraLunchPerDay: 0,
    extraDinnerPerDay: 0,
    sortOrder: 9,
    rules: [
      wRule('HC', true, false, 1.0, 'Hành chính'),
      wRule('HC(K3)', true, false, 1.0, 'HC Kiosk 3'),
      wRule('HC(K7)', true, false, 1.0, 'HC Kiosk 7'),
      wRule('HC(K12)', true, false, 1.0, 'HC Kiosk 12'),
      wRule('HC(K16)', true, false, 1.0, 'HC Kiosk 16'),
      wRule('A', true, false, 1.0, 'Ca sáng'),
      wRule('A4', true, false, 1.0, 'Ca 4h'),
      wRule('A4.5', true, false, 1.0, 'Ca 4h30'),
      wRule('A5', true, false, 1.0, 'Ca 5h'),
      wRule('A6', true, false, 1.0, 'Ca 6h'),
      wRule('A6.5', true, false, 1.0, 'Ca 6h30'),
      wRule('A6.5(K3)', true, false, 1.0, 'Ca 6h30 Kiosk 3'),
      wRule('A6.5(K7)', true, false, 1.0, 'Ca 6h30 Kiosk 7'),
      wRule('A6.5(K12)', true, false, 1.0, 'Ca 6h30 Kiosk 12'),
      wRule('A6.5(K16)', true, false, 1.0, 'Ca 6h30 Kiosk 16'),
      wRule('A7', true, false, 1.0, 'Ca 7h'),
      wRule('A7(K3)', true, false, 1.0, 'Ca 7h Kiosk 3'),
      wRule('A7(K7)', true, false, 1.0, 'Ca 7h Kiosk 7'),
      wRule('A7(K12)', true, false, 1.0, 'Ca 7h Kiosk 12'),
      wRule('A7(K16)', true, false, 1.0, 'Ca 7h Kiosk 16'),
      wRule('A8', true, false, 1.0, 'Ca 8h'),
      wRule('A9', true, false, 1.0, 'Ca 9h'),
      wRule('A9(K12)', true, false, 1.0, 'Ca 9h Kiosk 12'),
      wRule('A9(K16)', true, false, 1.0, 'Ca 9h Kiosk 16'),
      wRule('A10', true, false, 1.0, 'Ca 10h'),
      wRule('A10.5', true, false, 1.0, 'Ca 10h30'),
      wRule('A11', false, true, 1.0, 'Ca 11h (ăn tối)'),
      wRule('A11.5', false, true, 1.0, 'Ca 11h30 (ăn tối)'),
      wRule('A12', false, true, 1.0, 'Ca 12h (ăn tối)'),
      wRule('B', false, true, 1.0, 'Ca chiều'),
      wRule('B1', false, false, 1.0, 'Ca B1'),
      wRule('B15', false, true, 1.0, 'Ca 15h'),
      wRule('C', false, false, 1.0, 'Ca đêm'),
      ...COMMON_OFF_RULES,
    ],
  },
  {
    code: 'BP.BếpNH',
    name: 'Bộ phận Bếp Nhà hàng',
    email: 'bepnh@damvacgolf.vn',
    managerName: 'Bếp Trưởng BP.BếpNH',
    extraLunchPerDay: 0,
    extraDinnerPerDay: 0,
    sortOrder: 10,
    rules: [
      wRule('HC', true, false, 1.0, 'Hành chính'),
      wRule('A', true, false, 1.0, 'Ca sáng'),
      wRule('A4.5', false, false, 1.0, 'Ca sáng sớm 4h30'),
      wRule('A6', true, false, 1.0, 'Ca 6h'),
      wRule('A7', true, false, 1.0, 'Ca 7h'),
      wRule('A8.5', true, false, 1.0, 'Ca 8h30'),
      wRule('A9', true, false, 1.0, 'Ca 9h'),
      wRule('A10', true, false, 1.0, 'Ca 10h'),
      wRule('A11', true, true, 1.0, 'Ca 11h Bếp (ăn trưa + tối)'),
      wRule('B', false, true, 1.0, 'Ca chiều'),
      wRule('C', false, false, 1.0, 'Ca đêm'),
      ...COMMON_OFF_RULES,
    ],
  },
  {
    code: 'BP.Sân tập',
    name: 'Bộ phận Sân tập Golf',
    email: 'santap@damvacgolf.vn',
    managerName: 'Trưởng BP.Sân tập',
    extraLunchPerDay: 0,
    extraDinnerPerDay: 0,
    sortOrder: 11,
    rules: [
      wRule('HC', true, false, 1.0, 'Hành chính'),
      wRule('A', true, false, 1.0, 'Ca sáng'),
      wRule('A8', true, false, 1.0, 'Ca 8h'),
      wRule('A9', true, false, 1.0, 'Ca 9h'),
      wRule('A10', true, false, 1.0, 'Ca 10h'),
      wRule('A11', true, false, 1.0, 'Ca 11h'),
      wRule('A12', false, true, 1.0, 'Ca 12h (ăn tối)'),
      wRule('B', false, true, 1.0, 'Ca chiều'),
      wRule('C', false, false, 1.0, 'Ca đêm'),
      ...COMMON_OFF_RULES,
    ],
  },
];

/**
 * Bộ đánh giá mã ca 3 tầng (Exact Department Rule -> Smart Fallback -> Employee Meal Flags).
 */
export function evaluateShift(params: {
  departmentCode: string;
  rawShiftCode: string | null | undefined;
  departmentRules?: ShiftRuleInput[];
  includeInLunch?: boolean;
  includeInDinner?: boolean;
  manualMealOverride?: { hasLunch: boolean; hasDinner: boolean } | null;
}): ShiftEvaluationResult {
  const normalizedCode = normalizeShiftCode(params.rawShiftCode);
  const includeInLunch = params.includeInLunch ?? true;
  const includeInDinner = params.includeInDinner ?? true;

  if (!normalizedCode) {
    return {
      normalizedCode: '',
      category: 'WEEKLY_OFF',
      isWorking: false,
      workUnits: 0,
      hasLunch: false,
      hasDinner: false,
    };
  }

  const upper = normalizedCode.toUpperCase();
  const compactUpper = upper.replace(/\s+/g, '');

  // Tầng 1: Khớp chính xác bảng DepartmentShiftRule của bộ phận (hỗ trợ gõ liền hoặc có dấu cách cho 1/2 *)
  const rulesSource =
    params.departmentRules && params.departmentRules.length > 0
      ? params.departmentRules
      : DEFAULT_DEPARTMENTS.find((d) => d.code === params.departmentCode)?.rules ?? [];

  const matchedRule = rulesSource.find((r) => {
    const rUpper = normalizeShiftCode(r.shiftCode).toUpperCase();
    return rUpper === upper || (rUpper.startsWith('1/2 ') && rUpper.replace(/\s+/g, '') === compactUpper);
  });

  let category: ShiftCategory = 'WORK';
  let isWorking = false;
  let workUnits = 0;
  let hasLunch = false;
  let hasDinner = false;

  if (matchedRule) {
    category = matchedRule.category;
    isWorking = matchedRule.countsAsWork;
    workUnits = Number(matchedRule.workDaysWeight);
    hasLunch = matchedRule.countsAsLunch;
    hasDinner = matchedRule.countsAsDinner;
  } else {
    // Tầng 2: Smart Fallback Parser cho các biến thể mới gõ thêm
    if (OFF_CODE_CATEGORIES[upper]) {
      category = OFF_CODE_CATEGORIES[upper];
      isWorking = false;
      workUnits = OFF_DEFAULT_WORK_UNITS[upper] ?? 0;
      hasLunch = false;
      hasDinner = false;
    } else if (/^NB[-\s]?\d+(\.\d+)?$/i.test(upper)) {
      category = 'COMP_OFF';
      isWorking = false;
      workUnits = 0;
    } else if (/^1\/2(HC|A|B)/i.test(upper)) {
      category = 'WORK';
      isWorking = true;
      workUnits = 0.5;
      hasLunch = upper.includes('HC') || (upper.includes('A') && params.departmentCode !== 'BP.Bảo dưỡng');
      hasDinner = upper.includes('B');
    } else if (/^HC/i.test(upper)) {
      category = 'WORK';
      isWorking = true;
      workUnits = upper.includes('1/2P') ? 0.5 : 1.0;
      hasLunch = true;
      hasDinner = false;
    } else if (/^G/i.test(upper)) {
      category = 'WORK';
      isWorking = true;
      workUnits = 1.0;
      if (params.departmentCode === 'BP.FO') {
        hasLunch = true;
        hasDinner = true;
      } else {
        hasLunch = false;
        hasDinner = false;
      }
    } else if (/^C$/i.test(upper)) {
      category = 'WORK';
      isWorking = true;
      workUnits = 1.0;
      hasLunch = false;
      hasDinner = false;
    } else if (/^AB$/i.test(upper)) {
      category = 'WORK';
      isWorking = true;
      workUnits = 1.0;
      hasLunch = true;
      hasDinner = true;
    } else if (/^B/i.test(upper)) {
      category = 'WORK';
      isWorking = true;
      workUnits = 1.0;
      hasLunch = params.departmentCode === 'BP.TCKT';
      hasDinner = params.departmentCode !== 'BP.Bảo dưỡng';
    } else if (/^A/i.test(upper)) {
      category = 'WORK';
      isWorking = true;
      workUnits = 1.0;
      const hourMatch = upper.match(/^A(\d+(?:\.\d+)?)/);
      const hour = hourMatch ? parseFloat(hourMatch[1]) : 6;
      if (hour >= 12) {
        hasLunch = false;
        hasDinner = true;
      } else if (hour >= 11 && params.departmentCode === 'BP.Nhà hàng') {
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
      // Ký hiệu lạ mặc định đánh dấu đi làm không cộng cơm để không mất dữ liệu
      category = 'WORK';
      isWorking = true;
      workUnits = 1.0;
      hasLunch = false;
      hasDinner = false;
    }
  }

  // Tầng 3: Cờ miễn cơm theo nhân sự hoặc ghi đè thủ công
  if (params.manualMealOverride) {
    hasLunch = params.manualMealOverride.hasLunch;
    hasDinner = params.manualMealOverride.hasDinner;
  } else {
    if (!includeInLunch) hasLunch = false;
    if (!includeInDinner) hasDinner = false;
  }

  return {
    normalizedCode,
    category,
    isWorking,
    workUnits,
    hasLunch,
    hasDinner,
  };
}
