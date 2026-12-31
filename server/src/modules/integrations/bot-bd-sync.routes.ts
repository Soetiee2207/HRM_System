import { Router } from 'express';
import { z } from 'zod';
import { env } from '../../config/env';
import { prisma } from '../../config/db';
import { authenticate } from '../../middlewares/auth.middleware';
import { requireNonCaddie, requirePermission } from '../../middlewares/rbac.middleware';
import { asyncHandler } from '../../utils/asyncHandler';
import { Errors } from '../../utils/errors';
import {
  emitAllBdMetaToBotBd,
  flushBotBdOutbox,
  getBdDepartmentCode,
  getBdSnapshot,
  handleInboundFromBotBd,
  isBotBdSyncConfigured,
  isBotBdSyncEnabled,
} from './bot-bd-sync.service';
import { syncBatchBodySchema, verifySyncSecretConstantTime } from './bot-bd-sync.types';

function getBotBdDepartmentCode() {
  return getBdDepartmentCode();
}

export const botBdSyncRouter = Router();

// Server-to-server inbound endpoint (called by Bot_BaoDuong)
botBdSyncRouter.post(
  '/sync',
  asyncHandler(async (req, res) => {
    if (!verifySyncSecretConstantTime(req.headers['x-sync-secret'], env.HRM_SYNC_SECRET)) {
      res.status(401).json({
        success: false,
        error: { code: 'INVALID_SYNC_SECRET', message: 'X-Sync-Secret không hợp lệ.' },
      });
      return;
    }

    const body = syncBatchBodySchema.parse(req.body);
    const results = await handleInboundFromBotBd(body.events);
    const allDuplicate = results.length > 0 && results.every((r) => r.status === 'DUPLICATE');
    const singleLocked = results.length === 1 && results[0]!.status === 'LOCKED';

    res.status(singleLocked ? 423 : 200).json({
      success: !singleLocked,
      duplicate: allDuplicate,
      data: { results },
    });
  }),
);

// Server-to-server snapshot endpoint (used by Bot_BaoDuong reconcile)
botBdSyncRouter.get(
  '/snapshot',
  asyncHandler(async (req, res) => {
    if (!verifySyncSecretConstantTime(req.headers['x-sync-secret'], env.HRM_SYNC_SECRET)) {
      res.status(401).json({
        success: false,
        error: { code: 'INVALID_SYNC_SECRET', message: 'X-Sync-Secret không hợp lệ.' },
      });
      return;
    }

    const from = typeof req.query.from === 'string' ? req.query.from.trim() : '';
    const to = typeof req.query.to === 'string' ? req.query.to.trim() : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) {
      throw Errors.validation('Tham số from/to phải đúng định dạng YYYY-MM-DD và from <= to.');
    }

    const snapshot = await getBdSnapshot(from, to);
    res.json({ success: true, data: snapshot });
  }),
);

// Admin monitoring & manual outbox flush
const adminStatusSchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

botBdSyncRouter.get(
  '/status',
  authenticate,
  requireNonCaddie,
  asyncHandler(async (_req, res) => {
    const grouped = await prisma.syncOutboxEvent.groupBy({
      by: ['status'],
      _count: { status: true },
    });
    const outbox: Record<string, number> = {
      PENDING: 0,
      PROCESSING: 0,
      SENT: 0,
      FAILED: 0,
      DEAD_LETTER: 0,
    };
    for (const g of grouped) {
      outbox[g.status] = g._count.status;
    }
    res.json({
      success: true,
      data: {
        enabled: isBotBdSyncEnabled(),
        configured: isBotBdSyncConfigured(),
        baseUrl: env.BOT_BD_SYNC_BASE_URL ?? null,
        departmentCode: getBotBdDepartmentCode(),
        outbox,
      },
    });
  }),
);

botBdSyncRouter.post(
  '/flush',
  authenticate,
  requireNonCaddie,
  requirePermission('schedules.lock_unlock'),
  asyncHandler(async (req, res) => {
    const q = adminStatusSchema.parse(req.body ?? {});
    const result = await flushBotBdOutbox(q.limit ?? 50);
    res.json({ success: true, data: result });
  }),
);

botBdSyncRouter.post(
  '/push-meta',
  authenticate,
  requireNonCaddie,
  requirePermission('schedules.lock_unlock'),
  asyncHandler(async (_req, res) => {
    const result = await emitAllBdMetaToBotBd();
    res.json({ success: true, data: result });
  }),
);

// Vercel Cron / server-to-server flush endpoint
botBdSyncRouter.get(
  '/cron/flush',
  asyncHandler(async (req, res) => {
    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const cronSecret = process.env.CRON_SECRET?.trim();
    const okCron = cronSecret ? verifySyncSecretConstantTime(bearerToken, cronSecret) : false;
    const okSync = verifySyncSecretConstantTime(req.headers['x-sync-secret'], env.HRM_SYNC_SECRET);
    if (!okCron && !okSync) {
      res.status(401).json({
        success: false,
        error: { code: 'UNAUTHORIZED', message: 'CRON_SECRET hoặc X-Sync-Secret không hợp lệ.' },
      });
      return;
    }
    const result = await flushBotBdOutbox(100);
    res.json({ success: true, data: result });
  }),
);
