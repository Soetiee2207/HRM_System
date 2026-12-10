import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { DailyEntry, ShiftRule } from '@/types';
import { getShiftCellTone } from '@/lib/shiftFormula';
import { cn } from '@/lib/utils';

interface ShiftCellEditorProps {
  entry?: DailyEntry;
  shiftRules: ShiftRule[];
  canEdit: boolean;
  inTargetYear: boolean;
  onSave: (payload: {
    shiftCode: string;
    manualMealOverride?: { hasLunch: boolean; hasDinner: boolean } | null;
  }) => void;
}

export function ShiftCellEditor({
  entry,
  shiftRules,
  canEdit,
  inTargetYear,
  onSave,
}: ShiftCellEditorProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(entry?.shiftCode ?? '');
  const [showMealOverride, setShowMealOverride] = useState(false);
  const [customLunch, setCustomLunch] = useState(entry?.hasLunch ?? false);
  const [customDinner, setCustomDinner] = useState(entry?.hasDinner ?? false);
  const [coords, setCoords] = useState<{ top: number; left: number; ready: boolean }>({
    top: 0,
    left: 0,
    ready: false,
  });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing) {
      setDraft(entry?.shiftCode ?? '');
      setCustomLunch(entry?.hasLunch ?? false);
      setCustomDinner(entry?.hasDinner ?? false);
      setShowMealOverride(Boolean(entry?.isManualMealOverride));
      setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 0);
    } else {
      setCoords((prev) => ({ ...prev, ready: false }));
    }
  }, [editing, entry]);

  useLayoutEffect(() => {
    if (!editing || !triggerRef.current) return;

    const updatePosition = () => {
      if (!triggerRef.current) return;
      const rect = triggerRef.current.getBoundingClientRect();
      const popWidth = 256;
      const popHeight = popoverRef.current?.offsetHeight || 290;
      const margin = 8;

      const spaceBelow = window.innerHeight - rect.bottom;
      const openUpward = spaceBelow < popHeight + margin && rect.top > popHeight + margin;

      const top = openUpward
        ? Math.max(margin, rect.top - popHeight - 4)
        : Math.min(rect.bottom + 4, window.innerHeight - popHeight - margin);

      const left = Math.min(Math.max(margin, rect.left), window.innerWidth - popWidth - margin);

      setCoords({ top, left, ready: true });
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    return () => window.removeEventListener('resize', updatePosition);
  }, [editing, showMealOverride, shiftRules.length]);

  useEffect(() => {
    if (!editing) return;
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current &&
        !triggerRef.current.contains(target) &&
        popoverRef.current &&
        !popoverRef.current.contains(target)
      ) {
        setEditing(false);
      }
    };
    const onScroll = (e: Event) => {
      if (popoverRef.current && popoverRef.current.contains(e.target as Node)) return;
      setEditing(false);
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [editing]);

  if (!inTargetYear) {
    return (
      <div className="flex h-full min-h-[34px] w-full items-center justify-center bg-zinc-50 text-[11px] text-zinc-300 select-none">
        —
      </div>
    );
  }

  const commit = (codeValue: string, overrideMeals?: { hasLunch: boolean; hasDinner: boolean } | null) => {
    setEditing(false);
    const cleaned = codeValue.trim();
    if (cleaned === (entry?.shiftCode ?? '') && overrideMeals === undefined) {
      return;
    }
    onSave({
      shiftCode: cleaned,
      manualMealOverride: overrideMeals === undefined ? null : overrideMeals,
    });
  };

  const workRules = shiftRules.filter((r) => r.countsAsWork).slice(0, 14);
  const offRules = shiftRules.filter((r) => !r.countsAsWork).slice(0, 10);

  return (
    <div className="relative h-full w-full">
      <button
        ref={triggerRef}
        type="button"
        disabled={!canEdit}
        onClick={() => canEdit && setEditing(true)}
        title={
          entry?.shiftCode
            ? `${entry.shiftCode} · ${entry.isWorking ? 'Đi làm' : 'Nghỉ'}${entry.hasLunch ? ' · Ăn trưa' : ''}${entry.hasDinner ? ' · Ăn tối' : ''}`
            : canEdit
              ? 'Bấm để nhập mã ca'
              : 'Tuần đã khóa'
        }
        className={cn(
          'relative flex h-full min-h-[34px] w-full items-center justify-center px-1 text-[12px] leading-tight transition-colors',
          getShiftCellTone(entry?.shiftCode ?? ''),
          canEdit
            ? 'cursor-pointer hover:ring-1 hover:ring-inset hover:ring-zinc-400'
            : 'cursor-default opacity-85'
        )}
      >
        <span className="truncate max-w-[82px]">{entry?.shiftCode || ''}</span>
        {(entry?.hasLunch || entry?.hasDinner) && (
          <span className="pointer-events-none absolute right-0.5 bottom-0.5 flex gap-0.5">
            {entry.hasLunch && (
              <span
                className={cn(
                  'h-1.5 w-1.5 rounded-full',
                  entry.isManualMealOverride ? 'bg-emerald-700' : 'bg-emerald-500/80'
                )}
              />
            )}
            {entry.hasDinner && (
              <span
                className={cn(
                  'h-1.5 w-1.5 rounded-full',
                  entry.isManualMealOverride ? 'bg-blue-700' : 'bg-blue-500/80'
                )}
              />
            )}
          </span>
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
            className="z-50 w-64 rounded-md border border-zinc-300 bg-white p-2.5 shadow-md"
          >
            <div className="flex gap-1.5">
              <input
                ref={inputRef}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commit(
                      draft,
                      showMealOverride ? { hasLunch: customLunch, hasDinner: customDinner } : null
                    );
                  } else if (e.key === 'Escape') {
                    setEditing(false);
                  }
                }}
                placeholder="Nhập mã ca (HC, A, B, NT...)"
                className="h-7 flex-1 rounded border border-zinc-300 px-2 text-xs text-zinc-950 focus:border-zinc-950 focus:outline-none"
              />
              <button
                type="button"
                onClick={() =>
                  commit(
                    draft,
                    showMealOverride ? { hasLunch: customLunch, hasDinner: customDinner } : null
                  )
                }
                className="h-7 rounded bg-zinc-950 px-2 text-[11px] font-medium text-white hover:bg-zinc-800 cursor-pointer"
              >
                Lưu
              </button>
            </div>

            {workRules.length > 0 && (
              <div className="mt-2">
                <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                  Ca đi làm của bộ phận
                </div>
                <div className="flex flex-wrap gap-1">
                  {workRules.map((r) => (
                    <button
                      key={r.shiftCode}
                      type="button"
                      onClick={() => commit(r.shiftCode, null)}
                      className={cn(
                        'rounded border border-zinc-200 px-1.5 py-0.5 text-[11px] hover:border-zinc-900 cursor-pointer',
                        getShiftCellTone(r.shiftCode)
                      )}
                      title={r.description || r.shiftCode}
                    >
                      {r.shiftCode}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {offRules.length > 0 && (
              <div className="mt-2">
                <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                  Nghỉ / Phép
                </div>
                <div className="flex flex-wrap gap-1">
                  {offRules.map((r) => (
                    <button
                      key={r.shiftCode}
                      type="button"
                      onClick={() => commit(r.shiftCode, null)}
                      className={cn(
                        'rounded border border-zinc-200 px-1.5 py-0.5 text-[11px] hover:border-zinc-900 cursor-pointer',
                        getShiftCellTone(r.shiftCode)
                      )}
                      title={r.description || r.shiftCode}
                    >
                      {r.shiftCode}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-2.5 border-t border-zinc-100 pt-2">
              <label className="flex items-center gap-1.5 text-[11px] text-zinc-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showMealOverride}
                  onChange={(e) => setShowMealOverride(e.target.checked)}
                  className="rounded border-zinc-300"
                />
                <span>Tùy chỉnh suất ăn ngoại lệ ngày này</span>
              </label>
              {showMealOverride && (
                <div className="mt-1.5 flex items-center gap-3 pl-4">
                  <label className="flex items-center gap-1 text-[11px] text-zinc-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={customLunch}
                      onChange={(e) => setCustomLunch(e.target.checked)}
                    />
                    <span>Bữa trưa</span>
                  </label>
                  <label className="flex items-center gap-1 text-[11px] text-zinc-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={customDinner}
                      onChange={(e) => setCustomDinner(e.target.checked)}
                    />
                    <span>Bữa tối</span>
                  </label>
                </div>
              )}
            </div>

            <div className="mt-2 flex items-center justify-between border-t border-zinc-100 pt-1.5">
              <button
                type="button"
                onClick={() => commit('', null)}
                className="text-[11px] text-red-600 hover:underline cursor-pointer"
              >
                Xóa ô
              </button>
              <span className="text-[10px] text-zinc-400">Enter để lưu · Esc đóng</span>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
