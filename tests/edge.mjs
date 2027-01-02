/**
 * Runs the Cloudflare edition in Cloudflare's local runtime, with PGlite as its database, and checks
 * accounts, PostgreSQL adapter files, memories and the shared world:  pnpm test:edge
 */
import { spawn, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { migrate, openPglite } from '../apps/server/src/db.ts';

const from = createRequire(new URL('../apps/server/package.json', import.meta.url));
const { PGLiteSocketServer } = await import(pathToFileURL(from.resolve('@electric-sql/pglite-socket')).href);
const state = mkdtempSync(join(tmpdir(), 'na-edge-'));
const db = await openPglite();
await migrate(db);
const socket = new PGLiteSocketServer({ db: db.raw, port: 0, host: '127.0.0.1', maxConnections: 50 });
await socket.start();
const [PORT, SITE] = [8799, 'http://game.test'];
const wrangler = spawn(process.execPath, [join('node_modules', 'wrangler', 'bin', 'wrangler.js'), 'dev', '--port', String(PORT), '--persist-to', state, '--var', `ALLOWED_ORIGINS:${SITE}`, '--show-interactive-dev-session=false'], {
  cwd: 'apps/edge', stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1', CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_DATABASE: `postgres://postgres:postgres@${socket.getServerConn()}/postgres?sslmode=disable` }
});
let log = '';
for (const s of [wrangler.stdout, wrangler.stderr]) s.on('data', (d) => { log += d; });
let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? '  ok  ' : ' FAIL '} ${name}${detail === '' ? '' : `  (${detail})`}`); };
const url = `http://127.0.0.1:${PORT}`;
const call = async (path, method = 'GET', token, body) => {
  const res = await fetch(url + path, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), Origin: SITE }, body: body instanceof Uint8Array ? body : body && JSON.stringify(body) });
  const type = res.headers.get('Content-Type') ?? '';
  return { status: res.status, cors: res.headers.get('Access-Control-Allow-Origin'), data: type.includes('json') ? await res.json() : new Uint8Array(await res.arrayBuffer()) };
};
const enter = (origin, first) => new Promise((resolve, reject) => {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/v1/live`, { headers: { Origin: origin } });
  const got = [];
  ws.onmessage = ({ data }) => got.push(JSON.parse(data));
  ws.onerror = () => reject(new Error('refused'));
  ws.onopen = () => { ws.send(JSON.stringify(first)); resolve({ ws, next: async (t) => { for (let i = 0; i < 150; i++) { const m = got.find((g) => g.t === t); if (m) return m; await new Promise((r) => setTimeout(r, 20)); } return null; } }); };
});
try {
  for (let i = 0; i < 160 && !(await fetch(`${url}/health`).then((r) => r.ok, () => false)); i++) await new Promise((r) => setTimeout(r, 250));
  const made = await call('/v1/players', 'POST', undefined, { name: 'Edge Ann' });
  check('the Worker reaches the database and creates an account', made.status === 201 && made.cors === SITE, made.status);
  const { token } = made.data;
  const file = Uint8Array.from([78, 65, 76, 82, ...Array(5000).fill(9)]);
  check('an adapter can be uploaded without an R2 binding', (await call('/v1/weights/adapter/a', 'PUT', token, file)).status === 200);
  check('and comes back whole', Buffer.compare(Buffer.from((await call('/v1/weights/adapter/a', 'GET', token)).data), Buffer.from(file)) === 0);
  const [stored] = await db.query('select data, object_key from weights');
  check('its bytes are stored in PostgreSQL', stored.object_key === null && Buffer.from(stored.data).equals(Buffer.from(file)));
  const vector = Array.from({ length: 384 }, (_, i) => (i === 7 ? 1 : 0));
  await call('/v1/memories', 'POST', token, { memories: [{ id: crypto.randomUUID(), text: 'met Bit', at: Date.now(), vector }] });
  check('memories are found by meaning', (await call('/v1/memories/search', 'POST', token, { vector })).data.rows?.[0]?.text === 'met Bit');
// One after another: PGlite is a single session, so simultaneous clients would overwrite each other's statements here.
  // PostgreSQL gives every connection its own. This checks that no request reuses another one's connection.
  const answers = [];
  for (let i = 0; i < 20; i++) answers.push((await call('/v1/me', 'GET', token)).status);
  check('twenty requests in a row all succeed', answers.every((s) => s === 200));
  check('other sites cannot open a socket', await enter('http://evil.test', {}).then(() => false, () => true));
  const [a, b] = [await enter(SITE, { token }), await enter(SITE, {})];
  check('the account brings its name into the world', (await a.next('hello'))?.name === 'Edge Ann');
  await b.next('hello');
  a.ws.send('{"t":"at","x":3,"z":4,"r":0,"m":1}');
  check('players see each other move', (await b.next('at'))?.p[0][1] === 3);
  a.ws.send('{"t":"seek"}');
  await a.next('waiting');
  b.ws.send('{"t":"seek"}');
  check('and are matched for a duel', (await b.next('match'))?.name === 'Edge Ann');
  a.ws.close();
  check('leaving is noticed', Boolean(await b.next('left')));
  b.ws.close();
  check('deleting the account removes its adapter bytes', (await call('/v1/me', 'DELETE', token)).status === 204 && (await db.query('select 1 from weights')).length === 0);
} catch (err) {
  check('the run finishes', false, err.message);
} finally {
  if (failures > 0) console.log(log.slice(-3000));
  // Wrangler starts the runtime as its own process.
  if (process.platform === 'win32') try { execFileSync('taskkill', ['/PID', String(wrangler.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* already gone */ }
  else wrangler.kill();
  await socket.stop();
  await db.close();
  try { rmSync(state, { recursive: true, force: true, maxRetries: 5 }); } catch { /* still held for a moment */ }
}
console.log(failures === 0 ? '\nAll good.' : `\n${failures} failed.`);
process.exit(failures === 0 ? 0 : 1);
