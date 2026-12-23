import {
  Flag,
  Sparkles,
  Users,
  AlertCircle,
  Trophy,
  type LucideIcon,
} from 'lucide-react';
import type { CalendarEventColor, CalendarEventType, CompanyCalendarEvent } from '@/types';

export interface EventTypeMeta {
  type: CalendarEventType;
  label: string;
  shortLabel: string;
  defaultColor: CalendarEventColor;
  icon: LucideIcon;
}

export const EVENT_TYPE_LIST: EventTypeMeta[] = [
  {
    type: 'HOLIDAY',
    label: 'Ngày lễ',
    shortLabel: 'Ngày lễ',
    defaultColor: 'rose',
    icon: Flag,
  },
  {
    type: 'TOURNAMENT',
    label: 'Giải Golf / Sự kiện sân',
    shortLabel: 'Giải Golf',
    defaultColor: 'emerald',
    icon: Trophy,
  },
  {
    type: 'COMPANY_EVENT',
    label: 'Sự kiện công ty',
    shortLabel: 'Sự kiện',
    defaultColor: 'violet',
    icon: Sparkles,
  },
  {
    type: 'MEETING',
    label: 'Họp / Đào tạo',
    shortLabel: 'Họp · ĐT',
    defaultColor: 'sky',
    icon: Users,
  },
  {
    type: 'DEADLINE',
    label: 'Hạn chót / Thông báo',
    shortLabel: 'Hạn chót',
    defaultColor: 'amber',
    icon: AlertCircle,
  },
];

export const EVENT_TYPE_MAP: Record<CalendarEventType, EventTypeMeta> = EVENT_TYPE_LIST.reduce(
  (acc, item) => {
    acc[item.type] = item;
    return acc;
  },
  {} as Record<CalendarEventType, EventTypeMeta>
);

export const COLOR_STYLES: Record<
  CalendarEventColor,
  {
    pill: string;
    badge: string;
    dot: string;
    borderLeft: string;
    cardBg: string;
    swatch: string;
    label: string;
  }
> = {
  rose: {
    pill: 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100',
    badge: 'bg-rose-100 text-rose-800 border-rose-200',
    dot: 'bg-rose-500',
    borderLeft: 'border-l-rose-500',
    cardBg: 'bg-rose-50/60',
    swatch: 'bg-rose-500',
    label: 'Đỏ lễ hội',
  },
  emerald: {
    pill: 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100',
    badge: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    dot: 'bg-emerald-500',
    borderLeft: 'border-l-emerald-500',
    cardBg: 'bg-emerald-50/60',
    swatch: 'bg-emerald-500',
    label: 'Xanh sân golf',
  },
  violet: {
    pill: 'bg-violet-50 text-violet-700 border-violet-200 hover:bg-violet-100',
    badge: 'bg-violet-100 text-violet-800 border-violet-200',
    dot: 'bg-violet-500',
    borderLeft: 'border-l-violet-500',
    cardBg: 'bg-violet-50/60',
    swatch: 'bg-violet-500',
    label: 'Tím sự kiện',
  },
  sky: {
    pill: 'bg-sky-50 text-sky-700 border-sky-200 hover:bg-sky-100',
    badge: 'bg-sky-100 text-sky-800 border-sky-200',
    dot: 'bg-sky-500',
    borderLeft: 'border-l-sky-500',
    cardBg: 'bg-sky-50/60',
    swatch: 'bg-sky-500',
    label: 'Xanh dương',
  },
  amber: {
    pill: 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100',
    badge: 'bg-amber-100 text-amber-800 border-amber-200',
    dot: 'bg-amber-500',
    borderLeft: 'border-l-amber-500',
    cardBg: 'bg-amber-50/60',
    swatch: 'bg-amber-500',
    label: 'Cam nổi bật',
  },
  indigo: {
    pill: 'bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100',
    badge: 'bg-indigo-100 text-indigo-800 border-indigo-200',
    dot: 'bg-indigo-500',
    borderLeft: 'border-l-indigo-500',
    cardBg: 'bg-indigo-50/60',
    swatch: 'bg-indigo-500',
    label: 'Chàm',
  },
};

export function getEventColor(ev: Pick<CompanyCalendarEvent, 'eventType' | 'color'>): CalendarEventColor {
  if (ev.color && COLOR_STYLES[ev.color]) return ev.color;
  return EVENT_TYPE_MAP[ev.eventType]?.defaultColor ?? 'violet';
}

export const WEEKDAY_SHORT_VN = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

const WEEKDAY_FULL_VN = [
  'Chủ Nhật',
  'Thứ Hai',
  'Thứ Ba',
  'Thứ Tư',
  'Thứ Năm',
  'Thứ Sáu',
  'Thứ Bảy',
];

export function toYmd(year: number, month1: number, day: number): string {
  return `${year}-${String(month1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function getTodayLocalYmd(): string {
  const now = new Date();
  return toYmd(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

export function formatYmdToVi(ymd: string): string {
  const [y, m, d] = ymd.split('-');
  if (!y || !m || !d) return ymd;
  return `${d}/${m}/${y}`;
}

export function formatYmdShortVi(ymd: string): string {
  const [, m, d] = ymd.split('-');
  if (!m || !d) return ymd;
  return `${d}/${m}`;
}

export function formatFullDateHeadingVi(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return ymd;
  const dt = new Date(y, m - 1, d);
  return `${WEEKDAY_FULL_VN[dt.getDay()]}, ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`;
}

export function formatEventDateRange(startDate: string, endDate: string): string {
  if (startDate === endDate) return formatYmdToVi(startDate);
  if (startDate.slice(0, 4) === endDate.slice(0, 4)) {
    return `${formatYmdShortVi(startDate)} – ${formatYmdToVi(endDate)}`;
  }
  return `${formatYmdToVi(startDate)} – ${formatYmdToVi(endDate)}`;
}

export function getCountdownLabel(startDate: string, endDate: string, todayYmd: string): {
  label: string;
  tone: 'today' | 'ongoing' | 'soon' | 'future';
} {
  if (todayYmd >= startDate && todayYmd <= endDate) {
    return startDate === endDate
      ? { label: 'Hôm nay', tone: 'today' }
      : { label: 'Đang diễn ra', tone: 'ongoing' };
  }
  const [ty, tm, td] = todayYmd.split('-').map(Number);
  const [sy, sm, sd] = startDate.split('-').map(Number);
  const todayMs = Date.UTC(ty, tm - 1, td);
  const startMs = Date.UTC(sy, sm - 1, sd);
  const diff = Math.round((startMs - todayMs) / 86_400_000);
  if (diff === 1) return { label: 'Ngày mai', tone: 'soon' };
  if (diff > 1 && diff <= 7) return { label: `Còn ${diff} ngày`, tone: 'soon' };
  if (diff > 7) return { label: `Còn ${diff} ngày`, tone: 'future' };
  return { label: 'Đã qua', tone: 'future' };
}

export interface CalendarGridCell {
  ymd: string;
  day: number;
  month: number; // 1..12
  year: number;
  inCurrentMonth: boolean;
  isSunday: boolean;
  isSaturday: boolean;
  isToday: boolean;
}

/**
 * Builds a Monday-first calendar matrix (35 or 42 cells) for the given year & 1-indexed month.
 */
export function buildMonthGrid(year: number, month1: number, todayYmd: string): CalendarGridCell[] {
  const firstOfMonth = new Date(year, month1 - 1, 1);
  const daysInMonth = new Date(year, month1, 0).getDate();
  // Monday = 0 .. Sunday = 6
  const startOffset = (firstOfMonth.getDay() + 6) % 7;
  const totalCells = startOffset + daysInMonth > 35 ? 42 : 35;

  const cells: CalendarGridCell[] = [];
  for (let i = 0; i < totalCells; i++) {
    const dt = new Date(year, month1 - 1, 1 - startOffset + i);
    const y = dt.getFullYear();
    const m = dt.getMonth() + 1;
    const d = dt.getDate();
    const ymd = toYmd(y, m, d);
    const dow = dt.getDay();
    cells.push({
      ymd,
      day: d,
      month: m,
      year: y,
      inCurrentMonth: m === month1 && y === year,
      isSunday: dow === 0,
      isSaturday: dow === 6,
      isToday: ymd === todayYmd,
    });
  }
  return cells;
}

export function eventCoversDate(ev: Pick<CompanyCalendarEvent, 'startDate' | 'endDate'>, ymd: string): boolean {
  return ymd >= ev.startDate && ymd <= ev.endDate;
}
