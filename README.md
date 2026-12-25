# NeuroArena

**Walk an open world made of words. Collect its pages, throw out the junk, and train a language model that is entirely your own.**

Everything runs in the browser: the 3D world, the training and the finished model. There is no server and no account.

![The clearing where the game begins](docs/screenshots/play/arrival.jpg)

| Collect | Clean | Train | Talk |
| :---: | :---: | :---: | :---: |
| ![Sweeping up pages](docs/screenshots/play/sweep.jpg) | ![The Vault](docs/screenshots/play/vault.jpg) | ![The Camp while a model trains](docs/screenshots/play/camp.jpg) | ![The Oracle speaking with the player's model](docs/screenshots/play/oracle.jpg) |

## How it plays

1. **Collect.** 2,280 pages of real text are scattered over a 2 km by 2 km world with six regions. Most are Shakespeare. Some are badly scanned, some are copies, some are adverts, and some do not belong.
2. **Clean.** The Lens measures each page. The Sweep Net gathers a whole area but takes only what your Lens rule allows. What slips through is yours to discard.
3. **Train.** The Workbench turns your vault into tokens and trains a small GPT on your graphics card (WebGPU) or your processor (WebAssembly). The first run takes about a minute.
4. **Talk.** Name your model, give it a first line at the Oracle, and see every alternative it considered. Download it as a file or load one from a friend.
5. **Go further.** Compare it with plain word-pair counting at the Loom, look at its attention in the Observatory, find out which pages hurt it, and ask for a sealed Verdict on plays it has never seen.

Lumen, a small floating light, guides you through all of it. You can wander off at any time: anything you do early still counts.

### What to expect from your model

These are tiny models, about 450,000 weights, trained on what one person can pick up. A first model writes recognisable words, speaker names and the rhythm of a play, but not sense. That is the point: more and cleaner pages make it visibly better, and you can feel why data matters.

## Controls

| Key | Does | Key | Does |
| --- | --- | --- | --- |
| `W` `A` `S` `D` | Walk (`Shift` to run, `Space` to jump) | `V` | Vault |
| Drag, wheel | Look around, zoom | `B` | Workbench |
| `E` | Collect, talk, use | `R` | Oracle |
| `Q` | Lens | `L` | Loom |
| `F` | Sweep Net | `O` | Observatory |
| `N` | Map | `J` | Codex |
| `M` | Sound | `H` | All controls |

## Run it

You need Node.js 22.15 or newer and pnpm. Chrome or Edge gives you WebGPU; other browsers fall back to WebGL 2 and CPU training.

```bash
pnpm install
pnpm dev:game        # http://localhost:3000
```

| Command | What it does |
| --- | --- |
| `pnpm test` | Unit tests: terrain, light, tutorial, models, training, the Loom (about 3 seconds) |
| `pnpm build` | Type-checks and builds the production site into `apps/game/dist` |
| `pnpm test:e2e` | Plays the production build from an empty profile to a trained model with real mouse and keyboard input (needs Chrome and a build; `--cpu` trains on the processor) |
| `pnpm test:e2e --perf` | Measures uncapped frame rates for every quality tier |
| `pnpm verify`, `pnpm results` | Reproduce the machine-learning measurements |

The site is static. `vercel.json` sets the two headers that multi-threaded CPU training needs; see [docs/DEPLOY.md](docs/DEPLOY.md) for other hosts.

## Performance

Uncapped frame rates at four places and times of day, 1366 by 768, Chrome on Windows, NVIDIA RTX 3050 Laptop GPU, WebGPU (26 December 2026, `pnpm test:e2e --perf`):

| Quality | Frames per second | Draw calls | Triangles |
| --- | ---: | ---: | ---: |
| Very low | 510 to 814 | 42 to 86 | 103k to 155k |
| Low | 565 to 892 | 46 to 92 | 183k to 233k |
| Medium | 387 to 488 | 75 to 125 | 429k to 481k |
| High | 232 to 271 | 187 to 261 | 939k to 1.0M |

The game picks a level for your hardware and adjusts it while you play. Older integrated graphics have not been re-measured since the rendering rework.

## How it is built

```text
apps/game          The game: title screen, world, HUD, map
apps/bench         Developer tools: benchmarks and the character viewer
packages/engine    Rendering with three.js (WebGPU, WebGL 2 fallback): terrain, sky, grass, foliage, water, characters, Camp
packages/ml-core   Everything learned: BPE tokenizer, GPT in WGSL and WebAssembly, n-grams, checkpoints. No ML framework.
packages/game-core Pages, regions, Lens, vault, tutorial, quests. No rendering code.
packages/ui        Workbench, Oracle, Loom, Observatory, Codex, Vault, HUD
tests              Unit tests and the end-to-end playthrough
legacy             The archived Unity prototype
```

- **The land** is one height function shared by the renderer, physics and page placement. Biome colours come from a single table, so near ground, distant hills, grass and the map always agree.
- **Training** runs in a worker: forward and backward passes, attention, AdamW and clipping are hand-written WGSL compute shaders. The CPU path is SIMD WebAssembly with worker threads.
- **Your model** is the checkpoint with the lowest loss on held-out plays, not simply the last one. It is stored in IndexedDB together with its tokenizer.
- **Page identity never depends on terrain**, so the landscape can change without breaking saves or published results.

More: [art direction](docs/ART_BIBLE.md), [measurements and provenance](docs/BENCHMARKS.md), [architecture](docs/SYSTEM_ARCHITECTURE_OVERVIEW.md).

## Privacy

Pages, progress and models are stored in your browser and never uploaded. "Download save file" on the title screen exports all of it.

## Licences

See [LICENSES.md](LICENSES.md). The hero is a CC0 model by Quaternius. All texts are in the public domain.
