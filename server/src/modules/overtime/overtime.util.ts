const HHMM_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function parseHHMMToMinutes(timeStr: string): number {
  const trimmed = timeStr.trim();
  const match = HHMM_REGEX.exec(trimmed);
  if (!match) {
    throw new Error(`Giờ "${timeStr}" không đúng định dạng HH:mm (VD: 17:30).`);
  }
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours * 60 + minutes;
}

export function calculateOvertimeHours(startTime: string, endTime: string): number {
  const startMin = parseHHMMToMinutes(startTime);
  const endMin = parseHHMMToMinutes(endTime);
  if (startMin === endMin) {
    throw new Error('Giờ bắt đầu và giờ kết thúc tăng ca không được trùng nhau.');
  }

  const diffMin = endMin > startMin ? endMin - startMin : endMin + 24 * 60 - startMin;
  if (diffMin <= 0 || diffMin > 16 * 60) {
    throw new Error('Thời lượng tăng ca một lượt phải lớn hơn 0 và tối đa 16 giờ.');
  }

  return Math.round((diffMin / 60) * 100) / 100;
}

export function hasOvertimeOverlap(
  existingRanges: Array<{ startTime: string; endTime: string }>,
  startTime: string,
  endTime: string
): boolean {
  const s1 = parseHHMMToMinutes(startTime);
  const rawE1 = parseHHMMToMinutes(endTime);
  const e1 = rawE1 > s1 ? rawE1 : rawE1 + 24 * 60;

  for (const item of existingRanges) {
    if (item.startTime === '00:00' && item.endTime === '00:00') continue;
    const s2 = parseHHMMToMinutes(item.startTime);
    const rawE2 = parseHHMMToMinutes(item.endTime);
    const e2 = rawE2 > s2 ? rawE2 : rawE2 + 24 * 60;

    if (s1 < e2 && s2 < e1) {
      return true;
    }
  }
  return false;
}

/**
 * Maps a YYYY-MM-DD work date to its 21->20 overtime period { year, month }.
 * Example: 2026-12-21 -> { year: 2027, month: 1 }, 2027-01-20 -> { year: 2027, month: 1 }.
 */
export function getOvertimePeriodKey(workDateYMD: string): { year: number; month: number } {
  const y = Number(workDateYMD.slice(0, 4));
  const m = Number(workDateYMD.slice(5, 7));
  const d = Number(workDateYMD.slice(8, 10));
  if (d >= 21) {
    if (m === 12) return { year: y + 1, month: 1 };
    return { year: y, month: m + 1 };
  }
  return { year: y, month: m };
}

export interface OvertimeAggInput {
  employeeId: string;
  hours: number;
  multiplier: number;
  compensationType: string;
  entryType?: string;
  status: string;
}

export interface OvertimeEmpAgg {
  approvedCount: number;
  pendingCount: number;
  hours15x: number;
  hours20x: number;
  hours30x: number;
  compOffHours: number;
  paidOtHours: number;
  deductedHours: number;
  totalApprovedHours: number;
  pendingHours: number;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function aggregateOvertimeByEmployee(
  records: OvertimeAggInput[]
): Map<string, OvertimeEmpAgg> {
  const map = new Map<string, OvertimeEmpAgg>();

  for (const r of records) {
    let agg = map.get(r.employeeId);
    if (!agg) {
      agg = {
        approvedCount: 0,
        pendingCount: 0,
        hours15x: 0,
        hours20x: 0,
        hours30x: 0,
        compOffHours: 0,
        paidOtHours: 0,
        deductedHours: 0,
        totalApprovedHours: 0,
        pendingHours: 0,
      };
      map.set(r.employeeId, agg);
    }

    const isDeduct = r.entryType === 'COMP_OFF_DEDUCT';

    if (r.status === 'PENDING_HR') {
      agg.pendingCount += 1;
      agg.pendingHours = round2(agg.pendingHours + r.hours);
    } else if (r.status === 'APPROVED') {
      agg.approvedCount += 1;
      if (isDeduct) {
        agg.deductedHours = round2(agg.deductedHours + r.hours);
      } else {
        agg.totalApprovedHours = round2(agg.totalApprovedHours + r.hours);
        // Company policy: auto multiplier = 1.0, auto COMP_OFF
        agg.compOffHours = round2(agg.compOffHours + r.hours);
        agg.hours15x = round2(agg.hours15x + r.hours);
      }
    }
  }

  return map;
}

export function groupCompOffIncrements(
  records: Array<{
    employeeId: string;
    hours: number;
    compensationType: string;
    entryType?: string;
  }>
): Map<string, number> {
  const map = new Map<string, number>();
  for (const r of records) {
    const delta = r.entryType === 'COMP_OFF_DEDUCT' ? -r.hours : r.hours;
    map.set(r.employeeId, round2((map.get(r.employeeId) ?? 0) + delta));
  }
  return map;
}
