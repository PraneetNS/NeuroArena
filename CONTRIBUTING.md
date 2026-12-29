# Contributing to NeuroArena

Thanks for your interest in contributing to NeuroArena! Every part of the game—the 3D world, tokenizers, n-gram baselines, GPT trainer, and UI—runs directly in the browser as a pnpm TypeScript monorepo.

## Code License

By submitting a pull request, you agree that your contribution will be licensed under the project's [MIT License](LICENSE). Any third-party assets you add must be CC0, MIT, Apache-2.0, or similarly permissive and recorded in [LICENSES.md](LICENSES.md).

---

## Prerequisites

- **Node.js** >= 22.15 (CI runs Node 24)
- **pnpm** 12.16.1 (or compatible workspace version)
- **Chrome** or **Edge** (recommended for WebGPU and end-to-end tests; other browsers fall back to WebGL 2 + CPU/WASM training)

## Local Setup

```bash
git clone https://github.com/PraneetNS/NeuroArena.git
cd NeuroArena
pnpm install
pnpm dev:game        # Starts the game at http://localhost:3000
```

Optional services and tools:

```bash
pnpm dev:server      # Starts the optional online save & rankings server
pnpm dev:bench       # Starts developer benchmarks & the character viewer
pnpm build:wasm      # Rebuilds the CPU/WASM SIMD128 training kernel
```

### Windows Path Casing Note

Git tracks the workspace directory in lowercase (`packages/`), and Linux CI is case-sensitive. Always import and commit files under lowercase `packages/` paths rather than `Packages/`.

---

## Repository Structure

```text
apps/game          Main 3D game: title screen, world, HUD, map, Service Worker
apps/server        Optional online service (Hono + PostgreSQL)
apps/edge          Cloudflare Workers edition of the online service (R2 + Durable Objects)
apps/bench         Developer tools: benchmarks, low-end harness, character viewer
packages/engine    Three.js rendering (WebGPU + WebGL 2 fallback): terrain, sky, characters, Camp
packages/ml-core   BPE tokenizer, TinyGPT in WGSL & WASM SIMD128, n-grams, checkpoints
packages/game-core Pages, regions, Lens, vault, tutorial, quests, Codex data
packages/ui        Workbench, Oracle, Loom, Observatory, Codex, Vault, Lab, HUD
tests              Unit tests and Playwright/Chrome end-to-end playthroughs
```

---

## Running Checks & Tests

CI (`.github/workflows/web-ci.yml`) runs `pnpm typecheck`, `pnpm test`, and `pnpm build` on every pull request. Run them locally before pushing:

```bash
pnpm typecheck       # TypeScript check across all workspace packages
pnpm test            # Unit tests (~6 s): terrain, light, models, training, Lab, quests, server
pnpm build           # Production build into apps/game/dist + Brotli/Gzip precompression
```

Additional checks depending on what you changed:

```bash
pnpm lint            # ESLint check
pnpm format          # Prettier format check
pnpm test:e2e        # Headed Chrome playthrough from empty profile to trained model (requires build)
pnpm test:e2e --cpu  # Same playthrough using the CPU/WASM training backend
pnpm test:edge       # Cloudflare Workers local runtime tests
pnpm verify          # Reproduces key ML measurements and hashes
pnpm results         # Recomputes and validates the provenance ledger
```

> Tip: `pnpm test:e2e` also supports focused flags such as `--sprint`, `--mines`, `--online`, `--teach`, `--mind`, `--brokengpu`, `--duel`, and `--perf` (with `--igpu`, `--lowend`, or `--software`).

---

## Opening a Pull Request

1. **Find or open an issue** — especially if the change affects ML gates, rendering budgets, or save schemas. Issues marked [`good first issue`](https://github.com/PraneetNS/NeuroArena/labels/good%20first%20issue) are great starting points.
2. **Create a branch** from `main`:
   ```bash
   git checkout -b feat/short-description
   ```
3. **Keep changes focused** — prefer small, logical commits with descriptive messages (`feat(...)`, `fix(...)`, `perf(...)`, `docs(...)`).
4. **Respect core project constraints**:
   - Do not fabricate, hand-edit, or hardcode benchmark/training numbers—measured outputs come from real runs and raw logs.
   - Keep rendering additions within the existing per-tier draw-call and triangle budgets (`pnpm test:e2e --perf`).
   - Do not weaken WebGPU training gates when adjusting CPU Compatibility Mode.
5. **Verify locally** with `pnpm typecheck`, `pnpm test`, and `pnpm build`.
6. **Push and open a PR** against `main`. Include:
   - What changed and why
   - How you verified it (commands run, browser/GPU used if visual or perf-related)
   - Screenshots for UI, shader, or character changes
