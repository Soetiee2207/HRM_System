/// <reference lib="webworker" />
import { clientsClaim } from 'workbox-core';
import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';

declare let self: ServiceWorkerGlobalScope;

// Activate new service worker immediately
self.skipWaiting();
clientsClaim();

// Precache Vite static build assets injected by vite-plugin-pwa (excludes index.html)
precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();

const HTML_CACHE_NAME = 'hrm-html-shell';

// Always fetch latest index.html from network on navigation/F5 to avoid stale chunk hashes after deploy.
// Fall back to the last cached shell only when offline.
async function handleSpaNavigation(): Promise<Response> {
  const cache = await caches.open(HTML_CACHE_NAME);
  try {
    const response = await fetch('/index.html', { cache: 'no-store' });
    if (response && response.ok) {
      await cache.put('/index.html', response.clone());
      return response;
    }
  } catch {
    // Offline or transient network error — try cached shell
  }
  const cached = await cache.match('/index.html');
  if (cached) return cached;
  return fetch('/index.html');
}

registerRoute(
  new NavigationRoute(handleSpaNavigation, {
    denylist: [
      /^\/api\//,
      /^\/assets\//,
      /\.(?:js|mjs|css|json|webmanifest|png|jpg|jpeg|svg|ico|woff2?)$/i,
    ],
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
