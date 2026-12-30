# NeuroArena Art Bible — "Luminous Diorama"

> Single source of truth for visual direction, biome palettes, ML semantic color language, shading bands, and character budgets. Code mirror: [`packages/engine/src/art/palettes.ts`](../packages/engine/src/art/palettes.ts).

> **Since December 2026 the default look is Neon Blueprint** (`blueprint` in [`artStyles.ts`](../packages/engine/src/art/artStyles.ts)): dark slate `#0D1117`, flat shading, a glowing world grid and outlines. In the world and the interface, cyan `#22D3EE` is tokens and actions, purple `#A78BFA` weights, emerald `#34D399` low loss. The rules below still shape models and biomes, and the Diorama style shows them unfiltered.

---

## 1. Style Pillars

1. **Stylized Low-Poly**: Crisp faceted silhouettes with deliberate bevels and broad planar forms inspired by *Journey*, *Sable*, and *A Short Hike*. Detail lives in silhouette and value contrast, never high-frequency noise textures.
2. **Soft Gradient-Ramp Lighting**: A single cheap 3–4 band tonal ramp driven solely by the sun directional term + one hemisphere ambient term (no extra per-pixel point lights in terrain/foliage passes).
3. **Strong Silhouettes**: Every character, NPC, and creature must read cleanly at **40 px tall** in monochrome silhouette tests (ears, hoods, staffs, packs, tails, antennae).
4. **Vertex-Color-Only Characters**: Zero diffuse/normal texture maps on characters. Every character uses a single merged, skinned `BufferGeometry` with a per-vertex `color` attribute, sharing **one material per quality tier**.
5. **Baked AO in Vertex Colors**: Vertical height gradient, underside darkening, and crevice occlusion are baked directly into vertex RGB at generation time (`ao ∈ [0.55, 1.0]`).
6. **Rim Light (Medium / High)**: Fresnel silhouette separation tinted by the active biome's sky/accent color (`pow(1 - N·V, 3)`) without extra render passes.
7. **Emissive Accents**: Small high-luminance cores, ear tips, lantern glass, and runes carry live ML meaning while keeping >80% of every surface calm and matte.

---

## 2. Six Biome Palettes

Each biome defines 5–6 base colors (sky, horizon/fog, ground, foliage/rock, shadow, water/secondary) plus **1 accent**.

| # | Biome ID | Name | Sky / Zenith | Fog / Horizon | Ground | Foliage / Rock | Shadow / Deep | Secondary | Accent |
|---:|---|---|---|---|---|---|---|---|---|
| 1 | `meadow_of_verse` | Meadow of Verse (R1) | `#5B9BD5` | `#F4D9A0` | `#5DA65E` | `#3F7F48` | `#2E4A52` | `#89C98E` | **`#4FB3A9`** (Teal) |
| 2 | `weathered_archive` | Weathered Archive (R2) | `#6E7DA6` | `#CBB59B` | `#9E886B` | `#6F5D4A` | `#342F3B` | `#BDA888` | **`#E8A33D`** (Amber) |
| 3 | `billboard_flats` | Billboard Flats (R3) | `#4F80B8` | `#D7C4AD` | `#C79A6B` | `#8F6A4A` | `#3E3B4F` | `#E0BE96` | **`#F2C96B`** (Sun Gold) |
| 4 | `foreign_shore` | Foreign Shore (R4) | `#3B8EA5` | `#B8E3E8` | `#DFC89E` | `#2A7B88` | `#163A59` | `#2DD4BF` | **`#22D3EE`** (Cyan) |
| 5 | `echo_hollow` | Echo Hollow (R5) | `#262A56` | `#5C5482` | `#46456A` | `#333252` | `#181830` | `#6E63A1` | **`#A78BFA`** (Violet) |
| 6 | `the_fen` | The Fen & Loom (R1 Side) | `#3C4B6E` | `#8AA6B8` | `#4F6B5E` | `#354C46` | `#1E2C36` | `#6E8F85` | **`#6BBF7A`** (Sage Green) |

---

## 3. ML Semantic Color Language

Every color below carries **one fixed meaning** across the 3D world, companion **Gradient**, NPC props, Camp instruments, HUD, and Codex.

| Meaning | Semantic Name | Primary Hex | High-Contrast Text Hex (on `#0E1116`) | Redundant Shape / Pattern / Icon | Contrast vs `#0E1116` |
|---|---|---|---|---|---:|
| Data / Tokens | **Cyan** | `#22D3EE` | `#67E8F9` | Diamond `◆` / dotted grid | **13.5:1** |
| Loss / Gradients | **Amber** | `#E8A33D` | `#F6C16C` | Triangle `▲` / downward chevron | **11.1:1** |
| Attention | **Violet** | `#A78BFA` | `#C4B5FD` | Concentric ring / arc `◎` | **9.8:1** |
| Validated / Healthy | **Green** | `#6BBF7A` | `#86EFAC` | Checkmark `✓` / solid bar | **12.4:1** |
| Leakage / Divergence | **Red-Magenta** | `#E11D74` | `#F472B6` | Warning X / diagonal hatch `✖` | **7.1:1** |
| Checkpoints / Verdicts | **White-Gold** | `#FFF0C2` | `#FFF6D6` | Four-point star `✦` / double border | **17.6:1** |

### Color-Blind-Safe & Readability Rules
- **Never encode meaning by hue alone**: every status indicator pairs hue with a distinct **shape/icon** (`◆ ▲ ◎ ✓ ✖ ✦`), **pulse cadence**, or **hatch/dash pattern** (deuteranopia & protanopia safe).
- **Minimum contrast**: body text `>= 4.5:1` against `#0E1116` / `#151A21`; semantic badges and HUD glyphs `>= 7:1` where possible.
- **Value separation**: background terrain saturation stays `<= 45%`; emissive ML accents hit `>= 75%` saturation + high luminance so players immediately spot shards, alerts, and characters against every biome.
- **Degraded/calm state**: when no ML alert is active, UI and companions revert to calm low-saturation Teal/Cream so alerts visibly break through.

---

## 4. Per-Tier Rendering

Source of truth: [`qualityTiers.ts`](../packages/engine/src/capability/qualityTiers.ts).

| Tier | Grass radius | Full trees / silhouettes | Shadows | Post-processing |
|---|---:|---:|---|---|
| `ultra-low` | 26 m | 55 m / 190 m | Off | None |
| `low` | 40 m | 80 m / 260 m | Off | None |
| `medium` | 58 m | 120 m / 380 m | 1024 px | Bloom, grade, vignette, FXAA |
| `high` | 76 m | 170 m / 560 m | 2048 px | Bloom, grade, vignette, FXAA |

Rules that keep the picture honest:

- **Tone mapping happens once**, in the renderer (Khronos Neutral, which keeps hues). Post effects work in linear light.
- **One ground palette.** Terrain, distant hills, grass and the map all read `groundPalette.ts`.
- **It is never too dark to play.** The moon takes over as key light; `tests/world.test.ts` enforces a minimum.
- **No light is switched on or off at runtime.** Adding or removing a light recompiles every lit shader.

---

### Art styles

`packages/engine/src/art/artStyles.ts` redraws the finished frame in one full-screen pass, so models and palettes stay the same. Outlines come from the depth buffer. Patterns are sized relative to the screen height, so they look alike at every resolution. A new style is one entry in `ART_STYLES` and one branch in `buildArtStyle`; it must be checked on WebGPU and WebGL 2 (`pnpm test:e2e --perf`, then again with `--lowend`).

## 5. Procedural Character Budgets (Hard Limits)

| Tier | Max Tris / Char | Max Bones / Char | Draw Calls / Char | Max Animated in View | Max Added DC (Scene) | Main-Thread Target (All Chars) |
|---|---:|---:|---:|---:|---:|---|
| `ultra-low` | `<= 1,200` | `<= 10` | `1` (shared mat) | `<= 4` | `<= +6` | `<= 0.5 ms/frame` @ 1× |
| `low` | `<= 2,000` | `<= 14` | `1` (shared mat) | `<= 6` | `<= +8` | `<= 0.5 ms/frame` @ 1× |
| `medium` | `<= 3,500` | `<= 18` | `1` (shared mat) | `<= 8` | `<= +12` | `<= 0.75 ms/frame` @ 1× |
| `high` | `<= 6,000` | `<= 20` | `1–2` (+ outline) | `<= 12` | — | `<= 1.0 ms/frame` @ 1× |

*(Hard scene cap at `6×` CPU throttle: `<= 2.0 ms/frame` for all characters combined.)*

### Character Viewer (dev)

[`apps/bench/characters.html`](../apps/bench/characters.html) draws one character in all four tiers side by side, so you can compare a change with the limits above.

1. Run `pnpm dev:bench` from the repository root.
2. Open <http://localhost:3001/characters.html>.
3. Pick a **Preset** (a Gradient evolution, an NPC or a wildlife species) and an animation **State**, and change the **Seed** to see other variations.
4. Read the header of each tier. It shows `triangles/limit`, `bones/limit` and the draw calls (DC), for example `HIGH | …/6000 tris | …/20 bones | 2 DC`. Only `high` has an outline, which is the second draw call. The viewer does not mark a character that is over a limit, so check the numbers yourself.
5. Press **Export Contact Sheet PNG** to save the four tiers as one image.

Add `?lineup=1` to the address to see the full cast in one picture at the `high` tier: the Gradient evolutions and moods, the NPCs, the wildlife and the player palettes. This page has no controls and no export button.
