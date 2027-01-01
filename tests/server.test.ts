import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { gzipSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { MAX_SAVE_BYTES, createApp } from '../apps/server/src/app.ts';
import { Db, connectPostgres, migrate, openPglite } from '../apps/server/src/db.ts';

const SITE = 'https://game.example';
let db: Db;
let clock = 0;
let app: ReturnType<typeof createApp>;
before(async () => {
  db = await openPglite();
  await migrate(db);
  app = createApp({ db, allowedOrigins: [SITE], now: () => clock });
});
after(() => db.close());

type Init = { method?: string; token?: string; json?: unknown; body?: Uint8Array; headers?: Record<string, string> };
async function call(path: string, { method = 'GET', token, json, body, headers = {} }: Init = {}, on = app): Promise<{ status: number; data: any; headers: Headers }> {
  clock += 61_000; // a minute between calls, so only the rate-limit test meets the limits
  const res = await on.request(path, {
    method, body: (json === undefined ? body : JSON.stringify(json)) as BodyInit | undefined,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(json !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers }
  });
  const type = res.headers.get('Content-Type') ?? '';
  return { status: res.status, headers: res.headers, data: type.includes('json') ? await res.json() : new Uint8Array(await res.arrayBuffer()) };
}
const join = async (name: string, on = app): Promise<string> => {
  clock += 3_600_000;
  const r = await call('/v1/players', { method: 'POST', json: { name } }, on);
  assert.equal(r.status, 201, JSON.stringify(r.data));
  return r.data.token;
};
const result = (over: Record<string, unknown> = {}) => ({ modelId: 'run-1', modelName: 'Scout 1', params: 60_288, trainTokens: 20_000, backend: 'webgpu', plays: 3, python: 4, wiki: 5, ...over });
const post = (token: string, over = {}) => call('/v1/evaluations', { method: 'POST', token, json: result(over) });

test('migrations run once', async () => assert.deepEqual(await migrate(db), []));

test('an account is a name and a code; the code is stored only as a hash', async () => {
  const token = await join('  Ada\u202e  Lovelace ');
  const me = await call('/v1/me', { token });
  assert.equal(me.data.name, 'Ada Lovelace', 'invisible characters are removed');
  assert.equal(me.data.save, null);
  assert.ok(!JSON.stringify(await db.query('select * from players')).includes(token));
  for (const bad of [undefined, 'f'.repeat(64), "' or 1=1"]) assert.equal((await call('/v1/me', { token: bad })).status, 401);
  for (const name of ['', 'x', 'y'.repeat(25), 7, null]) assert.equal((await call('/v1/players', { method: 'POST', json: { name } })).status, 400);
  assert.equal((await call('/v1/players', { method: 'POST', body: new TextEncoder().encode('{') })).status, 400);
});

test('a save comes back byte for byte, and an older computer cannot overwrite a newer one', async () => {
  const token = await join('Saver');
  const put = (revision: string | undefined, body: Uint8Array) => call('/v1/progress', { method: 'PUT', token, body, headers: revision === undefined ? {} : { 'If-Match': revision } });
  const [first, second] = [gzipSync('first save, long enough to count'), gzipSync('second save, long enough to count')];
  assert.equal((await call('/v1/progress', { token })).status, 404);
  assert.equal((await put('0', first)).data.revision, 1);
  assert.equal((await put('0', second)).status, 409);
  assert.equal((await put('1', second)).data.revision, 2);
  assert.equal((await put('1', first)).status, 409);
  const got = await call('/v1/progress', { token });
  assert.deepEqual([Buffer.from(got.data), got.headers.get('X-Revision')], [Buffer.from(second), '2']);
  assert.equal((await put(undefined, first)).status, 400);
  assert.equal((await put('2', new TextEncoder().encode('this is not gzip at all, sorry'))).status, 400);
  assert.equal((await put('2', new Uint8Array(MAX_SAVE_BYTES + 1))).status, 413);
  assert.equal((await call('/v1/progress', { token: await join('Other') })).status, 404, 'saves are private');
});

test('rankings show each player\'s best model, lowest bits first, by board and weight class', async () => {
  const [ann, bob] = [await join('Ann'), await join('Bob')];
  assert.equal((await post(ann)).status, 201);
  assert.equal((await post(ann, { modelId: 'run-2', modelName: 'Big', params: 900_000, plays: 2, python: 2.5, wiki: 2.5 })).status, 201);
  assert.equal((await post(bob, { modelName: 'Pythonista', plays: 5, python: 2, wiki: 4 })).status, 201);
  const board = async (query: string) => (await call(`/v1/rankings/models?${query}`)).data.rows.map((r: any) => `${r.player} ${r.model} ${r.bits}`);
  assert.deepEqual(await board('board=overall'), ['Ann Big 2.333', 'Bob Pythonista 3.667']);
  assert.deepEqual(await board('board=overall&class=spark'), ['Bob Pythonista 3.667', 'Ann Scout 1 4']);
  assert.deepEqual(await board('board=python&class=spark'), ['Bob Pythonista 2', 'Ann Scout 1 4']);
  for (const q of ['board=name', 'board=constructor', 'class=toString']) assert.equal((await call(`/v1/rankings/models?${q}`)).status, 400, q);
});

test('impossible results are refused', async () => {
  const token = await join('Cheat');
  for (const bad of [{ plays: 0.1 }, { python: '3' }, { wiki: null }, { params: 5 }, { params: 1.5e4 + 0.5 }, { backend: 'server' }, { modelId: '../x' }, { modelName: '' }]) {
    assert.equal((await post(token, bad)).status, 400, JSON.stringify(bad));
  }
  assert.equal((await call('/v1/evaluations', { method: 'POST', json: result() })).status, 401);
});

test('a high score only ever rises', async () => {
  const token = await join('Hunter');
  const score = async (value: unknown, game = 'purified') => (await call('/v1/scores', { method: 'POST', token, json: { game, score: value } }));
  assert.equal((await score(5)).data.best, 5);
  assert.equal((await score(3)).data.best, 5);
  assert.equal((await score(9)).data.best, 9);
  for (const [value, game] of [[-1], [86], [1.5], ['9'], [1, 'chess']] as Array<[unknown, string?]>) assert.equal((await score(value, game)).status, 400);
  assert.deepEqual((await call('/v1/rankings/scores?game=purified')).data.rows, [{ player: 'Hunter', score: 9 }]);
});

test('deleting an account deletes everything it owned', async () => {
  const token = await join('Leaver');
  await post(token);
  await call('/v1/scores', { method: 'POST', token, json: { game: 'ghosts', score: 3 } });
  await call('/v1/progress', { method: 'PUT', token, body: gzipSync('a save that is long enough'), headers: { 'If-Match': '0' } });
  assert.equal((await call('/v1/me', { method: 'DELETE', token })).status, 204);
  assert.equal((await call('/v1/me', { token })).status, 401);
  assert.deepEqual((await call('/v1/rankings/scores?game=ghosts')).data.rows, []);
});

test('only the game\'s own site may read answers', async () => {
  const origin = async (from: string) => (await call('/v1/rankings/models', { headers: { Origin: from } })).headers.get('Access-Control-Allow-Origin');
  assert.equal(await origin(SITE), SITE);
  assert.equal(await origin('https://evil.example'), null);
});

test('sign-ups and requests are limited per caller', async () => {
  let ip = 'a';
  const limited = createApp({ db, allowedOrigins: [], clientIp: () => ip, now: () => 0 });
  const signUp = async () => (await limited.request('/v1/players', { method: 'POST', body: '{"name":"Robot"}' })).status;
  const statuses: number[] = [];
  for (let i = 0; i < 11; i++) statuses.push(await signUp());
  assert.deepEqual(statuses, [...Array(10).fill(201), 429]);
  ip = 'b';
  assert.equal(await signUp(), 201);
});

test('the same service works over the PostgreSQL wire protocol, binary saves included', async () => {
  // PGlite behind a real socket, reached with the driver used for Supabase and Neon.
  const from = createRequire(new URL('../apps/server/package.json', import.meta.url));
  const load = (name: string) => import(pathToFileURL(from.resolve(name)).href);
  const { PGlite } = await load('@electric-sql/pglite');
  const { PGLiteSocketServer } = await load('@electric-sql/pglite-socket');
  const { vector } = await load('@electric-sql/pglite-pgvector');
  const pg = await PGlite.create({ extensions: { vector } });
  const socket = new PGLiteSocketServer({ db: pg, port: 0, host: '127.0.0.1', maxConnections: 20 });
  await socket.start();
  const remote = await connectPostgres(`postgres://postgres:postgres@${socket.getServerConn()}/postgres?sslmode=disable`);
  try {
    const results = await Promise.all([migrate(remote), migrate(remote)]);
    assert.deepEqual(results.flat().sort(), ['001_init.sql', '002_weights_and_memories.sql', '003_weight_objects.sql']);
    const wire = createApp({ db: remote, allowedOrigins: [], now: () => clock });
    const token = await join('Wired', wire);
    const save = gzipSync(Buffer.from(Array.from({ length: 3000 }, (_, i) => (i * 31) & 255)));
    assert.equal((await call('/v1/progress', { method: 'PUT', token, body: save, headers: { 'If-Match': '0' } }, wire)).data.revision, 1);
    assert.deepEqual(Buffer.from((await call('/v1/progress', { token }, wire)).data), save);
    assert.equal((await call('/v1/me', { token }, wire)).data.save.bytes, save.length);
    assert.equal((await call('/v1/evaluations', { method: 'POST', token, json: result() }, wire)).status, 201);
    assert.equal((await call('/v1/rankings/models', {}, wire)).data.rows[0].bits, 4);
    const vector384 = Array.from({ length: 384 }, (_, i) => (i === 3 ? 1 : 0));
    assert.equal((await call('/v1/memories', { method: 'POST', token, json: { memories: [{ id: '00000000-0000-4000-8000-000000000001', text: 'met the Weaver', at: 1.7e12, vector: vector384 }] } }, wire)).status, 201);
    assert.deepEqual((await call('/v1/memories/search', { method: 'POST', token, json: { vector: vector384 } }, wire)).data.rows, [{ text: 'met the Weaver', fit: 1 }]);
    assert.equal((await call('/v1/weights/adapter/a', { method: 'PUT', token, body: Uint8Array.from([78, 65, 76, 82, ...save]) }, wire)).status, 200);
    assert.equal((await call('/v1/weights/adapter/a', { token }, wire)).data.length, save.length + 4);
  } finally {
    await remote.close();
    await socket.stop();
    await pg.close();
  }
});
