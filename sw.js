/* Cüzdan — çevrimdışı çalışma için uygulama dosyalarını önbelleğe alır. Veri burada tutulmaz. */
const VERSION = 'cuzdan-v2';
const FILES = ['./', 'index.html', 'core.js', 'io.js', 'sync.js', 'app.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'vendor/pdf.min.mjs', 'vendor/pdf.worker.min.mjs'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return; // Google API'leri doğrudan ağa gider
  // önce ağ (güncel sürüm), ağ yoksa önbellek
  e.respondWith(fetch(e.request).then(r => { const copy = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
