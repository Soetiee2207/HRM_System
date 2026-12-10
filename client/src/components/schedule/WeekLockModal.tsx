import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock, Unlock, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import { http, getApiErrorMessage } from '@/api/http';
import type { WeekLockDepartmentItem } from '@/types';
import { Badge, Button, Input, Modal } from '@/components/ui/primitives';

export function WeekLockModal({
  open,
  onClose,
  year,
  weekNumber,
  weekLabel,
  onUpdated,
}: {
  open: boolean;
  onClose: () => void;
  year: number;
  weekNumber: number;
  weekLabel: string;
  onUpdated: () => void;
}) {
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');

  const { data, isLoading } = useQuery<{
    isPastWeek: boolean;
    departments: WeekLockDepartmentItem[];
  }>({
    queryKey: ['week-locks', year, weekNumber],
    queryFn: async () => {
      const res = await http.get('/schedules/week-locks', { params: { year, week: weekNumber } });
      return res.data.data;
    },
    enabled: open,
  });

  const lockMutation = useMutation({
    mutationFn: async (vars: {
      departmentId?: string | null;
      status: 'LOCKED' | 'UNLOCKED' | 'AUTO';
    }) => {
      await http.put('/schedules/week-lock', {
        year,
        weekNumber,
        departmentId: vars.departmentId ?? null,
        status: vars.status,
        reason: reason.trim() || null,
      });
    },
    onSuccess: () => {
      toast.success('Đã cập nhật trạng thái khóa sổ tuần.');
      queryClient.invalidateQueries({ queryKey: ['week-locks', year, weekNumber] });
      onUpdated();
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const renderBadge = (item: WeekLockDepartmentItem) => {
    if (item.effectiveLockMode === 'MANUAL_LOCKED') {
      return <Badge tone="danger">Admin đã chốt sổ</Badge>;
    }
    if (item.effectiveLockMode === 'MANUAL_UNLOCKED') {
      return <Badge tone="info">Admin đang mở khóa</Badge>;
    }
    if (item.effectiveLockMode === 'AUTO_PAST') {
      return <Badge tone="warning">Tự động khóa (Tuần cũ)</Badge>;
    }
    return <Badge tone="success">Đang mở</Badge>;
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Chốt sổ & Mở khóa theo Bộ phận — ${weekLabel}`}
      description="Admin luôn toàn quyền chỉnh sửa. Thiết lập này kiểm soát quyền sửa của các tài khoản Trưởng bộ phận."
      maxWidth="max-w-3xl"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-zinc-200 bg-zinc-50 p-3">
          <div className="flex-1 min-w-[220px]">
            <Input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ghi chú lý do (VD: Chốt báo bếp T7 / Mở bổ sung công)..."
              className="h-8 text-xs"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Button
              variant="outline"
              size="sm"
              disabled={lockMutation.isPending}
              onClick={() => lockMutation.mutate({ departmentId: null, status: 'LOCKED' })}
            >
              <Lock className="h-3.5 w-3.5" />
              <span>Chốt tất cả 11 BP</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={lockMutation.isPending}
              onClick={() => lockMutation.mutate({ departmentId: null, status: 'UNLOCKED' })}
            >
              <Unlock className="h-3.5 w-3.5" />
              <span>Mở khóa tất cả</span>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={lockMutation.isPending}
              onClick={() => lockMutation.mutate({ departmentId: null, status: 'AUTO' })}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Theo ngày tự động</span>
            </Button>
          </div>
        </div>

        <div className="rounded-md border border-zinc-200 overflow-hidden">
          <table className="w-full border-collapse text-xs">
            <thead className="border-b border-zinc-200 bg-zinc-50 text-[11px] font-semibold uppercase text-zinc-600">
              <tr>
                <th className="px-3 py-2 text-left">Bộ phận</th>
                <th className="px-3 py-2 text-center">Trạng thái hiện tại</th>
                <th className="px-3 py-2 text-right">Thao tác cho bộ phận</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200">
              {isLoading ? (
                <tr>
                  <td colSpan={3} className="px-4 py-8 text-center text-zinc-500">
                    Đang tải cấu hình khóa...
                  </td>
                </tr>
              ) : (
                (data?.departments ?? []).map((d) => (
                  <tr key={d.departmentId} className="hover:bg-zinc-50/70">
                    <td className="px-3 py-2">
                      <div className="font-semibold text-zinc-950">
                        {d.departmentCode}{' '}
                        <span className="font-normal text-zinc-500">— {d.departmentName}</span>
                      </div>
                      {d.reason && (
                        <div className="text-[11px] text-zinc-500">Lý do: {d.reason}</div>
                      )}
                    </td>
                    <td className="px-3 py-2 text-center">{renderBadge(d)}</td>
                    <td className="px-3 py-2 text-right">
                      <div className="inline-flex items-center gap-1">
                        <Button
                          variant={d.overrideStatus === 'LOCKED' ? 'primary' : 'outline'}
                          size="sm"
                          disabled={lockMutation.isPending}
                          onClick={() =>
                            lockMutation.mutate({ departmentId: d.departmentId, status: 'LOCKED' })
                          }
                        >
                          Chốt
                        </Button>
                        <Button
                          variant={d.overrideStatus === 'UNLOCKED' ? 'primary' : 'outline'}
                          size="sm"
                          disabled={lockMutation.isPending}
                          onClick={() =>
                            lockMutation.mutate({
                              departmentId: d.departmentId,
                              status: 'UNLOCKED',
                            })
                          }
                        >
                          Mở
                        </Button>
                        <Button
                          variant={d.overrideStatus === 'AUTO' ? 'primary' : 'ghost'}
                          size="sm"
                          disabled={lockMutation.isPending}
                          onClick={() =>
                            lockMutation.mutate({ departmentId: d.departmentId, status: 'AUTO' })
                          }
                        >
                          Tự động
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>
  );
}
