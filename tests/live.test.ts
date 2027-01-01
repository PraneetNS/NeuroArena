import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { createApp } from '../apps/server/src/app.ts';
import { s3Blobs } from '../apps/server/src/blobs.ts';
import { attachLive } from '../apps/server/src/live.ts';
import { Db, migrate, openPglite } from '../apps/server/src/db.ts';
import { ROOM_SIZE, Rooms } from '../apps/server/src/rooms.ts';
import type { Link } from '../apps/server/src/rooms.ts';

let db: Db;
before(async () => { db = await openPglite(); await migrate(db); });
after(() => db.close());

type App = ReturnType<typeof createApp>;
const caller = (app: App) => async (path: string, method = 'GET', token = '', body?: unknown): Promise<{ status: number; data: any }> => {
  const res = await app.request(path, { method, headers: token ? { Authorization: `Bearer ${token}` } : {}, body: (body instanceof Uint8Array ? body : body && JSON.stringify(body)) as BodyInit | undefined });
  return { status: res.status, data: res.headers.get('Content-Type')?.includes('json') ? await res.json() : new Uint8Array(await res.arrayBuffer()) };
};
const signUp = async (call: ReturnType<typeof caller>, name: string): Promise<string> => (await call('/v1/players', 'POST', '', { name })).data.token;
const adapter = (n: number): Uint8Array => Uint8Array.from([78, 65, 76, 82, ...Array.from({ length: 300 }, (_, i) => (i * n) & 255)]);

/** A stand-in for S3 or R2: stores by path, and insists on a signature. */
async function fakeStorage() {
  const files = new Map<string, Buffer>();
  const server = createServer((req, res) => {
    const parts: Buffer[] = [];
    req.on('data', (d) => parts.push(d)).on('end', () => {
      if (!/^AWS4-HMAC-SHA256 Credential=key\//.test(req.headers.authorization ?? '')) return void res.writeHead(403).end();
      if (req.method === 'PUT') files.set(req.url!, Buffer.concat(parts));
      const found = files.get(req.url!);
      if (req.method === 'DELETE') files.delete(req.url!);
      res.writeHead(found ? 200 : 404).end(req.method === 'GET' ? found : undefined);
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return { files, blobs: await s3Blobs({ endpoint: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`, bucket: 'b', keyId: 'key', secret: 'secret' }), close: () => server.close() };
}

test('adapters and habits are kept per player, in the database or in object storage alike', async () => {
  const storage = await fakeStorage();
  for (const blobs of [undefined, storage.blobs]) {
    const call = caller(createApp({ db, allowedOrigins: [], blobs }));
    const [ann, bob] = [await signUp(call, 'Ann'), await signUp(call, 'Bob')];
    assert.equal((await call('/v1/weights/adapter/run-1', 'PUT', ann, adapter(3))).status, 200);
    assert.equal((await call('/v1/weights/adapter/run-1', 'PUT', ann, adapter(5))).status, 200, 'saving again replaces');
    assert.equal((await call('/v1/weights/habits/me', 'PUT', ann, new Uint8Array(gzipSync('{"weights":[1,2,3]}')))).status, 200);
    assert.deepEqual([...(await call('/v1/weights/adapter/run-1', 'GET', ann)).data], [...adapter(5)]);
    assert.deepEqual((await call('/v1/weights', 'GET', ann)).data.rows.map((r: any) => r.kind).sort(), ['adapter', 'habits']);
    assert.equal((await call('/v1/weights/adapter/run-1', 'GET', bob)).status, 404, 'files are private');
    assert.equal((await call('/v1/weights/adapter/run-1')).status, 401);
    for (const [path, body] of [['adapter/x', new Uint8Array(100)], ['habits/x', adapter(1)], ['model/x', adapter(1)], ['adapter/..%2Fx', adapter(1)]] as const) assert.equal((await call(`/v1/weights/${path}`, 'PUT', ann, body)).status, 400, path);
    assert.equal((await call('/v1/weights/adapter/big', 'PUT', ann, new Uint8Array(6e6))).status, 413);
    if (blobs) assert.equal(storage.files.size, 2);
    assert.equal((await call('/v1/me', 'DELETE', ann)).status, 204);
    assert.equal(storage.files.size, 0, 'deleting the account deletes its files');
  }
  storage.close();
});

test('account deletion waits for an in-progress file upload and removes the object', { timeout: 5000 }, async () => {
  const files = new Map<string, Uint8Array>();
  const entered = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const call = caller(createApp({ db, allowedOrigins: [], blobs: {
    external: true,
    async put(key, data) { entered.resolve(); await resume.promise; files.set(key, data); },
    async get(key) { return files.get(key) ?? null; },
    async remove(key) { files.delete(key); }
  } }));
  const token = await signUp(call, 'Concurrent upload');
  const upload = call('/v1/weights/adapter/a', 'PUT', token, adapter(3));
  await entered.promise;
  const deletion = call('/v1/me', 'DELETE', token);
  resume.resolve();
  assert.equal((await upload).status, 200);
  assert.equal((await deletion).status, 204);
  assert.equal(files.size, 0);
  assert.equal((await call('/v1/weights/adapter/a', 'PUT', token, adapter(3))).status, 401);
});

test('account deletion retries cleanup for an interrupted upload', async () => {
  const files = new Map<string, Uint8Array>();
  let storageDown = true;
  const call = caller(createApp({ db, allowedOrigins: [], blobs: {
    external: true,
    async put(key, data) { files.set(key, data); throw new Error('Upload response lost'); },
    async get(key) { return files.get(key) ?? null; },
    async remove(key) { if (storageDown) throw new Error('Storage unavailable'); files.delete(key); }
  } }));
  const token = await signUp(call, 'Interrupted upload');
  assert.equal((await call('/v1/weights/adapter/a', 'PUT', token, adapter(3))).status, 500);
  assert.equal(files.size, 1);
  assert.equal((await call('/v1/me', 'DELETE', token)).status, 500);
  assert.equal((await call('/v1/weights/adapter/b', 'PUT', token, adapter(3))).status, 409);
  storageDown = false;
  assert.equal((await call('/v1/me', 'DELETE', token)).status, 204);
  assert.equal(files.size, 0);
});

test('memories are found by meaning, and only by their owner', async () => {
  const call = caller(createApp({ db, allowedOrigins: [] }));
  const [ann, bob] = [await signUp(call, 'Ann M'), await signUp(call, 'Bob M')];
  const towards = (axis: number, lean = 0): number[] => { const v = Array(384).fill(0); v[axis] = Math.sqrt(1 - lean * lean); v[axis + 1] = lean; return v; };
  const memories = [['trained Scout 1', 0], ['banished a ghost', 10], ['forged a tokenizer', 20], ['trained Scout 2', 0]].map(([text, axis], i) => ({ id: randomUUID(), text, at: 1.7e12 + i, vector: towards(axis as number, i === 3 ? 0.4 : 0) }));
  assert.equal((await call('/v1/memories', 'POST', ann, { memories })).status, 201);
  assert.equal((await call('/v1/memories', 'POST', ann, { memories })).status, 201, 'sending again is harmless');
  const search = async (token: string, v: number[]) => (await call('/v1/memories/search', 'POST', token, { vector: v })).data.rows.map((r: any) => r.text);
  assert.deepEqual(await search(ann, towards(0)), ['trained Scout 1', 'trained Scout 2']);
  assert.deepEqual(await search(ann, towards(10)), ['banished a ghost']);
  assert.deepEqual(await search(bob, towards(0)), []);
  for (const bad of [{}, { memories: [] }, { memories: [{ ...memories[0], vector: [1, 2] }] }, { memories: [{ ...memories[0], id: 'x' }] }, { memories: [{ ...memories[0], text: '' }] }]) assert.equal((await call('/v1/memories', 'POST', ann, bad)).status, 400);
  assert.equal((await call('/v1/memories/search', 'POST', ann, { vector: Array(384).fill(0) })).status, 400);
  assert.equal((await call('/v1/memories', 'DELETE', ann)).status, 204);
  assert.deepEqual(await search(ann, towards(0)), []);
});

class Pipe implements Link {
  readonly got: any[] = [];
  closed = 0;
  send(text: string): void { this.got.push(JSON.parse(text)); }
  close(code: number): void { this.closed = code; }
  last(t: string): any { return this.got.filter((m) => m.t === t).at(-1); }
}
const enter = (rooms: Rooms, name?: string): Pipe => { const p = new Pipe(); rooms.join(p, name); return p; };
const rounds = Array.from({ length: 8 }, (_, i) => ({ at: 100 + i, options: [1, 2, 3, 4] }));

test('players in one room see each other move; nonsense is ignored', () => {
  const rooms = new Rooms(() => 0);
  const [a, b] = [enter(rooms, 'Ann'), enter(rooms)];
  assert.deepEqual([b.last('hello').here[0].name, a.last('joined').name], ['Ann', 'Guest 2']);
  rooms.message(a, '{"t":"at","x":10.123456,"z":-5,"r":1,"m":true}');
  for (const bad of ['{', 'null', '{"t":"at","x":"1","z":0,"r":0}', '{"t":"at","x":1e9,"z":0,"r":0}', '{"t":"at","x":null}']) rooms.message(b, bad);
  rooms.tick();
  assert.deepEqual(b.last('at').p, [[1, 10.12, -5, 1, 1]]);
  assert.equal(a.last('at'), undefined, 'nobody hears about themselves alone');
  rooms.tick();
  assert.equal(b.got.filter((m) => m.t === 'at').length, 1, 'standing still costs nothing');
  rooms.leave(a);
  assert.equal(b.last('left').id, 1);
});

test('a full room opens another one', () => {
  const rooms = new Rooms(() => 0);
  const all = Array.from({ length: ROOM_SIZE + 1 }, () => enter(rooms));
  assert.equal(all.at(-1)!.last('hello').here.length, 0);
  assert.equal(all.at(-2)!.last('hello').here.length, ROOM_SIZE - 1);
});

test('two seekers are matched, get the same lines and see each other\'s score', () => {
  const rooms = new Rooms(() => 0);
  const [a, b, c] = [enter(rooms, 'Ann'), enter(rooms, 'Bob'), enter(rooms, 'Cy')];
  rooms.message(a, '{"t":"seek"}');
  assert.ok(a.last('waiting'));
  rooms.message(b, '{"t":"seek"}');
  assert.deepEqual([a.last('match'), b.last('match')], [{ t: 'match', name: 'Bob', deal: true }, { t: 'match', name: 'Ann', deal: false }]);
  rooms.message(c, JSON.stringify({ t: 'deal', rounds, corpus: 7 }));
  rooms.message(b, JSON.stringify({ t: 'deal', rounds, corpus: 7 }));
  rooms.message(a, JSON.stringify({ t: 'deal', rounds: [{ at: 1, options: ['<b>', 2, 3, 4] }, ...rounds.slice(1)], corpus: 7 }));
  assert.equal(a.last('deal') ?? b.last('deal'), undefined, 'only the dealer deals, and only numbers');
  rooms.message(a, JSON.stringify({ t: 'deal', rounds, corpus: 7 }));
  assert.deepEqual(b.last('deal').rounds, rounds);
  for (const ok of [true, false]) rooms.message(b, JSON.stringify({ t: 'hit', ok }));
  assert.deepEqual(a.last('rival').hits, [true, false]);
  rooms.leave(b);
  assert.ok(a.last('gone'));
  rooms.message(a, '{"t":"seek"}');
  rooms.message(c, '{"t":"seek"}');
  assert.equal(a.last('match').name, 'Cy');
});

test('a flood of messages ends the connection', () => {
  let now = 0;
  const rooms = new Rooms(() => now);
  const [calm, wild] = [enter(rooms), enter(rooms)];
  for (let i = 0; i < 300; i++) { now += 100; rooms.message(calm, '{"t":"at","x":0,"z":0,"r":0}'); }
  for (let i = 0; i < 60; i++) rooms.message(wild, '{"t":"at","x":0,"z":0,"r":0}');
  assert.deepEqual([calm.closed, wild.closed, rooms.size], [0, 1008, 1]);
});

test('over real WebSockets: accounts bring their name, and other sites are refused', async () => {
  const call = caller(createApp({ db, allowedOrigins: [] }));
  const token = await signUp(call, 'Walker');
  const server = createServer();
  const live = attachLive(server, { db, allowedOrigins: ['http://game.test'], most: 2 });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}/v1/live`;
  const open = (origin: string, first: object) => new Promise<{ ws: WebSocket; next(t: string): Promise<any> }>((resolve, reject) => {
    const ws = new WebSocket(url, { headers: { Origin: origin } } as any);
    const got: any[] = [];
    ws.onmessage = ({ data }) => got.push(JSON.parse(String(data)));
    ws.onerror = () => reject(new Error('refused'));
    ws.onopen = () => {
      ws.send(JSON.stringify(first));
      resolve({ ws, next: async (t) => { for (let i = 0; i < 100; i++) { const m = got.find((g) => g.t === t); if (m) return m; await new Promise((r) => setTimeout(r, 20)); } throw new Error(`no ${t}`); } });
    };
  });
  try {
    await assert.rejects(open('http://evil.test', {}), /refused/);
    const a = await open('http://game.test', { token });
    assert.equal((await a.next('hello')).name, 'Walker');
    const pending = new WebSocket(url, { headers: { Origin: 'http://game.test' } } as any);
    await new Promise<void>((resolve, reject) => { pending.onopen = () => resolve(); pending.onerror = reject; });
    assert.equal(live.rooms.size, 1, 'the second connection has not joined a room');
    await assert.rejects(open('http://game.test', {}), /refused/, 'pending greetings still count toward capacity');
    await new Promise<void>((resolve) => { pending.onclose = () => resolve(); pending.close(); });
    const b = await open('http://game.test', { token: 'f'.repeat(64) });
    assert.match((await b.next('hello')).name, /^Guest/);
    a.ws.send('{"t":"at","x":1,"z":2,"r":0,"m":1}');
    assert.deepEqual((await b.next('at')).p[0].slice(1), [1, 2, 0, 1]);
    a.ws.close();
    assert.ok(await b.next('left'));
  } finally {
    live.close();
    server.close();
  }
});
