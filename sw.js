// Predpomnilnik aplikacije (podatki se NE shranjujejo tu – ti so šifrirani v aplikaciji).
const CACHE = 'finance-app-2026-12-23.2';
const FILES = ['./', './index.html', './app.css?b=2026-12-23.2', './app.js?b=2026-12-23.2', './manifest.webmanifest', './icon-192.png', './icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))); self.clients.claim(); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  // »Deli → Moje finance«: PDF shranimo v začasni predpomnilnik, aplikacija ga uvozi po vpisu PIN-a
  if (e.request.method === 'POST' && u.origin === location.origin && u.pathname.endsWith('/share')) {
    e.respondWith((async () => {
      const fd = await e.request.formData(), c = await caches.open('fa-share');
      let i = 0;
      for (const f of fd.getAll('pdf')) {
        if (!f || !f.size) continue;
        await c.put('./shared/' + Date.now() + '-' + (i++), new Response(f, { headers: { 'x-name': encodeURIComponent(f.name || 'izpisek.pdf'), 'content-type': 'application/pdf' } }));
      }
      return Response.redirect('./?share=1', 303);
    })());
    return;
  }
  if (e.request.method !== 'GET') return;
  if (u.origin !== location.origin) return;            // klici na Google gredo vedno v omrežje
  e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(CACHE).then(x => x.put(e.request, c)); return r; }).catch(() => caches.match(e.request)));
});
