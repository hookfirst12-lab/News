// 늘 새 것을 먼저 받고, 인터넷이 없거나 느리면 폰에 남겨 둔 마지막 것을 보여줌
const BOX = 'reconomy-1', KEEP = 45;
const SHELL = ['./', 'style.css', 'app.js', 'manifest.json', 'icon.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(BOX).then(c => c.addAll(SHELL.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('reconomy-') && k !== BOX).map(k => caches.delete(k)))).then(() => self.clients.claim())));
async function answer(req) {
  const box = await caches.open(BOX), had = await box.match(req, { ignoreSearch: true });
  const fresh = fetch(new Request(req.url, { cache: 'no-cache' })).then(async r => {
    if (r.ok) {
      await box.put(req, r.clone());
      const old = (await box.keys()).filter(k => /\/data\/\d{4}-/.test(k.url)).sort((a, b) => a.url < b.url ? -1 : 1);
      for (const k of old.slice(0, -KEEP)) await box.delete(k); // 오래된 브리핑은 폰에서만 지움
    }
    return r.ok || !had ? r : had;
  });
  if (!had) return fresh;
  return Promise.race([fresh.catch(() => had), new Promise(ok => setTimeout(() => ok(had), 4000))]);
}
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method === 'GET' && u.origin === location.origin && u.href.startsWith(self.registration.scope)) e.respondWith(answer(e.request));
});
// ---------- 아침 알림 ----------
self.addEventListener('push', e => {
  let n = {};
  try { n = e.data.json(); } catch { /* 내용이 없어도 알림은 띄움 */ }
  e.waitUntil(self.registration.showNotification(n.title || 'RECONOMY', { body: n.body || '오늘 브리핑이 왔어요.', icon: 'icon.png', tag: n.tag || 'reconomy', lang: 'ko' }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(all => { const w = all.find(c => c.url.startsWith(self.registration.scope)); return w ? w.focus() : self.clients.openWindow('./'); }));
});
