# NeuroArena online service

Optional. The game is complete without it. It keeps accounts, one save per player and rankings; it never trains or runs a model.

Hono on Node.js, with PostgreSQL. Without `DATABASE_URL` it uses PGlite, PostgreSQL compiled to WebAssembly, so nothing needs installing for development.

```bash
pnpm dev:server      # http://localhost:8787, data in apps/server/.data
pnpm dev:game        # the development build of the game looks for it there
```

## Settings

| Variable | Meaning |
| --- | --- |
| `DATABASE_URL` | PostgreSQL address from Supabase, Neon or your own server. Required when `NODE_ENV=production`. |
| `DATABASE_URL_UNPOOLED` | Optional direct PostgreSQL address for migrations. Use the same database and branch as `DATABASE_URL`. |
| `ALLOWED_ORIGINS` | Sites that may call the service, separated by commas. Default `http://localhost:3000`. |
| `PORT` | Default `8787`. |
| `TRUST_PROXY` | Set to `1` behind a host's proxy (Fly, Render, Cloud Run), so rate limits count players, not the proxy. Leave it out otherwise: the header can be forged. |
| `S3_ENDPOINT`, `S3_BUCKET`, `S3_KEY_ID`, `S3_SECRET`, `S3_REGION` | Object storage for adapters: AWS S3, or Cloudflare R2 with region `auto`. Without them adapters are kept in the database. |
| `PGLITE_DIR` | Where development data is kept. |

Migrations in `migrations/` run when the service starts. Rate limits are kept in memory per instance.

For Neon, run `neon deploy` from the linked project root to refresh the environment file. Run `npm run start:server:neon` from that root to load `.env` or `.env.local`. The server uses Neon's pooled URL for requests and the direct URL for migrations.

## Deploy

1. Create a database at Supabase or Neon and copy its connection string (the pooled one works).
2. Build and run the container: `docker build -t neuroarena-server apps/server`, with `DATABASE_URL`, `ALLOWED_ORIGINS` and `TRUST_PROXY=1` set at the host.
3. Build the game with the service's address: `VITE_ONLINE_URL=https://api.example.com pnpm build`. Without it, the game has no online features.

## Interface

Every answer is JSON; errors are `{ "error": "a sentence" }`. Requests marked with a key need `Authorization: Bearer <recovery code>`.

| Request | What it does |
| --- | --- |
| `GET /health` | Checks the database |
| `POST /v1/players` `{name}` | New account. The only time the recovery code is sent; the database keeps its SHA-256. |
| `GET`, `PATCH`, `DELETE /v1/me` 🔑 | Read, rename, or delete the account with everything it owns |
| `GET`, `PUT /v1/progress` 🔑 | The save, gzipped, up to 6 MB. `If-Match` names the revision being replaced; 409 means another computer saved first. |
| `GET /v1/weights`, `GET`, `PUT`, `DELETE /v1/weights/:kind/:id` 🔑 | Adapters (`adapter`) and habits (`habits`), up to 5 MB and 20 files |
| `POST`, `DELETE /v1/memories` 🔑, `POST /v1/memories/search` 🔑 | Memories that no longer fit the browser, found by meaning with pgvector |
| `WS /v1/live` | The shared world: positions ten times a second, and matchmaking for duels |
| `POST /v1/evaluations` 🔑 | A model's bits per character on three unseen texts |
| `POST /v1/scores` 🔑 `{game, score}` | A high score (`purified` or `ghosts`); it only rises |
| `GET /v1/rankings/models?board=&class=` | Best model per player: `overall`, `plays`, `python`, `wiki`; `spark` (up to 100k weights), `scout` (500k), `open` |
| `GET /v1/rankings/scores?game=` | High scores |

The database needs the `vector` extension, which Supabase and Neon offer. The shared world lives in memory: run one instance, or use [apps/edge](../edge/README.md).

Browsers measure their own models, so a determined player can send invented figures. The service refuses only impossible ones.
