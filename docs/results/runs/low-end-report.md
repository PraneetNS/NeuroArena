# Low-end laptop performance (CPU-throttle emulation)

## Environment and provenance

- Host CPU: AMD Ryzen 7 6800HS with Radeon Graphics, 16 logical processors.
- Chrome: 159.0.8154.108; viewport 1366 × 768, DPR 1.
- **Actual game renderer:** `ANGLE (NVIDIA, NVIDIA GeForce RTX 3050 Laptop GPU (0x000025A2) Direct3D11 vs_5_0 ps_5_0, D3D11)` (WebGL2 in P2). The requested Radeon 680M was not selected during the measured run. Windows Chrome preference read `GpuPreference=2`. These are RTX 3050 results.
- P0 = 1× CPU, auto renderer; P1 = 4× CPU, WebGL2; P2 = 6× CPU, WebGL2. CDP throttles the CPU; it does not emulate the GPU. Spot tests used localhost and a fresh Chrome profile per repeat.
- Before figures below are the prior harness results supplied with the request. That harness checked existence of `window.__game` rather than terrain readiness and used a nonexistent `teleportToPhotoSpot` method. They cannot establish a like-for-like five-spot baseline. The corrected harness calls `setPhotoSpot`, checks controllability, records the active renderer and retains the individual spot samples.

## Startup and bundles

Production builds, bytes (decimal). GPU not applicable to static files.

| Critical JS | Before raw | Before gzip | Before Brotli | After raw | After gzip | After Brotli |
|---|---:|---:|---:|---:|---:|---:|
| Entry | 1,960,652 | 720,692 | 596,046 | 290,294 | 85,585 | 73,657 |
| Game bootstrap | 2,996,239 | 874,254 | 725,576 | 4,199,512 | 1,374,259 | 1,164,096 |
| Combined | 4,956,891 | 1,594,946 | 1,321,622 | 4,489,806 | 1,459,844 | 1,237,753 |

The landing entry no longer imports the world corpus just to compare a save version. The large corpus and renderer are still needed by game bootstrap. Combined critical gzip is about 1.46 MB, above the 1.2 MB target. The reported before 4× cold start was 26.2 s; timing from the old readiness predicate is not directly comparable. The revised timing is marked after rendering a frame with the player's terrain chunk present. The GPU benchmark is deferred, shipped corpus and tokenizer assets start after the playable frame, and optional UI is lazy loaded with idle prefetch.

| Other production JS chunk | Raw | Gzip | Brotli |
|---|---:|---:|---:|
| trainerFactory | 194,517 | 41,420 | 34,957 |
| GPU trainer worker | 132,404 | 31,272 | 27,080 |
| Workbench | 104,380 | 24,995 | 21,341 |
| CodexModal | 87,998 | 22,076 | 18,189 |
| CPU WASM worker | 61,696 | 9,977 | 8,395 |
| Deferred ML index | 57,816 | 19,105 | 16,605 |
| OracleModal | 50,769 | 11,391 | 9,883 |
| ObservatoryModal | 49,873 | 12,455 | 10,825 |
| RealRuntime | 31,694 | 10,747 | 9,623 |
| UILabGallery | 22,396 | 6,223 | 5,387 |
| pca | 15,356 | 6,089 | 5,343 |
| ngramWorker | 14,967 | 4,548 | 3,915 |
| leakQuest | 8,535 | 2,705 | 2,476 |
| terrainWorker | 4,402 | 2,252 | 1,887 |
| NumberField | 1,351 | 605 | 516 |
| capabilityWorker | 727 | 365 | 284 |
| browser external | 33 | 53 | 37 |

### Cold start and network emulation

One fresh run per profile/network cell, Chrome 159.0.8154.108, RTX 3050 WebGL2 (including P0 auto fallback). This build contains the new readiness markers, before the subsequent fallback-resource cleanup. Times use navigation-relative performance marks. Wire bytes are CDP's observed completed response bytes at the readiness poll, so early streamed resources can differ depending on connection speed. Heap peak is sampled, not a continuous profiler maximum.

| Profile | Network | Controllable s | First available shard s | Wire bytes | Spawn heap MiB | Harvestable records |
|---|---|---:|---:|---:|---:|---:|
| P0 1× | Local | 6.05 | 6.05 | 4,124,768 | 119.5 | 400 |
| P0 1× | Fast 4G | 8.37 | 8.37 | 2,023,464 | 82.3 | 400 |
| P0 1× | Slow 4G | 12.87 | 12.87 | 2,023,464 | 118.4 | 400 |
| P1 4× | Local | 8.83 | 8.83 | 4,124,768 | 61.0 | 400 |
| P1 4× | Fast 4G | 12.12 | 12.12 | 3,862,105 | 59.3 | 400 |
| P1 4× | Slow 4G | 17.08 | 17.08 | 2,023,464 | 94.1 | 400 |
| P2 6× | Local | 14.71 | 14.71 | 4,124,768 | 97.1 | 400 |
| P2 6× | Fast 4G | 17.13 | 17.13 | 4,124,768 | 97.4 | 400 |
| P2 6× | Slow 4G | 24.55 | 24.55 | 2,023,464 | 94.6 | 400 |

P0 (≤5 s) and P1 (≤8 s) missed their local targets by 1.05 s and 0.83 s. P1's supplied prior estimate was 26.2 s. The old predicate was different, but the new terrain-ready marker is a stronger indicator. The last P2 Slow 4G cell overlapped a local typecheck; treat it as provisional. Three independent repeats per network cell remain necessary for a robust average.

### Shard availability audit

The world generator creates 2,280 records immediately. Only the 400 Meadow of Verse records are harvestable until the validated 37-work corpus is loaded. The UI masks other-region meshes and the harvest function checks `isShardHarvestable`. The old harness used only array length; its reported 2,280 ready shards was an availability measurement error. The revised interaction query also excludes gated shards, so it cannot offer unharvestable prompts. The README description is accurate. The corpus refresh retains the existing canonical asset validation and existing world identity logic.

## Frame performance and draw calls

First corrected P2 smoke run (1 fresh profile, 5 s warm-up, 2 s per spot, RTX 3050 WebGL2). This is an intermediate build before the final grass and post-processing changes.

| Spot | FPS | p95 ms | Calls (≤70) | Tris (≤90k) | Heap MiB | Budget |
|---|---:|---:|---:|---:|---:|---|
| Ridge | 25.0 | 55.6 | 102 | 44,972 | 166.7 | Fail |
| Meadow | 37.6 | 34.7 | 33 | 43,892 | 176.7 | Pass |
| River | 30.9 | 41.8 | 34 | 45,780 | 184.0 | Pass |
| Camp | 19.4 | 90.3 | 61 | 51,036 | 164.6 | Fail FPS/p95 |
| Border | 22.8 | 76.2 | 34 | 47,212 | 178.0 | Fail FPS/p95 |

Mean 27.1 FPS; worst p95 90.3 ms; triangles pass at all five actual spots. Heap and frame targets still fail in this intermediate run. Renderer reported 76–78 geometries, 35 textures, and the existing approximate VRAM model reported 212 MiB (not an actual GPU allocation counter).

The old harness reported P2 19.9–21.6 FPS, p95 90–118 ms, ultra-low 79–90 calls and 176–183 MB heap. Actual spot-level baseline, before-trace breakdown and per-resource peak were not recorded by that harness.

### P2 ultra-low (three cold starts, RTX 3050 WebGL2)

This intermediate three-repeat run preceded the later resource-lifetime cleanup. The first repeat ran three consecutive teleport loops, and repeats 2 and 3 ran one each. Mean FPS across 25 spot samples was **43.8** (standard deviation 7.4), with a worst p95 of **76.4 ms**. The target of 30 FPS was reached in the aggregate. Ridge fell to 25.6 FPS during one sample and some p95 readings exceeded 45 ms. The draw-call budget failed at Ridge.

| Spot | Mean FPS | Min FPS | Worst p95 ms | Max calls / 70 | Max tris / 90k | Max heap MiB | Status |
|---|---:|---:|---:|---:|---:|---:|---|
| Ridge | 33.9 | 25.6 | 76.4 | 104 | 45,164 | 125.5 | Fail |
| Meadow | 42.9 | 36.1 | 48.6 | 35 | 44,084 | 126.4 | Fail p95 |
| River | 48.8 | 40.9 | 34.8 | 36 | 45,972 | 119.1 | Pass |
| Camp | 42.5 | 38.5 | 41.6 | 63 | 51,228 | 129.7 | Pass |
| Border | 50.9 | 48.0 | 34.7 | 36 | 47,404 | 129.5 | Pass |

The prior corrected smoke test had a mean of 27.1 FPS. The final build has a lower sampled maximum JS heap (129.7 MiB vs 184.0 MiB) but still exceeds the 100 MiB target. The triangle budget passes throughout.

| P2 ultra-low loop, RTX 3050 | Ridge | Meadow | River | Camp | Border | Max sampled MiB |
|---|---:|---:|---:|---:|---:|---:|
| 1 | 122.8 | 126.4 | 99.1 | 110.2 | 123.7 | 126.4 |
| 2 | 104.8 | 108.4 | 112.2 | 122.4 | 102.8 | 122.4 |
| 3 | 112.6 | 114.9 | 116.6 | 126.0 | 106.6 | 126.0 |

These end-of-spot samples show no monotonic growth across three loops; they are not continuous heap peaks or proof of absence of leaks. Peak sampling has since been added to the harness.

### Chrome trace (final build, P2, RTX 3050 WebGL2)

CDP `devtools.timeline`, `v8`, and `disabled-by-default-devtools.timeline`; 17,170 events after teleport to Camp. The trace included a one-second settle and a three-second sampling window (110 animation callbacks in the sample). Exclusive classified event durations for the entire capture were:

| Group | Total ms, RTX 3050 |
|---|---:|
| Scripting, animate | 3,724.98 |
| Other scripting | 145.18 |
| Style/layout | 156.76 |
| Render | 97.93 |
| GC | 14.63 |

The trace demonstrates main-thread animation/scripting dominates the classified work. Since the trace includes setup time, dividing these totals by 110 would overstate steady-state per-frame costs. A comparable before trace and finer internal function breakdown remain unavailable.

## Implementation notes

- On auto quality startup, choose one tier below the cached recommendation, or ultra-low without a score. Device memory and four-core caps apply to the recommendation, and the first 60 rendered frames supply a main-thread cost cap. Stable frames permit stepwise promotion; sustained misses demote faster. Manual tier overrides remain supported.
- Terrain dispatch now prevents duplicate in-flight builds, bounds pending jobs, rejects stale responses after eviction, and prioritizes nearer chunks. The ultra-low and medium radius is reduced. Main-thread camera terrain polling waits for the player's ground chunk before allowing input.
- Overlays update at 10 Hz in the world loop, and unchanged HUD state avoids DOM reconstruction. Passive shard scans are budgeted and cache size is bounded. Grass starts at the provisional tier, avoids walking unused instance slots and samples flowers only when the tier enables them. Low tiers bypass the post-processing pass.
- Training can lower auto quality, duty-cycle CPU steps, and pause after sustained frame-floor misses with a visible resume control. Focus Training sets ultra-low and a roughly 30 FPS render cap. Live worker-count resizing remains incomplete; the trainer's existing worker pool and optimizer state are retained.
- The shipped terrain assets are already KTX2/Basis. Model recompression, a measured per-tier total asset-byte inventory, and distant-terrain mesh merging remain outstanding.

## Three-repeat matrix (resource-cleanup build)

These data use the build with environment fallback reuse and resource cleanup. The later night lighting, changed-value shard HUD and legacy prop distance-culling edits require their own validation. P0 matrix runs remained ongoing when this report was committed. A final typecheck for the commit overlapped the end of the P1/start of the P0 matrix; interpret those measurements cautiously.

| Profile | Tier | GPU | Mean FPS | Worst p95 ms | Max calls | Max tris | Sampled heap MiB | Result |
|---|---|---|---:|---:|---:|---:|---:|---|
| P2 | ultra-low | RTX 3050 (WebGL2) | 44.8 | 48.7 | 104 | 51,228 | 132.1 | Fail |
| P2 | low | RTX 3050 (WebGL2) | 44.5 | 41.7 | 109 | 58,068 | 84.6 | Pass |
| P1 | ultra-low | RTX 3050 (WebGL2) | 81.8 | 27.8 | 102 | 51,036 | 133.8 | Fail |
| P1 | low | RTX 3050 (WebGL2) | 77 | 27.8 | 109 | 57,972 | 80 | Pass |

Per-spot values below show the worst calls and triangles across available repeats. Draw/triangle targets are 70/90k, 120/150k and 250/400k.

| Profile | Tier | GPU | Spot | Mean FPS | Worst p95 ms | Calls | Tris | Draw/tri budget |
|---|---|---|---|---:|---:|---:|---:|---|
| P2 | ultra-low | RTX 3050 | ridge_sunrise | 34.1 | 48.7 | 104 | 45,164 | Fail |
| P2 | ultra-low | RTX 3050 | meadow_golden_hour | 48.7 | 34.7 | 35 | 44,084 | Pass |
| P2 | ultra-low | RTX 3050 | river_midday | 48.2 | 34.8 | 36 | 45,972 | Pass |
| P2 | ultra-low | RTX 3050 | camp_dusk | 42.6 | 41.7 | 63 | 51,228 | Pass |
| P2 | ultra-low | RTX 3050 | border_blue_hour | 50.4 | 34.6 | 36 | 47,404 | Pass |
| P2 | low | RTX 3050 | ridge_sunrise | 33.0 | 41.7 | 109 | 52,300 | Pass |
| P2 | low | RTX 3050 | meadow_golden_hour | 49.5 | 27.9 | 39 | 57,108 | Pass |
| P2 | low | RTX 3050 | river_midday | 47.3 | 34.7 | 42 | 58,068 | Pass |
| P2 | low | RTX 3050 | camp_dusk | 41.2 | 41.6 | 67 | 57,596 | Pass |
| P2 | low | RTX 3050 | border_blue_hour | 51.5 | 27.8 | 39 | 55,484 | Pass |
| P1 | ultra-low | RTX 3050 | ridge_sunrise | 61.3 | 20.9 | 102 | 44,972 | Fail |
| P1 | ultra-low | RTX 3050 | meadow_golden_hour | 90.2 | 20.8 | 33 | 43,892 | Pass |
| P1 | ultra-low | RTX 3050 | river_midday | 89.3 | 21.0 | 34 | 45,780 | Pass |
| P1 | ultra-low | RTX 3050 | camp_dusk | 78.0 | 27.8 | 61 | 51,036 | Pass |
| P1 | ultra-low | RTX 3050 | border_blue_hour | 90.3 | 20.9 | 34 | 47,212 | Pass |
| P1 | low | RTX 3050 | ridge_sunrise | 58.6 | 27.8 | 109 | 52,300 | Pass |
| P1 | low | RTX 3050 | meadow_golden_hour | 83.8 | 20.8 | 39 | 57,108 | Pass |
| P1 | low | RTX 3050 | river_midday | 82.0 | 20.8 | 41 | 57,972 | Pass |
| P1 | low | RTX 3050 | camp_dusk | 75.6 | 20.9 | 67 | 57,596 | Pass |
| P1 | low | RTX 3050 | border_blue_hour | 84.8 | 20.8 | 39 | 55,484 | Pass |

### Three-loop heap curves

| Profile | Tier | GPU | Loop 1 peak MiB | Loop 2 peak MiB | Loop 3 peak MiB |
|---|---|---|---:|---:|---:|
| P2 | ultra-low | RTX 3050 | 132.1 | 131.2 | 130.4 |
| P2 | low | RTX 3050 | 84.2 | 77.0 | 78.2 |
| P1 | ultra-low | RTX 3050 | 128.9 | 133.3 | 133.8 |
| P1 | low | RTX 3050 | 75.0 | 78.1 | 80.0 |

Contact sheets (RTX 3050, P2, measured build before night-lighting correction): [ultra-low](../../screenshots/low-end-P2-ultra-low.png) and [low](../../screenshots/low-end-P2-low.png).

## Reproduction commands

From the repository root:

```powershell
pnpm typecheck
pnpm build
Set-Location apps/bench
$env:HARNESS_PROFILE = 'P2'
$env:HARNESS_TIER = 'ultra-low'
$env:HARNESS_SPOTS_ONLY = '1'
$env:REPEATS = '3'
$env:HARNESS_TRACE = '1'
node scripts/run-low-end-harness.mjs
```

The default harness runs P0/P1/P2 tiers with 3 repeats, three back-to-back spot loops for the first low-tier repeat, P1/P2 concurrency with and without focus, local/Fast 4G/Slow 4G cold starts, and five Pebble seeds. Isolated runs support `HARNESS_COLD_ONLY` and `HARNESS_SEEDS_ONLY`; clear the filter environment variables when switching modes. Fast 4G is configured at 4 Mbps download/3 Mbps upload/60 ms latency; Slow 4G at 1.6 Mbps download/750 kbps upload/150 ms latency. Network emulation is applied in CDP, independent of CPU rate.

## Remaining bottlenecks, ranked by observed impact

1. Main-thread animation scripting. The Chrome trace attributes the overwhelming majority of classified event time to `animate`; internal frame groups require finer profiling. Ridge is the worst spot in the measured P2 runs.
2. Ridge draw calls. The ultra-low renderer reports over 100 calls in that view, against a budget of 70, despite only ~45k triangles. Legacy props and instanced groups with no visible shards are candidates for distance culling.
3. Critical startup JS. The entry is smaller, but the terrain/renderer and synchronous world-corpus path still bring the gzip total to ~1.46 MB. Local P1 startup is 8.83 s and Slow 4G P1 is 17.08 s in the one-repeat measurements.
4. Heap footprint. Repeat-loop samples improved from around 184 MiB to around 130 MiB but remain above the 100 MiB target. The heap curve shows no monotonic growth in the observed ultra-low loop, and additional retained-heap profiling is needed.
5. Night visibility. The screenshot contact sheets on the measured build were too dark at Camp and Border. Night ambient and sky lighting were adjusted in source for the next visual verification.

## Outstanding confidence and limitations

A full REPEATS=3 matrix, 1,500-step concurrent timings and pause/focus outcomes, five-seed Compatibility validation (4.6695 nats/token on the supplied 174k vault), integrated-GPU results, three-repeat network measurements and screenshot contact sheets are unverified until the corresponding runs complete. The earlier 30-step concurrency estimate does not prove a complete run. The resource-cleanup build passed `pnpm build`; the latest source passed `pnpm typecheck` before commit `67a280a`. A clean rebuild of the later visual and culling changes remains pending. Resource-lifetime fixes reuse the environment on WebGPU-to-WebGL fallback, dispose replaced starter terrain textures and the KTX2 loader, and detach the old camera listeners. No ML numerics or result ledger changes were made.
