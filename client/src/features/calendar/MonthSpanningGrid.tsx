import { useMemo } from 'react';
import { Plus } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { CompanyCalendarEvent } from '@/types';
import {
  COLOR_STYLES,
  formatYmdShortVi,
  getEventColor,
  getEventSticker,
  packWeekEventBars,
  splitGridIntoWeeks,
  WEEKDAY_SHORT_VN,
  type CalendarGridCell,
} from './calendarMeta';

interface MonthSpanningGridProps {
  gridCells: CalendarGridCell[];
  events: CompanyCalendarEvent[];
  selectedDate: string;
  canManage: boolean;
  onSelectDate: (ymd: string) => void;
  onSelectEvent: (ev: CompanyCalendarEvent, ymd: string) => void;
  onQuickCreate: (ymd: string) => void;
}

const MAX_LANES = 3;

export function MonthSpanningGrid({
  gridCells,
  events,
  selectedDate,
  canManage,
  onSelectDate,
  onSelectEvent,
  onQuickCreate,
}: MonthSpanningGridProps) {
  const weeks = useMemo(() => splitGridIntoWeeks(gridCells), [gridCells]);

  const packedWeeks = useMemo(
    () => weeks.map((w) => packWeekEventBars(w, events, MAX_LANES)),
    [weeks, events]
  );

  // Holiday lookup per day for pastel background tint + badge
  const holidayByDay = useMemo(() => {
    const map = new Map<string, CompanyCalendarEvent[]>();
    for (const cell of gridCells) {
      const list = events.filter(
        (ev) => ev.eventType === 'HOLIDAY' && cell.ymd >= ev.startDate && cell.ymd <= ev.endDate
      );
      if (list.length > 0) map.set(cell.ymd, list);
    }
    return map;
  }, [gridCells, events]);

  return (
    <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm">
      {/* Compact Mobile Dot-Calendar (md:hidden — Apple/Google Calendar style) */}
      <div className="md:hidden">
        <div className="grid grid-cols-7 border-b border-zinc-200 bg-gradient-to-r from-zinc-50 via-white to-rose-50/60">
          {WEEKDAY_SHORT_VN.map((dayLabel, idx) => (
            <div
              key={`m-${dayLabel}`}
              className={cn(
                'py-2 text-center text-[11px] font-extrabold uppercase',
                idx === 6 ? 'text-rose-600' : idx === 5 ? 'text-sky-700' : 'text-zinc-500'
              )}
            >
              {dayLabel}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-0.5 p-1.5">
          {gridCells.map((cell) => {
            const dayEvents = events.filter(
              (ev) => cell.ymd >= ev.startDate && cell.ymd <= ev.endDate
            );
            const hasHoliday = dayEvents.some((ev) => ev.eventType === 'HOLIDAY');
            const isSelected = selectedDate === cell.ymd;
            return (
              <button
                key={`mc-${cell.ymd}`}
                type="button"
                onClick={() => onSelectDate(cell.ymd)}
                className={cn(
                  'relative flex h-12 flex-col items-center justify-center rounded-xl text-xs font-bold transition-all active:scale-95',
                  !cell.inCurrentMonth && 'text-zinc-300',
                  cell.inCurrentMonth &&
                    !isSelected &&
                    !cell.isToday &&
                    !hasHoliday &&
                    !cell.isSunday &&
                    'text-zinc-800',
                  cell.inCurrentMonth &&
                    (hasHoliday || cell.isSunday) &&
                    !isSelected &&
                    !cell.isToday &&
                    'text-rose-600',
                  hasHoliday && cell.inCurrentMonth && !isSelected && !cell.isToday && 'bg-rose-50',
                  cell.isToday &&
                    !isSelected &&
                    'bg-emerald-100 text-emerald-800 ring-1 ring-emerald-300',
                  isSelected &&
                    'bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-sm'
                )}
              >
                <span className="leading-none">{cell.day}</span>
                {dayEvents.length > 0 && (
                  <span className="mt-1 flex items-center justify-center gap-0.5">
                    {dayEvents.slice(0, 3).map((ev) => (
                      <span
                        key={ev.id}
                        className={cn(
                          'h-1.5 w-1.5 rounded-full',
                          isSelected ? 'bg-white' : COLOR_STYLES[getEventColor(ev)].dot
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

      {/* Desktop Full Month Spanning Grid (hidden md:block) */}
      <div className="hidden md:block">
      {/* Colorful Weekday Header */}
      <div className="grid grid-cols-7 border-b border-zinc-200 bg-gradient-to-r from-zinc-50 via-white to-rose-50/60">
        {WEEKDAY_SHORT_VN.map((dayLabel, idx) => (
          <div
            key={dayLabel}
            className={cn(
              'py-2.5 text-center text-xs font-extrabold tracking-wider uppercase',
              idx === 6
                ? 'bg-rose-50/80 text-rose-600'
                : idx === 5
                  ? 'bg-sky-50/50 text-sky-700'
                  : 'text-zinc-600'
            )}
          >
            {dayLabel}
          </div>
        ))}
      </div>

      {/* Week Rows with Continuous Spanning Event Bars */}
      <div className="divide-y divide-zinc-200/80">
        {weeks.map((weekCells, wIdx) => {
          const packed = packedWeeks[wIdx];
          const laneCount = Math.max(2, packed.visibleLaneCount);
          const hasOverflow = packed.overflowByDayIndex.some((c) => c > 0);
          const rowMinHeight = Math.max(122, 50 + laneCount * 28 + (hasOverflow ? 28 : 10));

          return (
            <div
              key={weekCells[0]?.ymd ?? wIdx}
              className="relative"
              style={{ minHeight: `${rowMinHeight}px` }}
            >
              {/* Layer 1: 7 Day Cell Backgrounds + Day Numbers */}
              <div className="grid h-full grid-cols-7 divide-x divide-zinc-100" style={{ minHeight: `${rowMinHeight}px` }}>
                {weekCells.map((cell, dayIdx) => {
                  const dayHolidays = holidayByDay.get(cell.ymd) ?? [];
                  const isHoliday = dayHolidays.length > 0;
                  const isSelected = selectedDate === cell.ymd;
                  const overflowCount = packed.overflowByDayIndex[dayIdx] ?? 0;

                  return (
                    <div
                      key={cell.ymd}
                      onClick={() => onSelectDate(cell.ymd)}
                      onDoubleClick={() => {
                        if (canManage) onQuickCreate(cell.ymd);
                      }}
                      className={cn(
                        'group relative flex cursor-pointer flex-col justify-between p-1.5 transition-colors sm:p-2',
                        !cell.inCurrentMonth && 'bg-zinc-50/80 text-zinc-400',
                        cell.inCurrentMonth && !isHoliday && !cell.isSunday && !cell.isSaturday && 'bg-white hover:bg-zinc-50/70',
                        cell.inCurrentMonth && cell.isSaturday && !isHoliday && 'bg-sky-50/25 hover:bg-sky-50/50',
                        cell.inCurrentMonth && cell.isSunday && !isHoliday && 'bg-rose-50/35 hover:bg-rose-50/55',
                        isHoliday &&
                          'bg-[radial-gradient(#fda4af_0.9px,transparent_0.9px)] bg-[length:10px_10px] bg-rose-50/75 hover:bg-rose-100/70',
                        isSelected && 'bg-primary/[0.04] ring-2 ring-inset ring-primary/80'
                      )}
                    >
                      {/* Top row: Day number + Holiday badge + Add button */}
                      <div className="relative z-10 flex items-center justify-between gap-1">
                        <div className="flex items-center gap-1">
                          <span
                            className={cn(
                              'inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-extrabold transition-transform group-hover:scale-105 sm:h-7 sm:w-7',
                              cell.isToday
                                ? 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-md shadow-emerald-500/30 ring-2 ring-emerald-200'
                                : isHoliday || cell.isSunday
                                  ? cell.inCurrentMonth
                                    ? 'text-rose-600'
                                    : 'text-rose-300'
                                  : cell.isSaturday
                                    ? cell.inCurrentMonth
                                      ? 'text-sky-700'
                                      : 'text-sky-300'
                                    : cell.inCurrentMonth
                                      ? 'text-zinc-800'
                                      : 'text-zinc-400'
                            )}
                          >
                            {cell.day}
                          </span>

                          {isHoliday && (
                            <span className="hidden items-center gap-0.5 rounded-full bg-rose-600 px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-white shadow-xs sm:inline-flex">
                              Lễ
                            </span>
                          )}
                        </div>

                        {canManage && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onQuickCreate(cell.ymd);
                            }}
                            title={`Thêm sự kiện ngày ${formatYmdShortVi(cell.ymd)}`}
                            className="hidden h-5 w-5 items-center justify-center rounded-full bg-white text-zinc-500 shadow-xs ring-1 ring-zinc-200 hover:bg-primary hover:text-white hover:ring-primary group-hover:inline-flex"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>

                      {/* Bottom row: "+N thêm" overflow button */}
                      {overflowCount > 0 ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectDate(cell.ymd);
                          }}
                          className="relative z-30 mt-auto self-start rounded-full bg-zinc-900/10 px-1.5 py-0.5 text-[10px] font-bold text-zinc-800 hover:bg-zinc-900/20"
                        >
                          +{overflowCount} thêm
                        </button>
                      ) : (
                        <div className="h-2" />
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Layer 2: Spanning Multi-Day Event Bars Overlay */}
              <div
                className="pointer-events-none absolute inset-x-0 top-[40px] z-20 grid grid-cols-7 gap-y-1 px-0.5 sm:top-[44px]"
                style={{ gridAutoRows: '24px' }}
              >
                {packed.bars.map((bar) => {
                  const ev = bar.event;
                  const cKey = getEventColor(ev);
                  const style = COLOR_STYLES[cKey];
                  const sticker = getEventSticker(ev);
                  const anchorYmd = weekCells[bar.colStart - 1]?.ymd ?? ev.startDate;

                  return (
                    <button
                      key={`${ev.id}-w${wIdx}`}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectDate(anchorYmd);
                        onSelectEvent(ev, anchorYmd);
                      }}
                      title={`${sticker} ${ev.title}${!ev.isCompanyWide ? ` (${ev.departments.map((d) => d.code).join(', ')})` : ' (Toàn công ty)'}`}
                      style={{
                        gridColumnStart: bar.colStart,
                        gridColumnEnd: `span ${bar.colSpan}`,
                        gridRowStart: bar.lane + 1,
                      }}
                      className={cn(
                        'pointer-events-auto flex h-[24px] items-center gap-1 overflow-hidden border px-1.5 text-left text-[11px] font-bold leading-none shadow-sm transition-all duration-150 hover:z-30 hover:-translate-y-0.5 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-offset-1',
                        style.bar,
                        style.ring,
                        bar.continuesBefore ? 'ml-0 rounded-l-none border-l-0' : 'ml-1 rounded-l-lg',
                        bar.continuesAfter ? 'mr-0 rounded-r-none border-r-0' : 'mr-1 rounded-r-lg'
                      )}
                    >
                      {bar.continuesBefore && (
                        <span className="shrink-0 text-[10px] opacity-80">◂</span>
                      )}
                      <span className="shrink-0 text-[12px] leading-none" aria-hidden="true">
                        {sticker}
                      </span>
                      {!ev.isAllDay && ev.startTime && !bar.continuesBefore && (
                        <span className="hidden shrink-0 rounded bg-black/15 px-1 py-0.5 text-[9px] font-semibold xl:inline">
                          {ev.startTime}
                        </span>
                      )}
                      <span className="truncate drop-shadow-[0_1px_1px_rgba(0,0,0,0.12)]">
                        {ev.title}
                      </span>
                      {!ev.isCompanyWide && bar.colSpan >= 2 && (
                        <span className="ml-auto hidden shrink-0 rounded bg-white/20 px-1 py-0.5 text-[9px] font-bold lg:inline">
                          {ev.departments.map((d) => d.code).slice(0, 2).join(',')}
                        </span>
                      )}
                      {bar.continuesAfter && (
                        <span className="ml-auto shrink-0 text-[10px] opacity-80">▸</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
      </div>
    </div>
  );
}
