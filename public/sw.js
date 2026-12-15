const CACHE_VERSION = 'jackrace-v2';
const STATIC_CACHE = `${CACHE_VERSION}-static`;
const ASSET_CACHE = `${CACHE_VERSION}-assets`;

const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/icon.svg',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
  '/apple-touch-icon.png',
  '/basis/basis_transcoder.js',
  '/basis/basis_transcoder.wasm',
  '/models/manifest.json',
  '/models/car_own_ip_lod0.glb',
  '/models/car_own_ip_lod1.glb',
  '/models/car_own_ip_lod2.glb',
  '/tracks/it-1922.json',
  '/tracks/it-1922/track.json',
  '/tracks/be-1925/track.json',
  '/tracks/gb-1948/track.json',
  '/audio/manifest.json',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then(async (cache) => {
      await Promise.all(
        PRECACHE_URLS.map(async (url) => {
          try {
            const resp = await fetch(url, { cache: 'no-cache' });
            if (resp && resp.ok) {
              await cache.put(url, resp);
            }
          } catch {
            // Optional asset may not exist offline during install
          }
        })
      );
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.map((key) => {
            if (!key.startsWith(CACHE_VERSION)) {
              return caches.delete(key);
            }
            return Promise.resolve();
          })
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((resp) => {
          const clone = resp.clone();
          void caches.open(STATIC_CACHE).then((c) => c.put('/index.html', clone));
          return resp;
        })
        .catch(async () => {
          const cached = await caches.match('/index.html');
          return cached || caches.match('/');
        })
    );
    return;
  }

  if (
    url.pathname.startsWith('/tracks/') ||
    url.pathname.startsWith('/models/') ||
    url.pathname.startsWith('/textures/') ||
    url.pathname.startsWith('/basis/') ||
    url.pathname.startsWith('/draco/') ||
    url.pathname.startsWith('/audio/')
  ) {
    event.respondWith(
      caches.open(ASSET_CACHE).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const resp = await fetch(req);
        if (resp && resp.ok) {
          void cache.put(req, resp.clone());
        }
        return resp;
      })
    );
    return;
  }

  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.open(STATIC_CACHE).then(async (cache) => {
        const hit = await cache.match(req);
        const networkPromise = fetch(req)
          .then((resp) => {
            if (resp && resp.ok) {
              void cache.put(req, resp.clone());
            }
            return resp;
          })
          .catch(() => hit);
        return hit || networkPromise;
      })
    );
  }
});
