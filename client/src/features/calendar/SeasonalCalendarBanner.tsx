import { ChevronLeft, ChevronRight, Flag, Plus, Sparkles } from 'lucide-react';
import { cn } from '@/lib/utils';
import { getSeasonTheme } from './calendarMeta';

interface SeasonalCalendarBannerProps {
  month: number;
  year: number;
  monthOptions: number[];
  yearOptions: number[];
  eventCount: number;
  holidayCount: number;
  isFetching?: boolean;
  canManage: boolean;
  onPrevMonth: () => void;
  onNextMonth: () => void;
  onToday: () => void;
  onMonthChange: (m: number) => void;
  onYearChange: (y: number) => void;
  onAddEvent: () => void;
}

function SpringArtwork() {
  return (
    <svg
      viewBox="0 0 600 180"
      className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-90"
      preserveAspectRatio="xMaxYMid slice"
      aria-hidden="true"
    >
      {/* Soft bokeh glow */}
      <circle cx="520" cy="40" r="68" fill="#ffffff" fillOpacity="0.12" />
      <circle cx="445" cy="145" r="52" fill="#fff7ed" fillOpacity="0.10" />
      <circle cx="110" cy="25" r="38" fill="#fde047" fillOpacity="0.10" />

      {/* Hanging Red Lanterns */}
      <g transform="translate(470, 0)">
        <line x1="20" y1="0" x2="20" y2="24" stroke="#fef08a" strokeWidth="2" />
        <ellipse cx="20" cy="44" rx="18" ry="20" fill="#dc2626" stroke="#fde047" strokeWidth="1.5" />
        <ellipse cx="20" cy="44" rx="9" ry="20" fill="none" stroke="#fde047" strokeWidth="1" strokeOpacity="0.65" />
        <rect x="13" y="22" width="14" height="5" rx="2" fill="#facc15" />
        <rect x="13" y="62" width="14" height="5" rx="2" fill="#facc15" />
        <line x1="20" y1="67" x2="20" y2="85" stroke="#fde047" strokeWidth="2" strokeLinecap="round" />
      </g>
      <g transform="translate(520, 0)">
        <line x1="16" y1="0" x2="16" y2="16" stroke="#fef08a" strokeWidth="1.8" />
        <ellipse cx="16" cy="31" rx="13" ry="15" fill="#ef4444" stroke="#fde047" strokeWidth="1.3" />
        <ellipse cx="16" cy="31" rx="6.5" ry="15" fill="none" stroke="#fde047" strokeWidth="0.9" strokeOpacity="0.65" />
        <rect x="11" y="15" width="10" height="4" rx="1.5" fill="#facc15" />
        <rect x="11" y="45" width="10" height="4" rx="1.5" fill="#facc15" />
        <line x1="16" y1="49" x2="16" y2="62" stroke="#fde047" strokeWidth="1.6" strokeLinecap="round" />
      </g>

      {/* Peach Blossom Branch */}
      <path
        d="M600 115 Q540 95 495 118 Q455 138 405 112 Q370 96 330 105"
        fill="none"
        stroke="#7f1d1d"
        strokeWidth="4.5"
        strokeLinecap="round"
        strokeOpacity="0.55"
      />
      <path
        d="M495 118 Q475 88 450 74"
        fill="none"
        stroke="#7f1d1d"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeOpacity="0.5"
      />
      {/* Blossoms */}
      {[
        [450, 74, 10],
        [412, 114, 11],
        [492, 116, 12],
        [538, 104, 13],
        [365, 100, 8],
        [472, 92, 7.5],
      ].map(([cx, cy, r], i) => (
        <g key={i} transform={`translate(${cx}, ${cy})`}>
          <circle cx="0" cy={-r * 0.65} r={r * 0.52} fill="#ffe4e6" />
          <circle cx={r * 0.62} cy={-r * 0.2} r={r * 0.52} fill="#fecdd3" />
          <circle cx={r * 0.38} cy={r * 0.55} r={r * 0.52} fill="#ffe4e6" />
          <circle cx={-r * 0.38} cy={r * 0.55} r={r * 0.52} fill="#fbcfe8" />
          <circle cx={-r * 0.62} cy={-r * 0.2} r={r * 0.52} fill="#ffe4e6" />
          <circle cx="0" cy="0" r={r * 0.34} fill="#facc15" />
        </g>
      ))}
      {/* Floating petals */}
      <ellipse cx="320" cy="48" rx="6" ry="3.2" fill="#ffe4e6" fillOpacity="0.85" transform="rotate(-25 320 48)" />
      <ellipse cx="385" cy="148" rx="5.5" ry="2.8" fill="#fecdd3" fillOpacity="0.85" transform="rotate(20 385 148)" />
      <ellipse cx="265" cy="130" rx="5" ry="2.5" fill="#fff1f2" fillOpacity="0.7" transform="rotate(35 265 130)" />
    </svg>
  );
}

function SummerArtwork() {
  return (
    <svg
      viewBox="0 0 600 180"
      className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-90"
      preserveAspectRatio="xMaxYMid slice"
      aria-hidden="true"
    >
      {/* Glowing Sun */}
      <circle cx="515" cy="48" r="34" fill="#fde047" fillOpacity="0.95" />
      <circle cx="515" cy="48" r="52" fill="#fef08a" fillOpacity="0.22" />
      <circle cx="515" cy="48" r="72" fill="#ffffff" fillOpacity="0.10" />

      {/* Fluffy Clouds */}
      <g fill="#ffffff" fillOpacity="0.35">
        <circle cx="345" cy="54" r="16" />
        <circle cx="364" cy="46" r="21" />
        <circle cx="386" cy="54" r="15" />
        <rect x="342" y="54" width="46" height="16" rx="8" />
      </g>
      <g fill="#ffffff" fillOpacity="0.25">
        <circle cx="435" cy="36" r="11" />
        <circle cx="449" cy="31" r="14" />
        <circle cx="463" cy="36" r="10" />
        <rect x="433" y="36" width="32" height="11" rx="5" />
      </g>

      {/* Rolling Heron Lake Golf Course Hills */}
      <path d="M220 180 Q340 112 455 138 T600 118 L600 180 Z" fill="#047857" fillOpacity="0.45" />
      <path d="M270 180 Q395 128 505 148 T600 132 L600 180 Z" fill="#34d399" fillOpacity="0.45" />
      <path d="M350 180 Q465 142 600 152 L600 180 Z" fill="#ecfdf5" fillOpacity="0.25" />

      {/* Golf Flag on Green */}
      <ellipse cx="478" cy="144" rx="18" ry="4" fill="#064e3b" fillOpacity="0.35" />
      <line x1="478" y1="144" x2="478" y2="76" stroke="#ffffff" strokeWidth="2.8" strokeLinecap="round" />
      <path d="M479 78 L514 89 L479 101 Z" fill="#f43f5e" />
      <circle cx="493" cy="146" r="4.5" fill="#ffffff" />
      {/* Golf ball flight arc */}
      <path
        d="M360 150 Q415 55 490 140"
        fill="none"
        stroke="#fef9c3"
        strokeWidth="2"
        strokeDasharray="5 5"
        strokeOpacity="0.65"
      />
    </svg>
  );
}

function AutumnArtwork() {
  return (
    <svg
      viewBox="0 0 600 180"
      className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-90"
      preserveAspectRatio="xMaxYMid slice"
      aria-hidden="true"
    >
      {/* Sunset orbs */}
      <circle cx="515" cy="95" r="56" fill="#fef08a" fillOpacity="0.25" />
      <circle cx="515" cy="95" r="36" fill="#fde047" fillOpacity="0.45" />
      <circle cx="385" cy="36" r="40" fill="#fff7ed" fillOpacity="0.12" />

      {/* Gentle waves / hills */}
      <path d="M240 180 Q380 120 500 145 T600 130 L600 180 Z" fill="#9a3412" fillOpacity="0.28" />
      <path d="M320 180 Q460 138 600 154 L600 180 Z" fill="#fed7aa" fillOpacity="0.24" />

      {/* Stylized falling leaves */}
      {[
        [430, 52, -28, '#fef08a', 1.1],
        [495, 42, 22, '#fed7aa', 0.95],
        [375, 112, 42, '#fde047', 1.0],
        [545, 108, -18, '#fecdd3', 1.2],
        [310, 62, -40, '#fde68a', 0.8],
        [462, 128, 15, '#ffedd5', 0.9],
      ].map(([x, y, rot, fill, s], i) => (
        <g key={i} transform={`translate(${x}, ${y}) rotate(${rot}) scale(${s})`}>
          <path d="M0 -14 C10 -6 10 8 0 14 C-10 8 -10 -6 0 -14 Z" fill={String(fill)} fillOpacity="0.9" />
          <line x1="0" y1="-10" x2="0" y2="16" stroke="#c2410c" strokeWidth="1.2" strokeOpacity="0.6" />
        </g>
      ))}
    </svg>
  );
}

function WinterArtwork() {
  return (
    <svg
      viewBox="0 0 600 180"
      className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-90"
      preserveAspectRatio="xMaxYMid slice"
      aria-hidden="true"
    >
      {/* Moon & glows */}
      <circle cx="525" cy="46" r="24" fill="#fef9c3" fillOpacity="0.92" />
      <circle cx="534" cy="40" r="21" fill="#4f46e5" fillOpacity="0.88" />
      <circle cx="430" cy="60" r="55" fill="#c4b5fd" fillOpacity="0.14" />

      {/* Festive Pine Trees */}
      <g transform="translate(468, 72)">
        <polygon points="30,0 56,42 4,42" fill="#059669" fillOpacity="0.8" />
        <polygon points="30,22 62,68 -2,68" fill="#047857" fillOpacity="0.9" />
        <polygon points="30,44 68,96 -8,96" fill="#065f46" fillOpacity="0.95" />
        <circle cx="30" cy="-2" r="5" fill="#fde047" />
        <circle cx="20" cy="48" r="3" fill="#f43f5e" />
        <circle cx="40" cy="56" r="3" fill="#fde047" />
        <circle cx="24" cy="76" r="3.5" fill="#38bdf8" />
        <circle cx="42" cy="82" r="3" fill="#fb7185" />
      </g>

      {/* Stars & Snowflakes */}
      {[
        [340, 38, 1.0],
        [390, 92, 0.8],
        [432, 32, 1.2],
        [565, 98, 0.9],
        [312, 128, 0.75],
        [420, 145, 0.85],
        [278, 52, 0.65],
      ].map(([cx, cy, s], i) => (
        <g key={i} transform={`translate(${cx}, ${cy}) scale(${s})`}>
          <circle cx="0" cy="0" r="3" fill="#ffffff" fillOpacity="0.9" />
          <line x1="-6" y1="0" x2="6" y2="0" stroke="#ffffff" strokeWidth="1.2" strokeOpacity="0.55" />
          <line x1="0" y1="-6" x2="0" y2="6" stroke="#ffffff" strokeWidth="1.2" strokeOpacity="0.55" />
        </g>
      ))}
    </svg>
  );
}

export function SeasonalCalendarBanner({
  month,
  year,
  monthOptions,
  yearOptions,
  eventCount,
  holidayCount,
  isFetching,
  canManage,
  onPrevMonth,
  onNextMonth,
  onToday,
  onMonthChange,
  onYearChange,
  onAddEvent,
}: SeasonalCalendarBannerProps) {
  const season = getSeasonTheme(month);

  return (
    <div
      className={cn(
        'relative overflow-hidden rounded-2xl bg-gradient-to-r shadow-md',
        season.bannerGradient
      )}
    >
      {/* Spiral notebook rings accent along top edge */}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex justify-around px-6 opacity-35">
        {Array.from({ length: 12 }).map((_, idx) => (
          <div key={idx} className="flex flex-col items-center">
            <div className="h-2.5 w-1.5 rounded-b-full bg-white/90" />
            <div className="mt-0.5 h-2 w-2 rounded-full border border-white/80 bg-black/15" />
          </div>
        ))}
      </div>

      {/* Hand-drawn seasonal SVG artwork */}
      {season.key === 'spring' && <SpringArtwork />}
      {season.key === 'summer' && <SummerArtwork />}
      {season.key === 'autumn' && <AutumnArtwork />}
      {season.key === 'winter' && <WinterArtwork />}

      {/* Dark scrim on left for guaranteed WCAG contrast */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-black/30 via-black/15 to-transparent" />

      <div className="relative z-10 flex flex-col gap-4 px-5 pb-5 pt-7 text-white sm:flex-row sm:items-end sm:justify-between sm:px-6">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-bold backdrop-blur-sm">
              <span>{season.emoji}</span>
              {season.label}
            </span>
            <span className="text-xs font-medium text-white/90">{season.tagline}</span>
          </div>

          <div className="flex flex-wrap items-baseline gap-2.5">
            <h2 className="text-2xl font-black tracking-tight drop-shadow-sm sm:text-3xl">
              Tháng {String(month).padStart(2, '0')}
              <span className="ml-2 text-lg font-bold text-white/85 sm:text-2xl">{year}</span>
            </h2>
            {isFetching && (
              <span className="rounded-full bg-black/20 px-2 py-0.5 text-[11px] font-medium text-white/90 backdrop-blur-sm">
                Đang đồng bộ...
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-0.5 text-xs font-semibold">
            <span className="inline-flex items-center gap-1 rounded-full bg-white/20 px-2.5 py-1 backdrop-blur-sm">
              <Flag className="h-3.5 w-3.5" />
              {holidayCount} đợt lễ
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-white/20 px-2.5 py-1 backdrop-blur-sm">
              <Sparkles className="h-3.5 w-3.5" />
              {eventCount} sự kiện
            </span>
          </div>
        </div>

        {/* Navigation Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-xl bg-white/20 p-1 backdrop-blur-md">
            <button
              type="button"
              onClick={onPrevMonth}
              className="rounded-lg p-1.5 text-white transition-colors hover:bg-white/25"
              title="Tháng trước"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onToday}
              className="rounded-lg px-2.5 py-1 text-xs font-bold text-white transition-colors hover:bg-white/25"
            >
              Hôm nay
            </button>
            <button
              type="button"
              onClick={onNextMonth}
              className="rounded-lg p-1.5 text-white transition-colors hover:bg-white/25"
              title="Tháng sau"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <select
            value={month}
            onChange={(e) => onMonthChange(Number(e.target.value))}
            className="h-9 rounded-xl border border-white/30 bg-white/20 px-2.5 text-xs font-bold text-white backdrop-blur-md focus:outline-none focus:ring-2 focus:ring-white/60 [&>option]:text-zinc-900"
          >
            {monthOptions.map((m) => (
              <option key={m} value={m}>
                Tháng {m}
              </option>
            ))}
          </select>

          <select
            value={year}
            onChange={(e) => onYearChange(Number(e.target.value))}
            className="h-9 rounded-xl border border-white/30 bg-white/20 px-2.5 text-xs font-bold text-white backdrop-blur-md focus:outline-none focus:ring-2 focus:ring-white/60 [&>option]:text-zinc-900"
          >
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>

          {canManage && (
            <button
              type="button"
              onClick={onAddEvent}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-white px-3 text-xs font-bold text-zinc-900 shadow-sm transition-transform hover:scale-[1.02] hover:bg-zinc-50 active:scale-[0.98]"
            >
              <Plus className="h-4 w-4" />
              Thêm sự kiện
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
