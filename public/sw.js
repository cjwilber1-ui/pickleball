// Network-only service worker: do not cache booking availability or app HTML.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('push', event => {
  let data = {};
  try { data = event.data?.json() || {}; } catch {}
  const path = typeof data.path === 'string' && /^\/(?:e\/[2-9A-HJ-NP-Z]{6}|\?event=[a-f0-9-]{36})?$/i.test(data.path) ? data.path : '/';
  event.waitUntil(self.registration.showNotification(data.title || 'Pickleball', {
    body: data.body || 'Open Pickleball for the latest sessions.',
    icon: /Android/i.test(self.navigator.userAgent)
  ? 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGBgAAAABQABpfZFQAAAAABJRU5ErkJggg=='
  : '/icons/icon-192.png',
    tag: data.tag || 'pickleball-update',
    data: { path }
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = new URL(event.notification.data?.path || '/', self.location.origin);
  if (target.origin !== self.location.origin) return;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const exact = windows.find(client => client.url === target.href);
    if (exact) return exact.focus();
    // Don't discard someone's draft or in-progress booking in an existing window.
    return self.clients.openWindow(target.href);
  })());
});
