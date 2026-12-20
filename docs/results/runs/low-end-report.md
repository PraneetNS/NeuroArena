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

## 7. Reproduction Commands

```powershell
pnpm typecheck
pnpm build
Set-Location apps/bench
$env:REPEATS='3'; $env:HARNESS_SPOTS_ONLY='1'; node scripts/run-low-end-harness.mjs
$env:HARNESS_SEEDS_ONLY='1'; node scripts/run-low-end-harness.mjs
$env:HARNESS_CONCURRENT_ONLY='1'; node scripts/run-low-end-harness.mjs
$env:REPEATS='1'; $env:HARNESS_COLD_ONLY='1'; node scripts/run-low-end-harness.mjs
```
