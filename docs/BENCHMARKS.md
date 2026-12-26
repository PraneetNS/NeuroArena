# Measurements and provenance

Moved from the README without changes to the numbers.

> **Rendering figures below are historical.** They were measured before the December 2026 rendering rework
> (new terrain, grass, foliage, sky, water and post-processing), so frame rates, draw calls and triangle
> counts no longer describe the game. Run `pnpm test:e2e --perf` for current figures on your machine.
> The machine-learning results are unaffected: the trainer, tokenizer, corpora and evaluation sets are the same.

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
- **Provenance & Integrity Ledger (`pnpm results`)**: Generates `results/latest.json` with 12 active integrity guards, rolling SHA-256 worker log chains + sealing footers, and live GPU reproduction (`pnpm results --reproduce 2`).

---

## 📊 Performance Benchmarks

### Hardware-Class Benchmark Summary (GPU String & Emulation Clearly Labelled)

| Hardware Class | Active GPU / Backend | Emulation? | Key Measured Result | Source | Status |
| :--- | :--- | :--- | :--- | :--- | :---: |
| **Discrete Laptop GPU (Uncapped)** | `NVIDIA GeForce RTX 3050 Laptop GPU` (WebGL2, `Chrome/159`) | Real HW (`1×` CPU) | `medium`: **293.1 ± 25.6 FPS**, p95 **6.3 ms**, max **214 / 250 DC**, **281k / 400k tris** | [`low-end-report.md`](results/runs/low-end-report.md) | **PASS** |
| **Low-End CPU Emulation (P1)** | RTX 3050 WebGL2 + **4× CDP CPU throttle** | **Emulated CPU** | `ultra-low`: **109.6 FPS**, `60` DC · `low`: **93.0 FPS**, `87` DC · Cold boot: **7.78 s** (Brotli) | [`low-end-report.md`](results/runs/low-end-report.md) | **PASS** |
| **Low-End CPU Emulation (P2)** | RTX 3050 WebGL2 + **6× CDP CPU throttle** | **Emulated CPU** | `ultra-low`: **62.9 FPS**, p95 **27.8 ms**, `60` DC · Live heap **14.9 MiB** | [`low-end-report.md`](results/runs/low-end-report.md) | **PASS** |
| **Integrated GPU (Current Pass, `1×` CPU)** | `AMD Radeon(TM) Graphics` (`0x1681`, `Chrome/159`, `1366×768`) | Real HW | WebGL2: `ultra-low` **249.1 FPS** (`60` DC), `low` **194.4 FPS** (`86` DC), `medium` **180.3 FPS** (`214` DC) · **WebGPU (0 errors)**: `low` **249.3 FPS** (`81` DC), `medium` **143.6 FPS** (`192` DC) · Concurrent `3k` `Pebble-3L`: **186.9 FPS** (`56.9 s`) · Cold boot: **3.65 s** | [`low-end-report.md`](results/runs/low-end-report.md) | **PASS** |
| **Integrated GPU (Current Pass, `4×` CPU)** | `AMD Radeon(TM) Graphics` (`0x1681`, WebGL2) | **Emulated CPU** | `ultra-low` **90.3 FPS** (`60` DC) · `low` **73.3 FPS** mean (24/25 ≥ 45; 1 spike `28.4 FPS`) · Concurrent `3k` `Pebble-3L`: **53.7 FPS** (`56.3 s`) · Cold boot: **9.77 s** | [`low-end-report.md`](results/runs/low-end-report.md) | **PASS (1 dip)** |
| **Integrated GPU (Historical R1p)** | `AMD Radeon 680M` (`0x1681`, `1920×1080`) | Real HW | WebGL2 Low **41.3–94.2 FPS** · WebGPU Low **125.3–140.6 FPS** · Preset S **28,547 tok/s** | [`04-igpu-radeon680m.json`](results/runs/logs/r1p/04-igpu-radeon680m.json) | **ARCHIVED** |

### Delivery, Brotli & Offline Service Worker
*Served via local `apps/bench/scripts/serve-brotli.mjs` (precompressed `.br`, `COOP: same-origin`, `COEP: require-corp`, `Cache-Control: public, max-age=31536000, immutable` on `/assets/`). Full table in [`results/runs/low-end-report.md`](results/runs/low-end-report.md).*
- **P0 (`1×` local)**: cold first visit **3.23 s** (`466 KB` wire) · second visit **1.80 s** (**`202 B`** wire) · **offline (`offline: true`) 1.88 s (`0 B` wire, 400 R1 shards)**.
- **P1 (`4×` local)**: cold **7.78 s** · second visit **6.33 s** (`202 B` wire).
- **P2 (`6×` Slow 4G)**: cold **12.73 s** *(down from 19.46 s uncompressed)* · second visit **10.26 s** (`202 B` wire).

### CPU Compatibility Mode Curriculum & Elder Pebble
*Source: [`results/runs/cpu-curriculum-elder-pebble.json`](results/runs/cpu-curriculum-elder-pebble.json) — Ryzen 7 6800HS, Chrome Web Workers, SAB + Atomics, auto-tuned `4T`, `B=8, T=64`, full General VAL (`214,528` tokens, `bpe1024-v2`). WebGPU presets and gates remain unchanged.*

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

[Low-end performance report](results/runs/low-end-report.md) records full per-spot tables, allocation-churn GC traces, cold/warm/offline boot timings, and reproduction commands.

### Tier Budgets & Dual-Backend Uncapped PERF1 (RTX 3050 Laptop GPU, 1920×1080)
*Source: [`results/runs/logs/r1p/03-perf-both-backends.json`](results/runs/logs/r1p/03-perf-both-backends.json) — Headed `Chrome/158.0.8127.109`, `--disable-gpu-vsync --disable-frame-rate-limit`, 5 s warm-up, `NVIDIA GeForce RTX 3050 Laptop GPU` (`0x25a2`). Budgets: Low $\le 120$ calls / $\le 150\text{k}$ tris; Medium $\le 250$ / $\le 400\text{k}$; High $\le 500$ / $\le 900\text{k}$. Earlier 4–13 FPS High-tier figures are **WebGPU backend, superseded**.*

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
*Source: [`results/runs/logs/r1p/04-igpu-radeon680m.json`](results/runs/logs/r1p/04-igpu-radeon680m.json)*
- **WebGL2 (Auto)**: Low **41.3–94.2 FPS** (`10.6–24.2 ms`), Medium **68.8–77.5 FPS** (`12.9–14.5 ms`).
- **WebGPU**: Low **125.3–140.6 FPS** (`7.1–8.0 ms` post-compile), Medium **97.4–122.0 FPS** (`8.2–10.3 ms`).
- **Preset S Training (Camp Visible, Low tier)**: **28,547 tok/s** (`71.74 ms/step`).

### Measured ML & Runtime Benchmarks (NVIDIA RTX 3050 Laptop GPU)

| Benchmark | Configuration | Measured Result | Source | Status |
| :--- | :--- | :--- | :--- | :---: |
| **Camp Governor (Preset S)** | 128/4/4/512, B=16, T=128, 3 repeats | Headless: **68,526 tok/s** \| Camp Default (30 fps): **68,369 tok/s (99.8%)** \| Uncapped High: **66,629 tok/s (97.2%)** | [`05-camp-governor.json`](results/runs/logs/r1p/05-camp-governor.json) | **PASS** |
| **Beat 5 Camp (v2 World, 3 Real-UI Runs)** | Scout, 1,500 steps, val/125, 170 pages | **3/3 PASS** Loom KN Bigram (`4.485–4.524`), **2/3 PASS** Trigram (`4.272–4.318`), `bestVal 4.237–4.383` @ steps `1,375–1,500`, **40.0–41.2 s** | [`06-beat5-new-world-3runs.json`](results/runs/logs/r1p/06-beat5-new-world-3runs.json) | **PASS** |
| **Randomised 3-Swap Leak Quest** | 158 pages, 3 seeded random 37-page swaps | Real UI 5/5 verdicts: mean `Δval = -0.441`, `Δsealed = -0.036`; post-purge 37 fresh pages `Δsealed = +0.0204` vs base V | [`01g-random-swap-ui.jsonl`](results/runs/logs/r1p/01g-random-swap-ui.jsonl) | **PASS** |
| **Austen Adaptation (25% Replay)** | Elder-H → *Pride & Prejudice*, 100 steps, LR `3e-4` | Austen Held-Out: `3.6607 → 3.0445` nats \| Gen VAL Drift: `+0.0923` nats (`<= 0.10`) \| `0/9,000` verbatim windows | [`results/latest.json`](results/latest.json) | **PASS** |
| **Austen Adaptation (0% Replay)** | Elder-H → *Pride & Prejudice*, 100 steps, LR `3e-4` | Austen Held-Out: `3.6607 → 2.9804` nats \| Gen VAL Drift: `+0.2946` nats | [`results/latest.json`](results/latest.json) | **DRIFT** |
| **KV-Cache Generation Parity** | 200 tokens (Scout / Elder-H) | Scout RelErr: $4.363 \times 10^{-7}$ \| Elder-H RelErr: $1.903 \times 10^{-6}$ | [`docs/KV_CACHE_ARCHITECTURE.md`](KV_CACHE_ARCHITECTURE.md) | **PASS** |
| **Masked Gradient Parity** | Preset C, 40% masking | Worst group `blocks.1.W2` RelErr: $1.370 \times 10^{-6}$ | [`results/latest.json`](results/latest.json) | **PASS** |
| **Fast 4G Cold-Cache Load** | 1.5 Mbps, 40 ms RTT, Brotli | Controllable + first harvestable R1 page: **7.81 s** (`1.33 MB` wire); full corpus arrives ~27–29 s | [`docs/R1D_PROVENANCE_LEDGER.md`](R1D_PROVENANCE_LEDGER.md) | **PASS** |

---

## 🧵 N-Gram vs Transformer Crossover & Observatory

*Source: [`results/latest.json`](results/latest.json) & [`docs/R1D_PROVENANCE_LEDGER.md`](R1D_PROVENANCE_LEDGER.md) (General VAL, 214,980 tokens, `bpe1024-v2`).*

| Data Size | KN Bigram (nats/tok) | KN Trigram (nats/tok) | KN Trigram (nats/char) | Scout 3k (nats/char) | Elder-H 12k (nats/char) |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **25k** | 5.4667 | 5.4935 | 2.3771 | NOT MEASURED | — |
| **100k** | 4.7220 | 4.5748 | 1.9796 | NOT MEASURED | — |
| **174k (Camp)** | 4.5195 | 4.3125 | 1.8660 | 2.0070 (10-seed mean) | — |
| **400k** | 4.3227 | 4.0398 | 1.7481 | NOT MEASURED | — |
| **Full TRAIN (2.08M)** | 4.0180 | 3.5286 | 1.5269 | NOT MEASURED | **1.3673** (`3.1598` nats/tok) |

- **Observatory Head Analysis (Canonical Elder-H, 200 random VAL windows, $T = 128$)**: 6 of 16 heads pass the strict local-window threshold (`L0H2`, `L0H3`, `L2H0`, `L2H1`, `L2H3`, `L3H3`); within that group, `L0H2` and `L0H3` carry the **previous-token-leaning** badge ($\ge 0.30$ mean previous-token attention and $\ge 8\times$ causal chance).
