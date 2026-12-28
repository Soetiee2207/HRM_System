import { Clock } from 'lucide-react';
import { cn } from '@/lib/utils';

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));

export interface TimeInput24hProps {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
  allowEmpty?: boolean;
  ariaLabel?: string;
}

function parseHHMM(val: string): { h: string; m: string } {
  const m = /^(\d{1,2}):(\d{1,2})$/.exec((val || '').trim());
  if (!m) return { h: '', m: '' };
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return { h: '', m: '' };
  return {
    h: String(hh).padStart(2, '0'),
    m: String(mm).padStart(2, '0'),
  };
}

/**
 * Browser-independent 24-hour time picker (HH:mm).
 * Never displays AM/PM regardless of OS or browser locale.
 */
export function TimeInput24h({
  value,
  onChange,
  disabled = false,
  className,
  allowEmpty = false,
  ariaLabel,
}: TimeInput24hProps) {
  const { h, m } = parseHHMM(value);

  const handleHourChange = (nextH: string) => {
    if (!nextH) {
      onChange(allowEmpty ? '' : `00:${m || '00'}`);
      return;
    }
    onChange(`${nextH}:${m || '00'}`);
  };

  const handleMinuteChange = (nextM: string) => {
    if (!nextM) {
      onChange(allowEmpty ? '' : `${h || '00'}:00`);
      return;
    }
    onChange(`${h || '08'}:${nextM}`);
  };

  return (
    <div
      className={cn(
        'flex h-9 w-full items-center gap-0.5 rounded-md border border-zinc-300 bg-white px-2.5 text-sm text-zinc-900 shadow-2xs transition-colors focus-within:border-emerald-600 focus-within:ring-2 focus-within:ring-emerald-600/20',
        disabled && 'cursor-not-allowed bg-zinc-50 text-zinc-400',
        className
      )}
    >
      <select
        aria-label={ariaLabel ? `${ariaLabel} (giờ)` : 'Giờ (00-23)'}
        value={h}
        disabled={disabled}
        onChange={(e) => handleHourChange(e.target.value)}
        className="w-7 appearance-none bg-transparent text-center font-mono text-[inherit] tabular-nums outline-none cursor-pointer disabled:cursor-not-allowed"
      >
        {allowEmpty && <option value="">--</option>}
        {HOURS.map((hr) => (
          <option key={hr} value={hr}>
            {hr}
          </option>
        ))}
      </select>
      <span className="font-mono font-semibold text-zinc-500 select-none">:</span>
      <select
        aria-label={ariaLabel ? `${ariaLabel} (phút)` : 'Phút (00-59)'}
        value={m}
        disabled={disabled}
        onChange={(e) => handleMinuteChange(e.target.value)}
        className="w-7 appearance-none bg-transparent text-center font-mono text-[inherit] tabular-nums outline-none cursor-pointer disabled:cursor-not-allowed"
      >
        {allowEmpty && <option value="">--</option>}
        {MINUTES.map((min) => (
          <option key={min} value={min}>
            {min}
          </option>
        ))}
      </select>
      <Clock className="ml-auto h-3.5 w-3.5 shrink-0 text-zinc-400 pointer-events-none" />
    </div>
  );
}
