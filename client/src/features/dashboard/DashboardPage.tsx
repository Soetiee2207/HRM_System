import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Users,
  UserCheck,
  UserX,
  UtensilsCrossed,
  Soup,
  Search,
  CloudSun,
  Sun,
  CloudRain,
  BellRing,
  ArrowRight,
  CalendarRange,
  CalendarHeart,
} from 'lucide-react';
import { http } from '@/api/http';
import { hasPermission } from '@/lib/permissions';
import { useAuth } from '@/stores/auth.context';
import type {
  CalendarUpcomingResponse,
  DashboardLeaveLookupItem,
  DashboardTodayResponse,
  DashboardWeather,
  Department,
} from '@/types';
import { Badge, Button, Input, Select } from '@/components/ui/primitives';
import { cn } from '@/lib/utils';
import {
  COLOR_STYLES,
  EVENT_TYPE_MAP,
  formatEventDateRange,
  getCountdownLabel,
  getEventColor,
  getTodayLocalYmd,
} from '@/features/calendar/calendarMeta';

function getGreetingVi(): string {
  const vnHour = Number(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Ho_Chi_Minh',
      hour: 'numeric',
      hour12: false,
    }).format(new Date())
  );
  if (vnHour >= 5 && vnHour < 11) return 'Chào buổi sáng';
  if (vnHour >= 11 && vnHour < 14) return 'Chào buổi trưa';
  if (vnHour >= 14 && vnHour < 18) return 'Chào buổi chiều';
  return 'Chào buổi tối';
}

function formatDateHeadingVi(ymd?: string | null): string {
  if (!ymd) return '';
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const weekday = new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'UTC',
    weekday: 'long',
  }).format(dt);
  return `${weekday}, ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`;
}

function formatNum(n: number) {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

export function DashboardPage() {
  const { user, serverToday } = useAuth();
  const isAdminOrHR = hasPermission(user, 'dashboard.view_all_depts');
  const canViewCalendar = hasPermission(user, 'calendar.view');
  const todayLocalYmd = useMemo(() => getTodayLocalYmd(), []);
  const [searchParams, setSearchParams] = useSearchParams();

  const initialTab = searchParams.get('tab') === 'working' ? 'working' : 'off';
  const [todayTab, setTodayTab] = useState<'off' | 'working'>(initialTab);
  const [departmentId, setDepartmentId] = useState('');
  const [leaveQuery, setLeaveQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');

  useEffect(() => {
    const t = searchParams.get('tab');
    if (t === 'working' || t === 'off') setTodayTab(t);
  }, [searchParams]);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(leaveQuery.trim()), 250);
    return () => clearTimeout(timer);
  }, [leaveQuery]);

  const { data: departments = [] } = useQuery<Department[]>({
    queryKey: ['departments-list'],
    queryFn: async () => {
      const res = await http.get('/departments');
      return res.data.data;
    },
    enabled: isAdminOrHR,
  });

  const { data: todayData, isLoading: loadingToday } = useQuery<DashboardTodayResponse>({
    queryKey: ['dashboard-today', departmentId],
    queryFn: async () => {
      const res = await http.get('/dashboard/today', {
        params: { ...(departmentId ? { departmentId } : {}) },
      });
      return res.data.data;
    },
  });

  const { data: weather } = useQuery<DashboardWeather | null>({
    queryKey: ['dashboard-weather'],
    queryFn: async () => {
      const res = await http.get('/dashboard/weather');
      return res.data.data;
    },
    staleTime: 30 * 60 * 1000,
    retry: 0,
  });

  const { data: upcomingCalendar } = useQuery<CalendarUpcomingResponse>({
    queryKey: ['calendar-upcoming', departmentId || 'ALL'],
    queryFn: async () => {
      const res = await http.get('/calendar/upcoming', {
        params: {
          limit: 5,
          ...(departmentId ? { departmentId } : {}),
        },
      });
      return res.data.data;
    },
    enabled: canViewCalendar,
    staleTime: 2 * 60 * 1000,
  });

  const targetYear = 2027;
  const { data: leaveResults = [], isFetching: searchingLeave } = useQuery<
    DashboardLeaveLookupItem[]
  >({
    queryKey: ['dashboard-leave-lookup', debouncedQuery, departmentId, targetYear],
    queryFn: async () => {
      const res = await http.get('/dashboard/leave-lookup', {
        params: {
          q: debouncedQuery,
          year: targetYear,
          ...(departmentId ? { departmentId } : {}),
        },
      });
      return res.data.data;
    },
  });

  const greeting = useMemo(() => getGreetingVi(), []);
  const dateHeading = formatDateHeadingVi(todayData?.date ?? serverToday);

  const WeatherIcon =
    !weather || weather.weatherCode <= 1
      ? Sun
      : weather.weatherCode >= 51
        ? CloudRain
        : CloudSun;

  return (
    <div className="flex-1 overflow-y-auto bg-zinc-50/50 pb-24 md:pb-8">
      <div className="mx-auto max-w-6xl space-y-4 p-4 sm:p-6">
        {/* Greeting + Weather Banner */}
        <section className="app-dashboard-banner rounded-xl border border-emerald-800/20 bg-gradient-to-br from-emerald-950 via-emerald-900 to-teal-900 p-4 sm:p-5 text-white shadow-sm">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="text-lg sm:text-xl font-bold tracking-tight">
                {greeting}, {user?.nickname || user?.fullName}!
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-emerald-100/90">
                <span className="capitalize">{dateHeading || 'Hôm nay'}</span>
                {todayData?.weekNumber && (
                  <>
                    <span>·</span>
                    <span>Tuần {String(todayData.weekNumber).padStart(2, '0')}</span>
                  </>
                )}
                <span>·</span>
                <span className="font-medium text-white">
                  {todayData?.departmentScope
                    ? `${todayData.departmentScope.code} — ${todayData.departmentScope.name}`
                    : isAdminOrHR
                      ? 'Toàn công ty (11 bộ phận)'
                      : user?.department?.code ?? 'Bộ phận'}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {weather && (
                <div className="app-dashboard-weather flex items-center gap-2.5 rounded-lg border border-white/15 bg-white/10 px-3 py-2 backdrop-blur-xs">
                  <WeatherIcon className="app-weather-icon h-6 w-6 text-amber-300 shrink-0" />
                  <div className="leading-tight">
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-base font-bold tabular-nums">
                        {weather.temperatureC}°C
                      </span>
                      <span className="text-[11px] text-emerald-100">{weather.description}</span>
                    </div>
                    <div className="text-[10px] text-emerald-200/85">
                      {weather.location} · {weather.tempMinC}°–{weather.tempMaxC}°
                      {weather.precipitationProbability !== null
                        ? ` · Mưa ${weather.precipitationProbability}%`
                        : ''}
                    </div>
                  </div>
                </div>
              )}

              {isAdminOrHR && (
                <Select
                  value={departmentId}
                  onChange={(e) => setDepartmentId(e.target.value)}
                  className="app-dashboard-select h-9 w-full sm:w-44 border-white/20 bg-white/95 text-xs text-zinc-950"
                >
                  <option value="">Toàn công ty</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code} — {d.name}
                    </option>
                  ))}
                </Select>
              )}
            </div>
          </div>
        </section>

        {/* Pending Approvals Alert */}
        {(todayData?.summary.pendingApprovalsCount ?? 0) > 0 && (
          <Link
            to="/leave-approvals"
            className="flex items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950 shadow-2xs transition-colors hover:bg-amber-100/70"
          >
            <div className="flex items-center gap-2.5">
              <BellRing className="h-4 w-4 text-amber-700 shrink-0" />
              <span>
                Bạn có <strong className="text-sm">{todayData?.summary.pendingApprovalsCount}</strong>{' '}
                đơn xin nghỉ đang chờ duyệt
              </span>
            </div>
            <span className="inline-flex items-center gap-1 font-semibold text-amber-900 shrink-0">
              <span>Duyệt ngay</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </span>
          </Link>
        )}

        {/* 4 KPI Cards (2x2 Mobile, 4 cols Desktop) */}
        <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <DashboardKpi
            icon={UserCheck}
            label="Đi làm hôm nay"
            value={loadingToday ? '—' : todayData?.summary.workingCount ?? 0}
            sub={
              todayData
                ? `Tổng ${todayData.summary.totalActiveEmployees} NV${
                    todayData.summary.unscheduledCount > 0
                      ? ` (${todayData.summary.unscheduledCount} chưa xếp ca)`
                      : ''
                  }`
                : ''
            }
            tone="emerald"
          />
          <DashboardKpi
            icon={UserX}
            label="Nghỉ hôm nay"
            value={loadingToday ? '—' : todayData?.summary.offCount ?? 0}
            sub="Đã duyệt & Nghỉ tuần"
            tone="orange"
          />
          <DashboardKpi
            icon={UtensilsCrossed}
            label="Suất ăn trưa"
            value={loadingToday ? '—' : todayData?.summary.lunchCount ?? 0}
            sub="Theo công thức & NV"
            tone="sky"
          />
          <DashboardKpi
            icon={Soup}
            label="Suất ăn tối"
            value={loadingToday ? '—' : todayData?.summary.dinnerCount ?? 0}
            sub="Đã gồm suất cố định"
            tone="violet"
          />
        </section>

        {/* Quick Leave Balance Lookup */}
        <section className="rounded-xl border border-zinc-200 bg-white p-4 shadow-2xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-zinc-950 flex items-center gap-1.5">
                <CalendarRange className="h-4 w-4 text-emerald-700" />
                <span>Tra cứu nhanh phép còn lại ({targetYear})</span>
              </h2>
              <p className="text-[11px] text-zinc-500">
                Đồng bộ trực tiếp với Bảng Phép Năm (ưu tiên trừ Tồn 31/03 → Thâm niên → Phép năm cộng dồn).
              </p>
            </div>
            <Link to="/leave-ledger">
              <Button variant="outline" size="sm">
                Mở Bảng Phép đầy đủ
              </Button>
            </Link>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-400" />
            <Input
              value={leaveQuery}
              onChange={(e) => setLeaveQuery(e.target.value)}
              placeholder="Gõ tên nhân viên hoặc mã NV để xem ngay số phép còn lại..."
              className="h-10 pl-9 text-sm"
            />
          </div>

          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {searchingLeave && leaveResults.length === 0 ? (
              <div className="col-span-full py-4 text-center text-xs text-zinc-500">
                Đang tra cứu...
              </div>
            ) : leaveResults.length === 0 ? (
              <div className="col-span-full py-4 text-center text-xs text-zinc-500">
                Không tìm thấy nhân sự phù hợp.
              </div>
            ) : (
              leaveResults.slice(0, debouncedQuery ? 12 : 6).map((item) => (
                <div
                  key={item.employeeId}
                  className="rounded-lg border border-zinc-200 bg-zinc-50/70 p-3 text-xs space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-zinc-950">{item.fullName}</div>
                      <div className="text-[11px] text-zinc-500">
                        #{item.employeeCode} · {item.departmentCode} · {item.position}
                      </div>
                    </div>
                    <Badge
                      tone={item.availableNow < 0 ? 'danger' : 'success'}
                      className="shrink-0 tabular-nums font-bold"
                    >
                      Còn {formatNum(item.availableNow)} ngày
                    </Badge>
                  </div>

                  <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-zinc-600 tabular-nums">
                    <span>Tồn 31/03: <strong>{formatNum(item.remCarryOver)}</strong></span>
                    <span>Thâm niên: <strong>{formatNum(item.remSeniority)}</strong></span>
                    <span>P.Năm tích lũy: <strong>{formatNum(item.remAccruedAnnual)}</strong></span>
                    <span>Cả năm còn: <strong>{formatNum(item.fullYearRemaining)}</strong></span>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Upcoming Company Events & Holidays */}
        {canViewCalendar && (upcomingCalendar?.events?.length ?? 0) > 0 && (
          <section className="rounded-xl border border-zinc-200 bg-white p-4 shadow-2xs">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CalendarHeart className="h-4 w-4 text-primary" />
                <h2 className="text-sm font-bold text-zinc-950">Lịch sự kiện & Ngày lễ sắp tới</h2>
              </div>
              <Link
                to="/calendar"
                className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
              >
                Mở cuốn lịch <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {upcomingCalendar!.events.slice(0, 3).map((ev) => {
                const cKey = getEventColor(ev);
                const style = COLOR_STYLES[cKey];
                const meta = EVENT_TYPE_MAP[ev.eventType];
                const Icon = meta.icon;
                const countdown = getCountdownLabel(ev.startDate, ev.endDate, todayLocalYmd);
                return (
                  <Link
                    key={ev.id}
                    to="/calendar"
                    className={cn(
                      'flex items-start gap-2.5 rounded-xl border border-l-4 p-3 transition-all hover:shadow-xs',
                      style.cardBg,
                      style.borderLeft,
                      'border-zinc-200/80'
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={cn(
                            'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold',
                            style.badge
                          )}
                        >
                          <Icon className="h-3 w-3" />
                          {meta.shortLabel}
                        </span>
                        <span
                          className={cn(
                            'rounded-full px-1.5 py-0.5 text-[10px] font-semibold',
                            countdown.tone === 'today' || countdown.tone === 'ongoing'
                              ? 'bg-emerald-100 text-emerald-700'
                              : countdown.tone === 'soon'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-white/90 text-zinc-600'
                          )}
                        >
                          {countdown.label}
                        </span>
                      </div>
                      <div className="mt-1.5 truncate text-xs font-bold text-zinc-900">
                        {ev.title}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-zinc-600">
                        <span>{formatEventDateRange(ev.startDate, ev.endDate)}</span>
                        <span>·</span>
                        <span className="truncate">
                          {ev.isCompanyWide
                            ? 'Toàn công ty'
                            : ev.departments.map((d) => d.code).join(', ')}
                        </span>
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>
        )}

        {/* Today's Off & Working Lists */}
        <section
          id="today-lists"
          className="rounded-xl border border-zinc-200 bg-white shadow-2xs overflow-hidden"
        >
          <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-2.5">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setTodayTab('off');
                  setSearchParams({ tab: 'off' }, { replace: true });
                }}
                className={cn(
                  'rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors',
                  todayTab === 'off'
                    ? 'bg-orange-600 text-white'
                    : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'
                )}
              >
                Ai nghỉ hôm nay ({todayData?.offList.length ?? 0})
              </button>
              <button
                type="button"
                onClick={() => {
                  setTodayTab('working');
                  setSearchParams({ tab: 'working' }, { replace: true });
                }}
                className={cn(
                  'rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors',
                  todayTab === 'working'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'
                )}
              >
                Ai đi làm ({todayData?.workingList.length ?? 0})
              </button>
            </div>
            <Link to="/schedules" className="text-xs font-medium text-emerald-700 hover:underline">
              Xem lịch tuần →
            </Link>
          </div>

          <div className="divide-y divide-zinc-100">
            {loadingToday ? (
              <div className="py-10 text-center text-xs text-zinc-500">Đang tải quân số hôm nay...</div>
            ) : todayTab === 'off' ? (
              (todayData?.offList.length ?? 0) === 0 ? (
                <div className="py-10 text-center text-xs text-zinc-500">
                  Hôm nay chưa ghi nhận nhân sự nào nghỉ.
                </div>
              ) : (
                todayData!.offList.map((emp) => (
                  <div
                    key={emp.employeeId}
                    className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-sm text-zinc-950">{emp.fullName}</span>
                        <Badge tone="neutral">{emp.departmentCode}</Badge>
                        <Badge tone="warning">
                          {emp.shiftCode} — {emp.shiftLabel}
                        </Badge>
                      </div>
                      <div className="mt-1 text-xs text-zinc-600">
                        {emp.reason ? (
                          <span>
                            <strong>Lý do:</strong> {emp.reason}
                          </span>
                        ) : (
                          <span className="text-zinc-400">
                            {emp.shiftCode === 'NT' ? 'Nghỉ tuần theo lịch' : 'Chưa ghi chú lý do'}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="text-[11px] font-mono text-zinc-400">
                      #{emp.employeeCode} · {emp.position}
                    </div>
                  </div>
                ))
              )
            ) : (todayData?.workingList.length ?? 0) === 0 ? (
              <div className="py-10 text-center text-xs text-zinc-500">
                Chưa có dữ liệu nhân sự đi làm hôm nay.
              </div>
            ) : (
              todayData!.workingList.map((emp) => (
                <div
                  key={emp.employeeId}
                  className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-sm text-zinc-950">{emp.fullName}</span>
                      <Badge tone="neutral">{emp.departmentCode}</Badge>
                    </div>
                    <div className="text-[11px] text-zinc-500">
                      #{emp.employeeCode} · {emp.position}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Badge tone="success">Ca: {emp.shiftCode}</Badge>
                    {emp.hasLunch && <Badge tone="info">Trưa</Badge>}
                    {emp.hasDinner && <Badge tone="info">Tối</Badge>}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

function DashboardKpi({
  icon: Icon,
  label,
  value,
  sub,
  tone,
}: {
  icon: typeof Users;
  label: string;
  value: string | number;
  sub: string;
  tone: 'emerald' | 'orange' | 'sky' | 'violet';
}) {
  const styles =
    tone === 'emerald'
      ? 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
      : tone === 'orange'
        ? 'border-orange-200 bg-orange-50/70 text-orange-950'
        : tone === 'sky'
          ? 'border-sky-200 bg-sky-50/70 text-sky-950'
          : 'border-violet-200 bg-violet-50/70 text-violet-950';

  return (
    <div className={cn('rounded-xl border p-3.5 shadow-2xs', styles)}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium opacity-80">{label}</span>
        <Icon className="h-4 w-4 opacity-70" />
      </div>
      <div className="mt-1.5 text-2xl font-bold tabular-nums">{value}</div>
      {sub && <div className="mt-0.5 text-[11px] opacity-75">{sub}</div>}
    </div>
  );
}
