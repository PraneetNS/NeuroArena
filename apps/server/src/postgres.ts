/** The PostgreSQL connection. Its own file, because Cloudflare has no file system for the rest of db.ts. */
export type Row = Record<string, any>;
export interface DbTransaction {
  query(sql: string, params?: unknown[]): Promise<Row[]>;
  script(sql: string): Promise<void>;
}
export interface Db extends DbTransaction {
  transaction<T>(run: (tx: DbTransaction) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export async function connectPostgres(url: string): Promise<Db> {
  const { default: postgres } = await import('postgres');
  // Connection poolers (Supabase, Neon) hand each query to a different session, so no prepared statements.
  const sql = postgres(url, { prepare: false, max: 10, onnotice: () => {} });
  return {
    query: async (text, params = []) => [...(await sql.unsafe(text, params as any[]))],
    script: async (text) => { await sql.begin((tx: any) => tx.unsafe(text)); },
    transaction: async <T>(run: (tx: DbTransaction) => Promise<T>) => sql.begin(async (tx: any) => run({
      query: async (text, params = []) => [...(await tx.unsafe(text, params))],
      script: async (text) => { await tx.unsafe(text); }
    })) as Promise<T>,
    close: () => sql.end({ timeout: 5 })
  };
}
