const CACHE = 'robbit-v2.4.1';
const FILES = [
  './',
  './index.html',
  './style.css',
  './enterprise.css',
  './customer.html',
  './customer.js',
  './config.js',
  './UserManual.pdf',
  './app.js',
  './model.js',
  './storage.js',
  './cloud.js',
  './accounts.js',
  './session.js',
  './manifest.webmanifest',
  './assets/logo.webp',
  './assets/icon-180.png',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/candy.webp',
  './assets/peanut.webp',
  './assets/spicy.webp',
  './assets/peas.webp',
  './assets/blackbeans.webp',
];
self.addEventListener('install', (e) =>
  e.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(FILES.map((p) => new Request(p, { cache: 'reload' })))),
  ),
);
self.addEventListener('activate', (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((ks) =>
        Promise.all(
          ks.filter((k) => k.startsWith('robbit-') && k !== CACHE).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  ),
);
self.addEventListener('message', (e) => {
  if (e.data === 'SKIP_WAITING') self.skipWaiting();
});
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url),
    scope = new URL(self.registration.scope);
  if (e.request.method !== 'GET' || u.origin !== scope.origin || !u.pathname.startsWith(scope.pathname))
    return;
  const relative = './' + u.pathname.slice(scope.pathname.length);
  if (e.request.mode === 'navigate' && ['./', './index.html', './customer.html'].includes(relative)) {
    e.respondWith(
      caches
        .open(CACHE)
        .then((c) => c.match(relative === './customer.html' ? './customer.html' : './index.html'))
        .then((r) => r || fetch(e.request)),
    );
    return;
  }
  if (FILES.includes(relative)) {
    e.respondWith(
      caches
        .open(CACHE)
        .then((c) => c.match(relative))
        .then((r) => r || fetch(e.request)),
    );
  }
});
