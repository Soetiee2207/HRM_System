import { prisma } from '../../config/db';
import { ZaloBotClient, splitZaloMessageChunks } from './zalo.client';
import { decryptZaloSecret } from './zalo.crypto';
import {
  classifyZaloCommandError,
  extractIncomingEvent,
  processZaloIncomingMessage,
} from './zalo.processor';

let pollingActive = false;
let stopRequested = false;

export async function startZaloPollingIfConfigured() {
  if (process.env.VERCEL || pollingActive) return;

  const config = await prisma.zaloBotConfig.findUnique({
    where: { code: 'caddie-leave' },
  });
  if (!config || !config.isActive || config.mode !== 'POLLING' || !config.botTokenEnc) {
    return;
  }

  let token: string;
  try {
    token = decryptZaloSecret(config.botTokenEnc);
  } catch (err) {
    console.error('[ZaloPolling] Không thể giải mã bot token:', err);
    return;
  }

  const client = new ZaloBotClient({ token });
  pollingActive = true;
  stopRequested = false;
  console.log('[ZaloPolling] Đã khởi động long-polling cho Bot Zalo Caddie.');

  while (!stopRequested) {
    try {
      const event = await client.getUpdates({ timeout: 20 });
      if (!event) continue;

      const extracted = extractIncomingEvent(event);
      if (!extracted) continue;

      let result: Awaited<ReturnType<typeof processZaloIncomingMessage>>;
      try {
        result = await processZaloIncomingMessage({
          botId: config.id,
          botDisplayName: config.botDisplayName,
          approvalMode: config.approvalMode,
          replyMode: config.replyMode,
          digestHour: config.digestHour,
          autoRegisterGroups: config.autoRegisterGroups,
          replyTemplates: (config.replyTemplates as Record<string, unknown> | null) ?? null,
          commandAliases: (config.commandAliases as Record<string, unknown> | null) ?? null,
          ...extracted,
        });
      } catch (err) {
        const classified = classifyZaloCommandError(err);
        console.error('[ZaloPolling] Lỗi xử lý tin nhắn:', {
          messageId: extracted.messageId,
          chatId: extracted.chatId,
          rawText: extracted.rawText,
          error: classified.logDetail,
        });
        await prisma.zaloInboxEvent
          .upsert({
            where: { messageId: extracted.messageId },
            update: {},
            create: {
              botId: config.id,
              messageId: extracted.messageId,
              chatId: extracted.chatId,
              zaloUserId: extracted.zaloUserId,
              zaloDisplayName: extracted.zaloDisplayName,
              rawText: extracted.rawText,
              parsedCommand: null,
              outcome: 'ERROR',
              replyText: `[Chi tiết lỗi hệ thống - chỉ hiển thị trong Log Bot]\n${classified.logDetail}`,
              replySent: false,
            },
          })
          .catch(() => null);
        continue;
      }

      if (result.shouldSendReply && result.replyText) {
        const chunks = splitZaloMessageChunks(result.replyText);
        for (const chunk of chunks) {
          await client.sendMessage({ chat_id: extracted.chatId, text: chunk });
        }
        await prisma.zaloInboxEvent.updateMany({
          where: { messageId: extracted.messageId },
          data: { replySent: true },
        });
      }
    } catch (err) {
      if (stopRequested) break;
      console.error('[ZaloPolling] Lỗi chu kỳ polling:', err instanceof Error ? err.message : err);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }

  pollingActive = false;
  console.log('[ZaloPolling] Đã dừng long-polling.');
}

export async function restartZaloPolling() {
  stopRequested = true;
  await new Promise((r) => setTimeout(r, 200));
  pollingActive = false;
  void startZaloPollingIfConfigured();
}
