# The online service on Cloudflare

The same code as [apps/server](../server/README.md), connected to Cloudflare's parts: R2 for adapters, Hyperdrive in front of PostgreSQL, and one Durable Object for the shared world.

1. Create a PostgreSQL database (Supabase or Neon) and apply the migrations: `DATABASE_URL=postgres://… pnpm --filter @na/server migrate`
2. `wrangler hyperdrive create neuroarena --connection-string="postgres://…"` and put its id into `wrangler.toml`
3. `wrangler r2 bucket create neuroarena-adapters`
4. Set `ALLOWED_ORIGINS` in `wrangler.toml` to the address of your game
5. `pnpm --filter @na/edge deploy`, then build the game with `VITE_ONLINE_URL` set to the Worker's address

`pnpm test:edge` runs it in Cloudflare's local runtime against a built-in database. Rate limits count per Cloudflare location. The Durable Object runs, and is billed, while anyone is in the shared world.
