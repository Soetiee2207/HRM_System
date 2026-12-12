import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Ban, ClipboardList, PlusCircle } from 'lucide-react';
import { toast } from 'sonner';
import { http, getApiErrorMessage } from '@/api/http';
import type { LeaveRequestStatus } from '@/types';
import { OFF_CODE_LABELS } from '@/lib/shiftFormula';
import { Badge, Button } from '@/components/ui/primitives';

interface CaddieLeaveRequestRow {
  id: string;
  workDate: string;
  year: number;
  weekNumber: number;
  requestedShiftCode: string;
  reason: string;
  status: LeaveRequestStatus;
  deptReviewNote: string | null;
  hrReviewNote: string | null;
  deptReviewedByName: string | null;
  hrReviewedByName: string | null;
  createdAt: string;
}

const STATUS_BADGES: Record<
  LeaveRequestStatus,
  { label: string; tone: 'warning' | 'info' | 'success' | 'danger' | 'neutral' }
> = {
  PENDING_DEPT_MANAGER: { label: 'Chờ Trưởng BP duyệt', tone: 'warning' },
  PENDING_HR: { label: 'Chờ HCNS duyệt cuối', tone: 'info' },
  APPROVED: { label: 'Đã duyệt chính thức', tone: 'success' },
  REJECTED: { label: 'Từ chối', tone: 'danger' },
  CANCELLED: { label: 'Đã hủy', tone: 'neutral' },
};

export function CaddieRequestsPage() {
  const queryClient = useQueryClient();

  const { data: items = [], isLoading } = useQuery<CaddieLeaveRequestRow[]>({
    queryKey: ['caddie-requests'],
    queryFn: async () => {
      const res = await http.get('/caddie/leave-requests');
      return res.data.data;
    },
  });

  const cancelMutation = useMutation({
    mutationFn: async (id: string) => {
      await http.patch(`/caddie/leave-requests/${id}/cancel`);
    },
    onSuccess: () => {
      toast.success('Đã hủy đơn xin nghỉ.');
      queryClient.invalidateQueries({ queryKey: ['caddie-requests'] });
      queryClient.invalidateQueries({ queryKey: ['caddie-overview'] });
      queryClient.invalidateQueries({ queryKey: ['caddie-schedule'] });
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-base font-bold text-zinc-950 flex items-center gap-1.5">
          <ClipboardList className="h-4 w-4 text-emerald-700" />
          <span>Đơn xin nghỉ của bạn ({items.length})</span>
        </h1>
        <Link to="/caddie/request">
          <Button size="sm">
            <PlusCircle className="h-3.5 w-3.5" />
            <span>Tạo đơn mới</span>
          </Button>
        </Link>
      </div>

      {isLoading ? (
        <div className="py-12 text-center text-xs text-zinc-500">Đang tải danh sách đơn...</div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-300 bg-white p-8 text-center">
          <div className="text-sm font-medium text-zinc-800">Bạn chưa gửi đơn xin nghỉ nào</div>
          <div className="mt-1 text-xs text-zinc-500">
            Bấm "Tạo đơn mới" khi bạn muốn xin nghỉ phép, nghỉ tuần hoặc nghỉ không lương.
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item) => {
            const st = STATUS_BADGES[item.status];
            const label =
              OFF_CODE_LABELS[item.requestedShiftCode.toUpperCase()] ?? item.requestedShiftCode;
            const canCancel =
              item.status === 'PENDING_DEPT_MANAGER' || item.status === 'PENDING_HR';

            return (
              <div
                key={item.id}
                className="rounded-2xl border border-zinc-200 bg-white p-3.5 shadow-2xs space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-bold text-zinc-950">{item.workDate}</span>
                      <Badge tone={st.tone}>{st.label}</Badge>
                    </div>
                    <div className="mt-0.5 text-xs text-zinc-600">
                      Loại nghỉ: <strong>{item.requestedShiftCode} — {label}</strong> (Tuần{' '}
                      {String(item.weekNumber).padStart(2, '0')})
                    </div>
                  </div>

                  {canCancel && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-zinc-500 hover:text-red-700"
                      disabled={cancelMutation.isPending}
                      onClick={() => {
                        if (window.confirm('Xác nhận hủy đơn xin nghỉ này?')) {
                          cancelMutation.mutate(item.id);
                        }
                      }}
                    >
                      <Ban className="h-3.5 w-3.5" />
                      <span>Hủy</span>
                    </Button>
                  )}
                </div>

                <div className="rounded-lg bg-zinc-50 px-3 py-2 text-xs text-zinc-800">
                  <strong>Lý do:</strong> {item.reason}
                </div>

                {(item.deptReviewNote || item.hrReviewNote) && (
                  <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900">
                    {item.deptReviewNote && <div>Ghi chú TBP: {item.deptReviewNote}</div>}
                    {item.hrReviewNote && <div>Ghi chú HCNS: {item.hrReviewNote}</div>}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-500">
                  <span
                    className={
                      item.deptReviewedByName ? 'font-medium text-emerald-700' : ''
                    }
                  >
                    1. TBP: {item.deptReviewedByName || 'Đang chờ'}
                  </span>
                  <ArrowRight className="h-3 w-3" />
                  <span
                    className={item.hrReviewedByName ? 'font-medium text-emerald-700' : ''}
                  >
                    2. HCNS: {item.hrReviewedByName || 'Đang chờ'}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
