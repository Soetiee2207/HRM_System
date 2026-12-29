import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock } from 'lucide-react';
import { toast } from 'sonner';
import { http, getApiErrorMessage } from '@/api/http';
import { OFF_CODE_LABELS } from '@/lib/shiftFormula';
import { formatDateDMY } from '@/lib/dateFormat';
import type { CompOffSession, EmployeeCompOffBalance } from '@/types';
import { Badge, Button, Input, Label, Modal } from '@/components/ui/primitives';
import { cn } from '@/lib/utils';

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

const SESSION_OPTIONS: Array<{ value: CompOffSession; label: string }> = [
  { value: 'MORNING', label: 'Buổi sáng' },
  { value: 'AFTERNOON', label: 'Buổi chiều' },
  { value: 'FULL_DAY', label: 'Cả ngày (8h)' },
];

const QUICK_REASON_CHIPS = [
  'Nghỉ phép năm',
  'Việc riêng',
  'Nghỉ lễ',
  'Nghỉ ốm',
  'Nghỉ bù giờ',
];

export function LeaveReasonModal({
  target,
  onClose,
  onSubmitted,
  onOptimisticApproved,
  onOptimisticConfirm,
  onOptimisticRollback,
}: {
  target: LeaveReasonTarget | null;
  onClose: () => void;
  onSubmitted: () => void;
  onOptimisticApproved?: (
    target: LeaveReasonTarget,
    approved: {
      id: string;
      requestedShiftCode: string;
      previousShiftCode: string | null;
      compOffHours: number | null;
      compOffSession: CompOffSession | null;
      reason: string;
      hrReviewedAt: string;
      hrReviewedByName: string;
    }
  ) => void;
  onOptimisticConfirm?: (
    target: LeaveReasonTarget,
    createdId: string,
    scheduleEntry?: {
      workDate: string;
      shiftCode: string;
      isWorking: boolean;
      workUnits: number;
      hasLunch: boolean;
      hasDinner: boolean;
      isManualMealOverride: boolean;
      cellNote: string | null;
    }
  ) => void;
  onOptimisticRollback?: (target: LeaveReasonTarget) => void;
}) {
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const [compOffHours, setCompOffHours] = useState<string>('4');
  const [compOffSession, setCompOffSession] = useState<CompOffSession>('MORNING');

  const isNbg = target?.shiftCode.trim().toUpperCase() === 'NBG';

  useEffect(() => {
    if (target) {
      setReason('');
      setCompOffHours('4');
      setCompOffSession('MORNING');
    }
  }, [target]);

  const { data: balanceData, isLoading: loadingBalance } = useQuery<EmployeeCompOffBalance>({
    queryKey: ['comp-off-balance', target?.employeeId],
    queryFn: async () => {
      const res = await http.get(`/overtime/comp-off-balance/${target!.employeeId}`);
      return res.data.data;
    },
    enabled: Boolean(target && isNbg),
  });

  const parsedHours = Number(compOffHours) || 0;
  const availableHours = balanceData?.availableHours ?? 0;
  const isNbgOverBalance = isNbg && !loadingBalance && parsedHours > availableHours;
  const isNbgInvalidHours = isNbg && (parsedHours < 0.5 || parsedHours > 12);

  const submitMutation = useMutation({
    mutationFn: async (vars: {
      snapTarget: LeaveReasonTarget;
      trimmedReason: string;
      hours: number | null;
      session: CompOffSession | null;
    }) => {
      const res = await http.post('/leave-requests', {
        employeeId: vars.snapTarget.employeeId,
        workDate: vars.snapTarget.workDate,
        requestedShiftCode: vars.snapTarget.shiftCode,
        ...(vars.hours !== null && vars.session
          ? { compOffHours: vars.hours, compOffSession: vars.session }
          : {}),
        reason: vars.trimmedReason,
        applyImmediately: true,
      });
      return res.data.data as
        | {
            id?: string;
            scheduleEntry?: {
              workDate: string;
              shiftCode: string;
              isWorking: boolean;
              workUnits: number;
              hasLunch: boolean;
              hasDinner: boolean;
              isManualMealOverride: boolean;
              cellNote: string | null;
            };
          }
        | undefined;
    },
    onSuccess: (created, vars) => {
      if (onOptimisticConfirm && created?.id) {
        onOptimisticConfirm(vars.snapTarget, created.id, created.scheduleEntry);
      } else {
        onSubmitted();
      }
      // Lightweight badge updates only (avoid refetching the entire weekly grid!)
      void queryClient.invalidateQueries({ queryKey: ['leave-requests-badge'] });
      void queryClient.invalidateQueries({ queryKey: ['hr-notifications-badge'] });
      void queryClient.invalidateQueries({ queryKey: ['leave-requests'], refetchType: 'inactive' });
      void queryClient.invalidateQueries({ queryKey: ['hr-notifications'], refetchType: 'inactive' });
      void queryClient.invalidateQueries({ queryKey: ['leave-ledger'], refetchType: 'inactive' });
      if (vars.hours !== null) {
        void queryClient.invalidateQueries({ queryKey: ['comp-off-balance'] });
      }
      toast.success(
        `Đã ghi nhận & duyệt nghỉ ${vars.snapTarget.shiftCode} cho ${vars.snapTarget.employeeName}.`
      );
    },
    onError: (err, vars) => {
      onOptimisticRollback?.(vars.snapTarget);
      if (err instanceof Error && !('response' in err)) {
        toast.error(err.message);
      } else {
        toast.error(getApiErrorMessage(err));
      }
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!target) return;
    const trimmed = reason.trim() || 'Ghi nhận trên lịch làm việc';
    if (isNbg) {
      if (parsedHours < 0.5 || parsedHours > 12) {
        toast.error('Số giờ nghỉ bù phải từ 0.5 đến 12 giờ.');
        return;
      }
      if (balanceData && parsedHours > balanceData.availableHours) {
        toast.error(
          `Nhân sự chỉ còn ${balanceData.availableHours}h nghỉ bù khả dụng (không đủ để nghỉ ${parsedHours}h).`
        );
        return;
      }
    }

    const snapTarget = { ...target };
    const hours = isNbg ? parsedHours : null;
    const session = isNbg ? compOffSession : null;

    // 0ms optimistic feedback: paint approved checkmark & close modal immediately!
    if (onOptimisticApproved) {
      onOptimisticApproved(snapTarget, {
        id: `temp-${Date.now()}`,
        requestedShiftCode: snapTarget.shiftCode,
        previousShiftCode: snapTarget.previousShiftCode ?? null,
        compOffHours: hours,
        compOffSession: session,
        reason: trimmed,
        hrReviewedAt: new Date().toISOString(),
        hrReviewedByName: 'Tự động duyệt',
      });
      onClose();
    }

    submitMutation.mutate({ snapTarget, trimmedReason: trimmed, hours, session });
  };

  const codeUpper = target?.shiftCode.toUpperCase() ?? '';
  const codeLabel = OFF_CODE_LABELS[codeUpper] ?? target?.shiftCode ?? '';

  return (
    <Modal
      open={Boolean(target)}
      onClose={onClose}
      title={isNbg ? 'Ghi nhận Nghỉ Bù Giờ (NBG)' : 'Ghi nhận lịch nghỉ (Duyệt ngay)'}
      description="Lịch nghỉ được ghi nhận & duyệt ngay lập tức, đồng thời gửi thông báo tới HCNS / Admin."
      maxWidth="max-w-md"
    >
      {target && (
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="rounded-md border border-zinc-200 bg-zinc-50 p-3 text-xs space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-zinc-950">
                {target.employeeName}{' '}
                <span className="font-mono font-normal text-zinc-500">({target.employeeCode})</span>
              </span>
              <Badge tone="neutral">{target.departmentCode}</Badge>
            </div>
            <div className="text-zinc-600">
              Ngày nghỉ: <strong className="text-zinc-900">{target.dayLabel} ({formatDateDMY(target.workDate)})</strong>
            </div>
            <div className="flex items-center gap-2 pt-0.5">
              <span className="text-zinc-600">Loại nghỉ đăng ký:</span>
              <Badge tone="warning">
                {target.shiftCode} — {codeLabel}
              </Badge>
            </div>
          </div>

          {isNbg && (
            <div className="space-y-2.5 rounded-md border border-violet-200 bg-violet-50/60 p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 font-semibold text-violet-950">
                  <Clock className="h-3.5 w-3.5 text-violet-700" />
                  Quỹ giờ nghỉ bù từ tăng ca
                </span>
                {loadingBalance ? (
                  <span className="text-[11px] text-zinc-500">Đang kiểm tra...</span>
                ) : (
                  <Badge tone={availableHours > 0 ? 'success' : 'danger'} className="tabular-nums">
                    Còn lại khả dụng: {availableHours}h
                  </Badge>
                )}
              </div>

              {balanceData && (
                <div className="grid grid-cols-2 gap-1.5 rounded bg-white/80 px-2.5 py-1.5 text-[11px] text-zinc-700 border border-violet-100">
                  <div>
                    {(balanceData.carryOverHours ?? 0) !== 0 && (
                      <div className="text-indigo-800">
                        TC tồn năm trước: <strong>{balanceData.carryOverHours}h</strong>
                      </div>
                    )}
                    Tích lũy tăng ca (duyệt): <strong>{balanceData.earnedApprovedHours}h</strong>
                    {balanceData.earnedPendingHours > 0 && (
                      <span className="text-zinc-400"> (+{balanceData.earnedPendingHours}h chờ)</span>
                    )}
                  </div>
                  <div>
                    Đã dùng / Chờ NBG:{' '}
                    <strong>
                      {balanceData.usedApprovedHours}h / {balanceData.usedPendingHours}h
                    </strong>
                  </div>
                </div>
              )}

              <div>
                <Label htmlFor="nbg-hours-input">Số giờ nghỉ bù *</Label>
                <div className="flex flex-wrap items-center gap-1.5 mt-1">
                  {[1, 2, 3, 4, 8].map((h) => (
                    <button
                      key={h}
                      type="button"
                      onClick={() => {
                        setCompOffHours(String(h));
                        if (h === 8) setCompOffSession('FULL_DAY');
                        else if (compOffSession === 'FULL_DAY') setCompOffSession('MORNING');
                      }}
                      className={cn(
                        'rounded border px-2 py-1 text-[11px] font-semibold transition-colors cursor-pointer',
                        Number(compOffHours) === h
                          ? 'border-violet-600 bg-violet-600 text-white'
                          : 'border-zinc-200 bg-white text-zinc-700 hover:bg-violet-100'
                      )}
                    >
                      {h}h
                    </button>
                  ))}
                  <Input
                    id="nbg-hours-input"
                    type="number"
                    step="0.5"
                    min="0.5"
                    max="12"
                    required
                    value={compOffHours}
                    onChange={(e) => {
                      setCompOffHours(e.target.value);
                      if (Number(e.target.value) >= 8) setCompOffSession('FULL_DAY');
                    }}
                    className="h-7 w-20 text-xs font-mono text-center"
                  />
                </div>
              </div>

              <div>
                <Label>Buổi nghỉ bù *</Label>
                <div className="grid grid-cols-3 gap-1.5 mt-1">
                  {SESSION_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        setCompOffSession(opt.value);
                        if (opt.value === 'FULL_DAY') setCompOffHours('8');
                      }}
                      className={cn(
                        'rounded border py-1.5 text-[11px] font-semibold transition-colors cursor-pointer',
                        compOffSession === opt.value
                          ? 'border-violet-600 bg-violet-600 text-white'
                          : 'border-zinc-200 bg-white text-zinc-700 hover:bg-violet-100'
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {isNbgOverBalance && (
                <div className="rounded border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] font-medium text-red-700">
                  Không đủ quỹ giờ nghỉ bù! Nhân sự chỉ còn <strong>{availableHours}h</strong> khả dụng (không thể đăng ký {parsedHours}h).
                </div>
              )}
            </div>
          )}

          <div>
            <Label htmlFor="leave-reason-input">Lý do nghỉ (tùy chọn)</Label>
            <div className="mt-1 mb-1.5 flex flex-wrap gap-1.5">
              {QUICK_REASON_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => setReason(chip)}
                  className={cn(
                    'rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors cursor-pointer',
                    reason.trim() === chip
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                      : 'border-zinc-200 bg-zinc-50 text-zinc-600 hover:bg-emerald-50 hover:text-emerald-700'
                  )}
                >
                  {chip}
                </button>
              ))}
            </div>
            <textarea
              id="leave-reason-input"
              maxLength={500}
              rows={2}
              autoFocus={!isNbg}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Để trống sẽ tự ghi nhận 'Ghi nhận trên lịch làm việc'..."
              className="w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-950 placeholder:text-zinc-400 focus:border-emerald-600 focus:outline-none"
            />
          </div>

          <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] text-emerald-900">
            Lịch nghỉ sẽ được <strong>duyệt &amp; cập nhật ngay (✓)</strong> trên bảng. Hệ thống vẫn gửi thông báo để HCNS / Admin theo dõi.
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={onClose}>
              Hủy thay đổi
            </Button>
            <Button
              type="submit"
              className="bg-emerald-600 text-white hover:bg-emerald-700"
              disabled={
                submitMutation.isPending ||
                isNbgOverBalance ||
                isNbgInvalidHours ||
                (isNbg && loadingBalance)
              }
            >
              {submitMutation.isPending ? 'Đang lưu...' : 'Xác nhận & Lưu lịch'}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
