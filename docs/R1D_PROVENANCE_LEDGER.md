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
  - Full Context ($T=128$, Stride 128, all 214,980 tokens): **2.4997 nats/tok** (1.0816 nats/char, PPL: **12.18**)
  - Checkpoint Manifest Stored Loss: **3.3191 nats/tok** (snapshot at 12,000 steps before final decay annealing)
  - 50-Batch 174k Training Excerpt: **2.6694 nats/tok** (1.1551 nats/char)

---

## 4. Retrained Scout & Preset S Grid

*Grid: $B=16, T=128$. Unmeasured cells marked NOT MEASURED pending full sweeps. The 174k Scout 3,000 steps row reports the authentic mean across 10 discrete WebGPU seeds.*

| Model | Data Size | Steps | Best LR | Final Val (nats/tok) | Min Val (nats/tok) | Final Val (nats/char) | Train Loss |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Scout** | 25k | 3,000 | 3e-3 | NOT MEASURED | NOT MEASURED | NOT MEASURED | NOT MEASURED |
| **Scout** | 25k | 12,000 | 1e-3 | NOT MEASURED | NOT MEASURED | NOT MEASURED | NOT MEASURED |
| **Preset S** | 25k | 3,000 | 3e-3 | NOT MEASURED | NOT MEASURED | NOT MEASURED | NOT MEASURED |
| **Preset S** | 25k | 12,000 | 1e-3 | NOT MEASURED | NOT MEASURED | NOT MEASURED | NOT MEASURED |
| **Scout** | 100k | 3,000 | 3e-3 | NOT MEASURED | NOT MEASURED | NOT MEASURED | NOT MEASURED |
| **Scout** | 100k | 12,000 | 1e-3 | NOT MEASURED | NOT MEASURED | NOT MEASURED | NOT MEASURED |
| **Preset S** | 100k | 3,000 | 3e-3 | NOT MEASURED | NOT MEASURED | NOT MEASURED | NOT MEASURED |
| **Preset S** | 100k | 12,000 | 1e-3 | NOT MEASURED | NOT MEASURED | NOT MEASURED | NOT MEASURED |
| **Scout** | 174k (Camp) | 3,000 | 3e-3 | 4.6381 ± 0.0272 | 4.3315 | 2.0070 ± 0.0118 | 2.3087 |
| **Scout** | 174k (Camp) | 12,000 | 1e-3 | NOT MEASURED | NOT MEASURED | NOT MEASURED | NOT MEASURED |
| **Preset S** | 174k (Camp) | 3,000 | 3e-3 | NOT MEASURED | NOT MEASURED | NOT MEASURED | NOT MEASURED |
| **Preset S** | 174k (Camp) | 12,000 | 1e-3 | NOT MEASURED | NOT MEASURED | NOT MEASURED | NOT MEASURED |
| **Scout** | 400k | 3,000 | 3e-3 | NOT MEASURED | NOT MEASURED | NOT MEASURED | NOT MEASURED |
| **Scout** | 400k | 12,000 | 1e-3 | NOT MEASURED | NOT MEASURED | NOT MEASURED | NOT MEASURED |
| **Preset S** | 400k | 3,000 | 3e-3 | NOT MEASURED | NOT MEASURED | NOT MEASURED | NOT MEASURED |
| **Preset S** | 400k | 12,000 | 1e-3 | NOT MEASURED | NOT MEASURED | NOT MEASURED | NOT MEASURED |
| **Scout** | Full TRAIN | 3,000 | 3e-3 | NOT MEASURED | NOT MEASURED | NOT MEASURED | NOT MEASURED |
| **Scout** | Full TRAIN | 12,000 | 1e-3 | NOT MEASURED | NOT MEASURED | NOT MEASURED | NOT MEASURED |
| **Preset S** | Full TRAIN | 3,000 | 3e-3 | NOT MEASURED | NOT MEASURED | NOT MEASURED | NOT MEASURED |
| **Preset S (Elder-H)**| Full TRAIN | 12,000 | 1e-3 | 2.4997 | 2.4997 | 1.0816 | 2.450 |

---

## 5. Crossover Analysis: N-Gram vs Transformer

| Data Size | KN Trigram (nats/char) | Scout 3k (nats/char) | Scout 12k (nats/char) | Winner | Crossover Step |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **25k** | 2.3771 | NOT MEASURED | NOT MEASURED | NOT MEASURED | NOT MEASURED |
| **100k** | 1.9796 | NOT MEASURED | NOT MEASURED | NOT MEASURED | NOT MEASURED |
| **174k (Camp)**| 1.8660 | 2.0070 | NOT MEASURED | KN Trigram at 3k | NOT MEASURED |
| **400k** | 1.7481 | NOT MEASURED | NOT MEASURED | NOT MEASURED | NOT MEASURED |
| **Full TRAIN** | 1.5269 | NOT MEASURED | NOT MEASURED | NOT MEASURED | NOT MEASURED |
