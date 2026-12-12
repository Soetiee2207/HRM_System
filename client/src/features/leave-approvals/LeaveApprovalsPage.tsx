import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  XCircle,
  Clock3,
  Search,
  Ban,
  ArrowRight,
  FileCheck2,
} from 'lucide-react';
import { toast } from 'sonner';
import { http, getApiErrorMessage } from '@/api/http';
import { useAuth } from '@/stores/auth.context';
import type { Department, LeaveRequestItem, LeaveRequestStatus } from '@/types';
import { OFF_CODE_LABELS } from '@/lib/shiftFormula';
import { Badge, Button, Input, Modal, Select } from '@/components/ui/primitives';
import { cn } from '@/lib/utils';

type TabKey = 'MY_QUEUE' | 'PENDING_HR' | 'APPROVED' | 'HISTORY';

const STATUS_META: Record<
  LeaveRequestStatus,
  { label: string; tone: 'warning' | 'info' | 'success' | 'danger' | 'neutral' }
> = {
  PENDING_DEPT_MANAGER: { label: 'Chờ Trưởng BP duyệt', tone: 'warning' },
  PENDING_HR: { label: 'Chờ HCNS duyệt cuối', tone: 'info' },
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
  const queryClient = useQueryClient();

  const isAdmin = user?.role === 'ADMIN';
  const isHR = user?.role === 'HR_MANAGER';
  const isAdminOrHR = isAdmin || isHR;

  const [tab, setTab] = useState<TabKey>('MY_QUEUE');
  const [departmentId, setDepartmentId] = useState('');
  const [search, setSearch] = useState('');
  const [rejectTarget, setRejectTarget] = useState<LeaveRequestItem | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const { data: departments = [] } = useQuery<Department[]>({
    queryKey: ['departments-list'],
    queryFn: async () => {
      const res = await http.get('/departments');
      return res.data.data;
    },
    enabled: isAdminOrHR,
  });

  const statusParam =
    tab === 'MY_QUEUE'
      ? isHR
        ? 'PENDING_HR'
        : isAdmin
          ? undefined
          : 'PENDING_DEPT_MANAGER'
      : tab === 'PENDING_HR'
        ? 'PENDING_HR'
        : tab === 'APPROVED'
          ? 'APPROVED'
          : undefined;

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
  });

  const filteredItems = useMemo(() => {
    const raw = data?.items ?? [];
    if (tab === 'MY_QUEUE' && isAdmin) {
      return raw.filter((r) => r.status === 'PENDING_DEPT_MANAGER' || r.status === 'PENDING_HR');
    }
    if (tab === 'HISTORY') {
      return raw.filter((r) => r.status === 'REJECTED' || r.status === 'CANCELLED');
    }
    return raw;
  }, [data?.items, tab, isAdmin]);

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['leave-requests'] });
    queryClient.invalidateQueries({ queryKey: ['leave-requests-badge'] });
    queryClient.invalidateQueries({ queryKey: ['weekly-schedule'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard-today'] });
    queryClient.invalidateQueries({ queryKey: ['leave-ledger'] });
  };

  const deptApproveMutation = useMutation({
    mutationFn: async (id: string) => {
      await http.patch(`/leave-requests/${id}/dept-approve`, {});
    },
    onSuccess: () => {
      toast.success('Đã duyệt Cấp 1 và đẩy lên Phòng HCNS duyệt cuối.');
      invalidateAll();
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const hrApproveMutation = useMutation({
    mutationFn: async (id: string) => {
      await http.patch(`/leave-requests/${id}/hr-approve`, {});
    },
    onSuccess: () => {
      toast.success('Phòng HCNS đã duyệt cuối. Lịch nghỉ đã hiển thị chính thức trên hệ thống.');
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

  const canDeptApprove = (item: LeaveRequestItem) =>
    item.status === 'PENDING_DEPT_MANAGER' &&
    (isAdmin || (user?.departmentId !== null && user?.departmentId === item.departmentId));

  const canHrApprove = (item: LeaveRequestItem) =>
    isAdminOrHR &&
    (item.status === 'PENDING_HR' || (isAdmin && item.status === 'PENDING_DEPT_MANAGER'));

  const canReject = (item: LeaveRequestItem) =>
    (item.status === 'PENDING_DEPT_MANAGER' &&
      (isAdmin || (user?.departmentId !== null && user?.departmentId === item.departmentId))) ||
    (item.status === 'PENDING_HR' && isAdminOrHR);

  const canCancel = (item: LeaveRequestItem) =>
    (item.status === 'PENDING_DEPT_MANAGER' || item.status === 'PENDING_HR') &&
    (isAdminOrHR || item.requestedBy?.id === user?.id);

  return (
    <div className="flex h-full flex-col overflow-hidden bg-zinc-50/40">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 bg-white px-4 py-3 sm:px-6 shrink-0">
        <div>
          <h1 className="text-base font-semibold tracking-tight text-zinc-950 flex items-center gap-2">
            <FileCheck2 className="h-4 w-4 text-emerald-700" />
            <span>Duyệt Lịch Nghỉ 2 Cấp</span>
            {(data?.pendingForMeCount ?? 0) > 0 && (
              <Badge tone="warning" className="tabular-nums">
                {data?.pendingForMeCount} chờ bạn duyệt
              </Badge>
            )}
          </h1>
          <p className="text-xs text-zinc-500">
            Luồng xử lý: Lý do bắt buộc → Trưởng bộ phận duyệt (Cấp 1) → Phòng HCNS duyệt cuối (Cấp 2) → Hiển thị lên hệ thống.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isAdminOrHR && (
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
      </header>

      {/* Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto border-b border-zinc-200 bg-white px-4 py-2 sm:px-6 shrink-0">
        {[
          {
            key: 'MY_QUEUE' as TabKey,
            label: 'Chờ tôi duyệt',
            count: data?.pendingForMeCount ?? 0,
          },
          {
            key: 'PENDING_HR' as TabKey,
            label: 'Đang chờ HCNS duyệt',
            count: data?.counts.pendingHr ?? 0,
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
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer',
              tab === t.key
                ? 'bg-emerald-600 text-white shadow-2xs'
                : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200/70'
            )}
          >
            <span>{t.label}</span>
            <span
              className={cn(
                'rounded-full px-1.5 py-0.2 text-[10px] font-semibold tabular-nums',
                tab === t.key ? 'bg-white/20 text-white' : 'bg-white text-zinc-700'
              )}
            >
              {t.count}
            </span>
          </button>
        ))}
      </div>

      {/* Cards List */}
      <div className="flex-1 overflow-auto p-4 sm:p-6 pb-24 md:pb-6">
        {isLoading ? (
          <div className="py-12 text-center text-xs text-zinc-500">Đang tải danh sách đơn nghỉ...</div>
        ) : filteredItems.length === 0 ? (
          <div className="mx-auto max-w-md rounded-lg border border-dashed border-zinc-300 bg-white p-8 text-center">
            <Clock3 className="mx-auto h-7 w-7 text-zinc-300" />
            <div className="mt-2 text-sm font-medium text-zinc-800">Không có đơn nghỉ nào ở mục này</div>
            <div className="mt-1 text-xs text-zinc-500">
              Khi quản lý bộ phận chọn mã nghỉ khác NT trên bảng lịch tuần và nhập lý do, đơn sẽ xuất hiện tại đây.
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredItems.map((item) => {
              const meta = STATUS_META[item.status];
              const codeLabel =
                OFF_CODE_LABELS[item.requestedShiftCode.toUpperCase()] ?? item.requestedShiftCode;
              const step1Done =
                item.status === 'PENDING_HR' || item.status === 'APPROVED';
              const step2Done = item.status === 'APPROVED';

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

                    {/* Action buttons */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      {canDeptApprove(item) && (
                        <Button
                          size="sm"
                          disabled={deptApproveMutation.isPending}
                          onClick={() => deptApproveMutation.mutate(item.id)}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>Duyệt → Chuyển HCNS</span>
                        </Button>
                      )}
                      {canHrApprove(item) && (
                        <Button
                          size="sm"
                          className="bg-emerald-700 hover:bg-emerald-800"
                          disabled={hrApproveMutation.isPending}
                          onClick={() => hrApproveMutation.mutate(item.id)}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>
                            {item.status === 'PENDING_DEPT_MANAGER'
                              ? 'Admin duyệt áp dụng ngay'
                              : 'HCNS Duyệt cuối'}
                          </span>
                        </Button>
                      )}
                      {canReject(item) && (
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
                      {canCancel(item) && (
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

                  {/* Reason box */}
                  <div className="mt-2.5 rounded-md border border-zinc-200/80 bg-zinc-50 px-3 py-2 text-xs text-zinc-800">
                    <span className="font-semibold text-zinc-600">Lý do nghỉ: </span>
                    {item.reason}
                  </div>

                  {/* 2-step timeline */}
                  <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px] text-zinc-500">
                    <span>
                      Tạo bởi <strong>{item.requestedBy?.fullName ?? 'Hệ thống'}</strong> ({formatDateTimeVN(item.createdAt)})
                    </span>
                    <ArrowRight className="h-3 w-3 text-zinc-400" />
                    <span className={step1Done ? 'text-emerald-700 font-medium' : ''}>
                      Cấp 1 (TBP):{' '}
                      {item.deptReviewedBy
                        ? `${item.deptReviewedBy.fullName} (${formatDateTimeVN(item.deptReviewedAt)})`
                        : 'Đang chờ'}
                      {item.deptReviewNote ? ` — "${item.deptReviewNote}"` : ''}
                    </span>
                    <ArrowRight className="h-3 w-3 text-zinc-400" />
                    <span className={step2Done ? 'text-emerald-700 font-medium' : ''}>
                      Cấp 2 (HCNS):{' '}
                      {item.hrReviewedBy
                        ? `${item.hrReviewedBy.fullName} (${formatDateTimeVN(item.hrReviewedAt)})`
                        : 'Đang chờ'}
                      {item.hrReviewNote ? ` — "${item.hrReviewNote}"` : ''}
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
        description="Vui lòng nhập rõ lý do từ chối để bộ phận và nhân viên nắm thông tin."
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
