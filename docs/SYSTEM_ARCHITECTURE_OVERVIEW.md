# NeuroArena System Architecture & WebGPU Pipeline Overview

## 1. Monorepo Package Topology

NeuroArena is structured as a pnpm workspace with four shared packages (`packages/*`) and four applications (`apps/*`). The Mermaid diagram below matches the `@na/*` dependencies declared in each workspace `package.json`:

```mermaid
flowchart TB
    subgraph Apps["apps/*"]
        game["@na/game\n(3D RPG web client)"]
        bench["@na/bench\n(parity & TFLOPS bench)"]
        edge["@na/edge\n(Cloudflare Worker)"]
        server["@na/server\n(Hono API + WS)"]
    end

    subgraph Packages["packages/*"]
        engine["@na/engine\n(Three.js WebGPU, shaders, audio)"]
        ui["@na/ui\n(React modals, Observatory, Codex)"]
        gamecore["@na/game-core\n(spatial grids, Shard Vault, shingles)"]
        mlcore["@na/ml-core\n(WebGPU transformer training & inference)"]
    end

    game --> engine
    game --> ui
    game --> gamecore
    game --> mlcore

    bench --> engine
    bench --> ui
    bench --> mlcore

    edge --> server

    engine --> mlcore
    ui --> gamecore
    ui --> mlcore
    gamecore --> mlcore
```

### Key Data Flow

```mermaid
flowchart LR
    world["World"] --> vault["Shard Vault\n(@na/game-core)"]
    vault --> tokenizer["Tokenizer\n(@na/ml-core)"]
    tokenizer --> trainer["WebGPU Trainer\n(@na/ml-core)"]
    trainer --> oracle["Oracle / Observatory\n(@na/ui & @na/game)"]
```

---

## 2. WebGPU Memory Layout & Compute Shaders

The `@na/ml-core/gpu` module implements an allocation-free transformer execution engine. All parameter, gradient, activation, and optimizer buffers are pre-allocated at model instantiation.

### Key Compute Pipelines
1. **Embedding Forward/Backward**:
   - Discrete index lookups and analytical gradients accumulated into `tokEmb` and `posEmb` buffers.
2. **LayerNorm Forward & Backward**:
   - Forward pass computes mean and variance with WGSL workgroup reductions.
   - Backward pass decomposes into analytical parameter gradients ($d\gamma, d\beta$) and input gradient ($dx$).
3. **Matrix Multiplication (Matmul)**:
   - Tiled $16 \times 16$ workgroup execution computing query/key/value projections, attention output projection ($W_o$), and MLP feed-forward expansions ($W_1, W_2$).
4. **Causal Masked Attention**:
   - Lower-triangular attention mask with $-10^4$ softmax suppression.
   - Single-token KV attention step in `GpuKvModel` reading from persistent key-value buffers.
5. **Masked Cross-Entropy Loss**:
   - Supports ignore index `target = -1` (0xFFFFFFFF in u32), scaling loss and gradient strictly by active non-masked tokens.
6. **Fused AdamW Optimizer**:
   - Single compute dispatch updating parameters, first moments ($m$), and second moments ($v$) with decoupled weight decay and global gradient norm clipping.

---

## 3. Asynchronous Web Worker & OPFS Storage

In `@na/bench` and `@na/game`, continuous model pre-training and fine-tuning execute inside a dedicated background Web Worker (`trainer.worker.ts`):
- **Zero UI Stutter**: Rendering thread runs at 60 FPS while the worker issues GPU compute commands.
- **OPFS Checkpoint Streaming**: Weights are written directly to the browser's Origin Private File System (`FileSystemSyncAccessHandle`) as binary blobs (`.bin`), enabling rapid reload and session resumption.
- **Staging Ring Buffers**: Pipelined upload/download ring buffers eliminate stalls between CPU and discrete GPU memory.

---

## 4. Observatory & Diagnostic Instruments

- **Attention Arc Instrument**: Visualizes causal attention beams between tokens with directional incoming/outgoing filtering and mean Shannon entropy gauges.
- **Embedding Space Explorer**: Interactive 3D PCA projection with dynamic top-K cosine nearest neighbors, token category clustering, and quick search.
- **The Oracle Stone**: Real-time generative continuation using discrete WebGPU KV-cache matrix-vector kernels, candidate probability bars, surprise heatmaps, and timeline branching.
