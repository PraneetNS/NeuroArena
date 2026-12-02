# Tamper-Proof Asset Manifest & Fetch Validation Specification

## 1. Threat Model & Root Cause Mitigation

In client-side single page applications (SPAs), a classic failure mode occurs when a request for a static data asset (e.g. `corpora/tutorial.txt` or `checkpoints/elder.json`) returns HTTP 200 with `text/html` containing the fallback `index.html`. 

If a neural network trainer ingests this response, it trains on HTML markup rather than actual corpus text, causing catastrophic loss regression (train loss plummeting while validation loss explodes beyond random baseline).

---

## 2. Hardened Asset Validation Architecture

NeuroArena routes all static asset fetches through a unified gateway: `fetchValidatedAsset` (`packages/ml-core/src/assetLoader.ts`).

### Strict Verification Gates
Every asset fetch must pass four sequential gates before being delivered to the engine or ML runtime:

```mermaid
flowchart TD
    A[Fetch Asset URL] --> B{Content-Type == text/html?}
    B -- Yes --> FAIL[Loud Failure: HTML Response Detected]
    B -- No --> C{Length < minBytes?}
    C -- Yes --> FAIL2[Loud Failure: Payload Truncated]
    C -- No --> D{SHA-256 Matches Manifest?}
    D -- No --> FAIL3[Loud Failure: Cryptographic Mismatch]
    D -- Yes --> SUCCESS[Deliver Validated Asset Buffer]
```

1. **HTML Response Guard**:
   Checks `response.headers.get('content-type')`. Any response containing `text/html` is immediately rejected.
2. **Minimum Length Guard**:
   Enforces a strict minimum byte threshold (e.g., tokenizers $\ge 500$ bytes, corpora $\ge 1,000$ bytes, model checkpoints $\ge 10,000$ bytes).
3. **MIME Type Validation**:
   Verifies that JSON files declare `application/json` and binary buffers declare `application/octet-stream`.
4. **SHA-256 Cryptographic Checksum**:
   Computes the SHA-256 digest of the payload using the Web Crypto API (`crypto.subtle.digest('SHA-256', data)`) and compares against the build-time asset manifest (`assetManifest.ts`).

---

## 3. Server Configuration & SPA 404 Routing

In Vite development and production preview configurations:
- Requests for URLs containing file extensions (e.g., `*.json`, `*.bin`, `*.txt`) that do not exist on disk return explicit **HTTP 404 Not Found**, rather than serving `index.html`.
- The game UI detects asset loading failures and renders a diegetic Ancient Glyph Corrupted error screen instead of allowing silent training failure.

---

## 4. Shipped Manifest Entries & Deferred Fast 4G Loading Order

Canonical entries verified by `packages/ml-core/src/assetManifest.ts`:
- `/assets/elder_preset_s.bin` (`1,882,436 B`, SHA-256 `2546232a...`, `splitId: shakespeare-4play-v2`, `valLoss: 3.159841`)
- `/assets/elder_austen_tuned.bin` (`1,882,416 B`, SHA-256 `b473198a...`, 100 steps, 25% replay)
- `/data/bpe_1024.json` (`34,361 B`, SHA-256 `5f63788d...`, `bpe1024-v2`)
- `/assets/val_tokens_215k.bin` (`429,960 B`, SHA-256 `8e0580fd...`, 214,980 General VAL tokens)
- `/data/train_corpus_canonical.txt` (`4,919,858 B` raw / `1,630,250 B` Brotli)

To prevent the 1.55 MiB Brotli canonical corpus from delaying first playable interaction on Fast 4G (`1.5 Mbps`, `40 ms RTT`, cold cache), `ShardWorld` spawns initial Region 1 pages synchronously from bundled `browserCleanTrain` (1.22M clean TRAIN chars, 0% VAL overlap; controllable character & first harvestable page at mean `7.81 s`), while `/data/train_corpus_canonical.txt` is fetched lazily in the background only after `loadShippedBrowserAssets()` completes (starting at mean `15.38 s` and finishing at `27.04 s`).
