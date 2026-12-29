/**
 * Centralized Vietnamese date formatting utilities (always dd/MM/yyyy, 24h).
 * Independent of browser/OS locale (never outputs mm/dd/yyyy or yyyy-mm-dd).
 */

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Format a YYYY-MM-DD or ISO date string into dd/MM/yyyy.
 */
export function formatDateDMY(value?: string | Date | null, fallback = '—'): string {
  if (!value) return fallback;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return fallback;
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Ho_Chi_Minh',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).formatToParts(value);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
    return `${get('day')}/${get('month')}/${get('year')}`;
  }

  const trimmed = String(value).trim();
  if (!trimmed) return fallback;

  const ymd = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (ymd) {
    return `${ymd[3]}/${ymd[2]}/${ymd[1]}`;
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return trimmed;
  return formatDateDMY(parsed, fallback);
}

/**
 * Format a YYYY-MM-DD string into dd/MM.
 */
export function formatDateDM(value?: string | null, fallback = ''): string {
  if (!value) return fallback;
  const ymd = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
  if (ymd) return `${ymd[3]}/${ymd[2]}`;
  return value;
}

/**
 * Format an ISO datetime string into dd/MM/yyyy HH:mm (24h, Asia/Ho_Chi_Minh).
 */
export function formatDateTimeDMY(value?: string | Date | null, fallback = '—'): string {
  if (!value) return fallback;
  const dt = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(dt.getTime())) return fallback;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(dt);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('day')}/${get('month')}/${get('year')} ${get('hour')}:${get('minute')}`;
}

/**
 * Parse a user-typed dd/MM/yyyy string into strict YYYY-MM-DD (or null if invalid).
 */
export function parseDMYToYMD(raw: string): string | null {
  const m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(raw.trim());
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  const year = Number(m[3]);
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

/**
 * Replace any embedded YYYY-MM-DD dates in a message string with dd/MM/yyyy.
 */
export function formatEmbeddedDatesToDMY(text: string): string {
  return text.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, '$3/$2/$1');
}
