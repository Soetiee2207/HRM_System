import webpush from 'web-push';
import type { Role } from '@prisma/client';
import { prisma } from '../../config/db';
import { env } from '../../config/env';
import { runInBackground } from '../../utils/background.util';
import { hasEffectivePermission, resolveEffectivePermissions } from '../../utils/permissions.util';
import type { HrNotificationCategory } from '../../utils/hrNotification.util';

export interface PushTargetUrlParams {
  category: HrNotificationCategory;
}

export function resolvePushTargetUrl(category: HrNotificationCategory): string {
  if (category === 'WORK_SHIFT') return '/leave-approvals?tab=WORK_NOTIFS';
  if (category === 'OVERTIME') return '/leave-approvals?tab=OT_NOTIFS';
  return '/leave-approvals?tab=LEAVE_NOTIFS';
}

export function isWebPushConfigured(): boolean {
  return Boolean(
    env.VAPID_PUBLIC_KEY?.trim() &&
      env.VAPID_PRIVATE_KEY?.trim() &&
      env.VAPID_SUBJECT?.trim()
  );
}

let vapidInitialized = false;

function ensureVapidConfigured(): boolean {
  if (!isWebPushConfigured()) return false;
  if (!vapidInitialized) {
    webpush.setVapidDetails(
      env.VAPID_SUBJECT!.trim(),
      env.VAPID_PUBLIC_KEY!.trim(),
      env.VAPID_PRIVATE_KEY!.trim()
    );
    vapidInitialized = true;
  }
  return true;
}

export interface PushCandidateSubscription {
  id: string;
  userId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  notifyLeave: boolean;
  notifyWorkShift: boolean;
  notifyOvertime: boolean;
  user: {
    id: string;
    role: Role;
    departmentId: string | null;
    isActive: boolean;
    useCustomPermissions: boolean;
    permissions: string[];
  };
}

export function shouldDeliverPushToSubscription(
  sub: PushCandidateSubscription,
  event: {
    category: HrNotificationCategory;
    departmentId?: string | null;
    actorId?: string | null;
  }
): boolean {
  if (!sub.user.isActive) return false;
  // Do not send push notification back to the actor who just performed the action
  if (event.actorId && sub.userId === event.actorId) return false;

  // Respect per-device category toggles
  if (event.category === 'LEAVE' && !sub.notifyLeave) return false;
  if (event.category === 'WORK_SHIFT' && !sub.notifyWorkShift) return false;
  if (event.category === 'OVERTIME' && !sub.notifyOvertime) return false;

  // CADDIE accounts use self-service portal only
  if (sub.user.role === 'CADDIE') return false;

  const perms = resolveEffectivePermissions(
    sub.user.role,
    sub.user.useCustomPermissions,
    sub.user.permissions
  );

  // Enforce granular per-category notification receive permissions
  if (
    event.category === 'LEAVE' &&
    !hasEffectivePermission(perms, 'notifications.receive_leave') &&
    !hasEffectivePermission(perms, 'notifications.view_hr')
  ) {
    return false;
  }
  if (
    event.category === 'WORK_SHIFT' &&
    !hasEffectivePermission(perms, 'notifications.receive_work_shift') &&
    !hasEffectivePermission(perms, 'notifications.view_hr')
  ) {
    return false;
  }
  if (
    event.category === 'OVERTIME' &&
    !hasEffectivePermission(perms, 'notifications.receive_overtime') &&
    !hasEffectivePermission(perms, 'notifications.view_hr')
  ) {
    return false;
  }

  if (sub.user.role === 'ADMIN' || sub.user.role === 'HR_MANAGER') {
    return true;
  }

  const canSeeAll =
    hasEffectivePermission(perms, 'notifications.view_all_depts') ||
    hasEffectivePermission(perms, 'notifications.view_hr');

  if (canSeeAll) return true;

  if (!event.departmentId) return false;
  return sub.user.departmentId === event.departmentId;
}

export function deriveDeviceLabel(userAgent?: string | null): string {
  if (!userAgent) return 'Trình duyệt web';
  const ua = userAgent.toLowerCase();
  const os = ua.includes('iphone')
    ? 'iPhone'
    : ua.includes('ipad')
      ? 'iPad'
      : ua.includes('android')
        ? 'Android'
        : ua.includes('windows')
          ? 'Windows'
          : ua.includes('mac os') || ua.includes('macintosh')
            ? 'macOS'
            : ua.includes('linux')
              ? 'Linux'
              : 'Thiết bị';
  const browser = ua.includes('edg/')
    ? 'Edge'
    : ua.includes('firefox/')
      ? 'Firefox'
      : ua.includes('chrome/') && !ua.includes('edg/')
        ? 'Chrome'
        : ua.includes('safari/') && !ua.includes('chrome/')
          ? 'Safari'
          : 'Web';
  return `${os} · ${browser}`;
}

export interface PushPayload {
  title: string;
  body: string;
  tag: string;
  url: string;
  category: HrNotificationCategory;
  icon: string;
  badge: string;
}

async function sendToSubscriptions(
  subs: Array<{ id: string; endpoint: string; p256dh: string; auth: string }>,
  payload: PushPayload
): Promise<{ sent: number; failed: number; removed: number }> {
  if (subs.length === 0 || !ensureVapidConfigured()) {
    return { sent: 0, failed: 0, removed: 0 };
  }

  const body = JSON.stringify(payload);
  const results = await Promise.allSettled(
    subs.map((sub) =>
      webpush.sendNotification(
        {
          endpoint: sub.endpoint,
          keys: { p256dh: sub.p256dh, auth: sub.auth },
        },
        body,
        { TTL: 3600, timeout: 2500 }
      )
    )
  );

  const expiredIds: string[] = [];
  const successIds: string[] = [];
  let failed = 0;

  results.forEach((res, idx) => {
    const sub = subs[idx];
    if (res.status === 'fulfilled') {
      successIds.push(sub.id);
      return;
    }
    failed += 1;
    const statusCode =
      typeof res.reason === 'object' && res.reason !== null && 'statusCode' in res.reason
        ? Number((res.reason as { statusCode?: number }).statusCode)
        : 0;
    if (statusCode === 404 || statusCode === 410) {
      expiredIds.push(sub.id);
    }
  });

  if (expiredIds.length > 0) {
    await prisma.pushSubscription
      .deleteMany({ where: { id: { in: expiredIds } } })
      .catch(() => {});
  }
  if (successIds.length > 0) {
    await prisma.pushSubscription
      .updateMany({
        where: { id: { in: successIds } },
        data: { lastUsedAt: new Date() },
      })
      .catch(() => {});
  }

  return {
    sent: successIds.length,
    failed,
    removed: expiredIds.length,
  };
}

export function dispatchPushForNotification(params: {
  notificationId?: string;
  category: HrNotificationCategory;
  departmentId?: string | null;
  actorId?: string | null;
  title: string;
  message: string;
}): Promise<void> {
  if (!ensureVapidConfigured()) return Promise.resolve();

  runInBackground('WebPush', async () => {
    const candidates = await prisma.pushSubscription.findMany({
      where: {
        isActive: true,
        user: { isActive: true },
        ...(params.actorId ? { userId: { not: params.actorId } } : {}),
        ...(params.category === 'LEAVE'
          ? { notifyLeave: true }
          : params.category === 'WORK_SHIFT'
            ? { notifyWorkShift: true }
            : { notifyOvertime: true }),
      },
      include: {
        user: {
          select: {
            id: true,
            role: true,
            departmentId: true,
            isActive: true,
            useCustomPermissions: true,
            permissions: true,
          },
        },
      },
      take: 200,
    });

    const targets = candidates.filter((sub) =>
      shouldDeliverPushToSubscription(sub, {
        category: params.category,
        departmentId: params.departmentId,
        actorId: params.actorId,
      })
    );

    if (targets.length === 0) return;

    const payload: PushPayload = {
      title: params.title,
      body: params.message,
      tag: `hrm-${params.category.toLowerCase()}-${params.notificationId ?? Date.now()}`,
      url: resolvePushTargetUrl(params.category),
      category: params.category,
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
    };

    await sendToSubscriptions(targets, payload);
  });

  return Promise.resolve();
}

export async function sendTestPushToUser(
  userId: string
): Promise<{ configured: boolean; total: number; sent: number; failed: number; removed: number }> {
  if (!ensureVapidConfigured()) {
    return { configured: false, total: 0, sent: 0, failed: 0, removed: 0 };
  }

  const subs = await prisma.pushSubscription.findMany({
    where: { userId, isActive: true },
    select: { id: true, endpoint: true, p256dh: true, auth: true },
  });

  if (subs.length === 0) {
    return { configured: true, total: 0, sent: 0, failed: 0, removed: 0 };
  }

  const res = await sendToSubscriptions(subs, {
    title: 'Đầm Vạc HRM — Kiểm tra thông báo đẩy',
    body: 'Thiết bị của bạn đã kết nối thành công! Bạn sẽ nhận được popup ngay khi có lịch nghỉ, ca đi làm hoặc tăng ca mới.',
    tag: `hrm-test-${Date.now()}`,
    url: '/leave-approvals?tab=LEAVE_NOTIFS',
    category: 'LEAVE',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
  });

  return {
    configured: true,
    total: subs.length,
    ...res,
  };
}
