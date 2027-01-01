import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

test('versioned model URLs get their own cache entries and stable assets revalidate', async () => {
  const origin = 'https://game.test';
  const cache = new Map([[`${origin}/models/aren.glb?v=1`, new Response('previous')]]);
  let online = true;
  let revision = 2;
  let fetched = 0;
  let handler!: (event: { request: Request; respondWith(value: Promise<Response>): void }) => void;
  runInNewContext(readFileSync('apps/game/public/sw.js', 'utf8'), {
    URL,
    self: { location: { origin }, addEventListener(name: string, fn: typeof handler) { if (name === 'fetch') handler = fn; } },
    caches: {
      match: async (req: Request, options?: { ignoreSearch?: boolean }) => {
        const file = options?.ignoreSearch ? [...cache.keys()].find((key) => new URL(key).pathname === new URL(req.url).pathname) : req.url;
        return file ? cache.get(file)?.clone() : undefined;
      },
      open: async () => ({ put: async (req: Request, res: Response) => { cache.set(req.url, res); } })
    },
    fetch: async () => {
      fetched++;
      if (!online) throw new Error('offline');
      return new Response(String(revision));
    }
  });
  const get = (path: string) => new Promise<Response>((resolve) => handler({ request: new Request(origin + path), respondWith: resolve }));
  assert.equal(await (await get('/models/aren.glb?v=2')).text(), '2');
  assert.equal(await (await get('/models/aren.glb?v=2')).text(), '2');
  assert.equal(fetched, 1);
  assert.equal(await (await get('/assets/tinygpt_simd.wasm')).text(), '2');
  revision = 3;
  assert.equal(await (await get('/assets/tinygpt_simd.wasm')).text(), '3');
  online = false;
  assert.equal(await (await get('/assets/tinygpt_simd.wasm')).text(), '3');
});
