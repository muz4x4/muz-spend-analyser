// Service worker: caches the app so it opens offline. Never sees your data.
// Bump VERSION with every release so devices pick up the new files.
const VERSION = '0.19.3';
const CACHE = 'muz-spend-' + VERSION;
const ASSETS = [
  './', 'index.html', 'css/app.css', 'js/app.js', 'js/store.js', 'js/parser.js', 'js/engine.js', 'js/merchants.js', 'js/icons.js', 'js/xlsx.js', 'js/help.js',
  'vendor/pdfjs/pdf.min.mjs', 'vendor/pdfjs/pdf.worker.min.mjs', 'vendor/pdfjs/LICENSE', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
  'help/setup-steps.png', 'help/ai-copy.png', 'help/ai-preview.png',
  'js/geo.js', 'js/guess.js', 'js/csv.js', 'js/demo.js', 'js/check.js', 'js/formats.js', 'js/words.js', 'js/device.js', 'js/update.js', 'js/google.js', 'js/drive.js', 'js/sync.js', 'js/sync-rules.js', 'data/places.txt',
];
// A download that hangs would hold up every later version. So each file has a time limit and three tries, and files
// that have arrived are kept for the next try.
async function getFile(cache, path) {
  if (await cache.match(path)) return;
  for (let n = 1; ; n++) {
    try {
      const r = await fetch(new Request(path, { cache: 'reload' }), { signal: AbortSignal.timeout(60e3) });
      if (!r.ok) throw new Error(`${path}: ${r.status}`);
      return await cache.put(path, new Response(await r.blob(), { headers: r.headers }));
    } catch (e) { if (n === 3) throw e; }
  }
}
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(async c => {
    const left = [...ASSETS];
    await Promise.all([1, 2, 3, 4].map(async () => { while (left.length) await getFile(c, left.shift()); }));
  }));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('muz-spend-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('message', e => {
  const next = self.registration.waiting;
  if (e.data === 'skipWaiting') self.skipWaiting();
  // A page can lose touch with a version that has arrived. This worker can still see it.
  if (e.data === 'isAnyWaiting') e.ports[0]?.postMessage(!!next);
  if (e.data === 'passOnSkipWaiting') next?.postMessage('skipWaiting');
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(c => c.match(req, { ignoreSearch: true }).then(hit => hit || fetch(req).catch(() => c.match('index.html')))));
});
