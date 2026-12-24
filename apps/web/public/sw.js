// Afterclass's service worker (docs/NOTIFICATIONS.md §14). It does one job: show a push the server
// sent, and open the page it names when the player taps it. It caches nothing and answers no page
// request, so a page is always the server's newest.
self.addEventListener('install', () => {
  void self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

// Only a path on this site is ever opened: "/daily", never "//elsewhere" or a full address.
function sitePath(raw) {
  return typeof raw === 'string' && /^\/(?!\/)[\x21-\x7e]*$/.test(raw) && !raw.includes('\\') ? raw : '/';
}

self.addEventListener('push', (event) => {
  let message = {};
  try {
    message = event.data ? event.data.json() : {};
  } catch {
    message = {};
  }
  const title = typeof message.title === 'string' && message.title ? message.title : 'Afterclass';
  // A push must always show something: iOS takes the permission back from an app whose push shows nothing.
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof message.body === 'string' ? message.body : '',
      tag: typeof message.tag === 'string' && message.tag ? message.tag : 'afterclass',
      icon: '/icon/192',
      badge: '/icon/192',
      data: { path: sitePath(message.path) },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(sitePath(event.notification.data && event.notification.data.path), self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (open) => {
      for (const client of open) {
        if ('focus' in client) {
          if ('navigate' in client) await client.navigate(target).catch(() => undefined);
          return client.focus();
        }
      }
      return self.clients.openWindow(target);
    }),
  );
});
