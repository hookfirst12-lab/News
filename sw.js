// 늘 새 것을 먼저 받고, 인터넷이 없거나 느리면 폰에 남겨 둔 마지막 것을 보여줌
const BOX = 'reconomy-1', KEEP = 45;
const SHELL = ['./', 'style.css', 'app.js', 'manifest.json', 'icon.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(BOX).then(c => c.addAll(SHELL.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('reconomy-') && k !== BOX).map(k => caches.delete(k)))).then(() => self.clients.claim())));
const isShell = u => SHELL.some(f => new URL(f, self.registration.scope).pathname === u.pathname) && !u.pathname.endsWith('.png');
async function tell() { for (const c of await self.clients.matchAll({ type: 'window' })) c.postMessage('new'); }
async function answer(req) {
  const u = new URL(req.url), key = u.origin + u.pathname, asked = u.search === '?check';
  const box = await caches.open(BOX), had = await box.match(key, { ignoreSearch: true });
  let stale = asked; // 예전 것을 내어 준 뒤에 새 것이 도착했거나, 새 버전인지 물어본 경우
  const fresh = fetch(new Request(key, { cache: 'no-cache' })).then(async r => {
    if (r.ok) {
      const before = had && isShell(u) ? await had.clone().text() : null, now = r.clone();
      await box.put(key, r.clone());
      if (before !== null && stale && before !== await now.text()) await tell();
      const old = (await box.keys()).filter(k => /\/data\/\d{4}-/.test(k.url)).sort((a, b) => a.url < b.url ? -1 : 1);
      for (const k of old.slice(0, -KEEP)) await box.delete(k); // 오래된 브리핑은 폰에서만 지움
    }
    return r.ok || !had ? r : had.clone();
  });
  if (!had) return { reply: fresh, done: fresh };
  return { reply: Promise.race([fresh.catch(() => had.clone()), new Promise(ok => setTimeout(() => { stale = true; ok(had.clone()); }, 4000))]), done: fresh.catch(() => {}) };
}
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method === 'GET' && u.origin === location.origin && u.href.startsWith(self.registration.scope)) { const a = answer(e.request); e.respondWith(a.then(x => x.reply)); e.waitUntil(a.then(x => x.done).catch(() => {})); }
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
