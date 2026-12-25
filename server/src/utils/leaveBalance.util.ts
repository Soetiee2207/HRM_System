import { normalizeShiftCode } from './shiftFormula.util';
import { formatYMD, parseYMD } from './week2027.util';

export interface LeaveScheduleEntryInput {
  workDate: string; // YYYY-MM-DD
  shiftCode: string;
  note?: string | null;
}

export interface LeaveEntitlementInput {
  year: number;
  contractDateYMD: string; // YYYY-MM-DD (contractDate ?? joinDate)
  annualEntitlement?: number | null; // default 12 (or pro-rated if joined mid-year)
  seniorityDaysOverride?: number | null; // null = auto Math.floor(years / 5)
  carryOverDays?: number | null; // capped at [0, 2]
  carryOverExpiryDateYMD?: string | null; // default YYYY-03-31
  asOfDateYMD?: string | null; // default YYYY-12-31 for seniority calculation
}

export interface MonthlyOffCounters {
  TN: number; // Tổng nghỉ phép (NP = 1, 1/2P = 0.5)
  NL: number; // Nghỉ lễ
  NBL: number; // Nghỉ bù lễ
  NT: number; // Nghỉ tuần
  NBT: number; // Nghỉ bù tuần
  NBG: number; // Nghỉ bù giờ
  NO: number; // Nghỉ ốm (NỐ)
  NCO: number; // Nghỉ con ốm (NCỐ)
  NBH: number; // Nghỉ bảo hiểm
  NTS: number; // Nghỉ thai sản
  NKL: number; // Nghỉ không lương
}

export interface LeaveMonthSnapshot {
  month: number;
  carryOverStart: number;
  seniorityStart: number;
  annualAccruedThisMonth: number;
  expiredCarryOver: number;
  usedAnnualInMonth: number;
  cumulativeUsedAnnual: number;
  deductedCarryOver: number;
  deductedSeniority: number;
  deductedAnnual: number;
  carryOverEnd: number;
  seniorityEnd: number;
  annualAccruedEnd: number;
  availableEndOfMonth: number; // PC khả dụng đến hết tháng m (tồn còn hiệu lực + thâm niên còn + phép năm cộng dồn đến tháng m)
  fullYearRemainingEndOfMonth: number; // Phép còn lại cả năm (kể cả các tháng chưa tới cuối năm)
  isOverdrawn: boolean;
  counts: MonthlyOffCounters;
}

export interface EmployeeLeaveLedgerCalculation {
  year: number;
  contractDateYMD: string;
  yearsOfService: number;
  annualEntitlement: number;
  seniorityDays: number;
  carryOverDays: number;
  carryOverExpiryDateYMD: string;
  totalEntitlement: number;
  months: LeaveMonthSnapshot[]; // 12 items (month 1..12)
  ytdTotals: {
    TN: number;
    expiredCarryOver: number;
    NL: number;
    NBL: number;
    NT: number;
    NBT: number;
    NBG: number;
    NO: number;
    NCO: number;
    NBH: number;
    NTS: number;
    NKL: number;
  };
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function roundHalf(n: number): number {
  return Math.round(n * 2) / 2;
}

export function computeYearsOfService(contractDateYMD: string, refDateYMD: string): number {
  const start = parseYMD(contractDateYMD);
  const end = parseYMD(refDateYMD);
  if (end.getTime() < start.getTime()) return 0;

  let years = end.getUTCFullYear() - start.getUTCFullYear();
  const mDiff = end.getUTCMonth() - start.getUTCMonth();
  const dDiff = end.getUTCDate() - start.getUTCDate();
  if (mDiff < 0 || (mDiff === 0 && dDiff < 0)) {
    years -= 1;
  }
  return Math.max(0, years);
}

export function classifyLeaveLedgerCode(rawCode: string): Partial<MonthlyOffCounters> {
  const code = normalizeShiftCode(rawCode).toUpperCase();
  if (!code) return {};

  if (code === 'NP' || code === 'P') return { TN: 1 };
  if (code === '1/2P' || code.includes('1/2P') || code === '1/2 NP' || code === '1/2NP') {
    return { TN: 0.5 };
  }
  if (code === 'NL' || code === 'L') return { NL: 1 };
  if (code === '1/2 NL' || code === '1/2NL') return { NL: 0.5 };
  if (code === 'NBL' || code === 'BL') return { NBL: 1 };
  if (code === '1/2 NBL' || code === '1/2NBL') return { NBL: 0.5 };
  if (code === 'NT') return { NT: 1 };
  if (code === '1/2 NT' || code === '1/2NT') return { NT: 0.5 };
  if (code === 'NBT') return { NBT: 1 };
  if (code === '1/2 NBT' || code === '1/2NBT') return { NBT: 0.5 };
  if (code === 'NBG' || code === 'NB' || /^NB[-\s]?\d+(\.\d+)?$/i.test(code)) return { NBG: 1 };
  if (code === 'NỐ' || code === 'NO' || code === 'Ố') return { NO: 1 };
  if (code === 'NCỐ' || code === 'NCO' || code === 'CỐ') return { NCO: 1 };
  if (code === 'NBH' || code === 'BH') return { NBH: 1 };
  if (code === 'NTS' || code === 'TS') return { NTS: 1 };
  if (code === 'NKL' || code === 'OL') return { NKL: 1 };
  if (code === '1/2 NKL' || code === '1/2NKL') return { NKL: 0.5 };

  return {};
}

function createEmptyCounts(): MonthlyOffCounters {
  return {
    TN: 0,
    NL: 0,
    NBL: 0,
    NT: 0,
    NBT: 0,
    NBG: 0,
    NO: 0,
    NCO: 0,
    NBH: 0,
    NTS: 0,
    NKL: 0,
  };
}

/**
 * Engine tính phép chuẩn:
 * - Thứ tự trừ mỗi lần nghỉ phép (NP = 1, 1/2P = 0.5):
 *   1. Phép tồn năm trước (tối đa 2 ngày, chỉ có hiệu lực đến hết ngày carryOverExpiryDateYMD mặc định 31/03)
 *   2. Phép thâm niên (INT(số năm làm việc / 5))
 *   3. Phép năm cộng dồn (1 ngày/tháng; chưa dùng hết tự cộng dồn sang tháng sau)
 */
export function calculateEmployeeLeaveLedger(
  config: LeaveEntitlementInput,
  entries: LeaveScheduleEntryInput[]
): EmployeeLeaveLedgerCalculation {
  const year = config.year;
  const contractDateYMD = config.contractDateYMD || `${year}-01-01`;
  const asOfDateYMD = config.asOfDateYMD || `${year}-12-31`;
  const yearsOfService = computeYearsOfService(contractDateYMD, asOfDateYMD);

  const autoSeniority = Math.floor(yearsOfService / 5);
  const seniorityDays =
    config.seniorityDaysOverride !== null && config.seniorityDaysOverride !== undefined
      ? Math.max(0, Number(config.seniorityDaysOverride))
      : autoSeniority;

  const contractObj = parseYMD(contractDateYMD);
  const contractYear = contractObj.getUTCFullYear();
  const contractMonth = contractObj.getUTCMonth() + 1;
  const defaultAnnual =
    contractYear > year
      ? 0
      : contractYear === year
        ? Math.max(0, 13 - contractMonth)
        : 12;

  const annualEntitlement =
    config.annualEntitlement !== null && config.annualEntitlement !== undefined
      ? Math.max(0, Number(config.annualEntitlement))
      : defaultAnnual;

  const carryOverDays = Math.min(2, Math.max(0, Number(config.carryOverDays ?? 0)));
  const carryOverExpiryDateYMD = config.carryOverExpiryDateYMD || `${year}-03-31`;
  const totalEntitlement = roundHalf(annualEntitlement + seniorityDays + carryOverDays);

  // Tính lịch phân bổ phép năm theo từng tháng (1 ngày/tháng từ tháng bắt đầu đủ điều kiện)
  const monthlyAccrual: number[] = Array(13).fill(0);
  const startEligibleMonth = contractYear > year ? 13 : contractYear === year ? contractMonth : 1;
  let remainingAnnualToGrant = annualEntitlement;
  for (let m = startEligibleMonth; m <= 12 && remainingAnnualToGrant > 0; m++) {
    const grant = Math.min(1, remainingAnnualToGrant);
    monthlyAccrual[m] = roundHalf(grant);
    remainingAnnualToGrant = roundHalf(remainingAnnualToGrant - grant);
  }
  if (remainingAnnualToGrant > 0 && startEligibleMonth <= 12) {
    // Nếu có trường hợp override > 12 ngày phép năm, cộng phần dư vào tháng đầu tiên đủ điều kiện
    monthlyAccrual[startEligibleMonth] = roundHalf(
      monthlyAccrual[startEligibleMonth] + remainingAnnualToGrant
    );
  }

  // Nhóm các ngày nghỉ trong năm theo tháng & sắp xếp tăng dần theo ngày
  const entriesByMonth = new Map<number, LeaveScheduleEntryInput[]>();
  for (let m = 1; m <= 12; m++) entriesByMonth.set(m, []);

  for (const e of entries) {
    if (!e.workDate.startsWith(`${year}-`)) continue;
    const m = Number(e.workDate.slice(5, 7));
    if (m >= 1 && m <= 12) {
      entriesByMonth.get(m)!.push(e);
    }
  }
  for (const list of entriesByMonth.values()) {
    list.sort((a, b) => a.workDate.localeCompare(b.workDate));
  }

  let remCarryOver = carryOverDays;
  let remSeniority = seniorityDays;
  let remAccruedAnnual = 0;
  let runningCumulativeUsedAnnual = 0;

  const months: LeaveMonthSnapshot[] = [];
  const ytdTotals = {
    TN: 0,
    expiredCarryOver: 0,
    NL: 0,
    NBL: 0,
    NT: 0,
    NBT: 0,
    NBG: 0,
    NO: 0,
    NCO: 0,
    NBH: 0,
    NTS: 0,
    NKL: 0,
  };

  for (let m = 1; m <= 12; m++) {
    const monthStartYMD = `${year}-${pad2(m)}-01`;
    const monthDays = new Date(Date.UTC(year, m, 0)).getUTCDate();
    const monthEndYMD = `${year}-${pad2(m)}-${pad2(monthDays)}`;
    const carryOverStart = remCarryOver;
    const seniorityStart = remSeniority;
    const accruedThisMonth = monthlyAccrual[m] ?? 0;

    remAccruedAnnual = roundHalf(remAccruedAnnual + accruedThisMonth);

    let expiredCarryOver = 0;
    // Nếu ngay từ đầu tháng m đã vượt qua hạn 31/03 (VD: bước sang Tháng 4 = 01/04), phép tồn hết hạn ngay về 0
    if (monthStartYMD > carryOverExpiryDateYMD && remCarryOver > 0) {
      expiredCarryOver = roundHalf(expiredCarryOver + remCarryOver);
      remCarryOver = 0;
    }

    const counts = createEmptyCounts();
    let deductedCarryOver = 0;
    let deductedSeniority = 0;
    let deductedAnnual = 0;

    const monthEntries = entriesByMonth.get(m) ?? [];
    for (const entry of monthEntries) {
      const classified = classifyLeaveLedgerCode(entry.shiftCode);
      if (classified.NL) counts.NL += classified.NL;
      if (classified.NBL) counts.NBL += classified.NBL;
      if (classified.NT) counts.NT += classified.NT;
      if (classified.NBT) counts.NBT += classified.NBT;
      if (classified.NBG) counts.NBG += classified.NBG;
      if (classified.NO) counts.NO += classified.NO;
      if (classified.NCO) counts.NCO += classified.NCO;
      if (classified.NBH) counts.NBH += classified.NBH;
      if (classified.NTS) counts.NTS += classified.NTS;
      if (classified.NKL) counts.NKL += classified.NKL;

      const used = classified.TN ?? 0;
      if (used <= 0) continue;

      counts.TN = roundHalf(counts.TN + used);

      // Nếu ngày xin nghỉ vượt qua ngày hết hạn phép tồn -> phép tồn về 0 trước khi trừ
      if (entry.workDate > carryOverExpiryDateYMD && remCarryOver > 0) {
        expiredCarryOver = roundHalf(expiredCarryOver + remCarryOver);
        remCarryOver = 0;
      }

      let remToDeduct = used;

      // 1. Trừ Phép tồn năm trước (chỉ khi <= carryOverExpiryDateYMD)
      if (remToDeduct > 0 && entry.workDate <= carryOverExpiryDateYMD && remCarryOver > 0) {
        const d = roundHalf(Math.min(remCarryOver, remToDeduct));
        remCarryOver = roundHalf(remCarryOver - d);
        remToDeduct = roundHalf(remToDeduct - d);
        deductedCarryOver = roundHalf(deductedCarryOver + d);
      }

      // 2. Trừ Phép thâm niên
      if (remToDeduct > 0 && remSeniority > 0) {
        const d = roundHalf(Math.min(remSeniority, remToDeduct));
        remSeniority = roundHalf(remSeniority - d);
        remToDeduct = roundHalf(remToDeduct - d);
        deductedSeniority = roundHalf(deductedSeniority + d);
      }

      // 3. Trừ Phép năm cộng dồn
      if (remToDeduct > 0) {
        remAccruedAnnual = roundHalf(remAccruedAnnual - remToDeduct);
        deductedAnnual = roundHalf(deductedAnnual + remToDeduct);
      }
    }

    // Nếu cuối tháng (VD: trường hợp custom expiry giữa tháng) đã qua carryOverExpiryDateYMD mà vẫn chưa trừ hết, hủy vào cuối tháng
    if (monthEndYMD > carryOverExpiryDateYMD && remCarryOver > 0) {
      expiredCarryOver = roundHalf(expiredCarryOver + remCarryOver);
      remCarryOver = 0;
    }

    let futureAnnual = 0;
    for (let fm = m + 1; fm <= 12; fm++) {
      futureAnnual = roundHalf(futureAnnual + (monthlyAccrual[fm] ?? 0));
    }

    const availableEndOfMonth = roundHalf(remCarryOver + remSeniority + remAccruedAnnual);
    const fullYearRemainingEndOfMonth = roundHalf(availableEndOfMonth + futureAnnual);
    const isOverdrawn = remAccruedAnnual < 0;
    runningCumulativeUsedAnnual = roundHalf(runningCumulativeUsedAnnual + counts.TN);

    months.push({
      month: m,
      carryOverStart,
      seniorityStart,
      annualAccruedThisMonth: accruedThisMonth,
      expiredCarryOver,
      usedAnnualInMonth: counts.TN,
      cumulativeUsedAnnual: runningCumulativeUsedAnnual,
      deductedCarryOver,
      deductedSeniority,
      deductedAnnual,
      carryOverEnd: remCarryOver,
      seniorityEnd: remSeniority,
      annualAccruedEnd: remAccruedAnnual,
      availableEndOfMonth,
      fullYearRemainingEndOfMonth,
      isOverdrawn,
      counts,
    });

    ytdTotals.TN = roundHalf(ytdTotals.TN + counts.TN);
    ytdTotals.expiredCarryOver = roundHalf(ytdTotals.expiredCarryOver + expiredCarryOver);
    ytdTotals.NL += counts.NL;
    ytdTotals.NBL += counts.NBL;
    ytdTotals.NT += counts.NT;
    ytdTotals.NBT += counts.NBT;
    ytdTotals.NBG += counts.NBG;
    ytdTotals.NO += counts.NO;
    ytdTotals.NCO += counts.NCO;
    ytdTotals.NBH += counts.NBH;
    ytdTotals.NTS += counts.NTS;
    ytdTotals.NKL += counts.NKL;
  }

  return {
    year,
    contractDateYMD,
    yearsOfService,
    annualEntitlement,
    seniorityDays,
    carryOverDays,
    carryOverExpiryDateYMD,
    totalEntitlement,
    months,
    ytdTotals,
  };
}

/**
 * Helper lấy nhanh số dư phép khả dụng tại thời điểm ngày referenceDateYMD (dùng cho Dashboard & Popup xin nghỉ)
 */
export function getAvailableLeaveAsOfDate(
  calc: EmployeeLeaveLedgerCalculation,
  referenceDateYMD: string
) {
  const refYear = Number(referenceDateYMD.slice(0, 4)) || calc.year;
  const refMonth =
    refYear < calc.year ? 1 : refYear > calc.year ? 12 : Number(referenceDateYMD.slice(5, 7)) || 12;

  const snap = calc.months[refMonth - 1] ?? calc.months[11];
  const isCarryOverExpiredByDate = referenceDateYMD > calc.carryOverExpiryDateYMD;
  const activeCarryOver = isCarryOverExpiredByDate ? 0 : snap.carryOverEnd;
  const availableNow = roundHalf(activeCarryOver + snap.seniorityEnd + snap.annualAccruedEnd);

  return {
    availableNow,
    fullYearRemaining: snap.fullYearRemainingEndOfMonth,
    remCarryOver: activeCarryOver,
    remSeniority: snap.seniorityEnd,
    remAccruedAnnual: snap.annualAccruedEnd,
    isOverdrawn: snap.isOverdrawn,
  };
}

export function buildDefaultCarryOverExpiry(year: number): Date {
  return parseYMD(`${year}-03-31`);
}

export function getContractDateYMD(emp: { contractDate?: Date | null; joinDate: Date }): string {
  return formatYMD(emp.contractDate ?? emp.joinDate);
}
