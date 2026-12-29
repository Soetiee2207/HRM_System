import { Fragment, memo, useCallback, useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  BookOpen,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Download,
  Lock,
  Printer,
  RefreshCw,
  Search,
  Unlock,
} from 'lucide-react';
import { toast } from 'sonner';
import { getApiErrorMessage, http } from '@/api/http';
import { hasPermission } from '@/lib/permissions';
import { useAuth } from '@/stores/auth.context';
import type {
  Department,
  EmploymentType,
  TimesheetEmployeeRow,
  TimesheetResponse,
} from '@/types';
import {
  TIMESHEET_LEGEND,
  computeEmployeeTimesheetTotalsClient,
  evaluateManualTimesheetSymbolClient,
} from '@/lib/timesheetFormula';
import { Badge, Button, Input, Modal, Select } from '@/components/ui/primitives';
import { MobileFilterSheet } from '@/components/ui/MobileFilterSheet';
import { InlineNoteCell } from '@/components/ui/InlineNoteCell';
import { CaddieNumberTag, EmploymentTypeBadge } from '@/components/ui/EmploymentBadges';
import { TimesheetCellEditor } from '@/components/timesheet/TimesheetCellEditor';
import { MobileTimesheetList } from '@/components/mobile/MobileCards';
import { cn } from '@/lib/utils';
import { formatDateDMY } from '@/lib/dateFormat';

const EMP_TYPE_SHORT: Record<EmploymentType, string> = {
  FULL_TIME: 'Chính thức',
  PROBATION: 'Thử việc',
  SEASONAL: 'Thời vụ',
  PART_TIME: 'Bán TG',
};

function fmtNum(v: number): string {
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

function getPeriodOptionLabel(year: number, month: number): string {
  const startMonth = month === 1 ? 12 : month - 1;
  const startYear = month === 1 ? year - 1 : year;
  return `Kỳ T${String(month).padStart(2, '0')}/${year} (21/${String(startMonth).padStart(2, '0')}/${startYear} – 20/${String(month).padStart(2, '0')}/${year})`;
}

export function TimesheetsPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const [year] = useState<number>(2027);
  const [month, setMonth] = useState<number>(1);
  const [departmentId, setDepartmentId] = useState<string>('');
  const [employmentType, setEmploymentType] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('ACTIVE');
  const [mismatchFilter, setMismatchFilter] = useState<string>('ALL');
  const [search, setSearch] = useState<string>('');

  const [legendOpen, setLegendOpen] = useState<boolean>(false);
  const [exporting, setExporting] = useState<boolean>(false);
  const [collapsedDepts, setCollapsedDepts] = useState<Record<string, boolean>>({});
  const [visibleCount, setVisibleCount] = useState<number>(60);

  useEffect(() => {
    setVisibleCount(60);
  }, [year, month, departmentId, employmentType, statusFilter, mismatchFilter, search]);

  const { data: departmentsList = [] } = useQuery<Department[]>({
    queryKey: ['departments-list'],
    queryFn: async () => {
      const res = await http.get('/departments');
      return res.data.data;
    },
  });

  const queryKey = useMemo(
    () =>
      [
        'timesheets',
        year,
        month,
        departmentId,
        employmentType,
        statusFilter,
        mismatchFilter,
      ] as const,
    [year, month, departmentId, employmentType, statusFilter, mismatchFilter]
  );

  const { data, isLoading } = useQuery<TimesheetResponse>({
    queryKey,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const res = await http.get('/timesheets', {
        params: {
          year,
          month,
          ...(departmentId ? { departmentId } : {}),
          ...(employmentType ? { employmentType } : {}),
          status: statusFilter,
          mismatchFilter,
        },
      });
      return res.data.data;
    },
  });

  const cellMutation = useMutation({
    mutationFn: async (vars: {
      employeeId: string;
      workDate: string;
      symbol: string;
      sourceCode?: string | null;
      note?: string | null;
      resetToSchedule?: boolean;
    }) => {
      await http.put('/timesheets/cell', {
        employeeId: vars.employeeId,
        workDate: vars.workDate,
        periodYear: year,
        periodMonth: month,
        symbol: vars.symbol,
        sourceCode: vars.sourceCode ?? null,
        note: vars.note ?? null,
        resetToSchedule: Boolean(vars.resetToSchedule),
      });
    },
    onMutate: async (vars) => {
      await queryClient.cancelQueries({ queryKey });
      const prev = queryClient.getQueryData<TimesheetResponse>(queryKey);
      if (prev && !vars.resetToSchedule) {
        const evalCell = evaluateManualTimesheetSymbolClient(vars.symbol, vars.sourceCode);
        const nextDepts = prev.departments.map((d) => ({
          ...d,
          employees: d.employees.map((emp) => {
            if (emp.employeeId !== vars.employeeId) return emp;
            const prevCell = emp.days[vars.workDate];
            const nextDays = {
              ...emp.days,
              [vars.workDate]: {
                symbol: evalCell.symbol,
                sourceCode: evalCell.sourceCode,
                workValue: evalCell.workValue,
                leaveValue: evalCell.leaveValue,
                holidayValue: evalCell.holidayValue,
                isManualOverride: true,
                note: vars.note ?? null,
                scheduleCode: prevCell?.scheduleCode ?? null,
              },
            };
            const nextTotals = computeEmployeeTimesheetTotalsClient(
              nextDays,
              prev.period.standardWorkDays,
              emp.totals.overtimeHours
            );
            return {
              ...emp,
              hasManualOverride: true,
              days: nextDays,
              totals: nextTotals,
            };
          }),
        }));

        let matchCount = 0;
        let mismatchCount = 0;
        let underCount = 0;
        let overCount = 0;
        let totalActualWorkDays = 0;
        let totalPaidLeaveDays = 0;
        for (const d of nextDepts) {
          for (const emp of d.employees) {
            if (emp.totals.mismatchStatus === 'MATCH') matchCount += 1;
            else {
              mismatchCount += 1;
              if (emp.totals.mismatchStatus === 'UNDER') underCount += 1;
              else overCount += 1;
            }
            totalActualWorkDays += emp.totals.actualWorkDays;
            totalPaidLeaveDays += emp.totals.paidLeaveDays;
          }
        }

        queryClient.setQueryData<TimesheetResponse>(queryKey, {
          ...prev,
          companySummary: {
            ...prev.companySummary,
            matchCount,
            mismatchCount,
            underCount,
            overCount,
            totalActualWorkDays: Math.round(totalActualWorkDays * 10) / 10,
            totalPaidLeaveDays: Math.round(totalPaidLeaveDays * 10) / 10,
          },
          departments: nextDepts,
        });
      }
      return { prev };
    },
    onSuccess: (_data, vars) => {
      if (vars.resetToSchedule) {
        queryClient.invalidateQueries({ queryKey });
      }
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(queryKey, ctx.prev);
      toast.error(getApiErrorMessage(err));
    },
  });

  const syncMutation = useMutation({
    mutationFn: async (overwriteManual: boolean) => {
      const res = await http.post('/timesheets/sync', {
        year,
        month,
        ...(departmentId ? { departmentId } : {}),
        overwriteManual,
      });
      return res.data.data as { syncedCount: number; skippedManualCount: number };
    },
    onSuccess: (res) => {
      toast.success(
        `Đã đồng bộ ${res.syncedCount} ô chấm công từ Lịch chia ca${res.skippedManualCount > 0 ? ` (giữ nguyên ${res.skippedManualCount} ô chỉnh tay)` : ''}.`
      );
      queryClient.invalidateQueries({ queryKey: ['timesheets'] });
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const lockMutation = useMutation({
    mutationFn: async (isLocked: boolean) => {
      await http.put('/timesheets/lock', { year, month, isLocked });
    },
    onSuccess: (_d, isLocked) => {
      toast.success(
        isLocked
          ? `Đã chốt sổ Bảng chấm công Tháng ${String(month).padStart(2, '0')}/${year}.`
          : `Đã mở khóa chỉnh sửa Tháng ${String(month).padStart(2, '0')}/${year}.`
      );
      queryClient.invalidateQueries({ queryKey: ['timesheets'] });
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const rowNoteMutation = useMutation({
    mutationFn: async ({ employeeId, note }: { employeeId: string; note: string | null }) => {
      await http.put('/timesheets/row-note', {
        employeeId,
        periodYear: year,
        periodMonth: month,
        note,
      });
    },
    onMutate: async (vars) => {
      await queryClient.cancelQueries({ queryKey });
      const prev = queryClient.getQueryData<TimesheetResponse>(queryKey);
      if (prev) {
        queryClient.setQueryData<TimesheetResponse>(queryKey, {
          ...prev,
          departments: prev.departments.map((d) => ({
            ...d,
            employees: d.employees.map((emp) =>
              emp.employeeId === vars.employeeId ? { ...emp, rowNote: vars.note } : emp
            ),
          })),
        });
      }
      return { prev };
    },
    onSuccess: (_d, vars) => {
      toast.success(vars.note ? 'Đã lưu ghi chú chấm công.' : 'Đã xóa ghi chú chấm công.');
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(queryKey, ctx.prev);
      toast.error(getApiErrorMessage(err));
    },
  });

  const handleExport = async () => {
    setExporting(true);
    try {
      const res = await http.get('/timesheets/export', {
        params: {
          year,
          month,
          ...(departmentId ? { departmentId } : {}),
          ...(employmentType ? { employmentType } : {}),
          status: statusFilter,
          mismatchFilter,
          ...(search.trim() ? { search: search.trim() } : {}),
        },
        responseType: 'blob',
      });
      const blob = new Blob([res.data], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `BANG_CHAM_CONG_T${String(month).padStart(2, '0')}_${year}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(`Đã xuất Excel Bảng chấm công Tháng ${month}/${year}.`);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setExporting(false);
    }
  };

  const period = data?.period;
  const currentWeekEndDate = data?.currentWeekEndDate ?? '';
  const days = period?.days ?? [];
  const isLocked = data?.lock.isLocked ?? false;
  const canEditTimesheetPerm = hasPermission(user, 'timesheets.edit');
  const canLockTimesheet = hasPermission(user, 'timesheets.lock');
  const canEditTimesheet = canEditTimesheetPerm && !isLocked;
  const rawDepartments = data?.departments ?? [];
  const departments = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rawDepartments;
    return rawDepartments
      .map((dept) => ({
        ...dept,
        employees: dept.employees.filter(
          (e) =>
            e.fullName.toLowerCase().includes(q) ||
            e.employeeCode.toLowerCase().includes(q) ||
            (e.caddieNumber ?? '').toLowerCase().includes(q) ||
            e.position.toLowerCase().includes(q) ||
            (e.teamName ?? '').toLowerCase().includes(q)
        ),
      }))
      .filter((dept) => dept.employees.length > 0);
  }, [rawDepartments, search]);

  const totalFilteredEmployees = useMemo(
    () => departments.reduce((sum, d) => sum + d.employees.length, 0),
    [departments]
  );

  const visibleDepartments = useMemo(() => {
    let remaining = visibleCount;
    const out: Array<typeof departments[number]> = [];
    for (const d of departments) {
      if (remaining <= 0) break;
      if (collapsedDepts[d.departmentId]) {
        out.push(d);
        continue;
      }
      const sliced = d.employees.slice(0, remaining);
      remaining -= sliced.length;
      out.push({ ...d, employees: sliced, _totalInDept: d.employees.length } as typeof d);
    }
    return out;
  }, [departments, visibleCount, collapsedDepts]);

  const hasMoreEmployees = useMemo(() => {
    let shown = 0;
    for (const d of visibleDepartments) {
      if (!collapsedDepts[d.departmentId]) shown += d.employees.length;
    }
    return shown < totalFilteredEmployees && departments.some((d) => !collapsedDepts[d.departmentId]);
  }, [visibleDepartments, collapsedDepts, totalFilteredEmployees, departments]);

  const summary = data?.companySummary;

  const flatRows = useMemo(() => {
    const out: TimesheetEmployeeRow[] = [];
    for (const d of visibleDepartments) {
      if (collapsedDepts[d.departmentId]) continue;
      for (const e of d.employees) out.push(e);
    }
    return out;
  }, [visibleDepartments, collapsedDepts]);

  const navigateCell = useCallback(
    (rowIndex: number, colIndex: number, dr: number, dc: number) => {
      const nextRow = rowIndex + dr;
      const nextCol = colIndex + dc;
      if (nextRow < 0 || nextRow >= flatRows.length || nextCol < 0 || nextCol >= days.length) {
        return;
      }
      const el = document.querySelector<HTMLButtonElement>(
        `button[data-ts-coord="${nextRow}-${nextCol}"]`
      );
      el?.focus();
    },
    [flatRows.length, days.length]
  );

  const handleSaveCell = useCallback(
    (
      employeeId: string,
      workDate: string,
      payload: {
        symbol: string;
        sourceCode?: string | null;
        note?: string | null;
        resetToSchedule?: boolean;
      }
    ) => {
      cellMutation.mutate({ employeeId, workDate, ...payload });
    },
    [cellMutation]
  );

  const handleSaveRowNote = useCallback(
    (employeeId: string, note: string | null) => {
      rowNoteMutation.mutate({ employeeId, note });
    },
    [rowNoteMutation]
  );

  let rowCounter = 0;

  return (
    <div className="flex h-full flex-col overflow-x-hidden overflow-y-hidden bg-white print:h-auto print:overflow-visible">
      {/* Mobile Compact 1-Row Header */}
      <header className="flex h-12 items-center justify-between gap-2 border-b border-zinc-200 bg-white px-3 shrink-0 md:hidden print:hidden">
        <div className="flex items-center gap-1.5 min-w-0">
          <ClipboardCheck className="h-4 w-4 text-emerald-700 shrink-0" />
          <span className="truncate text-sm font-bold text-zinc-950">
            Chấm công T{String(month).padStart(2, '0')}
          </span>
          {isLocked && <Lock className="h-3.5 w-3.5 text-rose-600 shrink-0" />}
        </div>
        <MobileFilterSheet
          title="Lọc & Thao tác Chấm công"
          activeCount={
            (departmentId ? 1 : 0) +
            (employmentType ? 1 : 0) +
            (mismatchFilter !== 'ALL' ? 1 : 0) +
            (statusFilter !== 'ACTIVE' ? 1 : 0) +
            (search.trim() ? 1 : 0)
          }
          onReset={() => {
            setDepartmentId('');
            setEmploymentType('');
            setMismatchFilter('ALL');
            setStatusFilter('ACTIVE');
            setSearch('');
          }}
        >
          <div>
            <label className="mb-1 block text-xs font-semibold text-zinc-700">Kỳ chấm công</label>
            <Select
              value={month}
              onChange={(e) => setMonth(Number(e.target.value))}
              className="h-10 w-full text-xs"
            >
              {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                <option key={m} value={m}>
                  {getPeriodOptionLabel(year, m)}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-zinc-700">Tìm nhân sự</label>
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tên, mã NV..."
              className="h-10 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-zinc-700">Bộ phận</label>
            <Select
              value={departmentId}
              onChange={(e) => setDepartmentId(e.target.value)}
              className="h-10 w-full text-xs"
            >
              <option value="">Tất cả bộ phận</option>
              {departmentsList.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.code} — {d.name}
                </option>
              ))}
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-700">Loại hình</label>
              <Select
                value={employmentType}
                onChange={(e) => setEmploymentType(e.target.value)}
                className="h-10 w-full text-xs"
              >
                <option value="">Tất cả</option>
                <option value="FULL_TIME">Chính thức</option>
                <option value="PROBATION">Thử việc</option>
                <option value="SEASONAL">Thời vụ</option>
                <option value="PART_TIME">Part-time</option>
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-700">Rà soát</label>
              <Select
                value={mismatchFilter}
                onChange={(e) => setMismatchFilter(e.target.value)}
                className="h-10 w-full text-xs"
              >
                <option value="ALL">Tất cả</option>
                <option value="MISMATCH">Lệch công</option>
                <option value="UNDER">Thiếu công</option>
                <option value="OVER">Thừa công</option>
                <option value="MATCH">Đủ công</option>
              </Select>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 border-t border-zinc-100 pt-3">
            {canEditTimesheetPerm && (
              <Button
                variant="outline"
                size="sm"
                disabled={isLocked || syncMutation.isPending}
                onClick={() => syncMutation.mutate(false)}
              >
                <RefreshCw className="h-3.5 w-3.5" /> Đồng bộ lịch
              </Button>
            )}
            <Button size="sm" disabled={exporting} onClick={handleExport}>
              <Download className="h-3.5 w-3.5" /> Xuất Excel
            </Button>
          </div>
        </MobileFilterSheet>
      </header>

      {/* Mobile 1-Line Summary Strip */}
      {summary && period && (
        <div className="flex items-center justify-between border-b border-zinc-200 bg-zinc-50 px-3 py-1.5 text-[11px] tabular-nums shrink-0 md:hidden print:hidden">
          <span>
            NV <strong>{summary.totalEmployees}</strong> · Chuẩn <strong>{period.standardWorkDays}</strong>
          </span>
          <span className="flex items-center gap-2">
            <span className="font-semibold text-emerald-700">Đủ {summary.matchCount}</span>
            {summary.mismatchCount > 0 && (
              <span className="font-bold text-red-700">Lệch {summary.mismatchCount}</span>
            )}
          </span>
        </div>
      )}

      {/* Desktop Header & Controls */}
      <header className="hidden md:flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 px-4 py-3 sm:px-6 shrink-0 print:hidden">
        <div>
          <h1 className="flex flex-wrap items-center gap-2 text-base font-semibold tracking-tight text-zinc-950">
            <ClipboardCheck className="h-4 w-4 text-emerald-700" />
            <span>Bảng Chấm Công HCNS</span>
            {period && (
              <Badge tone="info" className="tabular-nums">
                Công chuẩn: {period.standardWorkDays}
              </Badge>
            )}
            {isLocked && (
              <Badge tone="danger">
                <Lock className="mr-1 h-3 w-3" />
                Đã chốt sổ
              </Badge>
            )}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button variant="ghost" size="sm" onClick={() => setLegendOpen(true)}>
            <BookOpen className="h-3.5 w-3.5" />
            <span>Ký hiệu</span>
          </Button>
          {canEditTimesheetPerm && (
            <Button
              variant="outline"
              size="sm"
              disabled={isLocked || syncMutation.isPending}
              onClick={() => syncMutation.mutate(false)}
              title="Lấy dữ liệu mới từ Lịch chia ca tuần (giữ nguyên các ô HCNS đã chỉnh tay)"
            >
              <RefreshCw className={cn('h-3.5 w-3.5', syncMutation.isPending && 'animate-spin')} />
              <span>Đồng bộ Lịch ca</span>
            </Button>
          )}
          {canLockTimesheet && (
            <Button
              variant="outline"
              size="sm"
              disabled={lockMutation.isPending}
              onClick={() => lockMutation.mutate(!isLocked)}
            >
              {isLocked ? (
                <>
                  <Unlock className="h-3.5 w-3.5" />
                  <span>Mở khóa kỳ</span>
                </>
              ) : (
                <>
                  <Lock className="h-3.5 w-3.5" />
                  <span>Chốt sổ kỳ</span>
                </>
              )}
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer className="h-3.5 w-3.5" />
            <span>In A4</span>
          </Button>
          <Button size="sm" disabled={exporting} onClick={handleExport}>
            <Download className="h-3.5 w-3.5" />
            <span>{exporting ? 'Đang xuất...' : 'Xuất Excel'}</span>
          </Button>
        </div>
      </header>

      {/* Filters Toolbar (desktop only; mobile uses MobileFilterSheet) */}
      <div className="hidden md:flex flex-wrap items-center gap-2 border-b border-zinc-200 bg-zinc-50/70 px-4 py-2 sm:px-6 shrink-0 print:hidden">
        <Select
          value={month}
          onChange={(e) => setMonth(Number(e.target.value))}
          className="h-8 w-64 text-xs font-medium"
        >
          {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
            <option key={m} value={m}>
              {getPeriodOptionLabel(year, m)}
            </option>
          ))}
        </Select>

        <Select
          value={departmentId}
          onChange={(e) => setDepartmentId(e.target.value)}
          className="h-8 w-44 text-xs"
        >
          <option value="">Tất cả bộ phận</option>
          {departmentsList.map((d) => (
            <option key={d.id} value={d.id}>
              {d.code} — {d.name}
            </option>
          ))}
        </Select>

        <Select
          value={employmentType}
          onChange={(e) => setEmploymentType(e.target.value)}
          className="h-8 w-36 text-xs"
        >
          <option value="">Mọi loại hình</option>
          <option value="FULL_TIME">Chính thức (Full)</option>
          <option value="PROBATION">Thử việc</option>
          <option value="SEASONAL">Thời vụ</option>
          <option value="PART_TIME">Bán thời gian</option>
        </Select>

        <Select
          value={mismatchFilter}
          onChange={(e) => setMismatchFilter(e.target.value)}
          className={cn(
            'h-8 w-52 text-xs font-medium',
            mismatchFilter !== 'ALL' && 'border-red-300 bg-red-50 text-red-900'
          )}
        >
          <option value="ALL">Rà soát: Tất cả nhân sự</option>
          <option value="MISMATCH">⚠ Lệch công chuẩn (Dòng đỏ)</option>
          <option value="UNDER">Thiếu công (&lt; công chuẩn)</option>
          <option value="OVER">Thừa công (&gt; công chuẩn)</option>
          <option value="MATCH">Đủ công tiêu chuẩn</option>
          <option value="HAS_LEAVE">Có nghỉ phép (Tổng P &gt; 0)</option>
          <option value="MANUAL_ONLY">Có ô HCNS chỉnh tay</option>
        </Select>

        <Select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-8 w-32 text-xs"
        >
          <option value="ACTIVE">Đang làm việc</option>
          <option value="ALL">Tất cả TT</option>
        </Select>

        <div className="relative flex-1 min-w-[180px] max-w-xs">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-400" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm họ tên, mã NV, chức danh..."
            className="h-8 pl-8 text-xs"
          />
        </div>
      </div>

      {/* KPI Strip (desktop only; mobile uses compact 1-line summary above) */}
      {summary && period && (
        <div className="hidden md:grid grid-cols-2 gap-2.5 border-b border-emerald-100 bg-gradient-to-r from-emerald-50/60 via-teal-50/40 to-sky-50/60 px-4 py-2.5 sm:grid-cols-5 sm:px-6 shrink-0 print:hidden">
          <button
            type="button"
            onClick={() => setMismatchFilter('ALL')}
            className="rounded-lg border border-violet-200 bg-violet-50/90 px-3 py-1.5 text-left text-violet-950 hover:ring-2 hover:ring-violet-300 cursor-pointer"
          >
            <div className="text-[11px] font-medium opacity-75">Tổng nhân sự</div>
            <div className="text-base font-bold tabular-nums">{summary.totalEmployees}</div>
          </button>

          <div className="rounded-lg border border-sky-200 bg-sky-50/90 px-3 py-1.5 text-sky-950">
            <div className="text-[11px] font-medium opacity-75">Công tiêu chuẩn</div>
            <div className="text-base font-bold tabular-nums">{period.standardWorkDays} công</div>
          </div>

          <button
            type="button"
            onClick={() => setMismatchFilter('MATCH')}
            className="rounded-lg border border-emerald-200 bg-emerald-50/90 px-3 py-1.5 text-left text-emerald-950 hover:ring-2 hover:ring-emerald-300 cursor-pointer"
          >
            <div className="text-[11px] font-medium opacity-75">Đủ công chuẩn</div>
            <div className="text-base font-bold tabular-nums">{summary.matchCount}</div>
          </button>

          <button
            type="button"
            onClick={() => setMismatchFilter((prev) => (prev === 'MISMATCH' ? 'ALL' : 'MISMATCH'))}
            className={cn(
              'rounded-lg border px-3 py-1.5 text-left transition-all cursor-pointer',
              summary.mismatchCount > 0
                ? 'border-red-300 bg-red-100/90 text-red-950 hover:ring-2 hover:ring-red-400'
                : 'border-zinc-200 bg-white text-zinc-700',
              mismatchFilter === 'MISMATCH' && 'ring-2 ring-red-500'
            )}
          >
            <div className="flex items-center gap-1 text-[11px] font-semibold">
              <AlertTriangle className="h-3 w-3 text-red-600" />
              <span>Lệch công chuẩn (Đỏ)</span>
            </div>
            <div className="text-base font-bold tabular-nums">
              {summary.mismatchCount}{' '}
              <span className="text-[11px] font-normal">
                (Thiếu {summary.underCount} · Thừa {summary.overCount})
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setMismatchFilter('HAS_LEAVE')}
            className="rounded-lg border border-orange-200 bg-orange-50/90 px-3 py-1.5 text-left text-orange-950 hover:ring-2 hover:ring-orange-300 cursor-pointer"
          >
            <div className="text-[11px] font-medium opacity-75">Tổng phép đã nghỉ (P)</div>
            <div className="text-base font-bold tabular-nums">{fmtNum(summary.totalPaidLeaveDays)}</div>
          </button>
        </div>
      )}

      {/* Print Header */}
      {period && (
        <div className="hidden print:block px-4 py-2 text-center">
          <div className="text-xs font-bold uppercase">
            CÔNG TY CP KHU NGHỈ DƯỠNG VÀ SÂN GOLF ĐẦM VẠC — PHÒNG HÀNH CHÍNH NHÂN SỰ
          </div>
          <div className="text-sm font-bold uppercase">
            BẢNG CHẤM CÔNG {period.label} — Công tiêu chuẩn: {period.standardWorkDays} công
          </div>
        </div>
      )}

      {/* Main Grid */}
      <div
        className="flex-1 overflow-auto pb-20 md:pb-2 print:overflow-visible"
        onScroll={(e) => {
          if (!hasMoreEmployees) return;
          const el = e.currentTarget;
          if (el.scrollTop + el.clientHeight >= el.scrollHeight - 240) {
            setVisibleCount((prev) => Math.min(prev + 60, totalFilteredEmployees));
          }
        }}
      >
        {isLoading ? (
          <div className="py-12 text-center text-xs text-zinc-500">
            Đang tổng hợp Bảng chấm công {getPeriodOptionLabel(year, month)}...
          </div>
        ) : departments.length === 0 ? (
          <div className="py-12 text-center text-xs text-zinc-500">
            Không có nhân sự phù hợp với bộ lọc hiện tại.
          </div>
        ) : (
          <>
          <MobileTimesheetList
            departments={visibleDepartments}
            days={days}
            canEditTimesheet={canEditTimesheet}
            onSaveCell={handleSaveCell}
          />
          <table className="hidden w-max min-w-full border-collapse text-xs md:table print:table">
            <thead className="sticky top-0 z-20 bg-emerald-50 text-[11px] font-semibold text-slate-800 shadow-2xs">
              <tr>
                <th
                  rowSpan={2}
                  className="sticky left-0 z-30 w-10 border-r border-b border-zinc-300 bg-emerald-50 px-1.5 py-2 text-center"
                >
                  TT
                </th>
                <th
                  rowSpan={2}
                  className="sticky left-10 z-30 w-20 border-r border-b border-zinc-300 bg-emerald-50 px-2 py-2 text-left"
                >
                  Mã NV
                </th>
                <th
                  rowSpan={2}
                  className="sticky left-[120px] z-30 min-w-[190px] border-r border-b border-zinc-300 bg-emerald-50 px-2.5 py-2 text-left"
                >
                  Họ và tên
                </th>
                <th
                  rowSpan={2}
                  className="min-w-[110px] border-r border-b border-zinc-300 bg-emerald-50 px-2 py-2 text-left"
                >
                  Bộ phận
                </th>
                <th
                  rowSpan={2}
                  className="min-w-[150px] border-r border-b border-zinc-300 bg-emerald-50 px-2 py-2 text-left"
                >
                  Chức danh / Tổ
                </th>
                <th
                  rowSpan={2}
                  className="w-20 border-r border-b border-zinc-300 bg-emerald-50 px-2 py-2 text-center"
                >
                  Loại hình
                </th>

                {days.map((d) => {
                  const isFutureWeek = Boolean(currentWeekEndDate && d.date > currentWeekEndDate);
                  return (
                    <th
                      key={`top-${d.date}`}
                      title={isFutureWeek ? 'Chưa đến tuần làm việc' : undefined}
                      className={cn(
                        'w-10 min-w-[40px] border-r border-b border-zinc-200 px-0.5 py-1 text-center tabular-nums',
                        isFutureWeek
                          ? d.isSunday
                            ? 'bg-rose-50/60 text-rose-400'
                            : 'bg-zinc-100/80 text-zinc-400'
                          : d.isSunday
                            ? 'bg-rose-100/80 text-rose-900'
                            : 'bg-emerald-50 text-slate-800'
                      )}
                    >
                      {String(d.dayNumber).padStart(2, '0')}/{String(d.monthNumber).padStart(2, '0')}
                    </th>
                  );
                })}

                <th
                  rowSpan={2}
                  className="w-16 border-r border-b border-zinc-300 bg-sky-50 px-1.5 py-2 text-center text-sky-950"
                >
                  Công chuẩn
                </th>
                <th
                  rowSpan={2}
                  className="w-16 border-r border-b border-zinc-300 bg-emerald-50 px-1.5 py-2 text-center text-emerald-950"
                >
                  Đi làm (+)
                </th>
                <th
                  rowSpan={2}
                  className="w-16 border-r border-b border-zinc-300 bg-orange-50 px-1.5 py-2 text-center text-orange-950"
                >
                  Tổng P
                </th>
                <th
                  rowSpan={2}
                  className="w-14 border-r border-b border-zinc-300 bg-sky-50 px-1.5 py-2 text-center text-sky-950"
                >
                  Lễ (L)
                </th>
                <th
                  rowSpan={2}
                  className="w-14 border-r border-b border-zinc-300 bg-slate-100 px-1.5 py-2 text-center text-slate-800"
                >
                  Nghỉ O
                </th>
                <th
                  rowSpan={2}
                  className="w-20 border-r border-b border-zinc-300 bg-emerald-100 px-1.5 py-2 text-center font-bold text-emerald-950"
                >
                  Công thực tế
                </th>
                <th
                  rowSpan={2}
                  className="w-20 border-r border-b border-zinc-300 bg-zinc-100 px-1.5 py-2 text-center font-bold text-zinc-900"
                >
                  Chênh lệch
                </th>
                <th
                  rowSpan={2}
                  className="min-w-[160px] border-b border-zinc-300 bg-emerald-50 px-2 py-2 text-left text-slate-800"
                >
                  Ghi chú
                </th>
              </tr>
              <tr>
                {days.map((d) => {
                  const isFutureWeek = Boolean(currentWeekEndDate && d.date > currentWeekEndDate);
                  return (
                    <th
                      key={`sub-${d.date}`}
                      title={isFutureWeek ? 'Chưa đến tuần làm việc' : undefined}
                      className={cn(
                        'border-r border-b border-zinc-300 px-0.5 py-1 text-center text-[10px]',
                        isFutureWeek
                          ? d.isSunday
                            ? 'bg-rose-50/50 text-rose-400 font-semibold'
                            : 'bg-zinc-100/70 text-zinc-400'
                          : d.isSunday
                            ? 'bg-rose-100 text-rose-800 font-bold'
                            : 'bg-emerald-50/70 text-slate-600'
                      )}
                    >
                      {d.dayLabel}
                    </th>
                  );
                })}
              </tr>
            </thead>

            <tbody>
              {visibleDepartments.map((dept) => {
                const isCollapsed = Boolean(collapsedDepts[dept.departmentId]);
                const fullDeptCount =
                  departments.find((d) => d.departmentId === dept.departmentId)?.employees.length ??
                  dept.employees.length;
                return (
                  <Fragment key={dept.departmentId}>
                    <tr className="border-t-2 border-b border-zinc-300 bg-zinc-100/90">
                      <td
                        colSpan={6 + days.length + 8}
                        className="px-3 py-1.5 text-xs font-semibold text-zinc-950"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setCollapsedDepts((prev) => ({
                              ...prev,
                              [dept.departmentId]: !prev[dept.departmentId],
                            }))
                          }
                          className="flex items-center gap-1.5 text-left cursor-pointer"
                        >
                          {isCollapsed ? (
                            <ChevronRight className="h-3.5 w-3.5 text-zinc-500" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5 text-zinc-500" />
                          )}
                          <span>{dept.code}</span>
                          <span className="font-normal text-zinc-600">— {dept.name}</span>
                          <Badge tone="neutral" className="ml-1 tabular-nums">
                            {fullDeptCount} NV
                          </Badge>
                        </button>
                      </td>
                    </tr>

                    {!isCollapsed &&
                      dept.employees.map((emp, idx) => {
                        const currentFlatIdx = rowCounter++;
                        return (
                          <TimesheetEmployeeRowItem
                            key={emp.employeeId}
                            emp={emp}
                            idx={idx}
                            flatRowIdx={currentFlatIdx}
                            days={days}
                            canEditTimesheet={canEditTimesheet}
                            onNavigateCell={navigateCell}
                            onSaveCell={handleSaveCell}
                            onSaveRowNote={handleSaveRowNote}
                          />
                        );
                      })}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
          {hasMoreEmployees && (
            <div className="flex items-center justify-center gap-3 border-t border-zinc-200 bg-zinc-50 px-4 py-3 text-xs text-zinc-600 print:hidden">
              <span>
                Đang hiển thị tối đa <strong>{visibleCount}</strong> / <strong>{totalFilteredEmployees}</strong> nhân sự
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setVisibleCount((prev) => Math.min(prev + 60, totalFilteredEmployees))}
              >
                Tải thêm 60 dòng
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setVisibleCount(totalFilteredEmployees)}
              >
                Hiện tất cả ({totalFilteredEmployees})
              </Button>
            </div>
          )}
          </>
        )}
      </div>

      {/* Legend Modal */}
      <Modal
        open={legendOpen}
        onClose={() => setLegendOpen(false)}
        title="Quy tắc & Ký hiệu Bảng Chấm Công HCNS"
        description="Chu kỳ tính từ ngày 21 tháng trước đến ngày 20 tháng này. Công tiêu chuẩn = Tổng số ngày trong kỳ − Số ngày Chủ Nhật."
        maxWidth="max-w-lg"
      >
        <div className="space-y-2">
          {TIMESHEET_LEGEND.map((item) => (
            <div
              key={item.symbol}
              className="flex items-center gap-3 rounded-md border border-zinc-200 px-3 py-2 text-xs"
            >
              <span
                className={cn(
                  'inline-flex h-6 w-12 shrink-0 items-center justify-center rounded font-bold',
                  item.tone
                )}
              >
                {item.symbol}
              </span>
              <span className="text-zinc-800">{item.label}</span>
            </div>
          ))}
          <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900">
            <strong>Cảnh báo dòng đỏ:</strong> Mọi nhân sự có <code>Công thực tế &gt; Công tiêu chuẩn</code> hoặc{' '}
            <code>Công thực tế &lt; Công tiêu chuẩn</code> sẽ tự động tô đỏ cả dòng để HCNS rà soát lại.
          </div>
        </div>
      </Modal>
    </div>
  );
}

const TimesheetEmployeeRowItem = memo(function TimesheetEmployeeRowItem({
  emp,
  idx,
  flatRowIdx,
  days,
  canEditTimesheet,
  onNavigateCell,
  onSaveCell,
  onSaveRowNote,
}: {
  emp: TimesheetEmployeeRow;
  idx: number;
  flatRowIdx: number;
  days: TimesheetResponse['period']['days'];
  canEditTimesheet: boolean;
  onNavigateCell: (rowIndex: number, colIndex: number, dr: number, dc: number) => void;
  onSaveCell: (
    employeeId: string,
    workDate: string,
    payload: {
      symbol: string;
      sourceCode?: string | null;
      note?: string | null;
      resetToSchedule?: boolean;
    }
  ) => void;
  onSaveRowNote: (employeeId: string, note: string | null) => void;
}) {
  const isMismatch = emp.totals.mismatchStatus !== 'MATCH';

  return (
    <tr
      className={cn(
        'border-b border-zinc-200 transition-colors',
        isMismatch
          ? 'bg-red-50/95 hover:bg-red-100/80 border-l-4 border-l-red-600'
          : 'bg-white hover:bg-zinc-50/70'
      )}
    >
      <td
        className={cn(
          'sticky left-0 z-10 border-r border-zinc-200 px-1.5 py-1 text-center text-[11px] tabular-nums',
          isMismatch ? 'bg-red-50 text-red-900 font-semibold' : 'bg-white text-zinc-500'
        )}
      >
        {idx + 1}
      </td>
      <td
        className={cn(
          'sticky left-10 z-10 border-r border-zinc-200 px-2 py-1 font-mono text-[11px] tabular-nums',
          isMismatch ? 'bg-red-50 text-red-900' : 'bg-white text-zinc-700'
        )}
      >
        {emp.employeeCode}
      </td>
      <td
        className={cn(
          'sticky left-[120px] z-10 border-r border-zinc-200 px-2.5 py-1 font-medium whitespace-nowrap',
          isMismatch ? 'bg-red-50 text-red-950' : 'bg-white text-zinc-950'
        )}
        title={[
          emp.fullName,
          emp.phone ? `SĐT: ${emp.phone}` : null,
          emp.joinDate ? `Vào làm: ${formatDateDMY(emp.joinDate)}` : null,
          emp.contractDate ? `HĐ: ${formatDateDMY(emp.contractDate)}` : null,
        ]
          .filter(Boolean)
          .join(' · ')}
      >
        <div className="flex items-center gap-1.5">
          <span>{emp.fullName}</span>
          <CaddieNumberTag caddieNumber={emp.caddieNumber} compact />
          <EmploymentTypeBadge type={emp.employmentType} compact />
        </div>
      </td>
      <td className="border-r border-zinc-200 px-2 py-1 text-[11px] text-zinc-700 whitespace-nowrap">
        {emp.departmentCode}
      </td>
      <td className="border-r border-zinc-200 px-2 py-1 text-[11px] text-zinc-600 whitespace-nowrap">
        {emp.position}
        {emp.teamName ? ` · ${emp.teamName}` : ''}
      </td>
      <td className="border-r border-zinc-200 px-2 py-1 text-center text-[11px] text-zinc-600 whitespace-nowrap">
        {EMP_TYPE_SHORT[emp.employmentType]}
      </td>

      {days.map((d, dIdx) => (
        <td key={d.date} className="border-r border-zinc-200 p-0 align-middle">
          <TimesheetCellEditor
            cell={emp.days[d.date]}
            isSunday={d.isSunday}
            isMismatchRow={isMismatch}
            canEdit={canEditTimesheet}
            rowIndex={flatRowIdx}
            colIndex={dIdx}
            onNavigate={(dr, dc) => onNavigateCell(flatRowIdx, dIdx, dr, dc)}
            onSave={(payload) => onSaveCell(emp.employeeId, d.date, payload)}
          />
        </td>
      ))}

      <td className="border-r border-zinc-200 bg-sky-50/40 px-1.5 py-1 text-center font-medium text-sky-950 tabular-nums">
        {emp.totals.standardWorkDays}
      </td>
      <td className="border-r border-zinc-200 px-1.5 py-1 text-center font-medium text-zinc-800 tabular-nums">
        {fmtNum(emp.totals.workedDays)}
      </td>
      <td className="border-r border-zinc-200 bg-orange-50/50 px-1.5 py-1 text-center font-bold text-orange-800 tabular-nums">
        {fmtNum(emp.totals.paidLeaveDays)}
      </td>
      <td className="border-r border-zinc-200 px-1.5 py-1 text-center text-sky-800 tabular-nums">
        {fmtNum(emp.totals.holidayDays)}
      </td>
      <td className="border-r border-zinc-200 px-1.5 py-1 text-center text-slate-700 tabular-nums">
        {emp.totals.unpaidOffDays}
      </td>
      <td
        className={cn(
          'border-r border-zinc-200 px-1.5 py-1 text-center font-bold tabular-nums',
          isMismatch ? 'bg-red-200/80 text-red-950' : 'bg-emerald-50 text-emerald-950'
        )}
      >
        {fmtNum(emp.totals.actualWorkDays)}
      </td>
      <td
        className={cn(
          'border-r border-zinc-200 px-1.5 py-1 text-center font-bold tabular-nums',
          isMismatch ? 'bg-red-100 text-red-800' : 'text-emerald-700'
        )}
      >
        {emp.totals.variance === 0 ? (
          <Badge tone="success">Đủ</Badge>
        ) : emp.totals.variance > 0 ? (
          `+${fmtNum(emp.totals.variance)}`
        ) : (
          fmtNum(emp.totals.variance)
        )}
      </td>
      <td className="p-0 align-middle">
        <InlineNoteCell
          value={emp.rowNote}
          canEdit={canEditTimesheet}
          placeholder="Thêm ghi chú..."
          onSave={(next) => onSaveRowNote(emp.employeeId, next)}
        />
      </td>
    </tr>
  );
});
