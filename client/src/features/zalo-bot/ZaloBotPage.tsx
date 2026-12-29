import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  BookOpen,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  MessageSquareText,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  Settings,
  Trash2,
  Users,
  Webhook,
} from 'lucide-react';
import { toast } from 'sonner';
import { getApiErrorMessage, http } from '@/api/http';
import { Badge, Button, Input, Label, Select } from '@/components/ui/primitives';
import { cn } from '@/lib/utils';
import { formatDateTimeDMY } from '@/lib/dateFormat';

type TabKey = 'CONFIG' | 'TEMPLATES' | 'GROUPS' | 'LOGS';

interface ZaloTemplateVariableMeta {
  key: string;
  label: string;
  sample: string;
}

interface ZaloReplyTemplateMeta {
  key: string;
  commandLabel: string;
  title: string;
  description: string;
  variables: ZaloTemplateVariableMeta[];
}

interface ZaloCommandGuideItem {
  key: string;
  group: string;
  code: string;
  aliases: string[];
  name: string;
  syntax: string;
  example: string;
  note: string;
}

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
  replyMode: 'DAILY_DIGEST' | 'IMMEDIATE';
  digestHour: number;
  lastDigestSentAt: string | null;
  isActive: boolean;
  autoRegisterGroups: boolean;
  replyTemplates: Record<string, string>;
  defaultReplyTemplates: Record<string, string>;
  templateMeta: ZaloReplyTemplateMeta[];
  commandAliases: Record<string, string[]>;
  defaultCommandAliases: Record<string, string[]>;
  commandGuide: ZaloCommandGuideItem[];
}

interface ZaloGroupDto {
  id: string;
  chatId: string;
  name: string;
  isActive: boolean;
  lastMessageAt: string | null;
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
  digestStatus?: string | null;
  digestSentAt?: string | null;
  createdAt: string;
}

interface ZaloDigestQueueGroupDto {
  chatId: string;
  groupName: string;
  isActive: boolean;
  eventCount: number;
  lineCount: number;
  lines: string[];
  previewText: string;
}

interface ZaloDigestQueueDto {
  replyMode: 'DAILY_DIGEST' | 'IMMEDIATE';
  digestHour: number;
  lastDigestSentAt: string | null;
  totalGroups: number;
  totalEvents: number;
  totalLines: number;
  groups: ZaloDigestQueueGroupDto[];
}

function previewReplyTemplate(template: string, variables: ZaloTemplateVariableMeta[]): string {
  const map: Record<string, string> = {};
  for (const v of variables) {
    map[v.key] = v.sample;
  }
  const outLines: string[] = [];
  for (const rawLine of template.split('\n')) {
    const isStandalonePlaceholder = /^\{\{\s*[a-zA-Z0-9_]+\s*\}\}$/.test(rawLine.trim());
    const replaced = rawLine.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key: string) => {
      return map[key] ?? '';
    });
    if (isStandalonePlaceholder && replaced.trim().length === 0) {
      continue;
    }
    outLines.push(replaced);
  }
  return outLines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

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
  const [replyMode, setReplyMode] = useState<'DAILY_DIGEST' | 'IMMEDIATE'>('DAILY_DIGEST');
  const [digestHour, setDigestHour] = useState<number>(18);
  const [isActive, setIsActive] = useState(false);
  const [autoRegisterGroups, setAutoRegisterGroups] = useState(true);
  const [publicBaseUrl, setPublicBaseUrl] = useState(() => window.location.origin);

  // Reply template editor state
  const [replyTemplates, setReplyTemplates] = useState<Record<string, string>>({});
  const [aliasDrafts, setAliasDrafts] = useState<Record<string, string>>({});
  const [expandedTemplateKey, setExpandedTemplateKey] = useState<string>('LEAVE_AUTO_APPROVED');
  const textareaRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});

  // Manual group form state
  const [newGroupChatId, setNewGroupChatId] = useState('');
  const [newGroupName, setNewGroupName] = useState('');

  // Simulator state
  const [simText, setSimText] = useState('03 xnp 24/12');
  const [simReply, setSimReply] = useState<{
    outcome: string;
    replyText: string | null;
    shouldSendReply?: boolean;
    digestQueued?: boolean;
    digestLines?: string[];
  } | null>(null);
  const simBoxRef = useRef<HTMLDivElement | null>(null);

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
    setReplyMode(config.replyMode ?? 'DAILY_DIGEST');
    setDigestHour(config.digestHour ?? 18);
    setIsActive(config.isActive);
    setAutoRegisterGroups(config.autoRegisterGroups);
    setReplyTemplates(config.replyTemplates ?? {});
    const drafts: Record<string, string> = {};
    for (const [k, list] of Object.entries(config.commandAliases ?? {})) {
      drafts[k] = list.join(', ');
    }
    setAliasDrafts(drafts);
  }, [config]);

  const defaultTemplates = config?.defaultReplyTemplates ?? {};
  const defaultAliases = config?.defaultCommandAliases ?? {};
  const templateMeta = config?.templateMeta ?? [];
  const commandGuide = config?.commandGuide ?? [];

  const hasUnsavedAliases = useMemo(() => {
    if (!config?.commandAliases) return false;
    return Object.entries(config.commandAliases).some(([k, list]) => {
      const current = (aliasDrafts[k] ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean).join(',');
      return current !== list.join(',');
    });
  }, [config, aliasDrafts]);

  const groupedCommands = useMemo(() => {
    const map = new Map<string, ZaloCommandGuideItem[]>();
    for (const item of commandGuide) {
      const list = map.get(item.group) ?? [];
      list.push(item);
      map.set(item.group, list);
    }
    return Array.from(map.entries());
  }, [commandGuide]);

  const hasUnsavedTemplates = useMemo(() => {
    if (!config) return false;
    return templateMeta.some(
      (m) => (replyTemplates[m.key] ?? '').trim() !== (config.replyTemplates?.[m.key] ?? '').trim()
    );
  }, [config, replyTemplates, templateMeta]);

  const { data: groups = [] } = useQuery<ZaloGroupDto[]>({
    queryKey: ['zalo-bot-groups'],
    queryFn: async () => (await http.get('/zalo-bot/groups')).data.data,
    enabled: tab === 'GROUPS',
  });

  const { data: logs = [], refetch: refetchLogs } = useQuery<ZaloLogDto[]>({
    queryKey: ['zalo-bot-logs'],
    queryFn: async () => (await http.get('/zalo-bot/logs')).data.data,
    enabled: tab === 'LOGS',
  });

  const { data: digestQueue, refetch: refetchDigestQueue } = useQuery<ZaloDigestQueueDto>({
    queryKey: ['zalo-bot-digest-queue'],
    queryFn: async () => (await http.get('/zalo-bot/digest-queue')).data.data,
    enabled: tab === 'CONFIG' || tab === 'LOGS',
  });

  const sendDigestMutation = useMutation({
    mutationFn: async (chatId?: string) =>
      (await http.post('/zalo-bot/send-digest', chatId ? { chatId } : {})).data.data,
    onSuccess: (res: { sentGroups: number; sentLines: number; errors: Array<{ chatId: string; error: string }> }) => {
      queryClient.invalidateQueries({ queryKey: ['zalo-bot-digest-queue'] });
      queryClient.invalidateQueries({ queryKey: ['zalo-bot-logs'] });
      queryClient.invalidateQueries({ queryKey: ['zalo-bot-config'] });
      if (res.sentGroups > 0) {
        toast.success(`Đã gửi tổng hợp ${res.sentLines} lượt tới ${res.sentGroups} nhóm.`);
      } else if (res.errors?.length) {
        toast.error(`Lỗi gửi tổng hợp: ${res.errors[0].error}`);
      } else {
        toast.info('Không có tin nhắn nào đang chờ gửi tổng hợp.');
      }
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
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
        replyMode,
        digestHour,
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

  const saveTemplatesMutation = useMutation({
    mutationFn: async (templatesToSave: Record<string, string> | null) => {
      await http.put('/zalo-bot/config', {
        replyTemplates: templatesToSave,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['zalo-bot-config'] });
      toast.success('Đã lưu cấu hình mẫu phản hồi Bot Zalo.');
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

  const saveAliasesMutation = useMutation({
    mutationFn: async (aliasesToSave: Record<string, string> | null) => {
      await http.put('/zalo-bot/config', {
        commandAliases: aliasesToSave,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['zalo-bot-config'] });
      toast.success('Đã lưu cú pháp lệnh Bot Zalo.');
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const enableBotNowMutation = useMutation({
    mutationFn: async () => http.put('/zalo-bot/config', { isActive: true }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['zalo-bot-config'] });
      toast.success('Đã bật hoạt động Bot Zalo!');
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const addGroupMutation = useMutation({
    mutationFn: async () =>
      http.post('/zalo-bot/groups', {
        chatId: newGroupChatId.trim(),
        name: newGroupName.trim(),
      }),
    onSuccess: () => {
      setNewGroupChatId('');
      setNewGroupName('');
      queryClient.invalidateQueries({ queryKey: ['zalo-bot-groups'] });
      toast.success('Đã thêm nhóm Zalo.');
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const setWebhookMutation = useMutation({
    mutationFn: async () => (await http.post('/zalo-bot/set-webhook', { publicBaseUrl })).data.data,
    onSuccess: (data: { webhookUrl: string; autoEnabled?: boolean }) => {
      queryClient.invalidateQueries({ queryKey: ['zalo-bot-config'] });
      toast.success(
        data.autoEnabled
          ? `Đã đăng ký Webhook & tự động bật Bot: ${data.webhookUrl}`
          : `Đã đăng ký Webhook: ${data.webhookUrl}`
      );
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const simulateMutation = useMutation({
    mutationFn: async (customText?: string) => {
      const textToRun = (customText ?? simText).trim();
      return (
        await http.post('/zalo-bot/simulate', {
          text: textToRun,
          replyTemplates,
          commandAliases: aliasDrafts,
        })
      ).data.data;
    },
    onSuccess: (data: {
      outcome: string;
      replyText: string | null;
      shouldSendReply?: boolean;
      digestQueued?: boolean;
      digestLines?: string[];
    }) => {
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

  const insertVariable = (templateKey: string, varKey: string) => {
    const token = `{{${varKey}}}`;
    const el = textareaRefs.current[templateKey];
    const currentVal = replyTemplates[templateKey] ?? '';
    if (el && typeof el.selectionStart === 'number') {
      const start = el.selectionStart;
      const end = el.selectionEnd ?? start;
      const next = `${currentVal.slice(0, start)}${token}${currentVal.slice(end)}`;
      setReplyTemplates((prev) => ({ ...prev, [templateKey]: next }));
      requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(start + token.length, start + token.length);
      });
    } else {
      setReplyTemplates((prev) => ({ ...prev, [templateKey]: `${currentVal}${token}` }));
    }
  };

  const handleQuickTest = (example: string) => {
    setSimText(example);
    simulateMutation.mutate(example);
    requestAnimationFrame(() => {
      simBoxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  };

  const helpGuideText =
    replyTemplates.HELP || defaultTemplates.HELP || 'Đang tải hướng dẫn cú pháp...';

  const renderSimulatorBox = () => (
    <div
      ref={simBoxRef}
      className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-5 space-y-3"
    >
      <div>
        <div className="text-sm font-semibold text-emerald-950">
          Test thử cú pháp trực tiếp (không ghi dữ liệu thật)
        </div>
        <div className="text-xs text-zinc-600">
          Nhập trực tiếp <strong>Mã Caddie</strong> (VD: <code>03 xnp 24/12</code>, <code>03 nt 24/12</code>, <code>caddie 03 xnp 24.12</code>). Không nhập Mã nhân viên (<code>9xxx</code>).
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Input
          value={simText}
          onChange={(e) => setSimText(e.target.value)}
          placeholder="VD: 03 xnp 24/12 | 03 xnt 25/12 | 03 huy 24/12 | 03 tracuu"
          className="flex-1 min-w-[240px] bg-white"
        />
        <Button
          type="button"
          size="sm"
          disabled={simulateMutation.isPending || !simText.trim()}
          onClick={() => simulateMutation.mutate(simText)}
        >
          <Play className="h-3.5 w-3.5" />
          <span>{simulateMutation.isPending ? 'Đang chạy...' : 'Chạy thử'}</span>
        </Button>
      </div>
      {simReply && (
        <div className="rounded-lg border border-zinc-200 bg-white p-3.5 text-xs space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-zinc-700">Kết quả:</span>
            <Badge
              tone={
                simReply.outcome === 'ERROR' ||
                simReply.outcome === 'REJECTED_NON_CADDIE' ||
                simReply.outcome === 'UNRECOGNIZED'
                  ? 'danger'
                  : 'success'
              }
            >
              {simReply.outcome}
            </Badge>
            {simReply.shouldSendReply && <Badge tone="info">Trả lời ngay</Badge>}
            {simReply.digestQueued && (
              <Badge tone="warning">
                Chờ gửi {String(digestHour).padStart(2, '0')}:00
              </Badge>
            )}
          </div>
          <pre className="whitespace-pre-wrap font-sans text-zinc-800 leading-relaxed">
            {simReply.replyText || '(Bot bỏ qua tin nhắn này)'}
          </pre>
        </div>
      )}
    </div>
  );

  return (
    <div className="flex h-full flex-col overflow-hidden bg-white">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 px-4 py-3 sm:px-6 shrink-0">
        <div>
          <h1 className="flex items-center gap-2 text-base font-semibold tracking-tight text-zinc-950">
            <Bot className="h-4 w-4 text-emerald-700" />
            <span>Bot Zalo Nghỉ phép Caddie</span>
            {config?.isActive ? (
              <Badge tone="success">Đang bật</Badge>
            ) : (
              <Badge tone="danger">Đang tắt</Badge>
            )}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-md border border-zinc-200 bg-zinc-50 p-0.5 text-xs">
          {[
            { key: 'CONFIG', label: 'Cấu hình Bot', icon: Settings },
            { key: 'TEMPLATES', label: 'Cú pháp & Phản hồi', icon: BookOpen },
            { key: 'GROUPS', label: 'Nhóm Zalo', icon: Users },
            { key: 'LOGS', label: 'Nhật ký', icon: MessageSquareText },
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
        <div className="mx-auto max-w-6xl space-y-5">
          {config && !config.isActive && (tab === 'CONFIG' || tab === 'GROUPS') && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-900">
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
                <span>
                  <strong>Bot đang TẮT</strong> — mọi tin nhắn và sự kiện nhóm từ Zalo đều đang bị bỏ qua.
                </span>
              </div>
              <Button
                type="button"
                size="sm"
                className="bg-rose-600 hover:bg-rose-700"
                disabled={enableBotNowMutation.isPending}
                onClick={() => enableBotNowMutation.mutate()}
              >
                {enableBotNowMutation.isPending ? 'Đang bật...' : 'Bật Bot ngay'}
              </Button>
            </div>
          )}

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
                      Bot Token{' '}
                      {config?.hasToken && (
                        <span className="text-emerald-700 font-normal">({config.botTokenMasked})</span>
                      )}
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
                      Webhook Secret Token{' '}
                      {config?.hasWebhookSecret && (
                        <span className="text-emerald-700 font-normal">(Đã thiết lập)</span>
                      )}
                    </Label>
                    <Input
                      type="password"
                      value={webhookSecret}
                      onChange={(e) => setWebhookSecret(e.target.value)}
                      placeholder={
                        config?.hasWebhookSecret ? 'Để trống nếu giữ secret cũ...' : 'Tùy chọn bảo mật webhook...'
                      }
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
                  <div>
                    <Label>Chế độ xác nhận trên nhóm</Label>
                    <Select
                      value={replyMode}
                      onChange={(e) => setReplyMode(e.target.value as 'DAILY_DIGEST' | 'IMMEDIATE')}
                    >
                      <option value="DAILY_DIGEST">
                        Gom 1 tin nhắn lúc {String(digestHour).padStart(2, '0')}:00 hằng ngày (lỗi báo ngay)
                      </option>
                      <option value="IMMEDIATE">Trả lời xác nhận ngay từng tin nhắn</option>
                    </Select>
                  </div>
                  <div>
                    <Label>Giờ gửi tổng hợp hằng ngày (giờ VN)</Label>
                    <Select
                      value={String(digestHour)}
                      disabled={replyMode !== 'DAILY_DIGEST'}
                      onChange={(e) => setDigestHour(Number(e.target.value))}
                    >
                      {[17, 18, 19, 20, 21].map((h) => (
                        <option key={h} value={String(h)}>
                          {String(h).padStart(2, '0')}:00
                        </option>
                      ))}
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
                    Đường dẫn nhận event: {publicBaseUrl.replace(/\/+$/, '')}
                    {config?.webhookPath || '/api/v1/integrations/zalo/webhook/caddie-leave'}
                  </div>
                </div>
              )}

              <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-amber-950">
                    <Clock className="h-4 w-4 text-amber-700" />
                    <span>
                      Hàng chờ xác nhận {String(digestQueue?.digestHour ?? digestHour).padStart(2, '0')}:00 hôm nay
                    </span>
                    <Badge tone={digestQueue && digestQueue.totalLines > 0 ? 'warning' : 'neutral'}>
                      {digestQueue?.totalLines ?? 0} lượt / {digestQueue?.totalGroups ?? 0} nhóm
                    </Badge>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => refetchDigestQueue()}
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>Làm mới</span>
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      className="bg-amber-600 hover:bg-amber-700"
                      disabled={
                        sendDigestMutation.isPending ||
                        !digestQueue ||
                        digestQueue.totalLines === 0 ||
                        !config?.isActive
                      }
                      onClick={() => sendDigestMutation.mutate(undefined)}
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>{sendDigestMutation.isPending ? 'Đang gửi...' : 'Gửi tổng hợp ngay'}</span>
                    </Button>
                  </div>
                </div>
                {digestQueue?.lastDigestSentAt && (
                  <div className="text-[11px] text-zinc-600">
                    Lần gửi gần nhất: {formatDateTimeDMY(digestQueue.lastDigestSentAt)}
                  </div>
                )}
                {!digestQueue || digestQueue.groups.length === 0 ? (
                  <div className="text-xs text-zinc-500">
                    Hiện chưa có lượt báo nghỉ nào đang chờ gửi tổng hợp.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {digestQueue.groups.map((grp) => (
                      <div
                        key={grp.chatId}
                        className="rounded-lg border border-amber-200/80 bg-white p-3 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-zinc-900">{grp.groupName}</span>
                            <span className="font-mono text-[10px] text-zinc-400">{grp.chatId}</span>
                            {!grp.isActive && <Badge tone="neutral">Nhóm đang tắt</Badge>}
                          </div>
                          <span className="text-[11px] font-medium text-amber-800">
                            {grp.lineCount} lượt ({grp.eventCount} tin)
                          </span>
                        </div>
                        <pre className="whitespace-pre-wrap rounded bg-zinc-50 p-2.5 text-[11px] font-sans text-zinc-800 leading-relaxed">
                          {grp.previewText}
                        </pre>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {renderSimulatorBox()}
            </>
          )}

          {tab === 'TEMPLATES' && (
            <div className="space-y-6">
              {/* 1. Structured command guide table */}
              <div className="rounded-xl border border-zinc-200 bg-white overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 bg-zinc-50 px-4 py-3">
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-semibold text-zinc-950">
                      Cú pháp lệnh (Admin có thể chỉnh sửa)
                    </h2>
                    {hasUnsavedAliases && <Badge tone="warning">Chưa lưu cú pháp</Badge>}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={saveAliasesMutation.isPending}
                      onClick={() => {
                        const reset: Record<string, string> = {};
                        for (const [k, list] of Object.entries(defaultAliases)) {
                          reset[k] = list.join(', ');
                        }
                        setAliasDrafts(reset);
                        saveAliasesMutation.mutate(null);
                      }}
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Mặc định</span>
                    </Button>
                    <Button
                      size="sm"
                      disabled={saveAliasesMutation.isPending || !hasUnsavedAliases}
                      onClick={() => saveAliasesMutation.mutate(aliasDrafts)}
                    >
                      <Save className="h-3.5 w-3.5" />
                      <span>{saveAliasesMutation.isPending ? 'Đang lưu...' : 'Lưu cú pháp'}</span>
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        navigator.clipboard.writeText(helpGuideText);
                        toast.success('Đã sao chép mẫu hướng dẫn gửi nhóm Zalo!');
                      }}
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span>Sao chép HD</span>
                    </Button>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-xs">
                    <thead className="border-b border-zinc-200 bg-zinc-50/70 text-left text-[11px] font-semibold uppercase text-zinc-600">
                      <tr>
                        <th className="px-3 py-2.5 w-[165px]">Từ khóa (cách bằng ,)</th>
                        <th className="px-3 py-2.5 w-[180px]">Ý nghĩa</th>
                        <th className="px-3 py-2.5">Cú pháp</th>
                        <th className="px-3 py-2.5">Ví dụ</th>
                        <th className="px-3 py-2.5 w-[105px] text-right">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-200">
                      {groupedCommands.map(([groupName, items]) => (
                        <FragmentGroup
                          key={groupName}
                          groupName={groupName}
                          items={items}
                          aliasDrafts={aliasDrafts}
                          onChangeAlias={(key, val) =>
                            setAliasDrafts((prev) => ({ ...prev, [key]: val }))
                          }
                          onCopy={(text) => {
                            navigator.clipboard.writeText(text);
                            toast.success(`Đã sao chép: ${text}`);
                          }}
                          onTest={handleQuickTest}
                        />
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* 2. Quick inline simulator so clicking "Thử" shows result right here */}
              {renderSimulatorBox()}

              {/* 3. Configurable Reply Templates per Command */}
              <div className="rounded-xl border border-zinc-200 bg-white overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 bg-zinc-50 px-4 py-3">
                  <div>
                    <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-950">
                      <span>Cấu hình câu trả lời của Bot cho từng lệnh</span>
                      {hasUnsavedTemplates && <Badge tone="warning">Chưa lưu thay đổi</Badge>}
                    </h2>
                    <p className="text-[11px] text-zinc-500">
                      Mặc định luôn có <strong>Phòng Hành chính - Nhân sự (HCNS) đã ghi nhận / đang xử lý</strong> kèm đầy đủ Mã Caddie, Mã NV, Họ tên, Bộ phận, Thời gian để kiểm tra chéo.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={saveTemplatesMutation.isPending}
                      onClick={() => {
                        setReplyTemplates({ ...defaultTemplates });
                        saveTemplatesMutation.mutate(null);
                      }}
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Khôi phục tất cả mặc định</span>
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={saveTemplatesMutation.isPending || !hasUnsavedTemplates}
                      onClick={() => saveTemplatesMutation.mutate(replyTemplates)}
                    >
                      <Save className="h-3.5 w-3.5" />
                      <span>{saveTemplatesMutation.isPending ? 'Đang lưu...' : 'Lưu mẫu phản hồi'}</span>
                    </Button>
                  </div>
                </div>

                <div className="divide-y divide-zinc-200">
                  {templateMeta.map((meta) => {
                    const isOpen = expandedTemplateKey === meta.key;
                    const currentValue = replyTemplates[meta.key] ?? defaultTemplates[meta.key] ?? '';
                    const isCustomized =
                      currentValue.trim() !== (defaultTemplates[meta.key] ?? '').trim();
                    const mentionsHcns = /hành chính|hcns/i.test(currentValue);
                    const previewText = previewReplyTemplate(currentValue, meta.variables);

                    return (
                      <div key={meta.key} className="bg-white">
                        <button
                          type="button"
                          onClick={() => setExpandedTemplateKey(isOpen ? '' : meta.key)}
                          className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-zinc-50/70 transition-colors cursor-pointer"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-semibold text-zinc-950">{meta.title}</span>
                              <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-emerald-800 border border-emerald-200">
                                {meta.commandLabel}
                              </span>
                              {isCustomized && <Badge tone="info">Đã tùy chỉnh</Badge>}
                              {!mentionsHcns && (
                                <Badge tone="warning">Thiếu tên Phòng HCNS</Badge>
                              )}
                            </div>
                            <div className="text-[11px] text-zinc-500">{meta.description}</div>
                          </div>
                          {isOpen ? (
                            <ChevronUp className="h-4 w-4 text-zinc-400 shrink-0" />
                          ) : (
                            <ChevronDown className="h-4 w-4 text-zinc-400 shrink-0" />
                          )}
                        </button>

                        {isOpen && (
                          <div className="border-t border-zinc-100 bg-zinc-50/40 p-4 space-y-3">
                            {!mentionsHcns && (
                              <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                                <span>
                                  Gợi ý: Nên giữ cụm <strong>“Phòng Hành chính - Nhân sự (HCNS) đã ghi nhận / đang xử lý”</strong> trong mẫu trả lời để nhân sự yên tâm và rõ trách nhiệm đối chiếu.
                                </span>
                              </div>
                            )}

                            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                              <div className="space-y-2">
                                <div className="flex items-center justify-between gap-2">
                                  <Label className="mb-0 text-xs">Nội dung mẫu Bot trả lời</Label>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    className="h-7 px-2 text-[11px] text-zinc-600"
                                    disabled={!isCustomized}
                                    onClick={() =>
                                      setReplyTemplates((prev) => ({
                                        ...prev,
                                        [meta.key]: defaultTemplates[meta.key] ?? '',
                                      }))
                                    }
                                  >
                                    <RotateCcw className="h-3 w-3" />
                                    <span>Khôi phục mặc định</span>
                                  </Button>
                                </div>
                                <textarea
                                  ref={(el) => {
                                    textareaRefs.current[meta.key] = el;
                                  }}
                                  value={currentValue}
                                  onChange={(e) =>
                                    setReplyTemplates((prev) => ({
                                      ...prev,
                                      [meta.key]: e.target.value,
                                    }))
                                  }
                                  rows={12}
                                  className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 font-mono text-[11px] leading-relaxed text-zinc-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                                />

                                {meta.variables.length > 0 && (
                                  <div className="space-y-1.5">
                                    <div className="text-[11px] font-medium text-zinc-600">
                                      Bấm để chèn nhanh thông tin kiểm tra chéo:
                                    </div>
                                    <div className="flex flex-wrap gap-1.5">
                                      {meta.variables.map((v) => (
                                        <button
                                          key={v.key}
                                          type="button"
                                          onClick={() => insertVariable(meta.key, v.key)}
                                          title={`Ví dụ: ${v.sample || '(tự ẩn nếu trống)'}`}
                                          className="rounded-md border border-zinc-200 bg-white px-2 py-0.5 text-[10px] text-zinc-700 hover:border-emerald-400 hover:bg-emerald-50 hover:text-emerald-900 cursor-pointer transition-colors"
                                        >
                                          <span className="font-mono font-semibold text-emerald-700">
                                            {`{{${v.key}}}`}
                                          </span>
                                          <span className="ml-1 text-zinc-500">{v.label}</span>
                                        </button>
                                      ))}
                                    </div>
                                  </div>
                                )}
                              </div>

                              <div className="space-y-2">
                                <Label className="mb-0 text-xs">
                                  Xem trước tin nhắn Bot gửi trên nhóm Zalo
                                </Label>
                                <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3.5">
                                  <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold text-sky-900">
                                    <Bot className="h-3.5 w-3.5" />
                                    <span>{botDisplayName || 'Bot Zalo Nghỉ phép Caddie'}</span>
                                  </div>
                                  <div className="rounded-lg border border-white bg-white px-3.5 py-2.5 shadow-2xs">
                                    <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-zinc-800">
                                      {previewText || '(Nội dung trống)'}
                                    </pre>
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {tab === 'GROUPS' && (
            <div className="space-y-4">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newGroupChatId.trim() || !newGroupName.trim()) return;
                  addGroupMutation.mutate();
                }}
                className="flex flex-wrap items-end gap-2 rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5"
              >
                <div className="flex-1 min-w-[200px]">
                  <Label className="text-[11px]">Tên nhóm</Label>
                  <Input
                    className="h-8 text-xs bg-white"
                    placeholder="VD: Nhóm Quản lý Caddie"
                    value={newGroupName}
                    onChange={(e) => setNewGroupName(e.target.value)}
                  />
                </div>
                <div className="flex-1 min-w-[200px]">
                  <Label className="text-[11px]">Chat ID (nếu thêm thủ công)</Label>
                  <Input
                    className="h-8 text-xs bg-white font-mono"
                    placeholder="VD: 1234567890..."
                    value={newGroupChatId}
                    onChange={(e) => setNewGroupChatId(e.target.value)}
                  />
                </div>
                <Button
                  type="submit"
                  size="sm"
                  disabled={addGroupMutation.isPending || !newGroupChatId.trim() || !newGroupName.trim()}
                >
                  Thêm nhóm
                </Button>
              </form>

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
                          Chưa có nhóm Zalo nào. Hãy đảm bảo Bot đang <strong>BẬT</strong>, mời Bot vào nhóm và nhắn <code>hd</code>.
                        </td>
                      </tr>
                    ) : (
                      groups.map((g) => (
                        <tr key={g.id} className="hover:bg-zinc-50/70">
                          <td className="px-3 py-2.5 font-medium text-zinc-900">{g.name}</td>
                          <td className="px-3 py-2.5 font-mono text-[11px] text-zinc-600">{g.chatId}</td>
                          <td className="px-3 py-2.5 text-zinc-500">
                            {g.lastMessageAt ? formatDateTimeDMY(g.lastMessageAt) : '—'}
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
            </div>
          )}

          {tab === 'LOGS' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-emerald-950">
                    Mẫu hướng dẫn cú pháp gửi vào nhóm Zalo Caddie (lấy từ mẫu lệnh <code>hd</code>)
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      navigator.clipboard.writeText(helpGuideText);
                      toast.success('Đã sao chép hướng dẫn cú pháp!');
                    }}
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>Sao chép</span>
                  </Button>
                </div>
                <pre className="whitespace-pre-wrap rounded-md border border-emerald-200 bg-white p-3 text-[11px] font-sans text-zinc-800 leading-relaxed">
                  {helpGuideText}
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
                              {formatDateTimeDMY(log.createdAt)}
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap text-zinc-800">
                              {log.zaloDisplayName || log.zaloUserId}
                            </td>
                            <td className="px-3 py-2 font-mono text-[11px] text-zinc-900 max-w-[200px] break-words">
                              {log.rawText}
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              <div className="flex flex-col items-start gap-1">
                                <Badge
                                  tone={
                                    log.outcome === 'ERROR' ||
                                    log.outcome === 'REJECTED_NON_CADDIE' ||
                                    log.outcome === 'UNRECOGNIZED'
                                      ? 'danger'
                                      : log.outcome === 'LEAVE_RECORDED' ||
                                          log.outcome === 'LEAVE_CANCELLED' ||
                                          log.outcome === 'LEAVE_AMENDED' ||
                                          log.outcome === 'REGISTERED'
                                        ? 'success'
                                        : 'neutral'
                                  }
                                >
                                  {log.outcome === 'UNRECOGNIZED'
                                    ? 'Không nhận diện'
                                    : log.outcome}
                                </Badge>
                                {log.digestStatus === 'PENDING' && (
                                  <Badge tone="warning">
                                    Chờ gửi {String(digestHour).padStart(2, '0')}:00
                                  </Badge>
                                )}
                                {log.digestStatus === 'SENT' && (
                                  <Badge tone="info">
                                    Đã gửi {String(digestHour).padStart(2, '0')}:00
                                  </Badge>
                                )}
                              </div>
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

function FragmentGroup({
  groupName,
  items,
  aliasDrafts,
  onChangeAlias,
  onCopy,
  onTest,
}: {
  groupName: string;
  items: ZaloCommandGuideItem[];
  aliasDrafts: Record<string, string>;
  onChangeAlias: (key: string, val: string) => void;
  onCopy: (text: string) => void;
  onTest: (example: string) => void;
}) {
  return (
    <>
      <tr className="bg-emerald-50/60">
        <td
          colSpan={5}
          className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-emerald-900"
        >
          {groupName}
        </td>
      </tr>
      {items.map((item) => {
        const draftVal = aliasDrafts[item.key] ?? item.aliases?.join(', ') ?? item.code;
        const primaryKw =
          draftVal
            .split(',')
            .map((s) => s.trim().toLowerCase())
            .filter(Boolean)[0] || item.code;
        const escapedCode = item.code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const kwRe = new RegExp(`(^|\\s)${escapedCode}(?=\\s|$)`, 'i');
        const dynamicSyntax = item.syntax.replace(kwRe, `$1${primaryKw}`);
        const dynamicExample = item.example.replace(kwRe, `$1${primaryKw}`);

        return (
          <tr key={`${groupName}-${item.key}`} className="hover:bg-zinc-50/70 align-top">
            <td className="px-3 py-2">
              <Input
                value={draftVal}
                onChange={(e) => onChangeAlias(item.key, e.target.value)}
                className="h-7 font-mono text-[11px] font-bold text-emerald-900 bg-emerald-50/50 border-emerald-200"
                title="Nhập từ khóa lệnh (nhiều từ cách nhau bằng dấu phẩy)"
              />
            </td>
            <td className="px-3 py-2.5">
              <div className="font-medium text-zinc-900">{item.name}</div>
              <div className="mt-0.5 text-[11px] text-zinc-500">{item.note}</div>
            </td>
            <td className="px-3 py-2.5">
              <code className="font-mono text-[11px] text-zinc-800">{dynamicSyntax}</code>
            </td>
            <td className="px-3 py-2.5">
              <code className="inline-block rounded bg-zinc-100 px-2 py-0.5 font-mono text-[11px] font-medium text-zinc-900">
                {dynamicExample}
              </code>
            </td>
            <td className="px-3 py-2.5 text-right whitespace-nowrap">
              <div className="inline-flex items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-zinc-500 hover:text-zinc-900"
                  title="Sao chép ví dụ"
                  onClick={() => onCopy(dynamicExample)}
                >
                  <Copy className="h-3.5 w-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 px-2 text-[11px]"
                  onClick={() => onTest(dynamicExample)}
                >
                  <Play className="h-3 w-3" />
                  <span>Thử</span>
                </Button>
              </div>
            </td>
          </tr>
        );
      })}
    </>
  );
}
