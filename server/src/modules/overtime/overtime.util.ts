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
    const s2 = parseHHMMToMinutes(item.startTime);
    const rawE2 = parseHHMMToMinutes(item.endTime);
    const e2 = rawE2 > s2 ? rawE2 : rawE2 + 24 * 60;

    if (s1 < e2 && s2 < e1) {
      return true;
    }
  }
  return false;
}
