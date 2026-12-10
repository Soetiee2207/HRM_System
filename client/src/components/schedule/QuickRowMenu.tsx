import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MoreHorizontal } from 'lucide-react';
import type { ShiftRule } from '@/types';

interface QuickRowMenuProps {
  employeeName: string;
  shiftRules: ShiftRule[];
  weekNumber: number;
  onFillPattern: (workShiftCode: string) => void;
  onCopyPrevWeek: () => void;
  onClearRow: () => void;
}

export function QuickRowMenu({
  employeeName,
  shiftRules,
  weekNumber,
  onFillPattern,
  onCopyPrevWeek,
  onClearRow,
}: QuickRowMenuProps) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState({ top: 0, left: 0, ready: false });
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open || !btnRef.current) return;
    const rect = btnRef.current.getBoundingClientRect();
    const menuW = 224;
    const menuH = menuRef.current?.offsetHeight || 210;
    const openUp = window.innerHeight - rect.bottom < menuH + 8 && rect.top > menuH + 8;
    const top = openUp
      ? Math.max(8, rect.top - menuH - 4)
      : Math.min(rect.bottom + 4, window.innerHeight - menuH - 8);
    const left = Math.min(Math.max(8, rect.left), window.innerWidth - menuW - 8);
    setCoords({ top, left, ready: true });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (btnRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onScroll = () => setOpen(false);
    document.addEventListener('mousedown', onDown);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open]);

  const topWorkCodes = Array.from(
    new Set(
      shiftRules
        .filter((r) => r.countsAsWork)
        .map((r) => r.shiftCode)
        .slice(0, 4)
    )
  );
  if (topWorkCodes.length === 0) topWorkCodes.push('HC');

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        title={`Thao tác nhanh hàng: ${employeeName}`}
        className="ml-1.5 rounded p-0.5 text-zinc-400 opacity-0 transition-opacity group-hover/row:opacity-100 hover:bg-zinc-200/70 hover:text-zinc-900 focus:opacity-100 cursor-pointer print:hidden"
      >
        <MoreHorizontal className="h-3.5 w-3.5" />
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              visibility: coords.ready ? 'visible' : 'hidden',
            }}
            className="z-50 w-56 rounded-md border border-zinc-200 bg-white p-1.5 text-xs shadow-md"
          >
            <div className="border-b border-zinc-100 px-2 py-1 text-[11px] font-semibold text-zinc-900 truncate">
              {employeeName}
            </div>

            <div className="px-2 pt-1.5 pb-1 text-[10px] font-medium uppercase tracking-wide text-zinc-400">
              Điền nhanh T2–T7 · CN NT
            </div>
            <div className="flex flex-wrap gap-1 px-2 pb-1.5">
              {topWorkCodes.map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onFillPattern(code);
                  }}
                  className="rounded border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[11px] font-medium text-zinc-800 hover:border-zinc-900 hover:bg-zinc-100 cursor-pointer"
                >
                  Ca {code}
                </button>
              ))}
            </div>

            {weekNumber > 1 && (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onCopyPrevWeek();
                }}
                className="flex w-full items-center rounded px-2 py-1.5 text-left text-zinc-700 hover:bg-zinc-100 cursor-pointer"
              >
                Copy tuần trước cho NV này
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onClearRow();
              }}
              className="flex w-full items-center rounded px-2 py-1.5 text-left text-red-600 hover:bg-red-50 cursor-pointer"
            >
              Xóa lịch tuần của NV này
            </button>
          </div>,
          document.body
        )}
    </>
  );
}
