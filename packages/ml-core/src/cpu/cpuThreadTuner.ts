/**
 * Thread Auto-Tuner for CpuWasmTrainer (Part B.3).
 *
 * On first CPU training launch for a given preset & hardware profile, runs a brief (~1.2–1.5s)
 * calibration comparing 1 vs 2 vs N workers (leaving >= 1 core for the main render thread and
 * respecting TrainingBudget/battery-saver caps), caches the winning thread count in IndexedDB,
 * and returns it on subsequent launches without re-benchmarking.
 */

import { GPTConfig } from '../types.js';
import { CpuWasmTrainer } from './cpuWasmTrainer.js';

const IDB_NAME = 'NeuroArenaThreadTuneDB';
const IDB_STORE = 'calibration';
const CALIBRATION_VERSION = 'v2-sab-atomics';

export interface ThreadCalibrationResult {
  key: string;
  bestThreads: number;
  timingsMs: Record<number, number>;
  timestamp: number;
  cached: boolean;
}

function makeCacheKey(config: GPTConfig, batchSize: number, maxThreads: number): string {
  const hw = typeof navigator !== 'undefined' ? (navigator.hardwareConcurrency || 2) : 2;
  const ua = typeof navigator !== 'undefined' ? (navigator.userAgent || '').slice(0, 64) : 'node';
  return `${CALIBRATION_VERSION}|${config.dModel}x${config.nLayers}x${config.contextLen}|B${batchSize}|hw${hw}|cap${maxThreads}|${ua}`;
}

async function readIdb(key: string): Promise<ThreadCalibrationResult | null> {
  if (typeof indexedDB === 'undefined') return null;
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(IDB_STORE)) {
          req.result.createObjectStore(IDB_STORE, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction(IDB_STORE, 'readonly');
        const getReq = tx.objectStore(IDB_STORE).get(key);
        getReq.onsuccess = () => {
          db.close();
          resolve(getReq.result ? { ...getReq.result, cached: true } : null);
        };
        getReq.onerror = () => { db.close(); resolve(null); };
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeIdb(entry: ThreadCalibrationResult): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(IDB_STORE)) {
          req.result.createObjectStore(IDB_STORE, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(entry);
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
 * Calibrates optimal thread count for `config` + `batchSize` within `maxBudgetThreads`.
 * Always leaves at least 1 core for the main thread and never exceeds `maxBudgetThreads`.
 */
export async function calibrateCpuThreads(
  config: GPTConfig,
  batchSize: number,
  maxBudgetThreads: number,
  signal?: AbortSignal
): Promise<ThreadCalibrationResult> {
  signal?.throwIfAborted();
  const hasCOI =
    typeof globalThis !== 'undefined' &&
    Boolean((globalThis as any).crossOriginIsolated) &&
    typeof SharedArrayBuffer !== 'undefined';
  const hw =
    typeof navigator !== 'undefined' && typeof navigator.hardwareConcurrency === 'number'
      ? navigator.hardwareConcurrency
      : 2;

  const hardCap = hasCOI ? Math.max(1, Math.min(hw - 1, maxBudgetThreads, batchSize, 4)) : 1;
  const key = makeCacheKey(config, batchSize, hardCap);

  if (hardCap <= 1) {
    return { key, bestThreads: 1, timingsMs: { 1: 0 }, timestamp: Date.now(), cached: false };
  }

  const cached = await readIdb(key);
  signal?.throwIfAborted();
  if (cached && cached.bestThreads >= 1 && cached.bestThreads <= hardCap) {
    return cached;
  }

  const candidates = Array.from(new Set([1, Math.min(2, hardCap), hardCap])).sort((a, b) => a - b);
  const T = config.contextLen;
  const V = config.vocabSize;
  const inputs = new Uint32Array(batchSize * T);
  const targets = new Uint32Array(batchSize * T);
  for (let i = 0; i < inputs.length; i++) {
    inputs[i] = (i * 17 + 3) % V;
    targets[i] = ((i + 1) * 17 + 3) % V;
  }
  const batch = { inputs, targets, batchSize, seqLen: T };

  const timingsMs: Record<number, number> = {};
  let bestThreads = 1;
  let bestMs = Infinity;

  for (const n of candidates) {
    signal?.throwIfAborted();
    const trainer = new CpuWasmTrainer({ maxThreads: n });
    const stop = () => trainer.dispose();
    signal?.addEventListener('abort', stop, { once: true });
    try {
      await trainer.init(config, { vocabSize: V, version: 'bpe1024-v2' }, {
        batchSize,
        contextLen: T,
        lr: 3e-3,
        warmupSteps: 2,
        totalSteps: 20,
        seed: 42,
        threads: n
      });
      // 1 warmup step
      await trainer.step(batch);
      // Time up to 6 steps or 400ms per candidate (total <= ~1.2–1.5s)
      const t0 = performance.now();
      let steps = 0;
      while (steps < 6 && performance.now() - t0 < 400) {
        await trainer.step(batch);
        steps++;
      }
      const msPerStep = (performance.now() - t0) / Math.max(1, steps);
      timingsMs[n] = Number(msPerStep.toFixed(2));
      if (msPerStep < bestMs) {
        bestMs = msPerStep;
        bestThreads = n;
      }
    } finally {
      signal?.removeEventListener('abort', stop);
      trainer.dispose();
    }
  }

  const result: ThreadCalibrationResult = {
    key,
    bestThreads,
    timingsMs,
    timestamp: Date.now(),
    cached: false
  };
  await writeIdb(result);
  return result;
}
