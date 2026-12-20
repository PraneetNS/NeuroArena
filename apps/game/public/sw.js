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
 * Immutable hashed Vite bundles (`/assets/*`), workers, fonts, and KTX2 textures
 * are cached on first fetch using Cache-First. Navigation uses Network-First with
 * cached shell fallback.
 */

const CACHE_VERSION = 'neuroarena-v1';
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
  '/models/character.glb'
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
          .filter((k) => k !== STATIC_CACHE && k !== RUNTIME_CACHE)
          .map((k) => caches.delete(k))
      );
      await self.clients.claim();
    })
  );
});

function isCacheFirstAsset(urlPath) {
  return (
    urlPath.startsWith('/assets/') ||
    urlPath.startsWith('/basis/') ||
    urlPath.startsWith('/models/') ||
    urlPath.startsWith('/textures/') ||
    /\.(?:wasm|ktx2|glb|woff2?|png|jpg|jpeg|bin)$/.test(urlPath)
  );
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
        .then((res) => {
          if (res.ok) {
            const clone = res.clone();
            caches.open(STATIC_CACHE).then((c) => c.put('/index.html', clone));
          }
          return res;
        })
        .catch(async () => (await caches.match('/index.html')) || (await caches.match('/')))
    );
    return;
  }

  // Immutable hashed assets, WASM, workers, models, textures, fonts: Cache-First
  if (isCacheFirstAsset(url.pathname)) {
    event.respondWith(
      caches.match(req, { ignoreSearch: true }).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res.ok) {
            const clone = res.clone();
            caches.open(RUNTIME_CACHE).then((c) => c.put(req, clone));
          }
          return res;
        });
      })
    );
    return;
  }

  // Data files (corpora, tokenizer JSON): Stale-While-Revalidate
  if (url.pathname.startsWith('/data/')) {
    event.respondWith(
      caches.match(req, { ignoreSearch: true }).then((cached) => {
        const networkPromise = fetch(req)
          .then((res) => {
            if (res.ok) {
              const clone = res.clone();
              caches.open(STATIC_CACHE).then((c) => c.put(req, clone));
            }
            return res;
          })
          .catch(() => cached);
        return cached || networkPromise;
      })
    );
  }
});
