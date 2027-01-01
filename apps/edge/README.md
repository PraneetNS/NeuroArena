# The online service on Cloudflare

The same code as [apps/server](../server/README.md), connected to Cloudflare's parts: R2 for adapters, Hyperdrive in front of PostgreSQL, and one Durable Object for the shared world.

1. Create a PostgreSQL database (Supabase or Neon) and apply the migrations: `DATABASE_URL=postgres://… pnpm --filter @na/server migrate`
2. `wrangler hyperdrive create neuroarena --connection-string="postgres://…"` and put its id into `wrangler.toml`
3. `wrangler r2 bucket create neuroarena-adapters`
4. Set `ALLOWED_ORIGINS` in `wrangler.toml` to the address of your game
5. `pnpm --filter @na/edge deploy`, then build the game with `VITE_ONLINE_URL` set to the Worker's address

## Upgrade an existing Worker through migration 003

Run the upgrade from the repository root using the revision you plan to deploy.

1. Install the pinned dependencies with `pnpm install --frozen-lockfile` and run `pnpm test:edge` against the local runtime.
2. Pause writes to the production online service during the database and Worker upgrade. The migration backfills the object inventory from the existing weight rows, so old code must finish writing before the backfill runs. If a Node service shares the database, drain its old version too.
3. Set `DATABASE_URL` for your shell or deployment job to the PostgreSQL database behind the production `DATABASE` Hyperdrive binding. Use a database role that can apply the schema changes. Run `pnpm --filter @na/server migrate` before deploying the Worker. Check that it reports `003_weight_objects.sql` as applied or that the migration is already listed in `schema_migrations`.
4. Deploy with `pnpm --filter @na/edge deploy`, then resume writes. Check `/health`, open an existing adapter, and verify upload and deletion with a disposable account.

[`003_weight_objects.sql`](../server/migrations/003_weight_objects.sql) adds the account deletion state and records the R2 keys already referenced by PostgreSQL. Existing files keep their keys. The Node service applies migrations on startup. The Worker needs the separate migration command above because its deploy does not run the PostgreSQL migrations.

`pnpm test:edge` runs it in Cloudflare's local runtime against a built-in database. Rate limits count per Cloudflare location. The Durable Object runs, and is billed, while anyone is in the shared world.
