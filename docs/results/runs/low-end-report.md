# Low-End Laptop Performance & CPU-Throttle Emulation Report

## Environment & Provenance

- **Host CPU**: AMD Ryzen 7 6800HS with Radeon Graphics (16 logical processors)
- **Chrome**: `Chrome/159.0.8154.108` · Viewport `1366 × 768`, DPR `1`
- **Active GPU used by Chrome**: `ANGLE (NVIDIA, NVIDIA GeForce RTX 3050 Laptop GPU (0x000025A2) Direct3D11 vs_5_0 ps_5_0, D3D11)` (WebGL2 backend). Windows `HKCU\Software\Microsoft\DirectX\UserGpuPreferences` reports `chrome.exe = GpuPreference=2` (High Performance / RTX 3050). **All GPU timings below reflect the RTX 3050, NOT the Radeon 680M iGPU.**
- **Emulation vs Real Hardware**:
  - **P0** (`1×` CPU, `auto` renderer): **Real hardware** (RTX 3050 + unthrottled Ryzen 7 6800HS).
  - **P1** (`4×` CPU, forced `WebGL2`) & **P2** (`6×` CPU, forced `WebGL2`): **Emulated CPU** via CDP `Emulation.setCPUThrottlingRate`. **CDP does NOT throttle GPU hardware** — JS/main-thread/worker costs reflect a 4×–6× slower CPU, while GPU fragment/vertex costs still reflect the RTX 3050.
- **Network emulation profiles**: Fast 4G (`4 Mbps` down / `3 Mbps` up / `60 ms` RTT), Slow 4G (`1.6 Mbps` down / `750 kbps` up / `150 ms` RTT). Localhost serves uncompressed JS/text; production CDN serves Brotli/Gzip precompressed assets.

---

## 1. Startup, Bundle Sizes & Cold-Start Results

By extracting the 2.37 MB raw embedded Shakespeare & Austen plain-text corpora (`shakespeareCorpus.ts` 1,616 KB + `prideAndPrejudiceCorpus.ts` 754 KB) out of the browser bundle into precompressed static assets under `apps/game/public/data/` (Node scripts stay 100% untouched via a case-insensitive browser-only Vite plugin alias), making `CharBigramModel` and `ShakespeareDictionary` lazy-init, and moving the GPU micro-benchmark off the critical path:

| Critical JS Asset | Before Raw | Before Gzip | Before Brotli | After Raw | After Gzip | After Brotli |
|---|---:|---:|---:|---:|---:|---:|
| Entry (`index-*.js`) | 1,960,652 B | 720,692 B | 596,046 B | **290,294 B** | **85,770 B** | 73,657 B |
| Game Bootstrap (`gameWorldBootstrap-*.js`) | 2,996,239 B | 874,254 B | 725,576 B | **1,847,005 B** | **488,567 B** | **353,015 B** |
| **Combined Critical JS** | **4,956,891 B** | **1,594,946 B** | **1,321,622 B** | **2,137,299 B** | **574,337 B (`0.55 MiB`)** | **426,672 B** |

> Target `<= 1.2 MB` gzip: **PASS (`574 KB` gzip — 52% below target)**.

Extracted static corpora fetched on demand before `ShardWorld` construction (Node untouched):
- `apps/game/public/data/starter_train_500p.txt` (`1,218,057 B` raw)
- `apps/game/public/data/starter_val_text.txt` (`379,951 B` raw)
- `apps/game/public/data/pride_and_prejudice.txt` (`757,473 B` raw)

### Cold Start & Network Matrix (1 Fresh Profile / Cell, RTX 3050 WebGL2)

| Profile | Network | Controllable (s) | First Harvestable Shard (s) | Wire Bytes (CDP) | Spawn Heap (MiB) | Harvestable Shards |
|---|---|---:|---:|---:|---:|---:|
| P0 (1×) | Local | **5.02 s** *(prev 6.05)* | 5.02 s | 4,127,815 | 128.8 | 400 |
| P0 (1×) | Fast 4G | **8.93 s** *(prev 8.37)* | 8.93 s | 2,026,511 | 131.7 | 400 |
| P0 (1×) | Slow 4G | **13.11 s** *(prev 12.87)* | 13.11 s | 2,026,511 | 151.8 | 400 |
| P1 (4×) | Local | **8.21 s** *(prev 8.83 / old 26.2)* | 8.21 s | 4,127,815 | 86.2 | 400 |
| P1 (4×) | Fast 4G | **11.58 s** *(prev 12.12)* | 11.58 s | 3,602,489 | 87.3 | 400 |
| P1 (4×) | Slow 4G | **15.76 s** *(prev 17.08)* | 15.76 s | 2,026,511 | 82.8 | 400 |
| P2 (6×) | Local | **12.09 s** *(prev 14.71)* | 12.09 s | 4,127,815 | 87.9 | 400 |
| P2 (6×) | Fast 4G | **15.27 s** *(prev 17.13)* | 15.27 s | 4,127,815 | 87.9 | 400 |
| P2 (6×) | Slow 4G | **19.46 s** *(prev 24.55)* | 19.46 s | 2,026,511 | 84.8 | 400 |

### Shard Availability Audit

- `createWorldState(42)` creates all `2,280` shard metadata records synchronously, while **only the `400` Region 1 (`meadow_of_verse`) shards are visible and harvestable** until the validated 37-work corpus (`/data/world_corpus_37works.txt`) finishes loading (`isShardHarvestable`).
- The original harness printed `2,280` because it read `worldState.shards.length` instead of filtering by `isShardHarvestable`. The README description (`400` Region 1 shards initially) is accurate.

---

## 2. Per-Frame Chrome Trace Breakdown (P2 `ultra-low`, 6× CPU Throttle, RTX 3050 WebGL2)

Measured over **113 frames / 3,037.75 ms** (`22,318` trace events):

| Function Group | ms / frame | Exclusive Trace Category | Total ms (capture) |
|---|---:|---|---:|
| `render submission` | **18.562 ms** | `scripting: animate` | 6,732.39 ms |
| `shards` | 1.155 ms | `style/layout` | 196.88 ms |
| `environment` | 0.443 ms | `render` | 104.53 ms |
| `world` | 0.212 ms | `scripting` (other) | 86.06 ms |
| `stats` | 0.203 ms | `GC` | 73.43 ms |
| `terrain` | 0.150 ms | `scripting: e` | 23.20 ms |
| `ShardHUD` | 0.019 ms | `scripting: tick` | 10.51 ms |
| `HUD` | 0.016 ms | `scripting: worker.onmessage` | 7.79 ms |
| `camera` | 0.009 ms | `scripting: Dt` | 3.86 ms |

Main-thread render submission (`18.56 ms/frame`) accounts for **> 89%** of frame cost on P2 `ultra-low`; React HUD/ShardHUD updates are now negligible (`0.035 ms/frame` combined) thanks to 10 Hz throttling and change detection.

---

## 3. Full 3-Repeat Photo-Spot Matrix (21 Cold Starts, RTX 3050 WebGL2)

Budgets: `ultra-low <= 70 DC / <= 90k tris / >= 30 FPS`, `low <= 120 DC / <= 150k tris / >= 30–45 FPS`, `medium <= 250 DC / <= 400k tris / >= 45 FPS`.

| Profile | Emulated CPU? | Tier | GPU (WebGL2) | Mean FPS ± std | Worst p95 ms | Max DC | Max Tris | Pre-GC Peak MiB | Post-GC Live MiB | Budget |
|---|---|---|---|---:|---:|---:|---:|---:|---:|---|
| **P2** (6×) | Emulated CPU | `ultra-low` | RTX 3050 | **62.9 ± 5.7** | **27.8** | **60** | 50,892 | 149.7 | **14.9** | **PASS** |
| **P2** (6×) | Emulated CPU | `low` | RTX 3050 | **53.3 ± 6.2** | **34.6** | **87** | 57,924 | 114.0 | **15.4** | **PASS** |
| **P1** (4×) | Emulated CPU | `ultra-low` | RTX 3050 | **109.6 ± 9.9** | **13.9** | **60** | 50,892 | 149.9 | **15.1** | **PASS** |
| **P1** (4×) | Emulated CPU | `low` | RTX 3050 | **93.0 ± 9.9** | **20.8** | **87** | 57,828 | 114.3 | **15.5** | **PASS** |
| **P0** (1×) | Real HW | `ultra-low` | RTX 3050 | **144.1 ± 0.1** | **7.1** | **60** | 50,892 | 190.5 | **16.7** | **PASS** |
| **P0** (1×) | Real HW | `low` | RTX 3050 | **144.1 ± 0.1** | **7.1** | **86** | 57,748 | 156.0 | **17.2** | **PASS** |
| **P0** (1×) | Real HW | `medium` | RTX 3050 | **144.3 ± 0.0** | **7.1** | **253** *(+3)* | 330,156 | 157.5 | **18.5** | **FAIL (DC)** |

### Per-Spot Breakdown (Across 3 Repeats)

| Profile | Tier | `ridge_sunrise` | `meadow_golden_hour` | `river_midday` | `camp_dusk` | `border_blue_hour` |
|---|---|---|---|---|---|---|
| **P2** | `ultra-low` | 70.1 FPS · p95 21.0 · **18 DC** · 28k | 62.1 FPS · p95 27.8 · 32 DC · 44k | 63.7 FPS · p95 21.0 · 34 DC · 46k | 53.4 FPS · p95 27.8 · 60 DC · 51k | 65.4 FPS · p95 20.9 · 34 DC · 47k |
| **P2** | `low` | 43.6 FPS · p95 34.6 · 87 DC · 52k | 57.3 FPS · p95 27.8 · 38 DC · 57k | 56.9 FPS · p95 27.8 · 41 DC · 58k | 50.0 FPS · p95 27.8 · 66 DC · 57k | 58.7 FPS · p95 27.8 · 39 DC · 55k |
| **P1** | `ultra-low` | 122.8 FPS · p95 13.9 · **18 DC** · 28k | 111.5 FPS · p95 13.9 · 32 DC · 44k | 107.6 FPS · p95 13.9 · 33 DC · 46k | 94.3 FPS · p95 13.9 · 60 DC · 51k | 111.9 FPS · p95 13.9 · 34 DC · 47k |
| **P1** | `low` | 79.8 FPS · p95 14.1 · 87 DC · 52k | 97.9 FPS · p95 20.8 · 38 DC · 57k | 96.3 FPS · p95 13.9 · 40 DC · 58k | 85.1 FPS · p95 18.1 · 66 DC · 57k | 106.0 FPS · p95 13.9 · 39 DC · 55k |
| **P0** | `ultra-low` | 144.1 FPS · p95 7.1 · **18 DC** · 28k | 144.1 FPS · p95 7.1 · 32 DC · 44k | 144.2 FPS · p95 7.1 · 33 DC · 46k | 144.2 FPS · p95 7.1 · 60 DC · 51k | 144.0 FPS · p95 7.1 · 34 DC · 47k |
| **P0** | `low` | 144.2 FPS · p95 7.1 · 86 DC · 52k | 144.0 FPS · p95 7.1 · 37 DC · 57k | 144.2 FPS · p95 7.1 · 39 DC · 58k | 144.2 FPS · p95 7.1 · 65 DC · 57k | 144.2 FPS · p95 7.1 · 39 DC · 55k |
| **P0** | `medium` | 144.3 FPS · p95 7.1 · **253 DC** · 301k | 144.3 FPS · p95 7.1 · 169 DC · 289k | 144.3 FPS · p95 7.1 · 187 DC · 300k | 144.3 FPS · p95 7.1 · 213 DC · 310k | 144.4 FPS · p95 7.1 · 183 DC · 330k |

`renderer.info` snapshot: `ultra-low` = 73–76 geometries, 35 textures; `low` = 84 geometries, 35 textures; `medium` = 174–175 geometries, 37 textures. Approximate VRAM model = `212–213 MiB`.

### 3-Loop Heap Curve (P2 `ultra-low`, Repeat 1, RTX 3050 WebGL2)

| Loop | `ridge_sunrise` | `meadow_golden_hour` | `river_midday` | `camp_dusk` | `border_blue_hour` | Loop Max (Pre-GC) | Post-GC Live Heap |
|---|---:|---:|---:|---:|---:|---:|---:|
| 1 | 132.3 MiB | 140.9 MiB | 114.8 MiB | 127.0 MiB | 146.4 MiB | 146.4 MiB | — |
| 2 | 128.8 MiB | 134.0 MiB | 139.1 MiB | 124.6 MiB | 139.2 MiB | 139.2 MiB | — |
| 3 | 119.3 MiB | 124.2 MiB | 129.3 MiB | 139.5 MiB | 122.1 MiB | 149.7 MiB | **14.9 MiB** *(beforeGC 90.0 MiB)* |

No leak: after GC, live JS heap is **`14.1–18.5 MiB`** across every single profile and tier. Higher pre-GC sampled peaks (`114–191 MiB`) reflect normal V8 young/old-space garbage generated during rapid unthrottled WebGL2 render submission before a major GC sweep.

---

## 4. Full 1,500-Step Concurrent Training + 3D World Render (Pebble-3L `137k`, RTX 3050 WebGL2)

| Profile | Focus Training | Chosen Tier (Provisional-Low) | Threads | Completed | Train `ms/step` | Actual Wall Time | Game FPS | FPS-Floor Dip? | Paused? |
|---|---|---|---:|---:|---:|---:|---:|---|---|
| **P1** (4× CPU) | Off | `ultra-low` | 2 | 1,500 / 1,500 | **29.31 ms** | **44.0 s** | **86.5 FPS** | No | **No** |
| **P1** (4× CPU) | **On** | `ultra-low` | 2 | 1,500 / 1,500 | **26.33 ms** | **39.5 s** | **28.7 FPS** *(30 cap)* | No | **No** |
| **P2** (6× CPU) | Off | `ultra-low` | 2 | 1,500 / 1,500 | **35.07 ms** | **52.6 s** | **46.1 FPS** | Yes (recovered) | **No** |
| **P2** (6× CPU) | **On** | `ultra-low` | 2 | 1,500 / 1,500 | **34.95 ms** | **52.4 s** | **28.6 FPS** *(30 cap)* | No | **No** |

---

## 5. Five-Seed Pebble-3L Compatibility Gate Check (`174,151` Train / `214,980` General VAL)

Compatibility threshold: **`4.6695 nats/token`** (vault KN Bigram `4.5195` + `0.15` safety margin; WebGPU Beat-5 gate untouched).

| Seed | Best VAL (nats/tok) | Final VAL (nats/tok) | Margin vs `4.6695` | Wall Time (s) | Pass? |
|---:|---:|---:|---:|---:|---|
| 42 | 4.6163 | 4.6163 | +0.0532 | 65.30 s | **PASS** |
| 101 | 4.5754 | 4.5754 | +0.0941 | 64.19 s | **PASS** |
| 202 | 4.6014 | 4.6014 | +0.0681 | 64.26 s | **PASS** |
| 303 | 4.6005 | 4.6005 | +0.0690 | 65.30 s | **PASS** |
| 404 | 4.5804 | 4.5804 | +0.0891 | 64.38 s | **PASS** |
| **Summary** | **Mean 4.5948** (min **4.5754**, max **4.6163**) | **Spread 0.0409** | **Worst +0.0532** | ~64.7 s avg | **5 / 5 PASS** |

---

## 6. Contact Sheets

- RTX 3050, P2 `ultra-low`: [low-end-P2-ultra-low.png](../../screenshots/low-end-P2-ultra-low.png)
- RTX 3050, P2 `low`: [low-end-P2-low.png](../../screenshots/low-end-P2-low.png)

---

## 7. Follow-Up Pass (Branch `perf/low-end-pass`)

### A. Harness Hardening & Uncapped `medium` Fix
- Added `--gpu=integrated|discrete`, `--uncapped` (`--disable-gpu-vsync --disable-frame-rate-limit`), `--brotli`, `--check-gpu-only`, and display/rAF refresh-rate probing to `apps/bench/scripts/run-low-end-harness.mjs`.
- **Strict GPU guard verified**: running `node scripts/run-low-end-harness.mjs --gpu=integrated --check-gpu-only` while Windows `HKCU\Software\Microsoft\DirectX\UserGpuPreferences` still pins `chrome.exe` to `GpuPreference=2` (RTX 3050) **aborts cleanly with exit code `1`** and prints the exact mismatched renderer string.
- **Medium tier fix**: tuned `QUALITY_TIER_TABLE.medium.drawDistance` `360 → 300` and `terrainLod1Distance` `200 → 185` in `packages/engine/src/capability/qualityTiers.ts`.
- **P0 `medium` uncapped (3 repeats, RTX 3050 WebGL2, `Chrome/159.0.8154.108`, `vsyncCapped=false`, `rAF probe 43.3 Hz`)**:
  - **Mean FPS**: **`293.1 ± 25.6` FPS** · Worst p95 **`6.3 ms`** · Max DC **`214 / 250`** *(was `253`)* · Max Tris **`281,260 / 400k`** · **PASS (5/5 spots)**.
  - Per-spot DC / tris / FPS (rep 1–3): `ridge_sunrise` `214 DC / 263k / 257–279 FPS`, `meadow_golden_hour` `138 DC / 251k / 265–320 FPS`, `river_midday` `148 DC / 265k / 302–325 FPS`, `camp_dusk` `171 DC / 260k / 294–313 FPS`, `border_blue_hour` `145 DC / 281k / 249–312 FPS`.

### B. Integrated GPU (Real AMD Radeon 680M, `0x1681`, `Chrome/159.0.8154.108`, `1366×768`, Uncapped, Brotli)
Active GPU verified via `--check-gpu-only --gpu=integrated` after temporarily toggling `HKCU\Software\Microsoft\DirectX\UserGpuPreferences` (`C:\Program Files\Google\Chrome\Application\chrome.exe`) from `GpuPreference=2;` to `GpuPreference=1;` (always restored to `GpuPreference=2;` in `finally`):
- **GPU string (WebGL2)**: `ANGLE (AMD, AMD Radeon(TM) Graphics (0x00001681) Direct3D11 vs_5_0 ps_5_0, D3D11)`
- **GPU string (WebGPU)**: `amd rdna-2`

| Profile | Emulated? | Tier | Backend | Mean FPS ± std | Worst p95 ms | Max DC / Budget | Max Tris / Budget | Post-GC Live MiB | Status |
|---|---|---|---|---:|---:|---:|---:|---:|---|
| P0 (`1×` CPU) | Real HW | `ultra-low` | WebGL2 (Auto) | **249.1 ± 24.7** | **7.6** | **60 / 70** | 50,892 / 90k | 17.3 | **PASS** |
| P0 (`1×` CPU) | Real HW | `low` | WebGL2 (Auto) | **194.4 ± 20.5** | **11.2** | **86 / 120** | 57,748 / 150k | 17.5 | **PASS** |
| P0 (`1×` CPU) | Real HW | `medium` | WebGL2 (Auto) | **180.3 ± 19.8** | **10.3** | **214 / 250** | 281,260 / 400k | 18.1 | **PASS** |
| P1 (`4×` CPU) | Emulated CPU | `ultra-low` | WebGL2 | **90.3 ± 10.4** | **30.7** | **60 / 70** | 50,892 / 90k | 15.0 | **PASS** |
| P1 (`4×` CPU) | Emulated CPU | `low` | WebGL2 | **73.3 ± 12.5** | **67.6** *(1 spike)* | **87 / 120** | 57,828 / 150k | 15.5 | **24/25 ≥ 45** |

- **Cold starts (Brotli, `ultra-low`)**: `1×` = **`3.65 s`** (`467,230 B` wire, `400` shards); `4×` = **`9.77 s`** (`467,230 B` wire, `400` shards).
- **Concurrent `3,000`-step `Pebble-3L` (`4T`, `ultra-low`)**: `1×` = **`56.9 s`** (`18.96 ms/step`, **`186.9 FPS`**, `floorDip: false`); `4×` = **`56.3 s`** (`18.77 ms/step`, **`53.7 FPS`**, `floorDip: false`).
- **Diagnosis of `P1 low` single dip**: `low` runs at **`194.4 FPS`** at `1×` CPU vs **`73.3 FPS`** at `4×` CPU (`2.65×` drop from CPU throttle alone while GPU stayed identical) — **CPU-bound, NOT GPU fill-rate bound**. Only 1 of 25 samples (`camp_dusk`, loop 1, rep 3) spiked to `28.4 FPS` (`p95 67.6 ms`).
- **WebGPU validation bug found & fixed on `amd rdna-2`**:
  - Before fix: `foliageSystem.ts` created `InstancedMesh` capacities of `2,500–6,000` (`160,000 B > 65,536 B` WebGPU `maxUniformBufferBindingSize`), causing **`7,491` validation errors on `low`** (`maxHitch 1,347.6 ms`) and **`10,975` on `medium`** (`maxHitch 1,324.9 ms`). WebGL2 had `0` errors (`maxHitch 425.9–459.2 ms`).
  - Fix: capped all 4 `FoliageSystem` `InstancedMesh` capacities and `setQuality()` counts to `<= 1,000` (`64,000 B <= 65,536 B`) and aligned `qualityTiers.ts` (`medium`/`high`).
  - After fix (re-verified on real `amd rdna-2`): **`low` = `249.3 FPS`, `81` DC, `71,305` tris, `errCount: 0`**; **`medium` = `143.6 FPS`, `192` DC, `260,095` tris, `errCount: 0`**.

### C. 60-Second Walk Allocation Churn (`P2 ultra-low`, `6×` CPU Throttle, RTX 3050 WebGL2)
Fixes applied: hoisted color constants & reused state object in `TimeOfDayController.getState()`; reused `scratchCamTarget` in `World.updateCamera()`; pooled numeric-keyed chunk strings and reused `Set`/array scratch buffers in `TerrainManager.update()`; throttled `TerrainStatsOverlay.update()` to 5 Hz with dirty checks.

| Metric | Before (`6×`) | After Engine (`6×`) | After WebAudio Pool (`6×`) | After WebAudio Pool (`1×`) |
|---|---:|---:|---:|---:|
| Frames Rendered (60 s) | 2,734 | 2,723 | **3,093** | **22,726** (~379 FPS) |
| Walk Peak Heap (MiB) | 48.3 | 47.2 | **44.9** | **51.1** |
| Post-GC Live Heap (MiB) | 14.9 | 14.9 | **14.9** | **18.5** |
| Minor / Major GC Count | 1,794 / 3 | 1,846 / 4 | **1,778 / 3** | **919 / 1** |
| Total GC Time (ms) | 1,519.65 | 1,630.87 | **1,326.70** | **225.05** |
| Max MajorGC Pause (ms) | **28.18** | **16.57** | **17.98** | **3.76** |
| GC Pauses `> 8 ms` | 3 | 2 | **1** *(≤ 1 PASS)* | **0** *(0 PASS)* |

*rAF probe fix: previously `probeDisplayRefreshHz()` ran immediately after `waitForControllableGame()` while shader compilation and initial chunk streaming saturated the main thread, yielding a transient `23.12 ms` (`43.3 Hz`) median during an uncapped `293 FPS` run. Moved `probeDisplayRefreshHz()` post-warmup with a 1,000 ms steady-state sample and `spreadRatio < 0.08` refresh-lock detection (`likelyVsyncLocked`).*

### D. Brotli Delivery & Service Worker Offline Cache (`apps/bench/scripts/serve-brotli.mjs`, `apps/game/public/sw.js`)
Measured via local `serve-brotli.mjs` serving precompressed `.br` assets from `apps/game/dist` (`Content-Encoding: br`, `COOP: same-origin`, `COEP: require-corp`, `Cache-Control: public, max-age=31536000, immutable` on `/assets/`):
- `gameWorldBootstrap-*.js`: `1,848,403 B` raw → **`353,603 B` br** (`-80.9%`)
- `index-*.css`: `44,153 B` raw → **`6,296 B` br** (`-85.7%`)
- `cpuWasm.worker-*.js`: `61,696 B` raw → **`8,395 B` br** (`-86.4%`)
- `tinygpt_simd.wasm`: `7,513 B` raw → **`2,656 B` br** (`-64.6%`)
- `starter_train_500p.txt`: `1,218,057 B` raw → **`391,014 B` br** (`-67.9%`)

| Profile | Visit Mode | Controllable (s) | Wire Bytes | Cache/SW Hits | Harvestable Shards |
|---|---|---:|---:|---:|---:|
| P0 (1× local) | First visit (cold) | **3.23 s** *(target <= 5 s)* | 466,168 B | 18 / 25 | 400 |
| P0 (1× local) | Second visit (SW+cache) | **1.80 s** | **202 B** | 23 / 24 | 400 |
| P0 (1× local) | **Offline** (`offline: true`) | **1.88 s** | **0 B** | 23 / 23 | 400 |
| P1 (4× local) | First visit (cold) | **7.78 s** *(target <= 8 s)* | 112,160 B | 19 / 25 | 400 |
| P1 (4× local) | Second visit (SW+cache) | **6.33 s** | **202 B** | 23 / 24 | 400 |
| P2 (6× local) | First visit (cold) | **12.20 s** | 81,854 B | 21 / 25 | 400 |
| P2 (6× local) | Second visit (SW+cache) | **10.86 s** | **202 B** | 23 / 24 | 400 |
| P2 (6× Slow 4G) | First visit (cold) | **12.73 s** *(prev 19.46 s)* | 112,160 B | 19 / 25 | 400 |
| P2 (6× Slow 4G) | Second visit (SW+cache) | **10.26 s** | **202 B** | 23 / 24 | 400 |

### E. CPU/WASM Thread Scaling & N-Gram Crossover (Real Chrome Web Workers, SAB + Atomics)
Earlier 5-seed runs took `~64.7 s` (vs `~19–22 s`) because `runPebbleSeeds()` in `apps/bench/scripts/run-low-end-harness.mjs` hardcoded `maxThreads: 1` (`42.09 ms/step`).

| Preset | Params | 1T `ms/step` (tok/s) | 2T `ms/step` (tok/s) | 4T `ms/step` (tok/s) | 4T Speedup |
|---|---:|---:|---:|---:|---:|
| **Pebble-3L** (`48/3/3/192`, `T=64`) | 137,136 | 42.09 (12,163) | 23.65 (21,650) | **14.86 (34,444)** | **2.83×** |
| **Pebble-XL** (`64/4/4/256`, `T=64`) | 269,696 | 76.26 (6,714) | 39.65 (12,912) | **21.92 (23,363)** | **3.48×** |

Measured crossover on General VAL (`214,980` tokens, `bpe1024-v2`, `B=8, T=64`, `4T`, 16 val batches; README KN baselines: `174k` Bigram **`4.5195`**, Trigram **`4.3125`**; `400k` Bigram **`4.3227`**, Trigram **`4.0398`**):

| Preset | Vault | Steps | Seed | Best VAL (nats/tok) | nats/char | Wall (4T) | Est. 4C 2.5 GHz (3T)* | vs KN Bigram | vs KN Trigram |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Pebble-3L | 174k | 3,000 | 101 | **4.4143** | 1.9101 | 43.9 s | ~88 s | **-0.1052 (PASS)** | +0.1018 |
| Pebble-3L | 174k | 3,000 | 202 | **4.4061** | 1.9066 | 38.8 s | ~78 s | **-0.1134 (PASS)** | +0.0936 |
| Pebble-3L | 174k | 6,000 | 42 | **4.3980** *(3k: 4.4736)* | 1.9031 | 85.0 s | ~170 s | **-0.1215 (PASS)** | +0.0855 |
| Pebble-3L | 400k | 12,000 | 42 | **4.0779** *(3k: 4.3098, 6k: 4.1864)* | 1.7646 | 155.1 s | ~310 s | **-0.2448 (PASS)** | +0.0381 |
| **Pebble-XL** | 174k | 6,000 | 42 | **4.2915** *(3k: 4.3943)* | 1.8570 | 136.9 s | ~274 s | **-0.2280 (PASS)** | **-0.0210 (PASS)** |
| **Pebble-XL** | 400k | 12,000 | 42 | **3.8777** *(3k: 4.1764, 6k: 4.0225)* | 1.6779 | 265.3 s | ~531 s | **-0.4450 (PASS)** | **-0.1621 (PASS)** |

*\*Extrapolation assumes `4/3 × 1.52 ≈ 2.0×` slower on a 4-core 2.5 GHz laptop reserving 1 core for main thread (`3T`). Extra seeds beyond those listed: `NOT MEASURED`.*

## 8. Reproduction Commands

```powershell
pnpm typecheck
pnpm build
Set-Location apps/bench
node scripts/run-low-end-harness.mjs --gpu=integrated --check-gpu-only
$env:HARNESS_PROFILE='P0'; $env:HARNESS_TIER='medium'; $env:HARNESS_SPOTS_ONLY='1'; $env:REPEATS='3'; node scripts/run-low-end-harness.mjs --gpu=discrete --uncapped --brotli
$env:REPEATS='3'; $env:HARNESS_SPOTS_ONLY='1'; node scripts/run-low-end-harness.mjs
$env:HARNESS_SEEDS_ONLY='1'; node scripts/run-low-end-harness.mjs
$env:HARNESS_CONCURRENT_ONLY='1'; node scripts/run-low-end-harness.mjs
$env:REPEATS='1'; $env:HARNESS_COLD_ONLY='1'; node scripts/run-low-end-harness.mjs
```
