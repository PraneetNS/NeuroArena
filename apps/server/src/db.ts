/**
 * One small query function over either a PostgreSQL server (Supabase, Neon or your own) or, when
 * DATABASE_URL is not set, PGlite: PostgreSQL compiled to WebAssembly, for development and tests.
 */
import { readFile, readdir } from 'node:fs/promises';

import type { Db, DbTransaction, Row } from './postgres.js';

export type { Db, Row } from './postgres.js';
export { connectPostgres } from './postgres.js';

/** `folder` keeps the data between runs; without it everything lives in memory. */
export async function openPglite(folder?: string): Promise<Db & { raw: unknown }> {
  const { PGlite } = await import('@electric-sql/pglite');
  const { vector } = await import('@electric-sql/pglite-pgvector');
  const pg = await PGlite.create({ dataDir: folder, extensions: { vector } });
  return {
    raw: pg, // for tests that put it behind a socket
    query: async (text, params = []) => (await pg.query<Row>(text, params as any[])).rows,
    script: async (text) => { await pg.transaction(async (tx) => { await tx.exec(text); }); },
    transaction: async <T>(run: (tx: DbTransaction) => Promise<T>) => pg.transaction((tx) => run({
      query: async (text, params = []) => (await tx.query<Row>(text, params as any[])).rows,
      script: async (text) => { await tx.exec(text); }
    })),
    close: () => pg.close()
  };
}

/** Applies each file in migrations/ once, in order. Two servers starting together take turns. */
export async function migrate(db: Db): Promise<string[]> {
  const folder = new URL('../migrations/', import.meta.url);
  const files = await Promise.all((await readdir(folder)).filter((f) => /^[\w-]+\.sql$/.test(f)).sort()
    .map(async (name) => ({ name, sql: await readFile(new URL(name, folder), 'utf8') })));
  return db.transaction(async (tx) => {
    await tx.query('select pg_advisory_xact_lock(2106672421)');
    await tx.query('create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())');
    const applied: string[] = [];
    for (const { name, sql } of files) {
      if ((await tx.query('select 1 from schema_migrations where name = $1', [name])).length > 0) continue;
      await tx.script(sql);
      await tx.query('insert into schema_migrations (name) values ($1)', [name]);
      applied.push(name);
    }
    return applied;
  });
}
