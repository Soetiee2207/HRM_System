export interface WeekDayInfo {
  date: string;        // YYYY-MM-DD
  dayOfWeek: number;   // 1 = Mon .. 7 = Sun
  dayLabel: string;    // THỨ 2 .. CHỦ NHẬT
  shortDate: string;   // DD/MM
  inTargetYear: boolean;
}

export interface WeekInfo {
  year: number;
  weekNumber: number;  // 1 .. 53
  startDate: string;   // First date within target year (YYYY-MM-DD)
  endDate: string;     // Last date within target year (YYYY-MM-DD)
  gridStartDate: string; // Monday of the 7-day grid
  gridEndDate: string;   // Sunday of the 7-day grid
  label: string;       // "Tuần 01 (01/01/2027 - 03/01/2027)"
  days: WeekDayInfo[];
}

const DAY_LABELS = [
  'THỨ 2',
  'THỨ 3',
  'THỨ 4',
  'THỨ 5',
  'THỨ 6',
  'THỨ 7',
  'CHỦ NHẬT',
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatYMD(date: Date): string {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

export function formatDMY(ymd: string): string {
  const [y, m, d] = ymd.split('-');
  return `${d}/${m}/${y}`;
}

export function formatDM(ymd: string): string {
  const [, m, d] = ymd.split('-');
  return `${d}/${m}`;
}

export function parseYMD(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function addDaysUTC(date: Date, days: number): Date {
  const d = new Date(date.getTime());
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

/**
 * Lấy chuỗi ngày hôm nay (YYYY-MM-DD) theo múi giờ Việt Nam (Asia/Ho_Chi_Minh, UTC+7)
 */
export function getTodayVN(now: Date = new Date()): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(now); // YYYY-MM-DD
}

const weeksCache = new Map<number, WeekInfo[]>();

/**
 * Sinh toàn bộ danh sách tuần của năm (mặc định 2027: 01/01/2027 -> 31/12/2027).
 * Mỗi tuần luôn có khung 7 ngày Thứ 2 -> Chủ Nhật để bảng Web & Excel cố định cột D..J.
 * Với năm 2027:
 *  - Tuần 1: grid 28/12/2026..03/01/2027, phạm vi hiệu lực 2027: 01/01/2027..03/01/2027
 *  - Tuần 2: 04/01/2027..10/01/2027
 *  - ...
 *  - Tuần 53: grid 27/12/2027..02/01/2028, phạm vi hiệu lực 2027: 27/12/2027..31/12/2027
 */
export function getWeeksOfYear(year = 2027): WeekInfo[] {
  const cached = weeksCache.get(year);
  if (cached) return cached;

  const yearStartStr = `${year}-01-01`;
  const yearEndStr = `${year}-12-31`;
  const jan1 = parseYMD(yearStartStr);
  const dec31 = parseYMD(yearEndStr);

  // JS getUTCDay(): 0=Sun, 1=Mon..6=Sat -> convert to Mon=0..Sun=6
  const jan1MonIdx = (jan1.getUTCDay() + 6) % 7;
  let cursorMonday = addDaysUTC(jan1, -jan1MonIdx);

  const weeks: WeekInfo[] = [];
  let weekNumber = 1;

  while (cursorMonday.getTime() <= dec31.getTime()) {
    const days: WeekDayInfo[] = [];
    for (let i = 0; i < 7; i++) {
      const d = addDaysUTC(cursorMonday, i);
      const ymd = formatYMD(d);
      days.push({
        date: ymd,
        dayOfWeek: i + 1,
        dayLabel: DAY_LABELS[i],
        shortDate: formatDM(ymd),
        inTargetYear: ymd >= yearStartStr && ymd <= yearEndStr,
      });
    }

    const inYearDays = days.filter((d) => d.inTargetYear);
    if (inYearDays.length === 0) break;

    const startDate = inYearDays[0].date;
    const endDate = inYearDays[inYearDays.length - 1].date;
    const gridStartDate = days[0].date;
    const gridEndDate = days[6].date;

    weeks.push({
      year,
      weekNumber,
      startDate,
      endDate,
      gridStartDate,
      gridEndDate,
      label: `Tuần ${pad2(weekNumber)} (${formatDMY(startDate)} - ${formatDMY(endDate)})`,
      days,
    });

    weekNumber++;
    cursorMonday = addDaysUTC(cursorMonday, 7);
  }

  weeksCache.set(year, weeks);
  return weeks;
}

export function getWeekByNumber(weekNumber: number, year = 2027): WeekInfo | undefined {
  return getWeeksOfYear(year).find((w) => w.weekNumber === weekNumber);
}

export function getWeekByDate(ymd: string, year = 2027): WeekInfo | undefined {
  return getWeeksOfYear(year).find((w) => ymd >= w.startDate && ymd <= w.endDate);
}

/**
 * Xác định tuần mặc định hiển thị khi mở ứng dụng:
 * - Nếu today < 01/01/2027 -> Tuần 1 (giai đoạn chuẩn bị lịch đầu năm)
 * - Nếu nằm trong năm 2027 -> Đúng tuần chứa today
 * - Nếu today > 31/12/2027 -> Tuần cuối năm (Tuần 53)
 */
export function getActiveWeekNumber(todayYMD: string = getTodayVN(), year = 2027): number {
  const weeks = getWeeksOfYear(year);
  if (todayYMD < `${year}-01-01`) return 1;
  if (todayYMD > `${year}-12-31`) return weeks[weeks.length - 1].weekNumber;

  const found = weeks.find((w) => todayYMD >= w.startDate && todayYMD <= w.endDate);
  return found ? found.weekNumber : 1;
}

/**
 * Kiểm tra xem một tuần đã kết thúc (quá khứ) hay chưa.
 * Tài khoản phòng ban KHÔNG được sửa tuần có endDate < todayYMD.
 */
export function isPastWeek(week: Pick<WeekInfo, 'endDate'>, todayYMD: string = getTodayVN()): boolean {
  return week.endDate < todayYMD;
}

export function isDateLockedForNonAdmin(
  workDateYMD: string,
  todayYMD: string = getTodayVN(),
  year = 2027
): boolean {
  const week = getWeekByDate(workDateYMD, year);
  if (!week) return true;
  return isPastWeek(week, todayYMD);
}
