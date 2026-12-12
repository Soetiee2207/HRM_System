import { useEffect, useState } from 'react';
import { Monitor, Clock } from 'lucide-react';
import type { WeekDayInfo, WeeklyDepartmentGroup } from '@/types';
import { getShiftCellTone, OFF_CODE_LABELS } from '@/lib/shiftFormula';
import { Badge, Button } from '@/components/ui/primitives';
import { cn } from '@/lib/utils';

export function MobileScheduleDayView({
  days,
  departments,
  serverToday,
  onSwitchToFullGrid,
}: {
  days: WeekDayInfo[];
  departments: WeeklyDepartmentGroup[];
  serverToday?: string | null;
  onSwitchToFullGrid: () => void;
}) {
  const [selectedDate, setSelectedDate] = useState<string>('');

  useEffect(() => {
    if (!days.length) return;
    if (selectedDate && days.some((d) => d.date === selectedDate)) return;
    const todayMatch = serverToday && days.find((d) => d.date === serverToday && d.inTargetYear);
    const firstValid = days.find((d) => d.inTargetYear) ?? days[0];
    setSelectedDate((todayMatch || firstValid).date);
  }, [days, serverToday, selectedDate]);

  const activeDay = days.find((d) => d.date === selectedDate) ?? days[0];

  return (
    <div className="flex-1 overflow-y-auto bg-zinc-50/50 p-3 pb-24 space-y-3">
      {/* Helpful mobile notice */}
      <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-[11px] text-emerald-950">
        <span>
          Chế độ xem gọn trên điện thoại. Mở máy tính để xếp ca nhanh hoặc xuất Excel.
        </span>
        <Button
          variant="outline"
          size="sm"
          className="h-7 shrink-0 px-2 text-[11px]"
          onClick={onSwitchToFullGrid}
        >
          <Monitor className="h-3 w-3" />
          <span>Bảng đầy đủ</span>
        </Button>
      </div>

      {/* Day Pills Selector */}
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {days.map((d) => (
          <button
            key={d.date}
            type="button"
            disabled={!d.inTargetYear}
            onClick={() => setSelectedDate(d.date)}
            className={cn(
              'flex min-w-[54px] flex-col items-center rounded-lg border px-2 py-1.5 text-center transition-colors cursor-pointer disabled:opacity-40',
              d.date === activeDay?.date
                ? 'border-emerald-600 bg-emerald-600 text-white shadow-2xs'
                : 'border-zinc-200 bg-white text-zinc-700'
            )}
          >
            <span className="text-[10px] font-semibold">
              {d.dayOfWeek === 7 ? 'CN' : `T${d.dayOfWeek + 1}`}
            </span>
            <span className="text-[11px] tabular-nums">{d.shortDate}</span>
          </button>
        ))}
      </div>

      {/* Department cards for selected day */}
      {departments.map((dept) => {
        let working = 0;
        let off = 0;
        let lunch = 0;
        let dinner = 0;

        for (const emp of dept.employees) {
          const entry = activeDay ? emp.days[activeDay.date] : undefined;
          if (!entry) continue;
          if (entry.isWorking) working += 1;
          else off += 1;
          if (entry.hasLunch) lunch += 1;
          if (entry.hasDinner) dinner += 1;
        }
        if (working + off > 0) {
          lunch += dept.extraLunchPerDay;
          dinner += dept.extraDinnerPerDay;
        }

        return (
          <div
            key={dept.id}
            className="rounded-lg border border-zinc-200 bg-white overflow-hidden shadow-2xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 bg-emerald-50/70 px-3 py-2">
              <div className="font-semibold text-xs text-emerald-950">
                {dept.code}{' '}
                <span className="font-normal text-zinc-600">({dept.employees.length} NV)</span>
              </div>
              <div className="flex items-center gap-2 text-[11px] tabular-nums">
                <span className="text-emerald-800 font-medium">Làm: {working}</span>
                <span className="text-orange-700 font-medium">Nghỉ: {off}</span>
                <span className="text-sky-800">Trưa/Tối: {lunch}/{dinner}</span>
              </div>
            </div>

            <div className="divide-y divide-zinc-100">
              {dept.employees.map((emp) => {
                const entry = activeDay ? emp.days[activeDay.date] : undefined;
                const pending = activeDay ? emp.pendingLeaves?.[activeDay.date] : undefined;
                const codeUpper = entry?.shiftCode.toUpperCase() ?? '';
                const offDesc = OFF_CODE_LABELS[codeUpper];

                return (
                  <div
                    key={emp.id}
                    className="flex items-start justify-between gap-2 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-zinc-950 truncate">{emp.fullName}</div>
                      <div className="text-[11px] text-zinc-500">{emp.position}</div>
                      {entry && !entry.isWorking && (
                        <div className="mt-0.5 text-[11px] text-orange-800">
                          {offDesc ? `${offDesc}` : 'Nghỉ'}
                          {entry.cellNote ? ` — Lý do: ${entry.cellNote}` : ''}
                        </div>
                      )}
                      {pending && (
                        <div className="mt-0.5 inline-flex items-center gap-1 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] text-amber-800 border border-amber-200">
                          <Clock className="h-2.5 w-2.5" />
                          <span>
                            {pending.status === 'PENDING_HR' ? 'Chờ HCNS' : 'Chờ TBP'}:{' '}
                            {pending.requestedShiftCode} — {pending.reason}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-col items-end gap-1 shrink-0">
                      {entry ? (
                        <span
                          className={cn(
                            'rounded border border-zinc-200 px-2 py-0.5 font-mono text-[11px] font-semibold',
                            getShiftCellTone(entry.shiftCode)
                          )}
                        >
                          {entry.shiftCode}
                        </span>
                      ) : (
                        <span className="text-[11px] text-zinc-300">Chưa xếp</span>
                      )}
                      {entry && (entry.hasLunch || entry.hasDinner) && (
                        <div className="flex gap-1 text-[10px] text-zinc-500">
                          {entry.hasLunch && <Badge tone="success">Trưa</Badge>}
                          {entry.hasDinner && <Badge tone="info">Tối</Badge>}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
