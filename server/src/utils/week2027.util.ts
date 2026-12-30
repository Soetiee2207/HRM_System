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

/**
 * Trả về ngày Chủ Nhật (YYYY-MM-DD) cuối tuần chứa `todayYMD` (tuần Thứ 2 -> Chủ Nhật).
 * Bảng chấm công & Bảng phép năm mặc định chỉ tự động hiển thị/đồng bộ đến hết tuần hiện tại.
 */
export function getCurrentWeekEndYMD(todayYMD: string = getTodayVN()): string {
  const dt = parseYMD(todayYMD);
  const jsDay = dt.getUTCDay(); // 0=Sun..6=Sat
  const daysUntilSunday = jsDay === 0 ? 0 : 7 - jsDay;
  dt.setUTCDate(dt.getUTCDate() + daysUntilSunday);
  return formatYMD(dt);
}

const weeksCache = new Map<number, WeekInfo[]>();

/**
 * Sinh toàn bộ danh sách 53 tuần của năm (mặc định 2027).
 * Mọi tuần đều mở FULL 7 slot Thứ 2 -> Chủ Nhật để bảng Web & Excel đủ 7 ngày D..J:
 *  - Tuần 1: Thứ 2 28/12/2026 -> Chủ Nhật 03/01/2027 (Full 7 ngày)
 *  - Tuần 2: Thứ 2 04/01/2027 -> Chủ Nhật 10/01/2027 (Full 7 ngày)
 *  - ...
 *  - Tuần 53: Thứ 2 27/12/2027 -> Chủ Nhật 02/01/2028 (Full 7 ngày)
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
        inTargetYear: true,
      });
    }

    const gridStartDate = days[0].date;
    const gridEndDate = days[6].date;
    const startDate = gridStartDate;
    const endDate = gridEndDate;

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
 * - Nếu today < ngày bắt đầu Tuần 1 (28/12/2026) -> Tuần 1
 * - Nếu nằm trong phạm vi 53 tuần -> Đúng tuần chứa today
 * - Nếu today > ngày kết thúc Tuần 53 (02/01/2028) -> Tuần 53
 */
export function getActiveWeekNumber(todayYMD: string = getTodayVN(), year = 2027): number {
  const weeks = getWeeksOfYear(year);
  if (todayYMD < weeks[0].startDate) return 1;
  if (todayYMD > weeks[weeks.length - 1].endDate) return weeks[weeks.length - 1].weekNumber;

  const found = weeks.find((w) => todayYMD >= w.startDate && todayYMD <= w.endDate);
  return found ? found.weekNumber : 1;
}

/**
 * Kiểm tra xem một tuần đã quá hạn khóa hay chưa.
 * Quy chế mới: Lịch tuần này (kết thúc Chủ Nhật endDate) vẫn mở vào Thứ 2 tuần sau,
 * và TỰ ĐỘNG KHÓA từ 00:00 Thứ 3 tuần sau (todayYMD >= endDate + 2 ngày).
 * Sau khi khóa chỉ tài khoản HCNS/Admin (có quyền schedules.edit_past_week) được sửa.
 */
export function getWeekLockDateYMD(week: Pick<WeekInfo, 'endDate'>): string {
  const end = parseYMD(week.endDate);
  const lockDate = addDaysUTC(end, 2); // Thứ 3 tuần sau
  return formatYMD(lockDate);
}

export function isPastWeek(week: Pick<WeekInfo, 'endDate'>, todayYMD: string = getTodayVN()): boolean {
  return todayYMD >= getWeekLockDateYMD(week);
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
