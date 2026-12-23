/// <reference lib="webworker" />
import { clientsClaim } from 'workbox-core';
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { NetworkOnly } from 'workbox-strategies';

declare let self: ServiceWorkerGlobalScope;

// Activate new service worker immediately
self.skipWaiting();
clientsClaim();

// Precache Vite build assets injected by vite-plugin-pwa
precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();

// Always fetch API calls from network
registerRoute(
  ({ url }) => url.pathname.startsWith('/api/'),
  new NetworkOnly()
);

// SPA navigation fallback (excluding /api/*)
registerRoute(
  new NavigationRoute(createHandlerBoundToURL('/index.html'), {
    denylist: [/^\/api\//],
  })
);

interface WebPushPayload {
  title?: string;
  body?: string;
  tag?: string;
  url?: string;
  category?: string;
  icon?: string;
  badge?: string;
}

self.addEventListener('push', (event: PushEvent) => {
  if (!event.data) return;

  let payload: WebPushPayload = {};
  try {
    payload = event.data.json() as WebPushPayload;
  } catch {
    payload = {
      title: 'Đầm Vạc HRM',
      body: event.data.text(),
    };
  }

  const title = payload.title || 'Đầm Vạc HRM';
  const options: NotificationOptions = {
    body: payload.body || 'Có cập nhật mới về lịch làm việc.',
    icon: payload.icon || '/icons/icon-192.png',
    badge: payload.badge || '/icons/icon-192.png',
    tag: payload.tag || 'hrm-notification',
    data: {
      url: payload.url || '/leave-approvals?tab=LEAVE_NOTIFS',
    },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event: NotificationEvent) => {
  event.notification.close();

  const rawUrl =
    (event.notification.data as { url?: string } | undefined)?.url ||
    '/leave-approvals?tab=LEAVE_NOTIFS';
  const targetUrl = new URL(rawUrl, self.location.origin).href;

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((windowClients) => {
        for (const client of windowClients) {
          if (client.url.startsWith(self.location.origin) && 'focus' in client) {
            return client.focus().then((focused) => {
              if (focused && 'navigate' in focused) {
                return focused.navigate(targetUrl).catch(() => focused);
              }
              return focused;
            });
          }
        }
        return self.clients.openWindow(targetUrl);
      })
  );
});
