import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Building2,
  Calendar as CalendarIcon,
  CalendarCheck2,
  CalendarHeart,
  CalendarRange,
  Clock,
  Eye,
  Flag,
  Globe2,
  LayoutGrid,
  List,
  MapPin,
  Pencil,
  Pin,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import { toast } from 'sonner';
import { http, getApiErrorMessage } from '@/api/http';
import { useAuth } from '@/stores/auth.context';
import { hasPermission } from '@/lib/permissions';
import { cn } from '@/lib/utils';
import { Badge, Button, Input, Modal } from '@/components/ui/primitives';
import type {
  CalendarEventType,
  CalendarEventsResponse,
  CalendarHolidaysResponse,
  CalendarUpcomingResponse,
  CompanyCalendarEvent,
  Department,
} from '@/types';
import {
  buildMonthGrid,
  COLOR_STYLES,
  EVENT_TYPE_LIST,
  EVENT_TYPE_MAP,
  eventCoversDate,
  formatEventDateRange,
  formatFullDateHeadingVi,
  getCountdownLabel,
  getEventColor,
  getEventSticker,
  getTodayLocalYmd,
  toYmd,
  WEEKDAY_SHORT_VN,
} from './calendarMeta';
import { CalendarEventModal, type CalendarEventFormPayload } from './CalendarEventModal';
import { SeasonalCalendarBanner } from './SeasonalCalendarBanner';
import { MonthSpanningGrid } from './MonthSpanningGrid';
import { YearOverviewGrid } from './YearOverviewGrid';

function Card({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn('rounded-2xl border border-zinc-200 bg-white shadow-2xs', className)}>
      {children}
    </div>
  );
}

/** Hand-drawn wavy SVG underline doodle for selected-day header */
function WavyUnderline({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 180 10"
      fill="none"
      className={cn('h-2.5 w-32 text-primary/60', className)}
      aria-hidden="true"
    >
      <path
        d="M2 6 C14 1, 26 9, 38 5 C50 1, 62 9, 74 5 C86 1, 98 9, 110 5 C122 1, 134 9, 146 5 C158 1, 170 8, 178 4"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

type MainTab = 'CALENDAR' | 'HOLIDAYS';
type CalendarViewMode = 'GRID' | 'LIST' | 'YEAR';

const MONTH_OPTIONS = Array.from({ length: 12 }, (_, i) => i + 1);
const YEAR_OPTIONS = [2025, 2026, 2027, 2028, 2029, 2030];

export function CompanyCalendarPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const canManage = hasPermission(user, 'calendar.manage');
  const todayYmd = useMemo(() => getTodayLocalYmd(), []);
  const nowParts = useMemo(() => {
    const [y, m] = todayYmd.split('-').map(Number);
    return { year: y || 2027, month: m || 1 };
  }, [todayYmd]);

  const initialTab = searchParams.get('tab') === 'HOLIDAYS' ? 'HOLIDAYS' : 'CALENDAR';
  const [activeTab, setActiveTab] = useState<MainTab>(initialTab);
  const [viewMode, setViewMode] = useState<CalendarViewMode>('GRID');

  // Month/Year navigation state
  const [currentYear, setCurrentYear] = useState<number>(nowParts.year);
  const [currentMonth, setCurrentMonth] = useState<number>(nowParts.month);
  const [selectedDate, setSelectedDate] = useState<string>(todayYmd);

  // Filters
  const [typeFilter, setTypeFilter] = useState<CalendarEventType | 'ALL'>('ALL');
  const [deptFilter, setDeptFilter] = useState<string>('ALL');
  const [searchText, setSearchText] = useState<string>('');

  // Holiday tab year
  const [holidayYear, setHolidayYear] = useState<number>(nowParts.year);
  const [holidayDeptFilter, setHolidayDeptFilter] = useState<string>('ALL');

  // Modals
  const [formOpen, setFormOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<CompanyCalendarEvent | null>(null);
  const [defaultModalDate, setDefaultModalDate] = useState<string>(todayYmd);
  const [defaultModalType, setDefaultModalType] = useState<CalendarEventType>('COMPANY_EVENT');
  const [detailEvent, setDetailEvent] = useState<CompanyCalendarEvent | null>(null);
  const [applyModalHoliday, setApplyModalHoliday] = useState<CompanyCalendarEvent | null>(null);
  const [applyOverwrite, setApplyOverwrite] = useState(false);

  const switchTab = (next: MainTab) => {
    setActiveTab(next);
    const params = new URLSearchParams(searchParams);
    if (next === 'HOLIDAYS') params.set('tab', 'HOLIDAYS');
    else params.delete('tab');
    setSearchParams(params, { replace: true });
  };

  // Departments list
  const { data: departments = [] } = useQuery<Department[]>({
    queryKey: ['departments-list'],
    queryFn: async () => {
      const res = await http.get('/departments');
      return res.data.data;
    },
    staleTime: 5 * 60 * 1000,
  });

  // Calendar events for current month (GRID/LIST) or entire year (YEAR)
  const { data: eventsData, isFetching: eventsFetching } = useQuery<CalendarEventsResponse>({
    queryKey: [
      'calendar-events',
      currentYear,
      viewMode === 'YEAR' ? 'ALL_YEAR' : currentMonth,
      typeFilter,
      deptFilter,
      searchText,
    ],
    queryFn: async () => {
      const res = await http.get('/calendar/events', {
        params: {
          year: currentYear,
          ...(viewMode !== 'YEAR' ? { month: currentMonth } : {}),
          ...(typeFilter !== 'ALL' ? { eventType: typeFilter } : {}),
          ...(deptFilter !== 'ALL' ? { departmentId: deptFilter } : {}),
          ...(searchText.trim() ? { search: searchText.trim() } : {}),
        },
      });
      return res.data.data;
    },
    placeholderData: keepPreviousData,
  });

  // Upcoming events for sidebar
  const { data: upcomingData } = useQuery<CalendarUpcomingResponse>({
    queryKey: ['calendar-upcoming', deptFilter],
    queryFn: async () => {
      const res = await http.get('/calendar/upcoming', {
        params: {
          limit: 8,
          ...(deptFilter !== 'ALL' && deptFilter !== 'COMPANY_WIDE'
            ? { departmentId: deptFilter }
            : {}),
        },
      });
      return res.data.data;
    },
    placeholderData: keepPreviousData,
  });

  // Holidays for Holiday Config tab
  const { data: holidaysData, isFetching: holidaysFetching } = useQuery<CalendarHolidaysResponse>({
    queryKey: ['calendar-holidays', holidayYear, holidayDeptFilter],
    queryFn: async () => {
      const res = await http.get('/calendar/holidays', {
        params: {
          year: holidayYear,
          ...(holidayDeptFilter !== 'ALL' ? { departmentId: holidayDeptFilter } : {}),
        },
      });
      return res.data.data;
    },
    placeholderData: keepPreviousData,
  });

  const invalidateCalendarQueries = () => {
    void queryClient.invalidateQueries({ queryKey: ['calendar-events'] });
    void queryClient.invalidateQueries({ queryKey: ['calendar-holidays'] });
    void queryClient.invalidateQueries({ queryKey: ['calendar-upcoming'] });
    void queryClient.invalidateQueries({ queryKey: ['weekly-schedule'] });
  };

  const saveMutation = useMutation({
    mutationFn: async ({
      id,
      payload,
    }: {
      id?: string;
      payload: CalendarEventFormPayload;
    }) => {
      if (id) {
        const res = await http.put(`/calendar/events/${id}`, payload);
        return res.data.data as CompanyCalendarEvent;
      }
      const res = await http.post('/calendar/events', payload);
      return res.data.data as CompanyCalendarEvent;
    },
    onSuccess: (saved) => {
      toast.success(
        editingEvent ? `Đã cập nhật "${saved.title}"` : `Đã thêm "${saved.title}" vào lịch`
      );
      setFormOpen(false);
      setEditingEvent(null);
      setDetailEvent(null);
      invalidateCalendarQueries();
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await http.delete(`/calendar/events/${id}`);
      return id;
    },
    onSuccess: () => {
      toast.success('Đã xóa khỏi cuốn lịch');
      setDetailEvent(null);
      invalidateCalendarQueries();
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const seedHolidaysMutation = useMutation({
    mutationFn: async (year: number) => {
      const res = await http.post('/calendar/holidays/seed-vn', {
        year,
        isCompanyWide: true,
        departmentIds: [],
      });
      return res.data.data as { year: number; createdCount: number; skippedCount: number };
    },
    onSuccess: (res) => {
      if (res.createdCount > 0) {
        toast.success(
          `Đã khởi tạo ${res.createdCount} đợt ngày lễ VN năm ${res.year}${res.skippedCount > 0 ? ` (bỏ qua ${res.skippedCount} đã có)` : ''}`
        );
      } else {
        toast.info(`Các ngày lễ VN năm ${res.year} đã có đầy đủ.`);
      }
      invalidateCalendarQueries();
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const applyScheduleMutation = useMutation({
    mutationFn: async ({ id, overwriteExisting }: { id: string; overwriteExisting: boolean }) => {
      const res = await http.post(`/calendar/holidays/${id}/apply-schedule`, {
        overwriteExisting,
      });
      return res.data.data as {
        created: number;
        updated: number;
        skipped: number;
        employeeCount: number;
        dayCount: number;
      };
    },
    onSuccess: (res) => {
      toast.success(
        `Đã điền NL cho ${res.employeeCount} NV (${res.dayCount} ngày): thêm mới ${res.created}, cập nhật ${res.updated}, giữ nguyên ${res.skipped}.`
      );
      setApplyModalHoliday(null);
      setApplyOverwrite(false);
      invalidateCalendarQueries();
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const events = eventsData?.events ?? [];
  const upcomingEvents = upcomingData?.events ?? [];
  const holidays = holidaysData?.holidays ?? [];
  const holidaySummary = holidaysData?.summary;

  const gridCells = useMemo(
    () => buildMonthGrid(currentYear, currentMonth, todayYmd),
    [currentYear, currentMonth, todayYmd]
  );

  // Events strictly overlapping the displayed month for stats & List view
  const monthStartYmd = toYmd(currentYear, currentMonth, 1);
  const monthEndYmd = toYmd(
    currentYear,
    currentMonth,
    new Date(currentYear, currentMonth, 0).getDate()
  );
  const monthListEvents = useMemo(
    () => events.filter((ev) => ev.startDate <= monthEndYmd && ev.endDate >= monthStartYmd),
    [events, monthStartYmd, monthEndYmd]
  );
  const monthHolidayCount = useMemo(
    () => monthListEvents.filter((ev) => ev.eventType === 'HOLIDAY').length,
    [monthListEvents]
  );
  const monthNonHolidayCount = monthListEvents.length - monthHolidayCount;

  const selectedDayEvents = useMemo(
    () => events.filter((ev) => eventCoversDate(ev, selectedDate)),
    [events, selectedDate]
  );

  const goPrevMonth = () => {
    if (viewMode === 'YEAR') {
      setCurrentYear((y) => y - 1);
      return;
    }
    if (currentMonth === 1) {
      setCurrentMonth(12);
      setCurrentYear((y) => y - 1);
    } else {
      setCurrentMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    if (viewMode === 'YEAR') {
      setCurrentYear((y) => y + 1);
      return;
    }
    if (currentMonth === 12) {
      setCurrentMonth(1);
      setCurrentYear((y) => y + 1);
    } else {
      setCurrentMonth((m) => m + 1);
    }
  };

  const goToday = () => {
    setCurrentYear(nowParts.year);
    setCurrentMonth(nowParts.month);
    setSelectedDate(todayYmd);
  };

  const jumpToEvent = (ev: CompanyCalendarEvent) => {
    const [y, m] = ev.startDate.split('-').map(Number);
    if (y && m) {
      setCurrentYear(y);
      setCurrentMonth(m);
    }
    setSelectedDate(ev.startDate);
    setActiveTab('CALENDAR');
    if (viewMode === 'YEAR') setViewMode('GRID');
  };

  const openCreateModal = (dateYmd = selectedDate, type: CalendarEventType = 'COMPANY_EVENT') => {
    setEditingEvent(null);
    setDefaultModalDate(dateYmd);
    setDefaultModalType(type);
    setFormOpen(true);
  };

  const openEditModal = (ev: CompanyCalendarEvent) => {
    setDetailEvent(null);
    setEditingEvent(ev);
    setDefaultModalDate(ev.startDate);
    setDefaultModalType(ev.eventType);
    setFormOpen(true);
  };

  const confirmDelete = (ev: CompanyCalendarEvent) => {
    if (window.confirm(`Xóa "${ev.title}" khỏi lịch công ty?`)) {
      deleteMutation.mutate(ev.id);
    }
  };

  return (
    <div className="space-y-4 overflow-x-hidden">
      {/* Top Page Title & Tab Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-rose-500 via-amber-400 to-emerald-500 text-white shadow-sm">
            <CalendarHeart className="h-5 w-5" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg font-extrabold tracking-tight text-zinc-900">
              Lịch Sự kiện & Ngày lễ
            </h1>
            {!canManage && (
              <span className="inline-flex items-center gap-1 rounded-full border border-zinc-200 bg-zinc-50 px-2.5 py-0.5 text-[11px] font-medium text-zinc-600">
                <Eye className="h-3 w-3" />
                Chỉ xem · HCNS quản lý
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Tabs */}
          <div className="inline-flex rounded-xl border border-zinc-200 bg-zinc-100/90 p-1">
            <button
              type="button"
              onClick={() => switchTab('CALENDAR')}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-all',
                activeTab === 'CALENDAR'
                  ? 'bg-white text-zinc-900 shadow-sm'
                  : 'text-zinc-600 hover:text-zinc-900'
              )}
            >
              <CalendarIcon className="h-3.5 w-3.5" />
              Cuốn lịch sự kiện
            </button>
            <button
              type="button"
              onClick={() => switchTab('HOLIDAYS')}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-all',
                activeTab === 'HOLIDAYS'
                  ? 'bg-white text-rose-700 shadow-sm'
                  : 'text-zinc-600 hover:text-zinc-900'
              )}
            >
              <Flag className="h-3.5 w-3.5" />
              Cấu hình Ngày lễ
              {holidaySummary && holidaySummary.totalPeriods > 0 && (
                <span className="rounded-full bg-rose-100 px-1.5 py-0.2 text-[10px] font-bold text-rose-700">
                  {holidaySummary.totalPeriods}
                </span>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* ==================== TAB 1: CUỐN LỊCH SỰ KIỆN ==================== */}
      {activeTab === 'CALENDAR' && (
        <div className="space-y-4">
          {/* Illustrated 4-Season Banner */}
          <SeasonalCalendarBanner
            month={currentMonth}
            year={currentYear}
            monthOptions={MONTH_OPTIONS}
            yearOptions={YEAR_OPTIONS}
            eventCount={viewMode === 'YEAR' ? events.filter((e) => e.eventType !== 'HOLIDAY').length : monthNonHolidayCount}
            holidayCount={viewMode === 'YEAR' ? events.filter((e) => e.eventType === 'HOLIDAY').length : monthHolidayCount}
            isFetching={eventsFetching}
            canManage={canManage}
            onPrevMonth={goPrevMonth}
            onNextMonth={goNextMonth}
            onToday={goToday}
            onMonthChange={(m) => {
              setCurrentMonth(m);
              if (viewMode === 'YEAR') setViewMode('GRID');
            }}
            onYearChange={setCurrentYear}
            onAddEvent={() => openCreateModal(selectedDate, 'COMPANY_EVENT')}
          />

          {/* Compact Filter & View Switcher Bar */}
          <Card className="p-3">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              {/* Category filter chips with emoji stickers */}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setTypeFilter('ALL')}
                  className={cn(
                    'rounded-full border px-2.5 py-1 text-[11px] font-bold transition-all',
                    typeFilter === 'ALL'
                      ? 'border-zinc-900 bg-zinc-900 text-white shadow-xs'
                      : 'border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50'
                  )}
                >
                  ✨ Tất cả
                </button>
                {EVENT_TYPE_LIST.map((item) => {
                  const active = typeFilter === item.type;
                  const style = COLOR_STYLES[item.defaultColor];
                  return (
                    <button
                      key={item.type}
                      type="button"
                      onClick={() => setTypeFilter(item.type)}
                      className={cn(
                        'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold transition-all',
                        active
                          ? cn(style.bar, 'shadow-sm')
                          : 'border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50'
                      )}
                    >
                      <span>{item.defaultSticker}</span>
                      {item.shortLabel}
                    </button>
                  );
                })}
              </div>

              {/* Search, Dept Filter & 3 View Modes */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-400" />
                  <Input
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    placeholder="Tìm sự kiện..."
                    className="h-8 w-36 pl-8 text-xs sm:w-44"
                  />
                </div>

                <select
                  value={deptFilter}
                  onChange={(e) => setDeptFilter(e.target.value)}
                  className="h-8 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-700 focus:border-primary focus:outline-none"
                >
                  <option value="ALL">Tất cả bộ phận</option>
                  <option value="COMPANY_WIDE">Chỉ Toàn công ty</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code} — {d.name}
                    </option>
                  ))}
                </select>

                <div className="inline-flex rounded-xl border border-zinc-200 bg-zinc-100 p-0.5">
                  <button
                    type="button"
                    onClick={() => setViewMode('GRID')}
                    className={cn(
                      'inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold transition-all',
                      viewMode === 'GRID'
                        ? 'bg-white text-zinc-900 shadow-xs'
                        : 'text-zinc-600 hover:text-zinc-900'
                    )}
                    title="Lưới tháng"
                  >
                    <LayoutGrid className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Tháng</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('LIST')}
                    className={cn(
                      'inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold transition-all',
                      viewMode === 'LIST'
                        ? 'bg-white text-zinc-900 shadow-xs'
                        : 'text-zinc-600 hover:text-zinc-900'
                    )}
                    title="Danh sách tháng"
                  >
                    <List className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Danh sách</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('YEAR')}
                    className={cn(
                      'inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold transition-all',
                      viewMode === 'YEAR'
                        ? 'bg-white text-zinc-900 shadow-xs'
                        : 'text-zinc-600 hover:text-zinc-900'
                    )}
                    title="Toàn bộ 12 tháng trong năm"
                  >
                    <CalendarRange className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Cả năm</span>
                  </button>
                </div>
              </div>
            </div>
          </Card>

          {/* YEAR OVERVIEW (full width 12-month grid) */}
          {viewMode === 'YEAR' ? (
            <YearOverviewGrid
              year={currentYear}
              todayYmd={todayYmd}
              events={events}
              onPickDate={(y, m, ymd) => {
                setCurrentYear(y);
                setCurrentMonth(m);
                setSelectedDate(ymd);
                setViewMode('GRID');
              }}
            />
          ) : (
            /* 2-Column Layout for GRID & LIST views */
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_330px]">
              {/* LEFT: Month Spanning Grid OR List View */}
              {viewMode === 'GRID' ? (
                <MonthSpanningGrid
                  gridCells={gridCells}
                  events={events}
                  selectedDate={selectedDate}
                  canManage={canManage}
                  onSelectDate={setSelectedDate}
                  onSelectEvent={(ev, ymd) => {
                    setSelectedDate(ymd);
                    setDetailEvent(ev);
                  }}
                  onQuickCreate={(ymd) => openCreateModal(ymd, 'COMPANY_EVENT')}
                />
              ) : (
                <Card className="p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="text-sm font-extrabold text-zinc-900">
                      Sự kiện Tháng {currentMonth}/{currentYear} ({monthListEvents.length})
                    </h2>
                  </div>
                  {monthListEvents.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-14 text-center">
                      <span className="mb-2 text-4xl">🗓️</span>
                      <p className="text-sm font-semibold text-zinc-600">
                        Chưa có sự kiện trong tháng {currentMonth}/{currentYear}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {monthListEvents.map((ev) => {
                        const cKey = getEventColor(ev);
                        const style = COLOR_STYLES[cKey];
                        const meta = EVENT_TYPE_MAP[ev.eventType];
                        const sticker = getEventSticker(ev);
                        return (
                          <div
                            key={ev.id}
                            onClick={() => setDetailEvent(ev)}
                            className={cn(
                              'flex cursor-pointer flex-wrap items-start justify-between gap-3 rounded-2xl border border-l-[5px] p-3.5 transition-all hover:-translate-y-0.5 hover:shadow-md',
                              style.cardBg,
                              style.borderLeft,
                              'border-zinc-200/90'
                            )}
                          >
                            <div className="min-w-0 flex-1 space-y-1.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={cn(
                                    'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold',
                                    style.bar
                                  )}
                                >
                                  <span>{sticker}</span>
                                  {meta.shortLabel}
                                </span>
                                <span className="text-xs font-bold text-zinc-700">
                                  {formatEventDateRange(ev.startDate, ev.endDate)}
                                </span>
                                {!ev.isAllDay && ev.startTime && (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-white/80 px-2 py-0.5 text-[11px] font-medium text-zinc-600">
                                    <Clock className="h-3 w-3" />
                                    {ev.startTime}
                                    {ev.endTime ? ` – ${ev.endTime}` : ''}
                                  </span>
                                )}
                                {ev.isPinned && <Pin className="h-3.5 w-3.5 text-amber-500" />}
                              </div>
                              <h3 className="text-sm font-extrabold text-zinc-900">{ev.title}</h3>
                              {ev.description && (
                                <p className="line-clamp-2 text-xs text-zinc-600">
                                  {ev.description}
                                </p>
                              )}
                              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                {ev.isCompanyWide ? (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-semibold text-zinc-700">
                                    <Globe2 className="h-3 w-3 text-emerald-600" />
                                    Toàn công ty
                                  </span>
                                ) : (
                                  ev.departments.map((d) => (
                                    <span
                                      key={d.id}
                                      className="rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-semibold text-zinc-700"
                                    >
                                      {d.code}
                                    </span>
                                  ))
                                )}
                                {ev.location && (
                                  <span className="inline-flex items-center gap-1 text-[11px] text-zinc-600">
                                    <MapPin className="h-3 w-3" />
                                    {ev.location}
                                  </span>
                                )}
                              </div>
                            </div>

                            {canManage && (
                              <div
                                className="flex items-center gap-1"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => openEditModal(ev)}
                                  title="Sửa"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => confirmDelete(ev)}
                                  title="Xóa"
                                  className="text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </Card>
              )}

              {/* RIGHT PANEL: Mini Calendar + Selected Day Detail + Upcoming */}
              <div className="space-y-4">
                {/* Mini Calendar (Desktop sidebar only — mobile already shows dot calendar above) */}
                <Card className="hidden p-3.5 md:block">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs font-extrabold text-zinc-800">
                      Tháng {currentMonth}/{currentYear}
                    </span>
                    <button
                      type="button"
                      onClick={goToday}
                      className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-bold text-primary hover:bg-primary/20"
                    >
                      Về hôm nay
                    </button>
                  </div>
                  <div className="mb-1 grid grid-cols-7 text-center">
                    {WEEKDAY_SHORT_VN.map((w, idx) => (
                      <span
                        key={w}
                        className={cn(
                          'text-[10px] font-bold',
                          idx === 6 ? 'text-rose-500' : 'text-zinc-400'
                        )}
                      >
                        {w}
                      </span>
                    ))}
                  </div>
                  <div className="grid grid-cols-7 gap-0.5">
                    {gridCells.map((cell) => {
                      const dayEvents = events.filter((ev) => eventCoversDate(ev, cell.ymd));
                      const hasHoliday = dayEvents.some((ev) => ev.eventType === 'HOLIDAY');
                      const isSelected = selectedDate === cell.ymd;
                      return (
                        <button
                          key={cell.ymd}
                          type="button"
                          onClick={() => setSelectedDate(cell.ymd)}
                          className={cn(
                            'relative flex h-8 flex-col items-center justify-center rounded-lg text-[11px] font-semibold transition-all',
                            !cell.inCurrentMonth && 'text-zinc-300',
                            cell.inCurrentMonth && !isSelected && !cell.isToday && !hasHoliday && !cell.isSunday && 'text-zinc-700 hover:bg-zinc-100',
                            cell.inCurrentMonth && (hasHoliday || cell.isSunday) && !isSelected && !cell.isToday && 'text-rose-600 hover:bg-rose-50',
                            hasHoliday && cell.inCurrentMonth && !isSelected && !cell.isToday && 'bg-rose-50',
                            cell.isToday && !isSelected && 'bg-emerald-100 text-emerald-800 font-extrabold',
                            isSelected && 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-sm font-extrabold'
                          )}
                        >
                          <span className="leading-none">{cell.day}</span>
                          {dayEvents.length > 0 && (
                            <span className="mt-0.5 flex gap-0.5">
                              {dayEvents.slice(0, 3).map((ev) => (
                                <span
                                  key={ev.id}
                                  className={cn(
                                    'h-1 w-1 rounded-full',
                                    isSelected ? 'bg-white' : COLOR_STYLES[getEventColor(ev)].dot
                                  )}
                                />
                              ))}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </Card>

                {/* Selected Day Card with Hand-drawn Wavy Underline */}
                <Card className="p-4">
                  <div className="flex items-start justify-between gap-2 pb-2">
                    <div>
                      <div className="text-[10px] font-extrabold uppercase tracking-wider text-primary">
                        Ngày đang chọn
                      </div>
                      <h2 className="mt-0.5 text-sm font-extrabold text-zinc-900">
                        {formatFullDateHeadingVi(selectedDate)}
                      </h2>
                      <WavyUnderline className="mt-0.5" />
                    </div>
                    {canManage && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => openCreateModal(selectedDate, 'COMPANY_EVENT')}
                        className="h-7 px-2 text-xs"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Thêm
                      </Button>
                    )}
                  </div>

                  <div className="mt-2 space-y-2.5">
                    {selectedDayEvents.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-zinc-200 bg-zinc-50/60 py-6 text-center">
                        <span className="text-2xl">🌤️</span>
                        <p className="mt-1 text-xs font-medium text-zinc-500">
                          Ngày bình thường · Chưa có sự kiện nào
                        </p>
                      </div>
                    ) : (
                      selectedDayEvents.map((ev) => {
                        const cKey = getEventColor(ev);
                        const style = COLOR_STYLES[cKey];
                        const meta = EVENT_TYPE_MAP[ev.eventType];
                        const sticker = getEventSticker(ev);
                        return (
                          <div
                            key={ev.id}
                            onClick={() => setDetailEvent(ev)}
                            className={cn(
                              'cursor-pointer rounded-2xl border border-l-[5px] p-3 transition-all hover:-translate-y-0.5 hover:shadow-sm',
                              style.cardBg,
                              style.borderLeft,
                              'border-zinc-200/80'
                            )}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span
                                className={cn(
                                  'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold',
                                  style.bar
                                )}
                              >
                                <span>{sticker}</span>
                                {meta.shortLabel}
                              </span>
                              {canManage && (
                                <div
                                  className="flex items-center gap-0.5"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <button
                                    type="button"
                                    onClick={() => openEditModal(ev)}
                                    className="rounded-md p-1 text-zinc-500 hover:bg-white hover:text-zinc-900"
                                    title="Chỉnh sửa"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => confirmDelete(ev)}
                                    className="rounded-md p-1 text-zinc-500 hover:bg-white hover:text-rose-600"
                                    title="Xóa"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              )}
                            </div>

                            <div className="mt-1.5 text-sm font-extrabold text-zinc-900">
                              {ev.title}
                            </div>

                            <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] font-medium text-zinc-600">
                              <span>{formatEventDateRange(ev.startDate, ev.endDate)}</span>
                              {!ev.isAllDay && ev.startTime && (
                                <span className="inline-flex items-center gap-1">
                                  <Clock className="h-3 w-3" />
                                  {ev.startTime}
                                  {ev.endTime ? `–${ev.endTime}` : ''}
                                </span>
                              )}
                              {ev.location && (
                                <span className="inline-flex items-center gap-1">
                                  <MapPin className="h-3 w-3" />
                                  {ev.location}
                                </span>
                              )}
                            </div>

                            {ev.description && (
                              <p className="mt-1.5 line-clamp-3 text-xs text-zinc-600">
                                {ev.description}
                              </p>
                            )}

                            <div className="mt-2 flex flex-wrap gap-1">
                              {ev.isCompanyWide ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-bold text-zinc-700">
                                  <Globe2 className="h-3 w-3 text-emerald-600" />
                                  Toàn công ty
                                </span>
                              ) : (
                                ev.departments.map((d) => (
                                  <span
                                    key={d.id}
                                    className="rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-bold text-zinc-700"
                                  >
                                    {d.code}
                                  </span>
                                ))
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </Card>

                {/* Upcoming Events Card */}
                <Card className="p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <Sparkles className="h-4 w-4 text-amber-500" />
                      <h2 className="text-sm font-extrabold text-zinc-900">Sắp diễn ra</h2>
                    </div>
                    <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-bold text-zinc-600">
                      {upcomingEvents.length} mục
                    </span>
                  </div>

                  {upcomingEvents.length === 0 ? (
                    <p className="py-4 text-center text-xs text-zinc-500">
                      Chưa có sự kiện hoặc ngày lễ sắp tới.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {upcomingEvents.map((ev) => {
                        const cKey = getEventColor(ev);
                        const style = COLOR_STYLES[cKey];
                        const sticker = getEventSticker(ev);
                        const countdown = getCountdownLabel(ev.startDate, ev.endDate, todayYmd);
                        return (
                          <button
                            key={ev.id}
                            type="button"
                            onClick={() => jumpToEvent(ev)}
                            className={cn(
                              'flex w-full items-center gap-2.5 rounded-xl border border-l-4 border-zinc-100 bg-zinc-50/70 p-2.5 text-left transition-all hover:border-zinc-200 hover:bg-white hover:shadow-xs',
                              style.borderLeft
                            )}
                          >
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white text-lg shadow-xs">
                              {sticker}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="truncate text-xs font-bold text-zinc-900">
                                  {ev.title}
                                </span>
                                <span
                                  className={cn(
                                    'shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold',
                                    countdown.tone === 'today' || countdown.tone === 'ongoing'
                                      ? 'bg-emerald-100 text-emerald-700'
                                      : countdown.tone === 'soon'
                                        ? 'bg-amber-100 text-amber-800'
                                        : 'bg-zinc-200/80 text-zinc-600'
                                  )}
                                >
                                  {countdown.label}
                                </span>
                              </div>
                              <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-zinc-500">
                                <span>{formatEventDateRange(ev.startDate, ev.endDate)}</span>
                                <span>·</span>
                                <span className="truncate">
                                  {ev.isCompanyWide
                                    ? 'Toàn công ty'
                                    : ev.departments.map((d) => d.code).join(', ')}
                                </span>
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </Card>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 2: CẤU HÌNH NGÀY LỄ ==================== */}
      {activeTab === 'HOLIDAYS' && (
        <div className="space-y-4">
          {/* Colorful Summary KPIs */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Card className="bg-gradient-to-br from-rose-50 via-white to-red-50/70 p-4">
              <div className="text-xs font-semibold text-rose-700/80">
                🏮 Số đợt lễ năm {holidayYear}
              </div>
              <div className="mt-1 text-2xl font-black text-rose-600">
                {holidaySummary?.totalPeriods ?? 0}
              </div>
            </Card>
            <Card className="bg-gradient-to-br from-amber-50 via-white to-orange-50/70 p-4">
              <div className="text-xs font-semibold text-amber-800/80">
                🎉 Tổng số ngày lễ
              </div>
              <div className="mt-1 text-2xl font-black text-zinc-900">
                {holidaySummary?.totalDays ?? 0}{' '}
                <span className="text-sm font-semibold text-zinc-500">ngày</span>
              </div>
            </Card>
            <Card className="bg-gradient-to-br from-emerald-50 via-white to-teal-50/70 p-4">
              <div className="text-xs font-semibold text-emerald-800/80">
                🌐 Phạm vi cấu hình
              </div>
              <div className="mt-1.5 flex items-center gap-3 text-sm font-bold text-zinc-800">
                <span className="inline-flex items-center gap-1 text-emerald-700">
                  <Globe2 className="h-4 w-4" />
                  {holidaySummary?.companyWideCount ?? 0} Toàn CT
                </span>
                <span className="text-zinc-300">|</span>
                <span className="inline-flex items-center gap-1 text-indigo-700">
                  <Building2 className="h-4 w-4" />
                  {holidaySummary?.deptSpecificCount ?? 0} Riêng BP
                </span>
              </div>
            </Card>
          </div>

          {/* Holiday Toolbar */}
          <Card className="p-3 sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={holidayYear}
                  onChange={(e) => setHolidayYear(Number(e.target.value))}
                  className="h-8 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-bold text-zinc-900 focus:border-primary focus:outline-none"
                >
                  {YEAR_OPTIONS.map((y) => (
                    <option key={y} value={y}>
                      Năm {y}
                    </option>
                  ))}
                </select>

                <select
                  value={holidayDeptFilter}
                  onChange={(e) => setHolidayDeptFilter(e.target.value)}
                  className="h-8 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-700 focus:border-primary focus:outline-none"
                >
                  <option value="ALL">Tất cả bộ phận</option>
                  <option value="COMPANY_WIDE">Chỉ Toàn công ty</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code} — {d.name}
                    </option>
                  ))}
                </select>

                {holidaysFetching && (
                  <span className="text-[11px] text-zinc-400">Đang tải...</span>
                )}
              </div>

              {canManage && (
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={seedHolidaysMutation.isPending}
                    onClick={() => seedHolidaysMutation.mutate(holidayYear)}
                  >
                    <Wand2 className="h-3.5 w-3.5 text-rose-600" />
                    {seedHolidaysMutation.isPending
                      ? 'Đang khởi tạo...'
                      : `Khởi tạo lễ VN ${holidayYear}`}
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => openCreateModal(toYmd(holidayYear, 1, 1), 'HOLIDAY')}
                  >
                    <Plus className="h-4 w-4" />
                    Thêm ngày lễ
                  </Button>
                </div>
              )}
            </div>
          </Card>

          {/* Holidays List */}
          <Card className="overflow-hidden">
            {holidays.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 text-center">
                <span className="mb-2 text-4xl">🏮</span>
                <p className="text-sm font-semibold text-zinc-700">
                  Chưa có ngày lễ năm {holidayYear}
                </p>
              </div>
            ) : (
              <>
              <div className="divide-y divide-zinc-100 md:hidden">
                {holidays.map((h) => {
                  const sticker = getEventSticker(h);
                  const style = COLOR_STYLES[getEventColor(h)];
                  return (
                    <div key={`mh-${h.id}`} className="space-y-2 p-3.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span
                            className={cn(
                              'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-lg shadow-xs',
                              style.badge
                            )}
                          >
                            {sticker}
                          </span>
                          <div className="min-w-0">
                            <div className="truncate text-sm font-bold text-zinc-900">
                              {h.title}
                            </div>
                            <div className="text-xs font-semibold text-zinc-600">
                              {formatEventDateRange(h.startDate, h.endDate)}
                            </div>
                          </div>
                        </div>
                        <Badge className="shrink-0 bg-rose-100 text-rose-700">
                          {h.dayCount} ngày
                        </Badge>
                      </div>

                      <div className="flex flex-wrap gap-1">
                        {h.isCompanyWide ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                            <Globe2 className="h-3 w-3" />
                            Toàn công ty
                          </span>
                        ) : (
                          h.departments.map((d) => (
                            <span
                              key={d.id}
                              className="rounded-full border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[11px] font-medium text-zinc-700"
                            >
                              {d.code}
                            </span>
                          ))
                        )}
                      </div>

                      {h.description && (
                        <p className="text-xs text-zinc-600">{h.description}</p>
                      )}

                      {canManage && (
                        <div className="flex items-center gap-2 pt-1">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setApplyOverwrite(false);
                              setApplyModalHoliday(h);
                            }}
                            className="h-9 flex-1 text-xs"
                          >
                            <CalendarCheck2 className="h-3.5 w-3.5 text-emerald-600" />
                            Điền NL
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => openEditModal(h)}
                            className="h-9 px-3 text-xs"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Sửa
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => confirmDelete(h)}
                            className="h-9 px-3 text-xs text-rose-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-zinc-200 bg-zinc-50 text-[11px] font-bold uppercase tracking-wider text-zinc-500">
                      <th className="px-4 py-3">Tên ngày lễ</th>
                      <th className="px-4 py-3">Thời gian</th>
                      <th className="px-4 py-3 text-center">Số ngày</th>
                      <th className="px-4 py-3">Bộ phận áp dụng</th>
                      <th className="px-4 py-3">Ghi chú</th>
                      {canManage && <th className="px-4 py-3 text-right">Thao tác</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {holidays.map((h) => {
                      const sticker = getEventSticker(h);
                      const style = COLOR_STYLES[getEventColor(h)];
                      return (
                        <tr key={h.id} className="hover:bg-rose-50/30">
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2.5">
                              <span
                                className={cn(
                                  'flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-base shadow-xs',
                                  style.badge
                                )}
                              >
                                {sticker}
                              </span>
                              <span className="font-bold text-zinc-900">{h.title}</span>
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 font-semibold text-zinc-700">
                            {formatEventDateRange(h.startDate, h.endDate)}
                          </td>
                          <td className="px-4 py-3 text-center">
                            <Badge className="bg-rose-100 text-rose-700">
                              {h.dayCount} ngày
                            </Badge>
                          </td>
                          <td className="px-4 py-3">
                            {h.isCompanyWide ? (
                              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                                <Globe2 className="h-3 w-3" />
                                Toàn công ty
                              </span>
                            ) : (
                              <div className="flex flex-wrap gap-1">
                                {h.departments.map((d) => (
                                  <span
                                    key={d.id}
                                    className="rounded-full border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[11px] font-medium text-zinc-700"
                                  >
                                    {d.code}
                                  </span>
                                ))}
                              </div>
                            )}
                          </td>
                          <td className="max-w-[260px] px-4 py-3 text-zinc-600">
                            <span className="line-clamp-2">{h.description || '—'}</span>
                          </td>
                          {canManage && (
                            <td className="whitespace-nowrap px-4 py-3 text-right">
                              <div className="inline-flex items-center gap-1">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => {
                                    setApplyOverwrite(false);
                                    setApplyModalHoliday(h);
                                  }}
                                  title="Điền mã NL vào Lịch chia ca tuần cho các bộ phận áp dụng"
                                  className="h-7 px-2 text-[11px]"
                                >
                                  <CalendarCheck2 className="h-3.5 w-3.5 text-emerald-600" />
                                  Điền NL
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => openEditModal(h)}
                                  title="Chỉnh sửa"
                                  className="h-7 w-7 p-0"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => confirmDelete(h)}
                                  title="Xóa"
                                  className="h-7 w-7 p-0 text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              </>
            )}
          </Card>
        </div>
      )}

      {/* ==================== EVENT DETAIL MODAL ==================== */}
      <Modal
        open={Boolean(detailEvent)}
        onClose={() => setDetailEvent(null)}
        title="Chi tiết Lịch sự kiện"
        maxWidth="max-w-lg"
      >
        {detailEvent &&
          (() => {
            const cKey = getEventColor(detailEvent);
            const style = COLOR_STYLES[cKey];
            const meta = EVENT_TYPE_MAP[detailEvent.eventType];
            const sticker = getEventSticker(detailEvent);
            return (
              <div className="space-y-4">
                <div className={cn('rounded-2xl border p-4 shadow-sm', style.bar)}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-full bg-white/25 px-2.5 py-0.5 text-[11px] font-bold backdrop-blur-sm">
                      <span>{sticker}</span>
                      {meta.label}
                    </span>
                    {detailEvent.isPinned && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-black/20 px-2 py-0.5 text-[10px] font-bold">
                        <Pin className="h-3 w-3" />
                        Ghim nổi bật
                      </span>
                    )}
                  </div>
                  <h3 className="mt-2.5 text-lg font-black leading-snug drop-shadow-sm">
                    {detailEvent.title}
                  </h3>
                </div>

                <div className="space-y-2.5 text-xs text-zinc-700">
                  <div className="flex items-center gap-2">
                    <CalendarIcon className="h-4 w-4 shrink-0 text-zinc-400" />
                    <span className="font-bold">
                      {formatEventDateRange(detailEvent.startDate, detailEvent.endDate)}
                    </span>
                    <span className="text-zinc-400">({detailEvent.dayCount} ngày)</span>
                    {!detailEvent.isAllDay && detailEvent.startTime && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-2 py-0.5 font-semibold">
                        <Clock className="h-3 w-3" />
                        {detailEvent.startTime}
                        {detailEvent.endTime ? ` – ${detailEvent.endTime}` : ''}
                      </span>
                    )}
                  </div>

                  {detailEvent.location && (
                    <div className="flex items-center gap-2">
                      <MapPin className="h-4 w-4 shrink-0 text-zinc-400" />
                      <span>{detailEvent.location}</span>
                    </div>
                  )}

                  <div className="flex items-start gap-2">
                    <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
                    <div className="flex flex-wrap gap-1">
                      {detailEvent.isCompanyWide ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                          <Globe2 className="h-3 w-3" />
                          Áp dụng Toàn công ty
                        </span>
                      ) : (
                        detailEvent.departments.map((d) => (
                          <span
                            key={d.id}
                            className="rounded-full border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[11px] font-medium text-zinc-700"
                          >
                            {d.code} — {d.name}
                          </span>
                        ))
                      )}
                    </div>
                  </div>

                  {detailEvent.description && (
                    <div className="whitespace-pre-wrap rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 text-xs leading-relaxed text-zinc-700">
                      {detailEvent.description}
                    </div>
                  )}

                  {detailEvent.createdBy && (
                    <div className="pt-1 text-[11px] text-zinc-400">
                      Cập nhật bởi: {detailEvent.updatedBy?.name || detailEvent.createdBy.name}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-end gap-2 border-t border-zinc-100 pt-3">
                  {canManage ? (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => confirmDelete(detailEvent)}
                        className="text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Xóa
                      </Button>
                      <Button size="sm" onClick={() => openEditModal(detailEvent)}>
                        <Pencil className="h-3.5 w-3.5" />
                        Chỉnh sửa
                      </Button>
                    </>
                  ) : (
                    <Button size="sm" variant="outline" onClick={() => setDetailEvent(null)}>
                      Đóng
                    </Button>
                  )}
                </div>
              </div>
            );
          })()}
      </Modal>

      {/* ==================== APPLY NL TO SCHEDULE MODAL (HCNS ONLY) ==================== */}
      <Modal
        open={Boolean(applyModalHoliday)}
        onClose={() => setApplyModalHoliday(null)}
        title="Điền mã Nghỉ lễ (NL) vào Lịch chia ca tuần"
        maxWidth="max-w-md"
      >
        {applyModalHoliday && (
          <div className="space-y-4">
            <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3 text-xs text-rose-900">
              <div className="font-bold">
                {getEventSticker(applyModalHoliday)} {applyModalHoliday.title}
              </div>
              <div className="mt-1">
                Thời gian:{' '}
                <strong>
                  {formatEventDateRange(applyModalHoliday.startDate, applyModalHoliday.endDate)}
                </strong>{' '}
                ({applyModalHoliday.dayCount} ngày)
              </div>
              <div className="mt-1">
                Phạm vi:{' '}
                <strong>
                  {applyModalHoliday.isCompanyWide
                    ? 'Toàn bộ bộ phận đang hoạt động'
                    : applyModalHoliday.departments.map((d) => d.code).join(', ')}
                </strong>
              </div>
            </div>

            <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-zinc-200 p-3 text-xs text-zinc-700">
              <input
                type="checkbox"
                checked={applyOverwrite}
                onChange={(e) => setApplyOverwrite(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-zinc-300 text-primary"
              />
              <span>
                <strong>Ghi đè cả các ô đã xếp ca</strong> (nếu bỏ chọn, hệ thống chỉ điền{' '}
                <code>NL</code> vào những ô còn trống).
              </span>
            </label>

            <div className="flex justify-end gap-2 border-t border-zinc-100 pt-3">
              <Button variant="outline" size="sm" onClick={() => setApplyModalHoliday(null)}>
                Hủy
              </Button>
              <Button
                size="sm"
                disabled={applyScheduleMutation.isPending}
                onClick={() =>
                  applyScheduleMutation.mutate({
                    id: applyModalHoliday.id,
                    overwriteExisting: applyOverwrite,
                  })
                }
              >
                {applyScheduleMutation.isPending ? 'Đang điền NL...' : 'Xác nhận điền NL'}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* ==================== CREATE / EDIT MODAL (HCNS ONLY) ==================== */}
      {canManage && (
        <CalendarEventModal
          open={formOpen}
          onClose={() => {
            setFormOpen(false);
            setEditingEvent(null);
          }}
          editingEvent={editingEvent}
          defaultDate={defaultModalDate}
          defaultEventType={defaultModalType}
          departments={departments}
          submitting={saveMutation.isPending}
          onSubmit={async (payload) => {
            await saveMutation.mutateAsync({ id: editingEvent?.id, payload });
          }}
        />
      )}
    </div>
  );
}
