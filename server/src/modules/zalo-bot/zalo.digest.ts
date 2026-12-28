import { prisma } from '../../config/db';
import { formatDMY, getTodayVN } from '../../utils/week2027.util';
import { ZaloBotClient, splitZaloMessageChunks } from './zalo.client';
import { decryptZaloSecret } from './zalo.crypto';

export interface PendingDigestGroupSummary {
  chatId: string;
  groupName: string;
  isActive: boolean;
  eventCount: number;
  lineCount: number;
  lines: string[];
  eventIds: string[];
  previewText: string;
}

export function buildDailyDigestMessage(params: {
  lines: string[];
  dateYMD?: string;
  digestHour?: number;
}): string {
  const dateLabel = formatDMY(params.dateYMD ?? getTodayVN());
  const hourStr = `${String(params.digestHour ?? 18).padStart(2, '0')}:00`;
  const numbered = params.lines.map((line, i) => `${i + 1}. ${line}`);
  return [
    `📋 BP.HCNS XÁC NHẬN LỊCH NGHỈ — ${dateLabel} (${hourStr})`,
    '────────────────────────',
    ...numbered,
    '────────────────────────',
    `Tổng: ${params.lines.length} lượt đã cập nhật lên hệ thống HRM.`,
  ].join('\n');
}

function extractDigestLines(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((v): v is string => typeof v === 'string')
    .map((s) => s.trim())
    .filter(Boolean);
}

export async function getPendingDigestSummary(
  botId: string,
  digestHour = 18
): Promise<PendingDigestGroupSummary[]> {
  const [events, groups] = await Promise.all([
    prisma.zaloInboxEvent.findMany({
      where: { botId, digestStatus: 'PENDING' },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        chatId: true,
        digestLines: true,
      },
    }),
    prisma.zaloGroup.findMany({
      where: { botId },
      select: { chatId: true, name: true, isActive: true },
    }),
  ]);

  const groupMap = new Map(groups.map((g) => [g.chatId, g]));
  const byChat = new Map<string, { lines: string[]; eventIds: string[] }>();

  for (const ev of events) {
    const lines = extractDigestLines(ev.digestLines);
    if (lines.length === 0) continue;
    const prev = byChat.get(ev.chatId) ?? { lines: [], eventIds: [] };
    prev.lines.push(...lines);
    prev.eventIds.push(ev.id);
    byChat.set(ev.chatId, prev);
  }

  const todayYMD = getTodayVN();
  const result: PendingDigestGroupSummary[] = [];
  for (const [chatId, entry] of byChat.entries()) {
    const g = groupMap.get(chatId);
    result.push({
      chatId,
      groupName: g?.name ?? `Nhóm Zalo ${chatId.slice(-6)}`,
      isActive: g?.isActive ?? false,
      eventCount: entry.eventIds.length,
      lineCount: entry.lines.length,
      lines: entry.lines,
      eventIds: entry.eventIds,
      previewText: buildDailyDigestMessage({
        lines: entry.lines,
        dateYMD: todayYMD,
        digestHour,
      }),
    });
  }
  return result;
}

export interface SendDailyDigestResult {
  botId: string;
  sentGroups: number;
  sentEvents: number;
  sentLines: number;
  skippedGroups: number;
  errors: Array<{ chatId: string; error: string }>;
}

export async function sendDailyZaloDigest(opts?: {
  botId?: string;
  chatId?: string;
}): Promise<SendDailyDigestResult> {
  const config = opts?.botId
    ? await prisma.zaloBotConfig.findUnique({ where: { id: opts.botId } })
    : await prisma.zaloBotConfig.findFirst({ where: { code: 'caddie-leave' } });

  if (!config || !config.isActive || !config.botTokenEnc) {
    return {
      botId: config?.id ?? '',
      sentGroups: 0,
      sentEvents: 0,
      sentLines: 0,
      skippedGroups: 0,
      errors: config && !config.botTokenEnc
        ? [{ chatId: 'all', error: 'Chưa cấu hình Bot Token.' }]
        : [],
    };
  }

  const summaries = await getPendingDigestSummary(config.id, config.digestHour);
  const targets = opts?.chatId
    ? summaries.filter((s) => s.chatId === opts.chatId)
    : summaries;

  if (targets.length === 0) {
    return {
      botId: config.id,
      sentGroups: 0,
      sentEvents: 0,
      sentLines: 0,
      skippedGroups: 0,
      errors: [],
    };
  }

  const token = decryptZaloSecret(config.botTokenEnc);
  const client = new ZaloBotClient({ token });

  let sentGroups = 0;
  let sentEvents = 0;
  let sentLines = 0;
  let skippedGroups = 0;
  const errors: Array<{ chatId: string; error: string }> = [];
  const now = new Date();

  for (const grp of targets) {
    if (!grp.isActive) {
      skippedGroups += 1;
      continue;
    }
    try {
      const chunks = splitZaloMessageChunks(grp.previewText);
      for (const chunk of chunks) {
        await client.sendMessage({ chat_id: grp.chatId, text: chunk });
      }
      await prisma.zaloInboxEvent.updateMany({
        where: { id: { in: grp.eventIds } },
        data: {
          digestStatus: 'SENT',
          digestSentAt: now,
          replySent: true,
        },
      });
      sentGroups += 1;
      sentEvents += grp.eventIds.length;
      sentLines += grp.lineCount;
    } catch (err) {
      errors.push({
        chatId: grp.chatId,
        error: err instanceof Error ? err.message : 'Lỗi gửi tin nhắn tổng hợp.',
      });
    }
  }

  if (sentGroups > 0) {
    await prisma.zaloBotConfig.update({
      where: { id: config.id },
      data: { lastDigestSentAt: now },
    });
  }

  return {
    botId: config.id,
    sentGroups,
    sentEvents,
    sentLines,
    skippedGroups,
    errors,
  };
}
