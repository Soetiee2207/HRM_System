import { useMemo } from 'react';
import { cn } from '@/lib/utils';
import type { CompanyCalendarEvent } from '@/types';
import {
  buildMonthGrid,
  COLOR_STYLES,
  getEventColor,
  getEventSticker,
  getSeasonTheme,
  WEEKDAY_SHORT_VN,
} from './calendarMeta';

interface YearOverviewGridProps {
  year: number;
  todayYmd: string;
  events: CompanyCalendarEvent[];
  onPickDate: (year: number, month: number, ymd: string) => void;
}

const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);

export function YearOverviewGrid({ year, todayYmd, events, onPickDate }: YearOverviewGridProps) {
  const monthCards = useMemo(() => {
    return MONTHS.map((m) => {
      const cells = buildMonthGrid(year, m, todayYmd);
      const season = getSeasonTheme(m);
      const monthPrefix = `${year}-${String(m).padStart(2, '0')}`;
      const monthStart = `${monthPrefix}-01`;
      const monthEnd = `${monthPrefix}-${String(new Date(year, m, 0).getDate()).padStart(2, '0')}`;
      const monthEvents = events.filter((ev) => ev.startDate <= monthEnd && ev.endDate >= monthStart);
      const holidayCount = monthEvents.filter((ev) => ev.eventType === 'HOLIDAY').length;

      return {
        month: m,
        cells,
        season,
        monthEvents,
        holidayCount,
      };
    });
  }, [year, todayYmd, events]);

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {monthCards.map(({ month, cells, season, monthEvents, holidayCount }) => (
        <div
          key={month}
          className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xs transition-all hover:shadow-md"
        >
          {/* Season-tinted Mini Header */}
          <button
            type="button"
            onClick={() => onPickDate(year, month, `${year}-${String(month).padStart(2, '0')}-01`)}
            className={cn(
              'flex w-full items-center justify-between px-3.5 py-2.5 text-left transition-opacity hover:opacity-95',
              season.monthHeaderBg
            )}
          >
            <div className="flex items-center gap-1.5">
              <span className="text-sm">{season.emoji}</span>
              <span className="text-sm font-extrabold tracking-tight">
                Tháng {month}
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-[10px] font-bold">
              {holidayCount > 0 && (
                <span className="rounded-full bg-white/25 px-2 py-0.5 backdrop-blur-sm">
                  {holidayCount} lễ
                </span>
              )}
              <span className="rounded-full bg-black/15 px-2 py-0.5">
                {monthEvents.length} sk
              </span>
            </div>
          </button>

          {/* Mini Calendar Days */}
          <div className="p-2.5">
            <div className="mb-1 grid grid-cols-7 text-center">
              {WEEKDAY_SHORT_VN.map((w, idx) => (
                <span
                  key={w}
                  className={cn(
                    'text-[10px] font-bold',
                    idx === 6 ? 'text-rose-500' : 'text-zinc-400'
                  )}
                >
                  {w}
                </span>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-0.5">
              {cells.map((cell) => {
                if (!cell.inCurrentMonth) {
                  return <div key={cell.ymd} className="h-8" />;
                }

                const dayEvents = monthEvents.filter(
                  (ev) => cell.ymd >= ev.startDate && cell.ymd <= ev.endDate
                );
                const hasHoliday = dayEvents.some((ev) => ev.eventType === 'HOLIDAY');
                const tooltip = dayEvents
                  .map((ev) => `${getEventSticker(ev)} ${ev.title}`)
                  .join('\n');

                return (
                  <button
                    key={cell.ymd}
                    type="button"
                    title={tooltip || undefined}
                    onClick={() => onPickDate(year, month, cell.ymd)}
                    className={cn(
                      'relative flex h-8 flex-col items-center justify-center rounded-lg text-[11px] font-semibold transition-all hover:scale-105',
                      cell.isToday
                        ? 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-sm'
                        : hasHoliday
                          ? 'bg-rose-100 text-rose-700 font-extrabold hover:bg-rose-200'
                          : cell.isSunday
                            ? 'text-rose-500 hover:bg-rose-50'
                            : dayEvents.length > 0
                              ? 'bg-zinc-100/90 text-zinc-900 hover:bg-zinc-200/80'
                              : 'text-zinc-700 hover:bg-zinc-100'
                    )}
                  >
                    <span className="leading-none">{cell.day}</span>
                    {dayEvents.length > 0 && (
                      <span className="mt-0.5 flex items-center justify-center gap-0.5">
                        {dayEvents.slice(0, 3).map((ev) => (
                          <span
                            key={ev.id}
                            className={cn(
                              'h-1.5 w-1.5 rounded-full',
                              cell.isToday ? 'bg-white' : COLOR_STYLES[getEventColor(ev)].dot
                            )}
                          />
                        ))}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
