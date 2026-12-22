import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  XCircle,
  Clock3,
  Search,
  Ban,
  ArrowRight,
  FileCheck2,
  Bell,
  CheckCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import { http, getApiErrorMessage } from '@/api/http';
import { hasPermission } from '@/lib/permissions';
import { useAuth } from '@/stores/auth.context';
import type { Department, HrNotificationItem, LeaveRequestItem, LeaveRequestStatus } from '@/types';
import { OFF_CODE_LABELS } from '@/lib/shiftFormula';
import { Badge, Button, Input, Modal, Select } from '@/components/ui/primitives';
import { cn } from '@/lib/utils';

type TabKey = 'PENDING' | 'APPROVED' | 'HISTORY' | 'NOTIFICATIONS';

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

function formatDateTimeVN(iso: string | null) {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function LeaveApprovalsPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();

  const canApproveLeave = hasPermission(user, 'leave_requests.approve');
  const canViewAllDepts =
    hasPermission(user, 'leave_requests.approve_all_depts') ||
    hasPermission(user, 'employees.view_all_depts');
  const canSeeHrNotifications =
    user?.role === 'ADMIN' ||
    user?.role === 'HR_MANAGER' ||
    hasPermission(user, 'notifications.view_hr') ||
    hasPermission(user, 'leave_requests.approve_all_depts');

  const initialTab = (searchParams.get('tab') as TabKey) || 'PENDING';
  const [tab, setTab] = useState<TabKey>(
    initialTab === 'NOTIFICATIONS' && canSeeHrNotifications ? 'NOTIFICATIONS' : initialTab
  );
  const [departmentId, setDepartmentId] = useState('');
  const [search, setSearch] = useState('');
  const [rejectTarget, setRejectTarget] = useState<LeaveRequestItem | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  useEffect(() => {
    const paramTab = searchParams.get('tab');
    if (
      paramTab &&
      (['PENDING', 'APPROVED', 'HISTORY', 'NOTIFICATIONS'] as TabKey[]).includes(paramTab as TabKey)
    ) {
      if (paramTab !== 'NOTIFICATIONS' || canSeeHrNotifications) {
        setTab(paramTab as TabKey);
      }
    }
  }, [searchParams, canSeeHrNotifications]);

  const selectTab = (next: TabKey) => {
    setTab(next);
    if (next === 'NOTIFICATIONS') {
      setSearchParams({ tab: 'NOTIFICATIONS' });
    } else {
      setSearchParams({});
    }
  };

  const { data: departments = [] } = useQuery<Department[]>({
    queryKey: ['departments-list'],
    queryFn: async () => {
      const res = await http.get('/departments');
      return res.data.data;
    },
    enabled: canViewAllDepts,
  });

  const statusParam =
    tab === 'PENDING' ? undefined : tab === 'APPROVED' ? 'APPROVED' : undefined;

  const { data, isLoading } = useQuery<{
    items: LeaveRequestItem[];
    pendingForMeCount: number;
    counts: { pendingDept: number; pendingHr: number; approved: number; rejected: number };
  }>({
    queryKey: ['leave-requests', tab, departmentId, search],
    queryFn: async () => {
      const res = await http.get('/leave-requests', {
        params: {
          ...(statusParam ? { status: statusParam } : {}),
          ...(departmentId ? { departmentId } : {}),
          ...(search.trim() ? { search: search.trim() } : {}),
        },
      });
      return res.data.data;
    },
    enabled: tab !== 'NOTIFICATIONS',
  });

  const { data: hrNotifData, isLoading: loadingNotifs } = useQuery<{
    items: HrNotificationItem[];
    unreadCount: number;
  }>({
    queryKey: ['hr-notifications'],
    queryFn: async () => {
      const res = await http.get('/leave-requests/hr-notifications');
      return res.data.data;
    },
    enabled: canSeeHrNotifications,
    refetchInterval: 45 * 1000,
  });

  const filteredItems = useMemo(() => {
    const raw = data?.items ?? [];
    if (tab === 'PENDING') {
      return raw.filter((r) => r.status === 'PENDING_HR' || r.status === 'PENDING_DEPT_MANAGER');
    }
    if (tab === 'HISTORY') {
      return raw.filter((r) => r.status === 'REJECTED' || r.status === 'CANCELLED');
    }
    return raw;
  }, [data?.items, tab]);

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['leave-requests'] });
    queryClient.invalidateQueries({ queryKey: ['leave-requests-badge'] });
    queryClient.invalidateQueries({ queryKey: ['hr-notifications'] });
    queryClient.invalidateQueries({ queryKey: ['weekly-schedule'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard-today'] });
    queryClient.invalidateQueries({ queryKey: ['leave-ledger'] });
    queryClient.invalidateQueries({ queryKey: ['comp-off-balance'] });
    queryClient.invalidateQueries({ queryKey: ['overtime-summary'] });
    queryClient.invalidateQueries({ queryKey: ['employees'] });
  };

  const approveMutation = useMutation({
    mutationFn: async (id: string) => {
      await http.patch(`/leave-requests/${id}/approve`, {});
    },
    onSuccess: () => {
      toast.success(
        'Đã duyệt & ghi nhận lịch nghỉ ngay. Ô lịch chuyển màu xanh lá và đã thông báo sang Phòng HCNS.'
      );
      invalidateAll();
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const rejectMutation = useMutation({
    mutationFn: async () => {
      if (!rejectTarget) return;
      await http.patch(`/leave-requests/${rejectTarget.id}/reject`, {
        reviewNote: rejectReason.trim(),
      });
    },
    onSuccess: () => {
      toast.success('Đã từ chối đơn xin nghỉ.');
      setRejectTarget(null);
      setRejectReason('');
      invalidateAll();
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const cancelMutation = useMutation({
    mutationFn: async (id: string) => {
      await http.patch(`/leave-requests/${id}/cancel`);
    },
    onSuccess: () => {
      toast.success('Đã hủy đơn xin nghỉ.');
      invalidateAll();
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const markNotifReadMutation = useMutation({
    mutationFn: async (notifId: string) => {
      await http.patch(`/leave-requests/hr-notifications/${notifId}/read`);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['hr-notifications'] }),
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const markAllReadMutation = useMutation({
    mutationFn: async () => {
      await http.patch('/leave-requests/hr-notifications/read-all');
    },
    onSuccess: () => {
      toast.success('Đã đánh dấu tất cả thông báo là đã đọc.');
      queryClient.invalidateQueries({ queryKey: ['hr-notifications'] });
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const canApproveItem = (item: LeaveRequestItem) =>
    canApproveLeave &&
    (item.status === 'PENDING_HR' || item.status === 'PENDING_DEPT_MANAGER') &&
    (canViewAllDepts || (user?.departmentId !== null && user?.departmentId === item.departmentId));

  const canRejectItem = (item: LeaveRequestItem) => canApproveItem(item);

  const canCancelItem = (item: LeaveRequestItem) =>
    (item.status === 'PENDING_DEPT_MANAGER' || item.status === 'PENDING_HR') &&
    (canViewAllDepts ||
      item.requestedBy?.id === user?.id ||
      (canApproveLeave && user?.departmentId !== null && user?.departmentId === item.departmentId));

  const pendingTotal = (data?.counts.pendingHr ?? 0) + (data?.counts.pendingDept ?? 0);
  const unreadNotifs = hrNotifData?.unreadCount ?? 0;

  return (
    <div className="flex h-full flex-col overflow-hidden bg-zinc-50/40">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 bg-white px-4 py-3 sm:px-6 shrink-0">
        <div>
          <h1 className="text-base font-semibold tracking-tight text-zinc-950 flex items-center gap-2">
            <FileCheck2 className="h-4 w-4 text-emerald-700" />
            <span>Duyệt Lịch Nghỉ (1 Cấp — Trưởng BP duyệt ghi nhận ngay)</span>
            {canApproveLeave && (data?.pendingForMeCount ?? 0) > 0 && (
              <Badge tone="danger" className="tabular-nums">
                {data?.pendingForMeCount} chờ duyệt
              </Badge>
            )}
          </h1>
          <p className="text-xs text-zinc-500">
            Trưởng bộ phận duyệt là hệ thống ghi nhận lịch nghỉ ngay lập tức và tự động gửi thông báo cho Phòng HCNS theo dõi.
          </p>
        </div>

        {tab !== 'NOTIFICATIONS' && (
          <div className="flex flex-wrap items-center gap-2">
            {canViewAllDepts && (
              <Select
                value={departmentId}
                onChange={(e) => setDepartmentId(e.target.value)}
                className="h-8 w-44 text-xs"
              >
                <option value="">Tất cả bộ phận</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} — {d.name}
                  </option>
                ))}
              </Select>
            )}
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-400" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm tên, mã NV, lý do..."
                className="h-8 w-48 pl-8 text-xs"
              />
            </div>
          </div>
        )}
      </header>

      {/* Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto border-b border-zinc-200 bg-white px-4 py-2 sm:px-6 shrink-0">
        {[
          {
            key: 'PENDING' as TabKey,
            label: 'Chờ duyệt',
            count: pendingTotal,
          },
          {
            key: 'APPROVED' as TabKey,
            label: 'Đã duyệt chính thức',
            count: data?.counts.approved ?? 0,
          },
          {
            key: 'HISTORY' as TabKey,
            label: 'Từ chối / Đã hủy',
            count: data?.counts.rejected ?? 0,
          },
          ...(canSeeHrNotifications
            ? [
                {
                  key: 'NOTIFICATIONS' as TabKey,
                  label: 'Thông báo từ Bộ phận (HCNS)',
                  count: unreadNotifs,
                },
              ]
            : []),
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => selectTab(t.key)}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer',
              tab === t.key
                ? 'bg-emerald-600 text-white shadow-2xs'
                : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200/70'
            )}
          >
            {t.key === 'NOTIFICATIONS' && <Bell className="h-3.5 w-3.5" />}
            <span>{t.label}</span>
            <span
              className={cn(
                'rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none tabular-nums',
                tab === t.key
                  ? 'bg-white/20 text-white'
                  : t.key === 'NOTIFICATIONS' && t.count > 0
                    ? 'bg-red-600 text-white'
                    : 'bg-white text-zinc-700'
              )}
            >
              {t.count}
            </span>
          </button>
        ))}
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-auto p-4 sm:p-6 pb-24 md:pb-6">
        {tab === 'NOTIFICATIONS' ? (
          <div className="mx-auto max-w-4xl space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-4 py-2.5 text-xs text-emerald-950">
              <span>
                Phòng HCNS không cần duyệt lại đơn nghỉ / tăng ca của Trưởng bộ phận. Tại đây tổng hợp mọi lượt duyệt để HCNS nắm thông tin kịp thời.
              </span>
              {unreadNotifs > 0 && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => markAllReadMutation.mutate()}
                  disabled={markAllReadMutation.isPending}
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  <span>Đánh dấu tất cả đã đọc</span>
                </Button>
              )}
            </div>

            {loadingNotifs ? (
              <div className="py-12 text-center text-xs text-zinc-500">Đang tải thông báo HCNS...</div>
            ) : (hrNotifData?.items ?? []).length === 0 ? (
              <div className="rounded-lg border border-dashed border-zinc-300 bg-white p-8 text-center text-xs text-zinc-500">
                Chưa có thông báo nào từ Trưởng các bộ phận.
              </div>
            ) : (
              (hrNotifData?.items ?? []).map((notif) => (
                <div
                  key={notif.id}
                  className={cn(
                    'flex flex-wrap items-start justify-between gap-3 rounded-lg border p-3.5 transition-colors',
                    notif.isRead
                      ? 'border-zinc-200 bg-white text-zinc-700'
                      : 'border-amber-300 bg-amber-50/60 text-zinc-950 shadow-2xs'
                  )}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {!notif.isRead && <Badge tone="warning">Mới</Badge>}
                      {notif.departmentCode && <Badge tone="neutral">{notif.departmentCode}</Badge>}
                      <Badge tone={notif.referenceType === 'OvertimeRecord' ? 'info' : 'success'}>
                        {notif.referenceType === 'OvertimeRecord' ? 'Tăng ca' : 'Nghỉ phép'}
                      </Badge>
                      <span className="text-[11px] text-zinc-500">
                        {formatDateTimeVN(notif.createdAt)}
                      </span>
                    </div>
                    <div className="text-xs font-semibold text-zinc-950">{notif.title}</div>
                    <div className="text-xs text-zinc-600">{notif.message}</div>
                  </div>
                  {!notif.isRead && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => markNotifReadMutation.mutate(notif.id)}
                      disabled={markNotifReadMutation.isPending}
                    >
                      Đã xem
                    </Button>
                  )}
                </div>
              ))
            )}
          </div>
        ) : isLoading ? (
          <div className="py-12 text-center text-xs text-zinc-500">Đang tải danh sách đơn nghỉ...</div>
        ) : filteredItems.length === 0 ? (
          <div className="mx-auto max-w-md rounded-lg border border-dashed border-zinc-300 bg-white p-8 text-center">
            <Clock3 className="mx-auto h-7 w-7 text-zinc-300" />
            <div className="mt-2 text-sm font-medium text-zinc-800">Không có đơn nghỉ nào ở mục này</div>
            <div className="mt-1 text-xs text-zinc-500">
              Đơn xin nghỉ từ Caddie hoặc đề xuất nghỉ trên bảng tuần sẽ hiển thị tại đây.
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredItems.map((item) => {
              const meta = STATUS_META[item.status];
              const codeLabel =
                OFF_CODE_LABELS[item.requestedShiftCode.toUpperCase()] ?? item.requestedShiftCode;
              const isApproved = item.status === 'APPROVED';
              const approver = item.deptReviewedBy ?? item.hrReviewedBy;
              const approvedAt = item.deptReviewedAt ?? item.hrReviewedAt;
              const approveNote = item.deptReviewNote ?? item.hrReviewNote;

              return (
                <div
                  key={item.id}
                  className="rounded-lg border border-zinc-200 bg-white p-4 shadow-2xs transition-colors hover:border-emerald-300"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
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
                          Ngày nghỉ: <strong className="text-zinc-900">{item.workDate}</strong> (Tuần{' '}
                          {String(item.weekNumber).padStart(2, '0')})
                        </span>
                        <span>·</span>
                        <span>
                          Mã nghỉ:{' '}
                          <strong className="rounded bg-orange-50 px-1.5 py-0.5 text-orange-800 border border-orange-200">
                            {item.requestedShiftCode} — {codeLabel}
                          </strong>
                        </span>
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
                          <>
                            <span>·</span>
                            <span className="text-zinc-500">
                              Ca cũ: <strong>{item.previousShiftCode}</strong>
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {canApproveItem(item) && (
                        <Button
                          size="sm"
                          className="bg-emerald-700 hover:bg-emerald-800"
                          disabled={approveMutation.isPending}
                          onClick={() => approveMutation.mutate(item.id)}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>Duyệt &amp; Ghi nhận</span>
                        </Button>
                      )}
                      {canRejectItem(item) && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="border-red-200 text-red-700 hover:bg-red-50"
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
                          disabled={cancelMutation.isPending}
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

                  <div className="mt-2.5 rounded-md border border-zinc-200/80 bg-zinc-50 px-3 py-2 text-xs text-zinc-800">
                    <span className="font-semibold text-zinc-600">Lý do nghỉ: </span>
                    {item.reason}
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px] text-zinc-500">
                    <span>
                      Tạo bởi <strong>{item.requestedBy?.fullName ?? 'Hệ thống'}</strong> (
                      {formatDateTimeVN(item.createdAt)})
                    </span>
                    <ArrowRight className="h-3 w-3 text-zinc-400" />
                    <span className={isApproved ? 'text-emerald-700 font-medium' : 'text-red-700 font-medium'}>
                      {isApproved && approver
                        ? `Đã duyệt chính thức bởi ${approver.fullName} (${formatDateTimeVN(approvedAt)})`
                        : item.status === 'REJECTED'
                          ? `Bị từ chối bởi ${approver?.fullName ?? 'Quản lý'}`
                          : item.status === 'CANCELLED'
                            ? 'Đã hủy'
                            : 'Đang chờ Trưởng bộ phận duyệt (tự động thông báo HCNS)'}
                      {approveNote ? ` — "${approveNote}"` : ''}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Reject Reason Modal */}
      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title={`Từ chối đơn nghỉ — ${rejectTarget?.employee.fullName ?? ''}`}
        description="Vui lòng nhập rõ lý do từ chối để nhân sự nắm thông tin."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            rejectMutation.mutate();
          }}
          className="space-y-3"
        >
          <div>
            <textarea
              required
              minLength={3}
              rows={3}
              autoFocus
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="VD: Ngày này bộ phận thiếu nhân sự trực ca, vui lòng bố trí đổi sang ngày khác..."
              className="w-full rounded-md border border-zinc-300 px-3 py-2 text-xs text-zinc-950 focus:border-red-500 focus:outline-none"
            />
          </div>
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
