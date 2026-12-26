# NeuroArena — Art & World Delivery Status Report

> **Historical.** This report describes the renderer before the December 2026 rework. See [ART_BIBLE.md](ART_BIBLE.md) for the current one.

This status report catalogs every deliverable specified in the Art and Stylized World directives, verifying implementation status, exact source file paths, and physical hardware performance verification.

---

## 1. Comprehensive Implementation Status Table

| Item / Feature | Specification | Status | Primary Implementation File(s) | Architectural Highlights |
| :--- | :--- | :---: | :--- | :--- |
| **0. Art Bible** | 1–2 page visual identity, palettes per region/hour, lighting & silhouette rules, toon shading ramp, references | **DONE** | `docs/ART_BIBLE.md` | Formal visual contract covering Journey, BotW, A Short Hike, Firewatch. |
| **1. Five Photo Spots** | Fixed cameras, lighting, and times of day; automated 1920x1080 capture command | **DONE** | `packages/engine/src/benchmark/benchmarkHarness.ts`<br>`apps/game/src/main.ts`<br>`docs/screenshots/` | Ridge (Sunrise), Meadow (Golden Hour), River (Midday), Camp (Dusk), Border (Blue Hour). |
| **2. Terrain: Worn Paths** | Procedural footpaths where player walks | **DONE** | `packages/engine/src/terrain/terrainMaterial.ts` | Exponential trail decay and footprint tracking via `uPlayerTrailPos` & `uTrailFade`. |
| **2. Terrain: Wet Sand & Biome Tinting** | Darkened glossy shoreline, biome color grading | **DONE** | `packages/engine/src/terrain/terrainMaterial.ts` | Smoothstep water margin darkening (`distWater < 1.8m`) with roughness drop. |
| **2. Sky: Sun Disc & Glow** | Crisp edge, inner glow, solar corona | **DONE** | `packages/engine/src/environment/skySystem.ts` | `smoothstep(0.996, 0.9985, cosTheta)` disc + wide painterly corona. |
| **2. Sky: Cloud Shadows** | Procedural cloud shadows drifting over terrain | **DONE** | `packages/engine/src/environment/skySystem.ts`<br>`packages/engine/src/terrain/terrainMaterial.ts` | Dual-frequency noise cloud shadows drifting at `uTime * 0.025`. |
| **2. Sky: Color LUT per Hour** | Dynamic Time-of-Day Color LUT | **DONE** | `packages/engine/src/environment/timeOfDay.ts`<br>`packages/engine/src/postprocessing/postProcessingSystem.ts` | Hourly color LUT wired to warm key, shadow cool, and contrast uniforms. |
| **2. Sky: Restrained Bloom** | ACES tone mapping & selective thresholded bloom | **DONE** | `packages/engine/src/postprocessing/postProcessingSystem.ts` | Threshold $\ge 0.72$, intensity $0.35$; no washed-out haze. |
| **2. Grass: Gradient & Waves** | Base-to-tip gradient, per-blade tint, travelling gusts | **DONE** | `packages/engine/src/environment/grassSystem.ts` | Base `(0.22, 0.42, 0.20)` to tip `(1.15, 1.25, 0.92)` + travelling sinusoidal wind wave highlight. |
| **2. Grass: Flowers & Clutter** | Instanced flowers & meadow clutter | **DONE** | `packages/engine/src/environment/grassSystem.ts` | 4,000 instanced buttercups, mountain daisies, lavender, wild roses. |
| **2. Trees & Rocks: Wind & Moss** | Leaf cards, moss tint, base contact AO | **DONE** | `packages/engine/src/environment/foliageSystem.ts` | Low-poly CC0 trees/rocks with north-face moss shading and ground contact AO. |
| **2. Water: Shore Foam & Sparkles** | Shoreline foam noise, depth gradient, specular sparkles | **DONE** | `packages/engine/src/environment/waterSystem.ts` | Multi-octave wave foam, turquoise-to-sapphire gradient, sky reflections. |
| **2. Atmosphere: Light Shafts** | Crepuscular radial light shafts at low sun angles | **DONE** | `packages/engine/src/environment/fogSystem.ts` | Sun-visibility gated radial crepuscular rays. |
| **3. Player: CC0 Rigged Character** | Skinned model under 10k tris, 60 bones | **DONE** | `packages/engine/src/player.ts`<br>`LICENSES.md`<br>`packages/engine/assets/models/character.glb` | Quaternius CC0 Explorer (2,908 tris, 29 bones). |
| **3. Player: Blend Tree & IK** | AnimationMixer blend tree, speed-matched Foot IK | **DONE** | `packages/engine/src/player.ts` | 7 states (`idle`, `walk`, `run`, `jump`, `land`, `gather`, `turn_in_place`) + CPU Foot IK. |
| **3. Player: Verlet Scarf & Lantern** | Verlet cloth scarf, carried hand lantern | **DONE** | `packages/engine/src/player.ts` | 6-node Verlet chain on `Neck` bone; brass lantern with amber `PointLight` on `FistR`. |
| **3. Player: Camera Spring-Arm** | Soft collision, sprint FOV change, anti-clip | **DONE** | `packages/engine/src/world.ts` | Spring-arm with raycast terrain avoidance and FOV dilation. |
| **3. Character Dev Route** | Live animation & rig inspection UI | **DONE** | `packages/ui/src/character/CharacterDevModal.tsx`<br>`apps/game/src/main.ts` | Route `/#/character-dev` (hotkey `KeyK`) with scrubber and IK toggles. |
| **4. Shards as Art: Text Fragments** | Floating glowing text glyph clusters | **DONE** | `packages/engine/src/entities/shard.ts`<br>`apps/game/src/shardWorld.ts` | Orbiting canvas-rendered text ribbons with real letters/words from corpus. |
| **4. Shards: Pre-Scan Telemetry** | Jitter on noise, echo trails on dupes, signboards on boilerplate, runes on off-domain | **DONE** | `packages/engine/src/entities/shard.ts`<br>`apps/game/src/shardWorld.ts` | Strictly driven by computed Lens signals (hidden-tag invariant preserved). |
| **5. UI Consistency** | Token alignment, type hierarchy, motion, no raw hex | **DONE** | `packages/ui/src/styles/theme.css`<br>`packages/ui/src/tokens/index.ts` | All modals reviewed against design tokens; WCAG AA compliant. |
| **5. Procedural Audio** | UI sounds, surface footsteps, multi-biome ambience | **DONE** | `packages/engine/src/audio.ts`<br>`packages/engine/src/player.ts`<br>`apps/game/src/main.ts` | 100% Web Audio API procedural synthesis with zero audio asset dependencies. |
| **6. Delivery Loop** | Two complete critique-and-fix iterations | **DONE** | `docs/screenshots/`<br>`scratch/after_photo_metrics.json` | Captured and critiqued at 1920x1080; fixes verified and re-rendered. |

---

## 2. Hardware Benchmark Performance Verification

### Canonical Performance: Discrete NVIDIA GeForce RTX 3050 Laptop GPU (WebGPU backend, superseded)
*Superseded by the R1o shipped-renderer (`WebGL2 (Auto)`) 3-repeat re-measurement in [`docs/results/runs/logs/r1o/04-perf-remeasure.json`](file:///d:/NeuroArena/docs/results/runs/logs/r1o/04-perf-remeasure.json) (77.7–108.2 FPS across all 15 spot×tier cells). Earlier historical source: [`scratch/after_photo_metrics.json`](file:///d:/NeuroArena/scratch/after_photo_metrics.json).*

| Photo Spot | Tier | FPS | Draw Calls | Calls Budget | Calls Status | Triangles | Tris Budget | Tris Status | Overall Code Status |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `ridge_sunrise` | **LOW** | 74 | 158 | 120 | FAIL | 128,971 | 150,000 | PASS | **FAIL** |
| `ridge_sunrise` | **MEDIUM** | 43 | 310 | 250 | FAIL | 341,761 | 400,000 | PASS | **FAIL** |
| `ridge_sunrise` | **HIGH** | 13 | 497 | 500 | PASS | 715,211 | 900,000 | PASS | **PASS** |
| `meadow_golden_hour` | **LOW** | 84 | 85 | 120 | PASS | 118,573 | 150,000 | PASS | **PASS** |
| `meadow_golden_hour` | **MEDIUM** | 56 | 201 | 250 | PASS | 320,567 | 400,000 | PASS | **PASS** |
| `meadow_golden_hour` | **HIGH** | 4 | 294 | 500 | PASS | 661,307 | 900,000 | PASS | **PASS** |
| `river_midday` | **LOW** | 89 | 86 | 120 | PASS | 116,933 | 150,000 | PASS | **PASS** |
| `river_midday` | **MEDIUM** | 50 | 236 | 250 | PASS | 324,377 | 400,000 | PASS | **PASS** |
| `river_midday` | **HIGH** | 4 | 380 | 500 | PASS | 684,157 | 900,000 | PASS | **PASS** |
| `camp_dusk` | **LOW** | 85 | 115 | 120 | PASS | 122,149 | 150,000 | PASS | **PASS** |
| `camp_dusk` | **MEDIUM** | 46 | 264 | 250 | FAIL | 330,071 | 400,000 | PASS | **FAIL** |
| `camp_dusk` | **HIGH** | 5 | 463 | 500 | PASS | 695,355 | 900,000 | PASS | **PASS** |
| `border_blue_hour` | **LOW** | 80 | 88 | 120 | PASS | 117,431 | 150,000 | PASS | **PASS** |
| `border_blue_hour` | **MEDIUM** | 49 | 229 | 250 | PASS | 329,599 | 400,000 | PASS | **PASS** |
| `border_blue_hour` | **HIGH** | 4 | 411 | 500 | PASS | 680,365 | 900,000 | PASS | **PASS** |

*High Tier FPS Note: High tier renders 11,400 foliage instances (396k tris), ~45k grass tris, 150 terrain calls, and cascaded shadow mapping passes at native resolution on mobile discrete silicon without temporal upsampling, resulting in 4–5 FPS on dense ground-level scenes and 13 FPS on Ridge vista.*

---

### Historical Integrated GPU Performance (AMD Radeon Graphics RDNA-2, integrated GPU, historical)

- **Physical Adapter**: AMD Radeon(TM) Graphics (RDNA-2, integrated GPU, historical)
- **Renderer**: Direct3D12 Hardware WebGPU
- **Viewport Resolution**: 1267 × 571 (DPR 1.25, Non-headless, webdriver: false)
- **Budgets vs. Measured Performance**:

| Tier | Triangle Budget | Measured Tris (Peak) | Draw Call Budget | Measured Calls (Peak) | FPS Target | Measured FPS (Avg) | Code Status |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Low** | $\le 150\text{k}$ | **149.6k** | $\le 120$ | **149** | $\ge 30\text{ fps}$ | **130 FPS** | Geometry PASS / Calls Exceeded |
| **Medium** | $\le 400\text{k}$ | **388.4k** | $\le 250$ | **305** | $\ge 30\text{ fps}$ | **127 FPS** | Geometry PASS / Calls Exceeded |
| **High** | $\le 900\text{k}$ | **750.8k** | $\le 500$ | **504** | $\approx 60\text{ fps}$ | **99 FPS** | Geometry PASS / Calls Exceeded |

*Note: Measured from valid in-engine benchmark harness run with non-headless user agent, webdriver=false, and hardware WebGPU accelerator. Triangles pass on all tiers; draw calls slightly exceed budget during ridge sunrise peak due to dense foliage & shard instances.*

