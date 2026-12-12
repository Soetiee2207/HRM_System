import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { http, getApiErrorMessage } from '@/api/http';
import { OFF_CODE_LABELS } from '@/lib/shiftFormula';
import { Badge, Button, Label, Modal } from '@/components/ui/primitives';

export interface LeaveReasonTarget {
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  departmentCode: string;
  workDate: string;
  dayLabel: string;
  shiftCode: string;
  previousShiftCode?: string;
}

export function LeaveReasonModal({
  target,
  isPrivileged,
  onClose,
  onSubmitted,
}: {
  target: LeaveReasonTarget | null;
  isPrivileged: boolean;
  onClose: () => void;
  onSubmitted: () => void;
}) {
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const [applyImmediately, setApplyImmediately] = useState(false);

  useEffect(() => {
    if (target) {
      setReason('');
      setApplyImmediately(false);
    }
  }, [target]);

  const submitMutation = useMutation({
    mutationFn: async () => {
      if (!target) return;
      const trimmed = reason.trim();
      if (trimmed.length < 3) {
        throw new Error('Vui lòng nhập lý do nghỉ (tối thiểu 3 ký tự).');
      }
      const res = await http.post('/leave-requests', {
        employeeId: target.employeeId,
        workDate: target.workDate,
        requestedShiftCode: target.shiftCode,
        reason: trimmed,
        applyImmediately: isPrivileged ? applyImmediately : false,
      });
      return res.data.data;
    },
    onSuccess: () => {
      if (isPrivileged && applyImmediately) {
        toast.success('Đã ghi nhận lý do & áp dụng lịch nghỉ chính thức.');
      } else {
        toast.success('Đã gửi yêu cầu nghỉ chờ Trưởng bộ phận duyệt.');
      }
      queryClient.invalidateQueries({ queryKey: ['weekly-schedule'] });
      queryClient.invalidateQueries({ queryKey: ['leave-requests'] });
      queryClient.invalidateQueries({ queryKey: ['leave-requests-badge'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-today'] });
      onSubmitted();
      onClose();
    },
    onError: (err) => {
      if (err instanceof Error && !('response' in err)) {
        toast.error(err.message);
      } else {
        toast.error(getApiErrorMessage(err));
      }
    },
  });

  const codeUpper = target?.shiftCode.toUpperCase() ?? '';
  const codeLabel = OFF_CODE_LABELS[codeUpper] ?? target?.shiftCode ?? '';

  return (
    <Modal
      open={Boolean(target)}
      onClose={onClose}
      title="Nhập lý do nghỉ (Bắt buộc)"
      description="Nếu không nhập lý do hoặc bấm Hủy, thay đổi lịch nghỉ sẽ bị vô hiệu."
      maxWidth="max-w-md"
    >
      {target && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitMutation.mutate();
          }}
          className="space-y-3"
        >
          <div className="rounded-md border border-zinc-200 bg-zinc-50 p-3 text-xs space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-zinc-950">
                {target.employeeName}{' '}
                <span className="font-mono font-normal text-zinc-500">({target.employeeCode})</span>
              </span>
              <Badge tone="neutral">{target.departmentCode}</Badge>
            </div>
            <div className="text-zinc-600">
              Ngày nghỉ: <strong className="text-zinc-900">{target.dayLabel} ({target.workDate})</strong>
            </div>
            <div className="flex items-center gap-2 pt-0.5">
              <span className="text-zinc-600">Loại nghỉ đăng ký:</span>
              <Badge tone="warning">
                {target.shiftCode} — {codeLabel}
              </Badge>
            </div>
          </div>

          <div>
            <Label htmlFor="leave-reason-input">Lý do nghỉ *</Label>
            <textarea
              id="leave-reason-input"
              required
              minLength={3}
              maxLength={500}
              rows={3}
              autoFocus
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="VD: Xin nghỉ phép về quê giải quyết việc gia đình / Khám bệnh theo lịch hẹn..."
              className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-950 placeholder:text-zinc-400 focus:border-emerald-600 focus:outline-none"
            />
          </div>

          {!applyImmediately && (
            <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
              Quy trình duyệt: <strong>1. Trưởng bộ phận duyệt</strong> →{' '}
              <strong>2. Phòng HCNS duyệt cuối</strong> → Sau khi HCNS duyệt cuối mới hiển thị chính thức trên hệ thống.
            </div>
          )}

          {isPrivileged && (
            <label className="flex items-center gap-2 text-xs text-zinc-700 cursor-pointer">
              <input
                type="checkbox"
                checked={applyImmediately}
                onChange={(e) => setApplyImmediately(e.target.checked)}
              />
              <span>Duyệt &amp; áp dụng chính thức ngay (quyền HCNS/Admin)</span>
            </label>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={onClose}>
              Hủy thay đổi
            </Button>
            <Button type="submit" disabled={submitMutation.isPending || reason.trim().length < 3}>
              {submitMutation.isPending
                ? 'Đang gửi...'
                : isPrivileged && applyImmediately
                  ? 'Lưu & Áp dụng ngay'
                  : 'Gửi chờ TBP duyệt'}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
