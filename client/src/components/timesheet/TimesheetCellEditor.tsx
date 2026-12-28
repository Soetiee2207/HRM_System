import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import type { TimesheetCellData } from '@/types';
import { TIMESHEET_O_OPTIONS, getTimesheetCellTone } from '@/lib/timesheetFormula';
import { cn } from '@/lib/utils';

interface TimesheetCellEditorProps {
  cell?: TimesheetCellData;
  isSunday: boolean;
  isMismatchRow: boolean;
  canEdit: boolean;
  rowIndex: number;
  colIndex: number;
  onNavigate?: (dRow: number, dCol: number) => void;
  onSave: (payload: {
    symbol: string;
    sourceCode?: string | null;
    note?: string | null;
    resetToSchedule?: boolean;
  }) => void;
}

export const TimesheetCellEditor = memo(function TimesheetCellEditor({
  cell,
  isSunday,
  isMismatchRow,
  canEdit,
  rowIndex,
  colIndex,
  onNavigate,
  onSave,
}: TimesheetCellEditorProps) {
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState(cell?.note ?? '');
  const [coords, setCoords] = useState<{ top: number; left: number; ready: boolean }>({
    top: 0,
    left: 0,
    ready: false,
  });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setNote(cell?.note ?? '');
  }, [cell?.note]);

  useLayoutEffect(() => {
    if (!editing || !triggerRef.current || !popoverRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const popRect = popoverRef.current.getBoundingClientRect();
    const margin = 8;

    let top = rect.bottom + 4;
    if (top + popRect.height > window.innerHeight - margin) {
      const aboveTop = rect.top - popRect.height - 4;
      top = aboveTop >= margin ? aboveTop : Math.max(margin, window.innerHeight - popRect.height - margin);
    }

    let left = rect.left;
    if (left + popRect.width > window.innerWidth - margin) {
      left = Math.max(margin, rect.right - popRect.width);
    }

    setCoords({ top, left, ready: true });
  }, [editing]);

  useEffect(() => {
    if (!editing) return;
    const handlePointer = (e: MouseEvent) => {
      if (
        popoverRef.current?.contains(e.target as Node) ||
        triggerRef.current?.contains(e.target as Node)
      ) {
        return;
      }
      setEditing(false);
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setEditing(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handlePointer);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handlePointer);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [editing]);

  const commit = (
    symbol: string,
    sourceCode?: string | null,
    resetToSchedule = false
  ) => {
    setEditing(false);
    onSave({
      symbol,
      sourceCode: sourceCode ?? null,
      note: note.trim() || null,
      resetToSchedule,
    });
    triggerRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      onNavigate?.(0, 1);
      return;
    }
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      onNavigate?.(0, -1);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      onNavigate?.(1, 0);
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      onNavigate?.(-1, 0);
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      onNavigate?.(0, e.shiftKey ? -1 : 1);
      return;
    }
    if (!canEdit) return;

    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setEditing(true);
      return;
    }
    if (e.key === '+') {
      e.preventDefault();
      commit('+', '+');
      onNavigate?.(0, 1);
      return;
    }
    if (e.key === '0' || e.key.toLowerCase() === 'o') {
      e.preventDefault();
      commit('O', 'NT');
      onNavigate?.(0, 1);
      return;
    }
    if (e.key.toLowerCase() === 'p') {
      e.preventDefault();
      commit('P', 'NP');
      onNavigate?.(0, 1);
      return;
    }
  };

  const tooltip = cell?.symbol
    ? [
        `Ký hiệu: ${cell.symbol}`,
        cell.sourceCode ? `Mã gốc: ${cell.sourceCode}` : null,
        cell.scheduleCode ? `Lịch ca: ${cell.scheduleCode}` : null,
        cell.isManualOverride ? 'HCNS chỉnh tay' : 'Đồng bộ từ Lịch ca',
        cell.note ? `Ghi chú: ${cell.note}` : null,
      ]
        .filter(Boolean)
        .join(' · ')
    : canEdit
      ? 'Bấm để chấm công (+ / O / P / 1/2...)'
      : 'Kỳ đã chốt sổ';

  return (
    <div className="relative h-full w-full">
      <button
        ref={triggerRef}
        type="button"
        data-ts-coord={`${rowIndex}-${colIndex}`}
        onClick={() => canEdit && setEditing(true)}
        onKeyDown={handleKeyDown}
        title={tooltip}
        className={cn(
          'relative flex h-[32px] w-full items-center justify-center px-0.5 text-[11px] leading-none transition-colors focus:outline-none focus:ring-2 focus:ring-inset focus:ring-emerald-600',
          getTimesheetCellTone(cell?.symbol ?? '', isSunday, isMismatchRow, cell?.sourceCode),
          canEdit
            ? 'cursor-pointer hover:ring-1 hover:ring-inset hover:ring-emerald-500'
            : 'cursor-default'
        )}
      >
        <span className="truncate">{cell?.symbol || ''}</span>
        {cell?.isManualOverride && (
          <span
            className="pointer-events-none absolute top-0.5 right-0.5 h-1.5 w-1.5 rounded-full bg-violet-600"
            title="HCNS đã chỉnh tay"
          />
        )}
        {cell?.note && (
          <span
            className="pointer-events-none absolute bottom-0.5 right-0.5 h-1.5 w-1.5 rounded-full bg-amber-500"
            title={`Ghi chú: ${cell.note}`}
          />
        )}
      </button>

      {editing &&
        createPortal(
          <div
            ref={popoverRef}
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              visibility: coords.ready ? 'visible' : 'hidden',
            }}
            className="z-50 w-72 rounded-lg border border-zinc-200 bg-white p-3 shadow-lg space-y-2.5"
          >
            <div className="flex items-center justify-between text-[11px] text-zinc-500">
              <span>Chọn ký hiệu chấm công</span>
              {cell?.scheduleCode && (
                <span className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-zinc-700">
                  Lịch ca: {cell.scheduleCode}
                </span>
              )}
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              <button
                type="button"
                onClick={() => commit('+', '+')}
                className="rounded border border-zinc-300 bg-white py-1.5 text-xs font-bold text-slate-900 hover:bg-zinc-100 cursor-pointer"
              >
                + (1.0)
              </button>
              <button
                type="button"
                onClick={() => commit('1/2', '1/2')}
                className="rounded border border-zinc-300 bg-white py-1.5 text-xs font-bold text-slate-900 hover:bg-zinc-100 cursor-pointer"
              >
                1/2
              </button>
              <button
                type="button"
                onClick={() => commit('P', 'NP')}
                className="rounded border border-green-700 bg-green-600 py-1.5 text-xs font-bold text-white hover:bg-green-700 cursor-pointer"
              >
                P (Phép)
              </button>
              <button
                type="button"
                onClick={() => commit('1/2P', '1/2P')}
                className="rounded border border-green-600 bg-green-500 py-1.5 text-xs font-bold text-white hover:bg-green-600 cursor-pointer"
              >
                1/2P
              </button>
            </div>

            <div>
              <div className="mb-1 text-[10px] font-semibold uppercase text-slate-500">
                Không tính công — Chữ O
              </div>
              <div className="grid grid-cols-3 gap-1">
                {TIMESHEET_O_OPTIONS.map((opt) => (
                  <button
                    key={opt.sourceCode}
                    type="button"
                    title={opt.desc}
                    onClick={() => commit('O', opt.sourceCode)}
                    className={cn(
                      'rounded border px-1.5 py-1 text-[11px] font-semibold cursor-pointer',
                      opt.sourceCode === 'NT'
                        ? 'border-green-700 bg-green-600 text-white hover:bg-green-700'
                        : 'border-rose-300 bg-rose-100 text-rose-900 hover:bg-rose-200'
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-4 gap-1">
              {[
                { s: 'L', src: 'NL', desc: 'Nghỉ lễ', cls: 'border-sky-300 bg-sky-200 text-sky-950 hover:bg-sky-300' },
                { s: 'BL', src: 'NBL', desc: 'Bù lễ', cls: 'border-sky-300 bg-sky-200 text-sky-950 hover:bg-sky-300' },
                { s: 'BT', src: 'NBT', desc: 'Bù tuần', cls: 'border-amber-300 bg-amber-200 text-amber-950 hover:bg-amber-300' },
                { s: 'NBG', src: 'NBG', desc: 'Nghỉ bù giờ (tính 1.0 công)', cls: 'border-amber-300 bg-amber-200 text-amber-950 hover:bg-amber-300' },
              ].map((b) => (
                <button
                  key={b.s}
                  type="button"
                  title={b.desc}
                  onClick={() => commit(b.s, b.src)}
                  className={cn('rounded border py-1 text-[11px] font-semibold cursor-pointer', b.cls)}
                >
                  {b.s}
                </button>
              ))}
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10px] font-medium text-zinc-500">
                <span>Ghi chú ô công</span>
                {cell?.symbol && note.trim() !== (cell.note ?? '') && (
                  <button
                    type="button"
                    onClick={() => commit(cell.symbol, cell.sourceCode ?? null, false)}
                    className="font-semibold text-emerald-700 hover:underline cursor-pointer"
                  >
                    Lưu ghi chú
                  </button>
                )}
              </div>
              <div className="relative flex items-center">
                <input
                  type="text"
                  maxLength={255}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && cell?.symbol) {
                      e.preventDefault();
                      commit(cell.symbol, cell.sourceCode ?? null, false);
                    }
                  }}
                  placeholder="Ghi chú HCNS (tùy chọn)..."
                  className={cn(
                    'w-full rounded border border-zinc-200 px-2 py-1 text-[11px] text-zinc-900 focus:border-emerald-600 focus:outline-none',
                    note.trim().length > 0 && 'pr-6'
                  )}
                />
                {note.trim().length > 0 && (
                  <button
                    type="button"
                    title="Xóa ghi chú"
                    aria-label="Xóa ghi chú"
                    onClick={() => {
                      setNote('');
                      if (cell?.symbol && cell.note) {
                        setEditing(false);
                        onSave({
                          symbol: cell.symbol,
                          sourceCode: cell.sourceCode ?? null,
                          note: null,
                          resetToSchedule: false,
                        });
                        triggerRef.current?.focus();
                      }
                    }}
                    className="absolute right-1.5 inline-flex h-4 w-4 items-center justify-center rounded-full text-zinc-400 hover:bg-rose-100 hover:text-rose-700 cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => commit('', null, true)}
                className="text-[11px] font-medium text-emerald-700 hover:underline cursor-pointer"
              >
                Khôi phục theo Lịch ca
              </button>
              <button
                type="button"
                onClick={() => commit('', null, false)}
                className="text-[11px] font-medium text-rose-600 hover:underline cursor-pointer"
              >
                Xóa trống
              </button>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
});
