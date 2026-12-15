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
| **174k (Camp)** | 174,151 | 5.8158 | 4.5195 | 4.3125 | 36,097 | 43.89% |
| **400k** | 400,000 | 5.7785 | 4.3227 | 4.0398 | 54,308 | 55.06% |
| **1.2M** | 1,200,000 | 5.7633 | 4.0855 | 3.6576 | 82,104 | 69.68% |
| **Full TRAIN** | 2,080,093 | 5.7583 | 4.0180 | 3.5286 | 104,337 | 75.88% |

---

## 3. Shipped Canonical Elder-H Evaluation

- **Checkpoint File**: [`apps/game/public/assets/elder_preset_s.bin`](file:///d:/NeuroArena/apps/game/public/assets/elder_preset_s.bin)
- **SHA-256**: `2546232ade43d0efa1d5768945ff981af4aa16bfe231c119ba67002f04137363`
- **Split ID**: `shakespeare-4play-v2` (Canonical TRAIN: 2,080,093 tok `bad4bc9f...`, General VAL: 214,980 tok `8e0580fd...`)
- **Overlap Check**: 32-gram = `0 / 214,949 (0.0000%)` | 128-window = `0 / 1,679 (0.0000%)`
- **Total Parameters**: 940,800 (Preset S: 128/4/4/512, T=128)
- **Trained Steps**: 12,000 (Best Step: 12,000, Cosine LR 2e-3 → 1e-5, warmup 200, B=16, T=128, seed 42)
- **Worker JSONL Log**: [`docs/results/runs/logs/elder_h_canonical_12k_seed42.jsonl`](file:///d:/NeuroArena/docs/results/runs/logs/elder_h_canonical_12k_seed42.jsonl)
- **Measured Evaluation**:
  - Canonical General VAL (`val_tokens_215k.bin`, 214,980 tok, 0.0000% overlap): **3.1598 nats/tok** (1.3673 nats/char, PPL: **23.57**)
  - Matched 50-Batch Canonical TRAIN (same evaluator): **2.6610 nats/tok** (honest train < val generalization gap)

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
| **Preset S (Elder-H)**| Canonical Full TRAIN (2.08M) | 12,000 | 2e-3 | 3.1598 | 3.1598 | 1.3673 | 2.6610 |

---

## 5. Crossover Analysis: N-Gram vs Transformer

| Data Size | KN Trigram (nats/char) | Scout 3k (nats/char) | Scout 12k (nats/char) | Winner | Crossover Step |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **25k** | 2.3771 | NOT MEASURED | NOT MEASURED | NOT MEASURED | NOT MEASURED |
| **100k** | 1.9796 | NOT MEASURED | NOT MEASURED | NOT MEASURED | NOT MEASURED |
| **174k (Camp)**| 1.8660 | 2.0070 | NOT MEASURED | KN Trigram at 3k | NOT MEASURED |
| **400k** | 1.7481 | NOT MEASURED | NOT MEASURED | NOT MEASURED | NOT MEASURED |
| **Full TRAIN** | 1.5269 | NOT MEASURED | NOT MEASURED | NOT MEASURED | NOT MEASURED |

---

## 6. The 12 Active Ledger Integrity Guards & Reproduction Gate

The provenance generator (`pnpm results`) validates all candidate training logs and empirical tables against 12 strict guards before publishing:

1. **Guard 1 (Constant TrainLoss Differences)**: Rejects synthetic runs where $\Delta(\text{trainLoss})$ is constant within $\pm 0.001$ over 5+ consecutive logging points. Real SGD batch sampling introduces stochastic variance.
2. **Guard 2 (Constant Elapsed Increments)**: Rejects synthetic runs where $\Delta(\text{elapsedMs})$ is constant within $\pm 1\text{ ms}$ over 5+ points. Real GPU kernel scheduling and memory transfers exhibit hardware timing jitter.
3. **Guard 3 (Static Learning Rate)**: Rejects runs where the learning rate does not modulate according to the configured warmup/cosine decay schedule.
4. **Guard 4 (Clustered Seed Step-250 Losses)**: Rejects runs where distinct random seeds produce identical step-250 loss within $0.01$ nats.
5. **Guard 5 (Parameter Count Formula Mismatch)**: Verifies that declared model parameter count exactly matches the architectural formula (accounting for tied weights, biases, and layernorms).
6. **Guard 6 (Arithmetic Progression of Final Losses)**: Rejects runs where final validation losses across seeds form an arithmetic sequence ($\text{std} = 0$).
7. **Guard 7 (Identical Empirical Results Across Different Hashes)**: Rejects any published entry reporting identical cross-entropy losses ($U, B, T$) across different dataset hashes.
8. **Guard 8 (Published Value Without Raw Log)**: Rejects any published run citation that lacks an authentic, verifiable worker log file on disk.
9. **Guard 9 (Val Loss Above Chance After 100 Steps)**: Rejects any run whose validation loss exceeds $\ln(\text{vocab}) + 0.2$ after step 100 (catches tokenizer/vocabulary mismatches or training divergence).
10. **Guard 10 (Mixed Tokenizer Gate Comparison)**: Rejects any per-token gate comparison that mixes tokenizer IDs across model and baseline.
11. **Guard 11 (Train/Eval 32-Gram Overlap > 2%)**: Rejects any run whose training token array overlaps its evaluation array by more than 2% on exact 32-grams.
12. **Guard 12 (Rolling SHA-256 Chain & Footer Seal)**: Verifies via `verifyChainedJsonl` (`packages/ml-core/src/logChain.ts`) that every line in every Beat 5 worker log carries `commit`, `configHash`, `prevHash`, and `lineHash = SHA-256(prevHash + "\n" + canonicalJson(body))` and terminates in a sealing `type: "footer"` line.
13. **Live Reproduction Gate (`pnpm results --reproduce 2`)**: Randomly selects 2 verified Beat 5 logs, live-re-runs them on WebGPU (`scripts/run_beat5_10seeds.mjs --repro-only`), and exits non-zero if reproduced final validation loss drifts by more than `0.03` nats/tok.

---

## 7. Measured Leak Lesson & Fast 4G Cold-Cache Load Evidence (R1k)

### Train/Val Leak Lesson (Scout 1,500 Steps, 3 Seeds: 42, 101, 202)
Built through `ShardGenerator` (200 pages, ~202k tokens) comparing Clean (`0` `leaked_val`) vs 20%-Leaked (`40/200` pages replaced by `leaked_val` from General VAL), evaluated on General VAL (`214,980` tok) and an **Unseen Units** evaluation set. **R1n correction:** the set originally measured here had `41,929` tok and included **Hamlet Act V**, which belongs to the sealed Hamlet (33.7% of that set's 16-grams match the Sealed Test; Hamlet Act V alone 99.99%). It was therefore not independent of the sealed test and is retracted. The corrected set is **The Merchant of Venice Act IV**, **Othello Act V**, **The Tempest Act V**: `27,769` tok, `63,444` chars, sha256 `5452c6c5...`, 0/27,754 16-gram matches against the Sealed Test and General VAL ([raw](results/runs/logs/r1n/07-unseen-units-recomputed.jsonl)). It is held out only from the 200-page test vaults, not from canonical TRAIN.

| Condition | `leakageScore` (16-gram) | `train-val-leakage` Finding | Mean General VAL | Mean Unseen Units (old 4-unit set, retracted) | Mean Unseen Units (corrected 3-unit set) |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Clean Vault (200 clean)** | `0.0223%` | `null` | `4.2060` | `4.2379` | NOT MEASURED |
| **20%-Leaked Vault (160 clean + 40 `leaked_val`)** | `19.0873%` | **critical** (`valLoss: 3.82 vs probeLoss: 4.20`) | `3.8338` | `4.2257` | NOT MEASURED |

The later ten-draw browser-harvested experiment measured a mean paired General VAL change of −0.2724 nats/token (nominal 95% interval [−0.2872, −0.2577]) and a Sealed Test change of +0.0089 nats/token ([−0.0061, +0.0240]). The rows above record the earlier 200-page experiment and its distinct evaluation set. [Ten-draw results](results/runs/logs/l1b/01-statistics.txt)

### Fast 4G Cold-Cache Load Profile (`1.5 Mbps`, `40 ms RTT`, Real Brotli, 3 Repeats)
- **Controllable character**: mean `7.81 s` (`7.82, 7.81, 7.80 s`), `1,394,340 B` (`1.33 MB`) wire bytes.
- **First harvestable page**: mean `7.81 s` (`0.00 s` delay from full canonical corpus; initial Region 1 pages spawn from bundled `browserCleanTrain` with 0% VAL overlap).
- **BPE + General VAL ready**: mean `15.44 s` (`1,859,823 B`).
- **Deferred `/data/train_corpus_canonical.txt` (`1,630,250 B` br)**: starts at mean `15.38 s` (strictly after `loadShippedBrowserAssets()`), finishes at `27.04 s`.

---

## 8. Shipped-Renderer PERF1, Preset S Throughput & Beat 5 Re-Measurement (R1o)
*Source: [`docs/results/runs/logs/r1o/04-perf-remeasure.json`](file:///d:/NeuroArena/docs/results/runs/logs/r1o/04-perf-remeasure.json). Headed `Chrome/158.0.8127.109`, `1920×1080`, `NVIDIA GeForce RTX 3050 Laptop GPU` (`0x25a2`), shipped `Auto` config (`WebGL2 (Auto)` 3D renderer + WebGPU compute ML), 3 cold-start repeats with 5 s warm-up each. Earlier PERF1 / Camp timing numbers are **WebGPU backend, superseded**.*

- **PERF1 (5 spots × 3 tiers, 3-repeat means)**:
  - **Low**: `97.4–108.2 FPS` (`9.26–10.30 ms` frame, `7.08–7.88 ms` CPU, `0.10–0.12 ms` GPU timer query, `96–182` draw calls, `181,964–206,764` tris)
  - **Medium**: `96.2–104.6 FPS` (`9.57–10.41 ms` frame, `7.34–8.13 ms` CPU, `0.18–0.19 ms` GPU timer query, `229–349` draw calls, `391,908–443,052` tris)
  - **High**: `77.7–92.9 FPS` (`10.76–12.89 ms` frame, `7.81–10.07 ms` CPU, `0.18–0.21 ms` GPU timer query, `322–536` draw calls, `627,940–772,556` tris)
- **Preset S (`128/4/4/512`, `B=16, T=128`, 150 steps after 10-step warm-up, 3 repeats)**:
  - **Camp visible (High tier)**: `34,901 ± 263 tok/s` (`58.68 ms/step`)
  - **Headless (3D stopped)**: `56,142 ± 3,297 tok/s` (`36.56 ms/step`)
- **Beat 5 Wall-Clock (Scout `96/3/3/384`, 1,500 steps, val/125, Camp visible High tier, 3 repeats)**:
  - `60,961 ± 2,393 ms` (`58,368`, `63,085`, `61,431 ms`; mean `bestVal = 4.2878`)
