/* ShowSync — reçoit les notifications même quand le téléphone est verrouillé. Aucun cache : les pages viennent toujours du serveur. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data.json(); } catch { /* message illisible : notification simple */ }
  e.waitUntil(self.registration.showNotification(d.title || 'ShowSync', {
    body: d.body || 'Ouvre ShowSync.', tag: d.key || 'showsync', renotify: true, requireInteraction: !d.essai,
    vibrate: [400, 150, 400, 150, 400], icon: '/icone-192.png', badge: '/icone-192.png', data: { url: '/operateur' },
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((l) => {
    const c = l.find((x) => new URL(x.url).pathname.startsWith('/operateur'));
    return c ? c.focus() : self.clients.openWindow('/operateur');
  }));
});
