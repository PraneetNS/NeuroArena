# NeuroArena Asset Licenses & Attributions

All terrain textures and assets in NeuroArena are released under **Creative Commons Zero (CC0 1.0 Universal / Public Domain Dedication)**, complying with open-source and local-only standards.

## Terrain Textures (KTX 2.0 Format)

The terrain textures are procedural CC0 stylized painterly surfaces inspired by Poly Haven and ambientCG PBR materials, compressed into Khronos KTX 2.0 (`.ktx2`) GPU containers:

| Asset Name | Description | Source / Format | License |
| :--- | :--- | :--- | :--- |
| `grass_diffuse.ktx2` | Stylized painterly emerald grass albedo | Poly Haven / ambientCG inspired, KTX2 | CC0 Public Domain |
| `grass_normal.ktx2` | High-frequency grass blade normal map | Procedural tangent normal, KTX2 | CC0 Public Domain |
| `dirt_diffuse.ktx2` | Warm terracotta / loam soil albedo | ambientCG inspired, KTX2 | CC0 Public Domain |
| `dirt_normal.ktx2` | Compacted soil & pebble normal map | Procedural tangent normal, KTX2 | CC0 Public Domain |
| `rock_diffuse.ktx2` | Stratified sandstone & granite cliff albedo | Poly Haven inspired, KTX2 | CC0 Public Domain |
| `rock_normal.ktx2` | Sedimentary cliff strata normal map | Procedural tangent normal, KTX2 | CC0 Public Domain |
| `sand_diffuse.ktx2` | Golden dune & beach sand albedo | ambientCG inspired, KTX2 | CC0 Public Domain |
| `sand_normal.ktx2` | Wind-swept dune ripple normal map | Procedural tangent normal, KTX2 | CC0 Public Domain |

## Low-Poly Nature Assets (Foliage & Boulders)

Low-poly stylized nature models (Pines, Broadleaf Oaks, Boulders, Cliff Rocks) are inspired by and compatible with Quaternius and Kenney Nature Kits, released under **CC0 1.0 Universal**:

| Asset / Kit | Description | Author / Source | License |
| :--- | :--- | :--- | :--- |
| `tree_pine` | Stylized faceted evergreen pine (cone tiers & trunk) | Quaternius / Kenney inspired | CC0 Public Domain |
| `tree_oak` | Broadleaf oak tree (polyhedral foliage & trunk) | Quaternius / Kenney inspired | CC0 Public Domain |
| `rock_boulder` | Displaced faceted sandstone & granite boulders | Kenney / Quaternius inspired | CC0 Public Domain |
| `tree_billboard` | Cross-quad billboard proxy for distant trees | Procedural LOD2 cross-quad | CC0 Public Domain |

## Skinned Rigged Character Model

- **Asset**: `character.glb` (Stylized Explorer / Scholar Character)
- **Author**: Quaternius ([quaternius.com](https://quaternius.com))
- **Pack**: Platformer Game Pack / Universal Base Rig
- **Source URL**: [https://quaternius.com](https://quaternius.com) (Mirrored at `trebeljahr/quaternius-showcase`)
- **Format**: Compressed Binary glTF (`.glb`), 453 KB
- **Geometry**: 2,908 triangles (under 10,000 triangle requirement), 29 bones (under 60 bone requirement)
- **Skeletal Rig**: Humanoid armature with `Hips`, `Torso`, `Neck`, `Head`, `UpperArm.L/R`, `LowerArm.L/R`, `Hand.L/R`, `UpperLeg.L/R`, `LowerLeg.L/R`, `Foot.L/R`
- **Embedded Animations**: `Idle`, `Walk`, `Run`, `Jump`, `Jump_Land`, `Punch` (gather), `No` (turn-in-place), `Wave`, `Duck`, `Death`
- **License**: **Creative Commons Zero (CC0 1.0 Universal / Public Domain Dedication)**

## Aren and Mira

- **Assets:** `models/aren.glb` and `models/mira.glb`
- **Source:** MakeHuman's [base mesh, adult morphs, rig joint landmarks, and weights](https://github.com/makehumancommunity/makehuman/tree/a8bc2d54ff0ac92e78ff71431b1023eda42bf482/makehuman/data), CC0 1.0 Universal. See the [MakeHuman asset license](https://github.com/makehumancommunity/makehuman/blob/a8bc2d54ff0ac92e78ff71431b1023eda42bf482/LICENSE.md).
- The source builder reads `3dobjs/base.obj`, `rigs/default.mhskel`, `rigs/default_weights.mhw`, `targets/macrodetails/african-male-young.target`, and `targets/macrodetails/asian-female-young.target` from that revision.
- **CC0 system assets:** Fitted `short03`, `ponytail01`, `eyebrow001`, `low-poly` eyes with the `brownlight` texture, and `shoes02`. Face colors use the `young_african_male` and `young_asian_female` atlases. These source folders come from the [MakeHuman System Assets pack](https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html). The tailored fabric maps, armor, expressions, and shared motion are NeuroArena work.
- **Encoding:** Binary glTF with Draco geometry and Basis Universal KTX2 textures. The glTF Draco wrapper and WASM decoder are from Three.js r170 and Google Draco under Apache 2.0.
- **Gameplay LODs:** `models/aren-lite.glb` and `models/mira-lite.glb` reuse these avatars' rig and animations. `scripts/build_avatar_lods.mjs` simplifies the shipped meshes and bakes their color maps into a 512px atlas.

## Basis Universal Transcoder

- `basis_transcoder.js` & `basis_transcoder.wasm`
- Origin: Binomial LLC / Khronos Group / Three.js
- License: Apache License 2.0 / BSD

## Font Assets

- `Chakra Petch` and `IBM Plex Sans` are self-hosted via local WOFF2 packages under the SIL Open Font License (OFL 1.1).

## Language Models and Runtime

Downloaded by the player, not part of this repository:

- SmolLM2 135M and 360M Instruct (Hugging Face): Apache License 2.0
- all-MiniLM-L6-v2 (sentence-transformers, ONNX files by Xenova): Apache License 2.0

Part of the build: Transformers.js (Apache License 2.0) and ONNX Runtime Web (MIT License).

## Interface Libraries

- `motion` (spring animation) and `@xyflow/react` (React Flow, the model graph): MIT License
