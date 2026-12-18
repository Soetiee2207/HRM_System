import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Send, ArrowRight } from 'lucide-react';
import { toast } from 'sonner';
import { http, getApiErrorMessage } from '@/api/http';
import { Button, Input, Label } from '@/components/ui/primitives';
import { cn } from '@/lib/utils';

const LEAVE_OPTIONS = [
  { code: 'NP', label: 'Nghỉ phép (1 ngày)', desc: 'Trừ quỹ phép năm' },
  { code: '1/2P', label: 'Nửa ngày phép', desc: 'Trừ 0.5 ngày phép' },
  { code: 'NT', label: 'Nghỉ tuần (NT)', desc: 'Tối đa 1 ngày/tuần' },
  { code: 'NKL', label: 'Nghỉ không lương', desc: 'Không trừ quỹ phép' },
  { code: 'NỐ', label: 'Nghỉ ốm', desc: 'Theo chế độ' },
  { code: 'NCỐ', label: 'Nghỉ con ốm', desc: 'Theo chế độ' },
  { code: 'NBT', label: 'Nghỉ bù tuần', desc: 'Nghỉ bù' },
  { code: 'NBG', label: 'Nghỉ bù giờ', desc: 'Nghỉ bù' },
];

export function CaddieLeaveRequestPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();

  const [workDate, setWorkDate] = useState(() => searchParams.get('date') || '2027-01-04');
  const [shiftCode, setShiftCode] = useState('NP');
  const [reason, setReason] = useState('');
  const [autoConvertToUnpaid, setAutoConvertToUnpaid] = useState(true);

  const { data: overview } = useQuery<{
    today: { date: string };
    leaveBalance: { availableNow: number; isOutOfLeave: boolean };
  }>({
    queryKey: ['caddie-overview', 2027],
    queryFn: async () => {
      const res = await http.get('/caddie/overview', { params: { year: 2027 } });
      return res.data.data;
    },
  });

  useEffect(() => {
    if (!searchParams.get('date') && overview?.today.date) {
      setWorkDate(overview.today.date);
    }
  }, [overview?.today.date, searchParams]);

  const availableNow = overview?.leaveBalance.availableNow ?? 0;
  const neededDays = shiftCode === 'NP' ? 1 : shiftCode === '1/2P' ? 0.5 : 0;
  const isInsufficientAnnualLeave = neededDays > 0 && availableNow < neededDays;

  const submitMutation = useMutation({
    mutationFn: async () => {
      const res = await http.post('/caddie/leave-requests', {
        workDate,
        requestedShiftCode: shiftCode,
        reason: reason.trim(),
        autoConvertToUnpaid: isInsufficientAnnualLeave ? autoConvertToUnpaid : false,
      });
      return res.data.data;
    },
    onSuccess: (data) => {
      if (data.convertedToUnpaid) {
        toast.info('Hết phép tháng nên đơn đã tự chuyển sang Nghỉ không lương (NKL) chờ duyệt.');
      } else {
        toast.success('Đã gửi đơn xin nghỉ chờ Trưởng bộ phận Caddie duyệt!');
      }
      queryClient.invalidateQueries({ queryKey: ['caddie-overview'] });
      queryClient.invalidateQueries({ queryKey: ['caddie-schedule'] });
      queryClient.invalidateQueries({ queryKey: ['caddie-requests'] });
      navigate('/caddie/requests');
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (reason.trim().length < 3) {
      toast.error('Vui lòng nhập lý do xin nghỉ (tối thiểu 3 ký tự).');
      return;
    }
    submitMutation.mutate();
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-base font-bold text-zinc-950">Viết đơn xin nghỉ</h1>
        <p className="text-xs text-zinc-500">
          Quỹ phép khả dụng hiện tại:{' '}
          <strong className={availableNow <= 0 ? 'text-red-700' : 'text-emerald-800'}>
            {Number.isInteger(availableNow) ? availableNow : availableNow.toFixed(1)} ngày
          </strong>
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-4 shadow-2xs">
        <div>
          <Label htmlFor="caddie-req-date">1. Chọn ngày xin nghỉ *</Label>
          <Input
            id="caddie-req-date"
            type="date"
            required
            className="mt-1 h-11 text-sm"
            value={workDate}
            onChange={(e) => setWorkDate(e.target.value)}
          />
        </div>

        <div>
          <Label>2. Chọn loại nghỉ *</Label>
          <div className="mt-1.5 grid grid-cols-2 gap-2">
            {LEAVE_OPTIONS.map((opt) => (
              <button
                key={opt.code}
                type="button"
                onClick={() => setShiftCode(opt.code)}
                className={cn(
                  'rounded-xl border p-2.5 text-left transition-all cursor-pointer',
                  shiftCode === opt.code
                    ? 'border-emerald-600 bg-emerald-50 ring-2 ring-emerald-500/20'
                    : 'border-zinc-200 bg-white hover:border-zinc-300'
                )}
              >
                <div className="text-xs font-bold text-zinc-950">{opt.label}</div>
                <div className="text-[10px] text-zinc-500">{opt.desc}</div>
              </button>
            ))}
          </div>
        </div>

        {isInsufficientAnnualLeave && (
          <div className="rounded-xl border border-red-300 bg-red-50 p-3 text-xs text-red-950 space-y-2">
            <div className="flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
              <div>
                <div className="font-bold text-red-800">
                  Bạn đã hết phép khả dụng tháng này (còn {availableNow} ngày)
                </div>
                <p className="mt-0.5">
                  Để tiếp tục gửi đơn, hệ thống sẽ tự chuyển loại nghỉ sang{' '}
                  <strong>Nghỉ không lương (NKL)</strong>.
                </p>
              </div>
            </div>
            <label className="flex items-center gap-2 font-medium text-red-900 cursor-pointer pl-6">
              <input
                type="checkbox"
                checked={autoConvertToUnpaid}
                onChange={(e) => setAutoConvertToUnpaid(e.target.checked)}
              />
              <span>Đồng ý chuyển sang Nghỉ không lương (NKL)</span>
            </label>
          </div>
        )}

        <div>
          <Label htmlFor="caddie-req-reason">3. Lý do xin nghỉ (Bắt buộc) *</Label>
          <textarea
            id="caddie-req-reason"
            required
            minLength={3}
            maxLength={500}
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="VD: Xin nghỉ giải quyết việc gia đình / Khám sức khỏe..."
            className="mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2.5 text-sm text-zinc-950 placeholder:text-zinc-400 focus:border-emerald-600 focus:outline-none"
          />
        </div>

        {/* Workflow diagram banner */}
        <div className="flex flex-wrap items-center justify-center gap-1.5 rounded-xl bg-zinc-50 px-3 py-2 text-[11px] text-zinc-600">
          <span className="font-medium text-emerald-800">Caddie gửi đơn</span>
          <ArrowRight className="h-3 w-3" />
          <span>Trưởng BP Caddie duyệt</span>
          <ArrowRight className="h-3 w-3" />
          <span className="font-medium text-emerald-700">Ghi nhận lịch ngay &amp; Thông báo HCNS</span>
        </div>

        <Button
          type="submit"
          className="w-full h-12 rounded-xl text-sm font-semibold"
          disabled={
            submitMutation.isPending ||
            reason.trim().length < 3 ||
            (isInsufficientAnnualLeave && !autoConvertToUnpaid)
          }
        >
          <Send className="h-4 w-4" />
          <span>
            {submitMutation.isPending
              ? 'Đang gửi đơn...'
              : isInsufficientAnnualLeave && autoConvertToUnpaid
                ? 'Gửi đơn Nghỉ không lương (NKL)'
                : 'Gửi Trưởng bộ phận duyệt'}
          </span>
        </Button>
      </form>
    </div>
  );
}
