import type { EmploymentType } from '@/types';
import { cn } from '@/lib/utils';

export function EmploymentTypeBadge({
  type,
  compact = false,
}: {
  type?: EmploymentType | null;
  compact?: boolean;
}) {
  if (!type) return null;
  if (type === 'PART_TIME') {
    return (
      <span
        title="Nhân sự Part-time"
        className={cn(
          'inline-flex items-center rounded border border-amber-300 bg-amber-50 font-semibold text-amber-800 whitespace-nowrap',
          compact ? 'px-1 py-0 text-[9px]' : 'px-1.5 py-0.5 text-[10px]'
        )}
      >
        {compact ? 'PT' : 'Part-time'}
      </span>
    );
  }
  if (type === 'FULL_TIME') {
    return (
      <span
        title="Nhân sự Full-time"
        className={cn(
          'inline-flex items-center rounded border border-emerald-200 bg-emerald-50 font-semibold text-emerald-800 whitespace-nowrap',
          compact ? 'px-1 py-0 text-[9px]' : 'px-1.5 py-0.5 text-[10px]'
        )}
      >
        {compact ? 'FT' : 'Full-time'}
      </span>
    );
  }
  if (type === 'PROBATION') {
    return (
      <span className="inline-flex items-center rounded border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium text-sky-800">
        {compact ? 'TV' : 'Thử việc'}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 text-[10px] font-medium text-zinc-700">
      {compact ? 'Thời vụ' : 'Thời vụ'}
    </span>
  );
}

export function CaddieNumberTag({
  caddieNumber,
  compact = false,
}: {
  caddieNumber?: string | null;
  compact?: boolean;
}) {
  if (!caddieNumber) return null;
  return (
    <span
      title={`Số Caddie #${caddieNumber}`}
      className={cn(
        'inline-flex items-center rounded border border-sky-200 bg-sky-50 font-mono font-semibold text-sky-900 whitespace-nowrap',
        compact ? 'px-1 py-0 text-[9px]' : 'px-1.5 py-0.5 text-[10px]'
      )}
    >
      #{caddieNumber}
    </span>
  );
}
