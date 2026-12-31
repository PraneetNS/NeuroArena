# NeuroArena

**Walk an open world made of words. Collect its pages, throw out the junk, and train a language model that is entirely your own.**

Everything runs in the browser: the 3D world, the training and the finished model. It needs no server and no account; an optional online service keeps saves and rankings.

**[Play it now at neuroarena.in](https://neuroarena.in)** · [Contribute](#contribute) · [Open issues](https://github.com/PraneetNS/NeuroArena/issues)

![The clearing where the game begins](docs/screenshots/play/arrival.jpg)

| Collect | Clean | Train | Talk |
| :---: | :---: | :---: | :---: |
| ![Sweeping up pages](docs/screenshots/play/sweep.jpg) | ![The Vault](docs/screenshots/play/vault.jpg) | ![The Camp while a model trains](docs/screenshots/play/camp.jpg) | ![The Oracle speaking with the player's model](docs/screenshots/play/oracle.jpg) |

## Why it exists

Most people use language models without ever seeing how one is made. Here you make one yourself: you choose the text, train on your own computer, and see at once why good data matters. The numbers on screen are measured, never scripted.

**Built with** TypeScript, React 19, three.js (WebGPU with a WebGL 2 fallback), hand-written WGSL and WebAssembly for training, Vite, and Hono with PostgreSQL for the optional online service.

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

### The Refinery: garbage in, garbage out

Three in every eight crystals are faulty: noise from a bad copy, a worn copy of another crystal, or poison, the same planted sentence over and over. At the Refinery west of the clearing (`C`) you read them raw and build regex filters and a deduplicator. Matches are highlighted as you type, an assay shows what is still dirty and what lost good text, and every run can be undone. Each mine has its own faults, so one filter does not fit all. A pattern that never finishes is stopped without freezing the game.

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

### What you see is what the model does

One colour language runs through the whole game: cyan is tokens and actions, purple is weights, emerald is low loss. Every token id has its own colour, the same in the world, your backpack and every panel.

- **Collecting** breaks a page into its real tokens, which fly into your backpack.
- **The Workbench** shows the inside of your model as a graph, from embedding through attention and feed-forward to output, with every weight counted. Pulses speed up with the learning rate and the training speed.
- **The Camp** rolls an orb downhill at the height of your real loss. In the Lab you can roll it yourself, get stuck in a shallow valley, and measure the valley your own model found.
- **The Oracle** draws beams from each new word to the words it looked at, as thick as the attention is strong.
- **Bit**, a small robot, reacts to all of it: it overheats when the learning rate is too high and celebrates when the loss on unseen text falls.

| A page breaks into tokens | Inside your model | Rolling downhill |
| :---: | :---: | :---: |
| ![Token blocks above the player](docs/screenshots/play/harvest.jpg) | ![The pipeline graph in the Workbench](docs/screenshots/play/pipeline.png) | ![The loss landscape in the Lab](docs/screenshots/play/landscape.jpg) |

### Companions that learn from you

- **Talk to Bit** (`U`), and to the four figures in the world. After you agree to a download of about 300 MB, a small language model (SmolLM2) answers on your own computer: on the graphics card, or with WebAssembly on the processor. It is handed the facts and memories that fit your question, and shows the guide's own words when they answer it, because a model this small makes mistakes.
- **Bit learns your habits.** A policy network with about 1,100 weights learns what you tend to do next, and suggests it once it guesses better than chance.
- **Teach the Elder your pages** at the Oracle. Its weights stay frozen; a LoRA adapter beside them learns your text in about 4 seconds on a laptop graphics card, and shows what the lesson cost on Shakespeare.
- **Share the world**, if you want to: see others walk by and play the guessing game against them live.

### Seven art styles

The game starts in Neon Blueprint. Press `T` to redraw the same world in another style. Every style works on every quality level.

![Neon Blueprint, Watercolour, Comic, Sketchbook, Pixel and Synapse](docs/screenshots/play/styles.jpg)

### What to expect from your model

These are tiny models, about 450,000 weights, trained on what one person can pick up. A first model writes recognisable words, speaker names and the rhythm of a play, but not sense. That is the point: more and cleaner pages make it visibly better, and you can feel why data matters.

## Hub + Command Palette + shortcuts

Press `Tab` in the world or select **Hub** to find instruments by category. Hold `Tab`, tap Hub on a touch screen, or press **Y** on a standard controller for the radial menu. The controller's directional controls move focus in menus, **A** activates the selection, and **B** goes back.

`Ctrl+K` or `⌘K` opens the Command Palette. Search for an instrument, interface setting, or Codex entry. `Esc` closes the current menu. In Camp, **Back to the world** lets a run continue as you explore.

| Hub | Instruments |
| --- | --- |
| Data | Vault `V`, Refinery `C`, Map `N` |
| Build | Workbench `B`, Forge, Lab `K` |
| Run | Oracle `R`, Loom `L`, Observatory `O` |
| Learn | Codex `J`, Reactor, Goggles `X` |
| Social | Challenges, Rankings `I`, Share |

The Hub shows why location, model or network requirements apply to a tool. The Settings screen includes text size, contrast, colour-blind indicators, reduced motion, captions for sounds and interface sound.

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
| `C` | Refinery | `I` | Rankings (online) |
| `U` | Talk to Bit | | |
| `M` | Sound | `H` | All controls |

![The NeuroArena Hub at 1366 × 768](docs/ux-audit/after/1366x768/ux-hub.jpg)

[UX audit and contact sheets](docs/UX_AUDIT.md) · [Design system](docs/DESIGN_SYSTEM.md)

## Contribute

NeuroArena takes part in **Winter of Code Social**, and beginners are welcome. You do not need to know machine learning or 3D graphics.

1. Read [CONTRIBUTING.md](CONTRIBUTING.md): setup, how to claim an issue, and our rules on AI tools.
2. Pick an open issue: [`level 1`](https://github.com/PraneetNS/NeuroArena/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22level%201%22) to start, then [`level 2`](https://github.com/PraneetNS/NeuroArena/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22level%202%22) and [`level 3`](https://github.com/PraneetNS/NeuroArena/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22level%203%22).
3. Ask questions in our forum under **#find-a-project** on the [Code Social Discord server](https://discord.gg/YnpzWStDVz).

| You like | Look at |
| --- | --- |
| Interfaces, React, CSS | `packages/ui`, [design system](docs/DESIGN_SYSTEM.md) |
| Games and 3D | `apps/game`, `packages/engine` |
| Machine learning | `packages/ml-core` |
| Back end | `apps/server`, `apps/edge` |
| Writing and teaching | the Codex in `packages/game-core/src/tutorial`, `docs` |

## Run it

You need Node.js 22.15 or newer and pnpm 12 (`npm install --global pnpm@12.16.1`). Chrome or Edge gives you WebGPU; other browsers fall back to WebGL 2 and CPU training.

```bash
git clone https://github.com/PraneetNS/NeuroArena.git
cd NeuroArena
pnpm install
pnpm dev:game        # http://localhost:3000
```

| Command | What it does |
| --- | --- |
| `pnpm dev:server` | Starts the optional online service with a built-in database; the development game finds it by itself |
| `pnpm test` | Unit tests: terrain, light, tutorial, models, training, the Loom, the Lab, challenge links, the mines, the Forge, the Reactor (about 6 seconds) |
| `pnpm build` | Type-checks and builds the production site into `apps/game/dist` |
| `pnpm test:e2e` | Plays the production build from an empty profile to a trained model with real mouse and keyboard input (needs Chrome and a build; `--cpu` trains on the processor) |
| `pnpm test:e2e --ux` | Exercises Hub, Command Palette, settings, and Camp controls. Add `--ux-trace` for Chrome traces and `--ux-audit` for three-size captures. |
| `pnpm test:e2e --ux-tour` | Opens every panel and captures it at three sizes |
| `pnpm test:e2e --sprint` | Times a Sprint, plays the rig game (including an overheat) and tries the Sentence Door with the new model |
| `pnpm test:e2e --mines` | Walks into each Data Mine, practises at the Reactor, forges a tokenizer, trains with it and banishes a ghost |
| `pnpm test:e2e --online` | Creates an account, times a Spark model, enters the rankings and continues the save on a second computer |
| `pnpm test:e2e --teach` | Teaches an adapter on the graphics card and on the processor, compares them, and checks that lessons and habits stay |
| `pnpm test:e2e --mind` | Downloads the language model (about 300 MB) and talks to Bit. Add `--cpu` for the processor |
| `pnpm test:edge` | Runs the Cloudflare edition of the online service in Cloudflare's local runtime |
| `pnpm test:e2e --brokengpu` | Checks that training moves to WebAssembly when WebGPU is announced but fails |
| `pnpm test:e2e --duel` | Plays a challenge link and a model battle between two players |
| `pnpm test:e2e --perf` | Measures uncapped frame rates for every quality level and draws every art style. Add `--igpu` (integrated graphics, Windows), `--lowend` (no WebGPU, processor slowed 4x) or `--software` (no graphics card) |
| `pnpm verify`, `pnpm results` | Reproduce the machine-learning measurements |

The site is static. For online saves and rankings, run [apps/server](apps/server/README.md) and build with `VITE_ONLINE_URL`. `vercel.json` sets the two headers that multi-threaded CPU training needs; see [docs/DEPLOY.md](docs/DEPLOY.md) for other hosts.

## Performance

Uncapped frames per second in Neon Blueprint at four places and times of day, 1366 by 768, Chrome on Windows (26 December 2026, `pnpm test:e2e --perf`). Each range is the slowest to the fastest place:

| Quality | RTX 3050 Laptop | AMD integrated graphics | No WebGPU, processor slowed 4x |
| --- | ---: | ---: | ---: |
| Very low | 396 to 569 | 343 to 443 | 24 to 82 |
| Low | 384 to 556 | 373 to 449 | 62 to 81 |
| Medium | 281 to 351 | 224 to 272 | 31 to 53 |
| High | 122 to 220 | 156 to 185 | 22 to 34 |

The last column simulates a weak processor but still draws on the RTX 3050, through WebGL 2. The whole game, training included, also passes its playthrough in that mode.

Auto starts low, climbs while your computer keeps up, steps down when it does not, and remembers where it settled. Bloom, live shadows, dense particles and frosted glass are off on the two lowest levels. If the lowest level is still too slow, it lowers the resolution too. A computer with no usable graphics hardware at all reaches only 7 to 10 frames per second, which is too slow to enjoy.

## How it is built

```text
apps/game          The game: title screen, world, HUD, map
apps/server        Optional online service: Hono and PostgreSQL. It never trains or runs a model
apps/edge          The same service for Cloudflare Workers, with R2 and Durable Objects
apps/bench         Developer tools: benchmarks and the character viewer
packages/engine    Rendering with three.js (WebGPU, WebGL 2 fallback): terrain, sky, grass, foliage, water, characters, Camp
packages/ml-core   Everything learned: BPE tokenizer, GPT in WGSL and WebAssembly, n-grams, checkpoints. No ML framework.
packages/game-core Pages, regions, Lens, vault, tutorial, quests. No rendering code.
packages/ui        Workbench, Oracle, Loom, Observatory, Codex, Vault, HUD
tests              Unit tests and the end-to-end playthrough
legacy             The archived Unity prototype
```

- **The land** is one height function shared by the renderer, physics and page placement. Biome colours come from a single table, so near ground, distant hills, grass and the map always agree.
- **Training** runs in a worker: forward and backward passes, attention, AdamW and clipping are hand-written WGSL compute shaders. The CPU path is SIMD WebAssembly with worker threads, and takes over by itself when WebGPU is missing or fails.
- **Your model** is the checkpoint with the lowest loss on held-out plays, not simply the last one. It is stored in IndexedDB together with its tokenizer.
- **Page identity never depends on terrain**, so the landscape can change without breaking saves or published results.

More: [art direction](docs/ART_BIBLE.md), [measurements and provenance](docs/BENCHMARKS.md), [architecture](docs/SYSTEM_ARCHITECTURE_OVERVIEW.md).

## Privacy

Pages, progress and models are stored in your browser. Nothing is uploaded unless you create an online account, which needs only a name. From then on your save goes online when a model finishes, when you leave the tab, or when you press Save; the rankings show your name and what you enter. Deleting the account deletes all of it. Conversations with companions never leave your computer; the language model is fetched from Hugging Face when you ask for it. Other players see your name and position only while you have joined the shared world. "Download save file" on the title screen exports all of it.

## Licences

Code is released under the [MIT License](LICENSE). See [LICENSES.md](LICENSES.md) for third-party asset and library licences. The hero is a CC0 model by Quaternius. All texts are in the public domain.
