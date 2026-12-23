import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/db';
import { env } from '../../config/env';
import { authenticate } from '../../middlewares/auth.middleware';
import { asyncHandler } from '../../utils/asyncHandler';
import { Errors } from '../../utils/errors';
import {
  deriveDeviceLabel,
  isWebPushConfigured,
  sendTestPushToUser,
} from './push.service';

const router = Router();
router.use(authenticate);

const subscribeSchema = z.object({
  endpoint: z.string().url('Endpoint không hợp lệ.'),
  keys: z.object({
    p256dh: z.string().min(10).max(255),
    auth: z.string().min(6).max(255),
  }),
  deviceLabel: z.string().trim().max(120).optional(),
  notifyLeave: z.boolean().optional(),
  notifyWorkShift: z.boolean().optional(),
  notifyOvertime: z.boolean().optional(),
});

const preferencesSchema = z.object({
  endpoint: z.string().url().optional(),
  notifyLeave: z.boolean().optional(),
  notifyWorkShift: z.boolean().optional(),
  notifyOvertime: z.boolean().optional(),
});

const unsubscribeSchema = z.object({
  endpoint: z.string().url().optional(),
  id: z.string().uuid().optional(),
});

router.get('/config', (_req, res) => {
  const configured = isWebPushConfigured();
  res.json({
    success: true,
    data: {
      configured,
      publicKey: configured ? env.VAPID_PUBLIC_KEY!.trim() : null,
    },
  });
});

router.get(
  '/subscriptions',
  asyncHandler(async (req, res) => {
    const subs = await prisma.pushSubscription.findMany({
      where: { userId: req.user!.id, isActive: true },
      orderBy: [{ updatedAt: 'desc' }],
      select: {
        id: true,
        endpoint: true,
        deviceLabel: true,
        notifyLeave: true,
        notifyWorkShift: true,
        notifyOvertime: true,
        lastUsedAt: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    res.json({
      success: true,
      data: subs.map((s) => ({
        ...s,
        lastUsedAt: s.lastUsedAt ? s.lastUsedAt.toISOString() : null,
        createdAt: s.createdAt.toISOString(),
        updatedAt: s.updatedAt.toISOString(),
      })),
    });
  })
);

router.post(
  '/subscribe',
  asyncHandler(async (req, res) => {
    if (!isWebPushConfigured()) {
      throw Errors.validation(
        'Máy chủ chưa cấu hình khóa VAPID cho thông báo đẩy. Vui lòng liên hệ Admin.'
      );
    }

    const body = subscribeSchema.parse(req.body);
    const userAgent =
      typeof req.headers['user-agent'] === 'string'
        ? req.headers['user-agent'].slice(0, 255)
        : null;
    const deviceLabel = body.deviceLabel || deriveDeviceLabel(userAgent);

    const saved = await prisma.pushSubscription.upsert({
      where: { endpoint: body.endpoint },
      update: {
        userId: req.user!.id,
        p256dh: body.keys.p256dh,
        auth: body.keys.auth,
        userAgent,
        deviceLabel,
        isActive: true,
        ...(body.notifyLeave !== undefined ? { notifyLeave: body.notifyLeave } : {}),
        ...(body.notifyWorkShift !== undefined ? { notifyWorkShift: body.notifyWorkShift } : {}),
        ...(body.notifyOvertime !== undefined ? { notifyOvertime: body.notifyOvertime } : {}),
      },
      create: {
        userId: req.user!.id,
        endpoint: body.endpoint,
        p256dh: body.keys.p256dh,
        auth: body.keys.auth,
        userAgent,
        deviceLabel,
        notifyLeave: body.notifyLeave ?? true,
        notifyWorkShift: body.notifyWorkShift ?? true,
        notifyOvertime: body.notifyOvertime ?? true,
        isActive: true,
      },
      select: {
        id: true,
        endpoint: true,
        deviceLabel: true,
        notifyLeave: true,
        notifyWorkShift: true,
        notifyOvertime: true,
        lastUsedAt: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    res.status(201).json({
      success: true,
      data: {
        ...saved,
        lastUsedAt: saved.lastUsedAt ? saved.lastUsedAt.toISOString() : null,
        createdAt: saved.createdAt.toISOString(),
        updatedAt: saved.updatedAt.toISOString(),
      },
    });
  })
);

router.patch(
  '/preferences',
  asyncHandler(async (req, res) => {
    const body = preferencesSchema.parse(req.body ?? {});
    const data: {
      notifyLeave?: boolean;
      notifyWorkShift?: boolean;
      notifyOvertime?: boolean;
    } = {};
    if (body.notifyLeave !== undefined) data.notifyLeave = body.notifyLeave;
    if (body.notifyWorkShift !== undefined) data.notifyWorkShift = body.notifyWorkShift;
    if (body.notifyOvertime !== undefined) data.notifyOvertime = body.notifyOvertime;

    if (Object.keys(data).length === 0) {
      return res.json({ success: true, data: { updated: 0 } });
    }

    const result = await prisma.pushSubscription.updateMany({
      where: {
        userId: req.user!.id,
        isActive: true,
        ...(body.endpoint ? { endpoint: body.endpoint } : {}),
      },
      data,
    });

    res.json({ success: true, data: { updated: result.count } });
  })
);

router.post(
  '/unsubscribe',
  asyncHandler(async (req, res) => {
    const body = unsubscribeSchema.parse(req.body ?? {});
    if (!body.endpoint && !body.id) {
      throw Errors.validation('Thiếu endpoint hoặc id thiết bị cần hủy đăng ký.');
    }

    const result = await prisma.pushSubscription.deleteMany({
      where: {
        userId: req.user!.id,
        ...(body.endpoint ? { endpoint: body.endpoint } : {}),
        ...(body.id ? { id: body.id } : {}),
      },
    });

    res.json({ success: true, data: { removed: result.count } });
  })
);

router.post(
  '/test',
  asyncHandler(async (req, res) => {
    const result = await sendTestPushToUser(req.user!.id);
    if (!result.configured) {
      throw Errors.validation('Máy chủ chưa cấu hình khóa VAPID.');
    }
    if (result.total === 0) {
      throw Errors.validation(
        'Tài khoản chưa đăng ký thiết bị nào nhận thông báo đẩy. Hãy bấm "Bật thông báo đẩy" trước.'
      );
    }
    res.json({ success: true, data: result });
  })
);

export const pushRouter = router;
