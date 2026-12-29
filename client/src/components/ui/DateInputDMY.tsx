import { useEffect, useRef, useState } from 'react';
import { Calendar, X } from 'lucide-react';
import { formatDateDMY, parseDMYToYMD } from '@/lib/dateFormat';
import { cn } from '@/lib/utils';

export interface DateInputDMYProps {
  value: string; // YYYY-MM-DD or ''
  onChange: (value: string) => void;
  disabled?: boolean;
  required?: boolean;
  allowEmpty?: boolean;
  min?: string;
  max?: string;
  placeholder?: string;
  className?: string;
  ariaLabel?: string;
  title?: string;
}

/**
 * Browser-independent dd/mm/yyyy date input.
 * Always displays and accepts dd/mm/yyyy text while emitting standard YYYY-MM-DD values,
 * with a calendar button that opens the native calendar picker.
 */
export function DateInputDMY({
  value,
  onChange,
  disabled = false,
  required = false,
  allowEmpty = false,
  min,
  max,
  placeholder = 'dd/mm/yyyy',
  className,
  ariaLabel,
  title,
}: DateInputDMYProps) {
  const [text, setText] = useState(() => (value ? formatDateDMY(value, '') : ''));
  const nativePickerRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setText(value ? formatDateDMY(value, '') : '');
  }, [value]);

  const handleTextChange = (raw: string) => {
    // Auto-insert slashes when typing pure digits (e.g. 26122026 -> 26/12/2026)
    const cleaned = raw.replace(/[^\d/.-]/g, '');
    let formatted = cleaned;
    if (/^\d{3,}$/.test(cleaned) && !/[./-]/.test(cleaned)) {
      if (cleaned.length <= 4) {
        formatted = `${cleaned.slice(0, 2)}/${cleaned.slice(2)}`;
      } else {
        formatted = `${cleaned.slice(0, 2)}/${cleaned.slice(2, 4)}/${cleaned.slice(4, 8)}`;
      }
    }
    setText(formatted);

    if (!formatted.trim()) {
      if (allowEmpty || !required) onChange('');
      return;
    }

    const parsed = parseDMYToYMD(formatted);
    if (parsed) {
      if (min && parsed < min) return;
      if (max && parsed > max) return;
      onChange(parsed);
    }
  };

  const handleBlur = () => {
    if (!text.trim()) {
      if (allowEmpty || !required) {
        onChange('');
        setText('');
      } else {
        setText(value ? formatDateDMY(value, '') : '');
      }
      return;
    }
    const parsed = parseDMYToYMD(text);
    if (parsed && (!min || parsed >= min) && (!max || parsed <= max)) {
      onChange(parsed);
      setText(formatDateDMY(parsed, ''));
    } else {
      // Revert invalid input back to last valid value
      setText(value ? formatDateDMY(value, '') : '');
    }
  };

  const openPicker = () => {
    if (disabled) return;
    const el = nativePickerRef.current;
    if (!el) return;
    if (typeof el.showPicker === 'function') {
      try {
        el.showPicker();
        return;
      } catch {
        // Fallback below
      }
    }
    el.focus();
    el.click();
  };

  return (
    <div
      title={title}
      className={cn(
        'relative flex h-9 w-full items-center rounded-md border border-zinc-300 bg-white px-2.5 text-sm text-zinc-900 shadow-2xs transition-colors focus-within:border-emerald-600 focus-within:ring-2 focus-within:ring-emerald-600/20',
        disabled && 'cursor-not-allowed bg-zinc-50 text-zinc-400',
        className
      )}
    >
      <input
        type="text"
        inputMode="numeric"
        aria-label={ariaLabel}
        value={text}
        disabled={disabled}
        required={required}
        placeholder={placeholder}
        maxLength={10}
        onChange={(e) => handleTextChange(e.target.value)}
        onBlur={handleBlur}
        className="w-full min-w-0 bg-transparent font-mono text-[inherit] tabular-nums outline-none placeholder:font-sans placeholder:text-zinc-400 disabled:cursor-not-allowed"
      />
      {allowEmpty && text && !disabled && (
        <button
          type="button"
          tabIndex={-1}
          onClick={() => {
            setText('');
            onChange('');
          }}
          title="Xóa ngày"
          aria-label="Xóa ngày"
          className="ml-1 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 cursor-pointer"
        >
          <X className="h-3 w-3" />
        </button>
      )}
      <button
        type="button"
        tabIndex={-1}
        disabled={disabled}
        onClick={openPicker}
        title="Chọn ngày trên lịch"
        aria-label="Chọn ngày trên lịch"
        className="ml-1 inline-flex shrink-0 items-center justify-center text-zinc-400 hover:text-emerald-700 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Calendar className="h-3.5 w-3.5" />
      </button>
      <input
        ref={nativePickerRef}
        type="date"
        tabIndex={-1}
        aria-hidden="true"
        value={value || ''}
        min={min}
        max={max}
        disabled={disabled}
        onChange={(e) => {
          const next = e.target.value;
          onChange(next);
          setText(next ? formatDateDMY(next, '') : '');
        }}
        className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
      />
    </div>
  );
}
