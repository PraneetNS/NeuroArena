/* eslint-disable no-restricted-globals */
/**
 * NeuroArena Service Worker — PWA Offline Cache (Part D.3)
 *
 * Precaches the minimal Region 1 payload so returning players get a near-instant
 * second visit and can explore Region 1 + run CPU/WASM training offline:
 *   - App shell (`/`, `/index.html`)
 *   - CPU/WASM kernel (`/assets/tinygpt_simd.wasm`)
 *   - Region 1 starter corpus, tokenizer, and baseline val arrays
 *   - Character model (`/models/character.glb`)
 *
 * Hashed bundles and versioned URLs use cache-first. Other static assets revalidate
 * online and use the stored response offline. Navigation has a cached shell fallback.
 */

const CACHE_VERSION = 'neuroarena-v3';
const STATIC_CACHE = `${CACHE_VERSION}-static`;
const RUNTIME_CACHE = `${CACHE_VERSION}-runtime`;

const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/assets/tinygpt_simd.wasm',
  '/data/bpe_1024.json',
  '/data/starter_train_500p.txt',
  '/data/starter_val_text.txt',
  '/assets/train_tokens_174k.bin',
  '/assets/val_tokens_215k.bin',
  '/models/character.glb',
  '/manifest.webmanifest',
  '/icon-192.png',
  '/icon-512.png',
  '/icon-maskable-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then(async (cache) => {
      await Promise.allSettled(
        PRECACHE_URLS.map(async (url) => {
          try {
            const res = await fetch(url, { cache: 'no-cache' });
            if (res.ok) await cache.put(url, res);
          } catch {
            // Skip unavailable optional file without failing install
          }
        })
      );
      await self.skipWaiting();
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then(async (keys) => {
      await Promise.all(
        keys
          .filter((k) => /^neuroarena-v\d+-(?:static|runtime)$/.test(k) && k !== STATIC_CACHE && k !== RUNTIME_CACHE)
          .map((k) => caches.delete(k))
      );
      await self.clients.claim();
    })
  );
});

function isStaticAsset(urlPath) {
  return (
    urlPath.startsWith('/assets/') ||
    urlPath.startsWith('/basis/') ||
    urlPath.startsWith('/draco/') ||
    urlPath.startsWith('/models/') ||
    urlPath.startsWith('/textures/') ||
    /\.(?:wasm|ktx2|glb|woff2?|png|jpg|jpeg|bin)$/.test(urlPath)
  );
}

function isVersioned(url) {
  return /^\/assets\/.+-[\w-]{8}\.[^.\/]+$/.test(url.pathname) || Boolean(url.searchParams.get('v'));
}

async function fetchAndStore(req, cacheName, options) {
  const res = await fetch(req, options);
  if (res.ok && res.status !== 206) {
    try { await (await caches.open(cacheName)).put(req, res.clone()); } catch { /* cache may be full */ }
  }
  return res;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept Vite HMR / dev modules
  if (url.pathname.startsWith('/@') || url.pathname.startsWith('/node_modules/')) return;

  // Navigation requests: Network-First with cached shell fallback
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then(async (res) => {
          if (res.ok) {
            try { await (await caches.open(STATIC_CACHE)).put('/index.html', res.clone()); } catch { /* cache may be full */ }
          }
          return res;
        })
        .catch(async () => (await caches.match('/index.html')) || (await caches.match('/')))
    );
    return;
  }

  // Cache only the exact URL. Stable paths revalidate online and still work from cache offline.
  if (isStaticAsset(url.pathname) && !req.headers.has('Range')) {
    event.respondWith(isVersioned(url)
      ? caches.match(req).then((cached) => cached || fetchAndStore(req, RUNTIME_CACHE))
      : fetchAndStore(req, RUNTIME_CACHE, { cache: 'no-cache' }).catch(async (error) => {
        const cached = await caches.match(req);
        if (cached) return cached;
        throw error;
      }));
    return;
  }

  // Data files (corpora, tokenizer JSON): Stale-While-Revalidate
  if (url.pathname.startsWith('/data/')) {
    event.respondWith(
      caches.match(req).then((cached) => {
        const refresh = fetchAndStore(req, STATIC_CACHE, { cache: 'no-cache' });
        if (!cached) return refresh;
        event.waitUntil(refresh.catch(() => {}));
        return cached;
      })
    );
  }
});
