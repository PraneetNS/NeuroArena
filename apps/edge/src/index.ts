/** The online service as a Cloudflare Worker. Everything it does lives in apps/server; this file only connects it. */
import { AsyncLocalStorage } from 'node:async_hooks';
import { createApp, nameOf } from '../../server/src/app.js';
import type { Blobs } from '../../server/src/blobs.js';
import { connectPostgres } from '../../server/src/postgres.js';
import type { Db } from '../../server/src/postgres.js';
import { LIVE_CONNECTIONS, LIVE_HELLO_TIMEOUT_MS, LIVE_MESSAGE_BYTES, Rooms, TICK_MS } from '../../server/src/rooms.js';

interface Env {
  ALLOWED_ORIGINS: string;
  DATABASE: Hyperdrive;
  FILES?: R2Bucket;
  WORLD: DurableObjectNamespace;
}

// A Worker may not share a connection between requests, but the app (and its rate limits) should live on.
const current = new AsyncLocalStorage<{ db: Db; env: Env }>();
const db: Db = {
  query: (sql, params) => current.getStore()!.db.query(sql, params),
  script: (sql) => current.getStore()!.db.script(sql),
  transaction: (run) => current.getStore()!.db.transaction(run),
  close: async () => {}
};
const files = (): R2Bucket => current.getStore()!.env.FILES!;
const blobs: Blobs = {
  external: true,
  put: async (key, data) => void (await files().put(key, data)),
  get: async (key) => { const found = await files().get(key); return found ? new Uint8Array(await found.arrayBuffer()) : null; },
  remove: (key) => files().delete(key)
};

const origins = (env: Env): string[] => env.ALLOWED_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean);
let app: ReturnType<typeof createApp> | null = null;

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    if (new URL(request.url).pathname === '/v1/live') {
      if (request.headers.get('Upgrade') !== 'websocket') return new Response('This address is for WebSockets.', { status: 426 });
      if (!origins(env).includes(request.headers.get('Origin') ?? '')) return new Response('This site may not connect.', { status: 403 });
      return env.WORLD.get(env.WORLD.idFromName('world')).fetch(request);
    }
    app ??= createApp({ db, blobs: env.FILES ? blobs : undefined, allowedOrigins: origins(env), clientIp: (c) => c.req.header('CF-Connecting-IP') ?? 'unknown' });
    const connection = await connectPostgres(env.DATABASE.connectionString);
    try {
      return await current.run({ db: connection, env }, () => app!.fetch(request, env, ctx));
    } finally {
      ctx.waitUntil(connection.close());
    }
  }
} satisfies ExportedHandler<Env>;

/** Every connected player lives in this one object, so anyone can be matched with anyone. */
export class World {
  private readonly rooms = new Rooms();
  private readonly connections = new Set<WebSocket>();
  private timer: ReturnType<typeof setInterval> | null = null;
  constructor(_state: DurableObjectState, private readonly env: Env) {}

  async fetch(): Promise<Response> {
    if (this.connections.size >= LIVE_CONNECTIONS) return new Response('The shared world is full.', { status: 503 });
    const { 0: client, 1: server } = new WebSocketPair();
    server.accept();
    this.connections.add(server);
    const link = { send: (text: string) => { if (server.readyState === WebSocket.OPEN) server.send(text); }, close: (code: number, reason: string) => server.close(code, reason) };
    let joined = false;
    let greeted = false;
    const hello = setTimeout(() => server.close(1008, 'Greeting timed out'), LIVE_HELLO_TIMEOUT_MS);
    const utf8 = new TextEncoder();
    server.addEventListener('message', async ({ data }) => {
      if (typeof data !== 'string') return server.close(1003, 'Text messages only');
      if (data.length > LIVE_MESSAGE_BYTES || utf8.encode(data).length > LIVE_MESSAGE_BYTES) return server.close(1009, 'Message too large');
      if (joined) return this.rooms.message(link, data);
      if (greeted) return;
      greeted = true;
      const name = await this.accountName(data).catch(() => undefined);
      if (server.readyState !== WebSocket.OPEN) return;
      clearTimeout(hello);
      this.rooms.join(link, name);
      joined = true;
      this.timer ??= setInterval(() => this.rooms.tick(), TICK_MS);
    });
    const gone = (): void => {
      clearTimeout(hello);
      this.connections.delete(server);
      this.rooms.leave(link);
      // Without a timer the object can sleep, and costs nothing.
      if (this.rooms.size === 0 && this.timer) { clearInterval(this.timer); this.timer = null; }
    };
    server.addEventListener('close', gone);
    server.addEventListener('error', gone);
    return new Response(null, { status: 101, webSocket: client });
  }

  private async accountName(first: string): Promise<string | undefined> {
    if (!first.includes('token')) return undefined;
    const connection = await connectPostgres(this.env.DATABASE.connectionString);
    try { return await nameOf(connection, first); } catch { return undefined; } finally { await connection.close(); }
  }
}
