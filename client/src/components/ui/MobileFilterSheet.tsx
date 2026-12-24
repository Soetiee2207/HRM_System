import React, { useState } from 'react';
import { SlidersHorizontal, X } from 'lucide-react';
import { cn } from '@/lib/utils';

interface MobileFilterSheetProps {
  activeCount?: number;
  title?: string;
  children: React.ReactNode;
  onReset?: () => void;
  className?: string;
}

/**
 * Compact mobile-only filter button that opens a smooth bottom sheet.
 * Keeps headers single-row on phones while preserving all filters cleanly.
 */
export function MobileFilterSheet({
  activeCount = 0,
  title = 'Bộ lọc',
  children,
  onReset,
  className,
}: MobileFilterSheetProps) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 text-xs font-semibold text-zinc-800 shadow-2xs active:bg-zinc-50 md:hidden',
          activeCount > 0 && 'border-emerald-500 bg-emerald-50 text-emerald-800',
          className
        )}
      >
        <SlidersHorizontal className="h-3.5 w-3.5" />
        <span>Lọc</span>
        {activeCount > 0 && (
          <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-emerald-600 px-1 text-[10px] font-bold text-white">
            {activeCount}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-end md:hidden">
          <div
            className="absolute inset-0 bg-zinc-950/45 backdrop-blur-[1px]"
            onClick={() => setOpen(false)}
          />
          <div className="relative flex max-h-[85dvh] w-full flex-col rounded-t-2xl bg-white shadow-2xl">
            <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-zinc-300" />
            <div className="flex items-center justify-between border-b border-zinc-100 px-4 py-3">
              <h3 className="text-sm font-bold text-zinc-950">{title}</h3>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-100 text-zinc-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">{children}</div>
            <div className="flex items-center gap-2 border-t border-zinc-100 bg-zinc-50/70 px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
              {onReset && (
                <button
                  type="button"
                  onClick={() => {
                    onReset();
                  }}
                  className="h-10 flex-1 rounded-xl border border-zinc-200 bg-white text-xs font-semibold text-zinc-700"
                >
                  Đặt lại
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="h-10 flex-1 rounded-xl bg-emerald-700 text-xs font-bold text-white shadow-sm active:bg-emerald-800"
              >
                Áp dụng
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
