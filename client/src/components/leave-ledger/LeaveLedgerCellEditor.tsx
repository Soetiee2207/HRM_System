import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { getShiftCellTone, isOffShiftCodeClient } from '@/lib/shiftFormula';
import { cn } from '@/lib/utils';

interface LeaveLedgerCellEditorProps {
  entry?: { shiftCode: string; note: string | null };
  canEdit: boolean;
  rowIndex: number;
  colIndex: number;
  onNavigate?: (dRow: number, dCol: number) => void;
  onSave: (payload: { shiftCode: string; cellNote?: string | null }) => void;
}

const ANNUAL_LEAVE_CODES = [
  { code: 'NP', label: 'NP', desc: 'Nghỉ phép năm (1.0 ngày)' },
  { code: '1/2P', label: '1/2P', desc: 'Nghỉ nửa ngày phép (0.5 ngày)' },
];

const HOLIDAY_COMP_CODES = [
  { code: 'NL', desc: 'Nghỉ lễ' },
  { code: 'NBL', desc: 'Nghỉ bù lễ' },
  { code: 'NT', desc: 'Nghỉ tuần' },
  { code: 'NBT', desc: 'Nghỉ bù tuần' },
  { code: 'NBG', desc: 'Nghỉ bù giờ' },
];

const OTHER_OFF_CODES = [
  { code: 'NỐ', desc: 'Nghỉ ốm' },
  { code: 'NCỐ', desc: 'Nghỉ con ốm' },
  { code: 'NBH', desc: 'Nghỉ bảo hiểm' },
  { code: 'NTS', desc: 'Nghỉ thai sản' },
  { code: 'NKL', desc: 'Nghỉ không lương' },
];

export const LeaveLedgerCellEditor = memo(function LeaveLedgerCellEditor({
  entry,
  canEdit,
  rowIndex,
  colIndex,
  onNavigate,
  onSave,
}: LeaveLedgerCellEditorProps) {
  const [editing, setEditing] = useState(false);
  const [noteDraft, setNoteDraft] = useState(entry?.note ?? '');
  const [coords, setCoords] = useState<{ top: number; left: number; ready: boolean }>({
    top: 0,
    left: 0,
    ready: false,
  });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setNoteDraft(entry?.note ?? '');
  }, [entry?.note]);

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

  const commit = (shiftCode: string, explicitNote?: string | null) => {
    setEditing(false);
    const cleaned = shiftCode.trim();
    const resolvedNote =
      explicitNote !== undefined ? explicitNote : noteDraft.trim() || null;
    onSave({
      shiftCode: cleaned,
      ...(cleaned ? { cellNote: resolvedNote } : {}),
    });
    setTimeout(() => triggerRef.current?.focus(), 0);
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
    if ((e.key === 'Delete' || e.key === 'Backspace') && entry?.shiftCode) {
      e.preventDefault();
      commit('');
    }
  };

  const showOff = entry && isOffShiftCodeClient(entry.shiftCode);
  const tooltip = entry
    ? `${entry.shiftCode}${entry.note ? ` · Ghi chú: ${entry.note}` : ''}`
    : canEdit
      ? 'Bấm để chọn mã nghỉ hoặc thêm ghi chú'
      : '';

  return (
    <div className="relative h-full w-full">
      <button
        ref={triggerRef}
        type="button"
        data-ll-coord={`${rowIndex}-${colIndex}`}
        onClick={() => canEdit && setEditing(true)}
        onKeyDown={handleKeyDown}
        title={tooltip}
        className={cn(
          'relative flex h-[32px] w-full items-center justify-center px-0.5 text-[10px] leading-none tabular-nums transition-colors focus:outline-none focus:ring-2 focus:ring-inset focus:ring-emerald-600',
          showOff ? getShiftCellTone(entry.shiftCode) : 'bg-white text-zinc-300',
          canEdit
            ? 'cursor-pointer hover:ring-1 hover:ring-inset hover:ring-emerald-500'
            : 'cursor-default'
        )}
      >
        <span className="truncate">{showOff ? entry.shiftCode : entry ? '·' : ''}</span>
        {entry?.note && (
          <span
            className="pointer-events-none absolute top-0.5 right-0.5 h-1.5 w-1.5 rounded-full bg-amber-500"
            title={`Ghi chú: ${entry.note}`}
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
              <span>Chọn mã nghỉ phép năm</span>
              {entry?.shiftCode && (
                <span className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-zinc-700">
                  Hiện tại: {entry.shiftCode}
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {ANNUAL_LEAVE_CODES.map((item) => (
                <button
                  key={item.code}
                  type="button"
                  title={item.desc}
                  onClick={() => commit(item.code)}
                  className={cn(
                    'rounded border border-green-700 bg-green-600 py-1.5 text-xs font-bold text-white hover:bg-green-700 cursor-pointer',
                    entry?.shiftCode === item.code && 'ring-2 ring-zinc-900'
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div>
              <div className="mb-1 text-[10px] font-semibold uppercase text-slate-500">
                Nghỉ lễ &amp; Nghỉ bù
              </div>
              <div className="grid grid-cols-5 gap-1">
                {HOLIDAY_COMP_CODES.map((item) => (
                  <button
                    key={item.code}
                    type="button"
                    title={item.desc}
                    onClick={() => commit(item.code)}
                    className={cn(
                      'rounded border border-zinc-200 py-1 text-[10px] font-semibold hover:border-emerald-500 cursor-pointer',
                      getShiftCellTone(item.code),
                      entry?.shiftCode === item.code && 'ring-1 ring-emerald-600'
                    )}
                  >
                    {item.code}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="mb-1 text-[10px] font-semibold uppercase text-slate-500">
                Chế độ &amp; Khác
              </div>
              <div className="grid grid-cols-5 gap-1">
                {OTHER_OFF_CODES.map((item) => (
                  <button
                    key={item.code}
                    type="button"
                    title={item.desc}
                    onClick={() => commit(item.code)}
                    className={cn(
                      'rounded border border-zinc-200 py-1 text-[10px] font-semibold hover:border-emerald-500 cursor-pointer',
                      getShiftCellTone(item.code),
                      entry?.shiftCode === item.code && 'ring-1 ring-emerald-600'
                    )}
                  >
                    {item.code}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1 border-t border-zinc-100 pt-2">
              <div className="flex items-center justify-between text-[10px] font-medium text-zinc-500">
                <span>Ghi chú ô</span>
                {entry?.shiftCode && noteDraft.trim() !== (entry.note ?? '') && (
                  <button
                    type="button"
                    onClick={() => commit(entry.shiftCode, noteDraft.trim() || null)}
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
                      commit(entry.shiftCode, noteDraft.trim() || null);
                    }
                  }}
                  placeholder="Nhập ghi chú (tùy chọn)..."
                  className={cn(
                    'w-full rounded border border-zinc-200 px-2 py-1 text-[11px] text-zinc-900 focus:border-emerald-600 focus:outline-none',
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
                      if (entry?.shiftCode && entry.note) {
                        commit(entry.shiftCode, null);
                      }
                    }}
                    className="absolute right-1.5 inline-flex h-4 w-4 items-center justify-center rounded-full text-zinc-400 hover:bg-rose-100 hover:text-rose-700 cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
              {!entry?.shiftCode && noteDraft.trim().length > 0 && (
                <div className="text-[10px] text-amber-700">
                  Chọn mã nghỉ bên trên để lưu kèm ghi chú.
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => commit('')}
                className="text-[11px] font-medium text-rose-600 hover:underline cursor-pointer"
              >
                Xóa ô
              </button>
              <span className="text-[10px] text-zinc-400">Esc đóng</span>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
});
