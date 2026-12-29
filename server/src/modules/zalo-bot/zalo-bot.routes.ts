import { Router } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/db';
import { authenticate } from '../../middlewares/auth.middleware';
import { requireNonCaddie, requirePermission } from '../../middlewares/rbac.middleware';
import { asyncHandler } from '../../utils/asyncHandler';
import { Errors } from '../../utils/errors';
import { ZaloBotClient, splitZaloMessageChunks, type ZaloWebhookEvent } from './zalo.client';
import { decryptZaloSecret, encryptZaloSecret, maskZaloSecret } from './zalo.crypto';
import { restartZaloPolling } from './zalo.polling';
import {
  classifyZaloCommandError,
  extractIncomingEvent,
  processZaloIncomingMessage,
} from './zalo.processor';
import { getPendingDigestSummary, sendDailyZaloDigest } from './zalo.digest';
import {
  buildDynamicCommandGuide,
  DEFAULT_ZALO_COMMAND_ALIASES,
  mergeCommandAliases,
  validateCommandAliases,
} from './zalo.commands';
import {
  DEFAULT_ZALO_REPLY_TEMPLATES,
  mergeReplyTemplates,
  ZALO_REPLY_TEMPLATE_META,
  ZALO_TEMPLATE_KEYS,
} from './zalo.templates';

const BOT_CODE = 'caddie-leave';

async function getOrCreateBotConfig() {
  return prisma.zaloBotConfig.upsert({
    where: { code: BOT_CODE },
    update: {},
    create: {
      code: BOT_CODE,
      name: 'Bot Zalo Nghỉ phép Caddie',
      mode: 'WEBHOOK',
      approvalMode: 'AUTO_APPROVE',
      replyMode: 'DAILY_DIGEST',
      digestHour: 18,
      isActive: false,
      autoRegisterGroups: true,
    },
  });
}

async function logDiagnosticEvent(params: {
  botId: string;
  event: ZaloWebhookEvent | null;
  outcome: string;
  note: string;
}) {
  try {
    const msg = params.event?.message;
    const messageId = msg?.message_id || `diag-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    await prisma.zaloInboxEvent.upsert({
      where: { messageId },
      update: {},
      create: {
        botId: params.botId,
        messageId,
        chatId: msg?.chat?.id || 'unknown',
        zaloUserId: msg?.from?.id || 'unknown',
        zaloDisplayName: msg?.from?.display_name ?? null,
        rawText: msg?.text || `[${params.event?.event_name || 'webhook'}]`,
        parsedCommand: null,
        outcome: params.outcome,
        replyText: params.note,
        replySent: false,
      },
    });
  } catch {
    // Diagnostic log should never break webhook response
  }
}

// ---------- Public Webhook Router ----------
export const zaloWebhookRouter = Router();

zaloWebhookRouter.post(
  '/:botCode',
  asyncHandler(async (req, res) => {
    const botCode = String(req.params.botCode);
    const config = await prisma.zaloBotConfig.findUnique({ where: { code: botCode } });
    const event = (req.body ?? null) as ZaloWebhookEvent | null;

    if (!config) {
      return res.json({ ok: true, ignored: true });
    }

    if (!config.isActive) {
      await logDiagnosticEvent({
        botId: config.id,
        event,
        outcome: 'IGNORED_BOT_DISABLED',
        note: 'Bot đang TẮT (isActive = false). Hãy bật Bot trong trang Cấu hình Bot để nhận nhóm & xử lý lệnh.',
      });
      return res.json({ ok: true, ignored: true, reason: 'bot_disabled' });
    }

    if (config.webhookSecretEnc) {
      const expected = decryptZaloSecret(config.webhookSecretEnc);
      const got = String(req.headers['x-bot-api-secret-token'] ?? '');
      if (!got || got !== expected) {
        await logDiagnosticEvent({
          botId: config.id,
          event,
          outcome: 'INVALID_SECRET',
          note: 'Webhook Secret Token từ Zalo không khớp với cấu hình trên hệ thống.',
        });
        return res.status(401).json({ ok: false, error: 'Invalid secret token' });
      }
    }

    const extracted = event ? extractIncomingEvent(event) : null;
    if (!extracted) {
      return res.json({ ok: true, ignored: true });
    }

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
      console.error('[ZaloWebhook] Lỗi xử lý tin nhắn:', {
        messageId: extracted.messageId,
        chatId: extracted.chatId,
        rawText: extracted.rawText,
        error: classified.logDetail,
      });
      await logDiagnosticEvent({
        botId: config.id,
        event,
        outcome: 'ERROR',
        note: `[Chi tiết lỗi hệ thống - chỉ hiển thị trong Log Bot]\n${classified.logDetail}`,
      });
      return res.json({ ok: true, outcome: 'ERROR' });
    }

    if (result.shouldSendReply && result.replyText && config.botTokenEnc) {
      try {
        const token = decryptZaloSecret(config.botTokenEnc);
        const client = new ZaloBotClient({ token });
        const chunks = splitZaloMessageChunks(result.replyText);
        for (const chunk of chunks) {
          await client.sendMessage({ chat_id: extracted.chatId, text: chunk });
        }
        await prisma.zaloInboxEvent.updateMany({
          where: { messageId: extracted.messageId },
          data: { replySent: true },
        });
      } catch (err) {
        console.error('[ZaloWebhook] Lỗi gửi phản hồi:', err instanceof Error ? err.message : err);
      }
    }

    res.json({ ok: true, outcome: result.outcome });
  })
);

// ---------- Public Cron Router (Vercel Cron) ----------
export const zaloCronRouter = Router();

async function handleDailyDigestCron(req: import('express').Request, res: import('express').Response) {
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (cronSecret) {
    const authHeader = String(req.headers.authorization ?? '');
    if (authHeader !== `Bearer ${cronSecret}`) {
      return res.status(401).json({ ok: false, error: 'Unauthorized cron request' });
    }
  }
  const result = await sendDailyZaloDigest();
  res.json({ ok: true, data: result });
}

zaloCronRouter.get('/daily-digest', asyncHandler(handleDailyDigestCron));
zaloCronRouter.post('/daily-digest', asyncHandler(handleDailyDigestCron));

// ---------- Admin Management Router ----------
export const zaloBotRouter = Router();
zaloBotRouter.use(authenticate, requireNonCaddie, requirePermission('zalo_bot.manage'));

const updateConfigSchema = z.object({
  name: z.string().trim().min(2).max(150).optional(),
  botDisplayName: z.string().trim().max(150).nullable().optional(),
  botToken: z.string().trim().min(10).max(500).optional(),
  webhookSecret: z.string().trim().max(200).optional(),
  mode: z.enum(['WEBHOOK', 'POLLING']).optional(),
  approvalMode: z.enum(['AUTO_APPROVE', 'REQUIRE_APPROVAL']).optional(),
  replyMode: z.enum(['DAILY_DIGEST', 'IMMEDIATE']).optional(),
  digestHour: z.coerce.number().int().min(0).max(23).optional(),
  isActive: z.boolean().optional(),
  autoRegisterGroups: z.boolean().optional(),
  replyTemplates: z.record(z.string(), z.string().max(2000)).nullable().optional(),
  commandAliases: z.record(z.string(), z.union([z.string(), z.array(z.string())])).nullable().optional(),
});

zaloBotRouter.get(
  '/config',
  asyncHandler(async (_req, res) => {
    const config = await getOrCreateBotConfig();
    let maskedToken: string | null = null;
    if (config.botTokenEnc) {
      try {
        maskedToken = maskZaloSecret(decryptZaloSecret(config.botTokenEnc));
      } catch {
        maskedToken = '****';
      }
    }
    const mergedTemplates = mergeReplyTemplates(
      (config.replyTemplates as Record<string, unknown> | null) ?? null
    );
    const mergedAliases = mergeCommandAliases(
      (config.commandAliases as Record<string, unknown> | null) ?? null
    );
    res.json({
      success: true,
      data: {
        id: config.id,
        code: config.code,
        name: config.name,
        botDisplayName: config.botDisplayName,
        hasToken: Boolean(config.botTokenEnc),
        botTokenMasked: maskedToken,
        hasWebhookSecret: Boolean(config.webhookSecretEnc),
        webhookPath: `/api/v1/integrations/zalo/webhook/${config.code}`,
        mode: config.mode,
        approvalMode: config.approvalMode,
        replyMode: config.replyMode,
        digestHour: config.digestHour,
        lastDigestSentAt: config.lastDigestSentAt,
        isActive: config.isActive,
        autoRegisterGroups: config.autoRegisterGroups,
        replyTemplates: mergedTemplates,
        defaultReplyTemplates: DEFAULT_ZALO_REPLY_TEMPLATES,
        templateMeta: ZALO_REPLY_TEMPLATE_META,
        commandAliases: mergedAliases,
        defaultCommandAliases: DEFAULT_ZALO_COMMAND_ALIASES,
        commandGuide: buildDynamicCommandGuide(mergedAliases),
        updatedAt: config.updatedAt,
      },
    });
  })
);

zaloBotRouter.put(
  '/config',
  asyncHandler(async (req, res) => {
    const body = updateConfigSchema.parse(req.body);
    const current = await getOrCreateBotConfig();

    let nextReplyTemplates: Prisma.InputJsonValue | typeof Prisma.DbNull | undefined;
    if (body.replyTemplates === null) {
      nextReplyTemplates = Prisma.DbNull;
    } else if (body.replyTemplates !== undefined) {
      const sanitized: Record<string, string> = {};
      for (const key of ZALO_TEMPLATE_KEYS) {
        const val = body.replyTemplates[key];
        if (typeof val === 'string' && val.trim().length > 0) {
          sanitized[key] = val.trim();
        }
      }
      nextReplyTemplates = Object.keys(sanitized).length > 0 ? sanitized : Prisma.DbNull;
    }

    let nextCommandAliases: Prisma.InputJsonValue | typeof Prisma.DbNull | undefined;
    if (body.commandAliases === null) {
      nextCommandAliases = Prisma.DbNull;
    } else if (body.commandAliases !== undefined) {
      const checked = validateCommandAliases(body.commandAliases);
      if (!checked.ok) {
        throw Errors.validation(checked.error);
      }
      nextCommandAliases = checked.value;
    }

    const updated = await prisma.zaloBotConfig.update({
      where: { id: current.id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.botDisplayName !== undefined
          ? { botDisplayName: body.botDisplayName || null }
          : {}),
        ...(body.botToken !== undefined ? { botTokenEnc: encryptZaloSecret(body.botToken) } : {}),
        ...(body.webhookSecret !== undefined
          ? {
              webhookSecretEnc:
                body.webhookSecret.length > 0 ? encryptZaloSecret(body.webhookSecret) : null,
            }
          : {}),
        ...(body.mode !== undefined ? { mode: body.mode } : {}),
        ...(body.approvalMode !== undefined ? { approvalMode: body.approvalMode } : {}),
        ...(body.replyMode !== undefined ? { replyMode: body.replyMode } : {}),
        ...(body.digestHour !== undefined ? { digestHour: body.digestHour } : {}),
        ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
        ...(body.autoRegisterGroups !== undefined
          ? { autoRegisterGroups: body.autoRegisterGroups }
          : {}),
        ...(nextReplyTemplates !== undefined ? { replyTemplates: nextReplyTemplates } : {}),
        ...(nextCommandAliases !== undefined ? { commandAliases: nextCommandAliases } : {}),
      },
    });

    void restartZaloPolling();

    const mergedAliases = mergeCommandAliases(
      (updated.commandAliases as Record<string, unknown> | null) ?? null
    );

    res.json({
      success: true,
      data: {
        id: updated.id,
        code: updated.code,
        name: updated.name,
        botDisplayName: updated.botDisplayName,
        hasToken: Boolean(updated.botTokenEnc),
        hasWebhookSecret: Boolean(updated.webhookSecretEnc),
        webhookPath: `/api/v1/integrations/zalo/webhook/${updated.code}`,
        mode: updated.mode,
        approvalMode: updated.approvalMode,
        replyMode: updated.replyMode,
        digestHour: updated.digestHour,
        lastDigestSentAt: updated.lastDigestSentAt,
        isActive: updated.isActive,
        autoRegisterGroups: updated.autoRegisterGroups,
        replyTemplates: mergeReplyTemplates(
          (updated.replyTemplates as Record<string, unknown> | null) ?? null
        ),
        commandAliases: mergedAliases,
        commandGuide: buildDynamicCommandGuide(mergedAliases),
      },
    });
  })
);

zaloBotRouter.post(
  '/test',
  asyncHandler(async (_req, res) => {
    const config = await getOrCreateBotConfig();
    if (!config.botTokenEnc) {
      throw Errors.validation('Chưa cấu hình Bot Token.');
    }
    const token = decryptZaloSecret(config.botTokenEnc);
    const client = new ZaloBotClient({ token });
    const me = await client.getMe();

    if (me.account_name && me.account_name !== config.botDisplayName) {
      await prisma.zaloBotConfig.update({
        where: { id: config.id },
        data: { botDisplayName: me.account_name },
      });
    }

    res.json({ success: true, data: me });
  })
);

zaloBotRouter.post(
  '/set-webhook',
  asyncHandler(async (req, res) => {
    const { publicBaseUrl } = z
      .object({ publicBaseUrl: z.string().url('URL không hợp lệ.') })
      .parse(req.body);
    const config = await getOrCreateBotConfig();
    if (!config.botTokenEnc) {
      throw Errors.validation('Chưa cấu hình Bot Token.');
    }
    const token = decryptZaloSecret(config.botTokenEnc);
    const secret = config.webhookSecretEnc ? decryptZaloSecret(config.webhookSecretEnc) : undefined;
    const webhookUrl = `${publicBaseUrl.replace(/\/+$/, '')}/api/v1/integrations/zalo/webhook/${config.code}`;
    const client = new ZaloBotClient({ token });
    await client.setWebhook({ url: webhookUrl, secret_token: secret });

    // Auto-enable bot when webhook is registered so incoming group events are not dropped
    if (!config.isActive || config.mode !== 'WEBHOOK') {
      await prisma.zaloBotConfig.update({
        where: { id: config.id },
        data: { isActive: true, mode: 'WEBHOOK' },
      });
    }

    res.json({ success: true, data: { webhookUrl, autoEnabled: !config.isActive } });
  })
);

zaloBotRouter.post(
  '/simulate',
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        text: z.string().min(1, 'Vui lòng nhập nội dung tin nhắn test.'),
        zaloUserId: z.string().optional().default('simulator-user'),
        replyTemplates: z.record(z.string(), z.string().max(2000)).optional(),
        commandAliases: z.record(z.string(), z.union([z.string(), z.array(z.string())])).optional(),
      })
      .parse(req.body);
    const config = await getOrCreateBotConfig();
    const result = await processZaloIncomingMessage({
      botId: config.id,
      botDisplayName: config.botDisplayName,
      approvalMode: config.approvalMode,
      replyMode: config.replyMode,
      digestHour: config.digestHour,
      autoRegisterGroups: true,
      replyTemplates:
        body.replyTemplates ?? ((config.replyTemplates as Record<string, unknown> | null) ?? null),
      commandAliases:
        body.commandAliases ?? ((config.commandAliases as Record<string, unknown> | null) ?? null),
      messageId: `sim-${Date.now()}`,
      chatId: 'simulator-group',
      chatType: 'GROUP',
      zaloUserId: body.zaloUserId,
      zaloDisplayName: 'Simulator',
      rawText: body.text,
      dryRun: true,
    });
    res.json({ success: true, data: result });
  })
);

zaloBotRouter.get(
  '/groups',
  asyncHandler(async (_req, res) => {
    const groups = await prisma.zaloGroup.findMany({
      orderBy: [{ isActive: 'desc' }, { updatedAt: 'desc' }],
    });
    res.json({ success: true, data: groups });
  })
);

zaloBotRouter.post(
  '/groups',
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        chatId: z.string().trim().min(3, 'Chat ID không hợp lệ.').max(120),
        name: z.string().trim().min(1, 'Vui lòng nhập tên nhóm.').max(200),
      })
      .parse(req.body);
    const config = await getOrCreateBotConfig();
    const group = await prisma.zaloGroup.upsert({
      where: { chatId: body.chatId },
      update: { name: body.name, isActive: true },
      create: {
        botId: config.id,
        chatId: body.chatId,
        name: body.name,
        isActive: true,
      },
    });
    res.status(201).json({ success: true, data: group });
  })
);

zaloBotRouter.patch(
  '/groups/:id',
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        name: z.string().trim().min(1).max(200).optional(),
        isActive: z.boolean().optional(),
      })
      .parse(req.body);
    const updated = await prisma.zaloGroup.update({
      where: { id: String(req.params.id) },
      data: body,
    });
    res.json({ success: true, data: updated });
  })
);

zaloBotRouter.delete(
  '/groups/:id',
  asyncHandler(async (req, res) => {
    await prisma.zaloGroup.delete({ where: { id: String(req.params.id) } });
    res.json({ success: true, data: { deleted: true } });
  })
);

zaloBotRouter.get(
  '/digest-queue',
  asyncHandler(async (_req, res) => {
    const config = await getOrCreateBotConfig();
    const groups = await getPendingDigestSummary(config.id, config.digestHour);
    const totalLines = groups.reduce((s, g) => s + g.lineCount, 0);
    const totalEvents = groups.reduce((s, g) => s + g.eventCount, 0);
    res.json({
      success: true,
      data: {
        replyMode: config.replyMode,
        digestHour: config.digestHour,
        lastDigestSentAt: config.lastDigestSentAt,
        totalGroups: groups.length,
        totalEvents,
        totalLines,
        groups,
      },
    });
  })
);

zaloBotRouter.post(
  '/send-digest',
  asyncHandler(async (req, res) => {
    const body = z
      .object({ chatId: z.string().trim().min(1).optional() })
      .parse(req.body ?? {});
    const config = await getOrCreateBotConfig();
    if (!config.isActive) {
      throw Errors.validation('Bot đang tắt. Vui lòng bật Bot trước khi gửi tổng hợp.');
    }
    if (!config.botTokenEnc) {
      throw Errors.validation('Chưa cấu hình Bot Token.');
    }
    const result = await sendDailyZaloDigest({
      botId: config.id,
      chatId: body.chatId,
    });
    res.json({ success: true, data: result });
  })
);

zaloBotRouter.get(
  '/logs',
  asyncHandler(async (req, res) => {
    const outcome =
      typeof req.query.outcome === 'string' && req.query.outcome ? req.query.outcome : undefined;
    const logs = await prisma.zaloInboxEvent.findMany({
      where: { ...(outcome ? { outcome } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    res.json({ success: true, data: logs });
  })
);
