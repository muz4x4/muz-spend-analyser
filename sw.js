// Service worker: caches the app so it opens offline. Never sees your data.
// Bump VERSION with every release so devices pick up the new files.
const VERSION = '0.16.2';
const CACHE = 'muz-spend-' + VERSION;
const ASSETS = [
  './', 'index.html', 'css/app.css', 'js/app.js', 'js/store.js', 'js/parser.js', 'js/engine.js', 'js/merchants.js', 'js/icons.js', 'js/xlsx.js', 'js/help.js',
  'vendor/pdfjs/pdf.min.mjs', 'vendor/pdfjs/pdf.worker.min.mjs', 'vendor/pdfjs/LICENSE', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
  'help/setup-steps.png', 'help/ai-copy.png', 'help/ai-preview.png',
  'js/geo.js', 'js/guess.js', 'js/csv.js', 'js/demo.js', 'js/check.js', 'js/formats.js', 'js/words.js', 'js/device.js', 'data/places.txt',
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS.map(a => new Request(a, { cache: 'reload' })))));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('muz-spend-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('message', e => { if (e.data === 'skipWaiting') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(caches.match(req, { ignoreSearch: true }).then(hit => hit || fetch(req).catch(() => caches.match('index.html'))));
});
