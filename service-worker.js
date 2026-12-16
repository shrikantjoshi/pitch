// Sargam Pitch Detector
// Increment ONLY this value for every release.

const APP_VERSION = '6';

const SCOPE = self.registration.scope;
const CACHE_PREFIX = `sargam-pitch:${SCOPE}:`;
const CACHE_NAME = `${CACHE_PREFIX}v${APP_VERSION}`;

const INDEX_URL = new URL('index.html', SCOPE).href;

const APP_URLS = [
    INDEX_URL,
    ...['manifest.json', 'icon-192.png', 'icon-512.png']
        .map(path => new URL(path, SCOPE).href)
];

const ENTRY_PATHS = new Set([
    new URL(SCOPE).pathname,
    new URL(INDEX_URL).pathname
]);


// -------------------------------------------
// Install and cache the new application build
// -------------------------------------------

self.addEventListener('install', event => {
    event.waitUntil((async () => {
        const cache = await caches.open(CACHE_NAME);

        // Bypass the HTTP cache when downloading a new build.
        await cache.addAll(
            APP_URLS.map(url =>
                new Request(url, {cache: 'reload'})
            )
        );

        // Wait for explicit approval or for the
        // old clients to close.
    })());
});


// -------------------------------------------
// Activate and remove old caches
// -------------------------------------------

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


// -------------------------------------------
// Communication with index.html
// -------------------------------------------

self.addEventListener('message', event => {

    // Return the version of this service worker.
    if (event.data?.type === 'GET_VERSION') {
        event.ports[0]?.postMessage({
            version: APP_VERSION
        });
    }

    // Activate the waiting service worker when
    // the user clicks Update now.
    else if (event.data?.type === 'SKIP_WAITING') {
        event.waitUntil(self.skipWaiting());
    }
});


// -------------------------------------------
// Cache-first request handling
// -------------------------------------------

self.addEventListener('fetch', event => {
    const request = event.request;

    if (request.method !== 'GET') return;

    const url = new URL(request.url);

    if (url.origin !== self.location.origin) return;

    // Serve HTML from this worker's versioned cache,
    // including directory URLs and query strings.
    // Do not mix newer network HTML with this build.

    const key =
        request.mode === 'navigate' &&
        ENTRY_PATHS.has(url.pathname)
            ? INDEX_URL
            : APP_URLS.includes(url.href)
                ? url.href
                : null;

    if (!key) return;

    event.respondWith((async () => {
        const cache = await caches.open(CACHE_NAME);
        const cached = await cache.match(key);

        if (cached) return cached;

        // Cache storage can be evicted.
        // Allow recovery online but never write
        // potentially newer files into an older
        // build's versioned cache.

        return fetch(request);
    })());
});
