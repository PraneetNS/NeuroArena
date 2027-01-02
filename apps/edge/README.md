# The online service on Cloudflare

The same code as [apps/server](../server/README.md), with Hyperdrive in front of PostgreSQL and one Durable Object for the shared world. PostgreSQL stores adapter files by default.

## Redeploy production

Run these steps from the repository root on the revision you intend to deploy. Install dependencies with `pnpm install --frozen-lockfile` and run `pnpm test:edge`.

### 1. Verify Neon and apply migrations

Sign in with the [Neon CLI](https://neon.com/docs/reference/neon-cli). On a new checkout, run `neon link` and select the NeuroArena project and its `production` branch. Check the selection with `neon status`. Refresh the connection strings with `neon env pull --services postgres`. Neon writes them to the ignored `.env` or `.env.local` file. Use the direct connection for migrations and verify that it targets the same database and branch as Hyperdrive.

For changes that need a migration, rehearse on a Neon child branch first. Follow the migration 003 upgrade procedure below if upgrading from a version that predates it.

```sh
node --env-file-if-exists=.env --env-file-if-exists=.env.local --import tsx apps/server/src/migrate.ts
```

On an up-to-date database, the command prints `Nothing to do.`

### 2. Deploy the Worker

In Cloudflare, reuse the existing `neuroarena` Hyperdrive configuration. For a first deployment, follow the [Neon connection guide](https://developers.cloudflare.com/hyperdrive/examples/connect-to-postgres/postgres-database-providers/neon/) and enter the direct Neon connection details in the Cloudflare dashboard. Disable [Hyperdrive query caching](https://developers.cloudflare.com/hyperdrive/concepts/query-caching/) so account and save reads immediately reflect writes.

Copy `apps/edge/wrangler.production.example.toml` to `apps/edge/wrangler.production.toml` and fill in the Cloudflare account and Hyperdrive IDs. The local file is ignored by Git. The database password belongs in Hyperdrive. Keep API tokens and connection strings in local ignored files, the provider dashboards, or your deployment secret store.

```sh
pnpm --filter @na/edge exec wrangler whoami
pnpm --filter @na/edge exec wrangler deploy --config wrangler.production.toml --dry-run
pnpm --filter @na/edge exec wrangler deploy --config wrangler.production.toml
```

Confirm the dry run lists the production `DATABASE` and `WORLD` bindings. After deployment, check `https://neuroarena.savantpraneet.workers.dev/health` for `200` and `{"ok":true}`.

### 3. Redeploy the game when the API URL changes

In the Vercel `neuro-arena` project, set the Production variable `VITE_ONLINE_URL` to `https://neuroarena.savantpraneet.workers.dev`. This is a public build-time setting. Create a new production deployment or redeploy the current source build so Vite picks up the value. A Worker-only release at the same URL can keep the current frontend deployment.

The [Production browser smoke workflow](../../.github/workflows/production-browser-smoke.yml) runs after Vercel promotes a deployment of this project to production. It saves from [neuroarena.in](https://neuroarena.in), restores the same data after recovery-code sign-in in a fresh Chrome context, and deletes its disposable account. Find the result in GitHub Actions. To test the current live release on demand, run the workflow from `main` or run `node tests/production-smoke.mjs` locally with Chrome installed.

For an installation with adapters in R2, include its existing `[[r2_buckets]]` binding named `FILES` in the Wrangler config so the Worker can continue to serve those files.

## Upgrade an existing Worker through migration 003

Run the upgrade from the repository root using the revision you plan to deploy.

1. Install the pinned dependencies with `pnpm install --frozen-lockfile` and run `pnpm test:edge` against the local runtime.
2. Pause writes to the production online service during the database and Worker upgrade. The migration backfills the object inventory from the existing weight rows, so old code must finish writing before the backfill runs. If a Node service shares the database, drain its old version too.
3. Follow the migration command above using a database role that can apply schema changes. Check that it reports `003_weight_objects.sql` as applied or that the migration is already listed in `schema_migrations`.
4. Deploy with the production Wrangler configuration above, then resume writes. Check `/health`, open an existing adapter, and verify upload and deletion with a disposable account.

[`003_weight_objects.sql`](../server/migrations/003_weight_objects.sql) adds the account deletion state and records the R2 keys already referenced by PostgreSQL. Existing files keep their keys. The Node service applies migrations on startup. The Worker needs the separate migration command above because its deploy does not run the PostgreSQL migrations.

`pnpm test:edge` runs it in Cloudflare's local runtime against a built-in database. Rate limits count per Cloudflare location. The Durable Object runs, and is billed, while anyone is in the shared world.
