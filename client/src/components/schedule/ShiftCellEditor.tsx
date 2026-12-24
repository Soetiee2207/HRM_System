import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import type { ApprovedLeaveCell, DailyEntry, OvertimeCell, PendingLeaveCell, ShiftRule } from '@/types';
import { getShiftCellTone } from '@/lib/shiftFormula';
import { cn } from '@/lib/utils';

interface ShiftCellEditorProps {
  entry?: DailyEntry;
  pendingLeave?: PendingLeaveCell;
  approvedLeave?: ApprovedLeaveCell;
  overtimes?: OvertimeCell[];
  shiftRules: ShiftRule[];
  isAdmin: boolean;
  canEdit: boolean;
  inTargetYear: boolean;
  rowIndex: number;
  colIndex: number;
  onNavigate?: (dRow: number, dCol: number) => void;
  onSave: (payload: {
    shiftCode: string;
    manualMealOverride?: { hasLunch: boolean; hasDinner: boolean } | null;
    cellNote?: string | null;
  }) => void;
}

export const ShiftCellEditor = memo(function ShiftCellEditor({
  entry,
  pendingLeave,
  approvedLeave,
  overtimes,
  shiftRules,
  isAdmin,
  canEdit,
  inTargetYear,
  rowIndex,
  colIndex,
  onNavigate,
  onSave,
}: ShiftCellEditorProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(entry?.shiftCode ?? '');
  const [seedChar, setSeedChar] = useState<string | null>(null);
  const [showMealOverride, setShowMealOverride] = useState(false);
  const [customLunch, setCustomLunch] = useState(entry?.hasLunch ?? false);
  const [customDinner, setCustomDinner] = useState(entry?.hasDinner ?? false);
  const [noteDraft, setNoteDraft] = useState(entry?.cellNote ?? '');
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
      if (seedChar !== null) {
        setDraft(seedChar);
      } else {
        setDraft(isAdmin ? entry?.shiftCode ?? '' : '');
      }
      setCustomLunch(entry?.hasLunch ?? false);
      setCustomDinner(entry?.hasDinner ?? false);
      setNoteDraft(entry?.cellNote ?? '');
      setShowMealOverride(Boolean(isAdmin && entry?.isManualMealOverride));
      setTimeout(() => {
        if (!inputRef.current) return;
        inputRef.current.focus();
        if (seedChar !== null) {
          const len = inputRef.current.value.length;
          inputRef.current.setSelectionRange(len, len);
        } else if (isAdmin) {
          inputRef.current.select();
        }
      }, 0);
    } else {
      setSeedChar(null);
      setCoords((prev) => ({ ...prev, ready: false }));
    }
  }, [editing, entry, seedChar, isAdmin]);

  const allWorkRules = useMemo(() => shiftRules.filter((r) => r.countsAsWork), [shiftRules]);
  const allOffRules = useMemo(() => shiftRules.filter((r) => !r.countsAsWork), [shiftRules]);

  const filterTerm = draft.trim().toLowerCase();
  const visibleWorkRules = useMemo(() => {
    if (isAdmin || !filterTerm) return allWorkRules;
    return allWorkRules.filter(
      (r) =>
        r.shiftCode.toLowerCase().includes(filterTerm) ||
        (r.description ?? '').toLowerCase().includes(filterTerm)
    );
  }, [allWorkRules, filterTerm, isAdmin]);

  const visibleOffRules = useMemo(() => {
    if (isAdmin || !filterTerm) return allOffRules;
    return allOffRules.filter(
      (r) =>
        r.shiftCode.toLowerCase().includes(filterTerm) ||
        (r.description ?? '').toLowerCase().includes(filterTerm)
    );
  }, [allOffRules, filterTerm, isAdmin]);

  useLayoutEffect(() => {
    if (!editing || !triggerRef.current) return;

    const updatePosition = () => {
      if (!triggerRef.current) return;
      const rect = triggerRef.current.getBoundingClientRect();
      const popWidth = 288;
      const popHeight = popoverRef.current?.offsetHeight || 320;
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
  }, [editing, showMealOverride, visibleWorkRules.length, visibleOffRules.length]);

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

  const getOverridePayload = () => {
    if (!isAdmin) return undefined;
    if (showMealOverride) return { hasLunch: customLunch, hasDinner: customDinner };
    if (entry?.isManualMealOverride) return null;
    return undefined;
  };

  const commit = (
    codeValue: string,
    overrideMeals?: { hasLunch: boolean; hasDinner: boolean } | null,
    moveDir?: { dRow: number; dCol: number },
    explicitNote?: string | null
  ) => {
    setEditing(false);
    const cleaned = codeValue.trim();
    const resolvedNote =
      explicitNote !== undefined ? explicitNote : noteDraft.trim() || null;
    const prevNote = entry?.cellNote ?? null;
    const noteChanged = resolvedNote !== prevNote;
    const shouldSave =
      cleaned !== (entry?.shiftCode ?? '') ||
      overrideMeals !== undefined ||
      (Boolean(cleaned) && noteChanged);

    if (shouldSave) {
      onSave({
        shiftCode: cleaned,
        manualMealOverride: overrideMeals === undefined ? null : overrideMeals,
        ...(noteChanged || explicitNote !== undefined ? { cellNote: resolvedNote } : {}),
      });
    }

    if (moveDir && onNavigate) {
      setTimeout(() => onNavigate(moveDir.dRow, moveDir.dCol), 0);
    } else {
      setTimeout(() => triggerRef.current?.focus(), 0);
    }
  };

  // Khi không phải Admin, Enter trong ô tìm kiếm chỉ chọn nếu khớp chính xác hoặc còn duy nhất 1 kết quả
  const findStrictMatchForManager = (): ShiftRule | undefined => {
    const term = draft.trim().toUpperCase();
    if (!term) return undefined;
    const exact = shiftRules.find((r) => r.shiftCode.trim().toUpperCase() === term);
    if (exact) return exact;
    const combined = [...visibleWorkRules, ...visibleOffRules];
    if (combined.length === 1) return combined[0];
    return undefined;
  };

  const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (editing) return;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      onNavigate?.(0, 1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      onNavigate?.(0, -1);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      onNavigate?.(1, 0);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      onNavigate?.(-1, 0);
    } else if (e.key === 'Tab') {
      if (onNavigate) {
        e.preventDefault();
        onNavigate(0, e.shiftKey ? -1 : 1);
      }
    } else if (canEdit && (e.key === 'Delete' || e.key === 'Backspace')) {
      e.preventDefault();
      if (entry?.shiftCode) {
        onSave({ shiftCode: '', manualMealOverride: null });
      }
    } else if (canEdit && (e.key === 'Enter' || e.key === 'F2')) {
      e.preventDefault();
      setSeedChar(null);
      setEditing(true);
    } else if (
      canEdit &&
      e.key.length === 1 &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      e.key !== ' '
    ) {
      e.preventDefault();
      setSeedChar(e.key);
      setEditing(true);
    }
  };

  const effectiveApprovedLeave =
    approvedLeave &&
    entry &&
    !entry.isWorking &&
    entry.shiftCode.trim().toUpperCase() === approvedLeave.requestedShiftCode.trim().toUpperCase()
      ? approvedLeave
      : undefined;

  return (
    <div className="relative h-full w-full">
      <button
        ref={triggerRef}
        type="button"
        data-cell-coord={`${rowIndex}-${colIndex}`}
        onClick={() => canEdit && (setSeedChar(null), setEditing(true))}
        onKeyDown={handleTriggerKeyDown}
        title={
          pendingLeave
            ? `Chờ HCNS/Admin duyệt nghỉ: ${entry?.shiftCode || 'Trống'} → ${pendingLeave.requestedShiftCode}${pendingLeave.compOffHours ? ` (${pendingLeave.compOffHours}h · ${pendingLeave.compOffSession === 'MORNING' ? 'Buổi sáng' : pendingLeave.compOffSession === 'AFTERNOON' ? 'Buổi chiều' : 'Cả ngày'})` : ''} · Lý do: ${pendingLeave.reason}`
            : effectiveApprovedLeave
              ? `Đã được HCNS duyệt (${effectiveApprovedLeave.hrReviewedByName || 'HCNS'}): ${effectiveApprovedLeave.requestedShiftCode}${effectiveApprovedLeave.compOffHours ? ` (${effectiveApprovedLeave.compOffHours}h · ${effectiveApprovedLeave.compOffSession === 'MORNING' ? 'Buổi sáng' : effectiveApprovedLeave.compOffSession === 'AFTERNOON' ? 'Buổi chiều' : 'Cả ngày'})` : ''} · Lý do: ${effectiveApprovedLeave.reason}`
              : entry?.shiftCode
                ? `${entry.shiftCode} · ${entry.isWorking ? 'Đi làm' : 'Nghỉ'}${entry.hasLunch ? ' · Ăn trưa' : ''}${entry.hasDinner ? ' · Ăn tối' : ''}${entry.cellNote ? ` · Lý do: ${entry.cellNote}` : ''}`
                : canEdit
                  ? isAdmin
                    ? 'Bấm hoặc gõ mã ca (Enter/Tab chuyển ô)'
                    : 'Bấm để chọn mã ca/nghỉ chuẩn của bộ phận'
                  : 'Đã khóa chỉnh sửa'
        }
        className={cn(
          'relative flex h-full min-h-[34px] w-full items-center justify-center px-1 text-[12px] leading-tight transition-colors focus:outline-none focus:ring-2 focus:ring-inset focus:ring-emerald-600',
          pendingLeave
            ? 'pending-leave-glow bg-amber-50 text-amber-950 font-bold hover:bg-amber-100'
            : effectiveApprovedLeave
              ? 'bg-emerald-600 text-white font-bold ring-2 ring-inset ring-emerald-800 hover:bg-emerald-700'
              : getShiftCellTone(entry?.shiftCode ?? ''),
          canEdit
            ? 'cursor-pointer hover:ring-1 hover:ring-inset hover:ring-emerald-500'
            : 'cursor-default opacity-85'
        )}
      >
        <span className="truncate max-w-[82px]">
          {pendingLeave ? pendingLeave.requestedShiftCode : (entry?.shiftCode || '')}
        </span>
        {entry?.cellNote && (
          <span
            className="pointer-events-none absolute top-0.5 right-0.5 h-1.5 w-1.5 rounded-full bg-amber-500"
            title={`Ghi chú: ${entry.cellNote}`}
          />
        )}
        {pendingLeave ? (
          <span className="pointer-events-none absolute top-0.5 left-0.5 rounded bg-amber-600 px-1 text-[8px] font-bold leading-tight text-white shadow-2xs">
            Chờ duyệt
          </span>
        ) : effectiveApprovedLeave ? (
          <span className="pointer-events-none absolute top-0.5 left-0.5 rounded bg-emerald-900/75 px-1 text-[9px] font-semibold leading-tight text-white">
            ✓
          </span>
        ) : null}
        {overtimes && overtimes.length > 0 && (
          <span
            title={overtimes
              .map((o) => `Tăng ca ${o.startTime}-${o.endTime} (${o.hours}h): ${o.reason}`)
              .join(' | ')}
            className={cn(
              'pointer-events-none absolute bottom-0.5 left-0.5 rounded px-1 text-[9px] font-bold leading-tight',
              overtimes.some((o) => o.status === 'PENDING_HR')
                ? 'bg-amber-200 text-amber-950'
                : 'bg-violet-600 text-white'
            )}
          >
            +{overtimes.reduce((s, o) => s + o.hours, 0)}h
          </span>
        )}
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
            className="z-50 w-72 rounded-md border border-zinc-300 bg-white p-2.5 shadow-md"
          >
            {/* Header input: Admin nhập tự do + Lưu; Trưởng bộ phận chỉ dùng để lọc nhanh danh mục chuẩn */}
            <div className="flex gap-1.5">
              <input
                ref={inputRef}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (isAdmin) {
                      commit(draft, getOverridePayload(), { dRow: 0, dCol: 1 });
                    } else {
                      const matched = findStrictMatchForManager();
                      if (matched) {
                        commit(matched.shiftCode, null, { dRow: 0, dCol: 1 });
                      }
                    }
                  } else if (e.key === 'Tab') {
                    e.preventDefault();
                    if (isAdmin) {
                      commit(draft, getOverridePayload(), {
                        dRow: 0,
                        dCol: e.shiftKey ? -1 : 1,
                      });
                    } else {
                      const matched = findStrictMatchForManager();
                      if (matched) {
                        commit(matched.shiftCode, null, {
                          dRow: 0,
                          dCol: e.shiftKey ? -1 : 1,
                        });
                      } else {
                        setEditing(false);
                        onNavigate?.(0, e.shiftKey ? -1 : 1);
                      }
                    }
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setEditing(false);
                    setTimeout(() => triggerRef.current?.focus(), 0);
                  }
                }}
                placeholder={
                  isAdmin ? 'Nhập mã ca bất kỳ (HC, A, B...)' : 'Lọc nhanh mã ca / nghỉ bên dưới...'
                }
                className="h-7 flex-1 rounded border border-zinc-300 px-2 text-xs text-zinc-950 focus:border-emerald-600 focus:outline-none"
              />
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => commit(draft, getOverridePayload())}
                  className="h-7 rounded bg-emerald-600 px-2 text-[11px] font-medium text-white hover:bg-emerald-700 cursor-pointer"
                >
                  Lưu
                </button>
              )}
            </div>

            {!isAdmin && (
              <div className="mt-1 text-[10px] text-zinc-500">
                Chỉ được chọn ký hiệu chuẩn trong danh mục bên dưới.
              </div>
            )}

            <div className="mt-2 max-h-52 space-y-2 overflow-y-auto pr-0.5">
              {visibleWorkRules.length > 0 && (
                <div>
                  <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                    Ca đi làm của bộ phận ({visibleWorkRules.length})
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {visibleWorkRules.map((r) => (
                      <button
                        key={r.shiftCode}
                        type="button"
                        onClick={() => commit(r.shiftCode, null)}
                        className={cn(
                          'rounded border border-zinc-200 px-1.5 py-0.5 text-[11px] hover:border-zinc-900 cursor-pointer',
                          entry?.shiftCode === r.shiftCode && 'ring-1 ring-zinc-950 border-zinc-950',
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

              {visibleOffRules.length > 0 && (
                <div>
                  <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                    Nghỉ / Phép ({visibleOffRules.length})
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {visibleOffRules.map((r) => (
                      <button
                        key={r.shiftCode}
                        type="button"
                        onClick={() => commit(r.shiftCode, null)}
                        className={cn(
                          'rounded border border-zinc-200 px-1.5 py-0.5 text-[11px] hover:border-zinc-900 cursor-pointer',
                          entry?.shiftCode === r.shiftCode && 'ring-1 ring-zinc-950 border-zinc-950',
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

              {visibleWorkRules.length === 0 && visibleOffRules.length === 0 && (
                <div className="py-2 text-center text-[11px] text-zinc-400">
                  Không tìm thấy ký hiệu phù hợp trong danh mục bộ phận.
                </div>
              )}
            </div>

            {/* Chỉ Admin mới được tùy chỉnh ngoại lệ suất ăn */}
            {isAdmin && (
              <div className="mt-2 border-t border-zinc-100 pt-2">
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
            )}

            {/* Ghi chú ô ca */}
            <div className="mt-2 border-t border-zinc-100 pt-2 space-y-1.5">
              <div className="flex items-center justify-between text-[10px] font-medium text-zinc-500">
                <span>Ghi chú ô ca</span>
                {entry?.shiftCode && noteDraft.trim() !== (entry.cellNote ?? '') && (
                  <button
                    type="button"
                    onClick={() => commit(entry.shiftCode, undefined, undefined, noteDraft.trim() || null)}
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
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && entry?.shiftCode) {
                      e.preventDefault();
                      commit(entry.shiftCode, undefined, undefined, noteDraft.trim() || null);
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      setEditing(false);
                      setTimeout(() => triggerRef.current?.focus(), 0);
                    }
                  }}
                  placeholder="Nhập ghi chú (tùy chọn)..."
                  className={cn(
                    'h-7 w-full rounded border border-zinc-200 px-2 text-[11px] text-zinc-900 focus:border-emerald-600 focus:outline-none',
                    noteDraft.trim().length > 0 && 'pr-6'
                  )}
                />
                {noteDraft.trim().length > 0 && (
                  <button
                    type="button"
                    title="Xóa ghi chú"
                    aria-label="Xóa ghi chú"
                    onClick={() => {
                      setNoteDraft('');
                      if (entry?.shiftCode && entry.cellNote) {
                        commit(entry.shiftCode, undefined, undefined, null);
                      }
                    }}
                    className="absolute right-1.5 inline-flex h-4 w-4 items-center justify-center rounded-full text-zinc-400 hover:bg-rose-100 hover:text-rose-700 cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>

            <div className="mt-2 flex items-center justify-between border-t border-zinc-100 pt-1.5">
              <button
                type="button"
                onClick={() => commit('', null)}
                className="text-[11px] text-red-600 hover:underline cursor-pointer"
              >
                Xóa ô
              </button>
              <span className="text-[10px] text-zinc-400">
                {isAdmin ? 'Tab/Enter chuyển ô · Esc đóng' : 'Bấm chọn ký hiệu · Esc đóng'}
              </span>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
});
