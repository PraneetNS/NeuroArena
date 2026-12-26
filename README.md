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
5. **Understand.** The Lab (`K`) takes you through every step of building a language model with your own hands. See below.
6. **Go further.** Compare it with plain word-pair counting at the Loom, look at its attention in the Observatory, find out which pages hurt it, and ask for a sealed Verdict on plays it has never seen.

Lumen, a small floating light, guides you through all of it, including the mines, the Forge and the Reactor. You can wander off at any time: anything you do early still counts.

### The Lab: how a language model is built

Eight stations, each something to do rather than read. The numbers are computed live in your browser, never scripted.

![Playing "guess the next word" against a model](docs/screenshots/play/lab.jpg)

| Station | What you do | What it teaches |
| --- | --- | --- |
| Choose the pages | Keep or throw away six pages | A model knows only what is in its data |
| See what junk does | Swap good pages for junk, train, compare | Quality matters, not just quantity |
| Cut text into tokens | Fit 20 characters into 5 tokens | Models read numbers, not letters |
| Guess the next word | Play eight rounds against a model | Prediction is the whole job |
| Learn from mistakes | Press the button that trains a new network | Loss, step size and memorising |
| Turn words into numbers | Compare neighbours before and after training | Meaning emerges from use |
| Look back | Click a word to see its attention | How context is used |
| Say something | Draw words at different temperatures | How text is generated |

"Guess the next word" also fills the wait while your own model trains.

### The Data Mines

Three small places grow text as crystals, each in its own language: verse in the Shakespearean Forest, Python programs in the Python Swamp, and encyclopedia entries in the Ancient Wiki Ruins. Press `E` three times to break a crystal; its text goes to your Vault.

![The Shakespearean Forest, the Python Swamp and the Ancient Wiki Ruins](docs/screenshots/play/mines.jpg)

A model only learns the language it is fed. In a measured test, a small model trained on plays needed 4.6 bits per character to read unseen Python; with a dozen Python crystals added it needed 2.2.

### The Tokenizer Forge

East of the clearing, melt your pages into a tokenizer of your own: 320 to 2,048 pieces, learned from your pages by byte-pair encoding. More pieces make every text shorter, so each strike in the mines costs less stamina, but they weigh down your pack and you run slower. Ingots from the mines upgrade the BPE Anvil so it can hold more pieces, and the Workbench can train with what you forged.

### The Attention Reactor and Hallucination Ghosts

Every word in a language model asks a question of the words before it, finds the one that answers, and takes its value. At the Attention Reactor west of the clearing you do this on foot: carry a query beam from the amber word to its key, then carry the key's value into the ghost, while dodging its noise.

When your model is badly surprised by a mine's kind of text, a hallucination ghost haunts that mine. Face it, and it speaks with your own model so you can hear it make things up; banish it with three sentences.

![Practising at the Attention Reactor, and a ghost speaking with the player's model](docs/screenshots/play/reactor.jpg)

### Sprints, the GPU rig and X-Ray Goggles

Press **Sprint** in the Workbench to train Pebble, a real 3-layer, 137,000-weight transformer, in about 20 seconds. While any model trains, keep your GPU rig cool: click the sparks in its vents and press Space to vent it. An overheated rig throttles to a third of its speed, so training really takes longer.

At the **Sentence Door** south-east of the clearing, put on the **X-Ray Goggles** (`X`) and watch your own model read a line: every attention head of every layer lights up on the words it is looking at. If the missing word is among its best guesses, a lock opens; each lock asks for a better guess than the last.

![An overheated rig during training, and the X-Ray Goggles opening a lock](docs/screenshots/play/rig-and-xray.jpg)

### Play with friends

No accounts and no server: everything travels in a link or a file.

- **Challenge link.** Finish eight rounds of "Guess the next word" in the Lab and copy the challenge. Your friend gets the same lines and the same choices, plays them straight from the title screen, and can send a score back.
- **Model battle.** Save your model as a file and swap it with a friend. Both models continue the same five lines, and you vote before the names are revealed.

![A friend's challenge on the title screen](docs/screenshots/play/challenge.jpg)

Links work for other people only once the game is online, not while it runs on your own computer. Scores are not proof of anything: a link can be edited by whoever sends it.

### Six art styles

Press `T` to redraw the same world. Every style works on every quality level.

![Diorama, Watercolour, Comic, Sketchbook, Pixel and Synapse](docs/screenshots/play/styles.jpg)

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
| `T` | Next art style | `K` | Lab |
| `X` | X-Ray Goggles (at the Sentence Door) | `Space` | Vent the rig (while training) |
| `M` | Sound | `H` | All controls |

## Run it

You need Node.js 22.15 or newer and pnpm. Chrome or Edge gives you WebGPU; other browsers fall back to WebGL 2 and CPU training.

```bash
pnpm install
pnpm dev:game        # http://localhost:3000
```

| Command | What it does |
| --- | --- |
| `pnpm test` | Unit tests: terrain, light, tutorial, models, training, the Loom, the Lab, challenge links, the mines, the Forge, the Reactor (about 6 seconds) |
| `pnpm build` | Type-checks and builds the production site into `apps/game/dist` |
| `pnpm test:e2e` | Plays the production build from an empty profile to a trained model with real mouse and keyboard input (needs Chrome and a build; `--cpu` trains on the processor) |
| `pnpm test:e2e --sprint` | Times a Sprint, plays the rig game (including an overheat) and tries the Sentence Door with the new model |
| `pnpm test:e2e --mines` | Walks into each Data Mine, practises at the Reactor, forges a tokenizer, trains with it and banishes a ghost |
| `pnpm test:e2e --duel` | Plays a challenge link and a model battle between two players |
| `pnpm test:e2e --perf` | Measures uncapped frame rates for every quality level and draws every art style. Add `--igpu` (integrated graphics, Windows), `--lowend` (no WebGPU, processor slowed 4x) or `--software` (no graphics card) |
| `pnpm verify`, `pnpm results` | Reproduce the machine-learning measurements |

The site is static. `vercel.json` sets the two headers that multi-threaded CPU training needs; see [docs/DEPLOY.md](docs/DEPLOY.md) for other hosts.

## Performance

Uncapped frames per second at four places and times of day, 1366 by 768, Chrome on Windows (26 December 2026, `pnpm test:e2e --perf`). Each range is the slowest to the fastest place:

| Quality | RTX 3050 Laptop | AMD integrated graphics | No WebGPU, processor slowed 4x |
| --- | ---: | ---: | ---: |
| Very low | 215 to 714 | 142 to 227 | 73 to 77 |
| Low | 492 to 625 | 166 to 218 | 72 to 110 |
| Medium | 257 to 279 | 101 to 191 | 41 to 62 |
| High | 126 to 183 | 126 to 149 | 22 to 37 |

The last column simulates a weak processor but still draws on the RTX 3050, through WebGL 2. The whole game, training included, also passes its playthrough in that mode.

The game picks a level for your hardware and adjusts it while you play. If the lowest level is still too slow, it lowers the resolution too. A computer with no usable graphics hardware at all reaches only 7 to 10 frames per second, which is too slow to enjoy.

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
