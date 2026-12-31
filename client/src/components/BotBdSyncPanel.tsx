import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Link2Off, RefreshCw, Send, UploadCloud } from 'lucide-react';
import { toast } from 'sonner';
import { getApiErrorMessage, http } from '@/api/http';
import { useAuth } from '@/stores/auth.context';
import { Badge, Button } from '@/components/ui/primitives';

interface BotBdSyncStatus {
  enabled: boolean;
  configured: boolean;
  baseUrl: string | null;
  departmentCode: string;
  outbox: {
    PENDING: number;
    PROCESSING: number;
    SENT: number;
    FAILED: number;
    DEAD_LETTER: number;
  };
}

export function BotBdSyncPanel() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const canManage = user?.role === 'ADMIN' || user?.role === 'HR_MANAGER';

  const [flushing, setFlushing] = useState(false);
  const [pushingMeta, setPushingMeta] = useState(false);

  const { data: status, error, isFetching, refetch } = useQuery<BotBdSyncStatus>({
    queryKey: ['bot-bd-sync-status'],
    queryFn: async () => {
      const res = await http.get('/integrations/bot-bd/status');
      return res.data.data;
    },
    retry: false,
  });

  if (!status) {
    if (!error) return null;
    return (
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-4 py-2.5 text-xs text-amber-800">
        <div className="flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>Không tải được trạng thái đồng bộ Bot Bảo Dưỡng: {getApiErrorMessage(error)}</span>
        </div>
        <Button variant="outline" size="sm" onClick={() => void refetch()} disabled={isFetching}>
          Thử lại
        </Button>
      </div>
    );
  }

  const hasErrors = status.outbox.FAILED > 0 || status.outbox.DEAD_LETTER > 0;

  const handleFlush = async () => {
    setFlushing(true);
    try {
      const res = await http.post('/integrations/bot-bd/flush', { limit: 100 });
      const { sent, failed } = res.data.data as { sent: number; failed: number };
      toast.success(`Đã đẩy bù ${sent} sự kiện${failed > 0 ? ` (${failed} lỗi)` : ''} sang Bot BD.`);
      await queryClient.invalidateQueries({ queryKey: ['bot-bd-sync-status'] });
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setFlushing(false);
    }
  };

  const handlePushMeta = async () => {
    setPushingMeta(true);
    try {
      const res = await http.post('/integrations/bot-bd/push-meta');
      const { shiftRulesSent, employeesSent } = res.data.data as {
        shiftRulesSent: number;
        employeesSent: number;
      };
      toast.success(
        `Đã đẩy lại ${shiftRulesSent} mã ca (gồm NCD) & ${employeesSent} nhân sự phòng ${status.departmentCode} sang Bot Bảo Dưỡng.`,
      );
      await queryClient.invalidateQueries({ queryKey: ['bot-bd-sync-status'] });
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setPushingMeta(false);
    }
  };

  return (
    <div className="mb-4 rounded-lg border border-zinc-200 bg-white shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-zinc-700">
            Đồng bộ HRM ↔ Bot Bảo Dưỡng ({status.departmentCode})
          </span>
          {status.enabled ? (
            <Badge tone="success">
              <CheckCircle2 className="mr-1 h-3 w-3 inline" /> Đang bật
            </Badge>
          ) : (
            <Badge tone="neutral">
              <Link2Off className="mr-1 h-3 w-3 inline" /> Chưa bật
            </Badge>
          )}
          {hasErrors && (
            <Badge tone="warning">
              <AlertTriangle className="mr-1 h-3 w-3 inline" /> Có lỗi hàng đợi
            </Badge>
          )}
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => void refetch()}
          disabled={isFetching}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} />
          <span>Làm mới</span>
        </Button>
      </div>

      <div className="flex flex-col gap-3 px-4 py-3 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-600 tabular-nums">
          <div>
            Chờ gửi: <strong className="text-zinc-900">{status.outbox.PENDING}</strong>
          </div>
          <div>
            Đã gửi: <strong className="text-emerald-700">{status.outbox.SENT}</strong>
          </div>
          <div>
            Lỗi: <strong className="text-amber-700">{status.outbox.FAILED}</strong>
          </div>
          <div>
            Dead-letter: <strong className="text-rose-700">{status.outbox.DEAD_LETTER}</strong>
          </div>
        </div>

        {canManage && !status.enabled && (
          <p className="text-xs text-amber-700">
            Cần bật biến môi trường <code>BOT_BD_SYNC_ENABLED=true</code> (và cấu hình{' '}
            <code>BOT_BD_SYNC_BASE_URL</code>, <code>HRM_SYNC_SECRET</code>) trên Vercel để đồng bộ.
          </p>
        )}

        {canManage && status.enabled && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void handleFlush()}
              disabled={flushing}
            >
              <Send className="h-3.5 w-3.5" />
              <span>{flushing ? 'Đang đẩy...' : 'Đẩy bù Outbox ngay'}</span>
            </Button>
            <Button
              size="sm"
              onClick={() => void handlePushMeta()}
              disabled={pushingMeta}
            >
              <UploadCloud className="h-3.5 w-3.5" />
              <span>{pushingMeta ? 'Đang đồng bộ...' : 'Đẩy lại Mã ca & Nhân sự BD'}</span>
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
