import { memo, useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

interface InlineNoteCellProps {
  value: string | null | undefined;
  canEdit: boolean;
  placeholder?: string;
  maxLength?: number;
  disabled?: boolean;
  className?: string;
  inputClassName?: string;
  onSave: (nextValue: string | null) => void;
}

export const InlineNoteCell = memo(function InlineNoteCell({
  value,
  canEdit,
  placeholder = 'Thêm ghi chú...',
  maxLength = 255,
  disabled = false,
  className,
  inputClassName,
  onSave,
}: InlineNoteCellProps) {
  const safeValue = value ?? '';
  const [draft, setDraft] = useState(safeValue);

  useEffect(() => {
    setDraft(value ?? '');
  }, [value]);

  const editable = canEdit && !disabled;

  if (!editable) {
    return (
      <div
        className={cn(
          'max-w-[200px] truncate px-2 py-1 text-xs text-zinc-600',
          !safeValue && 'text-zinc-400',
          className
        )}
        title={safeValue || undefined}
      >
        {safeValue || '—'}
      </div>
    );
  }

  const commit = (raw: string) => {
    const trimmed = raw.trim();
    const prevTrimmed = safeValue.trim();
    if (trimmed === prevTrimmed) {
      if (draft !== safeValue) setDraft(safeValue);
      return;
    }
    onSave(trimmed.length > 0 ? trimmed : null);
  };

  return (
    <div className={cn('group relative flex items-center w-full min-w-[140px]', className)}>
      <input
        type="text"
        value={draft}
        maxLength={maxLength}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => commit(draft)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            (e.target as HTMLInputElement).blur();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            setDraft(safeValue);
            (e.target as HTMLInputElement).blur();
          }
        }}
        placeholder={placeholder}
        title={draft || placeholder}
        className={cn(
          'h-[32px] w-full bg-transparent px-2 text-xs text-zinc-800 placeholder:text-zinc-400 focus:bg-emerald-50/40 focus:outline-none',
          draft.trim().length > 0 && 'pr-6',
          inputClassName
        )}
      />
      {draft.trim().length > 0 && (
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            setDraft('');
            if (safeValue.trim().length > 0) {
              onSave(null);
            }
          }}
          title="Xóa ghi chú"
          aria-label="Xóa ghi chú"
          className="absolute right-1 inline-flex h-4 w-4 items-center justify-center rounded-full text-zinc-400 hover:bg-rose-100 hover:text-rose-700 cursor-pointer transition-colors"
        >
          <X className="h-3 w-3" />
        </button>
      )}
    </div>
  );
});
