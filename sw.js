// Offline support. App shell is precached; the big OCR files (vendor/) are cached the first time they load.
const VERSION = 'v19';
const SHELL = ['./', 'index.html', 'styles.css', 'config.js', 'manifest.webmanifest',
  'js/app.js', 'js/i18n.js', 'js/store.js', 'js/parser.js', 'js/preprocess.js', 'js/ocr.js', 'js/ai.js', 'js/gcal.js', 'js/ics.js', 'js/reread.js', 'js/general.js',
  'vendor/tesseract.min.js', 'icons/icon-192.png'];

self.addEventListener('install', (e) => {
  // cache: 'reload' skips the browser's HTTP cache (GitHub Pages lets it keep files for 10 minutes).
  e.waitUntil(caches.open(`shell-${VERSION}`).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('shell-') && k !== `shell-${VERSION}`).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// "Share" from the gallery / Telegram (Android, installed app): keep the photos in a cache inbox and open the app,
// which picks them up (see takeSharedPhotos in js/app.js). Nothing leaves the phone.
const INBOX = 'share-inbox';
async function receiveShare(request) {
  const form = await request.formData();
  const cache = await caches.open(INBOX);
  let n = 0;
  for (const f of form.getAll('photos')) {
    if (!(f instanceof File)) continue;
    await cache.put(`inbox/${Date.now()}-${n++}`, new Response(f, { headers: { 'Content-Type': f.type || 'image/jpeg', 'X-Name': encodeURIComponent(f.name || 'photo.jpg') } }));
  }
  return Response.redirect('./?shared=1', 303);
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method === 'POST' && url.pathname.endsWith('/share-target')) { e.respondWith(receiveShare(e.request)); return; }
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // Google / OpenRouter: always network
  if (url.pathname.includes('/vendor/')) {
    // Cache-first: large, versioned files.
    e.respondWith(caches.open('vendor-v1').then(async (c) => (await c.match(e.request)) || c.add(e.request).then(() => c.match(e.request))));
    return;
  }
  // Network-first for the app shell so updates arrive; fall back to cache offline.
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then((r) => {
    const copy = r.clone();
    if (r.ok) caches.open(`shell-${VERSION}`).then((c) => c.put(e.request, copy));
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
