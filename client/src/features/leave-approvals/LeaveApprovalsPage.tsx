import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  ArrowRight,
  Ban,
  BellRing,
  CalendarCheck2,
  CalendarOff,
  CheckCheck,
  CheckCircle2,
  Clock,
  Clock3,
  ExternalLink,
  FileCheck2,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  Undo2,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { http, getApiErrorMessage } from '@/api/http';
import { hasPermission } from '@/lib/permissions';
import { useAuth } from '@/stores/auth.context';
import type {
  Department,
  HrNotificationCategory,
  HrNotificationItem,
  HrNotificationsResponse,
  LeaveRequestItem,
  LeaveRequestStatus,
} from '@/types';
import { OFF_CODE_LABELS } from '@/lib/shiftFormula';
import { formatDateTimeDMY, formatEmbeddedDatesToDMY } from '@/lib/dateFormat';
import { DateInputDMY } from '@/components/ui/DateInputDMY';
import {
  getCurrentPushState,
  subscribeWebPush,
  type PushConfigResponse,
  type WebPushState,
} from '@/lib/webPush';
import { Badge, Button, Input, Modal, Select } from '@/components/ui/primitives';
import { MobileFilterSheet } from '@/components/ui/MobileFilterSheet';
import { cn } from '@/lib/utils';

type MainTabKey = 'APPROVALS' | 'LEAVE_NOTIFS' | 'WORK_NOTIFS' | 'OT_NOTIFS';
type ApprovalSubTab = 'PENDING' | 'APPROVED' | 'HISTORY';
type ReadFilter = 'all' | 'unread' | 'read';

const LEAVE_CODE_OPTIONS = ['NT', 'NP', '1/2P', 'NBG', 'NKL', 'NỐ', 'NL', 'TS', 'CĐ'];

const STATUS_META: Record<
  LeaveRequestStatus,
  { label: string; tone: 'warning' | 'info' | 'success' | 'danger' | 'neutral' }
> = {
  PENDING_DEPT_MANAGER: { label: 'Chờ Trưởng BP duyệt', tone: 'danger' },
  PENDING_HR: { label: 'Chờ duyệt', tone: 'danger' },
  APPROVED: { label: 'Đã duyệt chính thức', tone: 'success' },
  REJECTED: { label: 'Từ chối', tone: 'danger' },
  CANCELLED: { label: 'Đã hủy', tone: 'neutral' },
};

const EVENT_LABEL_MAP: Record<string, string> = {
  LEAVE_REQUEST_SUBMITTED: 'Đơn xin nghỉ mới',
  LEAVE_REQUESTED: 'Caddie xin nghỉ',
  LEAVE_AUTO_APPROVED: 'Zalo ghi nhận nghỉ',
  LEAVE_APPROVED_BY_MANAGER: 'Ghi nhận & duyệt nghỉ',
  LEAVE_FORWARDED_TO_HR: 'Chuyển HCNS duyệt',
  LEAVE_REJECTED: 'Từ chối nghỉ',
  LEAVE_CANCELLED: 'Đã hủy đơn nghỉ',
  SCHEDULE_LEAVE_SELECTED: 'Ghi nhận nghỉ trên lịch',
  SCHEDULE_LEAVE_CLEARED: 'Xóa mã nghỉ',
  CADDIE_LEAVE_SUBMITTED: 'Caddie gửi đơn',
  CADDIE_LEAVE_CANCELLED: 'Zalo hủy nghỉ',
  CADDIE_LEAVE_AMENDED: 'Zalo đổi ngày nghỉ',
  WORK_SHIFT_SELECTED: 'Xếp ca mới',
  WORK_SHIFT_CHANGED: 'Đổi ca đi làm',
  WORK_SHIFT_CLEARED: 'Xóa ca làm việc',
  WORK_SHIFT_ROW_FILLED: 'Điền nhanh 1 nhân sự',
  WORK_SHIFT_BULK_FILLED: 'Điền / Copy cả tuần',
  WORK_SHIFT_BATCH_UPDATED: 'Sửa hàng loạt',
  OVERTIME_APPROVED_BY_MANAGER: 'Duyệt tăng ca / trừ bù',
  OVERTIME_SUBMITTED: 'Phiếu tăng ca mới',
};

function getTodayVN(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

function getCurrentWeekRangeVN(): { from: string; to: string } {
  const today = getTodayVN();
  const [y, m, d] = today.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = dt.getUTCDay() === 0 ? 7 : dt.getUTCDay();
  const monday = new Date(dt);
  monday.setUTCDate(dt.getUTCDate() - (dow - 1));
  const sunday = new Date(monday);
  sunday.setUTCDate(monday.getUTCDate() + 6);
  const fmt = (x: Date) => x.toISOString().slice(0, 10);
  return { from: fmt(monday), to: fmt(sunday) };
}

function formatDateTimeVN(iso: string | null) {
  return formatDateTimeDMY(iso, '');
}

function formatRelativeVN(iso: string): string {
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 45) return 'vừa xong';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} phút trước`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} giờ trước`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay === 1) return 'hôm qua';
  if (diffDay < 7) return `${diffDay} ngày trước`;
  return formatDateTimeVN(iso);
}

function formatDateDMY(ymd: string | null): string {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return '';
  const [y, m, d] = ymd.split('-');
  return `${d}/${m}/${y}`;
}

function useDebouncedValue<T>(value: T, delayMs = 250): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(t);
  }, [value, delayMs]);
  return debounced;
}

function parseMainTab(raw: string | null): MainTabKey {
  if (!raw) return 'APPROVALS';
  const up = raw.toUpperCase();
  if (up === 'NOTIFICATIONS' || up === 'LEAVE_NOTIFS') return 'LEAVE_NOTIFS';
  if (up === 'WORK_NOTIFS') return 'WORK_NOTIFS';
  if (up === 'OT_NOTIFS') return 'OT_NOTIFS';
  return 'APPROVALS';
}

function buildScheduleLink(notif: HrNotificationItem): string {
  const params = new URLSearchParams();
  if (notif.departmentId) params.set('departmentId', notif.departmentId);
  const weekMatch = notif.message.match(/Tuần\s+(\d{1,2})/i) ?? notif.title.match(/Tuần\s+(\d{1,2})/i);
  if (weekMatch) params.set('week', String(Number(weekMatch[1])));
  const qs = params.toString();
  return qs ? `/schedules?${qs}` : '/schedules';
}

export function LeaveApprovalsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();

  const isAdminOrHR = user?.role === 'ADMIN' || user?.role === 'HR_MANAGER';
  const canApproveLeave = hasPermission(user, 'leave_requests.approve');
  const canHrConfirmLeave = hasPermission(user, 'leave_requests.hr_confirm');
  const canReceiveLeaveNotif =
    isAdminOrHR ||
    hasPermission(user, 'notifications.view_hr') ||
    hasPermission(user, 'notifications.receive_leave');
  const canReceiveWorkNotif =
    isAdminOrHR ||
    hasPermission(user, 'notifications.view_hr') ||
    hasPermission(user, 'notifications.receive_work_shift');
  const canReceiveOvertimeNotif =
    isAdminOrHR ||
    hasPermission(user, 'notifications.view_hr') ||
    hasPermission(user, 'notifications.receive_overtime');
  const canMarkNotifRead =
    isAdminOrHR ||
    hasPermission(user, 'notifications.view_hr') ||
    hasPermission(user, 'notifications.mark_read');
  const canSeeAnyNotif =
    canReceiveLeaveNotif || canReceiveWorkNotif || canReceiveOvertimeNotif;
  const canViewAllDepts =
    isAdminOrHR ||
    hasPermission(user, 'notifications.view_all_depts') ||
    hasPermission(user, 'notifications.view_hr') ||
    hasPermission(user, 'leave_requests.approve_all_depts') ||
    hasPermission(user, 'schedules.view_all_depts') ||
    hasPermission(user, 'employees.view_all_depts');
  const canViewLeaveTab =
    hasPermission(user, 'leave_requests.submit') || canApproveLeave || canHrConfirmLeave;
  const canViewOvertime =
    hasPermission(user, 'overtime.view') ||
    hasPermission(user, 'overtime.approve') ||
    canViewAllDepts;

  const isMainTabAllowed = (tab: MainTabKey) => {
    if (tab === 'APPROVALS') return canViewLeaveTab;
    if (tab === 'LEAVE_NOTIFS') return canReceiveLeaveNotif;
    if (tab === 'WORK_NOTIFS') return canReceiveWorkNotif;
    if (tab === 'OT_NOTIFS') return canReceiveOvertimeNotif;
    return false;
  };

  const firstAllowedTab: MainTabKey = canViewLeaveTab
    ? 'APPROVALS'
    : canReceiveLeaveNotif
      ? 'LEAVE_NOTIFS'
      : canReceiveWorkNotif
        ? 'WORK_NOTIFS'
        : canReceiveOvertimeNotif
          ? 'OT_NOTIFS'
          : 'APPROVALS';

  const [mainTab, setMainTab] = useState<MainTabKey>(() => {
    const parsed = parseMainTab(searchParams.get('tab'));
    return isMainTabAllowed(parsed) ? parsed : firstAllowedTab;
  });
  const [approvalSubTab, setApprovalSubTab] = useState<ApprovalSubTab>('PENDING');
  const initializedSubTabRef = useRef(false);

  // Filters for Approvals tab
  const [approvalDeptId, setApprovalDeptId] = useState('');
  const [approvalFromDate, setApprovalFromDate] = useState('');
  const [approvalToDate, setApprovalToDate] = useState('');
  const [approvalSearch, setApprovalSearch] = useState('');
  const debouncedApprovalSearch = useDebouncedValue(approvalSearch, 250);

  // Separate filter state for each notification tab so switching tabs preserves context
  const [notifFilters, setNotifFilters] = useState<
    Record<
      HrNotificationCategory,
      {
        departmentId: string;
        isRead: ReadFilter;
        fromDate: string;
        toDate: string;
        shiftCode: string;
        search: string;
        limit: number;
      }
    >
  >({
    LEAVE: {
      departmentId: '',
      isRead: 'all',
      fromDate: '',
      toDate: '',
      shiftCode: '',
      search: '',
      limit: 50,
    },
    WORK_SHIFT: {
      departmentId: '',
      isRead: 'all',
      fromDate: '',
      toDate: '',
      shiftCode: '',
      search: '',
      limit: 50,
    },
    OVERTIME: {
      departmentId: '',
      isRead: 'all',
      fromDate: '',
      toDate: '',
      shiftCode: '',
      search: '',
      limit: 50,
    },
  });

  const activeNotifCategory: HrNotificationCategory | null =
    mainTab === 'LEAVE_NOTIFS'
      ? 'LEAVE'
      : mainTab === 'WORK_NOTIFS'
        ? 'WORK_SHIFT'
        : mainTab === 'OT_NOTIFS'
          ? 'OVERTIME'
          : null;

  const currentFilter = activeNotifCategory ? notifFilters[activeNotifCategory] : null;
  const debouncedNotifSearch = useDebouncedValue(currentFilter?.search ?? '', 250);
  const debouncedShiftCode = useDebouncedValue(currentFilter?.shiftCode ?? '', 200);

  // Action states
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [busyLeaveId, setBusyLeaveId] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<LeaveRequestItem | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [pushState, setPushState] = useState<WebPushState>('unsupported');
  const [busyPush, setBusyPush] = useState(false);

  const { data: pushConfig } = useQuery<PushConfigResponse>({
    queryKey: ['push-config'],
    queryFn: async () => {
      const res = await http.get('/push/config');
      return res.data.data;
    },
    staleTime: 5 * 60 * 1000,
  });

  useEffect(() => {
    void getCurrentPushState().then((res) => setPushState(res.state));
  }, []);

  const handleQuickEnablePush = async () => {
    if (!pushConfig?.configured || !pushConfig.publicKey) {
      toast.info('Máy chủ chưa cấu hình khóa VAPID cho thông báo đẩy.');
      return;
    }
    setBusyPush(true);
    try {
      await subscribeWebPush(pushConfig.publicKey);
      setPushState('subscribed');
      void queryClient.invalidateQueries({ queryKey: ['push-subscriptions'] });
      toast.success('Đã bật thông báo đẩy trên thiết bị này!');
    } catch (err) {
      const latest = await getCurrentPushState();
      setPushState(latest.state);
      toast.error(err instanceof Error ? err.message : getApiErrorMessage(err));
    } finally {
      setBusyPush(false);
    }
  };

  useEffect(() => {
    const parsed = parseMainTab(searchParams.get('tab'));
    const next = isMainTabAllowed(parsed) ? parsed : firstAllowedTab;
    if (next !== mainTab) {
      setMainTab(next);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, canViewLeaveTab, canReceiveLeaveNotif, canReceiveWorkNotif, canReceiveOvertimeNotif]);

  const selectMainTab = (next: MainTabKey) => {
    setMainTab(next);
    if (next === 'APPROVALS') {
      setSearchParams({}, { replace: true });
    } else {
      setSearchParams({ tab: next }, { replace: true });
    }
  };

  const updateNotifFilter = (
    category: HrNotificationCategory,
    patch: Partial<(typeof notifFilters)[HrNotificationCategory]>
  ) => {
    setNotifFilters((prev) => ({
      ...prev,
      [category]: { ...prev[category], ...patch },
    }));
  };

  const resetNotifFilter = (category: HrNotificationCategory) => {
    setNotifFilters((prev) => ({
      ...prev,
      [category]: {
        departmentId: '',
        isRead: 'all',
        fromDate: '',
        toDate: '',
        shiftCode: '',
        search: '',
        limit: 50,
      },
    }));
  };

  const { data: departments = [] } = useQuery<Department[]>({
    queryKey: ['departments-list'],
    queryFn: async () => {
      const res = await http.get('/departments');
      return res.data.data;
    },
    enabled: canViewAllDepts,
  });

  // Badge counts always live (fallback 5 min; realtime pushes updates immediately)
  const { data: notifBadgeData, isFetching: fetchingNotifBadge } = useQuery<HrNotificationsResponse>({
    queryKey: ['hr-notifications-badge', user?.id],
    queryFn: async () => {
      const res = await http.get('/leave-requests/hr-notifications', { params: { limit: 1 } });
      return res.data.data;
    },
    enabled: canSeeAnyNotif,
    staleTime: 20 * 1000,
    refetchInterval: 5 * 60 * 1000,
  });

  // Approvals list
  const approvalStatusParam =
    approvalSubTab === 'PENDING'
      ? undefined
      : approvalSubTab === 'APPROVED'
        ? 'APPROVED'
        : undefined;

  const {
    data: leaveData,
    isLoading: loadingLeaves,
    isFetching: fetchingLeaves,
  } = useQuery<{
    items: LeaveRequestItem[];
    pendingForMeCount: number;
    counts: { pendingDept: number; pendingHr: number; approved: number; rejected: number };
  }>({
    queryKey: [
      'leave-requests',
      approvalSubTab,
      approvalDeptId,
      approvalFromDate,
      approvalToDate,
      debouncedApprovalSearch,
    ],
    queryFn: async () => {
      const res = await http.get('/leave-requests', {
        params: {
          ...(approvalStatusParam ? { status: approvalStatusParam } : {}),
          ...(approvalDeptId ? { departmentId: approvalDeptId } : {}),
          ...(approvalFromDate ? { fromDate: approvalFromDate } : {}),
          ...(approvalToDate ? { toDate: approvalToDate } : {}),
          ...(debouncedApprovalSearch.trim() ? { search: debouncedApprovalSearch.trim() } : {}),
        },
      });
      return res.data.data;
    },
    placeholderData: keepPreviousData,
    refetchInterval: 5 * 60 * 1000,
  });

  // Notifications list for the active notification tab
  const notifQueryKey = [
    'hr-notifications',
    activeNotifCategory,
    currentFilter?.departmentId ?? '',
    currentFilter?.isRead ?? 'all',
    currentFilter?.fromDate ?? '',
    currentFilter?.toDate ?? '',
    debouncedShiftCode,
    debouncedNotifSearch,
    currentFilter?.limit ?? 50,
  ] as const;

  const {
    data: notifData,
    isLoading: loadingNotifs,
    isFetching: fetchingNotifs,
  } = useQuery<HrNotificationsResponse>({
    queryKey: notifQueryKey,
    queryFn: async () => {
      const res = await http.get('/leave-requests/hr-notifications', {
        params: {
          category: activeNotifCategory,
          isRead: currentFilter?.isRead ?? 'all',
          limit: currentFilter?.limit ?? 50,
          ...(currentFilter?.departmentId ? { departmentId: currentFilter.departmentId } : {}),
          ...(currentFilter?.fromDate ? { fromDate: currentFilter.fromDate } : {}),
          ...(currentFilter?.toDate ? { toDate: currentFilter.toDate } : {}),
          ...(debouncedShiftCode.trim() ? { shiftCode: debouncedShiftCode.trim() } : {}),
          ...(debouncedNotifSearch.trim() ? { search: debouncedNotifSearch.trim() } : {}),
        },
      });
      return res.data.data;
    },
    enabled: activeNotifCategory !== null,
    placeholderData: keepPreviousData,
    refetchInterval: 5 * 60 * 1000,
  });

  const filteredLeaveItems = useMemo(() => {
    const raw = leaveData?.items ?? [];
    if (approvalSubTab === 'PENDING') {
      return raw.filter((r) => r.status === 'PENDING_HR' || r.status === 'PENDING_DEPT_MANAGER');
    }
    if (approvalSubTab === 'HISTORY') {
      return raw.filter((r) => r.status === 'REJECTED' || r.status === 'CANCELLED');
    }
    return raw;
  }, [leaveData?.items, approvalSubTab]);

  // Smart default: if there are no pending legacy requests on first load, show Approved tab
  useEffect(() => {
    if (initializedSubTabRef.current || !leaveData) return;
    initializedSubTabRef.current = true;
    const pendingTotal = (leaveData.counts.pendingDept ?? 0) + (leaveData.counts.pendingHr ?? 0);
    if (pendingTotal === 0) {
      setApprovalSubTab('APPROVED');
    }
  }, [leaveData]);

  // Clear selection when changing filters or sub-tab
  useEffect(() => {
    setSelectedIds([]);
  }, [approvalSubTab, approvalDeptId, approvalFromDate, approvalToDate, debouncedApprovalSearch]);

  const canApproveItem = (item: LeaveRequestItem) => {
    if (item.status === 'PENDING_HR' || item.status === 'PENDING_DEPT_MANAGER') {
      return (
        canHrConfirmLeave ||
        (canApproveLeave &&
          (canViewAllDepts || (user?.departmentId !== null && user?.departmentId === item.departmentId)))
      );
    }
    return false;
  };

  const canCancelItem = (item: LeaveRequestItem) =>
    (item.status === 'PENDING_DEPT_MANAGER' || item.status === 'PENDING_HR') &&
    (canViewAllDepts ||
      item.requestedBy?.id === user?.id ||
      (canApproveLeave && user?.departmentId !== null && user?.departmentId === item.departmentId));

  const approvableIds = useMemo(
    () => filteredLeaveItems.filter(canApproveItem).map((i) => i.id),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filteredLeaveItems, canApproveLeave, canViewAllDepts, user?.departmentId]
  );

  const toggleSelectId = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === approvableIds.length && approvableIds.length > 0) {
      setSelectedIds([]);
    } else {
      setSelectedIds(approvableIds);
    }
  };

  const invalidateAfterApproval = () => {
    void queryClient.invalidateQueries({ queryKey: ['leave-requests'] });
    void queryClient.invalidateQueries({ queryKey: ['leave-requests-badge'] });
    void queryClient.invalidateQueries({ queryKey: ['hr-notifications-badge'] });
    // Background pages refresh automatically when revisited without hammering DB now
    void queryClient.invalidateQueries({ queryKey: ['hr-notifications'], refetchType: 'inactive' });
    void queryClient.invalidateQueries({ queryKey: ['weekly-schedule'], refetchType: 'inactive' });
    void queryClient.invalidateQueries({ queryKey: ['dashboard-today'], refetchType: 'inactive' });
    void queryClient.invalidateQueries({ queryKey: ['leave-ledger'], refetchType: 'inactive' });
    void queryClient.invalidateQueries({ queryKey: ['comp-off-balance'], refetchType: 'inactive' });
    void queryClient.invalidateQueries({ queryKey: ['overtime-summary'], refetchType: 'inactive' });
  };

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['leave-requests'] });
    void queryClient.invalidateQueries({ queryKey: ['leave-requests-badge'] });
    void queryClient.invalidateQueries({ queryKey: ['hr-notifications'] });
    void queryClient.invalidateQueries({ queryKey: ['hr-notifications-badge'] });
    void queryClient.invalidateQueries({ queryKey: ['weekly-schedule'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard-today'] });
    void queryClient.invalidateQueries({ queryKey: ['leave-ledger'] });
    void queryClient.invalidateQueries({ queryKey: ['comp-off-balance'] });
    void queryClient.invalidateQueries({ queryKey: ['overtime-summary'] });
    void queryClient.invalidateQueries({ queryKey: ['employees'] });
  };

  const optimisticallyRemovePendingIds = (ids: string[]) => {
    const idSet = new Set(ids);
    const listKey = [
      'leave-requests',
      approvalSubTab,
      approvalDeptId,
      approvalFromDate,
      approvalToDate,
      debouncedApprovalSearch,
    ];
    const prev = queryClient.getQueryData<{
      items: LeaveRequestItem[];
      pendingForMeCount: number;
      counts: { pendingDept: number; pendingHr: number; approved: number; rejected: number };
    }>(listKey);
    if (prev && approvalSubTab === 'PENDING') {
      const removedItems = prev.items.filter((i) => idSet.has(i.id));
      const removedHr = removedItems.filter((i) => i.status === 'PENDING_HR').length;
      const removedDept = removedItems.filter((i) => i.status === 'PENDING_DEPT_MANAGER').length;
      queryClient.setQueryData(listKey, {
        ...prev,
        items: prev.items.filter((i) => !idSet.has(i.id)),
        pendingForMeCount: Math.max(0, prev.pendingForMeCount - removedItems.length),
        counts: {
          ...prev.counts,
          pendingHr: Math.max(0, prev.counts.pendingHr - removedHr),
          pendingDept: Math.max(0, prev.counts.pendingDept - removedDept),
        },
      });
    }
    return { listKey, prev };
  };

  const approveMutation = useMutation({
    mutationFn: async (id: string) => {
      setBusyLeaveId(id);
      const res = await http.patch(`/leave-requests/${id}/approve`, {});
      return res.data?.data as { forwardedToHr?: boolean } | undefined;
    },
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: ['leave-requests'] });
      return optimisticallyRemovePendingIds([id]);
    },
    onSuccess: (data) => {
      if (data?.forwardedToHr) {
        toast.success('Đã chuyển đơn lên Phòng HCNS xác nhận duyệt.');
      } else {
        toast.success('Đã xác nhận duyệt & ghi nhận lịch nghỉ chính thức.');
      }
      invalidateAfterApproval();
    },
    onError: (err, _id, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(ctx.listKey, ctx.prev);
      toast.error(getApiErrorMessage(err));
    },
    onSettled: () => setBusyLeaveId(null),
  });

  const batchApproveMutation = useMutation({
    mutationFn: async (ids: string[]) => {
      const res = await http.post('/leave-requests/batch-approve', { ids });
      return res.data.data as {
        approvedCount: number;
        forwardedCount?: number;
        skipped: Array<{ id: string; reason: string }>;
      };
    },
    onMutate: async (ids) => {
      await queryClient.cancelQueries({ queryKey: ['leave-requests'] });
      return optimisticallyRemovePendingIds(ids);
    },
    onSuccess: (res) => {
      const parts: string[] = [];
      if (res.approvedCount > 0) parts.push(`duyệt chính thức ${res.approvedCount} đơn`);
      if (res.forwardedCount && res.forwardedCount > 0)
        parts.push(`chuyển HCNS ${res.forwardedCount} đơn`);
      const skippedMsg =
        res.skipped.length > 0 ? ` (bỏ qua ${res.skipped.length} đơn)` : '';
      toast.success(`Đã xử lý: ${parts.join(', ') || '0 đơn'}${skippedMsg}.`);
      setSelectedIds([]);
      invalidateAfterApproval();
    },
    onError: (err, _ids, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(ctx.listKey, ctx.prev);
      toast.error(getApiErrorMessage(err));
    },
  });

  const rejectMutation = useMutation({
    mutationFn: async () => {
      if (!rejectTarget) return;
      setBusyLeaveId(rejectTarget.id);
      await http.patch(`/leave-requests/${rejectTarget.id}/reject`, {
        reviewNote: rejectReason.trim(),
      });
    },
    onMutate: async () => {
      if (!rejectTarget) return undefined;
      await queryClient.cancelQueries({ queryKey: ['leave-requests'] });
      return optimisticallyRemovePendingIds([rejectTarget.id]);
    },
    onSuccess: () => {
      toast.success('Đã từ chối đơn xin nghỉ.');
      setRejectTarget(null);
      setRejectReason('');
      invalidateAfterApproval();
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(ctx.listKey, ctx.prev);
      toast.error(getApiErrorMessage(err));
    },
    onSettled: () => setBusyLeaveId(null),
  });

  const cancelMutation = useMutation({
    mutationFn: async (id: string) => {
      setBusyLeaveId(id);
      await http.patch(`/leave-requests/${id}/cancel`);
    },
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: ['leave-requests'] });
      return optimisticallyRemovePendingIds([id]);
    },
    onSuccess: () => {
      toast.success('Đã hủy đơn xin nghỉ.');
      invalidateAfterApproval();
    },
    onError: (err, _id, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(ctx.listKey, ctx.prev);
      toast.error(getApiErrorMessage(err));
    },
    onSettled: () => setBusyLeaveId(null),
  });

  // Optimistic toggle read/unread for instant 0ms UI feedback
  const toggleReadMutation = useMutation({
    mutationFn: async ({ id, markRead }: { id: string; markRead: boolean }) => {
      await http.patch(`/leave-requests/hr-notifications/${id}/${markRead ? 'read' : 'unread'}`);
    },
    onMutate: async ({ id, markRead }) => {
      await queryClient.cancelQueries({ queryKey: notifQueryKey });
      const prevList = queryClient.getQueryData<HrNotificationsResponse>(notifQueryKey);
      const prevBadge = queryClient.getQueryData<HrNotificationsResponse>([
        'hr-notifications-badge',
        user?.id,
      ]);

      const patchCounts = (counts: HrNotificationsResponse['counts'], cat: HrNotificationCategory) => {
        const delta = markRead ? -1 : 1;
        return {
          ...counts,
          unreadTotal: Math.max(0, counts.unreadTotal + delta),
          unreadLeave: cat === 'LEAVE' ? Math.max(0, counts.unreadLeave + delta) : counts.unreadLeave,
          unreadWorkShift:
            cat === 'WORK_SHIFT' ? Math.max(0, counts.unreadWorkShift + delta) : counts.unreadWorkShift,
          unreadOvertime:
            cat === 'OVERTIME' ? Math.max(0, counts.unreadOvertime + delta) : counts.unreadOvertime,
        };
      };

      const targetItem = prevList?.items.find((n) => n.id === id);
      if (prevList && targetItem && targetItem.isRead !== markRead) {
        queryClient.setQueryData<HrNotificationsResponse>(notifQueryKey, {
          ...prevList,
          items: prevList.items.map((n) =>
            n.id === id ? { ...n, isRead: markRead, readAt: markRead ? new Date().toISOString() : null } : n
          ),
          unreadCount: Math.max(0, prevList.unreadCount + (markRead ? -1 : 1)),
          counts: patchCounts(prevList.counts, targetItem.category),
        });
      }
      if (prevBadge && targetItem && targetItem.isRead !== markRead) {
        queryClient.setQueryData<HrNotificationsResponse>(
          ['hr-notifications-badge', user?.id],
          {
            ...prevBadge,
            unreadCount: Math.max(0, prevBadge.unreadCount + (markRead ? -1 : 1)),
            counts: patchCounts(prevBadge.counts, targetItem.category),
          }
        );
      }

      return { prevList, prevBadge };
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.prevList) queryClient.setQueryData(notifQueryKey, ctx.prevList);
      if (ctx?.prevBadge)
        queryClient.setQueryData(['hr-notifications-badge', user?.id], ctx.prevBadge);
      toast.error(getApiErrorMessage(err));
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['hr-notifications'] });
      void queryClient.invalidateQueries({ queryKey: ['hr-notifications-badge'] });
    },
  });

  const markCategoryReadMutation = useMutation({
    mutationFn: async (category: HrNotificationCategory) => {
      const f = notifFilters[category];
      await http.patch('/leave-requests/hr-notifications/read-all', {
        category,
        ...(f.departmentId ? { departmentId: f.departmentId } : {}),
      });
    },
    onMutate: async (category) => {
      await queryClient.cancelQueries({ queryKey: notifQueryKey });
      const prevList = queryClient.getQueryData<HrNotificationsResponse>(notifQueryKey);
      const prevBadge = queryClient.getQueryData<HrNotificationsResponse>([
        'hr-notifications-badge',
        user?.id,
      ]);

      const zeroCategory = (counts: HrNotificationsResponse['counts']) => {
        const sub =
          category === 'LEAVE'
            ? counts.unreadLeave
            : category === 'WORK_SHIFT'
              ? counts.unreadWorkShift
              : counts.unreadOvertime;
        return {
          ...counts,
          unreadTotal: Math.max(0, counts.unreadTotal - sub),
          unreadLeave: category === 'LEAVE' ? 0 : counts.unreadLeave,
          unreadWorkShift: category === 'WORK_SHIFT' ? 0 : counts.unreadWorkShift,
          unreadOvertime: category === 'OVERTIME' ? 0 : counts.unreadOvertime,
        };
      };

      if (prevList && activeNotifCategory === category) {
        queryClient.setQueryData<HrNotificationsResponse>(notifQueryKey, {
          ...prevList,
          items: prevList.items.map((n) => ({
            ...n,
            isRead: true,
            readAt: n.readAt ?? new Date().toISOString(),
          })),
          counts: zeroCategory(prevList.counts),
          unreadCount: zeroCategory(prevList.counts).unreadTotal,
        });
      }
      if (prevBadge) {
        const nextCounts = zeroCategory(prevBadge.counts);
        queryClient.setQueryData<HrNotificationsResponse>(
          ['hr-notifications-badge', user?.id],
          {
            ...prevBadge,
            counts: nextCounts,
            unreadCount: nextCounts.unreadTotal,
          }
        );
      }

      return { prevList, prevBadge };
    },
    onSuccess: (_data, category) => {
      const label =
        category === 'LEAVE'
          ? 'thông báo lịch nghỉ'
          : category === 'WORK_SHIFT'
            ? 'thông báo ca đi làm'
            : 'thông báo tăng ca';
      toast.success(`Đã đánh dấu đã đọc tất cả ${label}.`);
    },
    onError: (err, _cat, ctx) => {
      if (ctx?.prevList) queryClient.setQueryData(notifQueryKey, ctx.prevList);
      if (ctx?.prevBadge)
        queryClient.setQueryData(['hr-notifications-badge', user?.id], ctx.prevBadge);
      toast.error(getApiErrorMessage(err));
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['hr-notifications'] });
      void queryClient.invalidateQueries({ queryKey: ['hr-notifications-badge'] });
    },
  });

  const counts = notifData?.counts ?? notifBadgeData?.counts ?? {
    unreadTotal: 0,
    unreadLeave: 0,
    unreadWorkShift: 0,
    unreadOvertime: 0,
    totalLeave: 0,
    totalWorkShift: 0,
    totalOvertime: 0,
  };

  const pendingTotal = (leaveData?.counts.pendingHr ?? 0) + (leaveData?.counts.pendingDept ?? 0);
  const showOtTab =
    canReceiveOvertimeNotif && (canViewOvertime || counts.totalOvertime > 0 || counts.unreadOvertime > 0);
  const isFetchingAny = fetchingLeaves || fetchingNotifs || fetchingNotifBadge;

  const activeCategoryUnread =
    activeNotifCategory === 'LEAVE'
      ? counts.unreadLeave
      : activeNotifCategory === 'WORK_SHIFT'
        ? counts.unreadWorkShift
        : activeNotifCategory === 'OVERTIME'
          ? counts.unreadOvertime
          : 0;

  const applyQuickDate = (preset: 'today' | 'week') => {
    const range =
      preset === 'today'
        ? { from: getTodayVN(), to: getTodayVN() }
        : getCurrentWeekRangeVN();
    if (activeNotifCategory) {
      updateNotifFilter(activeNotifCategory, { fromDate: range.from, toDate: range.to });
    } else {
      setApprovalFromDate(range.from);
      setApprovalToDate(range.to);
    }
  };

  const hasActiveNotifFilter = Boolean(
    currentFilter &&
      (currentFilter.departmentId ||
        currentFilter.isRead !== 'all' ||
        currentFilter.fromDate ||
        currentFilter.toDate ||
        currentFilter.shiftCode.trim() ||
        currentFilter.search.trim())
  );

  const hasActiveApprovalFilter = Boolean(
    approvalDeptId || approvalFromDate || approvalToDate || approvalSearch.trim()
  );

  return (
    <div className="flex h-full flex-col overflow-x-hidden overflow-y-hidden bg-zinc-50/40">
      {/* Mobile Compact 1-Row Header */}
      <header className="flex h-12 items-center justify-between gap-2 border-b border-zinc-200 bg-white px-3 shrink-0 md:hidden">
        <div className="flex items-center gap-1.5 min-w-0">
          <FileCheck2 className="h-4 w-4 text-emerald-700 shrink-0" />
          <span className="truncate text-sm font-bold text-zinc-950">Duyệt &amp; TB</span>
          {counts.unreadTotal > 0 && (
            <Badge tone="warning" className="tabular-nums text-[10px] px-1.5 py-0.5">
              {counts.unreadTotal}
            </Badge>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            variant="outline"
            onClick={invalidateAll}
            className="h-9 w-9 p-0"
            title="Làm mới"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', isFetchingAny && 'animate-spin')} />
          </Button>
          <MobileFilterSheet
            title="Bộ lọc Duyệt & Thông báo"
            activeCount={
              mainTab === 'APPROVALS'
                ? (approvalDeptId ? 1 : 0) +
                  (approvalFromDate || approvalToDate ? 1 : 0) +
                  (approvalSearch.trim() ? 1 : 0)
                : currentFilter
                  ? (currentFilter.departmentId ? 1 : 0) +
                    (currentFilter.isRead !== 'all' ? 1 : 0) +
                    (currentFilter.fromDate || currentFilter.toDate ? 1 : 0) +
                    (currentFilter.search.trim() ? 1 : 0)
                  : 0
            }
            onReset={() => {
              if (mainTab === 'APPROVALS') {
                setApprovalDeptId('');
                setApprovalFromDate('');
                setApprovalToDate('');
                setApprovalSearch('');
              } else if (activeNotifCategory) {
                resetNotifFilter(activeNotifCategory);
              }
            }}
          >
            {mainTab === 'APPROVALS' ? (
              <>
                <Input
                  value={approvalSearch}
                  onChange={(e) => setApprovalSearch(e.target.value)}
                  placeholder="Tìm tên, mã NV, lý do..."
                  className="h-10 text-xs"
                />
                {canViewAllDepts && (
                  <Select
                    value={approvalDeptId}
                    onChange={(e) => setApprovalDeptId(e.target.value)}
                    className="h-10 w-full text-xs"
                  >
                    <option value="">Tất cả bộ phận</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.code} — {d.name}
                      </option>
                    ))}
                  </Select>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <DateInputDMY
                    value={approvalFromDate}
                    allowEmpty
                    onChange={setApprovalFromDate}
                    className="h-10 text-xs"
                    ariaLabel="Từ ngày"
                  />
                  <DateInputDMY
                    value={approvalToDate}
                    allowEmpty
                    onChange={setApprovalToDate}
                    className="h-10 text-xs"
                    ariaLabel="Đến ngày"
                  />
                </div>
              </>
            ) : activeNotifCategory && currentFilter ? (
              <>
                <Input
                  value={currentFilter.search}
                  onChange={(e) =>
                    updateNotifFilter(activeNotifCategory, { search: e.target.value, limit: 50 })
                  }
                  placeholder="Tìm NV, người thao tác..."
                  className="h-10 text-xs"
                />
                {canViewAllDepts && (
                  <Select
                    value={currentFilter.departmentId}
                    onChange={(e) =>
                      updateNotifFilter(activeNotifCategory, { departmentId: e.target.value, limit: 50 })
                    }
                    className="h-10 w-full text-xs"
                  >
                    <option value="">Tất cả bộ phận</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.code} — {d.name}
                      </option>
                    ))}
                  </Select>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <DateInputDMY
                    value={currentFilter.fromDate}
                    allowEmpty
                    onChange={(val) =>
                      updateNotifFilter(activeNotifCategory, { fromDate: val, limit: 50 })
                    }
                    className="h-10 text-xs"
                    ariaLabel="Từ ngày"
                  />
                  <DateInputDMY
                    value={currentFilter.toDate}
                    allowEmpty
                    onChange={(val) =>
                      updateNotifFilter(activeNotifCategory, { toDate: val, limit: 50 })
                    }
                    className="h-10 text-xs"
                    ariaLabel="Đến ngày"
                  />
                </div>
              </>
            ) : null}
          </MobileFilterSheet>
        </div>
      </header>

      {/* Desktop Header */}
      <header className="hidden md:flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 bg-white px-4 py-3 sm:px-6 shrink-0">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <h1 className="text-base font-semibold tracking-tight text-zinc-950 flex items-center gap-2">
            <FileCheck2 className="h-4 w-4 text-emerald-700 shrink-0" />
            <span>Duyệt &amp; Thông báo Lịch làm việc</span>
          </h1>
          {canApproveLeave && (leaveData?.pendingForMeCount ?? 0) > 0 && (
            <Badge tone="danger" className="tabular-nums">
              {leaveData?.pendingForMeCount} chờ duyệt
            </Badge>
          )}
          {counts.unreadTotal > 0 && (
            <Badge tone="warning" className="tabular-nums">
              {counts.unreadTotal} thông báo mới
            </Badge>
          )}
        </div>

        <div className="flex items-center gap-2">
          {pushState === 'subscribed' ? (
            <button
              type="button"
              onClick={() => navigate('/profile')}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100 cursor-pointer"
              title="Quản lý tùy chọn thông báo đẩy"
            >
              <BellRing className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Đã bật đẩy</span>
            </button>
          ) : pushConfig?.configured && (pushState === 'prompt' || pushState === 'ios-pwa-required') ? (
            <Button
              size="sm"
              variant="outline"
              disabled={busyPush}
              onClick={() => void handleQuickEnablePush()}
              className="h-8 gap-1.5 border-amber-300 bg-amber-50 text-xs text-amber-900 hover:bg-amber-100"
            >
              {busyPush ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <BellRing className="h-3.5 w-3.5" />
              )}
              <span>Bật thông báo đẩy</span>
            </Button>
          ) : null}

          <Button
            size="sm"
            variant="outline"
            onClick={invalidateAll}
            className="h-8 gap-1.5 text-xs"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', isFetchingAny && 'animate-spin')} />
            <span>Làm mới</span>
          </Button>
        </div>
      </header>

      {/* Main Separated Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto border-b border-zinc-200 bg-white px-4 py-2 sm:px-6 shrink-0">
        {canViewLeaveTab && (
          <MainTabButton
            active={mainTab === 'APPROVALS'}
            onClick={() => selectMainTab('APPROVALS')}
            icon={FileCheck2}
            label="Duyệt đơn nghỉ"
            count={pendingTotal}
            activeClass="bg-emerald-600 text-white shadow-2xs"
            badgeAlertClass="bg-red-600 text-white"
          />
        )}
        {canReceiveLeaveNotif && (
          <MainTabButton
            active={mainTab === 'LEAVE_NOTIFS'}
            onClick={() => selectMainTab('LEAVE_NOTIFS')}
            icon={CalendarOff}
            label="Thông báo lịch nghỉ"
            count={counts.unreadLeave}
            activeClass="bg-amber-600 text-white shadow-2xs"
            badgeAlertClass="bg-amber-500 text-white"
          />
        )}
        {canReceiveWorkNotif && (
          <MainTabButton
            active={mainTab === 'WORK_NOTIFS'}
            onClick={() => selectMainTab('WORK_NOTIFS')}
            icon={CalendarCheck2}
            label="Thông báo ca đi làm"
            count={counts.unreadWorkShift}
            activeClass="bg-sky-600 text-white shadow-2xs"
            badgeAlertClass="bg-sky-600 text-white"
          />
        )}
        {showOtTab && (
          <MainTabButton
            active={mainTab === 'OT_NOTIFS'}
            onClick={() => selectMainTab('OT_NOTIFS')}
            icon={Clock}
            label="Thông báo tăng ca"
            count={counts.unreadOvertime}
            activeClass="bg-indigo-600 text-white shadow-2xs"
            badgeAlertClass="bg-indigo-600 text-white"
          />
        )}
      </div>

      {/* Filter Toolbar */}
      {mainTab === 'APPROVALS' ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 bg-white/90 px-4 py-2 sm:px-6 shrink-0">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { key: 'PENDING', label: 'Chờ duyệt', count: pendingTotal },
                { key: 'APPROVED', label: 'Đã duyệt', count: leaveData?.counts.approved ?? 0 },
                { key: 'HISTORY', label: 'Từ chối / Đã hủy', count: leaveData?.counts.rejected ?? 0 },
              ] as Array<{ key: ApprovalSubTab; label: string; count: number }>
            ).map((s) => (
              <button
                key={s.key}
                type="button"
                onClick={() => setApprovalSubTab(s.key)}
                className={cn(
                  'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer',
                  approvalSubTab === s.key
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                    : 'border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50'
                )}
              >
                <span>{s.label}</span>
                <span className="tabular-nums opacity-75">({s.count})</span>
              </button>
            ))}
          </div>

          <div className="hidden md:flex flex-wrap items-center gap-1.5">
            {canViewAllDepts && (
              <Select
                value={approvalDeptId}
                onChange={(e) => setApprovalDeptId(e.target.value)}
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
            <DateInputDMY
              value={approvalFromDate}
              allowEmpty
              onChange={setApprovalFromDate}
              className="h-8 w-36 text-xs"
              title="Từ ngày"
              ariaLabel="Từ ngày"
            />
            <DateInputDMY
              value={approvalToDate}
              allowEmpty
              onChange={setApprovalToDate}
              className="h-8 w-36 text-xs"
              title="Đến ngày"
              ariaLabel="Đến ngày"
            />
            <Button size="sm" variant="outline" className="h-8 px-2 text-[11px]" onClick={() => applyQuickDate('today')}>
              Hôm nay
            </Button>
            <Button size="sm" variant="outline" className="h-8 px-2 text-[11px]" onClick={() => applyQuickDate('week')}>
              Tuần này
            </Button>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-400" />
              <Input
                value={approvalSearch}
                onChange={(e) => setApprovalSearch(e.target.value)}
                placeholder="Tìm tên, mã NV, lý do..."
                className="h-8 w-44 pl-8 text-xs"
              />
            </div>
            {hasActiveApprovalFilter && (
              <Button
                size="sm"
                variant="ghost"
                className="h-8 px-2 text-xs text-zinc-500"
                onClick={() => {
                  setApprovalDeptId('');
                  setApprovalFromDate('');
                  setApprovalToDate('');
                  setApprovalSearch('');
                }}
              >
                <RotateCcw className="h-3 w-3" />
                <span>Xóa lọc</span>
              </Button>
            )}
          </div>
        </div>
      ) : activeNotifCategory && currentFilter ? (
        <div
          className={cn(
            'flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2 sm:px-6 shrink-0',
            activeNotifCategory === 'LEAVE'
              ? 'border-amber-200/80 bg-amber-50/40'
              : activeNotifCategory === 'WORK_SHIFT'
                ? 'border-sky-200/80 bg-sky-50/40'
                : 'border-indigo-200/80 bg-indigo-50/40'
          )}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { key: 'all', label: 'Tất cả' },
                { key: 'unread', label: `Chưa đọc (${activeCategoryUnread})` },
                { key: 'read', label: 'Đã đọc' },
              ] as Array<{ key: ReadFilter; label: string }>
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => updateNotifFilter(activeNotifCategory, { isRead: opt.key, limit: 50 })}
                className={cn(
                  'rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer',
                  currentFilter.isRead === opt.key
                    ? activeNotifCategory === 'LEAVE'
                      ? 'border-amber-500 bg-amber-100 text-amber-900'
                      : activeNotifCategory === 'WORK_SHIFT'
                        ? 'border-sky-500 bg-sky-100 text-sky-900'
                        : 'border-indigo-500 bg-indigo-100 text-indigo-900'
                    : 'border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50'
                )}
              >
                {opt.label}
              </button>
            ))}

            {activeCategoryUnread > 0 && canMarkNotifRead && (
              <Button
                size="sm"
                variant="outline"
                className="h-7 gap-1 bg-white px-2.5 text-[11px]"
                onClick={() => markCategoryReadMutation.mutate(activeNotifCategory)}
                disabled={markCategoryReadMutation.isPending}
              >
                <CheckCheck className="h-3.5 w-3.5 text-emerald-700" />
                <span>Đã đọc tab này</span>
              </Button>
            )}
          </div>

          <div className="hidden md:flex flex-wrap items-center gap-1.5">
            {canViewAllDepts && (
              <Select
                value={currentFilter.departmentId}
                onChange={(e) =>
                  updateNotifFilter(activeNotifCategory, { departmentId: e.target.value, limit: 50 })
                }
                className="h-8 w-40 bg-white text-xs"
              >
                <option value="">Tất cả bộ phận</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} — {d.name}
                  </option>
                ))}
              </Select>
            )}

            {activeNotifCategory === 'LEAVE' ? (
              <Select
                value={currentFilter.shiftCode}
                onChange={(e) =>
                  updateNotifFilter('LEAVE', { shiftCode: e.target.value, limit: 50 })
                }
                className="h-8 w-28 bg-white text-xs"
              >
                <option value="">Mọi mã nghỉ</option>
                {LEAVE_CODE_OPTIONS.map((code) => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </Select>
            ) : activeNotifCategory === 'WORK_SHIFT' ? (
              <Input
                value={currentFilter.shiftCode}
                onChange={(e) =>
                  updateNotifFilter('WORK_SHIFT', { shiftCode: e.target.value, limit: 50 })
                }
                placeholder="Mã ca (HC, Ca 1...)"
                className="h-8 w-32 bg-white text-xs"
              />
            ) : null}

            <DateInputDMY
              value={currentFilter.fromDate}
              allowEmpty
              onChange={(val) =>
                updateNotifFilter(activeNotifCategory, { fromDate: val, limit: 50 })
              }
              className="h-8 w-36 bg-white text-xs"
              title="Từ ngày"
              ariaLabel="Từ ngày"
            />
            <DateInputDMY
              value={currentFilter.toDate}
              allowEmpty
              onChange={(val) =>
                updateNotifFilter(activeNotifCategory, { toDate: val, limit: 50 })
              }
              className="h-8 w-36 bg-white text-xs"
              title="Đến ngày"
              ariaLabel="Đến ngày"
            />
            <Button
              size="sm"
              variant="outline"
              className="h-8 bg-white px-2 text-[11px]"
              onClick={() => applyQuickDate('today')}
            >
              Hôm nay
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-8 bg-white px-2 text-[11px]"
              onClick={() => applyQuickDate('week')}
            >
              Tuần này
            </Button>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-400" />
              <Input
                value={currentFilter.search}
                onChange={(e) =>
                  updateNotifFilter(activeNotifCategory, { search: e.target.value, limit: 50 })
                }
                placeholder="Tìm NV, người thao tác..."
                className="h-8 w-44 bg-white pl-8 text-xs"
              />
            </div>
            {hasActiveNotifFilter && (
              <Button
                size="sm"
                variant="ghost"
                className="h-8 px-2 text-xs text-zinc-600"
                onClick={() => resetNotifFilter(activeNotifCategory)}
              >
                <RotateCcw className="h-3 w-3" />
                <span>Xóa lọc</span>
              </Button>
            )}
          </div>
        </div>
      ) : null}

      {/* Main Content */}
      <div className="flex-1 overflow-auto p-4 sm:p-6 pb-24 md:pb-6">
        {mainTab === 'APPROVALS' ? (
          loadingLeaves && !leaveData ? (
            <div className="py-12 text-center text-xs text-zinc-500">Đang tải danh sách đơn nghỉ...</div>
          ) : filteredLeaveItems.length === 0 ? (
            <div className="mx-auto max-w-md rounded-lg border border-dashed border-zinc-300 bg-white p-8 text-center">
              <Clock3 className="mx-auto h-7 w-7 text-zinc-300" />
              <div className="mt-2 text-sm font-medium text-zinc-800">Không có đơn nghỉ nào ở mục này</div>
            </div>
          ) : (
            <div className="mx-auto max-w-5xl space-y-2.5">
              {/* Batch Approve Toolbar */}
              {approvalSubTab === 'PENDING' && approvableIds.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3.5 py-2 text-xs">
                  <label className="inline-flex items-center gap-2 font-medium text-emerald-950 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={selectedIds.length === approvableIds.length && approvableIds.length > 0}
                      onChange={toggleSelectAll}
                      className="h-3.5 w-3.5 accent-emerald-700"
                    />
                    <span>
                      Chọn tất cả ({approvableIds.length} đơn)
                    </span>
                  </label>
                  {selectedIds.length > 0 && (
                    <Button
                      size="sm"
                      className="h-7 bg-emerald-700 text-xs hover:bg-emerald-800"
                      disabled={batchApproveMutation.isPending}
                      onClick={() => batchApproveMutation.mutate(selectedIds)}
                    >
                      {batchApproveMutation.isPending ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      )}
                      <span>Duyệt đã chọn ({selectedIds.length})</span>
                    </Button>
                  )}
                </div>
              )}

              <div className={cn('space-y-2.5 transition-opacity', fetchingLeaves && 'opacity-70')}>
                {filteredLeaveItems.map((item) => {
                  const meta = STATUS_META[item.status];
                  const codeLabel =
                    OFF_CODE_LABELS[item.requestedShiftCode.toUpperCase()] ?? item.requestedShiftCode;
                  const isApproved = item.status === 'APPROVED';
                  const approver = item.deptReviewedBy ?? item.hrReviewedBy;
                  const approvedAt = item.deptReviewedAt ?? item.hrReviewedAt;
                  const approveNote = item.deptReviewNote ?? item.hrReviewNote;
                  const isRowApprovable = canApproveItem(item);
                  const isRowBusy = busyLeaveId === item.id;
                  const checked = selectedIds.includes(item.id);

                  return (
                    <div
                      key={item.id}
                      className={cn(
                        'rounded-lg border bg-white p-3.5 shadow-2xs transition-colors',
                        checked ? 'border-emerald-500 ring-1 ring-emerald-200' : 'border-zinc-200 hover:border-emerald-300'
                      )}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5 min-w-0 flex-1">
                          {approvalSubTab === 'PENDING' && isRowApprovable && (
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleSelectId(item.id)}
                              className="mt-1 h-3.5 w-3.5 shrink-0 accent-emerald-700 cursor-pointer"
                            />
                          )}
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-semibold text-zinc-950">
                                {item.employee.fullName}
                              </span>
                              <span className="font-mono text-xs text-zinc-500">
                                #{item.employee.employeeCode}
                              </span>
                              <Badge tone="neutral">{item.department.code}</Badge>
                              <Badge tone={meta.tone}>{meta.label}</Badge>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-600">
                              <span>
                                Ngày nghỉ:{' '}
                                <strong className="text-zinc-900">
                                  {formatDateDMY(item.workDate)}
                                </strong>{' '}
                                (Tuần {String(item.weekNumber).padStart(2, '0')})
                              </span>
                              <span>·</span>
                              <strong className="rounded border border-orange-200 bg-orange-50 px-1.5 py-0.5 text-orange-800">
                                {item.requestedShiftCode} — {codeLabel}
                              </strong>
                              {item.compOffHours != null && item.compOffHours > 0 && (
                                <Badge tone="info">
                                  {item.compOffHours}h ·{' '}
                                  {item.compOffSession === 'MORNING'
                                    ? 'Buổi sáng'
                                    : item.compOffSession === 'AFTERNOON'
                                      ? 'Buổi chiều'
                                      : 'Cả ngày'}
                                </Badge>
                              )}
                              {item.previousShiftCode && (
                                <span className="text-zinc-500">
                                  · Ca cũ: <strong>{item.previousShiftCode}</strong>
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          {isRowApprovable && (
                            <Button
                              size="sm"
                              className={cn(
                                canHrConfirmLeave
                                  ? 'bg-emerald-700 hover:bg-emerald-800'
                                  : 'bg-sky-700 hover:bg-sky-800'
                              )}
                              disabled={isRowBusy || batchApproveMutation.isPending}
                              onClick={() => approveMutation.mutate(item.id)}
                            >
                              {isRowBusy && approveMutation.isPending ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <CheckCircle2 className="h-3.5 w-3.5" />
                              )}
                              <span>
                                {canHrConfirmLeave
                                  ? 'Xác nhận duyệt (HCNS)'
                                  : 'Chuyển HCNS duyệt'}
                              </span>
                            </Button>
                          )}
                          {!isRowApprovable &&
                            item.status === 'PENDING_HR' &&
                            !canHrConfirmLeave && (
                              <span className="rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-800">
                                Chờ HCNS xác nhận
                              </span>
                            )}
                          {isRowApprovable && (
                            <Button
                              variant="outline"
                              size="sm"
                              className="border-red-200 text-red-700 hover:bg-red-50"
                              disabled={isRowBusy}
                              onClick={() => {
                                setRejectTarget(item);
                                setRejectReason('');
                              }}
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              <span>Từ chối</span>
                            </Button>
                          )}
                          {canCancelItem(item) && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-zinc-500"
                              disabled={isRowBusy}
                              onClick={() => {
                                if (window.confirm('Hủy đơn xin nghỉ này?')) {
                                  cancelMutation.mutate(item.id);
                                }
                              }}
                            >
                              <Ban className="h-3.5 w-3.5" />
                              <span>Hủy</span>
                            </Button>
                          )}
                        </div>
                      </div>

                      <div className="mt-2 rounded-md border border-zinc-200/80 bg-zinc-50 px-3 py-1.5 text-xs text-zinc-800">
                        <span className="font-semibold text-zinc-600">Lý do: </span>
                        {item.reason}
                      </div>

                      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-500">
                        <span>
                          Tạo bởi <strong>{item.requestedBy?.fullName ?? 'Hệ thống'}</strong> (
                          {formatDateTimeVN(item.createdAt)})
                        </span>
                        <ArrowRight className="h-3 w-3 text-zinc-400" />
                        <span
                          className={
                            isApproved
                              ? 'font-medium text-emerald-700'
                              : item.status === 'REJECTED'
                                ? 'font-medium text-red-700'
                                : 'font-medium text-amber-700'
                          }
                        >
                          {isApproved && approver
                            ? `Đã duyệt bởi ${approver.fullName} (${formatDateTimeVN(approvedAt)})`
                            : item.status === 'REJECTED'
                              ? `Từ chối bởi ${approver?.fullName ?? 'Quản lý'}`
                              : item.status === 'CANCELLED'
                                ? 'Đã hủy'
                                : 'Đang chờ duyệt'}
                          {approveNote ? ` — "${approveNote}"` : ''}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )
        ) : activeNotifCategory && currentFilter ? (
          <div className="mx-auto max-w-5xl space-y-2.5">
            {loadingNotifs && !notifData ? (
              <div className="py-12 text-center text-xs text-zinc-500">Đang tải thông báo...</div>
            ) : (notifData?.items ?? []).length === 0 ? (
              <div className="rounded-lg border border-dashed border-zinc-300 bg-white p-10 text-center">
                {activeNotifCategory === 'LEAVE' ? (
                  <CalendarOff className="mx-auto h-7 w-7 text-amber-300" />
                ) : activeNotifCategory === 'WORK_SHIFT' ? (
                  <CalendarCheck2 className="mx-auto h-7 w-7 text-sky-300" />
                ) : (
                  <Clock className="mx-auto h-7 w-7 text-indigo-300" />
                )}
                <div className="mt-2 text-sm font-medium text-zinc-800">
                  Chưa có thông báo{' '}
                  {activeNotifCategory === 'LEAVE'
                    ? 'lịch nghỉ'
                    : activeNotifCategory === 'WORK_SHIFT'
                      ? 'ca đi làm'
                      : 'tăng ca'}{' '}
                  phù hợp
                </div>
              </div>
            ) : (
              <>
                <div
                  className={cn(
                    'flex items-center justify-between text-[11px] text-zinc-500 px-0.5 transition-opacity',
                    fetchingNotifs && 'opacity-70'
                  )}
                >
                  <span>
                    Hiển thị <strong>{notifData?.items.length ?? 0}</strong> /{' '}
                    <strong>{notifData?.total ?? 0}</strong> thông báo
                  </span>
                </div>

                <div className={cn('space-y-2 transition-opacity', fetchingNotifs && 'opacity-70')}>
                  {(notifData?.items ?? []).map((notif) => (
                    <NotificationCard
                      key={notif.id}
                      notif={notif}
                      canMarkRead={canMarkNotifRead}
                      onToggleRead={(markRead) =>
                        toggleReadMutation.mutate({ id: notif.id, markRead })
                      }
                      onOpenTarget={() => {
                        if (notif.category === 'OVERTIME') {
                          navigate('/overtime');
                        } else {
                          navigate(buildScheduleLink(notif));
                        }
                      }}
                    />
                  ))}
                </div>

                {notifData?.hasMore && (
                  <div className="pt-2 text-center">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        updateNotifFilter(activeNotifCategory, {
                          limit: currentFilter.limit + 50,
                        })
                      }
                      disabled={fetchingNotifs}
                    >
                      {fetchingNotifs && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      <span>
                        Tải thêm (còn {Math.max(0, (notifData.total ?? 0) - notifData.items.length)}{' '}
                        thông báo)
                      </span>
                    </Button>
                  </div>
                )}
              </>
            )}
          </div>
        ) : null}
      </div>

      {/* Reject Reason Modal */}
      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title={`Từ chối đơn nghỉ — ${rejectTarget?.employee.fullName ?? ''}`}
        description="Vui lòng nhập rõ lý do từ chối."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            rejectMutation.mutate();
          }}
          className="space-y-3"
        >
          <textarea
            required
            minLength={3}
            rows={3}
            autoFocus
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="Nhập lý do từ chối..."
            className="w-full rounded-md border border-zinc-300 px-3 py-2 text-xs text-zinc-950 focus:border-red-500 focus:outline-none"
          />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setRejectTarget(null)}>
              Đóng
            </Button>
            <Button
              type="submit"
              variant="danger"
              disabled={rejectMutation.isPending || rejectReason.trim().length < 3}
            >
              {rejectMutation.isPending ? 'Đang xử lý...' : 'Xác nhận từ chối'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

function MainTabButton({
  active,
  onClick,
  icon: Icon,
  label,
  count,
  activeClass,
  badgeAlertClass,
}: {
  active: boolean;
  onClick: () => void;
  icon: typeof FileCheck2;
  label: string;
  count: number;
  activeClass: string;
  badgeAlertClass: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer',
        active ? activeClass : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200/70'
      )}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" />
      <span>{label}</span>
      <span
        className={cn(
          'rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none tabular-nums',
          active
            ? 'bg-white/25 text-white'
            : count > 0
              ? badgeAlertClass
              : 'bg-white text-zinc-600'
        )}
      >
        {count}
      </span>
    </button>
  );
}

function NotificationCard({
  notif,
  canMarkRead,
  onToggleRead,
  onOpenTarget,
}: {
  notif: HrNotificationItem;
  canMarkRead: boolean;
  onToggleRead: (markRead: boolean) => void;
  onOpenTarget: () => void;
}) {
  const isLeave = notif.category === 'LEAVE';
  const isWork = notif.category === 'WORK_SHIFT';
  const eventLabel = EVENT_LABEL_MAP[notif.eventType] ?? (isLeave ? 'Lịch nghỉ' : isWork ? 'Ca làm việc' : 'Tăng ca');

  const unreadStyle = isLeave
    ? 'border-amber-300 bg-amber-50/70 shadow-2xs'
    : isWork
      ? 'border-sky-300 bg-sky-50/70 shadow-2xs'
      : 'border-indigo-300 bg-indigo-50/70 shadow-2xs';

  const shiftPillStyle = isLeave
    ? 'border-amber-300 bg-amber-100/80 text-amber-950'
    : isWork
      ? 'border-sky-300 bg-sky-100/80 text-sky-950'
      : 'border-indigo-300 bg-indigo-100/80 text-indigo-950';

  const hasTransition = notif.oldShiftCode !== null || notif.shiftCode !== null;

  return (
    <div
      className={cn(
        'flex flex-wrap items-start justify-between gap-3 rounded-lg border px-3.5 py-3 transition-colors',
        notif.isRead ? 'border-zinc-200 bg-white text-zinc-700' : `${unreadStyle} text-zinc-950`
      )}
    >
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-1.5">
          {!notif.isRead && (
            <span
              className={cn(
                'h-2 w-2 rounded-full shrink-0',
                isLeave ? 'bg-amber-500' : isWork ? 'bg-sky-500' : 'bg-indigo-500'
              )}
              title="Chưa đọc"
            />
          )}
          <Badge tone={isLeave ? 'warning' : isWork ? 'info' : 'neutral'}>{eventLabel}</Badge>
          {notif.departmentCode && <Badge tone="neutral">{notif.departmentCode}</Badge>}
          {hasTransition && (
            <span
              className={cn(
                'inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[11px] font-semibold leading-none',
                shiftPillStyle
              )}
            >
              <span>{notif.oldShiftCode || 'Trống'}</span>
              <ArrowRight className="h-2.5 w-2.5 opacity-70" />
              <span>{notif.shiftCode || 'Trống'}</span>
            </span>
          )}
          {notif.workDate && (
            <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[11px] font-medium text-zinc-800 tabular-nums">
              {formatDateDMY(notif.workDate)}
            </span>
          )}
          <span
            className="text-[11px] text-zinc-500 tabular-nums"
            title={formatDateTimeVN(notif.createdAt)}
          >
            {formatRelativeVN(notif.createdAt)}
          </span>
        </div>

        <div className={cn('text-xs text-zinc-950', !notif.isRead ? 'font-semibold' : 'font-medium')}>
          {formatEmbeddedDatesToDMY(notif.title)}
        </div>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-600">
          <span>{formatEmbeddedDatesToDMY(notif.message)}</span>
          <span className="text-[11px] text-zinc-400">
            · Người thao tác: <strong className="text-zinc-600">{notif.actorName}</strong>
          </span>
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <Button
          size="sm"
          variant="ghost"
          className="h-7 px-2 text-[11px] text-zinc-600 hover:text-zinc-950"
          onClick={onOpenTarget}
          title={notif.category === 'OVERTIME' ? 'Mở trang Tăng ca' : 'Mở đúng tuần trên Lịch chia ca'}
        >
          <ExternalLink className="h-3 w-3" />
          <span>{notif.category === 'OVERTIME' ? 'Tăng ca' : 'Mở lịch'}</span>
        </Button>
        {canMarkRead &&
          (notif.isRead ? (
            <Button
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-[11px] text-zinc-500 hover:text-zinc-800"
              onClick={() => onToggleRead(false)}
              title="Đánh dấu chưa đọc"
            >
              <Undo2 className="h-3 w-3" />
              <span>Chưa xem</span>
            </Button>
          ) : (
            <Button
              size="sm"
              variant="outline"
              className="h-7 bg-white px-2.5 text-[11px]"
              onClick={() => onToggleRead(true)}
            >
              Đã xem
            </Button>
          ))}
      </div>
    </div>
  );
}
