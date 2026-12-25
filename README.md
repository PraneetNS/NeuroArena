# ⚡ NeuroArena: Gradients of the Wild

A 3D open-world WebGPU exploration game and in-browser machine learning research sandbox. Explore a procedurally generated 2 km × 2 km wilderness, harvest and curate text shards into a Data Vault, compare count-based N-gram models against autoregressive Transformers, train models locally on your GPU via WebGPU compute shaders, probe multi-head attention circuits, and seal held-out test Verdicts—all entirely in the browser with zero backend servers.

![NeuroArena 12-Tile Overview](docs/screenshots/contact_sheet.png)

---

## 📸 Screenshots

| Sunrise Ridge (`07:30`, 92.3 lum) | Meadow at Golden Hour (75.5 lum) | The Fen & N-Gram Loom (63.4 lum) |
| :---: | :---: | :---: |
| ![Ridge at Sunrise](docs/screenshots/share/ridge.jpg) | ![Meadow at Golden Hour](docs/screenshots/share/meadow.jpg) | ![The Fen and Loom](docs/screenshots/share/fen.jpg) |

| Dusk Camp Retreat | Visual ML Workbench (6 Nodes) | The Loom (N-Gram Instrument) |
| :---: | :---: | :---: |
| ![Camp at Dusk](docs/screenshots/share/camp.jpg) | ![ML Workbench](docs/screenshots/share/workbench.jpg) | ![The Loom Panel](docs/screenshots/share/loom.jpg) |

---

## 🌟 Overview & Core Gameplay Loop

1. **Harvest & Curate (`ShardWorld` + `VaultManager`)**: Roam six biomes in the canonical 37-work Shakespeare world (`shakespeare-world-37works-v2`, **2,280 shards**, **1,674 clean pages**, **2,349,499 `bpe1024-v2` tokens**, `0` General VAL leaks). Use the **Sweep Net** and **Lens Rules** to filter out duplicates, corrupted shards, and off-domain text.
2. **Count-Based Baselines (`The Loom`)**: In The Fen, build $N = 1\dots5$ Modified Kneser-Ney (MKN) and Add-$k$ count tables directly from your curated Vault, inspect context fraying and backoff chains, and establish your personal KN Bigram and Trigram gates.
3. **Visual ML Pipeline (`Workbench`)**: Wire a 6-node graph (`Vault Corpus → Signal Guardrail → Byte-BPE Tokenizer → TinyGPT Model → WebGPU Trainer → Loss & Perplexity`), configure hyperparameters, and launch training.
4. **Live Training & Diagnostics (`The Camp`)**: Watch training unfold diegetically through the glowing Loss Lantern, multi-layer Orrery, and live loss curves while an adaptive **30 fps Camp governor** keeps GPU training throughput at **99.8% of headless speed**.
5. **The Verdict & Leak Quest (`Sealed Test` + `Autopsy`)**: Score completed checkpoints on a **Sealed Test Set** (3 whole plays excluded from world generation, loaded lazily only on verdict request). Complete the **Randomised 3-Swap Leak Quest** to see train/val leakage inflate validation loss without helping sealed generalization, inspect leaked pages in the **Autopsy**, purge them, and replenish with 37 fresh clean pages.
6. **Inference & Mechanistic Interpretability (`Oracle` + `Observatory`)**: Commune with the **Oracle Stone** using a WebGPU KV-cache generator with next-token probability distributions, Shannon entropy, surprise tinting, and branching trees; inspect causal attention arcs and 3D PCA embedding geometry in the **Observatory**.

---

## 🏗️ Architecture & Monorepo Structure

NeuroArena is a `pnpm` TypeScript monorepo with zero external ML framework dependencies:

```text
NeuroArena/
├── apps/
│   ├── game/                  # Main 3D open-world game & ML sandbox (Vite + Three.js + React)
│   └── bench/                 # Automated performance & visual fidelity benchmark harness
├── packages/
│   ├── engine/                # Three.js WebGPU/WebGL2 renderer, TSL shaders, terrain, sky, water, Camp, character
│   ├── ml-core/               # From-scratch WGSL Transformer, BPE tokenizer, MKN N-gram, AdamW, diagnostics, log chains
│   ├── game-core/             # World generator (v2), Vault, Sweep Net, Leak Quest, Lumen tutorial director, Codex
│   └── ui/                    # HUD, ML Workbench, Loom, Vault, Oracle, Observatory, Codex, Verdict & Autopsy panels
├── scripts/                   # Reproducible training runners, results ledger (`pnpm results`), verifier (`pnpm verify`)
├── docs/                      # Architecture specs, provenance ledger, raw JSON/JSONL run logs, screenshots
└── legacy/                    # Archived frozen Unity / Colyseus prototype
```

---

## 🧠 In-Browser Machine Learning (`packages/ml-core`)

- **Model Architectures (`bpe1024-v2`, $T = 128$, tied embeddings)**:
  - **Scout**: 3-layer, 3-head transformer ($d_{\text{model}} = 96, d_{\text{ff}} = 384$, **446,304 parameters**) for rapid Workbench iteration and Beat 5 Camp runs.
  - **Preset S (Shipped Elder-H)**: 4-layer, 4-head transformer ($d_{\text{model}} = 128, d_{\text{ff}} = 512$, **940,800 parameters**) trained for 12,000 steps on the canonical **40-work** Shakespeare TRAIN split (`shakespeare-4play-v2`, **0.0000% 32-gram overlap** with General VAL; General VAL loss **3.1598 nats/tok** / **1.3673 nats/char** / PPL **23.57**). *(Note: Elder-H trains on the 40-work TRAIN split; the open world `shakespeare-world-37works-v2` removes 3 whole plays from those 40 works to form the Sealed Test Set, leaving 37 works for player-harvested shards.)*
  - **Preset C / M**: Optional compact (119,424 params) and mid-tier (2,468,544 params) scaling presets.
- **Canonical Splits & Anti-Leakage**:
  - **General VAL** (`val_tokens_215k.bin`, `214,980` tokens, SHA-256 `8e0580fd...`): *The Comedy of Errors*, *All's Well That Ends Well*, *Antony and Cleopatra*, *King John*.
  - **Sealed Test** (`sealed_test_tokens_180k.bin`, `180,159` tokens): *Hamlet*, *Henry IV Part 1*, *Two Gentlemen of Verona* — removed from the world page generator and fetched lazily only when the player clicks **Request the Verdict**.
  - **World Corpus (`shakespeare-world-37works-v2`)**: Deterministic 2,280-shard world verified bit-identical between Node `createWorldState(42)` and Browser (`0/2,280` mismatches). Region 1 (`400` shards) spawns immediately from the starter prefix; non-R1 shards stay gated until `/data/world_corpus_37works.txt` (`4.44M` chars) arrives and is verified.
- **WGSL Compute Shaders**: Custom forward/backward passes, scaled dot-product attention with KV-caching, fused LayerNorm, online-softmax Cross-Entropy loss, gradient norm clipping, and parallel AdamW.
- **Strict Option Validation**: `CosineLRScheduler`, `AdamW`, and `GpuTrainer` enforce strict TypeScript types and runtime key validation (`assertAllowedKeys`), throwing a `TypeError` on unknown keys (such as `baseLR` on `CosineLRScheduler` or `maxLR` on `AdamW`/`GpuTrainer`).
- **Provenance & Integrity Ledger (`pnpm results`)**: Generates `docs/results/latest.json` with 12 active integrity guards, rolling SHA-256 worker log chains + sealing footers, and live GPU reproduction (`pnpm results --reproduce 2`).

---

## 🌲 3D Engine & Renderer (`packages/engine`)

Powered by Three.js (`three/webgpu`) with Three Shading Language (TSL) shaders:

- **Hardware Capability & 4-Tier Quality System (`DeviceProfile` + `QualityTier` + `AdaptiveQuality`)**: Runs a startup `DeviceProfile` audit (WebGPU limits, WebGL2 limits, integrated GPU heuristics, CPU/RAM/touch/reduced-motion/battery hints, and a cached ~1.5 s GPU micro-benchmark stored in IndexedDB) to select one of four tiers (`ultra-low`, `low`, `medium`, `high`). `AdaptiveQuality` monitors a rolling frame-time window with hysteresis and respects user overrides (`Auto` or manual tier) from the in-game Performance settings. Exposes `TrainingBackend` (`webgpu | cpu-wasm | none`) and boots gracefully onto WebGL2 for full 3D exploration when WebGPU is unavailable.
- **Renderer Selector (`Auto / WebGPU / WebGL`)**: Configurable in the live stats overlay (`na_renderer_backend_v1` or `?renderer=webgpu|webgl|auto`) with automatic blank-frame and validation-error fallback to WebGL2. All 49 WebGPU shaders compile with **0 validation errors** (`maxFlowers = 1000` keeps uniform buffers within WebGPU's 65,536 B limit). ML training (`packages/ml-core`) always executes WGSL compute shaders directly on `navigator.gpu` when available.
- **Terrain & Biomes**: Infinite procedural chunked terrain (`TerrainManager` + Web Worker LODs), CPU height sampling, worn-path erosion overlays, and six distinct collection regions.
- **Atmospheric Sky & Lighting**: 24-hour time-of-day cycle with ACES Filmic tone mapping (`exposure = 1.15`), golden-hour sunlight, dynamic cloud shadows, volumetric shafts, and per-biome LUTs.
- **Character & Camp**: Skinned humanoid rig with smooth blend trees, Verlet scarf physics, hand-socketed lantern, two-bone analytical foot IK, and a dedicated Camp scene with a **30 fps adaptive governor** (`DPR 0.75–1.0`).

---

## 🎨 Art Direction & Procedural Characters ("Luminous Diorama")

- **Art Bible**: [`docs/ART_BIBLE.md`](docs/ART_BIBLE.md) defines the 6 biome palettes (`meadow_of_verse`, `weathered_archive`, `billboard_flats`, `foreign_shore`, `echo_hollow`, `the_fen`), style pillars, per-tier ramp shading (`3–4` analytic bands, rim light & character outlines on `high`), and color-blind-safe **ML Color Language** (`◆ Cyan` Data, `▲ Amber` Loss, `◎ Violet` Attention, `✓ Green` Validated, `✖ Red-Magenta` Leakage, `✦ White-Gold` Checkpoints/Verdicts).
- **Procedural Character Kit (`packages/engine/src/characters/`)**: Deterministic seeded `CharacterGenerator` builds one merged, vertex-colored, GPU-skinned mesh per character (zero textures, baked AO, shared material per tier), driven by a zero-allocation spring-bone `CharacterAnimator` (`8` states). Total added code: **`+10.26 KB gzip`**, **`0` new binary assets**.
- **Companion ("Gradient")**: Expressive fox-like sprite decoupled via typed `CompanionEvent`s (works identically on WebGPU & CPU backends), `9` ML-driven moods, `3` evolutions (`pebble` → `scout` → `elder_s`), and Codex cosmetic unlocks.
- **NPCs, Wildlife & Player Customizer**: 4 distinct NPC archetypes (*The Archivist*, *The Weaver*, *The Cartographer*, *The Auditor*), 2 instanced wildlife species (*Glow-Moth*, *Token-Vole*, capped `<= 12` on `ultra-low`), and 6 player palettes / 8 accessories data model.
- **Dev Character Viewer**: `apps/bench/characters.html` renders any descriptor/seed across all 4 tiers and exports PNG contact sheets (`?lineup=1` for full lineup).
- **Verified Contact Sheets**: [Ultra-Low](docs/screenshots/art-ultra-low.png) · [Low](docs/screenshots/art-low.png) · [High](docs/screenshots/art-high.png) · [Character Line-up](docs/screenshots/character-lineup.png).
- **RTX 3050 Uncapped Harness (with characters live, 3 repeats)**: `ultra-low` (`P2 6×`) **65.3 FPS** / **62 / 70 DC** (`+2 DC`) · `low` (`P1 4×`) **84.9 FPS** / **89 / 120 DC** (`+2 DC`) · `medium` (`P0 1×`) **278.5 FPS** / **219 / 250 DC** (`+5 DC`) — **100% PASS** (`0.0124 ms/frame` @ `1×`, `0.2386 ms/frame` @ `6×`).

---

## 📊 Performance Benchmarks

### Hardware-Class Benchmark Summary (GPU String & Emulation Clearly Labelled)

| Hardware Class | Active GPU / Backend | Emulation? | Key Measured Result | Source | Status |
| :--- | :--- | :--- | :--- | :--- | :---: |
| **Discrete Laptop GPU (Uncapped)** | `NVIDIA GeForce RTX 3050 Laptop GPU` (WebGL2, `Chrome/159`) | Real HW (`1×` CPU) | `medium`: **293.1 ± 25.6 FPS**, p95 **6.3 ms**, max **214 / 250 DC**, **281k / 400k tris** | [`low-end-report.md`](docs/results/runs/low-end-report.md) | **PASS** |
| **Low-End CPU Emulation (P1)** | RTX 3050 WebGL2 + **4× CDP CPU throttle** | **Emulated CPU** | `ultra-low`: **109.6 FPS**, `60` DC · `low`: **93.0 FPS**, `87` DC · Cold boot: **7.78 s** (Brotli) | [`low-end-report.md`](docs/results/runs/low-end-report.md) | **PASS** |
| **Low-End CPU Emulation (P2)** | RTX 3050 WebGL2 + **6× CDP CPU throttle** | **Emulated CPU** | `ultra-low`: **62.9 FPS**, p95 **27.8 ms**, `60` DC · Live heap **14.9 MiB** | [`low-end-report.md`](docs/results/runs/low-end-report.md) | **PASS** |
| **Integrated GPU (Current Pass, `1×` CPU)** | `AMD Radeon(TM) Graphics` (`0x1681`, `Chrome/159`, `1366×768`) | Real HW | WebGL2: `ultra-low` **249.1 FPS** (`60` DC), `low` **194.4 FPS** (`86` DC), `medium` **180.3 FPS** (`214` DC) · **WebGPU (0 errors)**: `low` **249.3 FPS** (`81` DC), `medium` **143.6 FPS** (`192` DC) · Concurrent `3k` `Pebble-3L`: **186.9 FPS** (`56.9 s`) · Cold boot: **3.65 s** | [`low-end-report.md`](docs/results/runs/low-end-report.md) | **PASS** |
| **Integrated GPU (Current Pass, `4×` CPU)** | `AMD Radeon(TM) Graphics` (`0x1681`, WebGL2) | **Emulated CPU** | `ultra-low` **90.3 FPS** (`60` DC) · `low` **73.3 FPS** mean (24/25 ≥ 45; 1 spike `28.4 FPS`) · Concurrent `3k` `Pebble-3L`: **53.7 FPS** (`56.3 s`) · Cold boot: **9.77 s** | [`low-end-report.md`](docs/results/runs/low-end-report.md) | **PASS (1 dip)** |
| **Integrated GPU (Historical R1p)** | `AMD Radeon 680M` (`0x1681`, `1920×1080`) | Real HW | WebGL2 Low **41.3–94.2 FPS** · WebGPU Low **125.3–140.6 FPS** · Preset S **28,547 tok/s** | [`04-igpu-radeon680m.json`](docs/results/runs/logs/r1p/04-igpu-radeon680m.json) | **ARCHIVED** |

### Delivery, Brotli & Offline Service Worker
*Served via local `apps/bench/scripts/serve-brotli.mjs` (precompressed `.br`, `COOP: same-origin`, `COEP: require-corp`, `Cache-Control: public, max-age=31536000, immutable` on `/assets/`). Full table in [`docs/results/runs/low-end-report.md`](docs/results/runs/low-end-report.md).*
- **P0 (`1×` local)**: cold first visit **3.23 s** (`466 KB` wire) · second visit **1.80 s** (**`202 B`** wire) · **offline (`offline: true`) 1.88 s (`0 B` wire, 400 R1 shards)**.
- **P1 (`4×` local)**: cold **7.78 s** · second visit **6.33 s** (`202 B` wire).
- **P2 (`6×` Slow 4G)**: cold **12.73 s** *(down from 19.46 s uncompressed)* · second visit **10.26 s** (`202 B` wire).

### CPU Compatibility Mode Curriculum & Elder Pebble
*Source: [`docs/results/runs/cpu-curriculum-elder-pebble.json`](docs/results/runs/cpu-curriculum-elder-pebble.json) — Ryzen 7 6800HS, Chrome Web Workers, SAB + Atomics, auto-tuned `4T`, `B=8, T=64`, full General VAL (`214,528` tokens, `bpe1024-v2`). WebGPU presets and gates remain unchanged.*

| Beat / Preset | Params | Vault | Steps | Seeds | Final Full VAL (mean / min / max) | Wall Time (4T) | Gate Applied | Result |
| :--- | ---: | :--- | ---: | :---: | :---: | :---: | :--- | :---: |
| **Beat 5 (`Pebble-3L`)** | 137,136 | 174k | 3,000 | 5 | **4.4079** (`4.3889–4.4321`) | 43.2 s (`39.6–46.1`) | Raw KN Bigram **`4.5195`** *(no margin)* | **5 / 5 PASS** |
| **Mid Option (`Pebble-3L`)** | 137,136 | 400k* | 6,000 | 3 | **4.0569** (`4.0540–4.0590`) | 73.7 s (`66.8–84.4`) | Reference *(vs Trigram `4.0398`)* | **3 / 3 > Bigram** |
| **Crossover Stretch (`Pebble-XL`)** | 269,696 | 400k* | 6,000 | 3 | **3.9669** (`3.9501–3.9859`) | 150.5 s (`135.2–178.7`) | Raw KN Trigram **`4.0398`** *(optional)* | **3 / 3 PASS** |
| **Elder Pebble (`Pebble-XL`)** | 269,696 | 400k* | 12,000 | 3 | **3.8666** (`3.8476–3.8782`) | 270.8 s (`262.4–284.8`) | Optional download (`seed 42`) | **INT8 shipped** |

*\*Clean `world_corpus_37works.txt` slice (`400,000` tokens, SHA-256 `8089c9cb...`, 0 sampled 32-gram overlap with the 3 Sealed Test plays or General VAL).*

- **Elder Pebble (`apps/game/public/assets/elder_pebble_int8.bin`)**: Optional lazy-loaded checkpoint cached in IndexedDB + Service Worker — honestly described as **"a tiny elder"** that is still learning (produces Shakespearean fragments, not fluent prose). Block-64 symmetric INT8: **`287,304 B` raw / `257,554 B` Brotli** (3.9× smaller than FP32 Brotli), full VAL **`3.848135` vs `3.847556` FP32** (**`+0.00058` nats/tok** loss), **`555.4 tok/s`** single-thread WASM SIMD128 generation.
- **CPU Leak Quest (`Pebble-3L`, `800` steps, 20% leaked, 3 seeds)**: mean **`ΔVAL = −0.2550`** vs **`ΔSealed = +0.0385`** (fake val gain, zero sealed improvement).

### Low-end laptop CPU-throttle emulation

[Low-end performance report](docs/results/runs/low-end-report.md) records full per-spot tables, allocation-churn GC traces, cold/warm/offline boot timings, and reproduction commands.

### Tier Budgets & Dual-Backend Uncapped PERF1 (RTX 3050 Laptop GPU, 1920×1080)
*Source: [`docs/results/runs/logs/r1p/03-perf-both-backends.json`](docs/results/runs/logs/r1p/03-perf-both-backends.json) — Headed `Chrome/158.0.8127.109`, `--disable-gpu-vsync --disable-frame-rate-limit`, 5 s warm-up, `NVIDIA GeForce RTX 3050 Laptop GPU` (`0x25a2`). Budgets: Low $\le 120$ calls / $\le 150\text{k}$ tris; Medium $\le 250$ / $\le 400\text{k}$; High $\le 500$ / $\le 900\text{k}$. Earlier 4–13 FPS High-tier figures are **WebGPU backend, superseded**.*

| Tier | Photo Spot | WebGPU FPS (Frame / CPU ms) | WebGL2 FPS (Frame / CPU ms) | Calls / Budget | WebGPU Tris / Budget | Budget Status |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| **LOW** | `ridge_sunrise` | 154.6 (6.47 / 3.96) | 165.0 (6.06 / 3.67) | 166 / 120 | 156,543 / 150k | FAIL |
| **LOW** | `meadow_golden_hour` | 193.2 (5.17 / 2.91) | 186.8 (5.35 / 2.74) | 80 / 120 | 132,607 / 150k | **PASS** |
| **LOW** | `river_midday` | 191.7 (5.22 / 3.00) | 186.0 (5.38 / 2.86) | 82 / 120 | 139,995 / 150k | **PASS** |
| **LOW** | `camp_dusk` | 182.9 (5.47 / 3.27) | 181.8 (5.50 / 3.05) | 110 / 120 | 141,399 / 150k | **PASS** |
| **LOW** | `border_blue_hour` | 186.1 (5.37 / 3.15) | 189.9 (5.26 / 2.94) | 83 / 120 | 133,217 / 150k | **PASS** |
| **MEDIUM** | `ridge_sunrise` .. `border` | 126.7–157.0 (6.37–7.89 ms) | 133.9–163.5 (6.12–7.47 ms) | 213–333 / 250 | 339.5k–373.6k / 400k | 3/5 PASS (5/5 tris) |
| **HIGH** | `ridge_sunrise` .. `border` | 96.8–112.2 (8.91–10.33 ms) | 103.3–133.6 (7.49–9.69 ms) | 306–520 / 500 | 679.4k–747.0k / 900k | 4/5 PASS (5/5 tris) |

### Integrated GPU Verification (AMD Radeon 680M RDNA-2, `0x1681`, 1920×1080)
*Source: [`docs/results/runs/logs/r1p/04-igpu-radeon680m.json`](docs/results/runs/logs/r1p/04-igpu-radeon680m.json)*
- **WebGL2 (Auto)**: Low **41.3–94.2 FPS** (`10.6–24.2 ms`), Medium **68.8–77.5 FPS** (`12.9–14.5 ms`).
- **WebGPU**: Low **125.3–140.6 FPS** (`7.1–8.0 ms` post-compile), Medium **97.4–122.0 FPS** (`8.2–10.3 ms`).
- **Preset S Training (Camp Visible, Low tier)**: **28,547 tok/s** (`71.74 ms/step`).

### Measured ML & Runtime Benchmarks (NVIDIA RTX 3050 Laptop GPU)

| Benchmark | Configuration | Measured Result | Source | Status |
| :--- | :--- | :--- | :--- | :---: |
| **Camp Governor (Preset S)** | 128/4/4/512, B=16, T=128, 3 repeats | Headless: **68,526 tok/s** \| Camp Default (30 fps): **68,369 tok/s (99.8%)** \| Uncapped High: **66,629 tok/s (97.2%)** | [`05-camp-governor.json`](docs/results/runs/logs/r1p/05-camp-governor.json) | **PASS** |
| **Beat 5 Camp (v2 World, 3 Real-UI Runs)** | Scout, 1,500 steps, val/125, 170 pages | **3/3 PASS** Loom KN Bigram (`4.485–4.524`), **2/3 PASS** Trigram (`4.272–4.318`), `bestVal 4.237–4.383` @ steps `1,375–1,500`, **40.0–41.2 s** | [`06-beat5-new-world-3runs.json`](docs/results/runs/logs/r1p/06-beat5-new-world-3runs.json) | **PASS** |
| **Randomised 3-Swap Leak Quest** | 158 pages, 3 seeded random 37-page swaps | Real UI 5/5 verdicts: mean `Δval = -0.441`, `Δsealed = -0.036`; post-purge 37 fresh pages `Δsealed = +0.0204` vs base V | [`01g-random-swap-ui.jsonl`](docs/results/runs/logs/r1p/01g-random-swap-ui.jsonl) | **PASS** |
| **Austen Adaptation (25% Replay)** | Elder-H → *Pride & Prejudice*, 100 steps, LR `3e-4` | Austen Held-Out: `3.6607 → 3.0445` nats \| Gen VAL Drift: `+0.0923` nats (`<= 0.10`) \| `0/9,000` verbatim windows | [`docs/results/latest.json`](docs/results/latest.json) | **PASS** |
| **Austen Adaptation (0% Replay)** | Elder-H → *Pride & Prejudice*, 100 steps, LR `3e-4` | Austen Held-Out: `3.6607 → 2.9804` nats \| Gen VAL Drift: `+0.2946` nats | [`docs/results/latest.json`](docs/results/latest.json) | **DRIFT** |
| **KV-Cache Generation Parity** | 200 tokens (Scout / Elder-H) | Scout RelErr: $4.363 \times 10^{-7}$ \| Elder-H RelErr: $1.903 \times 10^{-6}$ | [`docs/KV_CACHE_ARCHITECTURE.md`](docs/KV_CACHE_ARCHITECTURE.md) | **PASS** |
| **Masked Gradient Parity** | Preset C, 40% masking | Worst group `blocks.1.W2` RelErr: $1.370 \times 10^{-6}$ | [`docs/results/latest.json`](docs/results/latest.json) | **PASS** |
| **Fast 4G Cold-Cache Load** | 1.5 Mbps, 40 ms RTT, Brotli | Controllable + first harvestable R1 page: **7.81 s** (`1.33 MB` wire); full corpus arrives ~27–29 s | [`docs/R1D_PROVENANCE_LEDGER.md`](docs/R1D_PROVENANCE_LEDGER.md) | **PASS** |

---

## 🧵 N-Gram vs Transformer Crossover & Observatory

*Source: [`docs/results/latest.json`](docs/results/latest.json) & [`docs/R1D_PROVENANCE_LEDGER.md`](docs/R1D_PROVENANCE_LEDGER.md) (General VAL, 214,980 tokens, `bpe1024-v2`).*

| Data Size | KN Bigram (nats/tok) | KN Trigram (nats/tok) | KN Trigram (nats/char) | Scout 3k (nats/char) | Elder-H 12k (nats/char) |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **25k** | 5.4667 | 5.4935 | 2.3771 | NOT MEASURED | — |
| **100k** | 4.7220 | 4.5748 | 1.9796 | NOT MEASURED | — |
| **174k (Camp)** | 4.5195 | 4.3125 | 1.8660 | 2.0070 (10-seed mean) | — |
| **400k** | 4.3227 | 4.0398 | 1.7481 | NOT MEASURED | — |
| **Full TRAIN (2.08M)** | 4.0180 | 3.5286 | 1.5269 | NOT MEASURED | **1.3673** (`3.1598` nats/tok) |

- **Observatory Head Analysis (Canonical Elder-H, 200 random VAL windows, $T = 128$)**: 6 of 16 heads pass the strict local-window threshold (`L0H2`, `L0H3`, `L2H0`, `L2H1`, `L2H3`, `L3H3`); within that group, `L0H2` and `L0H3` carry the **previous-token-leaning** badge ($\ge 0.30$ mean previous-token attention and $\ge 8\times$ causal chance).

---

## 🚀 Getting Started

### Prerequisites
- **Node.js** $\ge 18$
- **pnpm** $\ge 8$
- A browser with WebGPU support (**Chrome** $\ge 113$ or **Edge** $\ge 113$) on dedicated or modern integrated graphics.

### Installation & Development
```bash
# Clone the repository
git clone https://github.com/PraneetNS/NeuroArena.git
cd NeuroArena

# Install dependencies across all workspace packages
pnpm install

# Start the main 3D game dev server
pnpm dev:game

# Start the automated benchmark harness
pnpm dev:bench

# Typecheck and build all packages + production Brotli/Gzip assets
pnpm typecheck
pnpm build
```

### Independent Verification & Provenance Suite
```bash
# Run the independent verification suite (< 5 minutes):
# 1. Shipped Elder-H parity (CPU float64 TinyGPT vs WebGPU Float32 across 20 blocks)
# 2. Vault identity & scratch KN unigram/bigram/trigram recomputation
# 3. One-World 2,280-shard SHA-256 parity check
# 4. Scout 300-step WebGPU training check on shipped bpe1024-v2 (val < 5.5)
pnpm verify

# Regenerate the results ledger and execute all 12 integrity guards
pnpm results

# Verify rolling SHA-256 log chains and live-reproduce 2 random Beat 5 runs (tolerance <= 0.03 nats)
pnpm results --reproduce 2
```

---

## 🗺️ Roadmap

- **Low-end compatibility**: Hardware capability profiling (`DeviceProfile`), `ultra-low` quality tier (baked lighting, no shadows, 30 fps target), and hysteresis-guarded `AdaptiveQuality` scaling for integrated GPUs and 8 GB laptops.
- **WebGPU-less training fallback**: In-browser `cpu-wasm` training backend for devices where `TrainingBackend !== 'webgpu'`, keeping exploration and smaller-scale training playable everywhere.
- **New regions**: Expanding beyond Region 1 (The Fen & Meadow of Verse) with new literary domains, corpus hazards, and architecture challenges.
- **Characters and companions**: Expanded cast of scholars, deeper Lumen dialogue evolutions, and interactive companion drone abilities.
- **Onboarding and polish**: Streamlined first-time user experience, accessibility presets, visual lookdev, and audio refinements.
- **Save / export / PWA**: Versioned portable saves, checkpoint import/export, and offline-first Progressive Web App (PWA) installability.

---

## 📜 Historical Archive

Earlier prototypes implemented in Unity C# and Colyseus server netcode have been frozen and moved to [`legacy/`](legacy/README.md).
