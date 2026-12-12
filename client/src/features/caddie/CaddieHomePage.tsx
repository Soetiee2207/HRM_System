import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  CalendarCheck,
  CalendarDays,
  CloudRain,
  CloudSun,
  PlusCircle,
  Sun,
  Clock3,
} from 'lucide-react';
import { http } from '@/api/http';
import type { DashboardWeather, EmploymentType, LeaveRequestStatus } from '@/types';
import { OFF_CODE_LABELS } from '@/lib/shiftFormula';
import { CaddieNumberTag, EmploymentTypeBadge } from '@/components/ui/EmploymentBadges';
import { Badge, Button } from '@/components/ui/primitives';
import { cn } from '@/lib/utils';

interface CaddieOverviewResponse {
  profile: {
    employeeId: string;
    employeeCode: string;
    caddieNumber: string | null;
    fullName: string;
    employmentType: EmploymentType;
    departmentCode: string;
    contractDate: string | null;
  };
  today: {
    date: string;
    weekNumber: number;
    shiftCode: string | null;
    isWorking: boolean | null;
    cellNote: string | null;
    pendingRequest: {
      id: string;
      requestedShiftCode: string;
      status: LeaveRequestStatus;
      reason: string;
    } | null;
  };
  leaveBalance: {
    year: number;
    availableNow: number;
    fullYearRemaining: number;
    remCarryOver: number;
    carryOverExpiryDate: string;
    remSeniority: number;
    remAccruedAnnual: number;
    usedTotalYtd: number;
    totalEntitlement: number;
    isOutOfLeave: boolean;
  };
  pendingRequestsCount: number;
  weather: DashboardWeather | null;
}

function formatNum(v: number) {
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

function formatDateVi(ymd?: string) {
  if (!ymd) return '';
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const weekday = new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'UTC',
    weekday: 'long',
  }).format(dt);
  return `${weekday}, ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`;
}

export function CaddieHomePage() {
  const { data, isLoading } = useQuery<CaddieOverviewResponse>({
    queryKey: ['caddie-overview', 2027],
    queryFn: async () => {
      const res = await http.get('/caddie/overview', { params: { year: 2027 } });
      return res.data.data;
    },
  });

  if (isLoading || !data) {
    return (
      <div className="py-12 text-center text-xs text-zinc-500">
        Đang tải thông tin Caddie...
      </div>
    );
  }

  const { profile, today, leaveBalance, weather } = data;
  const WeatherIcon =
    !weather || weather.weatherCode <= 1
      ? Sun
      : weather.weatherCode >= 51
        ? CloudRain
        : CloudSun;

  const offLabel = today.shiftCode
    ? OFF_CODE_LABELS[today.shiftCode.toUpperCase()] ?? today.shiftCode
    : '';

  return (
    <div className="space-y-4">
      {/* Greeting & Weather Card */}
      <section className="rounded-2xl bg-gradient-to-br from-emerald-900 via-emerald-800 to-teal-800 p-4 text-white shadow-sm">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-base font-bold">Xin chào, {profile.fullName}!</div>
            <div className="mt-0.5 text-xs text-emerald-100 capitalize">
              {formatDateVi(today.date)} · Tuần {String(today.weekNumber).padStart(2, '0')}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <CaddieNumberTag caddieNumber={profile.caddieNumber} />
              <EmploymentTypeBadge type={profile.employmentType} />
              <span className="text-[11px] text-emerald-200 font-mono">
                Mã NV: {profile.employeeCode}
              </span>
            </div>
          </div>

          {weather && (
            <div className="rounded-xl bg-white/15 px-2.5 py-2 text-right backdrop-blur-xs shrink-0">
              <div className="flex items-center justify-end gap-1">
                <WeatherIcon className="h-4 w-4 text-amber-300" />
                <span className="text-base font-bold tabular-nums">{weather.temperatureC}°C</span>
              </div>
              <div className="text-[10px] text-emerald-100">{weather.description}</div>
              {weather.precipitationProbability !== null && (
                <div className="text-[10px] text-emerald-200">
                  Mưa {weather.precipitationProbability}%
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Out of Leave Warning Banner */}
      {leaveBalance.isOutOfLeave && (
        <div className="flex items-start gap-2.5 rounded-xl border border-red-300 bg-red-50 p-3.5 text-xs text-red-950 shadow-2xs">
          <AlertTriangle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
          <div>
            <div className="font-bold text-red-800">Cảnh báo: Đã hết phép khả dụng tháng này</div>
            <p className="mt-0.5 text-red-900">
              Số phép khả dụng hiện tại là{' '}
              <strong>{formatNum(leaveBalance.availableNow)} ngày</strong>. Nếu bạn gửi đơn xin nghỉ
              thêm, hệ thống sẽ tự động chuyển sang <strong>Nghỉ không lương (NKL)</strong>.
            </p>
          </div>
        </div>
      )}

      {/* Today's Status Card */}
      <section className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-2xs space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-zinc-500 flex items-center gap-1.5">
            <CalendarCheck className="h-4 w-4 text-emerald-700" />
            <span>Lịch hôm nay</span>
          </h2>
          <Link to="/caddie/schedule" className="text-xs font-medium text-emerald-700 hover:underline">
            Xem cả tháng →
          </Link>
        </div>

        {today.shiftCode ? (
          <div
            className={cn(
              'rounded-xl border p-3.5',
              today.isWorking
                ? 'border-emerald-200 bg-emerald-50/70'
                : 'border-orange-200 bg-orange-50/70'
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-bold text-zinc-950">
                {today.isWorking ? 'Hôm nay bạn ĐI LÀM' : 'Hôm nay bạn ĐƯỢC NGHỈ'}
              </div>
              <Badge tone={today.isWorking ? 'success' : 'warning'} className="text-xs px-2.5 py-0.5">
                {today.shiftCode}
              </Badge>
            </div>
            {!today.isWorking && (
              <div className="mt-1 text-xs text-orange-900">
                {offLabel}
                {today.cellNote ? ` — Lý do: ${today.cellNote}` : ''}
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-zinc-200 bg-zinc-50 p-3.5 text-xs text-zinc-500">
            Hôm nay chưa có lịch ca chính thức trên hệ thống.
          </div>
        )}

        {today.pendingRequest && (
          <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            <Clock3 className="h-3.5 w-3.5 shrink-0" />
            <span>
              Đơn xin nghỉ <strong>{today.pendingRequest.requestedShiftCode}</strong> hôm nay đang{' '}
              <strong>
                {today.pendingRequest.status === 'PENDING_HR'
                  ? 'chờ Phòng HCNS duyệt cuối'
                  : 'chờ Trưởng bộ phận duyệt'}
              </strong>
              .
            </span>
          </div>
        )}
      </section>

      {/* Monthly Leave Balance Card */}
      <section className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-2xs space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
            Quỹ phép của bạn ({leaveBalance.year})
          </h2>
          {profile.employmentType === 'PART_TIME' ? (
            <Badge tone="warning">Caddie Part-time</Badge>
          ) : (
            <Badge tone="success">Caddie Full-time</Badge>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div
            className={cn(
              'rounded-xl border p-3',
              leaveBalance.availableNow <= 0
                ? 'border-red-200 bg-red-50/70'
                : 'border-emerald-200 bg-emerald-50/70'
            )}
          >
            <div className="text-[11px] font-medium text-zinc-600">Có thể nghỉ tháng này</div>
            <div
              className={cn(
                'mt-1 text-2xl font-bold tabular-nums',
                leaveBalance.availableNow <= 0 ? 'text-red-700' : 'text-emerald-900'
              )}
            >
              {formatNum(leaveBalance.availableNow)}{' '}
              <span className="text-xs font-normal">ngày</span>
            </div>
          </div>

          <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3">
            <div className="text-[11px] font-medium text-zinc-600">Tổng phép còn cả năm</div>
            <div className="mt-1 text-2xl font-bold text-zinc-900 tabular-nums">
              {formatNum(leaveBalance.fullYearRemaining)}{' '}
              <span className="text-xs font-normal">ngày</span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 rounded-xl bg-zinc-50 p-2.5 text-center text-[11px] tabular-nums">
          <div>
            <div className="text-zinc-500">Phép tồn (31/03)</div>
            <div className="font-bold text-amber-800">{formatNum(leaveBalance.remCarryOver)}</div>
          </div>
          <div>
            <div className="text-zinc-500">Thâm niên</div>
            <div className="font-bold text-zinc-900">{formatNum(leaveBalance.remSeniority)}</div>
          </div>
          <div>
            <div className="text-zinc-500">P.Năm tích lũy</div>
            <div className="font-bold text-emerald-800">
              {formatNum(leaveBalance.remAccruedAnnual)}
            </div>
          </div>
        </div>
      </section>

      {/* Primary Action Buttons */}
      <div className="grid grid-cols-2 gap-2.5">
        <Link to="/caddie/request">
          <Button className="w-full h-12 text-xs sm:text-sm font-semibold rounded-xl shadow-xs">
            <PlusCircle className="h-4 w-4" />
            <span>Viết đơn xin nghỉ</span>
          </Button>
        </Link>
        <Link to="/caddie/schedule">
          <Button
            variant="outline"
            className="w-full h-12 text-xs sm:text-sm font-semibold rounded-xl bg-white"
          >
            <CalendarDays className="h-4 w-4 text-emerald-700" />
            <span>Xem lịch làm việc</span>
          </Button>
        </Link>
      </div>
    </div>
  );
}
