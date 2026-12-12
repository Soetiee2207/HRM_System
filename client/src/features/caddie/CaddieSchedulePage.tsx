import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, PlusCircle } from 'lucide-react';
import { http } from '@/api/http';
import { OFF_CODE_LABELS } from '@/lib/shiftFormula';
import { Badge, Button, Select } from '@/components/ui/primitives';
import { cn } from '@/lib/utils';

interface CaddieScheduleDay {
  date: string;
  day: number;
  shiftCode: string | null;
  isWorking: boolean | null;
  cellNote: string | null;
  pendingRequest: {
    id: string;
    requestedShiftCode: string;
    status: string;
    reason: string;
  } | null;
}

interface CaddieScheduleResponse {
  year: number;
  month: number;
  daysInMonth: number;
  today: string;
  days: CaddieScheduleDay[];
}

export function CaddieSchedulePage() {
  const [year, setYear] = useState(2027);
  const [month, setMonth] = useState(1);
  const [selectedDate, setSelectedDate] = useState<string>('');

  const { data, isLoading } = useQuery<CaddieScheduleResponse>({
    queryKey: ['caddie-schedule', year, month],
    queryFn: async () => {
      const res = await http.get('/caddie/schedule', { params: { year, month } });
      return res.data.data;
    },
  });

  const stats = useMemo(() => {
    const days = data?.days ?? [];
    return {
      working: days.filter((d) => d.isWorking === true).length,
      off: days.filter((d) => d.isWorking === false).length,
      pending: days.filter((d) => d.pendingRequest !== null).length,
    };
  }, [data?.days]);

  const firstWeekdayOffset = useMemo(() => {
    const first = data?.days[0]?.date;
    if (!first) return 0;
    const [y, m, d] = first.split('-').map(Number);
    const jsDay = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=Sun..6=Sat
    return (jsDay + 6) % 7; // Mon=0..Sun=6
  }, [data?.days]);

  const selectedDay = useMemo(() => {
    const days = data?.days ?? [];
    return days.find((d) => d.date === selectedDate) ?? days[0] ?? null;
  }, [data?.days, selectedDate]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-base font-bold text-zinc-950 flex items-center gap-1.5">
          <CalendarDays className="h-4 w-4 text-emerald-700" />
          <span>Lịch làm việc &amp; Nghỉ của bạn</span>
        </h1>
        <div className="flex items-center gap-1.5">
          <Select
            value={month}
            onChange={(e) => {
              setMonth(Number(e.target.value));
              setSelectedDate('');
            }}
            className="h-8 w-28 text-xs bg-white"
          >
            {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
              <option key={m} value={m}>
                Tháng {String(m).padStart(2, '0')}
              </option>
            ))}
          </Select>
          <Select
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            className="h-8 w-22 text-xs bg-white"
          >
            <option value={2026}>2026</option>
            <option value={2027}>2027</option>
          </Select>
        </div>
      </div>

      {/* Month KPI summary */}
      <div className="grid grid-cols-3 gap-2 text-center text-xs">
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-2.5">
          <div className="text-[11px] text-emerald-800">Đi làm</div>
          <div className="text-lg font-bold text-emerald-950 tabular-nums">{stats.working}</div>
        </div>
        <div className="rounded-xl border border-orange-200 bg-orange-50/70 p-2.5">
          <div className="text-[11px] text-orange-800">Nghỉ</div>
          <div className="text-lg font-bold text-orange-950 tabular-nums">{stats.off}</div>
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-2.5">
          <div className="text-[11px] text-amber-800">Chờ duyệt</div>
          <div className="text-lg font-bold text-amber-950 tabular-nums">{stats.pending}</div>
        </div>
      </div>

      {/* Calendar Grid */}
      <div className="rounded-2xl border border-zinc-200 bg-white p-3 shadow-2xs">
        {isLoading ? (
          <div className="py-12 text-center text-xs text-zinc-500">Đang tải lịch tháng...</div>
        ) : (
          <>
            <div className="grid grid-cols-7 gap-1 pb-2 text-center text-[11px] font-semibold text-zinc-500">
              <span>T2</span>
              <span>T3</span>
              <span>T4</span>
              <span>T5</span>
              <span>T6</span>
              <span>T7</span>
              <span className="text-rose-600">CN</span>
            </div>

            <div className="grid grid-cols-7 gap-1">
              {Array.from({ length: firstWeekdayOffset }).map((_, i) => (
                <div key={`empty-${i}`} className="h-12" />
              ))}

              {(data?.days ?? []).map((d) => {
                const isSelected = selectedDay?.date === d.date;
                const isToday = data?.today === d.date;
                return (
                  <button
                    key={d.date}
                    type="button"
                    onClick={() => setSelectedDate(d.date)}
                    className={cn(
                      'flex h-12 flex-col items-center justify-between rounded-lg border p-1 text-center transition-all cursor-pointer',
                      isSelected
                        ? 'border-emerald-600 ring-2 ring-emerald-500/30 bg-emerald-50/40'
                        : 'border-zinc-100 bg-zinc-50/40 hover:border-zinc-300',
                      isToday && 'border-emerald-700'
                    )}
                  >
                    <span
                      className={cn(
                        'text-[11px] tabular-nums leading-none',
                        isToday ? 'font-bold text-emerald-700' : 'text-zinc-700'
                      )}
                    >
                      {d.day}
                    </span>

                    {d.pendingRequest ? (
                      <span className="truncate max-w-full rounded bg-amber-100 px-1 text-[9px] font-bold text-amber-900">
                        {d.pendingRequest.requestedShiftCode}?
                      </span>
                    ) : d.shiftCode ? (
                      <span
                        className={cn(
                          'truncate max-w-full rounded px-1 text-[9px] font-bold',
                          d.isWorking
                            ? 'bg-emerald-100 text-emerald-900'
                            : 'bg-orange-100 text-orange-900'
                        )}
                      >
                        {d.shiftCode}
                      </span>
                    ) : (
                      <span className="text-[9px] text-zinc-300">—</span>
                    )}
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Selected Day Detail Card */}
      {selectedDay && (
        <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-2xs space-y-2.5">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-xs text-zinc-500">Chi tiết ngày</div>
              <div className="text-sm font-bold text-zinc-950">{selectedDay.date}</div>
            </div>
            <Link to={`/caddie/request?date=${selectedDay.date}`}>
              <Button size="sm">
                <PlusCircle className="h-3.5 w-3.5" />
                <span>Xin nghỉ ngày này</span>
              </Button>
            </Link>
          </div>

          {selectedDay.shiftCode ? (
            <div className="rounded-xl bg-zinc-50 p-3 text-xs space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-zinc-600">Lịch chính thức:</span>
                <Badge tone={selectedDay.isWorking ? 'success' : 'warning'}>
                  {selectedDay.shiftCode}
                  {!selectedDay.isWorking &&
                  OFF_CODE_LABELS[selectedDay.shiftCode.toUpperCase()]
                    ? ` — ${OFF_CODE_LABELS[selectedDay.shiftCode.toUpperCase()]}`
                    : selectedDay.isWorking
                      ? ' — Đi làm'
                      : ''}
                </Badge>
              </div>
              {selectedDay.cellNote && (
                <div className="text-zinc-600">Ghi chú / Lý do: {selectedDay.cellNote}</div>
              )}
            </div>
          ) : (
            <div className="text-xs text-zinc-500">Chưa có ca làm việc được xếp cho ngày này.</div>
          )}

          {selectedDay.pendingRequest && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
              <div>
                <strong>Đơn đang chờ duyệt:</strong> {selectedDay.pendingRequest.requestedShiftCode}{' '}
                (
                {selectedDay.pendingRequest.status === 'PENDING_HR'
                  ? 'Chờ HCNS duyệt cuối'
                  : 'Chờ Trưởng BP duyệt'}
                )
              </div>
              <div className="mt-0.5 text-amber-800">
                Lý do: {selectedDay.pendingRequest.reason}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
