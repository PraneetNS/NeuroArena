/**
 * The optional online service: accounts without passwords, one cloud save per player, and rankings.
 * It never trains or runs a model. Browsers do that and send the result, so rankings are honest
 * only as far as players are; the server refuses impossible figures, nothing more.
 */
import { Hono } from 'hono';
import type { Context, MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { HTTPException } from 'hono/http-exception';
import { secureHeaders } from 'hono/secure-headers';
import type { Db, DbTransaction, Row } from './postgres.js';
import { BadRequest, GAMES, MAX_WEIGHTS, cleanEvaluation, cleanMemories, cleanName, cleanScore, cleanVector, cleanWeightsPath, looksLikeWeights } from './validate.js';
import { blobKey, inDatabase, removeAllBlobs } from './blobs.js';
import type { Blobs } from './blobs.js';

export interface AppOptions {
  db: Db;
  /** Sites whose pages may call the service. */
  allowedOrigins: string[];
  /** Who is calling, for rate limits. */
  clientIp?: (c: Context) => string;
  now?: () => number;
  /** Object storage for adapters. Left out, they live in the database. */
  blobs?: Blobs;
}

type Env = { Variables: { player: Row } };

export const MAX_SAVE_BYTES = 6 * 1024 * 1024;
/** Weight classes, so a small model is not measured only against large ones. */
export const CLASSES = { spark: 100_000, scout: 500_000, open: 10_000_000 } as const;
/** Column names never come from the request itself. */
const BOARDS = { overall: 'overall', plays: 'plays', python: 'python', wiki: 'wiki' } as const;

/** Looks a name from a request up without reaching inherited properties such as `constructor`. */
const own = <T>(table: Record<string, T>, key: string): T | undefined => (Object.hasOwn(table, key) ? table[key] : undefined);
const hex = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const hashToken = async (token: string): Promise<string> => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))));

/** The account name behind a first WebSocket message such as {"token":"…"}, if there is one. */
export async function nameOf(db: Db, first: string): Promise<string | undefined> {
  const token = JSON.parse(first)?.token;
  if (typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token)) return undefined;
  return (await db.query('select name from players where token_hash = $1 and not deletion_pending', [await hashToken(token)]))[0]?.name;
}

/** Counts per key in fixed windows, in memory: each server instance keeps its own count. */
class RateLimit {
  private readonly hits = new Map<string, { count: number; until: number }>();
  constructor(private readonly most: number, private readonly windowMs: number, private readonly now: () => number) {}
  public check(key: string): void {
    const now = this.now();
    if (this.hits.size > 10_000) for (const [k, h] of this.hits) if (h.until <= now) this.hits.delete(k);
    const hit = this.hits.get(key);
    if (!hit || hit.until <= now) this.hits.set(key, { count: 1, until: now + this.windowMs });
    else if (++hit.count > this.most) throw new HTTPException(429, { message: 'Too many requests. Wait a little and try again.' });
  }
}

export function createApp({ db, allowedOrigins, clientIp = () => 'unknown', now = Date.now, blobs = inDatabase }: AppOptions): Hono<Env> {
  const app = new Hono<Env>();
  const signUps = new RateLimit(10, 60 * 60_000, now);
  const requests = new RateLimit(240, 60_000, now);
  const writes = new RateLimit(40, 60_000, now);

  app.use(secureHeaders({ crossOriginResourcePolicy: 'cross-origin' }));
  app.use(cors({
    origin: (origin) => (allowedOrigins.includes(origin) ? origin : null),
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'], allowHeaders: ['Authorization', 'Content-Type', 'If-Match'], exposeHeaders: ['X-Revision'], maxAge: 86_400
  }));
  app.use('/v1/*', async (c, next) => { requests.check(clientIp(c)); await next(); });
  const small = bodyLimit({ maxSize: 8 * 1024, onError: () => { throw new HTTPException(413, { message: 'That is too much data.' }); } });
  const large = bodyLimit({ maxSize: MAX_SAVE_BYTES, onError: () => { throw new HTTPException(413, { message: 'This save is too large to keep online. Download it as a file instead.' }); } });

  app.onError((err, c) => {
    if (err instanceof BadRequest) return c.json({ error: err.message }, 400);
    if (err instanceof HTTPException) return c.json({ error: err.message }, err.status);
    console.error('[server]', err);
    return c.json({ error: 'Something went wrong on the server.' }, 500);
  });
  app.notFound((c) => c.json({ error: 'There is nothing here.' }, 404));

  const json = async (c: Context): Promise<any> => c.req.json().catch(() => { throw new BadRequest('The request is not valid JSON.'); });

  const lockPlayer = async (tx: DbTransaction, player: string, allowDeleting = false) => {
    const [owner] = await tx.query('select deletion_pending from players where id = $1 for update', [player]);
    if (!owner) throw new HTTPException(401, { message: 'This account is no longer available.' });
    if (owner.deletion_pending && !allowDeleting) throw new HTTPException(409, { message: 'This account is being deleted. Retry account deletion to finish.' });
  };

  const discardUnusedObject = async (player: string, key: string): Promise<void> => {
    try {
      await db.transaction(async (tx) => {
        await lockPlayer(tx, player, true);
        const [live] = await tx.query('select 1 from weights where player_id = $1 and object_key = $2', [player, key]);
        if (live) return;
        await blobs.remove(key);
        await tx.query('delete from weight_objects where player_id = $1 and object_key = $2', [player, key]);
      });
    } catch (err) {
      // The inventory survives transient storage errors. Account deletion will retry these keys.
      if (!(err instanceof HTTPException && err.status === 401)) console.warn('[server] Could not remove an unused weight object:', err);
    }
  };

  const signedIn: MiddlewareHandler<Env> = async (c, next) => {
    const token = /^Bearer ([0-9a-f]{64})$/.exec(c.req.header('Authorization') ?? '')?.[1];
    const [player] = token ? await db.query('select id, name, created_at, deletion_pending from players where token_hash = $1', [await hashToken(token)]) : [];
    if (!player) throw new HTTPException(401, { message: 'This recovery code is not known here.' });
    if (player.deletion_pending && c.req.path !== '/v1/me') throw new HTTPException(409, { message: 'This account is being deleted. Retry account deletion to finish.' });
    if (c.req.method !== 'GET') writes.check(player.id);
    c.set('player', player);
    await next();
  };

  app.get('/health', async (c) => {
    await db.query('select 1');
    return c.json({ ok: true });
  });

  // ------------------------------------------------------------ Accounts

  app.post('/v1/players', small, async (c) => {
    signUps.check(clientIp(c));
    const name = cleanName((await json(c))?.name);
    const token = hex(crypto.getRandomValues(new Uint8Array(32)));
    const [player] = await db.query('insert into players (name, token_hash) values ($1, $2) returning id, name', [name, await hashToken(token)]);
    return c.json({ id: player.id, name: player.name, token }, 201); // the only time the code is ever sent
  });

  app.get('/v1/me', signedIn, async (c) => {
    const { id, name } = c.get('player');
    const [save] = await db.query('select revision, updated_at, octet_length(data) as bytes from progress where player_id = $1', [id]);
    return c.json({ id, name, save: save ? { revision: save.revision, savedAt: save.updated_at, bytes: save.bytes } : null });
  });

  app.patch('/v1/me', small, signedIn, async (c) => {
    const name = cleanName((await json(c))?.name);
    await db.query('update players set name = $1 where id = $2', [name, c.get('player').id]);
    return c.json({ name });
  });

  /** Everything that belongs to the player goes with the account. */
  app.delete('/v1/me', signedIn, async (c) => {
    const player = c.get('player').id;
    await db.query('update players set deletion_pending = true where id = $1', [player]);
    await db.transaction(async (tx) => {
      await lockPlayer(tx, player, true);
      await removeAllBlobs(tx, blobs, player);
      await tx.query('delete from players where id = $1', [player]);
    });
    return c.body(null, 204);
  });

  // ------------------------------------------------------------ Progress

  app.get('/v1/progress', signedIn, async (c) => {
    const [save] = await db.query('select revision, data from progress where player_id = $1', [c.get('player').id]);
    if (!save) throw new HTTPException(404, { message: 'Nothing is saved online yet.' });
    return c.body(new Uint8Array(save.data), 200, { 'Content-Type': 'application/octet-stream', 'X-Revision': String(save.revision), 'Cache-Control': 'no-store' });
  });

  /** `If-Match` names the revision being replaced (0 for the first), so one computer cannot silently overwrite another. */
  app.put('/v1/progress', large, signedIn, async (c) => {
    const base = Number(c.req.header('If-Match'));
    if (!Number.isInteger(base) || base < 0) throw new BadRequest('If-Match must name the revision you are replacing.');
    const data = new Uint8Array(await c.req.arrayBuffer());
    if (data.length < 20 || data[0] !== 0x1f || data[1] !== 0x8b) throw new BadRequest('A save must be gzipped.');
    const [saved] = base === 0
      ? await db.query('insert into progress (player_id, revision, data) values ($1, 1, $2) on conflict do nothing returning revision', [c.get('player').id, data])
      : await db.query('update progress set data = $2, revision = revision + 1, updated_at = now() where player_id = $1 and revision = $3 returning revision', [c.get('player').id, data, base]);
    if (!saved) throw new HTTPException(409, { message: 'A newer save is already online, probably from another computer.' });
    return c.json({ revision: saved.revision });
  });

  // ------------------------------------------------------------ Adapters and habits

  const medium = bodyLimit({ maxSize: MAX_WEIGHTS.bytes, onError: () => { throw new HTTPException(413, { message: 'This file is too large. Only small adapters are kept online.' }); } });

  app.get('/v1/weights', signedIn, async (c) => {
    const rows = await db.query('select kind, id, bytes, updated_at from weights where player_id = $1 order by updated_at desc', [c.get('player').id]);
    return c.json({ rows: rows.map((r) => ({ kind: r.kind, id: r.id, bytes: r.bytes, savedAt: r.updated_at })) });
  });

  app.put('/v1/weights/:kind/:id', medium, signedIn, async (c) => {
    const { kind, id } = cleanWeightsPath(c.req.param());
    const player = c.get('player').id;
    const data = new Uint8Array(await c.req.arrayBuffer());
    if (!looksLikeWeights(kind, data)) throw new BadRequest('This is not a file this game makes.');
    const key = blobs.external ? `${blobKey(player, kind, id)}/${crypto.randomUUID()}` : null;
    if (key) await db.transaction(async (tx) => {
      await lockPlayer(tx, player);
      await tx.query('insert into weight_objects (player_id, object_key) values ($1, $2)', [player, key]);
    });
    let previous: string | null = null;
    try {
      await db.transaction(async (tx) => {
        await lockPlayer(tx, player);
        const [{ others }] = await tx.query('select count(*)::int as others from weights where player_id = $1 and not (kind = $2 and id = $3)', [player, kind, id]);
        if (others >= MAX_WEIGHTS.files) throw new HTTPException(409, { message: `${MAX_WEIGHTS.files} files are kept online at most. Delete an adapter first.` });
        const [existing] = await tx.query('select object_key from weights where player_id = $1 and kind = $2 and id = $3', [player, kind, id]);
        previous = existing?.object_key ?? null;
        if (key) await blobs.put(key, data);
        await tx.query(
          `insert into weights (player_id, kind, id, bytes, data, object_key) values ($1, $2, $3, $4, $5, $6)
           on conflict (player_id, kind, id) do update set bytes = excluded.bytes, data = excluded.data, object_key = excluded.object_key, updated_at = now()`,
          [player, kind, id, data.length, key ? null : data, key]
        );
      });
    } catch (err) {
      if (key) await discardUnusedObject(player, key);
      throw err;
    }
    if (previous && blobs.external) await discardUnusedObject(player, previous);
    return c.json({ ok: true });
  });

  app.get('/v1/weights/:kind/:id', signedIn, async (c) => {
    const { kind, id } = cleanWeightsPath(c.req.param());
    const player = c.get('player').id;
    const data = await db.transaction(async (tx) => {
      await lockPlayer(tx, player);
      const [row] = await tx.query('select data, object_key from weights where player_id = $1 and kind = $2 and id = $3', [player, kind, id]);
      return row && (row.object_key ? await blobs.get(row.object_key) : new Uint8Array(row.data));
    });
    if (!data) throw new HTTPException(404, { message: 'This file is not online.' });
    return c.body(data as Uint8Array<ArrayBuffer>, 200, { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' });
  });

  app.delete('/v1/weights/:kind/:id', signedIn, async (c) => {
    const { kind, id } = cleanWeightsPath(c.req.param());
    const player = c.get('player').id;
    await db.transaction(async (tx) => {
      await lockPlayer(tx, player);
      const [row] = await tx.query('delete from weights where player_id = $1 and kind = $2 and id = $3 returning object_key', [player, kind, id]);
      if (row?.object_key) {
        if (!blobs.external) throw new Error('Object storage is required to remove this file.');
        await blobs.remove(row.object_key);
        await tx.query('delete from weight_objects where player_id = $1 and object_key = $2', [player, row.object_key]);
      }
    });
    return c.body(null, 204);
  });

  // ------------------------------------------------------------ Long-term memories

  app.post('/v1/memories', bodyLimit({ maxSize: 512 * 1024 }), signedIn, async (c) => {
    const memories = cleanMemories(await json(c));
    const player = c.get('player').id;
    await db.query(
      `insert into memories (player_id, id, text, happened_at, meaning)
       select $1, m.id, m.text, to_timestamp(m.at / 1000.0), m.vector::vector
       from jsonb_to_recordset($2::text::jsonb) as m(id uuid, text text, at double precision, vector text)
       on conflict do nothing`,
      [player, JSON.stringify(memories.map((m) => ({ ...m, vector: `[${m.vector.join(',')}]` })))]
    );
    // The newest 5,000 stay.
    await db.query('delete from memories where player_id = $1 and id in (select id from memories where player_id = $1 order by happened_at desc offset 5000)', [player]);
    return c.json({ ok: true }, 201);
  });

  /** Exact search over one player's memories: at most 5,000 rows, which needs no approximate index. */
  app.post('/v1/memories/search', small, signedIn, async (c) => {
    const vector = `[${cleanVector((await json(c))?.vector).join(',')}]`;
    const rows = await db.query('select text, 1 - (meaning <=> $2::text::vector) as fit from memories where player_id = $1 order by meaning <=> $2::text::vector limit 3', [c.get('player').id, vector]);
    return c.json({ rows: rows.filter((r) => Number(r.fit) >= 0.25).map((r) => ({ text: r.text, fit: Number(Number(r.fit).toFixed(3)) })) });
  });

  app.delete('/v1/memories', signedIn, async (c) => {
    await db.query('delete from memories where player_id = $1', [c.get('player').id]);
    return c.body(null, 204);
  });

  // ------------------------------------------------------------ Benchmarks and high scores

  app.post('/v1/evaluations', small, signedIn, async (c) => {
    const e = cleanEvaluation(await json(c));
    await db.query(
      `insert into evaluations (player_id, model_id, model_name, params, train_tokens, backend, plays, python, wiki) values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       on conflict (player_id, model_id) do update set model_name = excluded.model_name, params = excluded.params, train_tokens = excluded.train_tokens,
         backend = excluded.backend, plays = excluded.plays, python = excluded.python, wiki = excluded.wiki`,
      [c.get('player').id, e.modelId, e.modelName, e.params, e.trainTokens, e.backend, e.plays, e.python, e.wiki]
    );
    return c.json({ ok: true }, 201);
  });

  app.post('/v1/scores', small, signedIn, async (c) => {
    const { game, score } = cleanScore(await json(c));
    const [row] = await db.query(
      `insert into high_scores (player_id, game, score) values ($1, $2, $3)
       on conflict (player_id, game) do update set score = greatest(high_scores.score, excluded.score),
         updated_at = case when excluded.score > high_scores.score then now() else high_scores.updated_at end
       returning score`,
      [c.get('player').id, game, score]
    );
    return c.json({ best: row.score });
  });

  /** Each player's best model on one text and in one weight class, best first. */
  app.get('/v1/rankings/models', async (c) => {
    const board = own(BOARDS, c.req.query('board') ?? 'overall');
    const most = own(CLASSES, c.req.query('class') ?? 'open');
    if (!board || !most) throw new BadRequest('Unknown board or class.');
    const rows = await db.query(
      `select p.name as player, b.model_name, b.params, b.train_tokens, b.score from (
         select distinct on (player_id) player_id, model_name, params, train_tokens, ${board} as score, created_at
         from evaluations where params <= $1 order by player_id, ${board}, created_at
       ) b join players p on p.id = b.player_id order by b.score, b.created_at limit 50`,
      [most]
    );
    return c.json({ rows: rows.map((r) => ({ player: r.player, model: r.model_name, params: r.params, trainTokens: r.train_tokens, bits: Number(Number(r.score).toFixed(3)) })) });
  });

  app.get('/v1/rankings/scores', async (c) => {
    const game = c.req.query('game');
    if (!GAMES.includes(game as (typeof GAMES)[number])) throw new BadRequest('Unknown game.');
    const rows = await db.query('select p.name as player, s.score from high_scores s join players p on p.id = s.player_id where s.game = $1 and s.score > 0 order by s.score desc, s.updated_at limit 50', [game]);
    return c.json({ rows });
  });

  return app;
}
