/**
 * Elder Pebble ("a tiny elder"): optional pretrained Pebble-XL checkpoint
 * (64/4/4/256, T=64, 269,696 params) for Compatibility Mode (CPU/WASM).
 *
 * - Block-symmetric INT8 quantization (blockSize=64, 1x Float32 scale per block):
 *   269,696 B int8 + 16,856 B scales ≈ 287 KB raw (before Brotli).
 * - Lazy-loaded ONLY when requested by the player (Oracle / Observatory in Compatibility Mode).
 * - Cached persistently in IndexedDB (and served offline via Service Worker).
 */

import { penaliseRepeats } from '../sampler.js';
import { ElderCheckpointManifest } from '../checkpoint.js';
import { GPTConfig } from '../types.js';
import { ByteBPE } from '../tokenizers/bpe.js';
import { CpuWasmEngine, type KvCacheSnapshot } from './cpuWasmEngine.js';

export const ELDER_PEBBLE_ASSET_URL = '/assets/elder_pebble_int8.bin';
export const ELDER_PEBBLE_CONFIG: GPTConfig = {
  vocabSize: 1024,
  dModel: 64,
  nLayers: 4,
  nHeads: 4,
  dFF: 256,
  contextLen: 64
};
export const ELDER_PEBBLE_BLOCK_SIZE = 64;

const MAGIC = 'NAQ8';
const IDB_NAME = 'NeuroArenaElderPebbleDB';
const IDB_STORE = 'checkpoints';

export interface ElderPebbleBundle {
  manifest: ElderCheckpointManifest;
  weights: Float32Array;
  quantFormat: 'int8-blk64' | 'fp32';
  rawBytes: number;
}

/**
 * Packs a Float32Array weight vector into a self-describing block-symmetric INT8 binary
 * with a JSON manifest header (`NAQ8` + u32 headerLen + headerJSON + u32 blockSize + f32 scales + i8 values).
 */
export function packInt8BlockCheckpoint(
  weights: Float32Array,
  manifest: ElderCheckpointManifest,
  blockSize: number = ELDER_PEBBLE_BLOCK_SIZE
): Uint8Array {
  const n = weights.length;
  const numBlocks = Math.ceil(n / blockSize);
  const scales = new Float32Array(numBlocks);
  const qvals = new Int8Array(n);

  for (let b = 0; b < numBlocks; b++) {
    const start = b * blockSize;
    const end = Math.min(n, start + blockSize);
    let maxAbs = 0;
    for (let i = start; i < end; i++) {
      const a = Math.abs(weights[i]);
      if (a > maxAbs) maxAbs = a;
    }
    const scale = maxAbs > 0 ? maxAbs / 127 : 1;
    scales[b] = scale;
    const inv = maxAbs > 0 ? 127 / maxAbs : 0;
    for (let i = start; i < end; i++) {
      qvals[i] = Math.max(-127, Math.min(127, Math.round(weights[i] * inv)));
    }
  }

  const headerBytes = new TextEncoder().encode(JSON.stringify({ ...manifest, quantFormat: 'int8-blk64', blockSize }));
  const totalLen = 4 + 4 + headerBytes.length + 4 + scales.byteLength + qvals.byteLength;
  const out = new Uint8Array(totalLen);
  const view = new DataView(out.buffer);
  out[0] = MAGIC.charCodeAt(0);
  out[1] = MAGIC.charCodeAt(1);
  out[2] = MAGIC.charCodeAt(2);
  out[3] = MAGIC.charCodeAt(3);
  view.setUint32(4, headerBytes.length, true);
  out.set(headerBytes, 8);
  let off = 8 + headerBytes.length;
  // Pad off to 4 bytes if needed? Use copy via DataView / Uint8Array to stay alignment-safe.
  view.setUint32(off, blockSize, true);
  off += 4;
  out.set(new Uint8Array(scales.buffer, scales.byteOffset, scales.byteLength), off);
  off += scales.byteLength;
  out.set(new Uint8Array(qvals.buffer, qvals.byteOffset, qvals.byteLength), off);
  return out;
}

/**
 * Unpacks an `NAQ8` block-symmetric INT8 binary into Float32 weights + manifest.
 */
export function unpackInt8BlockCheckpoint(bytes: Uint8Array): ElderPebbleBundle {
  const magic = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  if (magic !== MAGIC) {
    throw new Error(`Invalid Elder Pebble magic: "${magic}" (expected "${MAGIC}")`);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerLen = view.getUint32(4, true);
  const headerStr = new TextDecoder().decode(bytes.subarray(8, 8 + headerLen));
  const manifest = JSON.parse(headerStr) as ElderCheckpointManifest;
  let off = 8 + headerLen;
  const blockSize = view.getUint32(off, true);
  off += 4;

  const n = manifest.totalParams;
  const numBlocks = Math.ceil(n / blockSize);
  const scales = new Float32Array(numBlocks);
  for (let b = 0; b < numBlocks; b++) {
    scales[b] = view.getFloat32(off + b * 4, true);
  }
  off += numBlocks * 4;
  const weights = new Float32Array(n);
  for (let b = 0; b < numBlocks; b++) {
    const scale = scales[b];
    const start = b * blockSize;
    const end = Math.min(n, start + blockSize);
    for (let i = start; i < end; i++) {
      const q = view.getInt8(off + i);
      weights[i] = q * scale;
    }
  }
  return { manifest, weights, quantFormat: 'int8-blk64', rawBytes: bytes.byteLength };
}

async function idbGet(key: string): Promise<ArrayBuffer | null> {
  if (typeof indexedDB === 'undefined') return null;
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(IDB_STORE)) {
          req.result.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction(IDB_STORE, 'readonly');
        const g = tx.objectStore(IDB_STORE).get(key);
        g.onsuccess = () => { db.close(); resolve((g.result as ArrayBuffer) || null); };
        g.onerror = () => { db.close(); resolve(null); };
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbPut(key: string, buf: ArrayBuffer): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(IDB_STORE)) {
          req.result.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(buf, key);
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => { db.close(); resolve(); };
      };
      req.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

/**
 * Lazy-loads Elder Pebble with IndexedDB caching. Fetches from `url` ONLY when called.
 */
export async function loadElderPebbleCheckpoint(
  url: string = ELDER_PEBBLE_ASSET_URL
): Promise<ElderPebbleBundle> {
  const cached = await idbGet(url);
  if (cached) {
    return unpackInt8BlockCheckpoint(new Uint8Array(cached));
  }
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch Elder Pebble (${res.status}): ${url}`);
  }
  const buf = await res.arrayBuffer();
  await idbPut(url, buf);
  return unpackInt8BlockCheckpoint(new Uint8Array(buf));
}

export interface CpuOracleTokenStep {
  token: string;
  tokenId: number;
  step: number;
  entropy: number;
  surprise: number;
  top5: Array<{ id: number; prob: number; logit: number; tokenStr: string }>;
}

/**
 * Lightweight CPU/WASM streaming generator matching the Oracle `generate()` interface.
 * Works with zero WebGPU dependency.
 */
export class CpuOracleGenerator {
  private engine: CpuWasmEngine | null = null;
  private readonly config: GPTConfig;
  private readonly weights: Float32Array;
  private readonly tokenizer: ByteBPE;

  constructor(config: GPTConfig, weights: Float32Array, tokenizer: ByteBPE) {
    this.config = config;
    this.weights = weights;
    this.tokenizer = tokenizer;
  }

  private async ensureEngine(): Promise<CpuWasmEngine> {
    if (!this.engine) {
      this.engine = await CpuWasmEngine.create(this.config, 1, this.config.contextLen, {
        weights: this.weights,
        seed: 42
      });
    }
    return this.engine;
  }

  public async *generate(
    prompt: string,
    opts: {
      temperature?: number;
      topK?: number;
      topP?: number;
      minP?: number;
      repetitionPenalty?: number;
      maxTokens?: number;
      seed?: number;
      signal?: AbortSignal;
    } = {}
  ): AsyncGenerator<CpuOracleTokenStep> {
    const engine = await this.ensureEngine();
    const T = this.config.contextLen;
    const V = this.config.vocabSize;
    const temp = Math.max(0.05, opts.temperature ?? 0.8);
    const topK = Math.max(1, Math.min(V, opts.topK ?? 10));
    const topP = Math.max(0.05, Math.min(1, opts.topP ?? 0.9));
    const minP = opts.minP ?? 0;
    const repPen = opts.repetitionPenalty ?? 1.0;
    const maxTokens = opts.maxTokens ?? 50;

    let rngState = ((opts.seed ?? 1337) >>> 0) || 1;
    const nextRand = () => {
      rngState = (rngState + 0x6d2b79f5) >>> 0;
      let t = Math.imul(rngState ^ (rngState >>> 15), 1 | rngState);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };

    const ctx = Array.from(this.tokenizer.encode(prompt));
    if (ctx.length === 0) ctx.push(0);
    const probs = new Float32Array(V);

    // Cached decoding: prefill the prompt window once, then append each
    // sampled token as a single new position. When the window is full,
    // prefill again with the shifted window so positional embeddings match
    // the old full recompute on ctx.slice(-T).
    let logits = engine.prefillCached(ctx.slice(-T));
    // The engine is shared across generate() calls, so this stream keeps
    // its own copy of the cache rows. Another stream may prefill while
    // this one is suspended at a yield, and restoring before each decode
    // keeps this stream decoding against its own prompt.
    let cacheLength = engine.kvCacheLength;
  let cache: KvCacheSnapshot | null = cacheLength < T ? engine.snapshotKvCache() : null;

    for (let step = 0; step < maxTokens; step++) {
      if (opts.signal?.aborted) break;

      penaliseRepeats(logits, ctx.slice(-T), repPen);

      let maxL = -Infinity;
      for (let v = 0; v < V; v++) if (logits[v] > maxL) maxL = logits[v];
      let sumE = 0;
      for (let v = 0; v < V; v++) {
        const e = Math.exp((logits[v] - maxL) / temp);
        probs[v] = e;
        sumE += e;
      }
      for (let v = 0; v < V; v++) probs[v] /= sumE;

      // Entropy over full distribution
      let entropy = 0;
      for (let v = 0; v < V; v++) {
        if (probs[v] > 1e-12) entropy -= probs[v] * Math.log2(probs[v]);
      }

      // Top-K / Top-P sampling
      const order = Array.from({ length: V }, (_, i) => i).sort((a, b) => probs[b] - probs[a]);
      const top5 = order.slice(0, 5).map((id) => ({
        id,
        prob: probs[id],
        logit: logits[id],
        tokenStr: this.tokenizer.decode([id])
      }));

      const kept: number[] = [];
      let cum = 0;
      for (let i = 0; i < Math.min(topK, order.length); i++) {
        if (probs[order[i]] < probs[order[0]] * minP) break;
        kept.push(order[i]);
        cum += probs[order[i]];
        if (cum >= topP) break;
      }
      let r = nextRand() * cum;
      let pick = kept[0];
      for (const id of kept) {
        r -= probs[id];
        if (r <= 0) { pick = id; break; }
      }

      const surprise = -Math.log2(Math.max(1e-12, probs[pick]));
      ctx.push(pick);
      yield {
        token: this.tokenizer.decode([pick]),
        tokenId: pick,
        step,
        entropy,
        surprise,
        top5
      };

      if (step + 1 < maxTokens && !opts.signal?.aborted) {
        if (cache && cacheLength < T) {
          engine.restoreKvCache(cache);
          logits = engine.decodeCached(pick);
        } else {
          logits = engine.prefillCached(ctx.slice(-T));
        }
        cacheLength = engine.kvCacheLength;
      cache = cacheLength < T ? engine.snapshotKvCache() : null;
      }

      // Yield briefly to keep UI responsive
      if (step % 4 === 3) await new Promise((res) => setTimeout(res, 0));
    }
  }
}
