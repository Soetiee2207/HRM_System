import { Fragment, useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarRange,
  CheckCircle2,
  CheckSquare,
  Clock,
  Download,
  ListChecks,
  Lock,
  MinusCircle,
  Pencil,
  Plus,
  Search,
  TableProperties,
  Trash2,
  Unlock,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { getApiErrorMessage, http } from '@/api/http';
import { hasPermission } from '@/lib/permissions';
import { useAuth } from '@/stores/auth.context';
import type {
  Department,
  Employee,
  OvertimeCalendarResponse,
  OvertimeRecordItem,
  OvertimeStatus,
  OvertimeSummaryResponse,
} from '@/types';
import { Badge, Button, Input, Label, Modal, Select } from '@/components/ui/primitives';
import { DateInputDMY } from '@/components/ui/DateInputDMY';
import { TimeInput24h } from '@/components/ui/TimeInput24h';
import { formatDateDMY } from '@/lib/dateFormat';
import { MobileFilterSheet } from '@/components/ui/MobileFilterSheet';
import { cn } from '@/lib/utils';

type OvertimeTab = 'DETAIL' | 'SUMMARY' | 'CALENDAR';

const STATUS_META: Record<
  OvertimeStatus,
  { label: string; tone: 'warning' | 'success' | 'danger' | 'neutral' }
> = {
  PENDING_HR: { label: 'Chờ duyệt', tone: 'warning' },
  APPROVED: { label: 'Đã duyệt', tone: 'success' },
  REJECTED: { label: 'Từ chối', tone: 'danger' },
  CANCELLED: { label: 'Đã hủy', tone: 'neutral' },
};

function calcDurationPreview(
  startTime: string,
  endTime: string
): { hours: number; overnight: boolean } | null {
  const rx = /^([01]\d|2[0-3]):([0-5]\d)$/;
  const m1 = rx.exec(startTime.trim());
  const m2 = rx.exec(endTime.trim());
  if (!m1 || !m2) return null;
  const s = Number(m1[1]) * 60 + Number(m1[2]);
  const e = Number(m2[1]) * 60 + Number(m2[2]);
  if (s === e) return null;
  const overnight = e < s;
  const diff = overnight ? e + 24 * 60 - s : e - s;
  if (diff <= 0 || diff > 16 * 60) return null;
  return { hours: Math.round((diff / 60) * 100) / 100, overnight };
}

function fmtHours(v: number): string {
  if (!v) return '0';
  return Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100);
}

function CarryOverInlineCell({
  value,
  note,
  editable,
  onSave,
}: {
  value: number;
  note?: string | null;
  editable: boolean;
  onSave: (next: number) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(value));

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const commit = () => {
    setEditing(false);
    const parsed = Number(draft.replace(',', '.'));
    if (Number.isNaN(parsed)) {
      setDraft(String(value));
      return;
    }
    const rounded = Math.round(parsed * 100) / 100;
    if (rounded !== value) onSave(rounded);
  };

  if (editing && editable) {
    return (
      <input
        type="number"
        step="0.5"
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          if (e.key === 'Escape') {
            setDraft(String(value));
            setEditing(false);
          }
        }}
        className="w-14 rounded border border-indigo-400 bg-white px-1 py-0.5 text-center text-[11px] font-bold text-indigo-900 focus:outline-none focus:ring-1 focus:ring-indigo-500"
      />
    );
  }

  return (
    <button
      type="button"
      disabled={!editable}
      title={
        editable
          ? `Bấm để sửa giờ TC tồn năm trước${note ? ` (${note})` : ''}`
          : note || 'Giờ tăng ca tồn năm trước'
      }
      onClick={() => editable && setEditing(true)}
      className={cn(
        'inline-flex min-w-[40px] items-center justify-center rounded px-1.5 py-0.5 font-semibold tabular-nums text-indigo-800',
        editable ? 'cursor-pointer hover:bg-indigo-100 hover:underline' : 'cursor-default'
      )}
    >
      {fmtHours(value)}
    </button>
  );
}

function getPeriodOptionLabel(m: number): string {
  const prevM = m === 1 ? 12 : m - 1;
  const p = (n: number) => String(n).padStart(2, '0');
  return `T${p(m)} (21/${p(prevM)} – 20/${p(m)})`;
}

export function OvertimePage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const canViewAllDepts =
    user?.role === 'ADMIN' ||
    user?.role === 'HR_MANAGER' ||
    hasPermission(user, 'overtime.approve_all_depts');
  const canSubmitOt =
    hasPermission(user, 'overtime.submit') || hasPermission(user, 'overtime.approve');
  const canDeductCompOff =
    hasPermission(user, 'overtime.deduct_comp_off') || hasPermission(user, 'overtime.approve');
  const canApproveOt = hasPermission(user, 'overtime.approve');
  const canViewCalendar =
    hasPermission(user, 'overtime.view_calendar') ||
    hasPermission(user, 'overtime.view') ||
    canApproveOt;
  const canLockPeriod = hasPermission(user, 'overtime.lock');
  const canManageCarryOver = hasPermission(user, 'overtime.manage_carryover');

  const [activeTab, setActiveTab] = useState<OvertimeTab>('DETAIL');
  const [year] = useState<number>(2027);
  const [month, setMonth] = useState<number>(1);
  const [departmentId, setDepartmentId] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [entryTypeFilter, setEntryTypeFilter] = useState<string>('');
  const [onlyWithActivity, setOnlyWithActivity] = useState<boolean>(true);
  const [search, setSearch] = useState<string>('');
  const [exporting, setExporting] = useState(false);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [otFormOpen, setOtFormOpen] = useState(false);
  const [deductFormOpen, setDeductFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<OvertimeRecordItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<OvertimeRecordItem | null>(null);
  const [rejectTarget, setRejectTarget] = useState<OvertimeRecordItem | null>(null);
  const [batchRejectOpen, setBatchRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');

  const { data: departments = [] } = useQuery<Department[]>({
    queryKey: ['departments-list'],
    queryFn: async () => (await http.get('/departments')).data.data,
    enabled: canViewAllDepts,
  });

  const { data, isLoading } = useQuery<{
    items: OvertimeRecordItem[];
    pendingForMeCount: number;
    summary: {
      totalRecords: number;
      pendingCount: number;
      approvedCount: number;
      rejectedCount: number;
      approvedHours: number;
      deductedHours: number;
      pendingHours: number;
    };
  }>({
    queryKey: ['overtime-records', year, month, departmentId, statusFilter, entryTypeFilter, search],
    queryFn: async () =>
      (
        await http.get('/overtime', {
          params: {
            year,
            ...(month > 0 ? { month } : {}),
            ...(departmentId ? { departmentId } : {}),
            ...(statusFilter ? { status: statusFilter } : {}),
            ...(entryTypeFilter ? { entryType: entryTypeFilter } : {}),
            ...(search.trim() ? { search: search.trim() } : {}),
          },
        })
      ).data.data,
  });

  const { data: summaryData, isLoading: isLoadingSummary } = useQuery<OvertimeSummaryResponse>({
    queryKey: ['overtime-summary', year, month, departmentId, onlyWithActivity, search],
    queryFn: async () =>
      (
        await http.get('/overtime/summary', {
          params: {
            year,
            month,
            ...(departmentId ? { departmentId } : {}),
            onlyWithActivity: String(onlyWithActivity),
            ...(search.trim() ? { search: search.trim() } : {}),
          },
        })
      ).data.data,
    enabled: activeTab === 'SUMMARY',
  });

  const calendarMonth = month > 0 ? month : 1;
  const { data: calendarData, isLoading: isLoadingCalendar } = useQuery<OvertimeCalendarResponse>({
    queryKey: ['overtime-calendar', year, calendarMonth, departmentId, search],
    queryFn: async () =>
      (
        await http.get('/overtime/calendar', {
          params: {
            year,
            month: calendarMonth,
            ...(departmentId ? { departmentId } : {}),
            ...(search.trim() ? { search: search.trim() } : {}),
          },
        })
      ).data.data,
    enabled: activeTab === 'CALENDAR' && canViewCalendar,
    placeholderData: (prev) => prev,
  });

  const items = data?.items ?? [];
  const summary = data?.summary;
  const selectablePendingItems = useMemo(
    () => items.filter((i) => i.status === 'PENDING_HR'),
    [items]
  );

  useEffect(() => {
    const validSet = new Set(selectablePendingItems.map((i) => i.id));
    setSelectedIds((prev) => prev.filter((id) => validSet.has(id)));
  }, [selectablePendingItems]);

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['overtime-records'] });
    queryClient.invalidateQueries({ queryKey: ['overtime-summary'] });
    queryClient.invalidateQueries({ queryKey: ['overtime-calendar'] });
    queryClient.invalidateQueries({ queryKey: ['overtime-badge'] });
    queryClient.invalidateQueries({ queryKey: ['comp-off-balance'] });
    queryClient.invalidateQueries({ queryKey: ['employees-for-overtime'] });
    queryClient.invalidateQueries({ queryKey: ['employees'] });
    queryClient.invalidateQueries({ queryKey: ['weekly-schedule'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard-leave-ledger'] });
    queryClient.invalidateQueries({ queryKey: ['hr-notifications'] });
  };

  const approveMutation = useMutation({
    mutationFn: async (id: string) => http.patch(`/overtime/${id}/approve`, {}),
    onSuccess: () => {
      toast.success('Đã duyệt và cập nhật quỹ bù giờ.');
      invalidateAll();
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const batchApproveMutation = useMutation({
    mutationFn: async (ids: string[]) => (await http.post('/overtime/batch-approve', { ids })).data.data,
    onSuccess: (res: { approvedCount: number; totalHoursApproved: number }) => {
      toast.success(`Đã duyệt ${res.approvedCount} phiếu (${fmtHours(res.totalHoursApproved)}h).`);
      setSelectedIds([]);
      invalidateAll();
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const batchRejectMutation = useMutation({
    mutationFn: async ({ ids, reviewNote }: { ids: string[]; reviewNote: string }) =>
      (await http.post('/overtime/batch-reject', { ids, reviewNote })).data.data,
    onSuccess: (res: { rejectedCount: number }) => {
      toast.success(`Đã từ chối ${res.rejectedCount} phiếu.`);
      setSelectedIds([]);
      setBatchRejectOpen(false);
      setRejectReason('');
      invalidateAll();
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const rejectMutation = useMutation({
    mutationFn: async ({ id, reviewNote }: { id: string; reviewNote: string }) =>
      http.patch(`/overtime/${id}/reject`, { reviewNote }),
    onSuccess: () => {
      toast.success('Đã từ chối phiếu.');
      setRejectTarget(null);
      setRejectReason('');
      invalidateAll();
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => http.delete(`/overtime/${id}`),
    onSuccess: () => {
      toast.success('Đã xóa phiếu và tính lại quỹ bù giờ.');
      setDeleteTarget(null);
      invalidateAll();
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const saveCarryOverMutation = useMutation({
    mutationFn: async ({
      employeeId,
      carryOverHours,
      note,
    }: {
      employeeId: string;
      carryOverHours: number;
      note?: string | null;
    }) => http.put('/overtime/carryover', { employeeId, year, carryOverHours, note }),
    onSuccess: () => {
      toast.success('Đã cập nhật giờ TC tồn năm trước.');
      invalidateAll();
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const lockPeriodMutation = useMutation({
    mutationFn: async (isLocked: boolean) =>
      http.patch('/overtime/period-lock', { year, month: calendarMonth, isLocked }),
    onSuccess: (_res, isLocked) => {
      toast.success(isLocked ? 'Đã chốt khóa kỳ Tăng ca & Nghỉ bù.' : 'Đã mở khóa kỳ Tăng ca & Nghỉ bù.');
      queryClient.invalidateQueries({ queryKey: ['overtime-calendar'] });
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const handleExport = async () => {
    setExporting(true);
    try {
      const endpoint = activeTab === 'CALENDAR' ? '/overtime/calendar/export-excel' : '/overtime/export';
      const res = await http.get(endpoint, {
        params: {
          year,
          month: activeTab === 'CALENDAR' ? calendarMonth : month,
          ...(departmentId ? { departmentId } : {}),
          ...(search.trim() ? { search: search.trim() } : {}),
        },
        responseType: 'blob',
      });
      const url = URL.createObjectURL(res.data as Blob);
      const a = document.createElement('a');
      a.href = url;
      const pM = String(activeTab === 'CALENDAR' ? calendarMonth : month).padStart(2, '0');
      a.download =
        activeTab === 'CALENDAR'
          ? `LICH_TANG_CA_NGHI_BU_T${pM}_${year}.xlsx`
          : `TANG_CA_TRU_BU_T${pM}_${year}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setExporting(false);
    }
  };

  const toggleAllVisible = () => {
    if (selectedIds.length === selectablePendingItems.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(selectablePendingItems.map((i) => i.id));
    }
  };

  const isCalendarLocked = Boolean(calendarData?.lock?.isLocked);

  return (
    <div className="flex h-full flex-col overflow-x-hidden overflow-y-hidden bg-white">
      {/* Mobile Compact 1-Row Header */}
      <header className="flex h-12 items-center justify-between gap-2 border-b border-zinc-200 bg-white px-3 shrink-0 md:hidden">
        <div className="flex items-center gap-1.5 min-w-0">
          <Clock className="h-4 w-4 text-emerald-700 shrink-0" />
          <span className="truncate text-sm font-bold text-zinc-950">
            Tăng ca {month > 0 ? `T${String(month).padStart(2, '0')}` : year}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {canSubmitOt && (
            <Button
              size="sm"
              className="h-9 px-2.5 text-xs"
              onClick={() => {
                setEditingItem(null);
                setOtFormOpen(true);
              }}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Tạo TC</span>
            </Button>
          )}
          <MobileFilterSheet
            title="Lọc & Thao tác Tăng ca"
            activeCount={
              (departmentId ? 1 : 0) +
              (statusFilter ? 1 : 0) +
              (entryTypeFilter ? 1 : 0) +
              (search.trim() ? 1 : 0)
            }
            onReset={() => {
              setDepartmentId('');
              setStatusFilter('');
              setEntryTypeFilter('');
              setSearch('');
            }}
          >
            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-700">Kỳ tăng ca</label>
              <Select
                className="h-10 w-full text-xs"
                value={String(month)}
                onChange={(e) => setMonth(Number(e.target.value))}
              >
                {activeTab !== 'CALENDAR' && <option value="0">Cả năm {year}</option>}
                {Array.from({ length: 12 }, (_, idx) => idx + 1).map((m) => (
                  <option key={m} value={m}>
                    {getPeriodOptionLabel(m)}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-700">Tìm nhân sự</label>
              <Input
                className="h-10 text-xs"
                placeholder="Tìm tên, mã NV..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            {canViewAllDepts && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-zinc-700">Bộ phận</label>
                <Select
                  className="h-10 w-full text-xs"
                  value={departmentId}
                  onChange={(e) => setDepartmentId(e.target.value)}
                >
                  <option value="">Tất cả bộ phận</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code}
                    </option>
                  ))}
                </Select>
              </div>
            )}
            {activeTab === 'DETAIL' && (
              <div className="grid grid-cols-2 gap-2">
                <Select
                  className="h-10 w-full text-xs"
                  value={entryTypeFilter}
                  onChange={(e) => setEntryTypeFilter(e.target.value)}
                >
                  <option value="">Mọi loại</option>
                  <option value="OVERTIME">Tăng ca</option>
                  <option value="COMP_OFF_DEDUCT">Trừ bù</option>
                </Select>
                <Select
                  className="h-10 w-full text-xs"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                >
                  <option value="">Mọi TT</option>
                  <option value="PENDING_HR">Chờ duyệt</option>
                  <option value="APPROVED">Đã duyệt</option>
                  <option value="REJECTED">Từ chối</option>
                </Select>
              </div>
            )}
            <div className="flex flex-wrap gap-2 border-t border-zinc-100 pt-3">
              {canDeductCompOff && (
                <Button
                  variant="outline"
                  size="sm"
                  className="border-amber-300 text-amber-800"
                  onClick={() => setDeductFormOpen(true)}
                >
                  <MinusCircle className="h-3.5 w-3.5" /> Trừ bù giờ
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={handleExport} disabled={exporting}>
                <Download className="h-3.5 w-3.5" /> Xuất Excel
              </Button>
            </div>
          </MobileFilterSheet>
        </div>
      </header>

      {/* Desktop Header */}
      <header className="hidden md:flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 px-4 py-3 sm:px-6 shrink-0">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="flex items-center gap-2 text-base font-semibold tracking-tight text-zinc-950">
            <Clock className="h-4 w-4 text-emerald-700" />
            <span>Tăng ca &amp; Nghỉ bù giờ</span>
          </h1>
          <Badge tone="neutral">{month > 0 ? getPeriodOptionLabel(month) : `Năm ${year}`}</Badge>
          {activeTab === 'CALENDAR' && (
            <Badge tone={isCalendarLocked ? 'danger' : 'info'}>
              {isCalendarLocked ? 'Đã chốt khóa' : 'Chỉ xem'}
            </Badge>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {activeTab === 'CALENDAR' && canLockPeriod && (
            <Button
              variant="outline"
              size="sm"
              disabled={lockPeriodMutation.isPending}
              onClick={() => lockPeriodMutation.mutate(!isCalendarLocked)}
            >
              {isCalendarLocked ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
              <span>{isCalendarLocked ? 'Mở khóa kỳ' : 'Chốt khóa kỳ'}</span>
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={handleExport} disabled={exporting}>
            <Download className="h-3.5 w-3.5" />
            <span>{exporting ? 'Đang xuất...' : 'Xuất Excel'}</span>
          </Button>
          {canDeductCompOff && (
            <Button
              variant="outline"
              size="sm"
              className="border-amber-300 text-amber-800 hover:bg-amber-50"
              onClick={() => setDeductFormOpen(true)}
            >
              <MinusCircle className="h-3.5 w-3.5" />
              <span>Tạo trừ bù giờ</span>
            </Button>
          )}
          {canSubmitOt && (
            <Button
              size="sm"
              onClick={() => {
                setEditingItem(null);
                setOtFormOpen(true);
              }}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Tạo tăng ca</span>
            </Button>
          )}
        </div>
      </header>

      {/* Tabs & Filters */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 bg-zinc-50/70 px-4 py-2 sm:px-6 shrink-0">
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => setActiveTab('DETAIL')}
            className={cn(
              'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors',
              activeTab === 'DETAIL'
                ? 'bg-emerald-700 text-white'
                : 'bg-zinc-200/70 text-zinc-700 hover:bg-zinc-200'
            )}
          >
            <ListChecks className="h-3.5 w-3.5" />
            <span>Phiếu tăng ca chi tiết</span>
            <span
              className={cn(
                'rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums',
                activeTab === 'DETAIL' ? 'bg-white/20 text-white' : 'bg-white text-zinc-700'
              )}
            >
              {summary?.totalRecords ?? 0}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('SUMMARY')}
            className={cn(
              'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors',
              activeTab === 'SUMMARY'
                ? 'bg-emerald-700 text-white'
                : 'bg-zinc-200/70 text-zinc-700 hover:bg-zinc-200'
            )}
          >
            <TableProperties className="h-3.5 w-3.5" />
            <span>Bảng tổng hợp giờ tăng ca</span>
          </button>

          {canViewCalendar && (
            <button
              type="button"
              onClick={() => {
                if (month === 0) setMonth(1);
                setActiveTab('CALENDAR');
              }}
              className={cn(
                'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors',
                activeTab === 'CALENDAR'
                  ? 'bg-emerald-700 text-white'
                  : 'bg-zinc-200/70 text-zinc-700 hover:bg-zinc-200'
              )}
            >
              <CalendarRange className="h-3.5 w-3.5" />
              <span>Lịch tăng ca &amp; nghỉ bù</span>
            </button>
          )}
        </div>

        <div className="hidden md:flex flex-wrap items-center gap-2">
          <Select
            className="h-8 w-[178px] text-xs bg-white"
            value={String(month)}
            onChange={(e) => setMonth(Number(e.target.value))}
          >
            {activeTab !== 'CALENDAR' && <option value="0">Cả năm {year}</option>}
            {Array.from({ length: 12 }, (_, idx) => idx + 1).map((m) => (
              <option key={m} value={m}>
                {getPeriodOptionLabel(m)}
              </option>
            ))}
          </Select>

          {canViewAllDepts && (
            <Select
              className="h-8 w-[155px] text-xs bg-white"
              value={departmentId}
              onChange={(e) => setDepartmentId(e.target.value)}
            >
              <option value="">Tất cả bộ phận</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.code}
                </option>
              ))}
            </Select>
          )}

          {activeTab === 'DETAIL' && (
            <>
              <Select
                className="h-8 w-[135px] text-xs bg-white"
                value={entryTypeFilter}
                onChange={(e) => setEntryTypeFilter(e.target.value)}
              >
                <option value="">Mọi loại phiếu</option>
                <option value="OVERTIME">Tăng ca (+bù)</option>
                <option value="COMP_OFF_DEDUCT">Trừ bù giờ</option>
              </Select>
              <Select
                className="h-8 w-[125px] text-xs bg-white"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="">Mọi trạng thái</option>
                <option value="PENDING_HR">Chờ duyệt</option>
                <option value="APPROVED">Đã duyệt</option>
                <option value="REJECTED">Từ chối</option>
              </Select>
            </>
          )}

          {activeTab === 'SUMMARY' && (
            <label className="flex items-center gap-1.5 text-xs text-zinc-700 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyWithActivity}
                onChange={(e) => setOnlyWithActivity(e.target.checked)}
              />
              <span>Chỉ NV phát sinh</span>
            </label>
          )}

          <div className="relative">
            <Search className="pointer-events-none absolute left-2 top-2 h-3.5 w-3.5 text-zinc-400" />
            <Input
              className="h-8 w-[170px] pl-7 text-xs bg-white"
              placeholder="Tìm tên, mã NV..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
      </div>

      {/* Batch bar */}
      {activeTab === 'DETAIL' && canApproveOt && selectedIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-200 bg-emerald-50 px-4 py-2 text-xs sm:px-6 shrink-0">
          <div className="font-medium text-emerald-900 flex items-center gap-1.5">
            <CheckSquare className="h-4 w-4" />
            <span>Đã chọn {selectedIds.length} phiếu chờ duyệt</span>
          </div>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              disabled={batchApproveMutation.isPending}
              onClick={() => batchApproveMutation.mutate(selectedIds)}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>Duyệt hàng loạt</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="text-rose-700 border-rose-200 hover:bg-rose-50"
              onClick={() => setBatchRejectOpen(true)}
            >
              <XCircle className="h-3.5 w-3.5" />
              <span>Từ chối</span>
            </Button>
          </div>
        </div>
      )}

      {/* Body */}
      <div className="flex-1 overflow-auto p-3 sm:p-4">
        {activeTab === 'DETAIL' && (
          <div className="rounded-xl border border-zinc-200 bg-white overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead className="border-b border-zinc-200 bg-zinc-50 text-left text-[11px] font-semibold uppercase text-zinc-600">
                  <tr>
                    {canApproveOt && (
                      <th className="w-9 px-3 py-2.5 text-center">
                        <input
                          type="checkbox"
                          checked={
                            selectablePendingItems.length > 0 &&
                            selectedIds.length === selectablePendingItems.length
                          }
                          onChange={toggleAllVisible}
                        />
                      </th>
                    )}
                    <th className="px-3 py-2.5">Ngày</th>
                    <th className="px-3 py-2.5">Loại</th>
                    <th className="px-3 py-2.5">Nhân sự</th>
                    <th className="px-3 py-2.5">Bộ phận</th>
                    <th className="px-3 py-2.5 text-center">Khung giờ</th>
                    <th className="px-3 py-2.5 text-center">Số giờ</th>
                    <th className="px-3 py-2.5">Lý do</th>
                    <th className="px-3 py-2.5 text-center">Trạng thái</th>
                    <th className="px-3 py-2.5 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200">
                  {isLoading ? (
                    <tr>
                      <td colSpan={10} className="py-10 text-center text-zinc-500">
                        Đang tải...
                      </td>
                    </tr>
                  ) : items.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-10 text-center text-zinc-500">
                        Không có phiếu nào trong kỳ đã chọn.
                      </td>
                    </tr>
                  ) : (
                    items.map((item) => {
                      const isDeduct = item.entryType === 'COMP_OFF_DEDUCT';
                      const meta = STATUS_META[item.status];
                      return (
                        <tr key={item.id} className="hover:bg-zinc-50/80">
                          {canApproveOt && (
                            <td className="px-3 py-2 text-center">
                              {item.status === 'PENDING_HR' && (
                                <input
                                  type="checkbox"
                                  checked={selectedIds.includes(item.id)}
                                  onChange={() =>
                                    setSelectedIds((prev) =>
                                      prev.includes(item.id)
                                        ? prev.filter((id) => id !== item.id)
                                        : [...prev, item.id]
                                    )
                                  }
                                />
                              )}
                            </td>
                          )}
                          <td className="px-3 py-2 whitespace-nowrap font-mono text-[11px]">
                            {formatDateDMY(item.workDate)}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <Badge tone={isDeduct ? 'warning' : 'success'}>
                              {isDeduct ? 'Trừ bù giờ' : 'Tăng ca (+bù)'}
                            </Badge>
                          </td>
                          <td className="px-3 py-2">
                            <div className="font-medium text-zinc-900">{item.employee.fullName}</div>
                            <div className="text-[10px] text-zinc-500 font-mono">
                              {item.employee.employeeCode}
                            </div>
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap text-zinc-700">
                            {item.department.code}
                          </td>
                          <td className="px-3 py-2 text-center font-mono text-[11px] text-zinc-600">
                            {isDeduct ? '—' : `${item.startTime}–${item.endTime}`}
                          </td>
                          <td
                            className={cn(
                              'px-3 py-2 text-center font-bold tabular-nums',
                              isDeduct ? 'text-amber-700' : 'text-emerald-700'
                            )}
                          >
                            {isDeduct ? `-${fmtHours(item.hours)}h` : `+${fmtHours(item.hours)}h`}
                          </td>
                          <td className="px-3 py-2 max-w-[260px] text-zinc-700">
                            <div className="truncate" title={item.reason}>
                              {item.reason}
                            </div>
                            {item.reviewNote && (
                              <div className="text-[10px] text-zinc-400 truncate">
                                Ghi chú: {item.reviewNote}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2 text-center whitespace-nowrap">
                            <Badge tone={meta.tone}>{meta.label}</Badge>
                          </td>
                          <td className="px-3 py-2 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              {canApproveOt && item.status === 'PENDING_HR' && (
                                <>
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    className="h-7 w-7 text-emerald-700 hover:bg-emerald-50"
                                    title="Duyệt"
                                    onClick={() => approveMutation.mutate(item.id)}
                                  >
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                  </Button>
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    className="h-7 w-7 text-rose-600 hover:bg-rose-50"
                                    title="Từ chối"
                                    onClick={() => setRejectTarget(item)}
                                  >
                                    <XCircle className="h-3.5 w-3.5" />
                                  </Button>
                                </>
                              )}
                              {item.status !== 'REJECTED' && item.status !== 'CANCELLED' && (
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  className="h-7 w-7 text-zinc-500 hover:text-zinc-900"
                                  title="Sửa"
                                  onClick={() => {
                                    setEditingItem(item);
                                    if (isDeduct) setDeductFormOpen(true);
                                    else setOtFormOpen(true);
                                  }}
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </Button>
                              )}
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-7 w-7 text-zinc-400 hover:text-rose-600"
                                title="Xóa"
                                onClick={() => setDeleteTarget(item)}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === 'SUMMARY' && (
          <div className="rounded-xl border border-zinc-200 bg-white overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead className="border-b border-zinc-200 bg-zinc-50 text-left text-[11px] font-semibold uppercase text-zinc-600">
                  <tr>
                    <th className="px-3 py-2.5 w-10 text-center">TT</th>
                    <th className="px-3 py-2.5">Mã NV</th>
                    <th className="px-3 py-2.5">Họ và tên</th>
                    <th className="px-3 py-2.5">Chức vụ</th>
                    <th className="px-3 py-2.5 text-center">Lượt duyệt</th>
                    <th className="px-3 py-2.5 text-center text-indigo-800 bg-indigo-50/70">TC tồn</th>
                    <th className="px-3 py-2.5 text-center">Tổng giờ TC</th>
                    <th className="px-3 py-2.5 text-center">Tổng giờ bù</th>
                    <th className="px-3 py-2.5 text-center">Tổng giờ còn</th>
                    <th className="px-3 py-2.5 text-center">Quỹ bù lũy kế</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200">
                  {isLoadingSummary ? (
                    <tr>
                      <td colSpan={10} className="py-10 text-center text-zinc-500">
                        Đang tổng hợp...
                      </td>
                    </tr>
                  ) : !summaryData || summaryData.departments.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-10 text-center text-zinc-500">
                        Chưa có dữ liệu phát sinh trong kỳ này.
                      </td>
                    </tr>
                  ) : (
                    <>
                      {summaryData.departments.map((dept) => (
                        <Fragment key={dept.departmentId}>
                          <tr className="bg-emerald-50/70">
                            <td colSpan={10} className="px-3 py-1.5 font-semibold text-emerald-900">
                              {dept.code} — {dept.name} ({dept.employees.length} NV)
                            </td>
                          </tr>
                          {dept.employees.map((emp, idx) => {
                            const carry = emp.carryOverHours ?? 0;
                            const opening = emp.openingBalanceHours ?? carry;
                            const remPeriod =
                              opening + emp.totalApprovedHours - emp.usedCompOffHoursInPeriod;
                            return (
                              <tr key={emp.employeeId} className="hover:bg-zinc-50">
                                <td className="px-3 py-2 text-center text-zinc-500">{idx + 1}</td>
                                <td className="px-3 py-2 font-mono text-[11px]">{emp.employeeCode}</td>
                                <td className="px-3 py-2 font-medium text-zinc-900">{emp.fullName}</td>
                                <td className="px-3 py-2 text-zinc-600">{emp.position}</td>
                                <td className="px-3 py-2 text-center tabular-nums">{emp.approvedCount}</td>
                                <td className="px-2 py-1.5 text-center bg-indigo-50/40">
                                  <CarryOverInlineCell
                                    value={carry}
                                    note={emp.carryOverNote}
                                    editable={canManageCarryOver}
                                    onSave={(val) =>
                                      saveCarryOverMutation.mutate({
                                        employeeId: emp.employeeId,
                                        carryOverHours: val,
                                      })
                                    }
                                  />
                                  {opening !== carry && (
                                    <div className="text-[10px] font-medium text-indigo-700 tabular-nums">
                                      Đầu kỳ: {fmtHours(opening)}h
                                    </div>
                                  )}
                                </td>
                                <td className="px-3 py-2 text-center font-semibold text-emerald-700 tabular-nums">
                                  {fmtHours(emp.totalApprovedHours)}h
                                </td>
                                <td className="px-3 py-2 text-center font-semibold text-amber-700 tabular-nums">
                                  {fmtHours(emp.usedCompOffHoursInPeriod)}h
                                </td>
                                <td
                                  className={cn(
                                    'px-3 py-2 text-center font-bold tabular-nums',
                                    remPeriod > 0
                                      ? 'text-emerald-800'
                                      : remPeriod < 0
                                        ? 'text-rose-700'
                                        : 'text-zinc-500'
                                  )}
                                >
                                  {fmtHours(remPeriod)}h
                                </td>
                                <td className="px-3 py-2 text-center font-bold text-zinc-900 tabular-nums">
                                  {fmtHours(emp.remainingCompOffBalance)}h
                                </td>
                              </tr>
                            );
                          })}
                          <tr className="bg-emerald-50/40 font-semibold">
                            <td colSpan={5} className="px-3 py-1.5 text-right text-emerald-900">
                              Tổng {dept.code}
                            </td>
                            <td className="px-3 py-1.5 text-center text-indigo-800 bg-indigo-50/40 tabular-nums">
                              {fmtHours(dept.totals.totalCarryOverHours ?? 0)}h
                            </td>
                            <td className="px-3 py-1.5 text-center text-emerald-800 tabular-nums">
                              {fmtHours(dept.totals.totalApprovedHours)}h
                            </td>
                            <td className="px-3 py-1.5 text-center text-amber-800 tabular-nums">
                              {fmtHours(dept.totals.usedCompOffHoursInPeriod)}h
                            </td>
                            <td className="px-3 py-1.5 text-center font-bold text-zinc-900 tabular-nums">
                              {fmtHours(
                                dept.totals.remainingPeriodHours ??
                                  (dept.totals.totalCarryOverHours ?? 0) +
                                    dept.totals.totalApprovedHours -
                                    dept.totals.usedCompOffHoursInPeriod
                              )}
                              h
                            </td>
                            <td className="px-3 py-1.5 text-center font-bold text-zinc-900 tabular-nums">
                              {fmtHours(dept.totals.remainingCompOffBalance)}h
                            </td>
                          </tr>
                        </Fragment>
                      ))}
                      <tr className="bg-emerald-900 text-white font-bold">
                        <td colSpan={5} className="px-3 py-2 text-right">
                          TỔNG TOÀN CÔNG TY ({summaryData.companyTotals.employeeCount} NV)
                        </td>
                        <td className="px-3 py-2 text-center tabular-nums">
                          {fmtHours(summaryData.companyTotals.totalCarryOverHours ?? 0)}h
                        </td>
                        <td className="px-3 py-2 text-center tabular-nums">
                          {fmtHours(summaryData.companyTotals.totalApprovedHours)}h
                        </td>
                        <td className="px-3 py-2 text-center tabular-nums">
                          {fmtHours(summaryData.companyTotals.usedCompOffHoursInPeriod)}h
                        </td>
                        <td className="px-3 py-2 text-center tabular-nums">
                          {fmtHours(
                            summaryData.companyTotals.remainingPeriodHours ??
                              (summaryData.companyTotals.totalCarryOverHours ?? 0) +
                                summaryData.companyTotals.totalApprovedHours -
                                summaryData.companyTotals.usedCompOffHoursInPeriod
                          )}
                          h
                        </td>
                        <td className="px-3 py-2 text-center tabular-nums">
                          {fmtHours(summaryData.companyTotals.remainingCompOffBalance)}h
                        </td>
                      </tr>
                    </>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === 'CALENDAR' && canViewCalendar && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-600 px-1">
              <div className="flex items-center gap-3">
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block h-3 w-3 rounded bg-emerald-100 border border-emerald-300" />
                  <span>+X giờ tăng ca</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block h-3 w-3 rounded bg-amber-100 border border-amber-300" />
                  <span>-X giờ bù / NBG</span>
                </span>
              </div>
              <div className="text-zinc-500">
                <Lock className="inline h-3 w-3 mr-1" />
                Bảng khóa cứng (chỉ xem)
              </div>
            </div>

            {/* Mobile Card View for Overtime & Comp-Off Calendar */}
            <div className="space-y-3 md:hidden">
              {(calendarData?.departments ?? []).map((dept) => (
                <div
                  key={`mot-dept-${dept.departmentId}`}
                  className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-2xs"
                >
                  <div className="flex items-center justify-between border-l-4 border-l-emerald-600 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-950">
                    <span>
                      {dept.code} — {dept.name}
                    </span>
                    <span className="rounded-full bg-white px-2 py-0.5 text-[10px]">
                      {dept.employeeCount} NV
                    </span>
                  </div>
                  <div className="divide-y divide-zinc-100">
                    {dept.employees.map((emp) => {
                      const activeDays = (calendarData?.period.days ?? [])
                        .map((d) => ({ day: d, cell: emp.cells[d.date] }))
                        .filter(
                          (x) =>
                            x.cell &&
                            (x.cell.overtimeHours > 0 ||
                              x.cell.compOffHours > 0 ||
                              x.cell.nbgFromSchedule)
                        );
                      return (
                        <div key={`mot-emp-${emp.employeeId}`} className="space-y-2 p-3">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="truncate text-sm font-bold text-zinc-950">
                                {emp.fullName}
                              </div>
                              <div className="font-mono text-[11px] text-zinc-500">
                                #{emp.employeeCode}
                              </div>
                            </div>
                            <span
                              className={cn(
                                'shrink-0 rounded-full px-2 py-0.5 text-xs font-extrabold tabular-nums',
                                emp.remainingHours < 0
                                  ? 'bg-red-100 text-red-800'
                                  : 'bg-emerald-100 text-emerald-900'
                              )}
                            >
                              Còn {fmtHours(emp.remainingHours)}h
                            </span>
                          </div>
                          <div className="grid grid-cols-4 gap-1 rounded-lg bg-zinc-50 p-1.5 text-center text-[10px] tabular-nums">
                            <div>
                              <div className="text-[9px] text-indigo-600">TC tồn</div>
                              <div className="font-bold text-indigo-800">
                                {fmtHours(emp.carryOverHours ?? 0)}h
                              </div>
                            </div>
                            <div>
                              <div className="text-[9px] text-zinc-500">TC kỳ</div>
                              <div className="font-bold text-emerald-800">
                                {fmtHours(emp.totalOvertimeHours)}h
                              </div>
                            </div>
                            <div>
                              <div className="text-[9px] text-zinc-500">Bù</div>
                              <div className="font-bold text-amber-800">
                                {fmtHours(emp.totalCompOffHours)}h
                              </div>
                            </div>
                            <div>
                              <div className="text-[9px] text-zinc-500">Còn</div>
                              <div className="font-bold text-zinc-900">
                                {fmtHours(emp.remainingHours)}h
                              </div>
                            </div>
                          </div>
                          {activeDays.length > 0 && (
                            <div className="flex flex-wrap gap-1">
                              {activeDays.map(({ day, cell }) => (
                                <span
                                  key={day.date}
                                  className={cn(
                                    'rounded px-1.5 py-0.5 text-[10px] font-semibold tabular-nums',
                                    cell!.overtimeHours > 0
                                      ? 'bg-emerald-100 text-emerald-900'
                                      : 'bg-amber-100 text-amber-900'
                                  )}
                                >
                                  {String(day.dayNumber).padStart(2, '0')}/
                                  {String(day.monthNumber).padStart(2, '0')}:
                                  {cell!.overtimeHours > 0 ? ` +${fmtHours(cell!.overtimeHours)}h` : ''}
                                  {cell!.compOffHours > 0
                                    ? ` -${fmtHours(cell!.compOffHours)}h`
                                    : cell!.nbgFromSchedule
                                      ? ' NBG'
                                      : ''}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <div className="grid grid-cols-3 border-t border-emerald-200 bg-emerald-50/80 px-3 py-2 text-center text-[11px] font-bold tabular-nums">
                    <span className="text-emerald-900">TC: {fmtHours(dept.totals.totalOvertimeHours)}h</span>
                    <span className="text-amber-900">Bù: {fmtHours(dept.totals.totalCompOffHours)}h</span>
                    <span className={dept.totals.remainingHours < 0 ? 'text-red-700' : 'text-zinc-900'}>
                      Còn: {fmtHours(dept.totals.remainingHours)}h
                    </span>
                  </div>
                </div>
              ))}
            </div>

            <div className="hidden rounded-xl border border-zinc-200 bg-white overflow-hidden md:block">
              <div className="overflow-auto max-h-[calc(100vh-235px)]">
                <table className="w-full border-separate border-spacing-0 text-[11px]">
                  <thead className="text-zinc-700">
                    <tr>
                      <th className="sticky top-0 left-0 z-30 box-border w-[40px] min-w-[40px] max-w-[40px] bg-zinc-50 border-b border-r border-zinc-200 px-2 py-2 text-center">
                        TT
                      </th>
                      <th className="sticky top-0 left-[40px] z-30 box-border w-[180px] min-w-[180px] max-w-[180px] bg-zinc-50 border-b border-r border-zinc-200 px-2.5 py-2 text-left">
                        Họ và tên
                      </th>
                      <th className="sticky top-0 left-[220px] z-30 box-border w-[72px] min-w-[72px] max-w-[72px] bg-zinc-50 border-b border-r border-zinc-200 px-2 py-2 text-center shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)]">
                        Mã NV
                      </th>
                      {(calendarData?.period.days ?? []).map((d) => (
                        <th
                          key={d.date}
                          className={cn(
                            'sticky top-0 z-20 box-border w-[38px] min-w-[38px] border-b border-r border-zinc-200 px-1 py-1.5 text-center font-semibold',
                            d.isSunday ? 'bg-rose-50 text-rose-700' : 'bg-zinc-50'
                          )}
                        >
                          <div>{String(d.dayNumber).padStart(2, '0')}</div>
                          <div className="text-[9px] font-normal text-zinc-500">{d.dayLabel}</div>
                        </th>
                      ))}
                      <th className="sticky top-0 right-[216px] z-30 box-border w-[72px] min-w-[72px] max-w-[72px] bg-indigo-50 border-b border-l border-r border-zinc-200 px-1.5 py-2 text-center text-indigo-900 shadow-[-2px_0_4px_-2px_rgba(0,0,0,0.08)]">
                        TC tồn
                      </th>
                      <th className="sticky top-0 right-[144px] z-30 box-border w-[72px] min-w-[72px] max-w-[72px] bg-emerald-50 border-b border-r border-zinc-200 px-1.5 py-2 text-center text-emerald-900">
                        Tổng giờ TC
                      </th>
                      <th className="sticky top-0 right-[72px] z-30 box-border w-[72px] min-w-[72px] max-w-[72px] bg-amber-50 border-b border-r border-zinc-200 px-1.5 py-2 text-center text-amber-900">
                        Tổng giờ bù
                      </th>
                      <th className="sticky top-0 right-0 z-30 box-border w-[72px] min-w-[72px] max-w-[72px] bg-zinc-100 border-b border-zinc-200 px-1.5 py-2 text-center text-zinc-900">
                        Tổng giờ còn
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {isLoadingCalendar && !calendarData ? (
                      <tr>
                        <td colSpan={40} className="py-12 text-center text-zinc-500">
                          Đang tải lịch tăng ca &amp; nghỉ bù...
                        </td>
                      </tr>
                    ) : !calendarData || calendarData.departments.length === 0 ? (
                      <tr>
                        <td colSpan={40} className="py-12 text-center text-zinc-500">
                          Không có nhân sự nào khớp bộ lọc.
                        </td>
                      </tr>
                    ) : (
                      <>
                        {(() => {
                          let sttCounter = 0;
                          const dayCount = calendarData.period.days.length;
                          return calendarData.departments.map((dept) => (
                            <Fragment key={dept.departmentId}>
                              <tr>
                                <td
                                  colSpan={3 + dayCount + 4}
                                  className="bg-emerald-100 border-b border-emerald-200 px-3 py-1.5 font-semibold text-emerald-950"
                                >
                                  <span className="sticky left-3 inline-block whitespace-nowrap">
                                    {dept.code} — {dept.name} ({dept.employeeCount} nhân sự)
                                  </span>
                                </td>
                              </tr>
                              {dept.employees.map((emp) => {
                                sttCounter += 1;
                                const rowStt = sttCounter;
                                return (
                                  <tr key={emp.employeeId} className="group">
                                    <td className="sticky left-0 z-10 box-border w-[40px] min-w-[40px] max-w-[40px] bg-white group-hover:bg-zinc-50 border-b border-r border-zinc-200 px-2 py-1.5 text-center text-zinc-500 tabular-nums">
                                      {rowStt}
                                    </td>
                                    <td className="sticky left-[40px] z-10 box-border w-[180px] min-w-[180px] max-w-[180px] bg-white group-hover:bg-zinc-50 border-b border-r border-zinc-200 px-2.5 py-1.5">
                                      <div className="font-medium text-zinc-900 truncate">
                                        {emp.fullName}
                                        {emp.caddieNumber && (
                                          <span className="ml-1 text-[10px] font-semibold text-emerald-700">
                                            #{emp.caddieNumber}
                                          </span>
                                        )}
                                      </div>
                                    </td>
                                    <td className="sticky left-[220px] z-10 box-border w-[72px] min-w-[72px] max-w-[72px] bg-white group-hover:bg-zinc-50 border-b border-r border-zinc-200 px-2 py-1.5 text-center font-mono text-[10px] text-zinc-600 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)]">
                                      {emp.employeeCode}
                                    </td>
                                    {calendarData.period.days.map((d) => {
                                      const cell = emp.cells[d.date];
                                      const hasOt = Boolean(cell && cell.overtimeHours > 0);
                                      const hasComp = Boolean(cell && cell.compOffHours > 0);
                                      const hasNbg = Boolean(cell && cell.nbgFromSchedule);
                                      return (
                                        <td
                                          key={d.date}
                                          title={cell?.details.join('\n') || ''}
                                          className={cn(
                                            'box-border w-[38px] min-w-[38px] border-b border-r border-zinc-200 px-0.5 py-1 text-center tabular-nums leading-tight select-none',
                                            hasOt && hasComp
                                              ? 'bg-amber-100 font-semibold'
                                              : hasOt
                                                ? 'bg-emerald-100 text-emerald-900 font-semibold'
                                                : hasComp || hasNbg
                                                  ? 'bg-amber-100 text-amber-900 font-semibold'
                                                  : d.isSunday
                                                    ? 'bg-rose-50'
                                                    : 'bg-white group-hover:bg-zinc-50'
                                          )}
                                        >
                                          {hasOt && (
                                            <div className="text-[10px] text-emerald-800">
                                              +{fmtHours(cell!.overtimeHours)}
                                            </div>
                                          )}
                                          {hasComp ? (
                                            <div className="text-[10px] text-amber-800">
                                              -{fmtHours(cell!.compOffHours)}
                                            </div>
                                          ) : hasNbg ? (
                                            <div className="text-[9px] text-amber-800">NBG</div>
                                          ) : null}
                                        </td>
                                      );
                                    })}
                                    <td className="sticky right-[216px] z-10 box-border w-[72px] min-w-[72px] max-w-[72px] bg-indigo-50 border-b border-l border-r border-zinc-200 px-1 py-1 text-center shadow-[-2px_0_4px_-2px_rgba(0,0,0,0.08)]">
                                      <CarryOverInlineCell
                                        value={emp.carryOverHours ?? 0}
                                        note={emp.carryOverNote}
                                        editable={canManageCarryOver}
                                        onSave={(val) =>
                                          saveCarryOverMutation.mutate({
                                            employeeId: emp.employeeId,
                                            carryOverHours: val,
                                          })
                                        }
                                      />
                                    </td>
                                    <td className="sticky right-[144px] z-10 box-border w-[72px] min-w-[72px] max-w-[72px] bg-emerald-50 border-b border-r border-zinc-200 px-1.5 py-1.5 text-center font-semibold text-emerald-800 tabular-nums">
                                      {emp.totalOvertimeHours > 0 ? fmtHours(emp.totalOvertimeHours) : '0'}
                                    </td>
                                    <td className="sticky right-[72px] z-10 box-border w-[72px] min-w-[72px] max-w-[72px] bg-amber-50 border-b border-r border-zinc-200 px-1.5 py-1.5 text-center font-semibold text-amber-800 tabular-nums">
                                      {emp.totalCompOffHours > 0 ? fmtHours(emp.totalCompOffHours) : '0'}
                                    </td>
                                    <td
                                      className={cn(
                                        'sticky right-0 z-10 box-border w-[72px] min-w-[72px] max-w-[72px] bg-zinc-50 border-b border-zinc-200 px-1.5 py-1.5 text-center font-bold tabular-nums',
                                        emp.remainingHours > 0
                                          ? 'text-emerald-800'
                                          : emp.remainingHours < 0
                                            ? 'text-rose-700'
                                            : 'text-zinc-500'
                                      )}
                                    >
                                      {fmtHours(emp.remainingHours)}
                                    </td>
                                  </tr>
                                );
                              })}
                              <tr className="font-bold">
                                <td
                                  colSpan={3}
                                  className="sticky left-0 z-10 box-border w-[292px] min-w-[292px] max-w-[292px] bg-emerald-50 border-b-2 border-r border-emerald-200 px-3 py-1.5 text-left text-emerald-950 whitespace-nowrap shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)]"
                                >
                                  Tổng phòng {dept.code} ({dept.employeeCount} người)
                                </td>
                                <td
                                  colSpan={dayCount}
                                  className="bg-emerald-50 border-b-2 border-emerald-200"
                                />
                                <td className="sticky right-[216px] z-10 box-border w-[72px] min-w-[72px] max-w-[72px] bg-indigo-100 border-b-2 border-l border-r border-emerald-200 px-1.5 py-1.5 text-center text-indigo-950 tabular-nums shadow-[-2px_0_4px_-2px_rgba(0,0,0,0.08)]">
                                  {fmtHours(dept.totals.totalCarryOverHours ?? 0)}
                                </td>
                                <td className="sticky right-[144px] z-10 box-border w-[72px] min-w-[72px] max-w-[72px] bg-emerald-100 border-b-2 border-r border-emerald-200 px-1.5 py-1.5 text-center text-emerald-950 tabular-nums">
                                  {fmtHours(dept.totals.totalOvertimeHours)}
                                </td>
                                <td className="sticky right-[72px] z-10 box-border w-[72px] min-w-[72px] max-w-[72px] bg-amber-100 border-b-2 border-r border-emerald-200 px-1.5 py-1.5 text-center text-amber-950 tabular-nums">
                                  {fmtHours(dept.totals.totalCompOffHours)}
                                </td>
                                <td
                                  className={cn(
                                    'sticky right-0 z-10 box-border w-[72px] min-w-[72px] max-w-[72px] bg-zinc-200 border-b-2 border-emerald-200 px-1.5 py-1.5 text-center tabular-nums',
                                    dept.totals.remainingHours > 0
                                      ? 'text-emerald-950'
                                      : dept.totals.remainingHours < 0
                                        ? 'text-rose-800'
                                        : 'text-zinc-800'
                                  )}
                                >
                                  {fmtHours(dept.totals.remainingHours)}
                                </td>
                              </tr>
                            </Fragment>
                          ));
                        })()}
                        {calendarData.departments.length > 1 && (
                          <tr className="text-white font-bold">
                            <td
                              colSpan={3}
                              className="sticky left-0 z-10 box-border w-[292px] min-w-[292px] max-w-[292px] bg-emerald-900 border-r border-emerald-800 px-3 py-2 text-left whitespace-nowrap shadow-[2px_0_4px_-2px_rgba(0,0,0,0.18)]"
                            >
                              TỔNG TOÀN CÔNG TY ({calendarData.companyTotals.employeeCount} NV)
                            </td>
                            <td
                              colSpan={calendarData.period.days.length}
                              className="bg-emerald-900"
                            />
                            <td className="sticky right-[216px] z-10 box-border w-[72px] min-w-[72px] max-w-[72px] bg-indigo-950 border-l border-r border-emerald-800 px-1.5 py-2 text-center tabular-nums shadow-[-2px_0_4px_-2px_rgba(0,0,0,0.18)]">
                              {fmtHours(calendarData.companyTotals.totalCarryOverHours ?? 0)}
                            </td>
                            <td className="sticky right-[144px] z-10 box-border w-[72px] min-w-[72px] max-w-[72px] bg-emerald-900 border-r border-emerald-800 px-1.5 py-2 text-center tabular-nums">
                              {fmtHours(calendarData.companyTotals.totalOvertimeHours)}
                            </td>
                            <td className="sticky right-[72px] z-10 box-border w-[72px] min-w-[72px] max-w-[72px] bg-emerald-900 border-r border-emerald-800 px-1.5 py-2 text-center tabular-nums">
                              {fmtHours(calendarData.companyTotals.totalCompOffHours)}
                            </td>
                            <td className="sticky right-0 z-10 box-border w-[72px] min-w-[72px] max-w-[72px] bg-emerald-950 px-1.5 py-2 text-center tabular-nums">
                              {fmtHours(calendarData.companyTotals.remainingHours)}
                            </td>
                          </tr>
                        )}
                      </>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Create/Edit Overtime Modal (No multiplier, Auto COMP_OFF) */}
      <OvertimeFormModal
        open={otFormOpen}
        editingItem={editingItem}
        canApproveOt={canApproveOt}
        defaultDepartmentId={departmentId}
        onClose={() => {
          setOtFormOpen(false);
          setEditingItem(null);
        }}
        onSaved={() => {
          setOtFormOpen(false);
          setEditingItem(null);
          invalidateAll();
        }}
      />

      {/* Create/Edit Deduct Comp-Off Modal */}
      <DeductCompOffModal
        open={deductFormOpen}
        editingItem={editingItem?.entryType === 'COMP_OFF_DEDUCT' ? editingItem : null}
        canApproveOt={canApproveOt}
        isAdmin={user?.role === 'ADMIN'}
        defaultDepartmentId={departmentId}
        onClose={() => {
          setDeductFormOpen(false);
          setEditingItem(null);
        }}
        onSaved={() => {
          setDeductFormOpen(false);
          setEditingItem(null);
          invalidateAll();
        }}
      />

      {/* Delete confirm modal */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Xác nhận xóa phiếu"
        maxWidth="max-w-md"
      >
        {deleteTarget && (
          <div className="space-y-4">
            <div className="rounded-lg border border-rose-200 bg-rose-50/60 p-3 text-xs space-y-1 text-zinc-800">
              <div>
                Loại phiếu:{' '}
                <strong>
                  {deleteTarget.entryType === 'COMP_OFF_DEDUCT' ? 'Trừ bù giờ' : 'Tăng ca'}
                </strong>
              </div>
              <div>
                Nhân sự:{' '}
                <strong>
                  {deleteTarget.employee.fullName} ({deleteTarget.employee.employeeCode})
                </strong>{' '}
                · {deleteTarget.department.code}
              </div>
              <div>
                Ngày: <strong>{formatDateDMY(deleteTarget.workDate)}</strong> · Số giờ:{' '}
                <strong>
                  {deleteTarget.entryType === 'COMP_OFF_DEDUCT' ? '-' : '+'}
                  {fmtHours(deleteTarget.hours)}h
                </strong>
              </div>
              {deleteTarget.reason && (
                <div className="text-zinc-600">Lý do: {deleteTarget.reason}</div>
              )}
            </div>
            <p className="text-xs text-zinc-600">
              Sau khi xóa, quỹ bù giờ của nhân sự sẽ được tự động tính lại ngay lập tức.
            </p>
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setDeleteTarget(null)}
                disabled={deleteMutation.isPending}
              >
                Hủy
              </Button>
              <Button
                size="sm"
                className="bg-rose-600 hover:bg-rose-700"
                disabled={deleteMutation.isPending}
                onClick={() => deleteMutation.mutate(deleteTarget.id)}
              >
                {deleteMutation.isPending ? 'Đang xóa...' : 'Xác nhận xóa'}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Reject single modal */}
      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => {
          setRejectTarget(null);
          setRejectReason('');
        }}
        title="Từ chối phiếu"
      >
        <div className="space-y-3">
          <Label>Lý do từ chối *</Label>
          <textarea
            rows={3}
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            className="w-full rounded-md border border-zinc-300 px-3 py-2 text-xs"
            placeholder="Nhập lý do từ chối..."
          />
          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => setRejectTarget(null)}>
              Hủy
            </Button>
            <Button
              size="sm"
              className="bg-rose-600 hover:bg-rose-700"
              disabled={rejectReason.trim().length < 3 || rejectMutation.isPending}
              onClick={() =>
                rejectTarget &&
                rejectMutation.mutate({ id: rejectTarget.id, reviewNote: rejectReason.trim() })
              }
            >
              Xác nhận từ chối
            </Button>
          </div>
        </div>
      </Modal>

      {/* Batch reject modal */}
      <Modal
        open={batchRejectOpen}
        onClose={() => {
          setBatchRejectOpen(false);
          setRejectReason('');
        }}
        title={`Từ chối ${selectedIds.length} phiếu`}
      >
        <div className="space-y-3">
          <Label>Lý do từ chối *</Label>
          <textarea
            rows={3}
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            className="w-full rounded-md border border-zinc-300 px-3 py-2 text-xs"
            placeholder="Nhập lý do từ chối..."
          />
          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => setBatchRejectOpen(false)}>
              Hủy
            </Button>
            <Button
              size="sm"
              className="bg-rose-600 hover:bg-rose-700"
              disabled={rejectReason.trim().length < 3 || batchRejectMutation.isPending}
              onClick={() =>
                batchRejectMutation.mutate({ ids: selectedIds, reviewNote: rejectReason.trim() })
              }
            >
              Từ chối hàng loạt
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

function normalizeSearchVi(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .trim();
}

function OvertimeEmployeePicker({
  empList,
  loading,
  selectedEmpIds,
  onChangeSelected,
  mode = 'multiple',
  defaultDepartmentId = '',
  showCompOffBalance = false,
  accent = 'emerald',
  resetKey,
}: {
  empList: Employee[];
  loading: boolean;
  selectedEmpIds: string[];
  onChangeSelected: React.Dispatch<React.SetStateAction<string[]>>;
  mode?: 'multiple' | 'single';
  defaultDepartmentId?: string;
  showCompOffBalance?: boolean;
  accent?: 'emerald' | 'amber';
  resetKey: string | boolean;
}) {
  const [empSearch, setEmpSearch] = useState('');
  const [selectedDeptId, setSelectedDeptId] = useState(defaultDepartmentId);

  useEffect(() => {
    setEmpSearch('');
    setSelectedDeptId(defaultDepartmentId);
  }, [resetKey, defaultDepartmentId]);

  const deptOptions = useMemo(() => {
    const map = new Map<string, { id: string; code: string; name: string; count: number }>();
    for (const e of empList) {
      const id = e.departmentId || e.department?.id || '';
      if (!id) continue;
      const code = e.department?.code || 'Khác';
      const name = e.department?.name || code;
      const prev = map.get(id);
      if (prev) prev.count += 1;
      else map.set(id, { id, code, name, count: 1 });
    }
    return Array.from(map.values()).sort((a, b) => a.code.localeCompare(b.code, 'vi'));
  }, [empList]);

  // If inherited defaultDepartmentId isn't present in empList once loaded, reset to all
  useEffect(() => {
    if (!selectedDeptId || loading || deptOptions.length === 0) return;
    if (!deptOptions.some((d) => d.id === selectedDeptId)) {
      setSelectedDeptId('');
    }
  }, [deptOptions, loading, selectedDeptId]);

  const filteredEmps = useMemo(() => {
    const byDept = selectedDeptId
      ? empList.filter((e) => (e.departmentId || e.department?.id) === selectedDeptId)
      : empList;
    const q = normalizeSearchVi(empSearch);
    if (!q) return byDept;
    return byDept.filter((e) => {
      const hay = normalizeSearchVi(
        `${e.fullName} ${e.employeeCode} ${e.caddieNumber ?? ''} ${e.department?.code ?? ''} ${e.position ?? ''}`
      );
      return hay.includes(q);
    });
  }, [empList, selectedDeptId, empSearch]);

  const allVisiblePicked =
    filteredEmps.length > 0 && filteredEmps.every((e) => selectedEmpIds.includes(e.id));

  const checkedBg = accent === 'amber' ? 'bg-amber-50/70' : 'bg-emerald-50/70';

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Label className="mb-0">
            {mode === 'single' ? 'Nhân sự *' : `Chọn nhân sự (${selectedEmpIds.length})`}
          </Label>
          {mode === 'multiple' && filteredEmps.length > 0 && (
            <button
              type="button"
              onClick={() => {
                const ids = filteredEmps.map((e) => e.id);
                onChangeSelected((prev) =>
                  allVisiblePicked
                    ? prev.filter((id) => !ids.includes(id))
                    : Array.from(new Set([...prev, ...ids]))
                );
              }}
              className="text-[11px] font-semibold text-emerald-700 hover:underline cursor-pointer"
            >
              {allVisiblePicked ? 'Bỏ chọn nhóm này' : `Chọn tất cả (${filteredEmps.length})`}
            </button>
          )}
          {mode === 'multiple' && selectedEmpIds.length > 0 && (
            <button
              type="button"
              onClick={() => onChangeSelected([])}
              className="text-[11px] font-medium text-rose-600 hover:underline cursor-pointer"
            >
              Xóa chọn
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {deptOptions.length > 1 && (
          <Select
            className="h-8 w-full sm:w-48 text-xs"
            value={selectedDeptId}
            onChange={(e) => setSelectedDeptId(e.target.value)}
            aria-label="Lọc bộ phận"
          >
            <option value="">Tất cả bộ phận ({empList.length})</option>
            {deptOptions.map((d) => (
              <option key={d.id} value={d.id}>
                {d.code} ({d.count})
              </option>
            ))}
          </Select>
        )}
        <Input
          className="h-8 flex-1 min-w-[160px] text-xs"
          placeholder="Tìm tên, mã NV, #caddie..."
          value={empSearch}
          onChange={(e) => setEmpSearch(e.target.value)}
        />
      </div>

      <div className="max-h-48 overflow-auto rounded-lg border border-zinc-200 divide-y divide-zinc-100">
        {loading && (
          <div className="px-3 py-4 text-center text-xs text-zinc-500">
            Đang tải danh sách nhân sự...
          </div>
        )}
        {!loading && filteredEmps.length === 0 && (
          <div className="px-3 py-4 text-center text-xs text-zinc-500">
            Không tìm thấy nhân sự phù hợp.
          </div>
        )}
        {filteredEmps.map((emp) => {
          const checked = selectedEmpIds.includes(emp.id);
          const bal = Number((emp as Employee & { compOffBalance?: number }).compOffBalance ?? 0);
          return (
            <label
              key={emp.id}
              className={cn(
                'flex items-center justify-between gap-2 px-3 py-1.5 text-xs cursor-pointer hover:bg-zinc-50',
                checked && checkedBg
              )}
            >
              <span className="flex items-center gap-2 min-w-0">
                <input
                  type={mode === 'single' ? 'radio' : 'checkbox'}
                  name={mode === 'single' ? 'ot-single-employee' : undefined}
                  checked={checked}
                  onChange={() => {
                    if (mode === 'single') {
                      onChangeSelected([emp.id]);
                    } else {
                      onChangeSelected((prev) =>
                        prev.includes(emp.id)
                          ? prev.filter((id) => id !== emp.id)
                          : [...prev, emp.id]
                      );
                    }
                  }}
                />
                <span className="font-medium text-zinc-900 truncate">{emp.fullName}</span>
                <span className="text-[11px] font-mono text-zinc-400">{emp.employeeCode}</span>
              </span>
              <span className="flex items-center gap-2 shrink-0">
                {showCompOffBalance && (
                  <span className="text-[10px] font-semibold text-emerald-700 tabular-nums">
                    Quỹ: {fmtHours(bal)}h
                  </span>
                )}
                <span className="text-[10px] text-zinc-500 shrink-0">{emp.department?.code}</span>
              </span>
            </label>
          );
        })}
      </div>
    </div>
  );
}

function OvertimeFormModal({
  open,
  editingItem,
  canApproveOt,
  defaultDepartmentId,
  onClose,
  onSaved,
}: {
  open: boolean;
  editingItem: OvertimeRecordItem | null;
  canApproveOt: boolean;
  defaultDepartmentId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [selectedEmpIds, setSelectedEmpIds] = useState<string[]>([]);
  const [workDate, setWorkDate] = useState('2027-01-05');
  const [startTime, setStartTime] = useState('17:30');
  const [endTime, setEndTime] = useState('19:30');
  const [reason, setReason] = useState('');
  const [approveImmediately, setApproveImmediately] = useState(canApproveOt);
  const [saving, setSaving] = useState(false);

  const { data: empList = [], isLoading: loadingEmps } = useQuery<Employee[]>({
    queryKey: ['employees-for-overtime'],
    queryFn: async () => {
      const payload = (await http.get('/employees', { params: { status: 'ACTIVE' } })).data?.data;
      if (Array.isArray(payload)) return payload as Employee[];
      if (payload && Array.isArray(payload.items)) return payload.items as Employee[];
      return [];
    },
    enabled: open,
    staleTime: 0,
    refetchOnMount: 'always',
  });

  useEffect(() => {
    if (!open) return;
    if (editingItem) {
      setWorkDate(editingItem.workDate);
      setStartTime(editingItem.startTime);
      setEndTime(editingItem.endTime);
      setReason(editingItem.reason);
      setSelectedEmpIds([editingItem.employeeId]);
    } else {
      setSelectedEmpIds([]);
      setStartTime('17:30');
      setEndTime('19:30');
      setReason('');
      setApproveImmediately(canApproveOt);
    }
  }, [open, editingItem, canApproveOt]);

  const preview = calcDurationPreview(startTime, endTime);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!preview) {
      toast.error('Khung giờ tăng ca không hợp lệ.');
      return;
    }
    if (reason.trim().length < 3) {
      toast.error('Vui lòng nhập lý do tăng ca.');
      return;
    }
    if (selectedEmpIds.length === 0) {
      toast.error('Vui lòng chọn ít nhất 1 nhân sự.');
      return;
    }
    setSaving(true);
    try {
      if (editingItem) {
        await http.patch(`/overtime/${editingItem.id}`, {
          employeeId: selectedEmpIds[0],
          workDate,
          startTime,
          endTime,
          reason: reason.trim(),
        });
        toast.success('Đã cập nhật phiếu tăng ca.');
      } else {
        await http.post('/overtime', {
          employeeIds: selectedEmpIds,
          workDate,
          startTime,
          endTime,
          reason: reason.trim(),
          approveImmediately: canApproveOt ? approveImmediately : false,
        });
        toast.success('Đã tạo phiếu tăng ca (hệ số 1, cộng quỹ bù giờ).');
      }
      onSaved();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingItem ? 'Sửa phiếu tăng ca' : 'Tạo phiếu tăng ca'}
      maxWidth="max-w-xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <OvertimeEmployeePicker
          empList={empList}
          loading={loadingEmps}
          selectedEmpIds={selectedEmpIds}
          onChangeSelected={setSelectedEmpIds}
          mode={editingItem ? 'single' : 'multiple'}
          defaultDepartmentId={editingItem ? editingItem.departmentId : defaultDepartmentId}
          accent="emerald"
          resetKey={`${open}-${editingItem?.id ?? 'new'}`}
        />

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <Label>Ngày tăng ca *</Label>
            <DateInputDMY
              value={workDate}
              onChange={setWorkDate}
              required
              ariaLabel="Ngày tăng ca"
            />
          </div>
          <div>
            <Label>Từ giờ *</Label>
            <TimeInput24h value={startTime} onChange={setStartTime} ariaLabel="Từ giờ" />
          </div>
          <div>
            <Label>Đến giờ *</Label>
            <TimeInput24h value={endTime} onChange={setEndTime} ariaLabel="Đến giờ" />
          </div>
        </div>

        <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50/60 px-3.5 py-2 text-xs">
          <span className="text-emerald-900">Thời lượng cộng quỹ bù giờ (hệ số 1)</span>
          <span className="font-bold text-emerald-900 tabular-nums">
            {preview ? `${preview.hours.toFixed(2)} giờ` : '—'}
          </span>
        </div>

        <div>
          <Label>Lý do tăng ca *</Label>
          <textarea
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="w-full rounded-md border border-zinc-300 px-3 py-2 text-xs"
            placeholder="Nội dung công việc tăng ca..."
          />
        </div>

        {!editingItem && canApproveOt && (
          <label className="flex items-center gap-2 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={approveImmediately}
              onChange={(e) => setApproveImmediately(e.target.checked)}
            />
            <span className="text-zinc-800">Duyệt &amp; cộng quỹ bù giờ ngay</span>
          </label>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Hủy
          </Button>
          <Button type="submit" size="sm" disabled={saving || !preview}>
            {saving ? 'Đang lưu...' : editingItem ? 'Lưu thay đổi' : 'Tạo phiếu tăng ca'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function DeductCompOffModal({
  open,
  editingItem,
  canApproveOt,
  isAdmin,
  defaultDepartmentId,
  onClose,
  onSaved,
}: {
  open: boolean;
  editingItem: OvertimeRecordItem | null;
  canApproveOt: boolean;
  isAdmin: boolean;
  defaultDepartmentId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [selectedEmpIds, setSelectedEmpIds] = useState<string[]>([]);
  const [workDate, setWorkDate] = useState('2027-01-05');
  const [hours, setHours] = useState('4');
  const [reason, setReason] = useState('');
  const [approveImmediately, setApproveImmediately] = useState(canApproveOt);
  const [allowNegative, setAllowNegative] = useState(false);
  const [saving, setSaving] = useState(false);

  const { data: empList = [], isLoading: loadingEmps } = useQuery<Employee[]>({
    queryKey: ['employees-for-overtime'],
    queryFn: async () => {
      const payload = (await http.get('/employees', { params: { status: 'ACTIVE' } })).data?.data;
      if (Array.isArray(payload)) return payload as Employee[];
      if (payload && Array.isArray(payload.items)) return payload.items as Employee[];
      return [];
    },
    enabled: open,
    staleTime: 0,
    refetchOnMount: 'always',
  });

  useEffect(() => {
    if (!open) return;
    if (editingItem) {
      setWorkDate(editingItem.workDate);
      setHours(String(editingItem.hours));
      setReason(editingItem.reason);
      setSelectedEmpIds([editingItem.employeeId]);
    } else {
      setSelectedEmpIds([]);
      setHours('4');
      setReason('');
      setApproveImmediately(canApproveOt);
      setAllowNegative(false);
    }
  }, [open, editingItem, canApproveOt]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const h = Number(hours);
    if (!Number.isFinite(h) || h < 0.5 || h > 24) {
      toast.error('Số giờ trừ phải từ 0.5 đến 24 giờ.');
      return;
    }
    if (reason.trim().length < 3) {
      toast.error('Vui lòng nhập lý do trừ bù giờ.');
      return;
    }
    if (selectedEmpIds.length === 0) {
      toast.error('Vui lòng chọn ít nhất 1 nhân sự.');
      return;
    }
    setSaving(true);
    try {
      if (editingItem) {
        await http.patch(`/overtime/${editingItem.id}`, {
          employeeId: selectedEmpIds[0],
          workDate,
          hours: h,
          reason: reason.trim(),
        });
        toast.success('Đã cập nhật phiếu trừ bù giờ.');
      } else {
        await http.post('/overtime/deduct', {
          employeeIds: selectedEmpIds,
          workDate,
          hours: h,
          reason: reason.trim(),
          approveImmediately: canApproveOt ? approveImmediately : false,
          allowNegative: isAdmin ? allowNegative : false,
        });
        toast.success('Đã tạo phiếu trừ bù giờ.');
      }
      onSaved();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingItem ? 'Sửa phiếu trừ bù giờ' : 'Tạo trừ bù giờ'}
      maxWidth="max-w-xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <OvertimeEmployeePicker
          empList={empList}
          loading={loadingEmps}
          selectedEmpIds={selectedEmpIds}
          onChangeSelected={setSelectedEmpIds}
          mode={editingItem ? 'single' : 'multiple'}
          defaultDepartmentId={editingItem ? editingItem.departmentId : defaultDepartmentId}
          showCompOffBalance
          accent="amber"
          resetKey={`${open}-${editingItem?.id ?? 'new'}`}
        />

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <Label>Ngày trừ bù *</Label>
            <DateInputDMY
              value={workDate}
              onChange={setWorkDate}
              required
              ariaLabel="Ngày trừ bù"
            />
          </div>
          <div>
            <Label>Số giờ trừ *</Label>
            <div className="flex items-center gap-1.5">
              <Input
                type="number"
                step="0.5"
                min="0.5"
                max="24"
                value={hours}
                onChange={(e) => setHours(e.target.value)}
                className="flex-1"
              />
              {[2, 4, 8].map((preset) => (
                <Button
                  key={preset}
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-9 px-2 text-xs"
                  onClick={() => setHours(String(preset))}
                >
                  {preset}h
                </Button>
              ))}
            </div>
          </div>
        </div>

        <div>
          <Label>Lý do trừ bù giờ *</Label>
          <textarea
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="w-full rounded-md border border-zinc-300 px-3 py-2 text-xs"
            placeholder="VD: Nghỉ bù buổi chiều / Khấu trừ giờ bù..."
          />
        </div>

        {!editingItem && (
          <div className="flex flex-wrap items-center gap-5 text-xs">
            {canApproveOt && (
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={approveImmediately}
                  onChange={(e) => setApproveImmediately(e.target.checked)}
                />
                <span className="text-zinc-800">Duyệt &amp; trừ quỹ bù giờ ngay</span>
              </label>
            )}
            {isAdmin && (
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowNegative}
                  onChange={(e) => setAllowNegative(e.target.checked)}
                />
                <span className="text-amber-800">Cho phép trừ âm quỹ</span>
              </label>
            )}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Hủy
          </Button>
          <Button
            type="submit"
            size="sm"
            className="bg-amber-600 hover:bg-amber-700"
            disabled={saving}
          >
            {saving ? 'Đang lưu...' : editingItem ? 'Lưu thay đổi' : 'Tạo trừ bù giờ'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
