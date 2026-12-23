import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BellOff,
  BellRing,
  CheckCircle2,
  Loader2,
  Send,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { getApiErrorMessage, http } from '@/api/http';
import {
  getCurrentPushState,
  subscribeWebPush,
  unsubscribeWebPush,
  type PushConfigResponse,
  type PushSubscriptionItem,
  type WebPushState,
} from '@/lib/webPush';
import { Badge, Button } from '@/components/ui/primitives';

export function WebPushSettingsCard() {
  const queryClient = useQueryClient();
  const [pushState, setPushState] = useState<WebPushState>('prompt');
  const [currentEndpoint, setCurrentEndpoint] = useState<string | null>(null);
  const [busyToggle, setBusyToggle] = useState(false);

  const { data: config } = useQuery<PushConfigResponse>({
    queryKey: ['push-config'],
    queryFn: async () => {
      const res = await http.get('/push/config');
      return res.data.data;
    },
    staleTime: 5 * 60 * 1000,
  });

  const { data: subscriptions = [] } = useQuery<PushSubscriptionItem[]>({
    queryKey: ['push-subscriptions'],
    queryFn: async () => {
      const res = await http.get('/push/subscriptions');
      return res.data.data;
    },
  });

  const refreshPushState = async () => {
    const res = await getCurrentPushState();
    setPushState(res.state);
    setCurrentEndpoint(res.endpoint);
  };

  useEffect(() => {
    void refreshPushState();
  }, []);

  const currentDeviceSub =
    subscriptions.find((s) => currentEndpoint && s.endpoint === currentEndpoint) ?? null;

  const isSubscribed = pushState === 'subscribed';

  const handleEnable = async () => {
    if (!config?.configured || !config.publicKey) {
      toast.error('Máy chủ chưa cấu hình khóa VAPID cho thông báo đẩy.');
      return;
    }
    setBusyToggle(true);
    try {
      await subscribeWebPush(config.publicKey);
      await refreshPushState();
      await queryClient.invalidateQueries({ queryKey: ['push-subscriptions'] });
      toast.success('Đã bật thông báo đẩy cho thiết bị này!');
    } catch (err) {
      await refreshPushState();
      toast.error(err instanceof Error ? err.message : getApiErrorMessage(err));
    } finally {
      setBusyToggle(false);
    }
  };

  const handleDisable = async () => {
    setBusyToggle(true);
    try {
      await unsubscribeWebPush();
      await refreshPushState();
      await queryClient.invalidateQueries({ queryKey: ['push-subscriptions'] });
      toast.success('Đã tắt thông báo đẩy trên thiết bị này.');
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setBusyToggle(false);
    }
  };

  const prefsMutation = useMutation({
    mutationFn: async (patch: {
      notifyLeave?: boolean;
      notifyWorkShift?: boolean;
      notifyOvertime?: boolean;
    }) => {
      await http.patch('/push/preferences', {
        ...(currentEndpoint ? { endpoint: currentEndpoint } : {}),
        ...patch,
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['push-subscriptions'] });
      toast.success('Đã lưu tùy chọn thông báo đẩy.');
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const removeSubMutation = useMutation({
    mutationFn: async (sub: PushSubscriptionItem) => {
      await http.post('/push/unsubscribe', { id: sub.id });
    },
    onSuccess: async (_data, sub) => {
      if (sub.endpoint === currentEndpoint) {
        await refreshPushState();
      }
      void queryClient.invalidateQueries({ queryKey: ['push-subscriptions'] });
      toast.success('Đã gỡ thiết bị khỏi danh sách nhận thông báo.');
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const testPushMutation = useMutation({
    mutationFn: async () => {
      const res = await http.post('/push/test');
      return res.data.data as { sent: number; total: number; failed: number; removed: number };
    },
    onSuccess: (res) => {
      toast.success(`Đã gửi thông báo thử tới ${res.sent}/${res.total} thiết bị.`);
      if (res.removed > 0) {
        void queryClient.invalidateQueries({ queryKey: ['push-subscriptions'] });
      }
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const prefs = currentDeviceSub ?? {
    notifyLeave: true,
    notifyWorkShift: true,
    notifyOvertime: true,
  };

  return (
    <section className="rounded-xl border border-zinc-200 bg-white shadow-2xs overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 bg-zinc-50 px-5 py-3">
        <div className="flex items-center gap-2">
          <BellRing className="h-4 w-4 text-emerald-700" />
          <h3 className="text-sm font-semibold text-zinc-950">
            Thông báo đẩy trên thiết bị (Web Push)
          </h3>
        </div>
        {isSubscribed ? (
          <Badge tone="success">
            <CheckCircle2 className="mr-1 h-3 w-3" />
            Đang bật trên máy này
          </Badge>
        ) : pushState === 'denied' ? (
          <Badge tone="danger">Đang bị trình duyệt chặn</Badge>
        ) : (
          <Badge tone="neutral">Chưa bật</Badge>
        )}
      </div>

      <div className="p-5 space-y-4">
        {!config?.configured && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
            Máy chủ chưa cấu hình khóa <code>VAPID_PUBLIC_KEY</code>, <code>VAPID_PRIVATE_KEY</code>,{' '}
            <code>VAPID_SUBJECT</code> trên biến môi trường Vercel.
          </div>
        )}

        {pushState === 'ios-pwa-required' && (
          <div className="rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs text-sky-900">
            Trên iPhone / iPad, Apple yêu cầu cài ứng dụng ra màn hình chính trước: bấm nút{' '}
            <strong>Chia sẻ</strong> → chọn <strong>&quot;Thêm vào Màn hình chính&quot;</strong>, sau đó mở ứng dụng từ biểu tượng ngoài màn hình để bật thông báo đẩy.
          </div>
        )}

        {pushState === 'unsupported' && (
          <div className="rounded-lg border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-xs text-zinc-600">
            Trình duyệt hiện tại không hỗ trợ Web Push. Vui lòng dùng Chrome, Edge, Firefox mới nhất hoặc Safari iOS 16.4+.
          </div>
        )}

        {pushState === 'denied' && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
            Bạn đã chặn quyền thông báo trên trình duyệt. Hãy bấm biểu tượng khóa/cài đặt cạnh thanh địa chỉ web để chuyển mục <strong>Thông báo</strong> sang <strong>Cho phép</strong>.
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-zinc-600">
            Nhận popup thông báo ngay trên màn hình kể cả khi đã đóng tab web (giống YouTube / Facebook).
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isSubscribed ? (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => testPushMutation.mutate()}
                  disabled={testPushMutation.isPending}
                >
                  {testPushMutation.isPending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )}
                  <span>Gửi thử</span>
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="border-rose-200 text-rose-700 hover:bg-rose-50"
                  onClick={() => void handleDisable()}
                  disabled={busyToggle}
                >
                  {busyToggle ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <BellOff className="h-3.5 w-3.5" />
                  )}
                  <span>Tắt trên máy này</span>
                </Button>
              </>
            ) : (
              <Button
                size="sm"
                onClick={() => void handleEnable()}
                disabled={
                  busyToggle ||
                  !config?.configured ||
                  pushState === 'unsupported' ||
                  pushState === 'ios-pwa-required' ||
                  pushState === 'denied'
                }
              >
                {busyToggle ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <BellRing className="h-3.5 w-3.5" />
                )}
                <span>Bật thông báo đẩy</span>
              </Button>
            )}
          </div>
        </div>

        {/* Category toggles */}
        {subscriptions.length > 0 && (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 pt-1">
            {[
              {
                key: 'notifyLeave' as const,
                label: 'Đơn nghỉ & Lịch nghỉ',
                checked: prefs.notifyLeave,
              },
              {
                key: 'notifyWorkShift' as const,
                label: 'Chọn ca đi làm',
                checked: prefs.notifyWorkShift,
              },
              {
                key: 'notifyOvertime' as const,
                label: 'Tăng ca & Nghỉ bù',
                checked: prefs.notifyOvertime,
              },
            ].map((item) => (
              <label
                key={item.key}
                className="flex items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50/60 px-3 py-2 text-xs font-medium text-zinc-800 cursor-pointer hover:border-emerald-300"
              >
                <input
                  type="checkbox"
                  checked={item.checked}
                  disabled={prefsMutation.isPending}
                  onChange={(e) =>
                    prefsMutation.mutate({ [item.key]: e.target.checked })
                  }
                  className="h-3.5 w-3.5 accent-emerald-700"
                />
                <span>{item.label}</span>
              </label>
            ))}
          </div>
        )}

        {/* Registered devices list */}
        {subscriptions.length > 0 && (
          <div className="space-y-2 border-t border-zinc-100 pt-3">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
              Thiết bị đang nhận thông báo ({subscriptions.length})
            </div>
            <div className="space-y-1.5">
              {subscriptions.map((sub) => {
                const isCurrent = sub.endpoint === currentEndpoint;
                return (
                  <div
                    key={sub.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-zinc-200 px-3 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Smartphone className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 font-medium text-zinc-900">
                          <span className="truncate">{sub.deviceLabel || 'Trình duyệt web'}</span>
                          {isCurrent && <Badge tone="success">Thiết bị này</Badge>}
                        </div>
                        <div className="text-[10px] text-zinc-500">
                          Đăng ký:{' '}
                          {new Date(sub.createdAt).toLocaleString('vi-VN', {
                            day: '2-digit',
                            month: '2-digit',
                            year: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeSubMutation.mutate(sub)}
                      disabled={removeSubMutation.isPending}
                      className="rounded p-1 text-zinc-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                      title="Gỡ thiết bị này"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
