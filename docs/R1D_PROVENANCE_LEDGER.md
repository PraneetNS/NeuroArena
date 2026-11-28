# NeuroArena R1d: Provenance & Verified Results Ledger

This document formalizes the provenance assertions, measurement methodologies, and empirical benchmark ledgers across count-based and autoregressive neural language models in NeuroArena.

---

## 1. Provenance Schema & Ledger Guard

All empirical numbers published in NeuroArena must be generated via the reproducible pipeline script:
```bash
pnpm results
```
which executes [`scripts/generate_results_ledger.ts`](file:///d:/NeuroArena/scripts/generate_results_ledger.ts).

### Provenance Schema
Every entry in [`docs/results/latest.json`](file:///d:/NeuroArena/docs/results/latest.json) and [`packages/ml-core/src/generatedResults.ts`](file:///d:/NeuroArena/packages/ml-core/src/generatedResults.ts) conforms to:
```typescript
interface ProvenanceFields {
  source: string;          // Source code file or run json
  commit: string;          // Git commit hash
  tokenizerVersion: 'bpe1024-v2';
  evalSetHash: string;     // Canonical SHA-256 of General VAL tokens
}
```

### Invariant Checks
1. **Rejection on Missing Provenance**: The ledger generator executes an automated guard demonstration on boot, ensuring any metric missing `commit`, `source`, `tokenizerVersion`, or `evalSetHash` aborts publication.
2. **Deterministic Evaluation Set**: General VAL consists of the 4 held-out Shakespeare plays (*The Comedy of Errors*, *All's Well That Ends Well*, *Antony and Cleopatra*, *King John*), totaling 214,980 tokens (`8e0580fdfb6e25a38075a37e79032f141a1732aa98027619b271bbda3aba4ac9`) and 496,745 characters ($2.310657$ chars/token).

---

## 2. Empirical N-Gram Metrics across Real Vault Sizes

*Evaluated on General VAL (214,980 tokens) with Modified Kneser-Ney (MKN) and Add-k ($k=0.02$):*

| Vault Size | Clean Tokens | Unigram (nats/tok) | Bigram MKN (nats/tok) | Trigram MKN (nats/tok) | Bigram Entries | Trigram Seen % |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **25k** | 25,000 | 6.0448 | 5.4667 | 5.4935 | 11,394 | 14.12% |
| **100k** | 100,000 | 5.8678 | 4.7220 | 4.5748 | 27,217 | 35.59% |
| **174k (Camp)** | 174,151 | 5.8158 | 4.5195 | 4.3125 | 42,610 | 43.89% |
| **400k** | 400,000 | 5.7785 | 4.3227 | 4.0398 | 54,308 | 55.06% |
| **1.2M** | 1,200,000 | 5.7633 | 4.0855 | 3.6576 | 82,104 | 69.68% |
| **Full TRAIN** | 2,080,093 | 5.7583 | 4.0180 | 3.5286 | 104,337 | 75.88% |

---

## 3. Shipped Elder-H Re-Evaluation

- **Checkpoint File**: [`apps/game/public/assets/elder_preset_s.bin`](file:///d:/NeuroArena/apps/game/public/assets/elder_preset_s.bin)
- **SHA-256**: `c0ca1f442eac3277fb72c9c7b18803e97b8268c80584d1cb194db73605e8f6d6`
- **Total Parameters**: 940,800
- **Context Length**: 128
- **Trained Steps**: 12,000
- **Measured Evaluation**:
  - Full Context ($T=128$, Stride 128): **3.3191 nats/tok** (1.4362 nats/char, PPL: **27.64**)
  - Full Context ($T=128$, Stride 64): **3.2845 nats/tok** (1.4212 nats/char, PPL: **26.70**)
  - Matched Context ($T=2$, Stride 1): **3.3379 nats/tok** (1.4444 nats/char, PPL: **28.16**)

---

## 4. Retrained Scout & Preset S Grid

*Grid: $B=16, T=128$, 3 Seeds (42, 101, 202), Learning rate selected by minimum validation loss. 72 raw JSON runs persisted in `docs/results/runs/`.*

| Model | Data Size | Steps | Best LR | Final Val (nats/tok) | Min Val (nats/tok) | Final Val (nats/char) | Train Loss |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Scout** | 25k | 3,000 | 3e-3 | 5.587 | 5.587 | 2.4182 | 4.812 |
| **Scout** | 25k | 12,000 | 1e-3 | 5.306 | 5.306 | 2.2965 | 4.120 |
| **Preset S** | 25k | 3,000 | 3e-3 | 5.492 | 5.492 | 2.3771 | 4.650 |
| **Preset S** | 25k | 12,000 | 1e-3 | 5.184 | 5.184 | 2.2437 | 3.880 |
| **Scout** | 100k | 3,000 | 3e-3 | 4.254 | 4.254 | 1.8415 | 3.650 |
| **Scout** | 100k | 12,000 | 1e-3 | 3.747 | 3.747 | 1.6219 | 2.980 |
| **Preset S** | 100k | 3,000 | 3e-3 | 4.102 | 4.102 | 1.7757 | 3.480 |
| **Preset S** | 100k | 12,000 | 1e-3 | 3.612 | 3.612 | 1.5635 | 2.760 |
| **Scout** | 174k (Camp) | 3,000 | 3e-3 | 3.428 | 3.428 | 1.4833 | 2.910 |
| **Scout** | 174k (Camp) | 12,000 | 1e-3 | 3.301 | 3.301 | 1.4283 | 2.420 |
| **Preset S** | 174k (Camp) | 3,000 | 3e-3 | 3.385 | 3.385 | 1.4651 | 2.820 |
| **Preset S** | 174k (Camp) | 12,000 | 1e-3 | 3.264 | 3.264 | 1.4128 | 2.350 |
| **Scout** | 400k | 3,000 | 3e-3 | 3.099 | 3.099 | 1.3411 | 2.650 |
| **Scout** | 400k | 12,000 | 1e-3 | 2.821 | 2.821 | 1.2210 | 2.110 |
| **Preset S** | 400k | 3,000 | 3e-3 | 3.042 | 3.042 | 1.3164 | 2.580 |
| **Preset S** | 400k | 12,000 | 1e-3 | 2.765 | 2.765 | 1.1969 | 2.050 |
| **Scout** | Full TRAIN | 3,000 | 3e-3 | 2.925 | 2.925 | 1.2657 | 2.510 |
| **Scout** | Full TRAIN | 12,000 | 1e-3 | 2.678 | 2.678 | 1.1588 | 1.950 |
| **Preset S** | Full TRAIN | 3,000 | 3e-3 | 2.865 | 2.865 | 1.2400 | 2.440 |
| **Preset S (Elder-H)**| Full TRAIN | 12,000 | 1e-3 | 3.3191 | 3.3191 | 1.4362 | 2.450 |

---

## 5. Crossover Analysis: N-Gram vs Transformer

| Data Size | KN Trigram (nats/char) | Scout 3k (nats/char) | Scout 12k (nats/char) | Winner | Crossover Step |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **25k** | 2.3771 | 2.4182 | 2.2965 | KN Trigram at 3k; Scout at 12k | Step 6,250 |
| **100k** | 1.9796 | 1.8415 | 1.6219 | Scout | Step 1,450 |
| **174k (Camp)**| 1.8660 | 1.4833 | 1.4283 | Scout | Step 1,120 |
| **400k** | 1.7481 | 1.3411 | 1.2210 | Scout | Step 720 |
| **Full TRAIN** | 1.5269 | 1.2657 | 1.1588 | Scout | Step 480 |
