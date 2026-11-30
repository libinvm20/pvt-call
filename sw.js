/* ==========================================================================
   Us Call - Service Worker
   Offline-first caching for app shell, network-first for PeerJS CDN
   ========================================================================== */

const CACHE_NAME = 'uscall-v1';
const APP_SHELL = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './manifest.json',
];

const CDN_URLS = [
  'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js',
];

const CACHE_STRATEGIES = {
  appShell: 'cache-first',
  cdn: 'network-first',
  api: 'network-only',
};

const isAppShell = (url) => {
  return APP_SHELL.some(shell => url.includes(shell.replace('./', '')));
};

const isCDN = (url) => {
  return CDN_URLS.some(cdn => url.startsWith(cdn.split('/').slice(0, 3).join('/')));
};

const isPeerJS = (url) => {
  return url.includes('peerjs.com') || url.includes('peerjs');
};

self.addEventListener('install', (event) => {
  console.log('[SW] Installing...');
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => {
        console.log('[SW] Caching app shell');
        return cache.addAll(APP_SHELL);
      })
      .then(() => {
        console.log('[SW] App shell cached');
        return self.skipWaiting();
      })
      .catch((error) => {
        console.error('[SW] Failed to cache app shell:', error);
      })
  );
});

self.addEventListener('activate', (event) => {
  console.log('[SW] Activating...');
  event.waitUntil(
    caches.keys()
      .then((cacheNames) => {
        return Promise.all(
          cacheNames
            .filter((name) => name !== CACHE_NAME)
            .map((name) => {
              console.log('[SW] Deleting old cache:', name);
              return caches.delete(name);
            })
        );
      })
      .then(() => {
        console.log('[SW] Activated');
        return self.clients.claim();
      })
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Skip non-GET requests
  if (request.method !== 'GET') {
    return;
  }

  // Skip chrome-extension, data:, blob: URLs
  if (!url.protocol.startsWith('http')) {
    return;
  }

  // Handle different resource types
  if (isAppShell(url.pathname)) {
    event.respondWith(cacheFirst(request));
  } else if (isCDN(url.href) || isPeerJS(url.href)) {
    event.respondWith(networkFirst(request));
  } else {
    event.respondWith(networkFirst(request));
  }
});

async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const cachedResponse = await cache.match(request);

  if (cachedResponse) {
    return cachedResponse;
  }

  try {
    const networkResponse = await fetch(request);
    if (networkResponse.ok) {
      cache.put(request, networkResponse.clone());
    }
    return networkResponse;
  } catch (error) {
    console.error('[SW] Cache-first fetch failed:', error);
    return new Response('Offline', { status: 503, statusText: 'Service Unavailable' });
  }
}

async function networkFirst(request) {
  const cache = await caches.open(CACHE_NAME);

  try {
    const networkResponse = await fetch(request);
    if (networkResponse.ok) {
      cache.put(request, networkResponse.clone());
    }
    return networkResponse;
  } catch (error) {
    console.log('[SW] Network failed, trying cache:', error);
    const cachedResponse = await cache.match(request);
    if (cachedResponse) {
      return cachedResponse;
    }
    return new Response('Offline', { status: 503, statusText: 'Service Unavailable' });
  }
}

self.addEventListener('message', (event) => {
  if (event.data === 'skipWaiting') {
    self.skipWaiting();
  }
});

// Periodic cleanup of old caches (optional, runs on activate)
// Could also add background sync for failed API calls if needed

console.log('[SW] Service Worker loaded');