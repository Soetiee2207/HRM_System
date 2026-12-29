import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronRight as ChevronExpand,
  Download,
  Upload,
  Lock,
  BookOpen,
  Copy,
  Sparkles,
  Trash2,
  Search,
  History,
  ShieldAlert,
  CheckSquare,
  X,
  Loader2,
} from 'lucide-react';
import { toast } from 'sonner';
import { http, getApiErrorMessage } from '@/api/http';
import { hasPermission } from '@/lib/permissions';
import { useAuth } from '@/stores/auth.context';
import type {
  CalendarHolidaysResponse,
  CompanyCalendarEvent,
  Department,
  WeekInfo,
  WeeklyDepartmentGroup,
  WeeklyScheduleResponse,
} from '@/types';
import {
  COMPANY_SHIFT_LEGEND,
  computeCompanyTotals,
  computeDepartmentTotals,
  computeEmployeeWeeklyOffSummary,
  evaluateShiftClient,
  getShiftCellTone,
  getWeeklyOffWeightClient,
  isWeeklyOffCodeClient,
  OFF_CODE_LABELS,
  requiresLeaveApprovalClient,
} from '@/lib/shiftFormula';
import { Badge, Button, Input, Modal, Select } from '@/components/ui/primitives';
import { MobileFilterSheet } from '@/components/ui/MobileFilterSheet';
import { InlineNoteCell } from '@/components/ui/InlineNoteCell';
import { CaddieNumberTag, EmploymentTypeBadge } from '@/components/ui/EmploymentBadges';
import { ShiftCellEditor } from '@/components/schedule/ShiftCellEditor';
import { LeaveReasonModal, type LeaveReasonTarget } from '@/components/schedule/LeaveReasonModal';
import { MobileScheduleDayView } from '@/components/schedule/MobileScheduleDayView';
import { QuickRowMenu } from '@/components/schedule/QuickRowMenu';
import { KitchenSummaryView } from '@/components/schedule/KitchenSummaryView';
import { ExcelImportModal } from '@/components/schedule/ExcelImportModal';
import { AuditLogDrawer } from '@/components/schedule/AuditLogDrawer';
import { WeekLockModal } from '@/components/schedule/WeekLockModal';
import { cn } from '@/lib/utils';
import { formatDateDM } from '@/lib/dateFormat';

export function SchedulesPage() {
  const { user, activeWeekNumber } = useAuth();
  const canViewAllDepts = hasPermission(user, 'schedules.view_all_depts');
  const canViewOtherDepts = hasPermission(user, 'schedules.view_other_depts');
  const canEditAllDepts = hasPermission(user, 'schedules.edit_all_depts');
  const canLockUnlock = hasPermission(user, 'schedules.lock_unlock');
  const canExcelIo = hasPermission(user, 'schedules.excel_io');
  const isAdminOrHR = canViewAllDepts;
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const lastAutoCopyNoticeRef = useRef<string>('');

  const [search, setSearch] = useState<string>('');
  const [empTypeFilter, setEmpTypeFilter] = useState<string>('');
  const [collapsedDepts, setCollapsedDepts] = useState<Record<string, boolean>>({});
  const [legendOpen, setLegendOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [auditOpen, setAuditOpen] = useState(false);
  const [lockModalOpen, setLockModalOpen] = useState(false);
  const [leaveTarget, setLeaveTarget] = useState<LeaveReasonTarget | null>(null);
  const [forceFullGridMobile, setForceFullGridMobile] = useState(false);
  const [exporting, setExporting] = useState(false);

  // Batch cell edit mode ("Sửa hàng loạt")
  const [batchMode, setBatchMode] = useState(false);
  const [selectedCells, setSelectedCells] = useState<Set<string>>(() => new Set());
  const [batchShiftCode, setBatchShiftCode] = useState('HC');
  const [batchNote, setBatchNote] = useState('');
  const batchAnchorRef = useRef<{ row: number; col: number } | null>(null);
  const leaveOptimisticSnapshotRef = useRef<WeeklyScheduleResponse | undefined>(undefined);

  const { data: weeksData } = useQuery<{
    weeks: WeekInfo[];
    activeWeekNumber: number;
    serverToday: string;
  }>({
    queryKey: ['weeks', 2027],
    queryFn: async () => {
      const res = await http.get('/schedules/weeks', { params: { year: 2027 } });
      return res.data.data;
    },
    staleTime: 5 * 60 * 1000,
  });

  const urlWeekParam = Number(searchParams.get('week'));
  const weekNumber =
    Number.isInteger(urlWeekParam) && urlWeekParam >= 1 && urlWeekParam <= 53
      ? urlWeekParam
      : weeksData?.activeWeekNumber || activeWeekNumber || 1;
  const { data: allDepartments } = useQuery<
    Array<Department & { isOwnDepartment?: boolean; isReadOnly?: boolean }>
  >({
    queryKey: ['schedule-viewable-departments'],
    queryFn: async () => {
      const res = await http.get('/schedules/viewable-departments');
      return res.data.data;
    },
    staleTime: 5 * 60 * 1000,
  });
  const canPickDept =
    isAdminOrHR || (canViewOtherDepts && (allDepartments?.length ?? 0) > 1);
  const selectedDeptId = canPickDept ? searchParams.get('dept') || '' : '';
  const viewMode = searchParams.get('view') === 'kitchen' ? 'kitchen' : 'detailed';

  const setViewMode = (mode: 'detailed' | 'kitchen') => {
    const params = new URLSearchParams(searchParams);
    if (mode === 'kitchen') {
      params.set('view', 'kitchen');
    } else {
      params.delete('view');
    }
    if (!params.get('week')) {
      params.set('week', String(weekNumber));
    }
    setSearchParams(params, { replace: true });
  };

  const setWeekNumber = (next: number | ((prev: number) => number)) => {
    const resolved = typeof next === 'function' ? next(weekNumber) : next;
    const clamped = Math.min(53, Math.max(1, resolved));
    const params = new URLSearchParams(searchParams);
    params.set('week', String(clamped));
    setSearchParams(params, { replace: true });
  };

  const setSelectedDeptId = (deptId: string) => {
    const params = new URLSearchParams(searchParams);
    if (deptId) {
      params.set('dept', deptId);
    } else {
      params.delete('dept');
    }
    if (!params.get('week')) {
      params.set('week', String(weekNumber));
    }
    setSearchParams(params, { replace: true });
  };

  const weeklyQueryKey = useMemo(
    () => ['weekly-schedule', 2027, weekNumber, selectedDeptId, empTypeFilter] as const,
    [weekNumber, selectedDeptId, empTypeFilter]
  );

  const { data: scheduleData, isLoading } = useQuery<WeeklyScheduleResponse>({
    queryKey: weeklyQueryKey,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const res = await http.get('/schedules/weekly', {
        params: {
          year: 2027,
          week: weekNumber,
          ...(selectedDeptId ? { departmentId: selectedDeptId } : {}),
          ...(empTypeFilter ? { employmentType: empTypeFilter } : {}),
        },
      });
      return res.data.data;
    },
  });

  const { data: holidaysData } = useQuery<CalendarHolidaysResponse>({
    queryKey: ['calendar-holidays', 2027, selectedDeptId || 'ALL'],
    queryFn: async () => {
      const res = await http.get('/calendar/holidays', {
        params: {
          year: 2027,
          ...(selectedDeptId ? { departmentId: selectedDeptId } : {}),
        },
      });
      return res.data.data;
    },
    staleTime: 5 * 60 * 1000,
  });

  const holidayMapByDate = useMemo(() => {
    const map = new Map<string, CompanyCalendarEvent[]>();
    const list = holidaysData?.holidays ?? [];
    for (const day of scheduleData?.week.days ?? []) {
      const matched = list.filter((h) => day.date >= h.startDate && day.date <= h.endDate);
      if (matched.length > 0) map.set(day.date, matched);
    }
    return map;
  }, [holidaysData, scheduleData?.week.days]);

  // Optimistic UI mutation cho từng ô mã ca (0ms instant totals recalculation!)
  const cellMutation = useMutation({
    mutationFn: async (vars: {
      departmentId: string;
      employeeId: string;
      workDate: string;
      shiftCode: string;
      manualMealOverride?: { hasLunch: boolean; hasDinner: boolean } | null;
      cellNote?: string | null;
    }) => {
      const res = await http.put('/schedules/cell', {
        employeeId: vars.employeeId,
        workDate: vars.workDate,
        shiftCode: vars.shiftCode,
        manualMealOverride: vars.manualMealOverride ?? null,
        ...(vars.cellNote !== undefined ? { cellNote: vars.cellNote } : {}),
      });
      return res.data.data;
    },
    onMutate: async (vars) => {
      await queryClient.cancelQueries({ queryKey: weeklyQueryKey });
      const previous = queryClient.getQueryData<WeeklyScheduleResponse>(weeklyQueryKey);

      if (previous) {
        const next: WeeklyScheduleResponse = {
          ...previous,
          departments: previous.departments.map((dept) => {
            if (dept.id !== vars.departmentId) return dept;
            return {
              ...dept,
              employees: dept.employees.map((emp) => {
                if (emp.id !== vars.employeeId) return emp;
                const nextDays = { ...emp.days };
                const prevCode = emp.days[vars.workDate]?.shiftCode?.trim().toUpperCase() ?? '';
                const nextCode = vars.shiftCode.trim().toUpperCase();
                const shiftChanged = prevCode !== nextCode;
                const nextPendingLeaves = emp.pendingLeaves ? { ...emp.pendingLeaves } : undefined;
                const nextApprovedLeaves = emp.approvedLeaves ? { ...emp.approvedLeaves } : undefined;

                if (!vars.shiftCode.trim()) {
                  delete nextDays[vars.workDate];
                  if (nextPendingLeaves) delete nextPendingLeaves[vars.workDate];
                  if (nextApprovedLeaves) delete nextApprovedLeaves[vars.workDate];
                } else {
                  const prevNote = emp.days[vars.workDate]?.cellNote ?? null;
                  nextDays[vars.workDate] = evaluateShiftClient({
                    departmentCode: dept.code,
                    rawShiftCode: vars.shiftCode,
                    shiftRules: dept.shiftRules,
                    includeInLunch: emp.includeInLunch,
                    includeInDinner: emp.includeInDinner,
                    manualMealOverride: vars.manualMealOverride,
                    cellNote: vars.cellNote !== undefined ? vars.cellNote : prevNote,
                  });
                  if (shiftChanged) {
                    if (nextPendingLeaves) delete nextPendingLeaves[vars.workDate];
                    if (nextApprovedLeaves) delete nextApprovedLeaves[vars.workDate];
                  }
                }
                return {
                  ...emp,
                  days: nextDays,
                  pendingLeaves: nextPendingLeaves,
                  approvedLeaves: nextApprovedLeaves,
                };
              }),
            };
          }),
        };
        queryClient.setQueryData(weeklyQueryKey, next);
      }

      return { previous };
    },
    onSuccess: (res: { cancelledLeaveCount?: number } | undefined) => {
      if (res && res.cancelledLeaveCount && res.cancelledLeaveCount > 0) {
        toast.info('Đã tự động hủy đơn nghỉ trước đó do thay đổi lịch làm việc.');
        void queryClient.invalidateQueries({ queryKey: ['leave-requests'] });
        void queryClient.invalidateQueries({ queryKey: ['leave-requests-badge'] });
        void queryClient.invalidateQueries({ queryKey: ['leave-ledger'] });
        void queryClient.invalidateQueries({ queryKey: ['comp-off-balance'] });
        void queryClient.invalidateQueries({ queryKey: ['hr-notifications'] });
        void queryClient.invalidateQueries({ queryKey: ['hr-notifications-badge'] });
      }
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.previous) {
        queryClient.setQueryData(weeklyQueryKey, ctx.previous);
      }
      toast.error(getApiErrorMessage(err));
    },
  });

  const metaMutation = useMutation({
    mutationFn: async (vars: {
      employeeId: string;
      compOffText?: string;
      annualLeaveText?: string;
      note?: string;
    }) => {
      await http.put('/schedules/weekly-meta', {
        year: 2027,
        weekNumber,
        ...vars,
      });
    },
    onMutate: async (vars) => {
      await queryClient.cancelQueries({ queryKey: weeklyQueryKey });
      const previous = queryClient.getQueryData<WeeklyScheduleResponse>(weeklyQueryKey);
      if (previous) {
        queryClient.setQueryData<WeeklyScheduleResponse>(weeklyQueryKey, {
          ...previous,
          departments: previous.departments.map((dept) => ({
            ...dept,
            employees: dept.employees.map((emp) =>
              emp.id === vars.employeeId
                ? {
                    ...emp,
                    weeklyMeta: {
                      compOffText:
                        vars.compOffText !== undefined
                          ? vars.compOffText
                          : emp.weeklyMeta.compOffText,
                      annualLeaveText:
                        vars.annualLeaveText !== undefined
                          ? vars.annualLeaveText
                          : emp.weeklyMeta.annualLeaveText,
                      note: vars.note !== undefined ? vars.note : emp.weeklyMeta.note,
                    },
                  }
                : emp
            ),
          })),
        });
      }
      return { previous };
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.previous) {
        queryClient.setQueryData(weeklyQueryKey, ctx.previous);
      }
      toast.error(getApiErrorMessage(err));
    },
  });

  const rowFillMutation = useMutation({
    mutationFn: async (vars: {
      departmentId: string;
      employeeId: string;
      mode: 'COPY_PREVIOUS_WEEK' | 'FILL_SHIFT_PATTERN' | 'CLEAR_ROW';
      workShiftCode?: string;
    }) => {
      const res = await http.post('/schedules/row-fill', {
        employeeId: vars.employeeId,
        year: 2027,
        weekNumber,
        mode: vars.mode,
        workShiftCode: vars.workShiftCode,
      });
      return res.data.data;
    },
    onMutate: async (vars) => {
      if (vars.mode === 'COPY_PREVIOUS_WEEK') return undefined;
      await queryClient.cancelQueries({ queryKey: weeklyQueryKey });
      const previous = queryClient.getQueryData<WeeklyScheduleResponse>(weeklyQueryKey);
      if (previous) {
        const weekDays = previous.week.days;
        queryClient.setQueryData<WeeklyScheduleResponse>(weeklyQueryKey, {
          ...previous,
          departments: previous.departments.map((dept) => {
            if (dept.id !== vars.departmentId) return dept;
            return {
              ...dept,
              employees: dept.employees.map((emp) => {
                if (emp.id !== vars.employeeId) return emp;
                if (vars.mode === 'CLEAR_ROW') {
                  return { ...emp, days: {}, pendingLeaves: {}, approvedLeaves: {} };
                }
                const nextDays = { ...emp.days };
                for (const d of weekDays) {
                  if (!d.inTargetYear) continue;
                  const code = d.dayOfWeek === 7 ? 'NT' : vars.workShiftCode || 'HC';
                  nextDays[d.date] = evaluateShiftClient({
                    departmentCode: dept.code,
                    rawShiftCode: code,
                    shiftRules: dept.shiftRules,
                    includeInLunch: emp.includeInLunch,
                    includeInDinner: emp.includeInDinner,
                  });
                }
                return { ...emp, days: nextDays, pendingLeaves: {}, approvedLeaves: {} };
              }),
            };
          }),
        });
      }
      return { previous };
    },
    onSuccess: (_data, vars) => {
      if (vars.mode === 'COPY_PREVIOUS_WEEK') {
        toast.success('Đã sao chép lịch tuần trước cho nhân sự.');
        queryClient.invalidateQueries({ queryKey: weeklyQueryKey });
      } else if (vars.mode === 'CLEAR_ROW') {
        toast.success('Đã xóa lịch tuần của nhân sự.');
      } else {
        toast.success(`Đã điền nhanh ca ${vars.workShiftCode || 'HC'} cả tuần.`);
      }
      void queryClient.invalidateQueries({ queryKey: ['leave-requests'] });
      void queryClient.invalidateQueries({ queryKey: ['leave-requests-badge'] });
      void queryClient.invalidateQueries({ queryKey: ['hr-notifications'] });
      void queryClient.invalidateQueries({ queryKey: ['hr-notifications-badge'] });
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.previous) {
        queryClient.setQueryData(weeklyQueryKey, ctx.previous);
      }
      toast.error(getApiErrorMessage(err));
    },
  });

  const bulkMutation = useMutation({
    mutationFn: async (mode: 'COPY_PREVIOUS_WEEK' | 'FILL_DEFAULT_HC' | 'CLEAR_WEEK') => {
      const res = await http.post('/schedules/bulk-fill', {
        year: 2027,
        weekNumber,
        departmentId: selectedDeptId || undefined,
        mode,
        overwriteExisting: false,
      });
      return res.data.data;
    },
    onSuccess: (data, mode) => {
      if (mode === 'CLEAR_WEEK') {
        toast.success(`Đã xóa trắng ${data.affected} ô lịch trong tuần.`);
        void queryClient.invalidateQueries({ queryKey: ['leave-requests'] });
        void queryClient.invalidateQueries({ queryKey: ['leave-requests-badge'] });
        void queryClient.invalidateQueries({ queryKey: ['hr-notifications'] });
        void queryClient.invalidateQueries({ queryKey: ['hr-notifications-badge'] });
      } else {
        toast.success(`Đã cập nhật ${data.affected} ô lịch làm việc.`);
      }
      queryClient.invalidateQueries({ queryKey: weeklyQueryKey });
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  // Reset batch selection when switching week or turning off batch mode
  useEffect(() => {
    setSelectedCells(new Set());
    batchAnchorRef.current = null;
  }, [weekNumber, selectedDeptId, batchMode]);

  const batchCellsMutation = useMutation({
    mutationFn: async (vars: {
      items: Array<{ employeeId: string; workDate: string }>;
      shiftCode: string;
      cellNote?: string | null;
    }) => {
      const res = await http.post('/schedules/batch-cells', vars);
      return res.data.data as {
        updatedCount: number;
        skippedCount: number;
        skippedReasons: string[];
        cancelledLeaveCount?: number;
      };
    },
    onSuccess: (res, vars) => {
      const actionLabel = vars.shiftCode.trim()
        ? `áp dụng "${vars.shiftCode.trim()}"`
        : 'xóa ca';
      const cancelMsg =
        res.cancelledLeaveCount && res.cancelledLeaveCount > 0
          ? `, tự hủy ${res.cancelledLeaveCount} đơn nghỉ`
          : '';
      toast.success(
        `Đã ${actionLabel} cho ${res.updatedCount} ô${cancelMsg}${res.skippedCount > 0 ? ` (bỏ qua ${res.skippedCount} ô)` : ''}.`
      );
      if (res.skippedReasons?.length) {
        toast.info(res.skippedReasons.slice(0, 2).join(' · '));
      }
      setSelectedCells(new Set());
      setBatchNote('');
      batchAnchorRef.current = null;
      queryClient.invalidateQueries({ queryKey: weeklyQueryKey });
      if (res.cancelledLeaveCount && res.cancelledLeaveCount > 0) {
        void queryClient.invalidateQueries({ queryKey: ['leave-requests'] });
        void queryClient.invalidateQueries({ queryKey: ['leave-requests-badge'] });
        void queryClient.invalidateQueries({ queryKey: ['leave-ledger'] });
        void queryClient.invalidateQueries({ queryKey: ['comp-off-balance'] });
        void queryClient.invalidateQueries({ queryKey: ['hr-notifications'] });
        void queryClient.invalidateQueries({ queryKey: ['hr-notifications-badge'] });
      }
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const handleExportExcel = async () => {
    setExporting(true);
    try {
      const res = await http.get('/excel/export', {
        params: {
          year: 2027,
          week: weekNumber,
          ...(selectedDeptId ? { departmentId: selectedDeptId } : {}),
        },
        responseType: 'blob',
      });
      const blob = new Blob([res.data], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `CA_TONG_TUAN_${String(weekNumber).padStart(2, '0')}_2027.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('Đã xuất file Excel kèm công thức.');
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setExporting(false);
    }
  };

  const days = scheduleData?.week.days ?? [];
  const rawDepartments = scheduleData?.departments ?? [];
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
  const canEdit = scheduleData?.week.canEdit ?? false;
  const isPastWeek = scheduleData?.week.isPastWeek ?? false;

  useEffect(() => {
    if (scheduleData?.autoCopiedFromWeek) {
      const noticeKey = `${weekNumber}-${selectedDeptId}-${scheduleData.autoCopiedFromWeek}`;
      if (lastAutoCopyNoticeRef.current !== noticeKey) {
        lastAutoCopyNoticeRef.current = noticeKey;
        toast.info(
          `Đã tự động sao chép nguyên văn lịch từ Tuần ${String(scheduleData.autoCopiedFromWeek).padStart(2, '0')} sang Tuần ${String(weekNumber).padStart(2, '0')} để chỉnh sửa.`
        );
      }
    }
  }, [scheduleData?.autoCopiedFromWeek, weekNumber, selectedDeptId]);

  const companyTotals = useMemo(() => {
    if (!days.length || !departments.length) return null;
    return computeCompanyTotals(departments, days);
  }, [departments, days]);

  const totalEmployees = useMemo(
    () => departments.reduce((sum, d) => sum + d.employees.length, 0),
    [departments]
  );

  const hasAnyPendingLeaves = useMemo(
    () =>
      departments.some((d) =>
        d.employees.some((e) => e.pendingLeaves && Object.keys(e.pendingLeaves).length > 0)
      ),
    [departments]
  );

  // Tính chỉ số dòng phẳng cho điều hướng bàn phím chuẩn Excel giữa tất cả các hàng đang mở
  const { deptRowOffsets, totalVisibleRows, flatEditableRows } = useMemo(() => {
    const offsets: Record<string, number> = {};
    const flatRows: Array<{ employeeId: string; canEdit: boolean }> = [];
    let cursor = 0;
    for (const dept of departments) {
      offsets[dept.id] = cursor;
      if (!collapsedDepts[dept.id]) {
        for (const emp of dept.employees) {
          flatRows.push({ employeeId: emp.id, canEdit: dept.canEdit });
        }
        cursor += dept.employees.length;
      }
    }
    return { deptRowOffsets: offsets, totalVisibleRows: cursor, flatEditableRows: flatRows };
  }, [departments, collapsedDepts]);

  const toggleBatchCell = (
    employeeId: string,
    workDate: string,
    rowIndex: number,
    colIndex: number,
    shiftKey: boolean
  ) => {
    setSelectedCells((prev) => {
      const next = new Set(prev);
      if (shiftKey && batchAnchorRef.current && days.length > 0) {
        const r1 = Math.min(batchAnchorRef.current.row, rowIndex);
        const r2 = Math.max(batchAnchorRef.current.row, rowIndex);
        const c1 = Math.min(batchAnchorRef.current.col, colIndex);
        const c2 = Math.max(batchAnchorRef.current.col, colIndex);
        for (let r = r1; r <= r2; r++) {
          const rowInfo = flatEditableRows[r];
          if (!rowInfo || !rowInfo.canEdit) continue;
          for (let c = c1; c <= c2; c++) {
            const d = days[c];
            if (!d || !d.inTargetYear) continue;
            next.add(`${rowInfo.employeeId}|${d.date}`);
          }
        }
        return next;
      }
      const key = `${employeeId}|${workDate}`;
      if (next.has(key)) next.delete(key);
      else next.add(key);
      batchAnchorRef.current = { row: rowIndex, col: colIndex };
      return next;
    });
  };

  const toggleBatchRow = (employeeId: string) => {
    const validDates = days.filter((d) => d.inTargetYear).map((d) => d.date);
    setSelectedCells((prev) => {
      const next = new Set(prev);
      const allSelected =
        validDates.length > 0 && validDates.every((dt) => next.has(`${employeeId}|${dt}`));
      for (const dt of validDates) {
        const key = `${employeeId}|${dt}`;
        if (allSelected) next.delete(key);
        else next.add(key);
      }
      return next;
    });
  };

  const toggleBatchDept = (dept: WeeklyDepartmentGroup) => {
    if (!dept.canEdit) return;
    const validDates = days.filter((d) => d.inTargetYear).map((d) => d.date);
    const keys: string[] = [];
    for (const emp of dept.employees) {
      for (const dt of validDates) {
        keys.push(`${emp.id}|${dt}`);
      }
    }
    setSelectedCells((prev) => {
      const next = new Set(prev);
      const allSelected = keys.length > 0 && keys.every((k) => next.has(k));
      for (const k of keys) {
        if (allSelected) next.delete(k);
        else next.add(k);
      }
      return next;
    });
  };

  const toggleBatchDayColumn = (workDate: string) => {
    const keys = flatEditableRows
      .filter((r) => r.canEdit)
      .map((r) => `${r.employeeId}|${workDate}`);
    setSelectedCells((prev) => {
      const next = new Set(prev);
      const allSelected = keys.length > 0 && keys.every((k) => next.has(k));
      for (const k of keys) {
        if (allSelected) next.delete(k);
        else next.add(k);
      }
      return next;
    });
  };

  const applyWeekdayPresetToSelectedEmps = (allowedDays: number[]) => {
    const empIds = new Set<string>();
    selectedCells.forEach((k) => {
      const [empId] = k.split('|');
      if (empId) empIds.add(empId);
    });
    if (empIds.size === 0) return;
    const next = new Set<string>();
    const targetDates = days
      .filter((d) => d.inTargetYear && allowedDays.includes(d.dayOfWeek))
      .map((d) => d.date);
    empIds.forEach((empId) => {
      targetDates.forEach((dt) => next.add(`${empId}|${dt}`));
    });
    setSelectedCells(next);
  };

  const handleApplyBatch = (clear = false) => {
    if (selectedCells.size === 0) return;
    const items = Array.from(selectedCells).map((k) => {
      const [employeeId, workDate] = k.split('|');
      return { employeeId, workDate };
    });
    const code = clear ? '' : batchShiftCode.trim();
    if (!clear && !code) {
      toast.error('Vui lòng nhập hoặc chọn mã ca cần áp dụng.');
      return;
    }
    if (!clear && code.toUpperCase() === 'NBG') {
      toast.error(
        'Mã nghỉ bù giờ (NBG) không hỗ trợ sửa hàng loạt vì cần nhập số giờ nghỉ bù riêng cho từng nhân sự.'
      );
      return;
    }
    batchCellsMutation.mutate({
      items,
      shiftCode: code,
      ...(batchNote.trim() ? { cellNote: batchNote.trim() } : {}),
    });
  };

  const batchShiftSuggestions = useMemo(() => {
    const codes = new Set<string>(['HC', 'A', 'B', 'C', 'NT', '1/2HC', 'NP', '1/2P', 'NL', 'NBL', 'NKL']);
    departments.forEach((d) => {
      d.shiftRules.forEach((r) => {
        if ((r.category === 'WORK' || isWeeklyOffCodeClient(r.shiftCode)) && r.shiftCode.toUpperCase() !== 'NBG') {
          codes.add(r.shiftCode);
        }
      });
    });
    return Array.from(codes).slice(0, 22);
  }, [departments]);

  const activeMobileFilterCount =
    (selectedDeptId ? 1 : 0) + (empTypeFilter ? 1 : 0) + (search.trim() ? 1 : 0);

  const handleNavigateCell = (fromRow: number, fromCol: number, dRow: number, dCol: number) => {
    let nextRow = fromRow + dRow;
    let nextCol = fromCol + dCol;

    if (nextCol >= 7) {
      nextCol = 0;
      nextRow += 1;
    } else if (nextCol < 0) {
      nextCol = 6;
      nextRow -= 1;
    }

    if (nextRow < 0 || nextRow >= totalVisibleRows) return;
    const el = document.querySelector<HTMLButtonElement>(
      `[data-cell-coord="${nextRow}-${nextCol}"]`
    );
    el?.focus();
  };

  return (
    <div className="flex h-full flex-col overflow-x-hidden overflow-y-hidden bg-white print:overflow-visible print:h-auto">
      {/* Mobile Compact 1-Row Header */}
      <header className="flex h-12 items-center justify-between gap-2 border-b border-zinc-200 bg-white px-3 shrink-0 md:hidden print:hidden">
        <div className="flex items-center rounded-lg border border-zinc-200 bg-white">
          <button
            type="button"
            disabled={weekNumber <= 1}
            onClick={() => setWeekNumber((w) => Math.max(1, w - 1))}
            className="flex h-9 w-8 items-center justify-center border-r border-zinc-200 text-zinc-600 disabled:opacity-40"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <select
            value={weekNumber}
            onChange={(e) => setWeekNumber(Number(e.target.value))}
            className="h-9 max-w-[140px] bg-white px-1.5 text-xs font-bold text-zinc-950 focus:outline-none tabular-nums"
          >
            {(weeksData?.weeks ?? []).map((w) => (
              <option key={w.weekNumber} value={w.weekNumber}>
                T{String(w.weekNumber).padStart(2, '0')} ({formatDateDM(w.startDate)}→{formatDateDM(w.endDate)})
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={weekNumber >= 53}
            onClick={() => setWeekNumber((w) => Math.min(53, w + 1))}
            className="flex h-9 w-8 items-center justify-center border-l border-zinc-200 text-zinc-600 disabled:opacity-40"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {!canEdit && (
            <span className="inline-flex h-8 items-center gap-1 rounded-md bg-amber-100 px-2 text-[10px] font-bold text-amber-900">
              <Lock className="h-3 w-3" />
              Khóa
            </span>
          )}
          <MobileFilterSheet
            title="Lọc & Thao tác lịch tuần"
            activeCount={activeMobileFilterCount}
            onReset={() => {
              setSelectedDeptId('');
              setEmpTypeFilter('');
              setSearch('');
            }}
          >
            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-700">Tìm nhân sự</label>
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tên, mã NV, số caddie..."
                className="h-10 text-xs"
              />
            </div>
            {canPickDept && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-zinc-700">Bộ phận</label>
                <Select
                  value={selectedDeptId}
                  onChange={(e) => setSelectedDeptId(e.target.value)}
                  className="h-10 w-full text-xs"
                >
                  <option value="">
                    {isAdminOrHR
                      ? `Tất cả bộ phận (${allDepartments?.length ?? 0})`
                      : `Bộ phận của tôi & được xem (${allDepartments?.length ?? 0})`}
                  </option>
                  {(allDepartments ?? []).map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code} — {d.name}{d.isReadOnly ? ' (Chỉ xem)' : ''}
                    </option>
                  ))}
                </Select>
              </div>
            )}
            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-700">Loại hình</label>
              <Select
                value={empTypeFilter}
                onChange={(e) => setEmpTypeFilter(e.target.value)}
                className="h-10 w-full text-xs"
              >
                <option value="">Mọi loại hình</option>
                <option value="FULL_TIME">Full-time</option>
                <option value="PART_TIME">Part-time</option>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-2 pt-2">
              <Button
                variant={viewMode === 'detailed' ? 'primary' : 'outline'}
                size="sm"
                className="h-9"
                onClick={() => setViewMode('detailed')}
              >
                Chi tiết ca
              </Button>
              <Button
                variant={viewMode === 'kitchen' ? 'primary' : 'outline'}
                size="sm"
                className="h-9"
                onClick={() => setViewMode('kitchen')}
              >
                Báo bếp
              </Button>
            </div>
            <div className="flex flex-wrap gap-2 border-t border-zinc-100 pt-3">
              <Button variant="outline" size="sm" onClick={() => setWeekNumber(weeksData?.activeWeekNumber ?? activeWeekNumber)}>
                Tuần hiện tại
              </Button>
              <Button variant="outline" size="sm" onClick={() => setLegendOpen(true)}>
                <BookOpen className="h-3.5 w-3.5" /> Ký hiệu
              </Button>
              <Button variant="outline" size="sm" onClick={() => setAuditOpen(true)}>
                <History className="h-3.5 w-3.5" /> Lịch sử
              </Button>
              {canExcelIo && (
                <Button size="sm" disabled={exporting} onClick={handleExportExcel}>
                  <Download className="h-3.5 w-3.5" /> Xuất Excel
                </Button>
              )}
            </div>
          </MobileFilterSheet>
        </div>
      </header>

      {/* Desktop Top Toolbar */}
      <header className="hidden md:flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 bg-white px-4 py-2.5 shrink-0 print:hidden">
        <div className="flex flex-wrap items-center gap-2">
          {/* Week Navigator */}
          <div className="flex items-center rounded-md border border-zinc-200 bg-white">
            <button
              type="button"
              disabled={weekNumber <= 1}
              onClick={() => setWeekNumber((w) => Math.max(1, w - 1))}
              className="flex h-8 w-7 items-center justify-center border-r border-zinc-200 text-zinc-600 hover:bg-zinc-50 disabled:opacity-40 cursor-pointer"
              title="Tuần trước"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <select
              value={weekNumber}
              onChange={(e) => setWeekNumber(Number(e.target.value))}
              className="h-8 bg-white px-2 text-xs font-medium text-zinc-950 focus:outline-none tabular-nums"
            >
              {(weeksData?.weeks ?? []).map((w) => (
                <option key={w.weekNumber} value={w.weekNumber}>
                  {w.label}
                  {w.isCurrentWeek ? ' · Hiện tại' : w.isPastWeek ? ' · Đã qua' : ''}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={weekNumber >= 53}
              onClick={() => setWeekNumber((w) => Math.min(53, w + 1))}
              className="flex h-8 w-7 items-center justify-center border-l border-zinc-200 text-zinc-600 hover:bg-zinc-50 disabled:opacity-40 cursor-pointer"
              title="Tuần sau"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={() => setWeekNumber(weeksData?.activeWeekNumber ?? activeWeekNumber)}
          >
            Tuần hiện tại
          </Button>

          {/* Lock status badge */}
          {!canEdit && (
            <span title="Lịch tuần tự động khóa từ 00:00 Thứ 3 tuần sau. Chỉ Phòng HCNS / Admin được chỉnh sửa.">
              <Badge tone="warning" className="gap-1 py-1">
                <Lock className="h-3 w-3" />
                <span>Đã khóa từ T3 tuần sau (Chỉ xem)</span>
              </Badge>
            </span>
          )}
          {isPastWeek && canEdit && !canEditAllDepts && (
            <Badge tone="info" className="py-1">
              Admin/HCNS đang mở khóa tạm thời
            </Badge>
          )}
          {isPastWeek && canEdit && canEditAllDepts && (
            <Badge tone="info" className="py-1">
              Tuần đã qua · Quyền chỉnh sửa {user?.role === 'ADMIN' ? 'Admin' : 'Phòng HCNS'}
            </Badge>
          )}

          {/* Department filter */}
          {canPickDept ? (
            <Select
              value={selectedDeptId}
              onChange={(e) => setSelectedDeptId(e.target.value)}
              className="h-8 w-52 text-xs"
            >
              <option value="">
                {isAdminOrHR
                  ? `Tất cả bộ phận (${allDepartments?.length ?? 12})`
                  : `Bộ phận của tôi & được xem (${allDepartments?.length ?? 0})`}
              </option>
              {(allDepartments ?? []).map((d) => (
                <option key={d.id} value={d.id}>
                  {d.code} — {d.name}{d.isReadOnly ? ' (Chỉ xem)' : ''}
                </option>
              ))}
            </Select>
          ) : (
            <Badge tone="neutral" className="h-8 px-2.5 text-xs">
              {user?.department?.code} · {user?.department?.name}
            </Badge>
          )}

          {/* Search & Employment type */}
          <Select
            value={empTypeFilter}
            onChange={(e) => setEmpTypeFilter(e.target.value)}
            className="h-8 w-32 text-xs"
          >
            <option value="">Mọi loại hình</option>
            <option value="FULL_TIME">Full-time</option>
            <option value="PART_TIME">Part-time</option>
          </Select>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-400" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm nhân sự..."
              className="h-8 w-44 pl-8 text-xs"
            />
          </div>
        </div>

        {/* Action buttons */}
        <div className="flex flex-wrap items-center gap-1.5">
          {/* View Mode Switcher */}
          <div className="inline-flex rounded-md border border-zinc-200 bg-zinc-50 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setViewMode('detailed')}
              className={cn(
                'rounded px-2 py-1 font-medium transition-colors cursor-pointer',
                viewMode === 'detailed'
                  ? 'bg-white text-zinc-950 shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-950'
              )}
            >
              Chi tiết ca
            </button>
            <button
              type="button"
              onClick={() => setViewMode('kitchen')}
              className={cn(
                'rounded px-2 py-1 font-medium transition-colors cursor-pointer',
                viewMode === 'kitchen'
                  ? 'bg-white text-zinc-950 shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-950'
              )}
            >
              Báo bếp &amp; Quân số
            </button>
          </div>

          <Button variant="ghost" size="sm" onClick={() => setLegendOpen(true)}>
            <BookOpen className="h-3.5 w-3.5" />
            <span>Ký hiệu</span>
          </Button>

          <Button variant="ghost" size="sm" onClick={() => setAuditOpen(true)}>
            <History className="h-3.5 w-3.5" />
            <span>Lịch sử sửa</span>
          </Button>

          {canLockUnlock && (
            <Button variant="outline" size="sm" onClick={() => setLockModalOpen(true)}>
              <ShieldAlert className="h-3.5 w-3.5" />
              <span>Chốt / Mở tuần</span>
            </Button>
          )}

          {canEdit && viewMode === 'detailed' && (
            <>
              <Button
                variant={batchMode ? 'primary' : 'outline'}
                size="sm"
                className={cn(batchMode && 'bg-indigo-600 hover:bg-indigo-700 text-white')}
                onClick={() => setBatchMode((b) => !b)}
                title="Chọn nhiều ô hoặc cả nhân sự (hỗ trợ Shift+Click) để áp dụng 1 mã ca nhanh"
              >
                <CheckSquare className="h-3.5 w-3.5" />
                <span>{batchMode ? 'Thoát sửa loạt' : 'Sửa hàng loạt'}</span>
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={bulkMutation.isPending || weekNumber <= 1}
                onClick={() => bulkMutation.mutate('COPY_PREVIOUS_WEEK')}
                title="Sao chép lịch từ tuần liền trước vào các ô đang trống"
              >
                <Copy className="h-3.5 w-3.5" />
                <span>Copy tuần trước</span>
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={bulkMutation.isPending}
                onClick={() => bulkMutation.mutate('FILL_DEFAULT_HC')}
                title="Điền mặc định HC (Thứ 2 - Thứ 7) & NT (Chủ Nhật) cho các ô trống"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Điền chuẩn HC</span>
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="text-zinc-600 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                disabled={bulkMutation.isPending}
                onClick={() => {
                  const scopeLabel = selectedDeptId
                    ? allDepartments?.find((d) => d.id === selectedDeptId)?.code ?? 'bộ phận đang chọn'
                    : isAdminOrHR
                      ? 'TẤT CẢ các bộ phận'
                      : user?.department?.code ?? 'bộ phận của bạn';
                  if (
                    window.confirm(
                      `Xác nhận xóa trắng toàn bộ ô ca trong Tuần ${String(weekNumber).padStart(2, '0')} của ${scopeLabel}?`
                    )
                  ) {
                    bulkMutation.mutate('CLEAR_WEEK');
                  }
                }}
                title="Xóa trắng toàn bộ ô lịch của tuần đang hiển thị"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Xóa tuần</span>
              </Button>
            </>
          )}

          {canExcelIo && canEditAllDepts && (
            <Button variant="outline" size="sm" onClick={() => setImportOpen(true)}>
              <Upload className="h-3.5 w-3.5" />
              <span>Import Excel</span>
            </Button>
          )}

          {canExcelIo && (
            <Button size="sm" disabled={exporting} onClick={handleExportExcel}>
              <Download className="h-3.5 w-3.5" />
              <span>{exporting ? 'Đang xuất...' : 'Xuất Excel'}</span>
            </Button>
          )}
        </div>
      </header>

      {/* Subtle colorful status strip (desktop only; mobile keeps full height for data) */}
      <div className="hidden md:flex flex-wrap items-center justify-between gap-2 border-b border-emerald-200/70 bg-gradient-to-r from-emerald-50/70 via-teal-50/40 to-sky-50/60 px-4 py-1.5 text-[11px] text-slate-600 shrink-0 print:hidden">
        <div>
          Hiển thị <strong className="text-emerald-900 tabular-nums">{totalEmployees}</strong> nhân sự ·{' '}
          <strong className="text-emerald-900 tabular-nums">{departments.length}</strong> bộ phận
          {scheduleData?.serverToday && (
            <span className="ml-2 text-slate-500 tabular-nums">
              (Ngày hệ thống: {scheduleData.serverToday})
            </span>
          )}
          {batchMode && (
            <span className="ml-2 font-semibold text-indigo-700">
              · Chế độ Sửa hàng loạt: Click chọn nhiều ô hoặc giữ Shift+Click chọn cả vùng
            </span>
          )}
          {!batchMode && viewMode === 'detailed' && canEdit && (
            <span className="ml-2 hidden xl:inline text-slate-400">
              · Khóa tự động từ Thứ 3 tuần sau (chỉ HCNS sửa được)
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {hasAnyPendingLeaves && (
            <span className="inline-flex items-center gap-1 font-medium text-amber-800">
              <span className="inline-block h-2.5 w-2.5 rounded-xs border-2 border-amber-500 bg-amber-100 shadow-[0_0_6px_rgba(245,158,11,0.85)]" /> Chờ duyệt (cũ)
            </span>
          )}
          <span className="inline-flex items-center gap-1 font-medium text-emerald-800">
            <span className="inline-block h-2.5 w-2.5 rounded-xs bg-emerald-600" /> Đã duyệt ✓
          </span>
          <span className="inline-flex items-center gap-1 font-medium text-emerald-800">
            <span className="inline-block h-2 w-2 rounded-xs bg-emerald-400" /> Ca sáng A
          </span>
          <span className="inline-flex items-center gap-1 font-medium text-sky-800">
            <span className="inline-block h-2 w-2 rounded-xs bg-sky-400" /> Ca chiều B
          </span>
          <span className="inline-flex items-center gap-1 font-medium text-yellow-950">
            <span className="inline-block rounded bg-yellow-300 px-1 text-[10px] font-bold text-yellow-950">
              C
            </span>
            Ca đêm
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Tính bữa trưa
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-sky-500" /> Tính bữa tối
          </span>
        </div>
      </div>

      {/* Main Content Area: Detailed Grid OR Compact Kitchen/Headcount View */}
      {isLoading ? (
        <div className="flex h-64 items-center justify-center text-xs text-zinc-500">
          Đang tải bảng lịch tuần {weekNumber}/2027...
        </div>
      ) : departments.length === 0 ? (
        <div className="flex h-64 items-center justify-center text-xs text-zinc-500">
          Không có dữ liệu bộ phận hoặc nhân sự phù hợp.
        </div>
      ) : viewMode === 'kitchen' && scheduleData ? (
        <KitchenSummaryView
          week={scheduleData.week}
          departments={departments}
          days={days}
        />
      ) : (
        <>
          {/* Mobile compact day-card view (shown on < md unless user explicitly switches to full grid) */}
          {!forceFullGridMobile && (
            <div className="flex flex-1 flex-col overflow-hidden md:hidden">
              <MobileScheduleDayView
                days={days}
                departments={departments}
                serverToday={scheduleData?.serverToday}
                onSwitchToFullGrid={() => setForceFullGridMobile(true)}
              />
            </div>
          )}

          <div
            className={cn(
              'flex-1 overflow-auto pb-20 md:pb-0',
              !forceFullGridMobile ? 'hidden md:block' : 'block'
            )}
          >
            {forceFullGridMobile && (
              <div className="flex items-center justify-between border-b border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] text-amber-900 md:hidden">
                <span>Đang xem bảng Excel đầy đủ (vuốt ngang để xem các cột).</span>
                <button
                  type="button"
                  onClick={() => setForceFullGridMobile(false)}
                  className="font-semibold underline cursor-pointer"
                >
                  Về chế độ gọn
                </button>
              </div>
            )}
            <table className="w-full border-collapse text-[13px]">
            <thead className="sticky top-0 z-20 bg-gradient-to-r from-emerald-50 via-teal-50/70 to-sky-50">
              <tr className="border-b border-emerald-200/80">
                <th className="sticky left-0 z-30 w-10 border-r border-zinc-200 bg-emerald-50 px-2 py-2 text-center text-[11px] font-semibold text-emerald-900">
                  #
                </th>
                <th className="sticky left-10 z-30 min-w-[185px] border-r border-zinc-200 bg-emerald-50 px-2.5 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-emerald-950">
                  Họ và tên
                </th>
                <th className="min-w-[110px] border-r border-zinc-200 px-2 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-700">
                  Bộ phận
                </th>
                <th className="min-w-[165px] border-r border-zinc-200 px-2 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-700">
                  Chức vụ
                </th>
                {days.map((d) => {
                  const dayHolidays = holidayMapByDate.get(d.date) ?? [];
                  const isHoliday = dayHolidays.length > 0;
                  const holidayTooltip = dayHolidays
                    .map((h) =>
                      h.isCompanyWide
                        ? `${h.title} (Toàn công ty)`
                        : `${h.title} (${h.departments.map((dep) => dep.code).join(', ')})`
                    )
                    .join(' · ');
                  return (
                    <th
                      key={d.date}
                      onClick={batchMode ? () => toggleBatchDayColumn(d.date) : undefined}
                      title={
                        batchMode
                          ? `Bấm để chọn/bỏ chọn cả cột ${d.dayLabel} (${d.shortDate})`
                          : isHoliday
                            ? holidayTooltip
                            : undefined
                      }
                      className={cn(
                        'min-w-[88px] border-r border-zinc-200 px-1.5 py-1.5 text-center',
                        batchMode && 'cursor-pointer hover:bg-indigo-100/70 select-none',
                        !d.inTargetYear && 'bg-zinc-100/70 text-zinc-400',
                        d.dayOfWeek === 7 && d.inTargetYear && !isHoliday && 'bg-rose-100/70 text-rose-900',
                        isHoliday && 'bg-rose-100 text-rose-900'
                      )}
                    >
                      <div
                        className={cn(
                          'flex items-center justify-center gap-1 text-[11px] font-semibold',
                          isHoliday || (d.dayOfWeek === 7 && d.inTargetYear)
                            ? 'text-rose-800'
                            : 'text-slate-800'
                        )}
                      >
                        <span>{d.dayLabel}</span>
                        {isHoliday && (
                          <span className="rounded bg-rose-600 px-1 py-0.2 text-[9px] font-bold uppercase text-white">
                            Lễ
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-normal text-slate-500 tabular-nums">
                        {d.shortDate}
                      </div>
                      {isHoliday && (
                        <div className="mx-auto mt-0.5 max-w-[82px] truncate text-[9px] font-semibold text-rose-700">
                          {dayHolidays[0].title}
                        </div>
                      )}
                    </th>
                  );
                })}
                <th className="min-w-[60px] border-r border-zinc-200 bg-emerald-100/75 px-2 py-2 text-center text-[11px] font-semibold text-emerald-950">
                  Công
                </th>
                <th className="min-w-[104px] border-r border-zinc-200 bg-orange-100/75 px-2 py-2 text-center text-[11px] font-semibold text-orange-950">
                  Nghỉ
                </th>
                <th className="min-w-[64px] border-r border-zinc-200 px-1.5 py-2 text-center text-[11px] font-semibold text-zinc-700">
                  NB
                </th>
                <th className="min-w-[64px] border-r border-zinc-200 px-1.5 py-2 text-center text-[11px] font-semibold text-zinc-700">
                  NP
                </th>
                <th className="min-w-[140px] px-2 py-2 text-left text-[11px] font-semibold text-zinc-700">
                  Ghi chú
                </th>
              </tr>
            </thead>

            <tbody>
              {departments.map((dept) => (
                <DepartmentSection
                  key={dept.id}
                  dept={dept}
                  isAdmin={canEditAllDepts}
                  weekNumber={weekNumber}
                  rowStartOffset={deptRowOffsets[dept.id] ?? 0}
                  days={days}
                  canEdit={dept.canEdit}
                  batchMode={batchMode}
                  selectedCells={selectedCells}
                  onToggleBatchCell={toggleBatchCell}
                  onToggleBatchRow={toggleBatchRow}
                  onToggleBatchDept={() => toggleBatchDept(dept)}
                  collapsed={Boolean(collapsedDepts[dept.id])}
                  onToggleCollapse={() =>
                    setCollapsedDepts((prev) => ({ ...prev, [dept.id]: !prev[dept.id] }))
                  }
                  onNavigateCell={handleNavigateCell}
                  onSaveCell={(employeeId, workDate, payload) => {
                    const emp = dept.employees.find((e) => e.id === employeeId);
                    const trimmed = payload.shiftCode.trim();
                    const existingCode = emp?.days[workDate]?.shiftCode?.trim() ?? '';
                    const isNoteOnlySameShift =
                      Boolean(trimmed) &&
                      trimmed.toUpperCase() === existingCode.toUpperCase() &&
                      payload.cellNote !== undefined;

                    if (!isNoteOnlySameShift) {
                      // Luật 1: Tối đa 1.0 ngày Nghỉ tuần (NT = 1, 1/2 NT = 0.5) mỗi tuần
                      const incomingNtWeight = getWeeklyOffWeightClient(trimmed);
                      if (emp && incomingNtWeight > 0) {
                        let existingNtWeight = 0;
                        let firstNtDate: string | null = null;
                        for (const [dt, entry] of Object.entries(emp.days)) {
                          if (dt === workDate) continue;
                          const w = getWeeklyOffWeightClient(entry.shiftCode);
                          if (w > 0) {
                            existingNtWeight += w;
                            if (!firstNtDate) firstNtDate = dt;
                          }
                        }
                        if (existingNtWeight + incomingNtWeight > 1.0) {
                          toast.error(
                            `Mỗi tuần chỉ được tối đa 1 ngày Nghỉ tuần (NT = 1, 1/2 NT = 0.5). ${emp.fullName} đã có nghỉ tuần vào ngày ${firstNtDate}.`
                          );
                          return;
                        }
                      }

                      // Luật 2: Các mã nghỉ khác mở popup ghi nhận nhanh (duyệt ngay lập tức, NBG chọn giờ/buổi)
                      if (trimmed && requiresLeaveApprovalClient(trimmed)) {
                        const dayMeta = days.find((d) => d.date === workDate);
                        setLeaveTarget({
                          employeeId,
                          employeeCode: emp?.employeeCode ?? '',
                          employeeName: emp?.fullName ?? '',
                          departmentCode: dept.code,
                          workDate,
                          dayLabel: dayMeta ? `${dayMeta.dayLabel} (${dayMeta.shortDate})` : workDate,
                          shiftCode: trimmed,
                          previousShiftCode: emp?.days[workDate]?.shiftCode,
                        });
                        return;
                      }
                    }

                    cellMutation.mutate({
                      departmentId: dept.id,
                      employeeId,
                      workDate,
                      shiftCode: payload.shiftCode,
                      manualMealOverride: payload.manualMealOverride,
                      ...(payload.cellNote !== undefined ? { cellNote: payload.cellNote } : {}),
                    });
                  }}
                  onSaveMeta={(employeeId, patch) =>
                    metaMutation.mutate({ employeeId, ...patch })
                  }
                  onRowFill={(employeeId, mode, workShiftCode) =>
                    rowFillMutation.mutate({
                      departmentId: dept.id,
                      employeeId,
                      mode,
                      workShiftCode,
                    })
                  }
                />
              ))}
            </tbody>

            {/* Sticky Grand Total Footer for Admin viewing multiple departments */}
            {companyTotals && departments.length > 1 && (
              <tfoot className="sticky bottom-0 z-20 border-t-2 border-zinc-300 bg-zinc-100 shadow-[0_-1px_0_#d4d4d8]">
                <tr className="border-b border-zinc-200 bg-zinc-100 font-semibold text-zinc-950">
                  <td
                    colSpan={4}
                    className="sticky left-0 z-30 border-r border-zinc-200 bg-zinc-100 px-3 py-1.5 text-xs uppercase tracking-wide"
                  >
                    TỔNG TOÀN CÔNG TY — ĐI LÀM
                  </td>
                  {companyTotals.work.map((val, idx) => (
                    <td
                      key={idx}
                      className="border-r border-zinc-200 px-2 py-1.5 text-center text-xs tabular-nums"
                    >
                      {val}
                    </td>
                  ))}
                  <td className="border-r border-zinc-200 px-2 py-1.5 text-center text-xs tabular-nums">
                    {companyTotals.weekWorkTotal}
                  </td>
                  <td className="border-r border-zinc-200 px-2 py-1.5 text-center text-xs tabular-nums">
                    {Number.isInteger(companyTotals.weekOffTotal)
                      ? companyTotals.weekOffTotal
                      : companyTotals.weekOffTotal.toFixed(1)}
                  </td>
                  <td colSpan={3} className="px-2 py-1.5 text-[11px] font-normal text-zinc-500">
                    Tổng quân số đi làm &amp; ngày nghỉ
                  </td>
                </tr>
                <tr className="border-b border-zinc-200 bg-emerald-50/80 font-semibold text-emerald-900">
                  <td
                    colSpan={4}
                    className="sticky left-0 z-30 border-r border-zinc-200 bg-emerald-50 px-3 py-1.5 text-xs uppercase tracking-wide"
                  >
                    TỔNG TOÀN CÔNG TY — BỮA TRƯA
                  </td>
                  {companyTotals.lunch.map((val, idx) => (
                    <td
                      key={idx}
                      className="border-r border-zinc-200 px-2 py-1.5 text-center text-xs tabular-nums"
                    >
                      {val}
                    </td>
                  ))}
                  <td className="border-r border-zinc-200 px-2 py-1.5 text-center text-xs tabular-nums">
                    {companyTotals.weekLunchTotal}
                  </td>
                  <td colSpan={4} className="px-2 py-1.5 text-[11px] font-normal text-emerald-700">
                    Tổng suất cơm trưa
                  </td>
                </tr>
                <tr className="bg-blue-50/80 font-semibold text-blue-900">
                  <td
                    colSpan={4}
                    className="sticky left-0 z-30 border-r border-zinc-200 bg-blue-50 px-3 py-1.5 text-xs uppercase tracking-wide"
                  >
                    TỔNG TOÀN CÔNG TY — BỮA TỐI
                  </td>
                  {companyTotals.dinner.map((val, idx) => (
                    <td
                      key={idx}
                      className="border-r border-zinc-200 px-2 py-1.5 text-center text-xs tabular-nums"
                    >
                      {val}
                    </td>
                  ))}
                  <td className="border-r border-zinc-200 px-2 py-1.5 text-center text-xs tabular-nums">
                    {companyTotals.weekDinnerTotal}
                  </td>
                  <td colSpan={4} className="px-2 py-1.5 text-[11px] font-normal text-blue-700">
                    Tổng suất cơm tối
                  </td>
                </tr>
              </tfoot>
            )}
            </table>
          </div>
        </>
      )}

      {/* Legend Modal */}
      <Modal
        open={legendOpen}
        onClose={() => setLegendOpen(false)}
        title="Bảng Ký Hiệu Ca Làm Việc & Nghỉ"
        description="Áp dụng chuẩn theo mẫu LỊCH CHIA CA TỔNG của Công ty CP Khu nghỉ dưỡng và Sân golf Đầm Vạc."
      >
        <div className="divide-y divide-zinc-100 text-xs">
          {COMPANY_SHIFT_LEGEND.map((item) => (
            <div key={item.code} className="flex items-center justify-between gap-3 py-2">
              <span
                className={cn(
                  'inline-flex items-center rounded border border-zinc-200 px-2 py-0.5 font-mono text-[11px] font-semibold',
                  getShiftCellTone(item.toneCode)
                )}
              >
                {item.code}
              </span>
              <span className="text-zinc-600 text-right">{item.desc}</span>
            </div>
          ))}
        </div>
      </Modal>

      {/* Import Modal */}
      {canExcelIo && canEditAllDepts && (
        <ExcelImportModal
          open={importOpen}
          onClose={() => setImportOpen(false)}
          year={2027}
          weekNumber={weekNumber}
          weekLabel={scheduleData?.week.label ?? `Tuần ${weekNumber}/2027`}
          onSuccess={() => queryClient.invalidateQueries({ queryKey: weeklyQueryKey })}
        />
      )}

      {/* Audit Log Drawer */}
      <AuditLogDrawer
        open={auditOpen}
        onClose={() => setAuditOpen(false)}
        year={2027}
        weekNumber={weekNumber}
        departmentId={selectedDeptId || undefined}
      />

      {/* Week Lock Override Modal */}
      {canLockUnlock && (
        <WeekLockModal
          open={lockModalOpen}
          onClose={() => setLockModalOpen(false)}
          year={2027}
          weekNumber={weekNumber}
          weekLabel={scheduleData?.week.label ?? `Tuần ${weekNumber}/2027`}
          onUpdated={() => queryClient.invalidateQueries({ queryKey: weeklyQueryKey })}
        />
      )}

      {/* Floating Batch Action Bar */}
      {batchMode && (
        <div className="fixed inset-x-0 bottom-14 md:bottom-4 z-40 mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-300 bg-indigo-950/95 px-4 py-2.5 text-white shadow-2xl backdrop-blur-sm">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-bold">
              <CheckSquare className="h-4 w-4 text-indigo-300" />
              Đã chọn {selectedCells.size} ô
            </span>
            {selectedCells.size > 0 && (
              <div className="hidden sm:flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => applyWeekdayPresetToSelectedEmps([1, 2, 3, 4, 5])}
                  className="rounded border border-indigo-600 bg-indigo-900 px-2 py-0.5 text-[10px] hover:bg-indigo-800 cursor-pointer"
                >
                  T2–T6
                </button>
                <button
                  type="button"
                  onClick={() => applyWeekdayPresetToSelectedEmps([1, 2, 3, 4, 5, 6])}
                  className="rounded border border-indigo-600 bg-indigo-900 px-2 py-0.5 text-[10px] hover:bg-indigo-800 cursor-pointer"
                >
                  T2–T7
                </button>
                <button
                  type="button"
                  onClick={() => applyWeekdayPresetToSelectedEmps([1, 2, 3, 4, 5, 6, 7])}
                  className="rounded border border-indigo-600 bg-indigo-900 px-2 py-0.5 text-[10px] hover:bg-indigo-800 cursor-pointer"
                >
                  Cả tuần
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              list="batch-shift-codes"
              value={batchShiftCode}
              onChange={(e) => setBatchShiftCode(e.target.value)}
              placeholder="Mã ca (HC, A, NT...)"
              className="h-8 w-28 rounded-md border border-indigo-400 bg-white px-2 text-xs font-semibold text-zinc-950 focus:outline-none"
            />
            <datalist id="batch-shift-codes">
              {batchShiftSuggestions.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
            <input
              value={batchNote}
              onChange={(e) => setBatchNote(e.target.value)}
              placeholder="Ghi chú (tùy chọn)"
              className="hidden sm:block h-8 w-36 rounded-md border border-indigo-400 bg-white px-2 text-xs text-zinc-950 focus:outline-none"
            />
            <Button
              size="sm"
              className="h-8 bg-emerald-500 text-white hover:bg-emerald-600"
              disabled={selectedCells.size === 0 || batchCellsMutation.isPending}
              onClick={() => handleApplyBatch(false)}
            >
              {batchCellsMutation.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : null}
              <span>Áp dụng ({selectedCells.size})</span>
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-8 border-rose-400 bg-rose-500/20 text-rose-100 hover:bg-rose-600 hover:text-white"
              disabled={selectedCells.size === 0 || batchCellsMutation.isPending}
              onClick={() => handleApplyBatch(true)}
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Xóa ca</span>
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-8 text-indigo-200 hover:bg-indigo-800 hover:text-white"
              onClick={() => {
                setSelectedCells(new Set());
                setBatchMode(false);
              }}
            >
              <X className="h-3.5 w-3.5" />
              <span>Đóng</span>
            </Button>
          </div>
        </div>
      )}

      {/* Popup ghi nhận lịch nghỉ nhanh (Tự động duyệt ngay · Optimistic UI 0ms!) */}
      <LeaveReasonModal
        target={leaveTarget}
        onClose={() => setLeaveTarget(null)}
        onSubmitted={() => queryClient.invalidateQueries({ queryKey: weeklyQueryKey })}
        onOptimisticApproved={(snap, approved) => {
          leaveOptimisticSnapshotRef.current =
            queryClient.getQueryData<WeeklyScheduleResponse>(weeklyQueryKey);
          queryClient.setQueryData<WeeklyScheduleResponse>(weeklyQueryKey, (prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              departments: prev.departments.map((dept) => ({
                ...dept,
                employees: dept.employees.map((emp) => {
                  if (emp.id !== snap.employeeId) return emp;
                  const nextPending = emp.pendingLeaves ? { ...emp.pendingLeaves } : undefined;
                  if (nextPending) delete nextPending[snap.workDate];
                  const nbgNote =
                    approved.compOffHours != null
                      ? `NBG ${approved.compOffHours}h (${
                          approved.compOffSession === 'MORNING'
                            ? 'Buổi sáng'
                            : approved.compOffSession === 'AFTERNOON'
                              ? 'Buổi chiều'
                              : 'Cả ngày'
                        }) — ${approved.reason}`
                      : approved.reason;
                  const evaluatedEntry = evaluateShiftClient({
                    departmentCode: dept.code,
                    rawShiftCode: snap.shiftCode,
                    shiftRules: dept.shiftRules,
                    includeInLunch: emp.includeInLunch,
                    includeInDinner: emp.includeInDinner,
                    cellNote: nbgNote.slice(0, 255),
                  });
                  return {
                    ...emp,
                    days: {
                      ...emp.days,
                      [snap.workDate]: evaluatedEntry,
                    },
                    pendingLeaves: nextPending,
                    approvedLeaves: {
                      ...(emp.approvedLeaves ?? {}),
                      [snap.workDate]: approved,
                    },
                  };
                }),
              })),
            };
          });
        }}
        onOptimisticConfirm={(snap, createdId, scheduleEntry) => {
          leaveOptimisticSnapshotRef.current = undefined;
          queryClient.setQueryData<WeeklyScheduleResponse>(weeklyQueryKey, (prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              departments: prev.departments.map((dept) => ({
                ...dept,
                employees: dept.employees.map((emp) => {
                  if (emp.id !== snap.employeeId) return emp;
                  const cur = emp.approvedLeaves?.[snap.workDate];
                  return {
                    ...emp,
                    days: scheduleEntry
                      ? { ...emp.days, [snap.workDate]: scheduleEntry }
                      : emp.days,
                    approvedLeaves: cur
                      ? {
                          ...(emp.approvedLeaves ?? {}),
                          [snap.workDate]: { ...cur, id: createdId },
                        }
                      : emp.approvedLeaves,
                  };
                }),
              })),
            };
          });
        }}
        onOptimisticRollback={() => {
          const snapshot = leaveOptimisticSnapshotRef.current;
          leaveOptimisticSnapshotRef.current = undefined;
          if (snapshot) {
            queryClient.setQueryData<WeeklyScheduleResponse>(weeklyQueryKey, snapshot);
          } else {
            void queryClient.invalidateQueries({ queryKey: weeklyQueryKey });
          }
        }}
      />
    </div>
  );
}

function DepartmentSection({
  dept,
  isAdmin,
  weekNumber,
  rowStartOffset,
  days,
  canEdit,
  batchMode,
  selectedCells,
  onToggleBatchCell,
  onToggleBatchRow,
  onToggleBatchDept,
  collapsed,
  onToggleCollapse,
  onNavigateCell,
  onSaveCell,
  onSaveMeta,
  onRowFill,
}: {
  dept: WeeklyDepartmentGroup;
  isAdmin: boolean;
  weekNumber: number;
  rowStartOffset: number;
  days: WeeklyScheduleResponse['week']['days'];
  canEdit: boolean;
  batchMode: boolean;
  selectedCells: Set<string>;
  onToggleBatchCell: (
    employeeId: string,
    workDate: string,
    rowIndex: number,
    colIndex: number,
    shiftKey: boolean
  ) => void;
  onToggleBatchRow: (employeeId: string) => void;
  onToggleBatchDept: () => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onNavigateCell: (fromRow: number, fromCol: number, dRow: number, dCol: number) => void;
  onSaveCell: (
    employeeId: string,
    workDate: string,
    payload: {
      shiftCode: string;
      manualMealOverride?: { hasLunch: boolean; hasDinner: boolean } | null;
      cellNote?: string | null;
    }
  ) => void;
  onSaveMeta: (
    employeeId: string,
    patch: { compOffText?: string; annualLeaveText?: string; note?: string }
  ) => void;
  onRowFill: (
    employeeId: string,
    mode: 'COPY_PREVIOUS_WEEK' | 'FILL_SHIFT_PATTERN' | 'CLEAR_ROW',
    workShiftCode?: string
  ) => void;
}) {
  const totals = useMemo(() => computeDepartmentTotals(dept, days), [dept, days]);

  return (
    <>
      {/* Department Header Strip */}
      <tr className="border-t-2 border-b border-emerald-200/80 bg-gradient-to-r from-teal-50/90 via-emerald-50/40 to-white">
        <td
          colSpan={16}
          className="sticky left-0 z-10 border-l-4 border-l-emerald-500 bg-gradient-to-r from-teal-50/90 via-emerald-50/40 to-white px-3 py-1.5"
        >
          <button
            type="button"
            onClick={onToggleCollapse}
            className="flex items-center gap-2 text-left text-xs font-semibold text-zinc-950 cursor-pointer"
          >
            {collapsed ? (
              <ChevronExpand className="h-3.5 w-3.5 text-zinc-500" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 text-zinc-500" />
            )}
            <span>{dept.code}</span>
            <span className="font-normal text-zinc-500">— {dept.name}</span>
            <Badge tone="neutral" className="ml-1 tabular-nums">
              {dept.employees.length} NV
            </Badge>
            {dept.code.toUpperCase() === 'BP.CADDIE' && (
              <Badge tone="info">
                Chỉ hiển thị Tổ trưởng &amp; Tổ phó · Caddie báo nghỉ qua Bot Zalo
              </Badge>
            )}
            {dept.extraDinnerPerDay > 0 && (
              <Badge tone="info" className="tabular-nums">
                +{dept.extraDinnerPerDay} suất tối/ngày
              </Badge>
            )}
            {dept.lockMode === 'MANUAL_LOCKED' && (
              <Badge tone="danger">
                Admin đã chốt sổ{dept.lockReason ? ` (${dept.lockReason})` : ''}
              </Badge>
            )}
            {dept.lockMode === 'MANUAL_UNLOCKED' && (
              <Badge tone="info">
                Đang mở khóa bởi Admin{dept.lockReason ? ` (${dept.lockReason})` : ''}
              </Badge>
            )}
            {!canEdit && dept.lockMode !== 'MANUAL_LOCKED' && dept.lockMode !== 'AUTO_PAST' && (
              <Badge tone="warning" className="gap-1">
                <Lock className="h-2.5 w-2.5" />
                <span>Chỉ xem (BP khác)</span>
              </Badge>
            )}
          </button>
          {batchMode && canEdit && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleBatchDept();
              }}
              className="ml-3 rounded border border-indigo-300 bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-800 hover:bg-indigo-100 cursor-pointer"
            >
              Chọn cả phòng
            </button>
          )}
        </td>
      </tr>

      {/* 3 Summary Rows Right Above Department Employees (Matching Excel Layout!) */}
      <tr className="border-b border-zinc-200 bg-zinc-50/70 text-xs font-semibold text-zinc-900">
        <td
          colSpan={4}
          className="sticky left-0 z-10 border-r border-zinc-200 bg-zinc-50 px-3 py-1 text-[11px] uppercase tracking-wide text-zinc-700"
        >
          ĐI LÀM
        </td>
        {totals.work.map((val, idx) => (
          <td
            key={idx}
            className="border-r border-zinc-200 px-2 py-1 text-center tabular-nums"
          >
            {val}
          </td>
        ))}
        <td className="border-r border-zinc-200 bg-zinc-100/70 px-2 py-1 text-center tabular-nums">
          {totals.weekWorkTotal}
        </td>
        <td className="border-r border-zinc-200 bg-zinc-100/70 px-2 py-1 text-center tabular-nums">
          {Number.isInteger(totals.weekOffTotal)
            ? totals.weekOffTotal
            : totals.weekOffTotal.toFixed(1)}
        </td>
        <td colSpan={3} className="bg-zinc-50/40" />
      </tr>

      <tr className="border-b border-zinc-200 bg-emerald-50/40 text-xs font-semibold text-emerald-800">
        <td
          colSpan={4}
          className="sticky left-0 z-10 border-r border-zinc-200 bg-emerald-50/70 px-3 py-1 text-[11px] uppercase tracking-wide"
        >
          BỮA TRƯA
        </td>
        {totals.lunch.map((val, idx) => (
          <td
            key={idx}
            className="border-r border-zinc-200 px-2 py-1 text-center tabular-nums"
          >
            {val}
          </td>
        ))}
        <td className="border-r border-zinc-200 bg-emerald-50 px-2 py-1 text-center tabular-nums">
          {totals.weekLunchTotal}
        </td>
        <td colSpan={4} className="bg-emerald-50/20" />
      </tr>

      <tr className="border-b border-zinc-200 bg-blue-50/40 text-xs font-semibold text-blue-800">
        <td
          colSpan={4}
          className="sticky left-0 z-10 border-r border-zinc-200 bg-blue-50/70 px-3 py-1 text-[11px] uppercase tracking-wide"
        >
          BỮA TỐI
        </td>
        {totals.dinner.map((val, idx) => (
          <td
            key={idx}
            className="border-r border-zinc-200 px-2 py-1 text-center tabular-nums"
          >
            {val}
          </td>
        ))}
        <td className="border-r border-zinc-200 bg-blue-50 px-2 py-1 text-center tabular-nums">
          {totals.weekDinnerTotal}
        </td>
        <td colSpan={4} className="bg-blue-50/20" />
      </tr>

      {/* Employee Rows */}
      {!collapsed &&
        dept.employees.map((emp, idx) => (
          <ScheduleEmployeeRow
            key={emp.id}
            emp={emp}
            idx={idx}
            deptCode={dept.code}
            shiftRules={dept.shiftRules}
            isAdmin={isAdmin}
            weekNumber={weekNumber}
            flatRowIndex={rowStartOffset + idx}
            days={days}
            canEdit={canEdit}
            batchMode={batchMode}
            selectedCells={selectedCells}
            onToggleBatchCell={onToggleBatchCell}
            onToggleBatchRow={onToggleBatchRow}
            onNavigateCell={onNavigateCell}
            onSaveCell={onSaveCell}
            onSaveMeta={onSaveMeta}
            onRowFill={onRowFill}
          />
        ))}
    </>
  );
}

const ScheduleEmployeeRow = memo(function ScheduleEmployeeRow({
  emp,
  idx,
  deptCode,
  shiftRules,
  isAdmin,
  weekNumber,
  flatRowIndex,
  days,
  canEdit,
  batchMode,
  selectedCells,
  onToggleBatchCell,
  onToggleBatchRow,
  onNavigateCell,
  onSaveCell,
  onSaveMeta,
  onRowFill,
}: {
  emp: WeeklyDepartmentGroup['employees'][number];
  idx: number;
  deptCode: string;
  shiftRules: WeeklyDepartmentGroup['shiftRules'];
  isAdmin: boolean;
  weekNumber: number;
  flatRowIndex: number;
  days: WeeklyScheduleResponse['week']['days'];
  canEdit: boolean;
  batchMode: boolean;
  selectedCells: Set<string>;
  onToggleBatchCell: (
    employeeId: string,
    workDate: string,
    rowIndex: number,
    colIndex: number,
    shiftKey: boolean
  ) => void;
  onToggleBatchRow: (employeeId: string) => void;
  onNavigateCell: (fromRow: number, fromCol: number, dRow: number, dCol: number) => void;
  onSaveCell: (
    employeeId: string,
    workDate: string,
    payload: {
      shiftCode: string;
      manualMealOverride?: { hasLunch: boolean; hasDinner: boolean } | null;
      cellNote?: string | null;
    }
  ) => void;
  onSaveMeta: (
    employeeId: string,
    patch: { compOffText?: string; annualLeaveText?: string; note?: string }
  ) => void;
  onRowFill: (
    employeeId: string,
    mode: 'COPY_PREVIOUS_WEEK' | 'FILL_SHIFT_PATTERN' | 'CLEAR_ROW',
    workShiftCode?: string
  ) => void;
}) {
  const empWeekWorkUnits = days.reduce((sum, d) => {
    if (!d.inTargetYear) return sum;
    const entry = emp.days[d.date];
    return sum + (entry ? entry.workUnits : 0);
  }, 0);

  const offSummary = computeEmployeeWeeklyOffSummary(emp, days);
  const offTooltip =
    offSummary.totalOffDays > 0
      ? `${offSummary.breakdown
          .map((b) => {
            const countText = Number.isInteger(b.count) ? b.count : b.count.toFixed(1);
            const desc = OFF_CODE_LABELS[b.code.toUpperCase()];
            return desc ? `${countText} ngày ${b.code} (${desc})` : `${countText} ngày ${b.code}`;
          })
          .join(', ')} — Công thực tế: ${empWeekWorkUnits.toFixed(1)}`
      : `Không có ngày nghỉ trong tuần — Công thực tế: ${empWeekWorkUnits.toFixed(1)}`;

  return (
    <tr className="group/row border-b border-zinc-200 hover:bg-zinc-50/60">
      <td className="sticky left-0 z-10 border-r border-zinc-200 bg-white px-2 py-1 text-center text-[11px] text-zinc-500 tabular-nums">
        {batchMode && canEdit ? (
          <input
            type="checkbox"
            checked={
              days.some((d) => d.inTargetYear) &&
              days
                .filter((d) => d.inTargetYear)
                .every((d) => selectedCells.has(`${emp.id}|${d.date}`))
            }
            onChange={() => onToggleBatchRow(emp.id)}
            className="h-3.5 w-3.5 accent-indigo-600 cursor-pointer"
            title="Chọn cả tuần cho nhân sự này"
          />
        ) : (
          idx + 1
        )}
      </td>
      <td className="sticky left-10 z-10 border-r border-zinc-200 bg-white px-2.5 py-1 text-[13px] font-medium text-zinc-950 whitespace-nowrap">
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1 min-w-0">
            <span className="truncate">{emp.fullName}</span>
            <CaddieNumberTag caddieNumber={emp.caddieNumber} compact />
            <EmploymentTypeBadge type={emp.employmentType} compact />
          </div>
          {canEdit && (
            <QuickRowMenu
              employeeName={emp.fullName}
              shiftRules={shiftRules}
              weekNumber={weekNumber}
              onFillPattern={(code) => onRowFill(emp.id, 'FILL_SHIFT_PATTERN', code)}
              onCopyPrevWeek={() => onRowFill(emp.id, 'COPY_PREVIOUS_WEEK')}
              onClearRow={() => onRowFill(emp.id, 'CLEAR_ROW')}
            />
          )}
        </div>
      </td>
      <td className="border-r border-zinc-200 px-2 py-1 text-xs text-zinc-600 whitespace-nowrap">
        {deptCode}
      </td>
      <td className="border-r border-zinc-200 px-2 py-1 text-xs text-zinc-600 whitespace-nowrap">
        {emp.position}
      </td>

      {days.map((d, dIdx) => {
        const isCellSelected = batchMode && selectedCells.has(`${emp.id}|${d.date}`);
        return (
          <td
            key={d.date}
            className={cn(
              'border-r border-zinc-200 p-0 align-middle relative',
              isCellSelected && 'ring-2 ring-inset ring-indigo-600 bg-indigo-50/70'
            )}
          >
            {batchMode && canEdit && d.inTargetYear ? (
              <button
                type="button"
                onClick={(e) => onToggleBatchCell(emp.id, d.date, flatRowIndex, dIdx, e.shiftKey)}
                className={cn(
                  'flex h-[34px] w-full items-center justify-center text-xs font-semibold cursor-pointer select-none transition-colors',
                  isCellSelected
                    ? 'bg-indigo-600 text-white'
                    : emp.days[d.date]?.shiftCode
                      ? getShiftCellTone(emp.days[d.date].shiftCode)
                      : 'bg-white hover:bg-indigo-50 text-zinc-400'
                )}
              >
                {emp.days[d.date]?.shiftCode || '·'}
              </button>
            ) : (
              <ShiftCellEditor
                entry={emp.days[d.date]}
                pendingLeave={emp.pendingLeaves?.[d.date]}
                approvedLeave={emp.approvedLeaves?.[d.date]}
                overtimes={emp.overtimes?.[d.date]}
                shiftRules={shiftRules}
                isAdmin={isAdmin}
                canEdit={canEdit}
                inTargetYear={d.inTargetYear}
                rowIndex={flatRowIndex}
                colIndex={dIdx}
                onNavigate={(dr, dc) => onNavigateCell(flatRowIndex, dIdx, dr, dc)}
                onSave={(payload) => onSaveCell(emp.id, d.date, payload)}
              />
            )}
          </td>
        );
      })}

      <td className="border-r border-zinc-200 bg-emerald-50/50 px-2 py-1 text-center text-xs font-semibold text-emerald-900 tabular-nums">
        {empWeekWorkUnits.toFixed(1)}
      </td>

      <td
        title={offTooltip}
        className="border-r border-zinc-200 bg-orange-50/45 px-1.5 py-0.5 text-center tabular-nums"
      >
        {offSummary.totalOffDays > 0 ? (
          <div className="flex flex-col items-center leading-tight">
            <span className="text-xs font-bold text-orange-700">
              {Number.isInteger(offSummary.totalOffDays)
                ? offSummary.totalOffDays
                : offSummary.totalOffDays.toFixed(1)}
            </span>
            <span className="max-w-[98px] truncate text-[10px] text-orange-800/80" title={offTooltip}>
              {offSummary.summaryText}
            </span>
          </div>
        ) : (
          <span className="text-xs text-zinc-400">0</span>
        )}
      </td>

      <td className="border-r border-zinc-200 p-0">
        <input
          key={`${emp.id}-${weekNumber}-nb-${emp.weeklyMeta.compOffText}`}
          defaultValue={emp.weeklyMeta.compOffText}
          disabled={!canEdit}
          onBlur={(e) => {
            if (e.target.value !== emp.weeklyMeta.compOffText) {
              onSaveMeta(emp.id, { compOffText: e.target.value });
            }
          }}
          className="h-[34px] w-full bg-transparent px-1.5 text-center text-xs tabular-nums focus:bg-zinc-50 focus:outline-none disabled:text-zinc-400"
        />
      </td>

      <td className="border-r border-zinc-200 p-0">
        <input
          key={`${emp.id}-${weekNumber}-np-${emp.weeklyMeta.annualLeaveText}`}
          defaultValue={emp.weeklyMeta.annualLeaveText}
          disabled={!canEdit}
          onBlur={(e) => {
            if (e.target.value !== emp.weeklyMeta.annualLeaveText) {
              onSaveMeta(emp.id, { annualLeaveText: e.target.value });
            }
          }}
          className="h-[34px] w-full bg-transparent px-1.5 text-center text-xs tabular-nums focus:bg-zinc-50 focus:outline-none disabled:text-zinc-400"
        />
      </td>

      <td className="p-0 align-middle">
        <InlineNoteCell
          value={emp.weeklyMeta.note}
          canEdit={canEdit}
          placeholder="Thêm ghi chú..."
          className="h-[34px]"
          inputClassName="h-[34px]"
          onSave={(next) => onSaveMeta(emp.id, { note: next ?? '' })}
        />
      </td>
    </tr>
  );
});
