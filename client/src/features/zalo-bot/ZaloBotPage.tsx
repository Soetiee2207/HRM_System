import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bot,
  CheckCircle2,
  Copy,
  Link2,
  MessageSquareText,
  Play,
  RefreshCw,
  Save,
  Settings,
  Trash2,
  Users,
  Webhook,
} from 'lucide-react';
import { toast } from 'sonner';
import { getApiErrorMessage, http } from '@/api/http';
import { Badge, Button, Input, Label, Select } from '@/components/ui/primitives';
import { cn } from '@/lib/utils';

type TabKey = 'CONFIG' | 'GROUPS' | 'LINKS' | 'LOGS';

interface ZaloBotConfigDto {
  id: string;
  code: string;
  name: string;
  botDisplayName: string | null;
  hasToken: boolean;
  botTokenMasked: string | null;
  hasWebhookSecret: boolean;
  webhookPath: string;
  mode: 'WEBHOOK' | 'POLLING';
  approvalMode: 'AUTO_APPROVE' | 'REQUIRE_APPROVAL';
  isActive: boolean;
  autoRegisterGroups: boolean;
}

interface ZaloGroupDto {
  id: string;
  chatId: string;
  name: string;
  isActive: boolean;
  lastMessageAt: string | null;
}

interface ZaloLinkDto {
  id: string;
  zaloUserId: string;
  zaloDisplayName: string | null;
  createdAt: string;
  employee: {
    id: string;
    employeeCode: string;
    caddieNumber: string | null;
    fullName: string;
    position: string;
    status: string;
  };
}

interface ZaloLogDto {
  id: string;
  messageId: string;
  chatId: string;
  zaloUserId: string;
  zaloDisplayName: string | null;
  rawText: string;
  parsedCommand: string | null;
  outcome: string;
  replyText: string | null;
  replySent: boolean;
  createdAt: string;
}

const HELP_GUIDE_TEXT = `📋 HƯỚNG DẪN BÁO NGHỈ CADDIE (BOT ZALO)
────────────────────────
1. Liên kết Zalo với Mã Caddie (chỉ làm 1 lần):
   dk <mã caddie> <Họ và tên>
   VD: dk 03 Trần Thị Hồng Nhung
   (Lưu ý: Dùng Mã Caddie / số caddie như 03, 05, 137 — KHÔNG dùng Mã nhân viên 9xxx)

2. Báo nghỉ (bỏ mã caddie nếu đã dk):
   • Nghỉ tuần: xnt 25/12  |  xnt 03 25/12
   • Nghỉ phép: xnp 25/12 lý do  |  xnp 03 25/12 việc gia đình
   • Nửa phép:  xnp 25/12 0,5 lý do
   • Nhiều ngày: xnp 25/12-27/12  hoặc  xnp 25/12, 27/12
   • Loại khác: xnkl (không lương), xnb (bù giờ), xnl (lễ), xnbl (bù lễ), xnbt (bù tuần), xno (ốm), xnco (con ốm), xnbh (BH), xnts (thai sản)

3. Đổi / Hủy ngày nghỉ:
   • huy xnp 25/12  (hoặc huy xnp 03 25/12)
   • dc xnp 25/12 sang 27/12

4. Tra cứu phép còn lại:
   • tracuu  (hoặc tracuu 03)

⚠ Lưu ý: Bot chỉ dùng Mã Caddie làm chuẩn và chỉ ghi nhận cho nhân sự Caddie. Bộ phận khác & Quản lý vui lòng thao tác trên Lịch chia ca tuần HRM.`;

export function ZaloBotPage() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<TabKey>('CONFIG');

  // Config form state
  const [name, setName] = useState('Bot Zalo Nghỉ phép Caddie');
  const [botDisplayName, setBotDisplayName] = useState('');
  const [botToken, setBotToken] = useState('');
  const [webhookSecret, setWebhookSecret] = useState('');
  const [mode, setMode] = useState<'WEBHOOK' | 'POLLING'>('WEBHOOK');
  const [approvalMode, setApprovalMode] = useState<'AUTO_APPROVE' | 'REQUIRE_APPROVAL'>('AUTO_APPROVE');
  const [isActive, setIsActive] = useState(false);
  const [autoRegisterGroups, setAutoRegisterGroups] = useState(true);
  const [publicBaseUrl, setPublicBaseUrl] = useState(() => window.location.origin);

  // Simulator state
  const [simText, setSimText] = useState('xnp 01 25/12 việc gia đình');
  const [simReply, setSimReply] = useState<{ outcome: string; replyText: string | null } | null>(null);

  const { data: config, isLoading: loadingConfig } = useQuery<ZaloBotConfigDto>({
    queryKey: ['zalo-bot-config'],
    queryFn: async () => (await http.get('/zalo-bot/config')).data.data,
  });

  useEffect(() => {
    if (!config) return;
    setName(config.name);
    setBotDisplayName(config.botDisplayName ?? '');
    setMode(config.mode);
    setApprovalMode(config.approvalMode);
    setIsActive(config.isActive);
    setAutoRegisterGroups(config.autoRegisterGroups);
  }, [config]);

  const { data: groups = [] } = useQuery<ZaloGroupDto[]>({
    queryKey: ['zalo-bot-groups'],
    queryFn: async () => (await http.get('/zalo-bot/groups')).data.data,
    enabled: tab === 'GROUPS',
  });

  const { data: links = [] } = useQuery<ZaloLinkDto[]>({
    queryKey: ['zalo-bot-links'],
    queryFn: async () => (await http.get('/zalo-bot/links')).data.data,
    enabled: tab === 'LINKS',
  });

  const { data: logs = [], refetch: refetchLogs } = useQuery<ZaloLogDto[]>({
    queryKey: ['zalo-bot-logs'],
    queryFn: async () => (await http.get('/zalo-bot/logs')).data.data,
    enabled: tab === 'LOGS',
  });

  const saveConfigMutation = useMutation({
    mutationFn: async () => {
      await http.put('/zalo-bot/config', {
        name,
        botDisplayName: botDisplayName.trim() || null,
        ...(botToken.trim() ? { botToken: botToken.trim() } : {}),
        ...(webhookSecret.trim() ? { webhookSecret: webhookSecret.trim() } : {}),
        mode,
        approvalMode,
        isActive,
        autoRegisterGroups,
      });
    },
    onSuccess: () => {
      setBotToken('');
      setWebhookSecret('');
      queryClient.invalidateQueries({ queryKey: ['zalo-bot-config'] });
      toast.success('Đã lưu cấu hình Bot Zalo Caddie.');
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const testBotMutation = useMutation({
    mutationFn: async () => (await http.post('/zalo-bot/test')).data.data,
    onSuccess: (me: { account_name?: string; id?: string }) => {
      queryClient.invalidateQueries({ queryKey: ['zalo-bot-config'] });
      toast.success(`Kết nối thành công tới Bot "${me.account_name || me.id}"!`);
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const setWebhookMutation = useMutation({
    mutationFn: async () => (await http.post('/zalo-bot/set-webhook', { publicBaseUrl })).data.data,
    onSuccess: (data: { webhookUrl: string }) => {
      toast.success(`Đã đăng ký Webhook: ${data.webhookUrl}`);
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const simulateMutation = useMutation({
    mutationFn: async () => (await http.post('/zalo-bot/simulate', { text: simText })).data.data,
    onSuccess: (data: { outcome: string; replyText: string | null }) => {
      setSimReply(data);
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const toggleGroupMutation = useMutation({
    mutationFn: async ({ id, isActive: next }: { id: string; isActive: boolean }) => {
      await http.patch(`/zalo-bot/groups/${id}`, { isActive: next });
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['zalo-bot-groups'] }),
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const deleteGroupMutation = useMutation({
    mutationFn: async (id: string) => http.delete(`/zalo-bot/groups/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['zalo-bot-groups'] });
      toast.success('Đã xóa nhóm Zalo.');
    },
  });

  const deleteLinkMutation = useMutation({
    mutationFn: async (id: string) => http.delete(`/zalo-bot/links/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['zalo-bot-links'] });
      toast.success('Đã gỡ liên kết Zalo Caddie.');
    },
  });

  return (
    <div className="flex h-full flex-col overflow-hidden bg-white">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 px-4 py-3.5 sm:px-6 shrink-0">
        <div>
          <h1 className="flex items-center gap-2 text-base font-semibold tracking-tight text-zinc-950">
            <Bot className="h-4 w-4 text-emerald-700" />
            <span>Bot Zalo Nghỉ phép Caddie</span>
            {config?.isActive ? (
              <Badge tone="success">Đang bật</Badge>
            ) : (
              <Badge tone="neutral">Đang tắt</Badge>
            )}
          </h1>
          <p className="text-xs text-zinc-500">
            Chỉ ghi nhận lịch nghỉ phép riêng cho Caddie có số qua cú pháp nhóm Zalo. Các bộ phận khác thao tác trực tiếp trên Lịch chia ca tuần.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-md border border-zinc-200 bg-zinc-50 p-0.5 text-xs">
          {[
            { key: 'CONFIG', label: 'Cấu hình Bot', icon: Settings },
            { key: 'GROUPS', label: 'Nhóm Zalo', icon: Users },
            { key: 'LINKS', label: 'Liên kết Caddie', icon: Link2 },
            { key: 'LOGS', label: 'Nhật ký & Cú pháp', icon: MessageSquareText },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key as TabKey)}
                className={cn(
                  'flex items-center gap-1.5 rounded px-2.5 py-1.5 font-medium cursor-pointer transition-colors',
                  tab === item.key
                    ? 'bg-white text-zinc-950 shadow-2xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </header>

      <div className="flex-1 overflow-auto p-4 pb-24 sm:p-6 md:pb-8">
        <div className="mx-auto max-w-5xl space-y-5">
          {tab === 'CONFIG' && (
            <>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  saveConfigMutation.mutate();
                }}
                className="rounded-xl border border-zinc-200 bg-white p-5 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 pb-3">
                  <div className="text-sm font-semibold text-zinc-950">Thông số kết nối Zalo Bot Platform</div>
                  {loadingConfig && <span className="text-xs text-zinc-400">Đang tải...</span>}
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <Label>Tên cấu hình</Label>
                    <Input value={name} onChange={(e) => setName(e.target.value)} />
                  </div>
                  <div>
                    <Label>Tên hiển thị @mention của Bot</Label>
                    <Input
                      value={botDisplayName}
                      onChange={(e) => setBotDisplayName(e.target.value)}
                      placeholder="VD: Bot Caddie Đầm Vạc"
                    />
                  </div>
                  <div>
                    <Label>
                      Bot Token {config?.hasToken && <span className="text-emerald-700 font-normal">({config.botTokenMasked})</span>}
                    </Label>
                    <Input
                      type="password"
                      value={botToken}
                      onChange={(e) => setBotToken(e.target.value)}
                      placeholder={config?.hasToken ? 'Để trống nếu giữ token cũ...' : 'Dán Bot Token từ Zalo...'}
                    />
                  </div>
                  <div>
                    <Label>
                      Webhook Secret Token {config?.hasWebhookSecret && <span className="text-emerald-700 font-normal">(Đã thiết lập)</span>}
                    </Label>
                    <Input
                      type="password"
                      value={webhookSecret}
                      onChange={(e) => setWebhookSecret(e.target.value)}
                      placeholder={config?.hasWebhookSecret ? 'Để trống nếu giữ secret cũ...' : 'Tùy chọn bảo mật webhook...'}
                    />
                  </div>
                  <div>
                    <Label>Chế độ nhận tin</Label>
                    <Select value={mode} onChange={(e) => setMode(e.target.value as 'WEBHOOK' | 'POLLING')}>
                      <option value="WEBHOOK">Webhook (Khuyên dùng cho Vercel / Production)</option>
                      <option value="POLLING">Long Polling (Dùng khi chạy server liên tục)</option>
                    </Select>
                  </div>
                  <div>
                    <Label>Chế độ ghi nhận lịch nghỉ Caddie</Label>
                    <Select
                      value={approvalMode}
                      onChange={(e) => setApprovalMode(e.target.value as 'AUTO_APPROVE' | 'REQUIRE_APPROVAL')}
                    >
                      <option value="AUTO_APPROVE">Ghi thẳng vào Bảng phép &amp; Chấm công</option>
                      <option value="REQUIRE_APPROVAL">Tạo đơn chờ HCNS/Quản lý duyệt</option>
                    </Select>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-6 pt-1 text-xs">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isActive}
                      onChange={(e) => setIsActive(e.target.checked)}
                    />
                    <span className="font-medium text-zinc-900">Bật hoạt động Bot Zalo Caddie</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoRegisterGroups}
                      onChange={(e) => setAutoRegisterGroups(e.target.checked)}
                    />
                    <span className="text-zinc-700">Tự động nhận diện nhóm mới khi Bot được mời vào</span>
                  </label>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-100 pt-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={!config?.hasToken || testBotMutation.isPending}
                      onClick={() => testBotMutation.mutate()}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>{testBotMutation.isPending ? 'Đang kiểm tra...' : 'Kiểm tra kết nối (getMe)'}</span>
                    </Button>
                  </div>
                  <Button type="submit" size="sm" disabled={saveConfigMutation.isPending}>
                    <Save className="h-3.5 w-3.5" />
                    <span>{saveConfigMutation.isPending ? 'Đang lưu...' : 'Lưu cấu hình'}</span>
                  </Button>
                </div>
              </form>

              {mode === 'WEBHOOK' && (
                <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-zinc-900">
                    <Webhook className="h-4 w-4 text-emerald-700" />
                    <span>Đăng ký Webhook tự động lên Zalo</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      value={publicBaseUrl}
                      onChange={(e) => setPublicBaseUrl(e.target.value)}
                      placeholder="https://ten-mien-cua-ban.vercel.app"
                      className="flex-1 min-w-[260px] bg-white text-xs"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={!config?.hasToken || setWebhookMutation.isPending}
                      onClick={() => setWebhookMutation.mutate()}
                    >
                      <Webhook className="h-3.5 w-3.5" />
                      <span>{setWebhookMutation.isPending ? 'Đang đăng ký...' : 'Đăng ký Webhook'}</span>
                    </Button>
                  </div>
                  <div className="text-[11px] text-zinc-500 font-mono">
                    Đường dẫn nhận event: {publicBaseUrl.replace(/\/+$/, '')}{config?.webhookPath || '/api/v1/integrations/zalo/webhook/caddie-leave'}
                  </div>
                </div>
              )}

              {/* Live Syntax Simulator */}
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-5 space-y-3">
                <div>
                  <div className="text-sm font-semibold text-emerald-950">
                    Test thử cú pháp trực tiếp (không ghi dữ liệu thật)
                  </div>
                  <div className="text-xs text-zinc-600">
                    Luôn nhập <strong>Mã Caddie</strong> (VD: <code>03</code>, <code>137</code>), không nhập Mã nhân viên (<code>9xxx</code>). Thử: <code>hd</code>, <code>dk 03 Trần Thị Hồng Nhung</code>, <code>dk 9069 Trần Thị Hồng Nhung</code>, <code>xnp 03 25/12 lý do</code>, <code>tracuu 03</code>...
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Input
                    value={simText}
                    onChange={(e) => setSimText(e.target.value)}
                    placeholder="Nhập tin nhắn Zalo cần test..."
                    className="flex-1 min-w-[240px] bg-white"
                  />
                  <Button
                    type="button"
                    size="sm"
                    disabled={simulateMutation.isPending}
                    onClick={() => simulateMutation.mutate()}
                  >
                    <Play className="h-3.5 w-3.5" />
                    <span>{simulateMutation.isPending ? 'Đang chạy...' : 'Chạy thử'}</span>
                  </Button>
                </div>
                {simReply && (
                  <div className="rounded-lg border border-zinc-200 bg-white p-3 text-xs space-y-1.5">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-zinc-700">Kết quả:</span>
                      <Badge tone={simReply.outcome === 'ERROR' || simReply.outcome === 'REJECTED_NON_CADDIE' ? 'danger' : 'success'}>
                        {simReply.outcome}
                      </Badge>
                    </div>
                    <pre className="whitespace-pre-wrap font-sans text-zinc-800 leading-relaxed">
                      {simReply.replyText || '(Bot bỏ qua tin nhắn này)'}
                    </pre>
                  </div>
                )}
              </div>
            </>
          )}

          {tab === 'GROUPS' && (
            <div className="rounded-xl border border-zinc-200 bg-white overflow-hidden">
              <table className="w-full border-collapse text-xs">
                <thead className="border-b border-zinc-200 bg-zinc-50 text-left text-[11px] font-semibold uppercase text-zinc-600">
                  <tr>
                    <th className="px-3 py-2.5">Tên nhóm</th>
                    <th className="px-3 py-2.5">Chat ID</th>
                    <th className="px-3 py-2.5">Tin nhắn gần nhất</th>
                    <th className="px-3 py-2.5 text-center">Trạng thái</th>
                    <th className="px-3 py-2.5 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200">
                  {groups.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-zinc-500">
                        Chưa có nhóm Zalo nào. Mời Bot vào nhóm Caddie và nhắn <code>hd</code> để bot tự nhận diện.
                      </td>
                    </tr>
                  ) : (
                    groups.map((g) => (
                      <tr key={g.id} className="hover:bg-zinc-50/70">
                        <td className="px-3 py-2.5 font-medium text-zinc-900">{g.name}</td>
                        <td className="px-3 py-2.5 font-mono text-[11px] text-zinc-600">{g.chatId}</td>
                        <td className="px-3 py-2.5 text-zinc-500">
                          {g.lastMessageAt ? new Date(g.lastMessageAt).toLocaleString('vi-VN') : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          <Badge tone={g.isActive ? 'success' : 'neutral'}>
                            {g.isActive ? 'Đang bật' : 'Tạm tắt'}
                          </Badge>
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <div className="inline-flex items-center gap-1">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => toggleGroupMutation.mutate({ id: g.id, isActive: !g.isActive })}
                            >
                              {g.isActive ? 'Tắt' : 'Bật'}
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="text-zinc-500 hover:text-rose-600"
                              onClick={() => deleteGroupMutation.mutate(g.id)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'LINKS' && (
            <div className="rounded-xl border border-zinc-200 bg-white overflow-hidden">
              <table className="w-full border-collapse text-xs">
                <thead className="border-b border-zinc-200 bg-zinc-50 text-left text-[11px] font-semibold uppercase text-zinc-600">
                  <tr>
                    <th className="px-3 py-2.5">Mã Caddie (Bot)</th>
                    <th className="px-3 py-2.5">Mã NV</th>
                    <th className="px-3 py-2.5">Họ và tên</th>
                    <th className="px-3 py-2.5">Tên Zalo</th>
                    <th className="px-3 py-2.5">Zalo User ID</th>
                    <th className="px-3 py-2.5">Ngày liên kết</th>
                    <th className="px-3 py-2.5 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200">
                  {links.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-zinc-500">
                        Chưa có Caddie nào liên kết. Hướng dẫn Caddie nhắn: <code>dk &lt;mã caddie&gt; &lt;Họ tên&gt;</code> (không dùng Mã NV).
                      </td>
                    </tr>
                  ) : (
                    links.map((l) => (
                      <tr key={l.id} className="hover:bg-zinc-50/70">
                        <td className="px-3 py-2.5 font-mono font-bold text-emerald-800">
                          #{l.employee.caddieNumber}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[11px] text-zinc-600">
                          {l.employee.employeeCode}
                        </td>
                        <td className="px-3 py-2.5 font-medium text-zinc-900">
                          {l.employee.fullName}
                        </td>
                        <td className="px-3 py-2.5 text-zinc-700">{l.zaloDisplayName || '—'}</td>
                        <td className="px-3 py-2.5 font-mono text-[11px] text-zinc-500">{l.zaloUserId}</td>
                        <td className="px-3 py-2.5 text-zinc-500">
                          {new Date(l.createdAt).toLocaleString('vi-VN')}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <Button
                            variant="outline"
                            size="sm"
                            className="text-rose-700 hover:bg-rose-50"
                            onClick={() => deleteLinkMutation.mutate(l.id)}
                          >
                            Gỡ liên kết
                          </Button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'LOGS' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-emerald-950">
                    Mẫu hướng dẫn cú pháp gửi vào nhóm Zalo Caddie
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      navigator.clipboard.writeText(HELP_GUIDE_TEXT);
                      toast.success('Đã sao chép hướng dẫn cú pháp!');
                    }}
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>Sao chép</span>
                  </Button>
                </div>
                <pre className="whitespace-pre-wrap rounded-md border border-emerald-200 bg-white p-3 text-[11px] font-sans text-zinc-800 leading-relaxed">
                  {HELP_GUIDE_TEXT}
                </pre>
              </div>

              <div className="rounded-xl border border-zinc-200 bg-white overflow-hidden">
                <div className="flex items-center justify-between border-b border-zinc-200 bg-zinc-50 px-4 py-2.5">
                  <span className="text-xs font-semibold text-zinc-900">50 tin nhắn Bot xử lý gần nhất</span>
                  <Button variant="ghost" size="sm" onClick={() => refetchLogs()}>
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>Làm mới</span>
                  </Button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-xs">
                    <thead className="border-b border-zinc-200 bg-zinc-50/60 text-left text-[11px] font-semibold uppercase text-zinc-600">
                      <tr>
                        <th className="px-3 py-2">Thời gian</th>
                        <th className="px-3 py-2">Người gửi</th>
                        <th className="px-3 py-2">Tin nhắn</th>
                        <th className="px-3 py-2">Kết quả</th>
                        <th className="px-3 py-2">Phản hồi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-200">
                      {logs.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-4 py-8 text-center text-zinc-500">
                            Chưa có lịch sử tin nhắn nào.
                          </td>
                        </tr>
                      ) : (
                        logs.map((log) => (
                          <tr key={log.id} className="hover:bg-zinc-50/70 align-top">
                            <td className="px-3 py-2 whitespace-nowrap text-[11px] text-zinc-500">
                              {new Date(log.createdAt).toLocaleString('vi-VN')}
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap text-zinc-800">
                              {log.zaloDisplayName || log.zaloUserId}
                            </td>
                            <td className="px-3 py-2 font-mono text-[11px] text-zinc-900 max-w-[200px] break-words">
                              {log.rawText}
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              <Badge
                                tone={
                                  log.outcome === 'ERROR' || log.outcome === 'REJECTED_NON_CADDIE'
                                    ? 'danger'
                                    : log.outcome === 'LEAVE_RECORDED' || log.outcome === 'REGISTERED'
                                      ? 'success'
                                      : 'neutral'
                                }
                              >
                                {log.outcome}
                              </Badge>
                            </td>
                            <td className="px-3 py-2 text-[11px] text-zinc-600 max-w-[320px] whitespace-pre-wrap">
                              {log.replyText || '—'}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
