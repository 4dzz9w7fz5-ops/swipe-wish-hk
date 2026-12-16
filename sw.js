self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const matchId = (event.notification && event.notification.data && event.notification.data.matchId) || '';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.postMessage({ type: 'OPEN_CHAT_ROOM', matchId });
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        const targetUrl = matchId ? `./?match=${encodeURIComponent(matchId)}` : './';
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
