// D-Billet service worker - production-safe caching strategy.
// Strategy:
//   * Navigation/HTML  : network-first; offline, the app shell saved at install
//   * /api/*           : network-only (never cached)
//   * Static assets    : cache-first
//   * Cross-origin     : passthrough (no caching, no interception of POST/PUT/etc.)
const CACHE_VERSION = 'dbillet-cache-v7';
// One page is kept for every offline navigation, and only ever this one: any
// page visited last used to overwrite it, error pages included.
const SHELL = '/index.html';
const STATIC_ASSETS = [
  SHELL,
  '/manifest.json',
  '/images/icon-192.png',
  '/images/dbillet-mark.svg',
  '/fonts/manrope-latin.woff2',
];

// The first visit loads its scripts before this worker exists, so they must be
// fetched here: without them the saved page is an empty shell. The "account"
// chunk holds the ticket screens.
const appFiles = async () => {
  const response = await fetch('/asset-manifest.json');
  const { files } = await response.json();
  return Object.values(files).filter((file) => /\/(main|account)\.[^/]+\.(js|css)$/.test(file));
};

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_VERSION)
      .then(async (cache) => {
        await cache.addAll(STATIC_ASSETS);
        await cache.addAll(await appFiles());
      })
      .catch(() => undefined),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((names) =>
      Promise.all(names.filter((n) => n !== CACHE_VERSION).map((n) => caches.delete(n))),
    ),
  );
  self.clients.claim();
});

// Listen for SKIP_WAITING from the app to force an immediate activation
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Never touch cross-origin requests
  if (url.origin !== self.location.origin) return;

  // Never cache the API
  if (url.pathname.startsWith('/api/') || url.pathname === '/api') return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          // Keep the shell fresh from the home page alone: its script names
          // change at every release.
          if (response.ok && url.pathname === '/') {
            const copy = response.clone();
            event.waitUntil(caches.open(CACHE_VERSION).then((cache) => cache.put(SHELL, copy)).catch(() => undefined));
          }
          return response;
        })
        .catch(() => caches.match(SHELL).then((cached) => cached || Response.error())),
    );
    return;
  }

  // Static assets: cache-first
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response && response.status === 200 && response.type === 'basic') {
          const copy = response.clone();
          caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy)).catch(() => undefined);
        }
        return response;
      });
    }),
  );
});
