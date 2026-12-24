import { formatYMD, parseYMD } from '../../utils/week2027.util';

export interface VietnamHolidayTemplate {
  title: string;
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
  description: string;
  sticker: string;
  color: 'rose' | 'amber' | 'pink';
}

/**
 * Known lunar-based Vietnam public holiday dates (Tết Nguyên Đán & Giỗ Tổ Hùng Vương)
 * for 2025-2030. Fixed solar holidays are generated for any year.
 */
const LUNAR_HOLIDAYS_BY_YEAR: Record<
  number,
  { tetStart: string; tetEnd: string; hungKings: string }
> = {
  2025: { tetStart: '2025-01-28', tetEnd: '2025-02-01', hungKings: '2025-04-07' },
  2026: { tetStart: '2026-02-16', tetEnd: '2026-02-20', hungKings: '2026-04-26' },
  2027: { tetStart: '2027-02-05', tetEnd: '2027-02-09', hungKings: '2027-04-16' },
  2028: { tetStart: '2028-01-25', tetEnd: '2028-01-29', hungKings: '2028-04-04' },
  2029: { tetStart: '2029-02-12', tetEnd: '2029-02-16', hungKings: '2029-04-23' },
  2030: { tetStart: '2030-02-02', tetEnd: '2030-02-06', hungKings: '2030-04-12' },
};

export function getVietnamPublicHolidays(year: number): VietnamHolidayTemplate[] {
  const y = String(year);
  const list: VietnamHolidayTemplate[] = [
    {
      title: 'Tết Dương lịch',
      startDate: `${y}-01-01`,
      endDate: `${y}-01-01`,
      description: 'Nghỉ lễ Tết Dương lịch theo quy định Nhà nước (01 ngày).',
      sticker: '🎆',
      color: 'amber',
    },
  ];

  const lunar = LUNAR_HOLIDAYS_BY_YEAR[year];
  if (lunar) {
    list.push({
      title: 'Nghỉ Tết Nguyên Đán',
      startDate: lunar.tetStart,
      endDate: lunar.tetEnd,
      description: 'Kỳ nghỉ lễ Tết Nguyên Đán chính thức (05 ngày theo Bộ luật Lao động).',
      sticker: '🏮',
      color: 'rose',
    });
    list.push({
      title: 'Giỗ Tổ Hùng Vương (10/3 ÂL)',
      startDate: lunar.hungKings,
      endDate: lunar.hungKings,
      description: 'Nghỉ lễ Giỗ Tổ Hùng Vương ngày 10 tháng 3 Âm lịch.',
      sticker: '🌸',
      color: 'pink',
    });
  }

  list.push(
    {
      title: 'Ngày Giải phóng miền Nam (30/4)',
      startDate: `${y}-04-30`,
      endDate: `${y}-04-30`,
      description: 'Nghỉ lễ kỷ niệm Ngày Giải phóng miền Nam, thống nhất đất nước.',
      sticker: '🇻🇳',
      color: 'rose',
    },
    {
      title: 'Ngày Quốc tế Lao động (1/5)',
      startDate: `${y}-05-01`,
      endDate: `${y}-05-01`,
      description: 'Nghỉ lễ Ngày Quốc tế Lao động 01/05.',
      sticker: '🎉',
      color: 'amber',
    },
    {
      title: 'Nghỉ lễ Quốc khánh (2/9)',
      startDate: `${y}-09-02`,
      endDate: `${y}-09-03`,
      description: 'Nghỉ lễ Quốc khánh nước CHXHCN Việt Nam (02 ngày).',
      sticker: '🇻🇳',
      color: 'rose',
    }
  );

  return list;
}

export function enumerateDatesInclusive(startYmd: string, endYmd: string, maxDays = 62): string[] {
  const start = parseYMD(startYmd);
  const end = parseYMD(endYmd);
  if (end.getTime() < start.getTime()) return [];

  const dates: string[] = [];
  const cursor = new Date(start.getTime());
  while (cursor.getTime() <= end.getTime() && dates.length < maxDays) {
    dates.push(formatYMD(cursor));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

export function countDaysInclusive(startYmd: string, endYmd: string): number {
  const start = parseYMD(startYmd);
  const end = parseYMD(endYmd);
  if (end.getTime() < start.getTime()) return 0;
  return Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1;
}

export function doesEventApplyToDepartment(
  event: { isCompanyWide: boolean; departmentIds: readonly string[] },
  departmentId?: string | null
): boolean {
  if (event.isCompanyWide) return true;
  if (!departmentId) return false;
  return event.departmentIds.includes(departmentId);
}
