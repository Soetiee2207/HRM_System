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
  defaultSticker: string;
  icon: LucideIcon;
}

export const EVENT_TYPE_LIST: EventTypeMeta[] = [
  {
    type: 'HOLIDAY',
    label: 'Ngày lễ',
    shortLabel: 'Ngày lễ',
    defaultColor: 'rose',
    defaultSticker: '🏮',
    icon: Flag,
  },
  {
    type: 'TOURNAMENT',
    label: 'Giải Golf / Sự kiện sân',
    shortLabel: 'Giải Golf',
    defaultColor: 'emerald',
    defaultSticker: '⛳',
    icon: Trophy,
  },
  {
    type: 'COMPANY_EVENT',
    label: 'Sự kiện công ty',
    shortLabel: 'Sự kiện',
    defaultColor: 'violet',
    defaultSticker: '🎉',
    icon: Sparkles,
  },
  {
    type: 'MEETING',
    label: 'Họp / Đào tạo',
    shortLabel: 'Họp · ĐT',
    defaultColor: 'sky',
    defaultSticker: '🤝',
    icon: Users,
  },
  {
    type: 'DEADLINE',
    label: 'Hạn chót / Thông báo',
    shortLabel: 'Hạn chót',
    defaultColor: 'amber',
    defaultSticker: '⏰',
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

export const COLOR_KEYS: CalendarEventColor[] = [
  'rose',
  'pink',
  'amber',
  'emerald',
  'teal',
  'sky',
  'indigo',
  'violet',
];

export const COLOR_STYLES: Record<
  CalendarEventColor,
  {
    bar: string;
    pill: string;
    badge: string;
    dot: string;
    borderLeft: string;
    cardBg: string;
    swatch: string;
    ring: string;
    label: string;
    hex: string;
  }
> = {
  rose: {
    bar: 'bg-gradient-to-r from-rose-500 to-red-600 text-white border-rose-600/30 shadow-rose-500/20',
    pill: 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100',
    badge: 'bg-rose-100 text-rose-800 border-rose-200',
    dot: 'bg-rose-500',
    borderLeft: 'border-l-rose-500',
    cardBg: 'bg-gradient-to-br from-rose-50/90 to-red-50/50',
    swatch: 'bg-gradient-to-br from-rose-400 to-red-600',
    ring: 'ring-rose-500',
    label: 'Đỏ lễ hội',
    hex: '#f43f5e',
  },
  pink: {
    bar: 'bg-gradient-to-r from-pink-500 to-fuchsia-600 text-white border-pink-600/30 shadow-pink-500/20',
    pill: 'bg-pink-50 text-pink-700 border-pink-200 hover:bg-pink-100',
    badge: 'bg-pink-100 text-pink-800 border-pink-200',
    dot: 'bg-pink-500',
    borderLeft: 'border-l-pink-500',
    cardBg: 'bg-gradient-to-br from-pink-50/90 to-fuchsia-50/50',
    swatch: 'bg-gradient-to-br from-pink-400 to-fuchsia-600',
    ring: 'ring-pink-500',
    label: 'Hồng phấn',
    hex: '#ec4899',
  },
  amber: {
    bar: 'bg-gradient-to-r from-amber-500 to-orange-500 text-white border-amber-600/30 shadow-amber-500/20',
    pill: 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100',
    badge: 'bg-amber-100 text-amber-900 border-amber-200',
    dot: 'bg-amber-500',
    borderLeft: 'border-l-amber-500',
    cardBg: 'bg-gradient-to-br from-amber-50/90 to-orange-50/50',
    swatch: 'bg-gradient-to-br from-amber-400 to-orange-500',
    ring: 'ring-amber-500',
    label: 'Cam rực rỡ',
    hex: '#f59e0b',
  },
  emerald: {
    bar: 'bg-gradient-to-r from-emerald-500 to-green-600 text-white border-emerald-600/30 shadow-emerald-500/20',
    pill: 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100',
    badge: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    dot: 'bg-emerald-500',
    borderLeft: 'border-l-emerald-500',
    cardBg: 'bg-gradient-to-br from-emerald-50/90 to-green-50/50',
    swatch: 'bg-gradient-to-br from-emerald-400 to-green-600',
    ring: 'ring-emerald-500',
    label: 'Xanh sân golf',
    hex: '#10b981',
  },
  teal: {
    bar: 'bg-gradient-to-r from-teal-500 to-cyan-600 text-white border-teal-600/30 shadow-teal-500/20',
    pill: 'bg-teal-50 text-teal-800 border-teal-200 hover:bg-teal-100',
    badge: 'bg-teal-100 text-teal-800 border-teal-200',
    dot: 'bg-teal-500',
    borderLeft: 'border-l-teal-500',
    cardBg: 'bg-gradient-to-br from-teal-50/90 to-cyan-50/50',
    swatch: 'bg-gradient-to-br from-teal-400 to-cyan-600',
    ring: 'ring-teal-500',
    label: 'Xanh ngọc',
    hex: '#14b8a6',
  },
  sky: {
    bar: 'bg-gradient-to-r from-sky-500 to-blue-600 text-white border-sky-600/30 shadow-sky-500/20',
    pill: 'bg-sky-50 text-sky-700 border-sky-200 hover:bg-sky-100',
    badge: 'bg-sky-100 text-sky-800 border-sky-200',
    dot: 'bg-sky-500',
    borderLeft: 'border-l-sky-500',
    cardBg: 'bg-gradient-to-br from-sky-50/90 to-blue-50/50',
    swatch: 'bg-gradient-to-br from-sky-400 to-blue-600',
    ring: 'ring-sky-500',
    label: 'Xanh da trời',
    hex: '#0ea5e9',
  },
  indigo: {
    bar: 'bg-gradient-to-r from-indigo-500 to-blue-700 text-white border-indigo-600/30 shadow-indigo-500/20',
    pill: 'bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100',
    badge: 'bg-indigo-100 text-indigo-800 border-indigo-200',
    dot: 'bg-indigo-500',
    borderLeft: 'border-l-indigo-500',
    cardBg: 'bg-gradient-to-br from-indigo-50/90 to-blue-50/50',
    swatch: 'bg-gradient-to-br from-indigo-400 to-blue-700',
    ring: 'ring-indigo-500',
    label: 'Chàm đêm',
    hex: '#6366f1',
  },
  violet: {
    bar: 'bg-gradient-to-r from-violet-500 to-purple-600 text-white border-violet-600/30 shadow-violet-500/20',
    pill: 'bg-violet-50 text-violet-700 border-violet-200 hover:bg-violet-100',
    badge: 'bg-violet-100 text-violet-800 border-violet-200',
    dot: 'bg-violet-500',
    borderLeft: 'border-l-violet-500',
    cardBg: 'bg-gradient-to-br from-violet-50/90 to-purple-50/50',
    swatch: 'bg-gradient-to-br from-violet-400 to-purple-600',
    ring: 'ring-violet-500',
    label: 'Tím mộng mơ',
    hex: '#8b5cf6',
  },
};

export const CALENDAR_STICKERS: readonly string[] = [
  '⛳',
  '🏆',
  '🎉',
  '🏮',
  '🎆',
  '🎂',
  '📢',
  '🌴',
  '☀️',
  '🌸',
  '🍁',
  '🎄',
  '🤝',
  '📚',
  '⏰',
  '🔥',
  '⭐',
  '🎁',
  '🥂',
  '📌',
];

export function getEventColor(ev: Pick<CompanyCalendarEvent, 'eventType' | 'color'>): CalendarEventColor {
  if (ev.color && COLOR_STYLES[ev.color]) return ev.color;
  return EVENT_TYPE_MAP[ev.eventType]?.defaultColor ?? 'violet';
}

export function getEventSticker(ev: Pick<CompanyCalendarEvent, 'eventType' | 'sticker'>): string {
  if (ev.sticker && ev.sticker.trim()) return ev.sticker.trim();
  return EVENT_TYPE_MAP[ev.eventType]?.defaultSticker ?? '📌';
}

export type SeasonKey = 'spring' | 'summer' | 'autumn' | 'winter';

export interface SeasonTheme {
  key: SeasonKey;
  label: string;
  tagline: string;
  emoji: string;
  bannerGradient: string;
  monthHeaderBg: string;
  accentText: string;
  pillBg: string;
}

export function getSeasonTheme(month1: number): SeasonTheme {
  if (month1 >= 1 && month1 <= 3) {
    return {
      key: 'spring',
      label: 'Mùa Xuân',
      tagline: 'Khởi đầu rực rỡ · Đón Tết an khang',
      emoji: '🌸',
      bannerGradient: 'from-rose-500 via-pink-500 to-orange-400',
      monthHeaderBg: 'bg-gradient-to-r from-rose-500 to-pink-500 text-white',
      accentText: 'text-rose-600',
      pillBg: 'bg-rose-50 text-rose-700 border-rose-200',
    };
  }
  if (month1 >= 4 && month1 <= 6) {
    return {
      key: 'summer',
      label: 'Mùa Hè',
      tagline: 'Nắng vàng sân cỏ · Sôi động giải đấu',
      emoji: '⛳',
      bannerGradient: 'from-emerald-600 via-teal-500 to-cyan-500',
      monthHeaderBg: 'bg-gradient-to-r from-emerald-600 to-teal-500 text-white',
      accentText: 'text-emerald-700',
      pillBg: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    };
  }
  if (month1 >= 7 && month1 <= 9) {
    return {
      key: 'autumn',
      label: 'Mùa Thu',
      tagline: 'Nắng nhẹ thu vàng · Gắn kết tập thể',
      emoji: '🍁',
      bannerGradient: 'from-amber-500 via-orange-500 to-rose-500',
      monthHeaderBg: 'bg-gradient-to-r from-amber-500 to-orange-500 text-white',
      accentText: 'text-amber-700',
      pillBg: 'bg-amber-50 text-amber-800 border-amber-200',
    };
  }
  return {
    key: 'winter',
    label: 'Mùa Đông',
    tagline: 'Lễ hội cuối năm · Tổng kết thành công',
    emoji: '🎄',
    bannerGradient: 'from-indigo-600 via-violet-600 to-purple-500',
    monthHeaderBg: 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white',
    accentText: 'text-indigo-700',
    pillBg: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  };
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

export function splitGridIntoWeeks(cells: CalendarGridCell[]): CalendarGridCell[][] {
  const weeks: CalendarGridCell[][] = [];
  for (let i = 0; i < cells.length; i += 7) {
    weeks.push(cells.slice(i, i + 7));
  }
  return weeks;
}

export interface PackedEventBar {
  event: CompanyCalendarEvent;
  colStart: number; // 1-indexed (1..7)
  colSpan: number;  // 1..7
  lane: number;     // 0..maxLanes-1
  continuesBefore: boolean;
  continuesAfter: boolean;
}

export interface PackedWeekResult {
  bars: PackedEventBar[];
  visibleLaneCount: number;
  overflowByDayIndex: number[]; // length 7
  hiddenEventsByDayIndex: CompanyCalendarEvent[][]; // length 7
}

/**
 * Week-Row Lane Packing algorithm inspired by htmlstreamofficial/cilo.
 * Places multi-day events as continuous horizontal bars across columns without overlapping.
 */
export function packWeekEventBars(
  weekCells: CalendarGridCell[],
  events: CompanyCalendarEvent[],
  maxLanes = 3
): PackedWeekResult {
  const weekStart = weekCells[0]?.ymd ?? '';
  const weekEnd = weekCells[weekCells.length - 1]?.ymd ?? '';

  const overflowByDayIndex = [0, 0, 0, 0, 0, 0, 0];
  const hiddenEventsByDayIndex: CompanyCalendarEvent[][] = [[], [], [], [], [], [], []];

  if (!weekStart || !weekEnd || events.length === 0) {
    return { bars: [], visibleLaneCount: 0, overflowByDayIndex, hiddenEventsByDayIndex };
  }

  const intersecting = events
    .filter((ev) => ev.startDate <= weekEnd && ev.endDate >= weekStart)
    .map((ev) => {
      let startIdx = 0;
      let endIdx = 6;
      for (let i = 0; i < weekCells.length; i++) {
        if (weekCells[i].ymd >= ev.startDate) {
          startIdx = i;
          break;
        }
      }
      for (let i = weekCells.length - 1; i >= 0; i--) {
        if (weekCells[i].ymd <= ev.endDate) {
          endIdx = i;
          break;
        }
      }
      return {
        event: ev,
        startIdx,
        endIdx,
        span: endIdx - startIdx + 1,
        continuesBefore: ev.startDate < weekStart,
        continuesAfter: ev.endDate > weekEnd,
      };
    });

  // Sort: Holidays first, longer spanning bars first, pinned first, then chronological
  intersecting.sort((a, b) => {
    const aHol = a.event.eventType === 'HOLIDAY' ? 0 : 1;
    const bHol = b.event.eventType === 'HOLIDAY' ? 0 : 1;
    if (aHol !== bHol) return aHol - bHol;
    if (b.span !== a.span) return b.span - a.span;
    if (a.startIdx !== b.startIdx) return a.startIdx - b.startIdx;
    if (a.event.isPinned !== b.event.isPinned) return a.event.isPinned ? -1 : 1;
    const aTime = a.event.isAllDay ? '00:00' : a.event.startTime || '00:00';
    const bTime = b.event.isAllDay ? '00:00' : b.event.startTime || '00:00';
    if (aTime !== bTime) return aTime.localeCompare(bTime);
    return a.event.title.localeCompare(b.event.title, 'vi');
  });

  // Occupied matrix: lane -> boolean[7]
  const occupied: boolean[][] = Array.from({ length: maxLanes }, () => Array(7).fill(false));
  const bars: PackedEventBar[] = [];
  let maxUsedLane = -1;

  for (const item of intersecting) {
    let placedLane = -1;
    for (let lane = 0; lane < maxLanes; lane++) {
      let canFit = true;
      for (let col = item.startIdx; col <= item.endIdx; col++) {
        if (occupied[lane][col]) {
          canFit = false;
          break;
        }
      }
      if (canFit) {
        placedLane = lane;
        break;
      }
    }

    if (placedLane >= 0) {
      for (let col = item.startIdx; col <= item.endIdx; col++) {
        occupied[placedLane][col] = true;
      }
      if (placedLane > maxUsedLane) maxUsedLane = placedLane;
      bars.push({
        event: item.event,
        colStart: item.startIdx + 1,
        colSpan: item.span,
        lane: placedLane,
        continuesBefore: item.continuesBefore,
        continuesAfter: item.continuesAfter,
      });
    } else {
      for (let col = item.startIdx; col <= item.endIdx; col++) {
        overflowByDayIndex[col] += 1;
        hiddenEventsByDayIndex[col].push(item.event);
      }
    }
  }

  return {
    bars,
    visibleLaneCount: maxUsedLane + 1,
    overflowByDayIndex,
    hiddenEventsByDayIndex,
  };
}

export function eventCoversDate(ev: Pick<CompanyCalendarEvent, 'startDate' | 'endDate'>, ymd: string): boolean {
  return ymd >= ev.startDate && ymd <= ev.endDate;
}
