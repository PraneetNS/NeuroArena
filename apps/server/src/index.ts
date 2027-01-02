/** Starts the service on Node.js. Settings are environment variables; see README.md. */
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { getConnInfo } from '@hono/node-server/conninfo';
import { createApp } from './app.js';
import { s3Blobs } from './blobs.js';
import { attachLive } from './live.js';
import type { Server } from 'node:http';
import { connectPostgres, migrate, openPglite } from './db.js';

const { DATABASE_URL, DATABASE_URL_UNPOOLED, PORT = '8787', ALLOWED_ORIGINS = 'http://localhost:3000', TRUST_PROXY, NODE_ENV, PGLITE_DIR, S3_ENDPOINT, S3_BUCKET, S3_KEY_ID, S3_SECRET, S3_REGION } = process.env;
if (!DATABASE_URL && (NODE_ENV === 'production' || process.argv.includes('--require-postgres'))) {
  throw new Error('DATABASE_URL is not set.');
}

const db = DATABASE_URL ? await connectPostgres(DATABASE_URL) : await openPglite(PGLITE_DIR ?? fileURLToPath(new URL('../.data', import.meta.url)));
const migrationDb = DATABASE_URL && DATABASE_URL_UNPOOLED && DATABASE_URL_UNPOOLED !== DATABASE_URL
  ? await connectPostgres(DATABASE_URL_UNPOOLED)
  : db;
try {
  const applied = await migrate(migrationDb);
  if (applied.length > 0) console.log(`Applied ${applied.join(', ')}`);
} finally {
  if (migrationDb !== db) await migrationDb.close();
}

const allowedOrigins = ALLOWED_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean);
const app = createApp({
  db,
  allowedOrigins,
  blobs: S3_ENDPOINT && S3_BUCKET && S3_KEY_ID && S3_SECRET ? await s3Blobs({ endpoint: S3_ENDPOINT, bucket: S3_BUCKET, keyId: S3_KEY_ID, secret: S3_SECRET, region: S3_REGION }) : undefined,
  // Behind a proxy every request comes from the proxy; its last X-Forwarded-For entry is the caller. Without one, that header can be forged.
  clientIp: (c) => (TRUST_PROXY === '1' ? c.req.header('X-Forwarded-For')?.split(',').at(-1)?.trim() : undefined) ?? getConnInfo(c).remote.address ?? 'unknown'
});
const server = serve({ fetch: app.fetch, port: Number(PORT) }, ({ port }) => console.log(`NeuroArena online service on http://localhost:${port} (${DATABASE_URL ? 'PostgreSQL' : 'PGlite, for development'})`));
const live = attachLive(server as Server, { db, allowedOrigins });

for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => { live.close(); server.close(() => void db.close().then(() => process.exit(0))); });
