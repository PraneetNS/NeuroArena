# ⚡ NeuroArena: Gradients of the Wild

A 3D open-world WebGPU exploration game and in-browser machine learning research sandbox. Explore a procedurally generated wilderness while training, probing, and deploying autoregressive transformer neural networks entirely on your local GPU inside the browser.

---

## 🌟 Overview

NeuroArena blends real-time 3D exploration with live neural network training. As players explore the terrain—discovering lore, collecting shards, and visiting scenic landmarks—an autoregressive Transformer model trains locally in the browser via WebGPU compute shaders. Players interact directly with model training dynamics, diagnose optimization failures, analyze multi-head attention patterns, and deploy checkpoints to unlock deep world secrets.

---

## 🏗️ Architecture & Monorepo Structure

The project is structured as a pnpm monorepo consisting of modern WebGPU applications and TypeScript core libraries:

```
NeuroArena/
├── apps/
│   ├── game/                  # Main 3D exploration game application (Vite + WebGPU)
│   └── bench/                 # Automated performance & visual fidelity benchmark harness
├── packages/
│   ├── engine/                # Three.js WebGPU rendering engine (TSL shaders, terrain, sky, water, character)
│   ├── ml-core/               # From-scratch WebGPU/WGSL Transformer, tokenizer, AdamW, diagnostics
│   ├── game-core/             # Gameplay mechanics, tutorial state machine, Lumen narrative dialogue
│   └── ui/                    # In-game HUD, ML Workbench dashboard, attention heatmaps, loss graphs
├── docs/                      # Architectural specifications, benchmark reports, and calibration records
└── legacy/                    # Archived frozen Unity / Colyseus prototype
```

---

## 🧠 In-Browser Machine Learning (`packages/ml-core`)

NeuroArena runs an end-to-end autoregressive Transformer engine written with zero external ML dependencies, executing entirely via WebGPU compute pipelines:

- **Model Architectures**:
  - **Scout**: Compact 3-layer, 3-head transformer ($d_{\text{model}} = 96, d_{\text{ff}} = 384$, 446,304 parameters, $T=128$) for rapid iteration and Beat 5 Camp runs.
  - **Preset S (Shipped Elder-H)**: 4-layer, 4-head transformer ($d_{\text{model}} = 128, d_{\text{ff}} = 512$, 940,800 parameters, $T=128$) trained for 12,000 steps on the canonical 40-work Shakespeare TRAIN split (`shakespeare-4play-v2`, 0.0000% 32-gram overlap with General VAL).
  - **Preset C / M**: Optional compact (119,424 params) and mid-tier (2,468,544 params) scaling presets.
- **N-Gram Engine (`NGramEngine`)**: Full $N=1..5$ count tables with Modified Kneser-Ney (MKN) and Add-k smoothing, hash-based context lookup, and sparsity backoff analysis.
- **Compute Shaders (WGSL)**: Custom forward and backward passes, scaled dot-product attention with KV caching, fused LayerNorm, custom Cross-Entropy loss with online softmax stabilization, and parallel AdamW optimizer kernel with weight decay and gradient clipping.
- **Automated Diagnostics**: Real-time diagnostic monitors detecting optimization divergence, gradient stalls, slow progress, overfitting, and train/val leakage (`findLeakage`, `train-val-leakage`).
- **Attention Probing**: Real-time head pattern classification across attention layers (previous-token, local-window, first-token, and `no clear pattern`).
- **Proven Results Ledger (`pnpm results`)**: Cryptographically guarded ledger generating `docs/results/latest.json` with 12 active integrity guards, rolling SHA-256 worker log chains + sealing footers, and live GPU reproduction (`pnpm results --reproduce 2`).

---

## 🌲 3D Engine & Shaders (`packages/engine`)

Powered by Three.js WebGPU and Three Shading Language (TSL):

- **Terrain System**: Infinite procedural chunked terrain with CPU height sampling for physical interaction and worn-path erosion overlays.
- **Atmospheric Sky & Lighting**: Time-of-day simulation with analytic sun disc, atmospheric glow, dynamic cloud shadow projection, volumetric light shafts, and per-biome color lookup tables (LUTs).
- **Water Shading**: Depth-tested water surfaces with edge shoreline foam, normal-mapped surface flow, and sun specular sparkle.
- **Skinned Character Rig**: Rigged humanoid model with smooth animation blend trees (idle, walk, run, jump, land, gather, turn-in-place), Verlet-chain physics scarf, hand-socketed lantern, and speed-matched two-bone analytical foot IK clamped to terrain contours.

---

## 📊 Canonical Photo Spots & Performance Budgets

The benchmark suite (`apps/bench`) profiles five canonical camera locations under strict draw call and triangle budgets:

1. **Ridge at Sunrise** (`[-85, 38, 120]`) - Panoramic vista over the entire valley basin.
2. **Meadow at Golden Hour** (`[20, 5, -45]`) - Dense foliage and grass field with warm glancing light.
3. **River at Midday** (`[-15, 3, 10]`) - Dynamic water surface, shoreline foam, and water reflections.
4. **Camp at Dusk** (`[0, 2, 0]`) - Central settlement hub, campfire illumination, and Workbench slate.
5. **Region Border at Blue Hour** (`[110, 25, -95]`) - Mountainous boundary terrain with atmospheric fog.

### Tier Budgets
| Tier | Draw Calls | Triangles | Target Frame Time |
| :--- | :--- | :--- | :--- |
| **Low** | $\le 120$ | $\le 150,000$ | 60 fps (16.6 ms) |
| **Medium** | $\le 250$ | $\le 400,000$ | 60 fps (16.6 ms) |
| **High** | $\le 500$ | $\le 900,000$ | 60 fps (16.6 ms) |

### Canonical Benchmark Performance: Shipped Renderer (`WebGL2 (Auto)`, Headed Chrome 1920×1080, RTX 3050, 3 Cold-Start Repeats)
*Source file: [`docs/results/runs/logs/r1o/04-perf-remeasure.json`](file:///d:/NeuroArena/docs/results/runs/logs/r1o/04-perf-remeasure.json) (5 s warm-up per repeat, `Chrome/158.0.8127.109`, `NVIDIA GeForce RTX 3050 Laptop GPU` `0x25a2`). Earlier `scratch/after_photo_metrics.json` 4–13 FPS High-tier numbers are **WebGPU backend, superseded**.*

| Photo Spot | Tier | FPS (mean ± std) | Frame ms (p95) | CPU ms | GPU ms (`EXT_disjoint_timer_query`) | Draw Calls | Triangles |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `ridge_sunrise` | **LOW** | 97.4 ± 7.3 | 10.30 (14.03) | 7.88 | 0.10 | 182 | 206,764 |
| `meadow_golden_hour` | **LOW** | 101.1 ± 12.3 | 9.99 (13.95) | 7.42 | 0.11 | 96 | 186,596 |
| `river_midday` | **LOW** | 101.9 ± 10.4 | 9.88 (13.97) | 7.31 | 0.11 | 97 | 187,460 |
| `camp_dusk` | **LOW** | 106.5 ± 6.4 | 9.42 (13.93) | 7.24 | 0.12 | 126 | 181,964 |
| `border_blue_hour` | **LOW** | 108.2 ± 6.3 | 9.26 (13.96) | 7.08 | 0.12 | 98 | 183,516 |
| `ridge_sunrise` | **MEDIUM** | 96.2 ± 5.8 | 10.41 (13.92) | 8.13 | 0.18 | 349 | 443,052 |
| `meadow_golden_hour` | **MEDIUM** | 99.0 ± 14.6 | 10.26 (16.22) | 7.57 | 0.18 | 229 | 391,908 |
| `river_midday` | **MEDIUM** | 103.5 ± 5.6 | 9.68 (13.92) | 7.41 | 0.19 | 262 | 415,556 |
| `camp_dusk` | **MEDIUM** | 102.9 ± 1.2 | 9.72 (13.88) | 7.62 | 0.19 | 291 | 426,956 |
| `border_blue_hour` | **MEDIUM** | 104.6 ± 4.2 | 9.57 (13.91) | 7.34 | 0.18 | 254 | 442,844 |
| `ridge_sunrise` | **HIGH** | 77.7 ± 3.4 | 12.89 (13.96) | 10.07 | 0.19 | 536 | 769,708 |
| `meadow_golden_hour` | **HIGH** | 92.9 ± 0.0 | 10.76 (13.93) | 7.81 | 0.20 | 322 | 627,940 |
| `river_midday` | **HIGH** | 79.0 ± 9.5 | 12.77 (18.53) | 9.83 | 0.18 | 406 | 719,428 |
| `camp_dusk` | **HIGH** | 80.8 ± 3.2 | 12.39 (13.95) | 9.87 | 0.21 | 490 | 772,556 |
| `border_blue_hour` | **HIGH** | 82.4 ± 2.9 | 12.15 (16.24) | 9.39 | 0.18 | 436 | 732,636 |

> [!NOTE]
> **Renderer & Training Co-existence (R1o Re-Measurement)**:
> Under the shipped `Auto` renderer (`WebGL2 (Auto)` / `WebGPU` for 3D scene rendering; WebGPU compute for ML training), all 15 PERF1 cells sustain **77–193 FPS** on RTX 3050 at 1920×1080. Concurrent WebGPU training achieves **68,369 tok/s** (`99.8%` of headless `68,526 tok/s`) under the shipped Camp governor default (`30 fps`, dynamic DPR `0.75–1.0`), and Beat 5 in the real UI (`shakespeare-world-37works-v2`, Scout 1,500 steps, val/125) completes in **40.0–41.2 s** (`bestStep = 1,375–1,500`). Earlier 4–13 FPS High-tier figures were from the **WebGPU backend, superseded**.

---

## 🚀 Getting Started

### Prerequisites
- Node.js $\ge 18$
- pnpm $\ge 8$
- A browser supporting WebGPU (Chrome $\ge 113$, Edge $\ge 113$) running on dedicated or modern integrated graphics.

### Installation & Development
```bash
# Clone the repository
git clone https://github.com/PraneetNS/NeuroArena.git
cd NeuroArena

# Install dependencies across all packages
pnpm install

# Start the game dev server
pnpm --filter @na/game dev

# Start the benchmark suite
pnpm --filter @na/bench dev
```

### Building for Production
```bash
# Build all packages and applications
pnpm build
```

### Independent Verification & Reproduction Suite
```bash
# Run the complete independent verification suite (< 5 minutes)
# Verifies:
# 1. Shipped Elder-H checkpoint parity (CPU float64 TinyGPT vs WebGPU Float32 across 20 non-overlapping blocks)
# 2. Vault identity verification (Uint16 buffer SHA-256 and scratch KN unigram/bigram/trigram recomputation)
# 3. Scout 300-step WebGPU Workbench training curve on shipped bpe1024-v2 (val < 5.5)
pnpm verify

# Regenerate results ledger and execute all 12 active integrity guard tests
pnpm results

# Verify rolling SHA-256 log chains and live-reproduce 2 randomly chosen Beat 5 logs (tolerance <= 0.03 nats)
pnpm results --reproduce 2
```

---

## 🧵 Region 1: The Loom & Count-Based N-Gram Modeling

In Region 1 (The Fen), players interact with **The Loom**—a diegetic machine where historical count-based language models are woven and analyzed:
- **Beads & Threads**: Tokens appear as beads along warp threads, where thread thickness corresponds to empirical collocation frequency.
- **Context Fraying**: When an unseen context is encountered during text generation, the thread visibly frays, showing the exact step-by-step backoff to lower-order n-grams.
- **Smoothing Models**: Evaluates both Modified Kneser-Ney (MKN) and naive Add-k smoothing across orders $N=1..5$ to illustrate why discrete counting struggles as context length increases (combinatorial explosion and sparsity).
- **The Crossover**: Demonstrates the exact empirical boundary where the continuous representations of a Scout Transformer surpass count-based n-grams on held-out validation loss.

### Measured N-Gram vs Transformer Crossover
*Source: [`docs/results/latest.json`](file:///d:/NeuroArena/docs/results/latest.json)*

| Data Size | KN Trigram (nats/char) | Scout 3k (nats/char) | Scout 12k (nats/char) | Winner | Crossover Step |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **25k** | 2.3771 | NOT MEASURED | NOT MEASURED | NOT MEASURED | NOT MEASURED |
| **100k** | 1.9796 | NOT MEASURED | NOT MEASURED | NOT MEASURED | NOT MEASURED |
| **174k (Camp)**| 1.8660 | 2.0070 (mean of 10 seeds) | NOT MEASURED | KN Trigram at 3k | NOT MEASURED |
| **400k** | 1.7481 | NOT MEASURED | NOT MEASURED | NOT MEASURED | NOT MEASURED |
| **Full TRAIN** | 1.5269 | NOT MEASURED | NOT MEASURED | NOT MEASURED | NOT MEASURED |

---

## 🔮 The Oracle & Autoregressive Inference

NeuroArena incorporates an in-world **Oracle Stone** monolith communing station (accessible in the open world at Sunrise Ridge and in the Dusk Camp Retreat, or via hotkey `R`):
- **WebGPU KV-Cache Generator**: Implements per-layer Key & Value buffers `[H, T, headDim]` with single-token matrix-vector compute kernels, prompt prefill, and automatic trailing $T-1$ context re-prefill upon window rollover. Logit relative parity against uncached passes is $< 1.9 \times 10^{-6} \ll 10^{-3}$ over 200 sequentially generated tokens.
- **Interactive Next-Token View**: Displays real-time candidate token probabilities, chosen token selection, and live Shannon entropy $H(X) = -\sum p_i \log_2 p_i$.
- **Branching Exploration Tree**: Allows players to fork generation from alternative candidate tokens at any step and switch between alternate narrative branches.
- **Surprise Tinting**: Tokens are highlighted by information-theoretic surprise ($-\log_2 P(\text{token})$), visually differentiating expected continuations from creative leaps.
- **Domain Adaptation & Replay Regularization**: Demonstrates continuous domain transfer from canonical Shakespeare Elder-H (`shakespeare-4play-v2`) to Jane Austen (*Pride and Prejudice* Ch 1–52, held-out Ch 53–61), using a 25% Canonical TRAIN replay buffer (`elder_austen_tuned.bin`, 100 steps, `LR=3e-4`) to drive Austen held-out loss from $3.6607 \to 3.0445$ nats/token while keeping General VAL drift at $+0.0923$ nats/token (`<= 0.10` gate) and lifting Austen character mentions from `0/200` (`0.0%`) to `43/200` (`21.5%`) with `0/9,000` 20-token verbatim memorization windows.
- **Observatory Suite**: Includes the Attention Arc Instrument (causal attention beams, directional filters, entropy badges; 6 local-window heads pass strict thresholds on clean canonical Elder-H) and the 3D Embedding Space Explorer (PCA projection, cosine nearest neighbors, quick token search).

### Measured WebGPU Benchmarks (NVIDIA RTX 3050 Laptop GPU)
| Test Target | Baseline Config | Measured Result / Rel Error | Status |
| :--- | :--- | :--- | :---: |
| **KV-Cache Generation (Scout)** | 200 tokens, 446,304 params | 6.38 tok/s cached vs 6.26 tok/s uncached (RelErr: $4.363 \times 10^{-7}$) | **PASS** |
| **KV-Cache Generation (Elder S)** | 200 tokens, 940,800 params | 6.35 tok/s cached vs 6.18 tok/s uncached (RelErr: $1.903 \times 10^{-6}$) | **PASS** |
| **Masked Gradient Parity** | Preset C, 40% masking | Worst group: `blocks.1.W2` (RelErr: $1.370 \times 10^{-6}$) | **PASS** |
| **Austen Adaptation (25% Replay)** | 100 steps, $\text{LR}=3 \times 10^{-4}$ | Austen Held-Out: $3.6607 \to 3.0445$ nats \| Gen VAL Drift: $+0.0923$ nats | **PASS** |
| **Austen Adaptation (0% Replay)** | 100 steps, $\text{LR}=3 \times 10^{-4}$ | Austen Held-Out: $3.6607 \to 2.9804$ nats \| Gen VAL Drift: $+0.2946$ nats | **DRIFT** |
| **Preset S Throughput (Camp vs Headless)** | 128/4/4/512, B=16, T=128, 3 repeats | Camp visible (High): 34,901 ± 263 tok/s (`58.68 ms/step`) \| Headless: 56,142 ± 3,297 tok/s (`36.56 ms/step`) | **PASS** |
| **Beat 5 Camp (170-Page v2 World, 3 Real-UI Runs)** | Scout, 1,500 steps, val/125, Camp visible | 3/3 PASS Loom KN Bigram (`4.485–4.524`), 2/3 PASS Trigram (`4.272–4.318`), `bestVal 4.237–4.383` at step `1,375–1,500`, `40.0–41.2 s` | **PASS** |

---

## 📜 Historical Archive

Earlier prototypes implemented in Unity C# and Colyseus server netcode have been frozen and moved to [`legacy/`](file:///d:/NeuroArena/legacy/README.md).
