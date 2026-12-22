import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/db';
import { authenticate } from '../../middlewares/auth.middleware';
import { requireNonCaddie, requirePermission } from '../../middlewares/rbac.middleware';
import { asyncHandler } from '../../utils/asyncHandler';
import { Errors } from '../../utils/errors';
import { ZaloBotClient, splitZaloMessageChunks, type ZaloWebhookEvent } from './zalo.client';
import { decryptZaloSecret, encryptZaloSecret, maskZaloSecret } from './zalo.crypto';
import { restartZaloPolling } from './zalo.polling';
import { extractIncomingEvent, processZaloIncomingMessage } from './zalo.processor';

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
      isActive: false,
      autoRegisterGroups: true,
    },
  });
}

// ---------- Public Webhook Router ----------
export const zaloWebhookRouter = Router();

zaloWebhookRouter.post(
  '/:botCode',
  asyncHandler(async (req, res) => {
    const botCode = String(req.params.botCode);
    const config = await prisma.zaloBotConfig.findUnique({ where: { code: botCode } });
    if (!config || !config.isActive) {
      return res.json({ ok: true, ignored: true });
    }

    if (config.webhookSecretEnc) {
      const expected = decryptZaloSecret(config.webhookSecretEnc);
      const got = String(req.headers['x-bot-api-secret-token'] ?? '');
      if (!got || got !== expected) {
        return res.status(401).json({ ok: false, error: 'Invalid secret token' });
      }
    }

    const event = req.body as ZaloWebhookEvent;
    const extracted = extractIncomingEvent(event);
    if (!extracted) {
      return res.json({ ok: true, ignored: true });
    }

    const result = await processZaloIncomingMessage({
      botId: config.id,
      botDisplayName: config.botDisplayName,
      approvalMode: config.approvalMode,
      autoRegisterGroups: config.autoRegisterGroups,
      ...extracted,
    });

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
  isActive: z.boolean().optional(),
  autoRegisterGroups: z.boolean().optional(),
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
        isActive: config.isActive,
        autoRegisterGroups: config.autoRegisterGroups,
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
        ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
        ...(body.autoRegisterGroups !== undefined
          ? { autoRegisterGroups: body.autoRegisterGroups }
          : {}),
      },
    });

    void restartZaloPolling();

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
        isActive: updated.isActive,
        autoRegisterGroups: updated.autoRegisterGroups,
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
    res.json({ success: true, data: { webhookUrl } });
  })
);

zaloBotRouter.post(
  '/simulate',
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        text: z.string().min(1, 'Vui lòng nhập nội dung tin nhắn test.'),
        zaloUserId: z.string().optional().default('simulator-user'),
      })
      .parse(req.body);
    const config = await getOrCreateBotConfig();
    const result = await processZaloIncomingMessage({
      botId: config.id,
      botDisplayName: config.botDisplayName,
      approvalMode: config.approvalMode,
      autoRegisterGroups: true,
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
  '/links',
  asyncHandler(async (_req, res) => {
    const links = await prisma.zaloCaddieLink.findMany({
      include: {
        employee: {
          select: {
            id: true,
            employeeCode: true,
            caddieNumber: true,
            fullName: true,
            position: true,
            status: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ success: true, data: links });
  })
);

zaloBotRouter.delete(
  '/links/:id',
  asyncHandler(async (req, res) => {
    await prisma.zaloCaddieLink.delete({ where: { id: String(req.params.id) } });
    res.json({ success: true, data: { deleted: true } });
  })
);

zaloBotRouter.get(
  '/logs',
  asyncHandler(async (req, res) => {
    const outcome = typeof req.query.outcome === 'string' && req.query.outcome ? req.query.outcome : undefined;
    const logs = await prisma.zaloInboxEvent.findMany({
      where: { ...(outcome ? { outcome } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    res.json({ success: true, data: logs });
  })
);
