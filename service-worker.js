// Sargam Pitch Detector: local/offline app shell.
// Increase CACHE_VERSION whenever the deployed app changes.

const CACHE_VERSION = 'v1';
const SCOPE = self.registration.scope;
const CACHE_PREFIX = `sargam-pitch:${SCOPE}:`;
const CACHE_NAME = CACHE_PREFIX + CACHE_VERSION;

const INDEX_URL = new URL('index.html', SCOPE).href;

const APP_URLS = [
  INDEX_URL,
  ...['manifest.json', 'icon-192.png', 'icon-512.png']
    .map(path => new URL(path, SCOPE).href)
];

// Install service worker and cache application files.

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);

    await cache.addAll(
      APP_URLS.map(url =>
        new Request(url, {cache: 'reload'})
      )
    );

    // Allow existing singing sessions to finish before
    // activating a new service worker.
  })());
});

// Remove older application caches.

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();

    await Promise.all(
      names
        .filter(name =>
          name.startsWith(CACHE_PREFIX) &&
          name !== CACHE_NAME
        )
        .map(name => caches.delete(name))
    );

    await self.clients.claim();
  })());
});

// Handle network requests and offline operation.

self.addEventListener('fetch', event => {
  const request = event.request;

  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  if (url.origin !== self.location.origin) return;

  // Network first for the main HTML page.
  // Fall back to the cached version when offline.

  if (
    request.mode === 'navigate' &&
    (
      url.pathname === new URL(SCOPE).pathname ||
      url.pathname === new URL(INDEX_URL).pathname
    )
  ) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);

      try {
        const response = await fetch(request);

        if (
          response.ok &&
          response.type === 'basic' &&
          !response.redirected
        ) {
          await cache.put(
            INDEX_URL,
            response.clone()
          ).catch(() => {});
        }

        if (response.ok) return response;

        if (response.status < 500) return response;

        return (
          await cache.match(INDEX_URL)
        ) || response;

      } catch (error) {
        return (
          await cache.match(INDEX_URL)
        ) || Response.error();
      }
    })());

    return;
  }

  // Cache-first strategy for known static assets.

  if (APP_URLS.includes(url.href)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(request);

      if (cached) return cached;

      const response = await fetch(request);

      if (
        response.ok &&
        response.type === 'basic' &&
        !response.redirected
      ) {
        await cache.put(
          request,
          response.clone()
        ).catch(() => {});
      }

      return response;
    })());
  }
});
