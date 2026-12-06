// يعمل التطبيق بدون إنترنت بعد أول فتح (البيانات نفسها في SQLite على الخادم)
const CACHE = 'word-counter-v3';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'db.js', 'goal.js', 'icon.svg', 'manifest.webmanifest',
  ...['aurora', 'stars', 'lake', 'mountain'].flatMap((t) => [`images/${t}.jpg`, `images/${t}-thumb.jpg`])];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES))));
self.addEventListener('activate', (e) =>
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))))
);
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.pathname.startsWith('/api/')) return; // البيانات لا تُخزَّن مؤقتاً
  e.respondWith(
    fetch(e.request)
      .then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r; })
      .catch(() => caches.match(e.request))
  );
});
