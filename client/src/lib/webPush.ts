import { http } from '@/api/http';

export type WebPushState =
  | 'unsupported'
  | 'ios-pwa-required'
  | 'denied'
  | 'subscribed'
  | 'prompt';

export interface PushSubscriptionItem {
  id: string;
  endpoint: string;
  deviceLabel: string | null;
  notifyLeave: boolean;
  notifyWorkShift: boolean;
  notifyOvertime: boolean;
  lastUsedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PushConfigResponse {
  configured: boolean;
  publicKey: string | null;
}

export function isWebPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent.toLowerCase();
  return /iphone|ipad|ipod/.test(ua) || (ua.includes('macintosh') && navigator.maxTouchPoints > 1);
}

export function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  const mq = window.matchMedia?.('(display-mode: standalone)').matches ?? false;
  const iosStandalone = (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  return mq || iosStandalone;
}

export function isIosStandaloneRequired(): boolean {
  return isIosDevice() && !isStandalonePwa();
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function getCurrentPushSubscription(): Promise<PushSubscription | null> {
  if (!isWebPushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg) return null;
  return reg.pushManager.getSubscription();
}

export async function getCurrentPushState(): Promise<{
  state: WebPushState;
  endpoint: string | null;
}> {
  if (isIosStandaloneRequired()) {
    return { state: 'ios-pwa-required', endpoint: null };
  }
  if (!isWebPushSupported()) {
    return { state: 'unsupported', endpoint: null };
  }
  if (Notification.permission === 'denied') {
    return { state: 'denied', endpoint: null };
  }
  const existing = await getCurrentPushSubscription();
  if (existing) {
    return { state: 'subscribed', endpoint: existing.endpoint };
  }
  return { state: 'prompt', endpoint: null };
}

export async function subscribeWebPush(publicKey: string): Promise<PushSubscriptionItem> {
  if (isIosStandaloneRequired()) {
    throw new Error(
      'Trên iPhone/iPad, vui lòng bấm nút Chia sẻ → "Thêm vào Màn hình chính", mở ứng dụng từ icon đó rồi bật thông báo.'
    );
  }
  if (!isWebPushSupported()) {
    throw new Error('Trình duyệt hiện tại không hỗ trợ thông báo đẩy Web Push.');
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error('Bạn chưa cấp quyền thông báo cho trình duyệt.');
  }

  const reg = await navigator.serviceWorker.ready;
  let subscription = await reg.pushManager.getSubscription();
  if (!subscription) {
    const keyBytes = urlBase64ToUint8Array(publicKey);
    subscription = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes.buffer as ArrayBuffer,
    });
  }

  const json = subscription.toJSON();
  const res = await http.post('/push/subscribe', {
    endpoint: json.endpoint,
    keys: json.keys,
  });
  return res.data.data as PushSubscriptionItem;
}

export async function unsubscribeWebPush(): Promise<void> {
  const existing = await getCurrentPushSubscription();
  if (!existing) return;
  const endpoint = existing.endpoint;
  await existing.unsubscribe().catch(() => {});
  await http.post('/push/unsubscribe', { endpoint });
}
