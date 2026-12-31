# Contributing to NeuroArena

Welcome! NeuroArena is a 3D browser game in which players collect text and train their own small language model. All of it, from the world to the training, is TypeScript and runs in the browser. You do not need to know machine learning or 3D graphics to help: there is work in the interface, documentation, tests and accessibility too.

**New to open source?** Follow the five steps below and ask when you get stuck. No question is too small.

## Five steps to your first contribution

1. **Pick an issue** that nobody is assigned to. Start with [`level 1`](https://github.com/PraneetNS/NeuroArena/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22level%201%22%20no%3Aassignee).
2. **Ask for it.** Comment on the issue with a sentence or two on how you would do it. Wait until a maintainer assigns you.
3. **Fork and run the game** ([setup](#local-setup)). Create a branch such as `fix/codex-search`.
4. **Make the change**, and run the [checks](#running-checks--tests).
5. **Open a pull request** and fill in the template. Write `Closes #12`, with your issue's number, in the description.

### Rules that keep this fair

- **One issue at a time per person.** Finish or release it before you ask for the next.
- **Please wait to be assigned.** We may close pull requests for issues that belong to someone else, or that nobody agreed on.
- **Five days without a draft pull request or an update** and the issue goes back to the pool. Life happens: a short comment is enough to keep it.
- **One pull request does one thing.** Leave out unrelated clean-ups and reformatting.
- Found something that has no issue? [Suggest it](https://github.com/PraneetNS/NeuroArena/issues/new/choose) first.

## Winter of Code Social

- Register at [woc.codesocial.tech](https://woc.codesocial.tech). Contributions of people who are not registered do not count.
- Talk to us in the NeuroArena forum under **#find-a-project** on the [Code Social Discord server](https://discord.gg/YnpzWStDVz), rather than in private messages, so that everyone can learn from the answers.
- Only merged pull requests earn points. A maintainer adds the labels before merging; you cannot add them yourself.

| Label | Meaning | Points |
| --- | --- | ---: |
| `level 1` | Small or beginner-friendly | 2 |
| `level 2` | Needs more code or understanding | 5 |
| `level 3` | Complex or substantial | 11 |

The level on an issue is an estimate. Maintainers and mentors decide the final one from the finished work, and it cannot change after the merge.

## AI tools

You may use AI tools here, with four rules:

1. **Say so.** Name the tool and what it did in your pull request.
2. **Understand it.** You must be able to explain every line. We may ask, and we close pull requests nobody can explain.
3. **Test it yourself.** Run the checks, and play the part you changed.
4. **Speak for yourself.** Do not paste AI answers into reviews and discussions as if they were your own.

Never submit measurements, screenshots or test results that an AI made up. Hiding the use of AI, or sending work you clearly have not read, breaks these rules and can be reported to Team Code Social.

## Code License

By submitting a pull request, you agree that your contribution will be licensed under the project's [MIT License](LICENSE). Any third-party assets you add must be CC0, MIT, Apache-2.0, or similarly permissive and recorded in [LICENSES.md](LICENSES.md).

---

## Prerequisites

- **Node.js** >= 22.15 (CI runs Node 24)
- **pnpm** 12.16.1 (or compatible workspace version)
- **Chrome** or **Edge** (recommended for WebGPU and end-to-end tests; other browsers fall back to WebGL 2 + CPU/WASM training)

## Local Setup

```bash
# Press "Fork" on GitHub first, then clone your own copy
git clone https://github.com/YOUR-USERNAME/NeuroArena.git
cd NeuroArena
npm install --global pnpm@12.16.1
pnpm install
pnpm dev:game        # Starts the game at http://localhost:3000
```

Then change something, save, and the browser updates by itself. If `pnpm install` fails, check `node --version` first: it must be 22.15 or newer.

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
tests              Unit tests and end-to-end playthroughs in Chrome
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

## Opening a pull request

- Branch from `main`. Use short messages such as `feat: ...`, `fix: ...`, `docs: ...`.
- Include screenshots for anything visible, before and after.
- If GitHub says the checks are waiting for approval, a maintainer has to start them for new contributors. You do not need to do anything.
- We try to answer within two days. If a week passes, a friendly reminder on the pull request is welcome.
- If we ask for changes, push to the same branch. Being asked for changes is normal, not a rejection.

## Conventions

- **Interface:** use the tokens and components in [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md). A test fails when new font sizes, corners or shadows bypass them.
- **Colour has meaning** (cyan is tokens, purple is weights, green is low loss) and is never the only sign: see [docs/ART_BIBLE.md](docs/ART_BIBLE.md).
- **Words in the game** are short and plain. A player who has never heard of machine learning should understand them.
- **Numbers are real.** Never write a benchmark or training result by hand; it comes from a run, with the command that made it.
- **Speed matters.** Keep to the draw-call and triangle budgets of each quality level (`pnpm test:e2e --perf`), and animate only `transform` and `opacity`.
- **Tests:** add one when you fix a bug or change logic. They live in `tests/` and use Node's own test runner.
- Do not change the training gates, the results ledger or the save format unless your issue says so.
