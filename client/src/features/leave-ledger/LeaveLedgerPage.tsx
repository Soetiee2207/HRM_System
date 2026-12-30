import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Download,
  Upload,
  Search,
  RefreshCw,
  CalendarRange,
  ChevronDown,
  ChevronRight,
  Settings2,
  Info,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { http, getApiErrorMessage } from '@/api/http';
import { hasPermission } from '@/lib/permissions';
import { useAuth } from '@/stores/auth.context';
import type {
  Department,
  LeaveLedgerMonthSnapshot,
  LeaveLedgerResponse,
  LeaveLedgerRow,
} from '@/types';
import { Badge, Button, Input, Label, Modal, Select, SlideOver } from '@/components/ui/primitives';
import { DateInputDMY } from '@/components/ui/DateInputDMY';
import { formatDateDMY } from '@/lib/dateFormat';
import { MobileFilterSheet } from '@/components/ui/MobileFilterSheet';
import { InlineNoteCell } from '@/components/ui/InlineNoteCell';
import { LeaveLedgerCellEditor } from '@/components/leave-ledger/LeaveLedgerCellEditor';
import { CaddieNumberTag, EmploymentTypeBadge } from '@/components/ui/EmploymentBadges';
import { MobileLeaveLedgerList } from '@/components/mobile/MobileCards';
import { cn } from '@/lib/utils';
import {
  buildDailyLeaveTooltip,
  buildMonthWeeks,
  getClientCurrentWeekEndYMD,
  getDayMeta,
  getDefaultWeekIndexForMonth,
  getVisibleDaysForScope,
  groupLeaveLedgerByDepartment,
  type DayColumnMeta,
  type LeaveLedgerDateScope,
  type LeaveLedgerDepartmentGroup,
} from './leaveLedgerGroup.util';

function formatNum(v: number) {
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

export function LeaveLedgerPage() {
  const { user, serverToday } = useAuth();
  const canManageLeaveLedger = hasPermission(user, 'leave_ledger.manage');
  const canEditLeaveLedger = hasPermission(user, 'leave_ledger.edit') || canManageLeaveLedger;
  const canViewAllDepts = hasPermission(user, 'leave_ledger.view_all_depts') || canManageLeaveLedger;
  const queryClient = useQueryClient();

  const defaultYear = 2027;
  const defaultMonth = serverToday?.startsWith(`${defaultYear}-`)
    ? Number(serverToday.slice(5, 7))
    : 1;

  const [year, setYear] = useState<number>(defaultYear);
  const [month, setMonth] = useState<number>(defaultMonth);
  const [departmentId, setDepartmentId] = useState('');
  const [statusFilter, setStatusFilter] = useState('ACTIVE');
  const [empTypeFilter, setEmpTypeFilter] = useState('');
  const [search, setSearch] = useState('');
  const [summaryMode, setSummaryMode] = useState<'MONTH' | 'YTD'>('MONTH');
  const [dateScope, setDateScope] = useState<LeaveLedgerDateScope>('UP_TO_CURRENT_WEEK');
  const [selectedWeekIdx, setSelectedWeekIdx] = useState<number>(0);

  const [detailEmp, setDetailEmp] = useState<LeaveLedgerRow | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [rolloverOpen, setRolloverOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [collapsedDepts, setCollapsedDepts] = useState<Record<string, boolean>>({});
  const [deptVisibleLimits, setDeptVisibleLimits] = useState<Record<string, number>>({});

  const daysInMonth = useMemo(
    () => new Date(Date.UTC(year, month, 0)).getUTCDate(),
    [year, month]
  );
  const serverWeekEndYMD = useMemo(
    () => getClientCurrentWeekEndYMD(serverToday ?? undefined),
    [serverToday]
  );
  const monthWeeks = useMemo(
    () => buildMonthWeeks(year, month, daysInMonth, serverWeekEndYMD || undefined),
    [year, month, daysInMonth, serverWeekEndYMD]
  );
  const safeWeekIdx = Math.min(Math.max(0, selectedWeekIdx), Math.max(0, monthWeeks.length - 1));
  const activeWeek = monthWeeks[safeWeekIdx];
  const includeFuture =
    dateScope === 'FULL_MONTH' || (dateScope === 'SINGLE_WEEK' && Boolean(activeWeek?.isFutureWeek));

  useEffect(() => {
    const weeks = buildMonthWeeks(year, month, daysInMonth, serverWeekEndYMD || undefined);
    setSelectedWeekIdx(getDefaultWeekIndexForMonth(weeks));
  }, [year, month, daysInMonth, serverWeekEndYMD]);

  useEffect(() => {
    setDeptVisibleLimits({});
  }, [year, month, departmentId, statusFilter, empTypeFilter, search, dateScope, safeWeekIdx]);

  const { data: departments = [] } = useQuery<Department[]>({
    queryKey: ['departments-list'],
    queryFn: async () => {
      const res = await http.get('/departments');
      return res.data.data;
    },
    enabled: canViewAllDepts,
  });

  const ledgerQueryKey = useMemo(
    () =>
      [
        'leave-ledger',
        year,
        month,
        departmentId,
        statusFilter,
        empTypeFilter,
        includeFuture,
      ] as const,
    [year, month, departmentId, statusFilter, empTypeFilter, includeFuture]
  );
  const { data: ledger, isLoading, isFetching } = useQuery<LeaveLedgerResponse>({
    queryKey: ledgerQueryKey,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const res = await http.get('/leave-ledger', {
        params: {
          year,
          month,
          status: statusFilter,
          includeFuture: String(includeFuture),
          ...(departmentId ? { departmentId } : {}),
          ...(empTypeFilter ? { employmentType: empTypeFilter } : {}),
        },
      });
      return res.data.data;
    },
  });

  const cutoffWeekEndYMD = serverWeekEndYMD || ledger?.currentWeekEndDate || '';

  const visibleDays = useMemo(
    () =>
      getVisibleDaysForScope({
        year,
        month,
        daysInMonth,
        scope: dateScope,
        selectedWeekIndex: safeWeekIdx,
        currentWeekEndYMD: cutoffWeekEndYMD || undefined,
      }),
    [year, month, daysInMonth, dateScope, safeWeekIdx, cutoffWeekEndYMD]
  );

  const visibleDayMetas = useMemo(
    () => visibleDays.map((d) => getDayMeta(year, month, d)),
    [visibleDays, year, month]
  );

  const scopeSummaryLabel = useMemo(() => {
    const mStr = String(month).padStart(2, '0');
    if (dateScope === 'FULL_MONTH') {
      return `Cả tháng (${daysInMonth} ngày)`;
    }
    if (dateScope === 'SINGLE_WEEK') {
      return activeWeek
        ? `${activeWeek.label} · ${visibleDays.length}/${daysInMonth} ngày`
        : `${visibleDays.length}/${daysInMonth} ngày`;
    }
    if (visibleDays.length === 0) {
      return `Tháng ${mStr}/${year} chưa đến tuần làm việc`;
    }
    const first = String(visibleDays[0]).padStart(2, '0');
    const last = String(visibleDays[visibleDays.length - 1]).padStart(2, '0');
    const rangeText = first === last ? `${first}/${mStr}` : `${first}/${mStr} – ${last}/${mStr}`;
    return `Đến hết tuần này (${rangeText} · ${visibleDays.length}/${daysInMonth} ngày)`;
  }, [dateScope, month, year, daysInMonth, activeWeek, visibleDays]);

  const handleExportExcel = async () => {
    setExporting(true);
    try {
      const isPartial = visibleDays.length > 0 && visibleDays.length < daysInMonth;
      const res = await http.get('/leave-ledger/export-excel', {
        params: {
          year,
          month,
          includeFuture: String(includeFuture),
          ...(departmentId ? { departmentId } : {}),
          ...(isPartial
            ? { startDay: visibleDays[0], endDay: visibleDays[visibleDays.length - 1] }
            : {}),
        },
        responseType: 'blob',
      });
      const blob = new Blob([res.data], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const rangeSuffix = isPartial
        ? `_${String(visibleDays[0]).padStart(2, '0')}-${String(visibleDays[visibleDays.length - 1]).padStart(2, '0')}`
        : '';
      a.download = `BANG_PHEP_THANG_${String(month).padStart(2, '0')}_${year}${rangeSuffix}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(
        `Đã xuất Bảng Phép Tháng ${String(month).padStart(2, '0')}/${year}${isPartial ? ` (${String(visibleDays[0]).padStart(2, '0')}–${String(visibleDays[visibleDays.length - 1]).padStart(2, '0')}/${String(month).padStart(2, '0')})` : ''}.`
      );
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setExporting(false);
    }
  };

  const rolloverMutation = useMutation({
    mutationFn: async () => {
      const res = await http.post('/leave-ledger/rollover', {
        fromYear: year,
        toYear: year + 1,
      });
      return res.data.data;
    },
    onSuccess: (data) => {
      toast.success(
        `Đã chốt chuyển phép tồn cho ${data.updatedCount} nhân sự sang năm ${data.toYear} (tối đa 2 ngày, hạn 31/03/${data.toYear}).`
      );
      setRolloverOpen(false);
      queryClient.invalidateQueries({ queryKey: ['leave-ledger'] });
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const noteMutation = useMutation({
    mutationFn: async ({ employeeId, notes }: { employeeId: string; notes: string | null }) => {
      await http.patch(`/leave-ledger/note/${employeeId}`, { year, notes });
    },
    onMutate: async (vars) => {
      await queryClient.cancelQueries({ queryKey: ledgerQueryKey });
      const previous = queryClient.getQueryData<LeaveLedgerResponse>(ledgerQueryKey);
      if (previous) {
        queryClient.setQueryData<LeaveLedgerResponse>(ledgerQueryKey, {
          ...previous,
          rows: previous.rows.map((r) =>
            r.employeeId === vars.employeeId
              ? { ...r, config: { ...r.config, notes: vars.notes } }
              : r
          ),
        });
      }
      return { previous };
    },
    onSuccess: (_data, vars) => {
      toast.success(vars.notes ? 'Đã lưu ghi chú bảng phép.' : 'Đã xóa ghi chú bảng phép.');
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(ledgerQueryKey, ctx.previous);
      toast.error(getApiErrorMessage(err));
    },
  });

  const cellMutation = useMutation({
    mutationFn: async (vars: {
      employeeId: string;
      workDate: string;
      shiftCode: string;
      cellNote?: string | null;
    }) => {
      const res = await http.put('/leave-ledger/cell', {
        ...vars,
        year,
        month,
        includeFuture,
      });
      return res.data.data as { updatedRow?: LeaveLedgerRow | null };
    },
    onMutate: async (vars) => {
      await queryClient.cancelQueries({ queryKey: ledgerQueryKey });
      const previous = queryClient.getQueryData<LeaveLedgerResponse>(ledgerQueryKey);
      if (previous) {
        queryClient.setQueryData<LeaveLedgerResponse>(ledgerQueryKey, {
          ...previous,
          rows: previous.rows.map((r) => {
            if (r.employeeId !== vars.employeeId) return r;
            const nextDays = { ...r.monthDays };
            if (!vars.shiftCode.trim()) {
              delete nextDays[vars.workDate];
            } else {
              const prevEntry = nextDays[vars.workDate];
              nextDays[vars.workDate] = {
                shiftCode: vars.shiftCode.trim(),
                note: vars.cellNote !== undefined ? vars.cellNote : prevEntry?.note ?? null,
              };
            }
            return { ...r, monthDays: nextDays };
          }),
        });
      }
      return { previous };
    },
    onSuccess: (data, vars) => {
      if (data?.updatedRow) {
        const updated = data.updatedRow;
        queryClient.setQueryData<LeaveLedgerResponse>(ledgerQueryKey, (curr) => {
          if (!curr) return curr;
          return {
            ...curr,
            rows: curr.rows.map((r) => (r.employeeId === updated.employeeId ? updated : r)),
          };
        });
      }
      queryClient.invalidateQueries({ queryKey: ['weekly-schedule'], refetchType: 'none' });
      queryClient.invalidateQueries({ queryKey: ['timesheets'], refetchType: 'none' });
      if (!vars.shiftCode.trim()) {
        toast.success('Đã xóa ô ngày trên bảng phép.');
      }
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(ledgerQueryKey, ctx.previous);
      toast.error(getApiErrorMessage(err));
    },
  });

  const allRows = ledger?.rows ?? [];
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allRows;
    return allRows.filter(
      (r) =>
        r.fullName.toLowerCase().includes(q) ||
        r.employeeCode.toLowerCase().includes(q) ||
        (r.caddieNumber ?? '').toLowerCase().includes(q) ||
        r.position.toLowerCase().includes(q)
    );
  }, [allRows, search]);

  const { groups: deptGroups, companyTotals } = useMemo(
    () => groupLeaveLedgerByDepartment(rows, visibleDays, year, month, summaryMode),
    [rows, visibleDays, year, month, summaryMode]
  );

  const totalColCount = 10 + visibleDays.length + (month >= 2 ? 3 : 2) + 9 + 1;

  const { deptRowOffsets, totalNavigableRows } = useMemo(() => {
    const offsets: Record<string, number> = {};
    let cursor = 0;
    for (const g of deptGroups) {
      offsets[g.departmentId] = cursor;
      if (!collapsedDepts[g.departmentId]) {
        const limit = search.trim() ? g.rows.length : (deptVisibleLimits[g.departmentId] ?? 80);
        cursor += Math.min(g.rows.length, limit);
      }
    }
    return { deptRowOffsets: offsets, totalNavigableRows: cursor };
  }, [deptGroups, collapsedDepts, deptVisibleLimits, search]);

  const navigateCell = useCallback(
    (rowIndex: number, colIndex: number, dRow: number, dCol: number) => {
      const nextRow = rowIndex + dRow;
      const nextCol = colIndex + dCol;
      if (nextRow < 0 || nextRow >= totalNavigableRows || nextCol < 0 || nextCol >= visibleDays.length) {
        return;
      }
      const el = document.querySelector<HTMLButtonElement>(
        `button[data-ll-coord="${nextRow}-${nextCol}"]`
      );
      el?.focus();
    },
    [totalNavigableRows, visibleDays.length]
  );

  const handleSaveCell = useCallback(
    (employeeId: string, workDate: string, payload: { shiftCode: string; cellNote?: string | null }) => {
      cellMutation.mutate({
        employeeId,
        workDate,
        shiftCode: payload.shiftCode,
        ...(payload.cellNote !== undefined ? { cellNote: payload.cellNote } : {}),
      });
    },
    [cellMutation]
  );

  const handleSaveNote = useCallback(
    (employeeId: string, notes: string | null) => {
      noteMutation.mutate({ employeeId, notes });
    },
    [noteMutation]
  );

  const handleOpenDetail = useCallback((row: LeaveLedgerRow) => {
    setDetailEmp(row);
  }, []);

  return (
    <div className="flex h-full flex-col overflow-x-hidden overflow-y-hidden bg-white">
      {/* Mobile Compact 1-Row Header */}
      <header className="flex h-12 items-center justify-between gap-2 border-b border-zinc-200 bg-white px-3 shrink-0 md:hidden">
        <div className="flex items-center gap-2 min-w-0">
          <CalendarRange className="h-4 w-4 text-emerald-700 shrink-0" />
          <span className="truncate text-sm font-bold text-zinc-950">
            Phép năm T{String(month).padStart(2, '0')}/{year}
          </span>
        </div>
        <MobileFilterSheet
          title="Lọc & Thao tác Bảng phép"
          activeCount={
            (departmentId ? 1 : 0) +
            (empTypeFilter ? 1 : 0) +
            (statusFilter !== 'ACTIVE' ? 1 : 0) +
            (search.trim() ? 1 : 0)
          }
          onReset={() => {
            setDepartmentId('');
            setEmpTypeFilter('');
            setStatusFilter('ACTIVE');
            setSearch('');
          }}
        >
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-700">Năm</label>
              <Select
                value={year}
                onChange={(e) => setYear(Number(e.target.value))}
                className="h-10 w-full text-xs"
              >
                <option value={2026}>2026</option>
                <option value={2027}>2027</option>
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-700">Tháng</label>
              <Select
                value={month}
                onChange={(e) => setMonth(Number(e.target.value))}
                className="h-10 w-full text-xs"
              >
                {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                  <option key={m} value={m}>
                    Tháng {String(m).padStart(2, '0')}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-zinc-700">Tìm nhân sự</label>
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tên, mã NV, #caddie..."
              className="h-10 text-xs"
            />
          </div>
          {canViewAllDepts && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-700">Bộ phận</label>
              <Select
                value={departmentId}
                onChange={(e) => setDepartmentId(e.target.value)}
                className="h-10 w-full text-xs"
              >
                <option value="">Tất cả bộ phận</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} — {d.name}
                  </option>
                ))}
              </Select>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-700">Loại hình</label>
              <Select
                value={empTypeFilter}
                onChange={(e) => setEmpTypeFilter(e.target.value)}
                className="h-10 w-full text-xs"
              >
                <option value="">Tất cả</option>
                <option value="FULL_TIME">Full-time</option>
                <option value="PART_TIME">Part-time</option>
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-700">Trạng thái</label>
              <Select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="h-10 w-full text-xs"
              >
                <option value="ACTIVE">Đang làm việc</option>
                <option value="MATERNITY_LEAVE">Thai sản</option>
                <option value="RESIGNED">Đã nghỉ</option>
                <option value="ALL">Tất cả</option>
              </Select>
            </div>
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-zinc-700">Phạm vi ngày hiển thị</label>
            <div className="grid grid-cols-3 gap-1.5">
              <Button
                variant={dateScope === 'UP_TO_CURRENT_WEEK' ? 'primary' : 'outline'}
                size="sm"
                className="h-9 px-2 text-[11px]"
                onClick={() => setDateScope('UP_TO_CURRENT_WEEK')}
              >
                Đến tuần này
              </Button>
              <Button
                variant={dateScope === 'SINGLE_WEEK' ? 'primary' : 'outline'}
                size="sm"
                className="h-9 px-2 text-[11px]"
                onClick={() => setDateScope('SINGLE_WEEK')}
              >
                Từng tuần
              </Button>
              <Button
                variant={dateScope === 'FULL_MONTH' ? 'primary' : 'outline'}
                size="sm"
                className="h-9 px-2 text-[11px]"
                onClick={() => setDateScope('FULL_MONTH')}
              >
                Cả tháng
              </Button>
            </div>
            {dateScope === 'SINGLE_WEEK' && (
              <Select
                value={safeWeekIdx}
                onChange={(e) => setSelectedWeekIdx(Number(e.target.value))}
                className="h-10 w-full text-xs"
              >
                {monthWeeks.map((w) => (
                  <option key={w.index} value={w.index}>
                    {w.label}
                    {w.isCurrentWeek ? ' · Tuần này' : w.isFutureWeek ? ' · Sắp tới' : ''}
                  </option>
                ))}
              </Select>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1">
            <Button
              variant={summaryMode === 'MONTH' ? 'primary' : 'outline'}
              size="sm"
              className="h-9"
              onClick={() => setSummaryMode('MONTH')}
            >
              Tháng {String(month).padStart(2, '0')}
            </Button>
            <Button
              variant={summaryMode === 'YTD' ? 'primary' : 'outline'}
              size="sm"
              className="h-9"
              onClick={() => setSummaryMode('YTD')}
            >
              Lũy kế năm
            </Button>
          </div>
          <div className="flex flex-wrap gap-2 border-t border-zinc-100 pt-3">
            <Button size="sm" disabled={exporting} onClick={handleExportExcel}>
              <Download className="h-3.5 w-3.5" /> Xuất Excel
            </Button>
          </div>
        </MobileFilterSheet>
      </header>

      {/* Desktop Header */}
      <header className="hidden md:flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 px-4 py-3 sm:px-6 shrink-0">
        <div>
          <h1 className="text-base font-semibold tracking-tight text-zinc-950 flex items-center gap-2">
            <CalendarRange className="h-4 w-4 text-emerald-700" />
            <span>Bảng Phép Năm {year}</span>
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Select
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            className="h-8 w-24 text-xs"
          >
            <option value={2026}>2026</option>
            <option value={2027}>2027</option>
          </Select>

          <Select
            value={month}
            onChange={(e) => setMonth(Number(e.target.value))}
            className="h-8 w-28 text-xs"
          >
            {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
              <option key={m} value={m}>
                Tháng {String(m).padStart(2, '0')}
              </option>
            ))}
          </Select>

          <div className="inline-flex rounded-md border border-emerald-200 bg-emerald-50/70 p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setDateScope('UP_TO_CURRENT_WEEK')}
              className={cn(
                'rounded px-2 py-1 font-medium cursor-pointer transition-colors',
                dateScope === 'UP_TO_CURRENT_WEEK'
                  ? 'bg-emerald-700 text-white shadow-2xs'
                  : 'text-emerald-900 hover:bg-emerald-100/70'
              )}
              title="Chỉ hiển thị từ ngày mùng 1 đến hết Chủ Nhật của tuần hiện tại"
            >
              Đến tuần này
            </button>
            <button
              type="button"
              onClick={() => setDateScope('SINGLE_WEEK')}
              className={cn(
                'rounded px-2 py-1 font-medium cursor-pointer transition-colors',
                dateScope === 'SINGLE_WEEK'
                  ? 'bg-emerald-700 text-white shadow-2xs'
                  : 'text-emerald-900 hover:bg-emerald-100/70'
              )}
              title="Xem gọn từng tuần trong tháng (tối đa 7 cột)"
            >
              Từng tuần
            </button>
            <button
              type="button"
              onClick={() => setDateScope('FULL_MONTH')}
              className={cn(
                'rounded px-2 py-1 font-medium cursor-pointer transition-colors',
                dateScope === 'FULL_MONTH'
                  ? 'bg-emerald-700 text-white shadow-2xs'
                  : 'text-emerald-900 hover:bg-emerald-100/70'
              )}
              title="Hiển thị đầy đủ tất cả các ngày trong tháng"
            >
              Cả tháng
            </button>
          </div>

          {dateScope === 'SINGLE_WEEK' && (
            <Select
              value={safeWeekIdx}
              onChange={(e) => setSelectedWeekIdx(Number(e.target.value))}
              className="h-8 w-40 text-xs"
              aria-label="Chọn tuần trong tháng"
            >
              {monthWeeks.map((w) => (
                <option key={w.index} value={w.index}>
                  {w.shortLabel}
                  {w.isCurrentWeek ? ' · Nay' : ''}
                </option>
              ))}
            </Select>
          )}

          {canViewAllDepts && (
            <Select
              value={departmentId}
              onChange={(e) => setDepartmentId(e.target.value)}
              className="h-8 w-40 text-xs"
            >
              <option value="">Tất cả bộ phận</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.code} — {d.name}
                </option>
              ))}
            </Select>
          )}

          <Select
            value={empTypeFilter}
            onChange={(e) => setEmpTypeFilter(e.target.value)}
            className="h-8 w-32 text-xs"
          >
            <option value="">Mọi loại hình</option>
            <option value="FULL_TIME">Full-time</option>
            <option value="PART_TIME">Part-time</option>
          </Select>

          <Select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-8 w-32 text-xs"
          >
            <option value="ACTIVE">Đang làm việc</option>
            <option value="MATERNITY_LEAVE">Nghỉ thai sản</option>
            <option value="RESIGNED">Đã nghỉ việc</option>
            <option value="ALL">Tất cả</option>
          </Select>

          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-400" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tên, Mã NV, #Caddie..."
              className="h-8 w-44 pl-8 text-xs"
            />
          </div>

          <div className="inline-flex rounded-md border border-zinc-200 bg-zinc-50 p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setSummaryMode('MONTH')}
              className={cn(
                'rounded px-2 py-1 font-medium cursor-pointer',
                summaryMode === 'MONTH' ? 'bg-white text-zinc-950 shadow-2xs' : 'text-zinc-600'
              )}
            >
              Số liệu Tháng {String(month).padStart(2, '0')}
            </button>
            <button
              type="button"
              onClick={() => setSummaryMode('YTD')}
              className={cn(
                'rounded px-2 py-1 font-medium cursor-pointer',
                summaryMode === 'YTD' ? 'bg-white text-zinc-950 shadow-2xs' : 'text-zinc-600'
              )}
            >
              Lũy kế năm
            </button>
          </div>

          {canManageLeaveLedger && (
            <>
              <Button variant="outline" size="sm" onClick={() => setImportOpen(true)}>
                <Upload className="h-3.5 w-3.5" />
                <span>Import Excel</span>
              </Button>
              <Button variant="outline" size="sm" onClick={() => setRolloverOpen(true)}>
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Chốt tồn {year}→{year + 1}</span>
              </Button>
            </>
          )}

          <Button size="sm" disabled={exporting} onClick={handleExportExcel}>
            <Download className="h-3.5 w-3.5" />
            <span>{exporting ? 'Đang xuất...' : 'Xuất Excel'}</span>
          </Button>
        </div>
      </header>

      <div className="hidden md:flex flex-wrap items-center justify-between gap-2 border-b border-emerald-200/70 bg-emerald-50/50 px-4 py-1.5 text-[11px] text-slate-600 shrink-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <Info className="h-3.5 w-3.5 text-emerald-700" />
          <span>
            Hiển thị <strong>{rows.length}</strong> nhân sự · <strong>{deptGroups.length}</strong> phòng ban ·{' '}
            <strong className={dateScope === 'UP_TO_CURRENT_WEEK' && visibleDays.length === 0 ? 'text-amber-800' : 'text-emerald-900'}>
              {scopeSummaryLabel}
            </strong>
          </span>
          {dateScope === 'UP_TO_CURRENT_WEEK' && visibleDays.length === 0 && (
            <button
              type="button"
              onClick={() => setDateScope('FULL_MONTH')}
              className="ml-1 rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-900 hover:bg-amber-100 cursor-pointer"
            >
              Hiện cả tháng
            </button>
          )}
          <span className="hidden xl:inline text-slate-500">
            · Bấm tên NV để xem <strong>12 tháng</strong> &amp; chỉnh quỹ phép.
          </span>
          {deptGroups.length > 1 && (
            <div className="ml-2 inline-flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  const next: Record<string, boolean> = {};
                  deptGroups.forEach((g) => {
                    next[g.departmentId] = true;
                  });
                  setCollapsedDepts(next);
                }}
                className="rounded border border-emerald-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-emerald-900 hover:bg-emerald-50 cursor-pointer"
              >
                Thu gọn tất cả
              </button>
              <button
                type="button"
                onClick={() => setCollapsedDepts({})}
                className="rounded border border-emerald-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-emerald-900 hover:bg-emerald-50 cursor-pointer"
              >
                Mở rộng tất cả
              </button>
            </div>
          )}
          {isFetching && !isLoading && (
            <Badge tone="info" className="ml-1">Đang cập nhật...</Badge>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span>
            <strong>TN</strong>: Nghỉ phép riêng tháng {String(month).padStart(2, '0')}
          </span>
          {month >= 2 && (
            <>
              <span>·</span>
              <span className="text-amber-900">
                <strong>TN1{month}</strong>: Lũy kế nghỉ phép từ T01→T{String(month).padStart(2, '0')}
              </span>
            </>
          )}
          <span>·</span>
          <span>
            <strong>PC</strong>: Phép còn (Khả dụng đến T{String(month).padStart(2, '0')} / Cả năm)
          </span>
          <span>·</span>
          <span className="text-amber-800">Lưu ý: Phép tồn tự động về 0 sau 31/03/{year}</span>
        </div>
      </div>

      {/* Mobile Scope Hint Banner when viewing a future month */}
      {dateScope === 'UP_TO_CURRENT_WEEK' && visibleDays.length === 0 && (
        <div className="flex items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900 md:hidden shrink-0">
          <span>Tháng {String(month).padStart(2, '0')}/{year} chưa đến tuần làm việc.</span>
          <button
            type="button"
            onClick={() => setDateScope('FULL_MONTH')}
            className="shrink-0 rounded border border-amber-300 bg-white px-2 py-0.5 font-semibold text-amber-900"
          >
            Hiện cả tháng
          </button>
        </div>
      )}

      {/* Main Grid */}
      <div className="flex-1 overflow-auto pb-20 md:pb-0">
        {isLoading ? (
          <div className="py-12 text-center text-xs text-zinc-500">
            Đang tổng hợp Bảng Phép Tháng {String(month).padStart(2, '0')}/{year}...
          </div>
        ) : rows.length === 0 ? (
          <div className="py-12 text-center text-xs text-zinc-500">
            Không có nhân sự phù hợp bộ lọc.
          </div>
        ) : (
          <>
          <MobileLeaveLedgerList
            deptGroups={deptGroups}
            year={year}
            month={month}
            daysArray={visibleDays}
            summaryMode={summaryMode}
            canEdit={canEditLeaveLedger}
            onOpenDetail={handleOpenDetail}
          />
          <table className="hidden w-full border-collapse text-[12px] md:table">
            <thead className="sticky top-0 z-20 border-b border-emerald-200 bg-emerald-50 text-[10px] font-semibold uppercase tracking-wide text-slate-700">
              <tr>
                <th className="sticky left-0 z-30 w-9 border-r border-zinc-200 bg-emerald-50 px-1.5 py-2 text-center">
                  TT
                </th>
                <th className="sticky left-9 z-30 min-w-[165px] border-r border-zinc-200 bg-emerald-50 px-2.5 py-2 text-left">
                  Họ và tên
                </th>
                <th className="min-w-[70px] border-r border-zinc-200 px-2 py-2 text-center">Mã NV</th>
                <th className="min-w-[80px] border-r border-zinc-200 px-2 py-2 text-center">Loại hình</th>
                <th className="min-w-[95px] border-r border-zinc-200 px-2 py-2 text-left">Bộ phận</th>
                <th className="min-w-[82px] border-r border-zinc-200 px-2 py-2 text-center">
                  HĐLĐ
                </th>
                <th className="w-11 border-r border-zinc-200 px-1.5 py-2 text-center">P.Năm</th>
                <th className="w-11 border-r border-zinc-200 px-1.5 py-2 text-center">Th.Niên</th>
                <th
                  className="w-12 border-r border-zinc-200 px-1.5 py-2 text-center"
                  title={`Phép tồn năm trước (tối đa 2 ngày, hết hạn 31/03/${year})`}
                >
                  P.Tồn
                </th>
                <th className="w-12 border-r border-zinc-300 bg-emerald-100/80 px-1.5 py-2 text-center text-emerald-950">
                  Tổng P
                </th>

                {visibleDayMetas.map((meta, dIdx) => (
                  <th
                    key={meta.day}
                    className={cn(
                      'min-w-[38px] px-0.5 py-1.5 text-center tabular-nums leading-tight',
                      meta.isSunday && dIdx < visibleDayMetas.length - 1
                        ? 'border-r-2 border-r-emerald-300'
                        : 'border-r border-zinc-200',
                      meta.isSunday && 'bg-amber-50/80 text-amber-900'
                    )}
                    title={`${meta.weekdayLabel} ${String(meta.day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`}
                  >
                    <div>{meta.day}</div>
                    <div
                      className={cn(
                        'text-[9px] font-medium',
                        meta.isSunday ? 'text-amber-700' : 'text-slate-500'
                      )}
                    >
                      {meta.weekdayLabel}
                    </div>
                  </th>
                ))}

                <th className="min-w-[42px] border-r border-zinc-200 bg-orange-100/70 px-1.5 py-2 text-center text-orange-950" title={`Tổng nghỉ phép riêng Tháng ${String(month).padStart(2, '0')} (NP/1/2P)`}>
                  TN
                </th>
                {month >= 2 && (
                  <th
                    className="min-w-[50px] border-r border-zinc-200 bg-amber-100/80 px-1.5 py-2 text-center text-amber-950"
                    title={`Tổng nghỉ phép lũy kế từ Tháng 01 đến hết Tháng ${String(month).padStart(2, '0')}/${year}`}
                  >
                    TN1{month}
                  </th>
                )}
                <th className="min-w-[56px] border-r border-zinc-200 bg-emerald-100/80 px-1.5 py-2 text-center text-emerald-950" title="Phép còn lại">
                  PC
                </th>
                <th className="min-w-[36px] border-r border-zinc-200 px-1 py-2 text-center">NL</th>
                <th className="min-w-[36px] border-r border-zinc-200 px-1 py-2 text-center">NBL</th>
                <th className="min-w-[36px] border-r border-zinc-200 px-1 py-2 text-center">NT</th>
                <th className="min-w-[36px] border-r border-zinc-200 px-1 py-2 text-center">NBT</th>
                <th className="min-w-[36px] border-r border-zinc-200 px-1 py-2 text-center">NỐ</th>
                <th className="min-w-[36px] border-r border-zinc-200 px-1 py-2 text-center">NCỐ</th>
                <th className="min-w-[36px] border-r border-zinc-200 px-1 py-2 text-center">NBH</th>
                <th className="min-w-[36px] border-r border-zinc-200 px-1 py-2 text-center">NTS</th>
                <th className="min-w-[36px] border-r border-zinc-200 px-1 py-2 text-center">NKL</th>
                <th className="min-w-[160px] px-2 py-2 text-left">Ghi chú</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-zinc-200">
              {deptGroups.map((group, gIdx) => (
                <LeaveLedgerDepartmentSection
                  key={group.departmentId}
                  group={group}
                  isLastGroup={gIdx === deptGroups.length - 1}
                  month={month}
                  dayMetas={visibleDayMetas}
                  totalColCount={totalColCount}
                  rowStartOffset={deptRowOffsets[group.departmentId] ?? 0}
                  visibleLimit={search.trim() ? group.rows.length : (deptVisibleLimits[group.departmentId] ?? 80)}
                  onExpandRows={(mode) =>
                    setDeptVisibleLimits((prev) => ({
                      ...prev,
                      [group.departmentId]:
                        mode === 'ALL'
                          ? group.rows.length
                          : (prev[group.departmentId] ?? 80) + 80,
                    }))
                  }
                  collapsed={Boolean(collapsedDepts[group.departmentId])}
                  onToggleCollapse={() =>
                    setCollapsedDepts((prev) => ({
                      ...prev,
                      [group.departmentId]: !prev[group.departmentId],
                    }))
                  }
                  summaryMode={summaryMode}
                  canEditLeaveLedger={canEditLeaveLedger}
                  onOpenDetail={handleOpenDetail}
                  onNavigateCell={navigateCell}
                  onSaveCell={handleSaveCell}
                  onSaveNote={handleSaveNote}
                />
              ))}
            </tbody>
            {deptGroups.length > 1 && (
              <tfoot className="sticky bottom-0 z-20 border-t-2 border-zinc-300 bg-zinc-100 shadow-[0_-1px_0_#d4d4d8]">
                <tr className="text-[11px] font-bold text-zinc-950">
                  <td
                    colSpan={2}
                    className="sticky left-0 z-30 border-r border-zinc-300 bg-zinc-100 px-2.5 py-2 uppercase tracking-wide whitespace-nowrap"
                  >
                    TỔNG TOÀN CÔNG TY
                  </td>
                  <td
                    colSpan={8}
                    className="border-r border-zinc-300 px-2 py-2 text-center text-[10px] font-medium text-zinc-600"
                  >
                    {rows.length} nhân sự · {deptGroups.length} bộ phận
                  </td>
                  {visibleDayMetas.map((meta, dIdx) => {
                    const val = companyTotals.dailyAnnualLeave[dIdx] ?? 0;
                    const tip = buildDailyLeaveTooltip(
                      meta.day,
                      month,
                      val,
                      companyTotals.dailyBreakdown[dIdx] ?? {}
                    );
                    return (
                      <td
                        key={meta.day}
                        title={tip}
                        className={cn(
                          'px-0.5 py-2 text-center tabular-nums',
                          meta.isSunday && dIdx < visibleDayMetas.length - 1
                            ? 'border-r-2 border-r-emerald-300'
                            : 'border-r border-zinc-200',
                          val > 0 ? 'bg-emerald-100/80 text-emerald-950' : 'text-zinc-400'
                        )}
                      >
                        {val > 0 ? formatNum(val) : ''}
                      </td>
                    );
                  })}
                  <td className="border-r border-zinc-200 bg-orange-100/80 px-1.5 py-2 text-center text-orange-950 tabular-nums">
                    {formatNum(companyTotals.TN)}
                  </td>
                  {month >= 2 && (
                    <td className="border-r border-zinc-200 bg-amber-100/80 px-1.5 py-2 text-center text-amber-950 tabular-nums">
                      {formatNum(companyTotals.TN1x)}
                    </td>
                  )}
                  <td className="border-r border-zinc-200 bg-emerald-100/80 px-1.5 py-2 text-center text-emerald-950 tabular-nums">
                    {formatNum(companyTotals.PC)}
                  </td>
                  <td className="border-r border-zinc-200 px-1 py-2 text-center tabular-nums">{companyTotals.NL || ''}</td>
                  <td className="border-r border-zinc-200 px-1 py-2 text-center tabular-nums">{companyTotals.NBL || ''}</td>
                  <td className="border-r border-zinc-200 px-1 py-2 text-center tabular-nums">{companyTotals.NT || ''}</td>
                  <td className="border-r border-zinc-200 px-1 py-2 text-center tabular-nums">{companyTotals.NBT || ''}</td>
                  <td className="border-r border-zinc-200 px-1 py-2 text-center tabular-nums">{companyTotals.NO || ''}</td>
                  <td className="border-r border-zinc-200 px-1 py-2 text-center tabular-nums">{companyTotals.NCO || ''}</td>
                  <td className="border-r border-zinc-200 px-1 py-2 text-center tabular-nums">{companyTotals.NBH || ''}</td>
                  <td className="border-r border-zinc-200 px-1 py-2 text-center tabular-nums">{companyTotals.NTS || ''}</td>
                  <td className="border-r border-zinc-200 px-1 py-2 text-center tabular-nums">{companyTotals.NKL || ''}</td>
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
          </>
        )}
      </div>

      {/* Detail & Config SlideOver */}
      {detailEmp && (
        <EmployeeLeaveDetailDrawer
          row={detailEmp}
          year={year}
          canEdit={canEditLeaveLedger}
          onClose={() => setDetailEmp(null)}
          onUpdated={() => queryClient.invalidateQueries({ queryKey: ['leave-ledger'] })}
        />
      )}

      {/* Import Excel Modal */}
      {canManageLeaveLedger && (
        <LeaveImportModal
          open={importOpen}
          year={year}
          onClose={() => setImportOpen(false)}
          onImported={() => queryClient.invalidateQueries({ queryKey: ['leave-ledger'] })}
        />
      )}

      {/* Rollover Confirm Modal */}
      <Modal
        open={rolloverOpen}
        onClose={() => setRolloverOpen(false)}
        title={`Chốt chuyển phép tồn ${year} → ${year + 1}`}
        description={`Hệ thống sẽ lấy số phép còn lại cuối năm ${year} của từng nhân sự đang hoạt động (giữ tối đa 2 ngày) để nạp thành Phép tồn năm ${year + 1} (hết hạn 31/03/${year + 1}).`}
      >
        <div className="space-y-4 text-xs text-zinc-600">
          <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-amber-900">
            Lưu ý: Nếu nhân sự còn dư &gt; 2 ngày phép cuối năm {year}, hệ thống chỉ chuyển tối đa{' '}
            <strong>2.0 ngày</strong> sang năm {year + 1} theo đúng quy chế công ty.
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setRolloverOpen(false)}>
              Hủy
            </Button>
            <Button disabled={rolloverMutation.isPending} onClick={() => rolloverMutation.mutate()}>
              {rolloverMutation.isPending ? 'Đang chốt tồn...' : `Xác nhận chốt tồn sang ${year + 1}`}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

const LeaveLedgerDepartmentSection = memo(function LeaveLedgerDepartmentSection({
  group,
  isLastGroup,
  month,
  dayMetas,
  totalColCount,
  rowStartOffset,
  visibleLimit,
  onExpandRows,
  collapsed,
  onToggleCollapse,
  summaryMode,
  canEditLeaveLedger,
  onOpenDetail,
  onNavigateCell,
  onSaveCell,
  onSaveNote,
}: {
  group: LeaveLedgerDepartmentGroup;
  isLastGroup: boolean;
  month: number;
  dayMetas: DayColumnMeta[];
  totalColCount: number;
  rowStartOffset: number;
  visibleLimit: number;
  onExpandRows: (mode: 'MORE' | 'ALL') => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  summaryMode: 'MONTH' | 'YTD';
  canEditLeaveLedger: boolean;
  onOpenDetail: (row: LeaveLedgerRow) => void;
  onNavigateCell: (rowIndex: number, colIndex: number, dRow: number, dCol: number) => void;
  onSaveCell: (
    employeeId: string,
    workDate: string,
    payload: { shiftCode: string; cellNote?: string | null }
  ) => void;
  onSaveNote: (employeeId: string, notes: string | null) => void;
}) {
  const { totals } = group;
  const shownRows = group.rows.slice(0, visibleLimit);
  const hasMoreInDept = shownRows.length < group.rows.length;

  return (
    <>
      {/* Department Header Strip (matching SchedulesPage style) */}
      <tr className="border-t-2 border-b border-emerald-200/80 bg-gradient-to-r from-teal-50/90 via-emerald-50/40 to-white">
        <td
          colSpan={totalColCount}
          className="sticky left-0 z-10 border-l-4 border-l-emerald-500 bg-gradient-to-r from-teal-50 via-emerald-50 to-white px-3 py-1.5"
        >
          <button
            type="button"
            onClick={onToggleCollapse}
            className="flex items-center gap-2 text-left text-xs font-semibold text-zinc-950 cursor-pointer"
          >
            {collapsed ? (
              <ChevronRight className="h-3.5 w-3.5 text-zinc-500" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 text-zinc-500" />
            )}
            <span>{group.departmentCode}</span>
            <span className="font-normal text-zinc-500">— {group.departmentName}</span>
            <Badge tone="neutral" className="ml-1 tabular-nums">
              {group.rows.length} NV
            </Badge>
            {totals.TN > 0 && (
              <Badge tone="warning" className="tabular-nums">
                Nghỉ phép T{String(month).padStart(2, '0')}: {formatNum(totals.TN)} ngày
              </Badge>
            )}
          </button>
        </td>
      </tr>

      {/* Employee rows inside department */}
      {!collapsed &&
        shownRows.map((row, localIdx) => (
          <LeaveLedgerRowItem
            key={row.employeeId}
            row={row}
            idx={localIdx}
            navRowIndex={rowStartOffset + localIdx}
            month={month}
            dayMetas={dayMetas}
            summaryMode={summaryMode}
            canEditLeaveLedger={canEditLeaveLedger}
            onOpenDetail={onOpenDetail}
            onNavigateCell={onNavigateCell}
            onSaveCell={onSaveCell}
            onSaveNote={onSaveNote}
          />
        ))}

      {!collapsed && hasMoreInDept && (
        <tr className="bg-zinc-50/80">
          <td colSpan={totalColCount} className="px-4 py-2 text-left text-[11px] text-zinc-600">
            <span className="mr-3">
              Đang hiện <strong>{shownRows.length}</strong> / <strong>{group.rows.length}</strong> nhân sự của{' '}
              <strong>{group.departmentCode}</strong> (dòng tổng bên dưới đã tính đủ 100%).
            </span>
            <button
              type="button"
              onClick={() => onExpandRows('MORE')}
              className="mr-2 rounded border border-zinc-300 bg-white px-2 py-0.5 font-medium text-zinc-800 hover:bg-zinc-100 cursor-pointer"
            >
              +80 dòng
            </button>
            <button
              type="button"
              onClick={() => onExpandRows('ALL')}
              className="font-medium text-emerald-800 underline cursor-pointer"
            >
              Hiện tất cả ({group.rows.length})
            </button>
          </td>
        </tr>
      )}

      {/* Department Annual Leave Total Row */}
      <tr className="border-t border-b-2 border-emerald-300 bg-emerald-50/85 text-[11px] font-semibold text-emerald-950">
        <td
          colSpan={2}
          className="sticky left-0 z-10 border-r border-emerald-200 bg-emerald-100 px-2.5 py-1.5 text-left uppercase tracking-wide whitespace-nowrap"
        >
          TỔNG NGHỈ PHÉP · {group.departmentCode}
        </td>
        <td
          colSpan={8}
          className="border-r border-emerald-200 px-2 py-1.5 text-center text-[10px] font-medium text-emerald-900"
        >
          {group.rows.length} NV (tính NP = 1, 1/2P = 0.5)
        </td>
        {dayMetas.map((meta, dIdx) => {
          const val = totals.dailyAnnualLeave[dIdx] ?? 0;
          const anyOff = totals.dailyAnyOffCount[dIdx] ?? 0;
          const tip = buildDailyLeaveTooltip(meta.day, month, val, totals.dailyBreakdown[dIdx] ?? {});
          return (
            <td
              key={meta.day}
              title={tip}
              className={cn(
                'px-0.5 py-1.5 text-center tabular-nums',
                meta.isSunday && dIdx < dayMetas.length - 1
                  ? 'border-r-2 border-r-emerald-300'
                  : 'border-r border-emerald-200/80',
                val > 0
                  ? 'bg-emerald-200/75 font-bold text-emerald-950'
                  : anyOff > 0
                    ? 'text-zinc-400'
                    : 'text-zinc-300'
              )}
            >
              {val > 0 ? formatNum(val) : ''}
            </td>
          );
        })}
        <td className="border-r border-emerald-200 bg-orange-100/80 px-1.5 py-1.5 text-center font-bold text-orange-950 tabular-nums">
          {formatNum(totals.TN)}
        </td>
        {month >= 2 && (
          <td className="border-r border-emerald-200 bg-amber-100/80 px-1.5 py-1.5 text-center font-bold text-amber-950 tabular-nums">
            {formatNum(totals.TN1x)}
          </td>
        )}
        <td className="border-r border-emerald-200 bg-emerald-100/90 px-1.5 py-1.5 text-center font-bold text-emerald-950 tabular-nums">
          {formatNum(totals.PC)}
        </td>
        <td className="border-r border-emerald-200/80 px-1 py-1.5 text-center tabular-nums">{totals.NL || ''}</td>
        <td className="border-r border-emerald-200/80 px-1 py-1.5 text-center tabular-nums">{totals.NBL || ''}</td>
        <td className="border-r border-emerald-200/80 px-1 py-1.5 text-center tabular-nums">{totals.NT || ''}</td>
        <td className="border-r border-emerald-200/80 px-1 py-1.5 text-center tabular-nums">{totals.NBT || ''}</td>
        <td className="border-r border-emerald-200/80 px-1 py-1.5 text-center tabular-nums">{totals.NO || ''}</td>
        <td className="border-r border-emerald-200/80 px-1 py-1.5 text-center tabular-nums">{totals.NCO || ''}</td>
        <td className="border-r border-emerald-200/80 px-1 py-1.5 text-center tabular-nums">{totals.NBH || ''}</td>
        <td className="border-r border-emerald-200/80 px-1 py-1.5 text-center tabular-nums">{totals.NTS || ''}</td>
        <td className="border-r border-emerald-200/80 px-1 py-1.5 text-center tabular-nums">{totals.NKL || ''}</td>
        <td />
      </tr>

      {/* Spacer row separating departments */}
      {!isLastGroup && (
        <tr aria-hidden="true" className="h-3.5 border-b border-zinc-200 bg-zinc-100/90">
          <td colSpan={totalColCount} className="p-0" />
        </tr>
      )}
    </>
  );
});

const LeaveLedgerRowItem = memo(function LeaveLedgerRowItem({
  row,
  idx,
  navRowIndex,
  month,
  dayMetas,
  summaryMode,
  canEditLeaveLedger,
  onOpenDetail,
  onNavigateCell,
  onSaveCell,
  onSaveNote,
}: {
  row: LeaveLedgerRow;
  idx: number;
  navRowIndex: number;
  month: number;
  dayMetas: DayColumnMeta[];
  summaryMode: 'MONTH' | 'YTD';
  canEditLeaveLedger: boolean;
  onOpenDetail: (row: LeaveLedgerRow) => void;
  onNavigateCell: (rowIndex: number, colIndex: number, dRow: number, dCol: number) => void;
  onSaveCell: (
    employeeId: string,
    workDate: string,
    payload: { shiftCode: string; cellNote?: string | null }
  ) => void;
  onSaveNote: (employeeId: string, notes: string | null) => void;
}) {
  const sm = row.selectedMonthSummary;
  const metrics =
    summaryMode === 'MONTH'
      ? {
          TN: sm.usedAnnualInMonth,
          PC: sm.availableEndOfMonth,
          NL: sm.counts.NL,
          NBL: sm.counts.NBL,
          NT: sm.counts.NT,
          NBT: sm.counts.NBT,
          NO: sm.counts.NO,
          NCO: sm.counts.NCO,
          NBH: sm.counts.NBH,
          NTS: sm.counts.NTS,
          NKL: sm.counts.NKL,
        }
      : {
          TN: row.ytdSummary.TN,
          PC: row.ytdSummary.fullYearRemaining,
          NL: row.ytdSummary.NL,
          NBL: row.ytdSummary.NBL,
          NT: row.ytdSummary.NT,
          NBT: row.ytdSummary.NBT,
          NO: row.ytdSummary.NO,
          NCO: row.ytdSummary.NCO,
          NBH: row.ytdSummary.NBH,
          NTS: row.ytdSummary.NTS,
          NKL: row.ytdSummary.NKL,
        };

  return (
    <tr className="hover:bg-zinc-50/70">
      <td className="sticky left-0 z-10 border-r border-zinc-200 bg-white px-1.5 py-1.5 text-center text-[11px] text-zinc-500 tabular-nums">
        {idx + 1}
      </td>
      <td className="sticky left-9 z-10 border-r border-zinc-200 bg-white px-2.5 py-1.5 whitespace-nowrap">
        <button
          type="button"
          onClick={() => onOpenDetail(row)}
          className="font-medium text-emerald-900 hover:underline text-left cursor-pointer flex items-center gap-1"
          title="Xem chi tiết 12 tháng & chỉnh quỹ phép"
        >
          <span>{row.fullName}</span>
          <CaddieNumberTag caddieNumber={row.caddieNumber} compact />
          {canEditLeaveLedger && <Settings2 className="h-3 w-3 text-zinc-400" />}
        </button>
      </td>
      <td className="border-r border-zinc-200 px-2 py-1.5 text-center font-mono text-[11px] text-zinc-600 tabular-nums">
        {row.employeeCode}
      </td>
      <td className="border-r border-zinc-200 px-1.5 py-1.5 text-center">
        <EmploymentTypeBadge type={row.employmentType} />
      </td>
      <td className="border-r border-zinc-200 px-2 py-1.5 text-[11px] text-zinc-600 whitespace-nowrap">
        {row.departmentCode}
      </td>
      <td
        onClick={() => canEditLeaveLedger && onOpenDetail(row)}
        title={canEditLeaveLedger ? 'Bấm để chỉnh sửa ngày HĐLĐ & quỹ phép' : undefined}
        className={cn(
          'border-r border-zinc-200 px-2 py-1.5 text-center text-[11px] text-zinc-500 tabular-nums',
          canEditLeaveLedger && 'cursor-pointer hover:bg-emerald-50/70'
        )}
      >
        {row.contractDate.split('-').reverse().join('/')}
      </td>
      <td
        onClick={() => canEditLeaveLedger && onOpenDetail(row)}
        title={canEditLeaveLedger ? 'Bấm để chỉnh sửa phép năm' : undefined}
        className={cn(
          'border-r border-zinc-200 px-1.5 py-1.5 text-center tabular-nums',
          canEditLeaveLedger && 'cursor-pointer hover:bg-emerald-50/70'
        )}
      >
        {formatNum(row.config.annualEntitlement)}
      </td>
      <td
        onClick={() => canEditLeaveLedger && onOpenDetail(row)}
        title={canEditLeaveLedger ? 'Bấm để chỉnh sửa thâm niên' : undefined}
        className={cn(
          'border-r border-zinc-200 px-1.5 py-1.5 text-center tabular-nums',
          canEditLeaveLedger && 'cursor-pointer hover:bg-emerald-50/70'
        )}
      >
        {formatNum(row.config.seniorityDays)}
      </td>
      <td
        onClick={() => canEditLeaveLedger && onOpenDetail(row)}
        title={canEditLeaveLedger ? 'Bấm để chỉnh sửa phép tồn' : undefined}
        className={cn(
          'border-r border-zinc-200 px-1.5 py-1.5 text-center tabular-nums text-amber-800',
          canEditLeaveLedger && 'cursor-pointer hover:bg-emerald-50/70'
        )}
      >
        {formatNum(row.config.carryOverDays)}
      </td>
      <td className="border-r border-zinc-300 bg-emerald-50/60 px-1.5 py-1.5 text-center font-bold text-emerald-950 tabular-nums">
        {formatNum(row.config.totalEntitlement)}
      </td>

      {dayMetas.map((meta, dIdx) => (
        <td
          key={meta.day}
          className={cn(
            'p-0 align-middle',
            meta.isSunday && dIdx < dayMetas.length - 1
              ? 'border-r-2 border-r-emerald-300'
              : 'border-r border-zinc-200'
          )}
        >
          <LeaveLedgerCellEditor
            entry={row.monthDays[meta.ymd]}
            canEdit={canEditLeaveLedger}
            rowIndex={navRowIndex}
            colIndex={dIdx}
            onNavigate={(dr, dc) => onNavigateCell(navRowIndex, dIdx, dr, dc)}
            onSave={(payload) => onSaveCell(row.employeeId, meta.ymd, payload)}
          />
        </td>
      ))}

      <td className="border-r border-zinc-200 bg-orange-50/40 px-1.5 py-1.5 text-center font-semibold text-orange-900 tabular-nums">
        {formatNum(sm.usedAnnualInMonth)}
      </td>
      {month >= 2 && (
        <td
          className="border-r border-zinc-200 bg-amber-50/60 px-1.5 py-1.5 text-center font-semibold text-amber-950 tabular-nums"
          title={`Lũy kế nghỉ phép từ T01 đến T${String(month).padStart(2, '0')}: ${formatNum(sm.cumulativeUsedAnnual)} ngày`}
        >
          {formatNum(sm.cumulativeUsedAnnual)}
        </td>
      )}
      <td
        className={cn(
          'border-r border-zinc-200 px-1.5 py-1.5 text-center font-bold tabular-nums',
          metrics.PC < 0 ? 'bg-red-50 text-red-700' : 'bg-emerald-50/70 text-emerald-900'
        )}
        title={`Khả dụng đến T${String(month).padStart(2, '0')}: ${formatNum(sm.availableEndOfMonth)} | Còn cả năm: ${formatNum(row.ytdSummary.fullYearRemaining)}`}
      >
        {formatNum(metrics.PC)}
      </td>
      <td className="border-r border-zinc-200 px-1 py-1.5 text-center tabular-nums text-zinc-700">
        {metrics.NL || ''}
      </td>
      <td className="border-r border-zinc-200 px-1 py-1.5 text-center tabular-nums text-zinc-700">
        {metrics.NBL || ''}
      </td>
      <td className="border-r border-zinc-200 px-1 py-1.5 text-center tabular-nums text-zinc-700">
        {metrics.NT || ''}
      </td>
      <td className="border-r border-zinc-200 px-1 py-1.5 text-center tabular-nums text-zinc-700">
        {metrics.NBT || ''}
      </td>
      <td className="border-r border-zinc-200 px-1 py-1.5 text-center tabular-nums text-zinc-700">
        {metrics.NO || ''}
      </td>
      <td className="border-r border-zinc-200 px-1 py-1.5 text-center tabular-nums text-zinc-700">
        {metrics.NCO || ''}
      </td>
      <td className="border-r border-zinc-200 px-1 py-1.5 text-center tabular-nums text-zinc-700">
        {metrics.NBH || ''}
      </td>
      <td className="border-r border-zinc-200 px-1 py-1.5 text-center tabular-nums text-zinc-700">
        {metrics.NTS || ''}
      </td>
      <td className="border-r border-zinc-200 px-1 py-1.5 text-center tabular-nums text-zinc-700">
        {metrics.NKL || ''}
      </td>
      <td className="p-0 align-middle">
        <InlineNoteCell
          value={row.config.notes}
          canEdit={canEditLeaveLedger}
          placeholder="Thêm ghi chú..."
          onSave={(next) => onSaveNote(row.employeeId, next)}
        />
      </td>
    </tr>
  );
});

function EmployeeLeaveDetailDrawer({
  row,
  year,
  canEdit,
  onClose,
  onUpdated,
}: {
  row: LeaveLedgerRow;
  year: number;
  canEdit: boolean;
  onClose: () => void;
  onUpdated: () => void;
}) {
  const [contractDate, setContractDate] = useState(row.contractDate);
  const [annualEntitlement, setAnnualEntitlement] = useState(String(row.config.annualEntitlement));
  const [seniorityOverride, setSeniorityOverride] = useState(
    row.config.seniorityDaysOverride !== null ? String(row.config.seniorityDaysOverride) : ''
  );
  const [carryOverDays, setCarryOverDays] = useState(String(row.config.carryOverDays));
  const [carryOverExpiryDate, setCarryOverExpiryDate] = useState(row.config.carryOverExpiryDate);
  const [notes, setNotes] = useState(row.config.notes ?? '');

  const { data: detail, isLoading } = useQuery<{
    calculation: { months: LeaveLedgerMonthSnapshot[]; ytdTotals: { expiredCarryOver: number } };
  }>({
    queryKey: ['leave-ledger-emp', row.employeeId, year],
    queryFn: async () => {
      const res = await http.get(`/leave-ledger/employee/${row.employeeId}`, { params: { year } });
      return res.data.data;
    },
  });

  const saveConfigMutation = useMutation({
    mutationFn: async () => {
      await http.put(`/leave-ledger/config/${row.employeeId}`, {
        year,
        contractDate,
        annualEntitlement: Number(annualEntitlement),
        seniorityDaysOverride: seniorityOverride.trim() === '' ? null : Number(seniorityOverride),
        carryOverDays: Number(carryOverDays),
        carryOverExpiryDate,
        notes: notes.trim() || null,
      });
    },
    onSuccess: () => {
      toast.success('Đã cập nhật cấu hình quỹ phép năm.');
      onUpdated();
      onClose();
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const months = detail?.calculation.months ?? [];

  return (
    <SlideOver
      open
      onClose={onClose}
      title={`Chi tiết Phép Năm ${year} — ${row.fullName}${row.caddieNumber ? ` (#${row.caddieNumber})` : ''} · Mã NV: ${row.employeeCode}`}
      description={`${row.departmentCode} · ${row.position} · Thâm niên: ${row.yearsOfService} năm`}
      width="max-w-3xl"
    >
      <div className="space-y-5">
        {canEdit && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveConfigMutation.mutate();
            }}
            className="rounded-lg border border-zinc-200 bg-zinc-50 p-4 space-y-3"
          >
            <div className="text-xs font-semibold text-zinc-900">
              Cấu hình quỹ phép năm {year} (Dành cho HCNS / Admin)
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div>
                <Label>Ngày ký HĐLĐ</Label>
                <DateInputDMY
                  value={contractDate}
                  onChange={setContractDate}
                  ariaLabel="Ngày ký HĐLĐ"
                />
              </div>
              <div>
                <Label>Phép năm (ngày)</Label>
                <Input
                  type="number"
                  step="0.5"
                  min={0}
                  max={30}
                  value={annualEntitlement}
                  onChange={(e) => setAnnualEntitlement(e.target.value)}
                />
              </div>
              <div>
                <Label>Thâm niên (để trống = tự động)</Label>
                <Input
                  type="number"
                  step="0.5"
                  min={0}
                  max={20}
                  placeholder={`Tự động: ${Math.floor(row.yearsOfService / 5)}`}
                  value={seniorityOverride}
                  onChange={(e) => setSeniorityOverride(e.target.value)}
                />
              </div>
              <div>
                <Label>Phép tồn năm trước (tối đa 2)</Label>
                <Input
                  type="number"
                  step="0.5"
                  min={0}
                  max={2}
                  value={carryOverDays}
                  onChange={(e) => setCarryOverDays(e.target.value)}
                />
              </div>
              <div>
                <Label>Hạn dùng phép tồn</Label>
                <DateInputDMY
                  value={carryOverExpiryDate}
                  onChange={setCarryOverExpiryDate}
                  ariaLabel="Hạn dùng phép tồn"
                />
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <Label className="mb-0">Ghi chú</Label>
                  {notes.trim().length > 0 && (
                    <button
                      type="button"
                      onClick={() => setNotes('')}
                      className="inline-flex items-center gap-0.5 text-[10px] font-medium text-rose-600 hover:underline cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                      <span>Xóa ghi chú</span>
                    </button>
                  )}
                </div>
                <Input
                  value={notes}
                  maxLength={255}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Ghi chú HCNS..."
                />
              </div>
            </div>
            <div className="flex justify-end">
              <Button type="submit" size="sm" disabled={saveConfigMutation.isPending}>
                {saveConfigMutation.isPending ? 'Đang lưu...' : 'Lưu cấu hình phép'}
              </Button>
            </div>
          </form>
        )}

        <div>
          <div className="mb-2 flex items-center justify-between text-xs font-semibold text-zinc-900">
            <span>Diễn biến quỹ phép từng tháng (Tháng 01 → Tháng 12/{year})</span>
            {(detail?.calculation.ytdTotals.expiredCarryOver ?? 0) > 0 && (
              <Badge tone="warning">
                Đã hủy {formatNum(detail!.calculation.ytdTotals.expiredCarryOver)} ngày phép tồn hết hạn sau 31/03
              </Badge>
            )}
          </div>

          {isLoading ? (
            <div className="py-8 text-center text-xs text-zinc-500">Đang tính diễn biến...</div>
          ) : (
            <div className="rounded-md border border-zinc-200 overflow-x-auto">
              <table className="w-full border-collapse text-[11px]">
                <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-600">
                  <tr>
                    <th className="px-2 py-2 text-center">Tháng</th>
                    <th className="px-2 py-2 text-center">Cộng tháng</th>
                    <th className="px-2 py-2 text-center">Đã nghỉ (TN)</th>
                    <th className="px-2 py-2 text-center bg-amber-50 text-amber-900">Lũy kế</th>
                    <th className="px-2 py-2 text-center">Trừ Tồn</th>
                    <th className="px-2 py-2 text-center">Hủy Tồn</th>
                    <th className="px-2 py-2 text-center">Trừ Th.Niên</th>
                    <th className="px-2 py-2 text-center">Trừ P.Năm</th>
                    <th className="px-2 py-2 text-center bg-emerald-50 text-emerald-900">
                      PC Khả dụng
                    </th>
                    <th className="px-2 py-2 text-center">PC Cả năm</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 tabular-nums">
                  {months.map((m) => (
                    <tr key={m.month} className="hover:bg-zinc-50">
                      <td className="px-2 py-1.5 text-center font-medium">
                        T{String(m.month).padStart(2, '0')}
                      </td>
                      <td className="px-2 py-1.5 text-center text-zinc-600">
                        +{formatNum(m.annualAccruedThisMonth)}
                      </td>
                      <td className="px-2 py-1.5 text-center font-medium text-orange-800">
                        {m.usedAnnualInMonth ? formatNum(m.usedAnnualInMonth) : '—'}
                      </td>
                      <td className="px-2 py-1.5 text-center font-semibold text-amber-900 bg-amber-50/40">
                        {formatNum(m.cumulativeUsedAnnual)}
                      </td>
                      <td className="px-2 py-1.5 text-center">
                        {m.deductedCarryOver ? formatNum(m.deductedCarryOver) : '—'}
                      </td>
                      <td className="px-2 py-1.5 text-center text-red-600">
                        {m.expiredCarryOver ? `-${formatNum(m.expiredCarryOver)}` : '—'}
                      </td>
                      <td className="px-2 py-1.5 text-center">
                        {m.deductedSeniority ? formatNum(m.deductedSeniority) : '—'}
                      </td>
                      <td className="px-2 py-1.5 text-center">
                        {m.deductedAnnual ? formatNum(m.deductedAnnual) : '—'}
                      </td>
                      <td
                        className={cn(
                          'px-2 py-1.5 text-center font-bold',
                          m.availableEndOfMonth < 0
                            ? 'bg-red-50 text-red-700'
                            : 'bg-emerald-50/70 text-emerald-900'
                        )}
                      >
                        {formatNum(m.availableEndOfMonth)}
                      </td>
                      <td className="px-2 py-1.5 text-center text-zinc-600">
                        {formatNum(m.fullYearRemainingEndOfMonth)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </SlideOver>
  );
}

function LeaveImportModal({
  open,
  year,
  onClose,
  onImported,
}: {
  open: boolean;
  year: number;
  onClose: () => void;
  onImported: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [createMissing, setCreateMissing] = useState(true);
  const [preview, setPreview] = useState<{
    skippedCaddiesCount: number;
    matchedCount: number;
    updateCount: number;
    createCount: number;
    unmatchedCount: number;
    missingContractDateCount: number;
    preview: Array<{
      action: 'UPDATE' | 'CREATE';
      oldEmployeeCode: string | null;
      employeeCode: string;
      fullName: string;
      deptCode: string;
      contractDateYMD: string | null;
      seniorityDays: number | null;
      annualEntitlement: number;
      carryOverDays: number;
    }>;
  } | null>(null);

  const runMutation = useMutation({
    mutationFn: async (dryRun: boolean) => {
      if (!file) throw new Error('Vui lòng chọn file Excel (.xlsx).');
      const formData = new FormData();
      formData.append('file', file);
      formData.append('year', String(year));
      formData.append('dryRun', String(dryRun));
      formData.append('createMissing', String(createMissing));
      const res = await http.post('/leave-ledger/import-excel', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      return res.data.data;
    },
    onSuccess: (data, dryRun) => {
      if (dryRun) {
        setPreview(data);
      } else {
        toast.success(
          `Đã import thành công năm ${year}: cập nhật ${data.updateCount} NV, tạo mới ${data.createCount} NV (bỏ qua ${data.skippedCaddiesCount} caddie).`
        );
        setPreview(null);
        setFile(null);
        onImported();
        onClose();
      }
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Import Bảng Phép & Nhân sự Năm ${year}`}
      description="Đọc sheet FULL từ PHÉP NĂM: đồng bộ Mã NV thật, Ngày ký HĐLĐ (tính thâm niên), Phép năm, Phép tồn (tối đa 2) và lọc riêng BP.Caddie chỉ giữ 2 quản lý."
      maxWidth="max-w-3xl"
    >
      <div className="space-y-4 text-xs">
        <div className="space-y-2">
          <Label>Chọn file Excel (.xlsx)</Label>
          <input
            type="file"
            accept=".xlsx"
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              setPreview(null);
            }}
            className="mt-1 block w-full text-xs text-zinc-600 file:mr-3 file:rounded-md file:border file:border-zinc-300 file:bg-zinc-50 file:px-3 file:py-1.5 file:text-xs file:font-medium hover:file:bg-zinc-100"
          />
          <label className="flex items-center gap-2 text-xs text-zinc-700 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={createMissing}
              onChange={(e) => setCreateMissing(e.target.checked)}
            />
            <span>Tạo mới nhân sự chưa có trong hệ thống (ngoài 67 caddie bỏ qua)</span>
          </label>
        </div>

        {preview && (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-2">
              <Badge tone="success">Cập nhật: {preview.updateCount} NV</Badge>
              {preview.createCount > 0 && (
                <Badge tone="info">Tạo mới: {preview.createCount} NV</Badge>
              )}
              {preview.skippedCaddiesCount > 0 && (
                <Badge tone="neutral">Đã bỏ qua {preview.skippedCaddiesCount} caddie</Badge>
              )}
              {preview.missingContractDateCount > 0 && (
                <Badge tone="warning">
                  {preview.missingContractDateCount} NV thiếu ngày HĐLĐ
                </Badge>
              )}
            </div>
            <div className="max-h-60 overflow-auto rounded-md border border-zinc-200">
              <table className="w-full border-collapse text-[11px]">
                <thead className="bg-zinc-50 border-b border-zinc-200 sticky top-0">
                  <tr>
                    <th className="px-2 py-1.5 text-left">Bộ phận</th>
                    <th className="px-2 py-1.5 text-left">Mã cũ → Mã mới</th>
                    <th className="px-2 py-1.5 text-left">Họ và tên</th>
                    <th className="px-2 py-1.5 text-center">Ngày HĐLĐ</th>
                    <th className="px-2 py-1.5 text-center">Thâm niên</th>
                    <th className="px-2 py-1.5 text-center">P.Năm</th>
                    <th className="px-2 py-1.5 text-center">P.Tồn</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200">
                  {preview.preview.map((p) => (
                    <tr key={`${p.deptCode}-${p.employeeCode}`}>
                      <td className="px-2 py-1">{p.deptCode}</td>
                      <td className="px-2 py-1 font-mono">
                        {p.oldEmployeeCode ? `${p.oldEmployeeCode} → ` : '+ '}
                        <strong>{p.employeeCode}</strong>
                      </td>
                      <td className="px-2 py-1">{p.fullName}</td>
                      <td className="px-2 py-1 text-center tabular-nums">
                        {p.contractDateYMD ? formatDateDMY(p.contractDateYMD) : 'Chưa có'}
                      </td>
                      <td className="px-2 py-1 text-center tabular-nums">
                        {p.seniorityDays !== null ? `+${p.seniorityDays}` : '—'}
                      </td>
                      <td className="px-2 py-1 text-center tabular-nums">{p.annualEntitlement}</td>
                      <td className="px-2 py-1 text-center tabular-nums">{p.carryOverDays}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Đóng
          </Button>
          <Button
            variant="outline"
            disabled={!file || runMutation.isPending}
            onClick={() => runMutation.mutate(true)}
          >
            Xem trước (Dry-run)
          </Button>
          <Button
            disabled={!file || runMutation.isPending}
            onClick={() => runMutation.mutate(false)}
          >
            {runMutation.isPending ? 'Đang nhập...' : 'Xác nhận Import'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
