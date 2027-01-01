/**
 * The language models a player has trained.
 *
 * A finished run hands over its best-validation weights together with the exact tokenizer it was
 * trained with. Records live in IndexedDB and can be exported to one portable file:
 *   "NAPM" | u32 header length | JSON header (space-padded to 4 bytes) | float32 weights
 */
import { GPTConfig } from './types.js';
import { TinyGPT } from './model.js';
import { countModelParams } from './diagnostics.js';
import { ByteBPE } from './tokenizers/bpe.js';
import { GpuContext } from './gpu/context.js';
import { GpuKvModel } from './gpu/kvModel.js';
import { CpuOracleGenerator } from './cpu/elderPebble.js';

export interface PlayerModelInfo {
  id: string;
  name: string;
  config: GPTConfig;
  tokenizerJson: string;
  tokenizerId: string;
  params: number;
  bestValLoss: number;
  bestStep: number;
  steps: number;
  trainTokens: number;
  pages: number;
  backend: 'webgpu' | 'cpu-wasm';
  /** Kneser-Ney gates computed from the same vault, for "did it beat counting?" */
  bigramLoss?: number;
  trigramLoss?: number;
  trainedAt: number;
  /** Random id of the player who trained it (see getPlayerId). */
  owner?: string;
  /** Trained by someone else. */
  imported?: boolean;
}

export interface PlayerModel extends PlayerModelInfo {
  weights: Float32Array;
}

/** What both the WebGPU and the WASM generator provide. */
export interface TextGenerator {
  /** Frees graphics memory; the WASM generator has none. */
  destroy?(): void;
  generate(
    prompt: string,
    options: { temperature?: number; topK?: number; topP?: number; minP?: number; repetitionPenalty?: number; maxTokens?: number; seed?: number; signal?: AbortSignal }
  ): AsyncIterable<{ token: string; tokenId: number; step: number; entropy: number; surprise: number; top5: Array<{ id: number; prob: number; logit: number; tokenStr?: string }> }>;
}

const DB_NAME = 'neuroarena_models';
const STORE = 'models';
const MAGIC = 0x4d50414e; // "NAPM"

const PLAYER_KEY = 'na_player_id';
let playerId = '';
/** A random id that says nothing about the player. It travels with save files, so restored models stay theirs. */
export function getPlayerId(): string {
  try { playerId = localStorage.getItem(PLAYER_KEY) || playerId; } catch { /* private window */ }
  if (!playerId) playerId = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');
  try { localStorage.setItem(PLAYER_KEY, playerId); } catch { /* kept for this session */ }
  return playerId;
}

/** Used when IndexedDB is unavailable (private windows, Node). */
const memory = new Map<string, PlayerModel>();

function openDb(strict = false): Promise<IDBDatabase | null> {
  if (strict && typeof indexedDB === 'undefined') return Promise.reject(new Error('Model storage is unavailable.'));
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      if (strict) reject(request.error ?? new Error('Model storage could not be opened.'));
      else resolve(null);
    };
  });
}

async function transact<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>, fallback: () => T, strict = false): Promise<T> {
  const db = await openDb(strict);
  if (!db) return fallback();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = run(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/** Newest first. */
export async function listPlayerModels({ strict = false, onUnreadable }: { strict?: boolean; onUnreadable?: () => void } = {}): Promise<PlayerModel[]> {
  const all = await transact<PlayerModel[]>('readonly', (s) => s.getAll(), () => [...memory.values()], strict);
  return all.filter((m) => {
    try {
      assertComplete(m);
      return true;
    } catch (err) {
      if (strict && !onUnreadable) throw err;
      onUnreadable?.();
      console.warn(`[PlayerModel] Skipping stored model ${m?.id}:`, err);
      return false;
    }
  }).sort((a, b) => b.trainedAt - a.trainedAt);
}

export async function savePlayerModel(model: PlayerModel): Promise<void> {
  assertUsable(model);
  await transact<IDBValidKey>('readwrite', (s) => s.put(model), () => {
    memory.set(model.id, model);
    return model.id;
  });
}

/** Imports an entire set or leaves all existing models in place. */
export async function restorePlayerModels(models: PlayerModel[], check: () => void, signal?: AbortSignal): Promise<void> {
  if (models.length === 0) return;
  const db = await openDb(true);
  if (!db) throw new Error('Model storage is unavailable.');
  try {
    check();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      const abort = () => { try { tx.abort(); } catch { /* already finished */ } };
      let failure: unknown;
      tx.oncomplete = () => { signal?.removeEventListener('abort', abort); resolve(); };
      tx.onabort = () => { signal?.removeEventListener('abort', abort); reject(failure ?? tx.error ?? new Error('Model restore cancelled.')); };
      signal?.addEventListener('abort', abort, { once: true });
      try {
        const store = tx.objectStore(STORE);
        for (const model of models) store.put(model);
      } catch (error) {
        failure = error;
        abort();
      }
    });
  } finally {
    db.close();
  }
}

export async function deletePlayerModel(id: string): Promise<void> {
  await transact<undefined>('readwrite', (s) => s.delete(id), () => void memory.delete(id));
}

/** Says what is wrong with a model's description, or returns null. Screens format these fields without checking. */
function describeInfoProblem(info: Partial<PlayerModelInfo>): string | null {
  for (const key of ['id', 'name', 'tokenizerJson', 'tokenizerId'] as const) {
    if (typeof info[key] !== 'string' || info[key] === '') return `${key} is missing`;
  }
  for (const key of ['params', 'bestValLoss', 'bestStep', 'steps', 'trainTokens', 'pages', 'trainedAt'] as const) {
    if (!Number.isFinite(info[key])) return `${key} is missing`;
  }
  for (const key of ['bigramLoss', 'trigramLoss'] as const) {
    if (info[key] !== undefined && !Number.isFinite(info[key])) return `${key} is not a number`;
  }
  for (const key of ['vocabSize', 'dModel', 'nLayers', 'nHeads', 'dFF', 'contextLen'] as const) {
    const value = info.config?.[key];
    if (!Number.isInteger(value) || value! < 1) return `config.${key} is missing`;
  }
  return null;
}

/** Rejects weights that do not fit their architecture or never trained, before anything loads them. */
export function assertUsable(model: PlayerModel): void {
  const expected = countModelParams(model.config);
  if (model.weights.length !== expected) {
    throw new Error(`Model file is damaged: ${model.weights.length} weights for an architecture that needs ${expected}.`);
  }
  let energy = 0;
  for (let i = 0; i < model.weights.length; i++) energy += Math.abs(model.weights[i]);
  if (!Number.isFinite(energy) || energy === 0) throw new Error('Model weights are empty or not finite.');
}

/** Everything a screen or generator relies on: description, tokenizer and weights. */
function assertComplete(model: PlayerModel): void {
  const problem = describeInfoProblem(model);
  if (problem) throw new Error(`This model file is incomplete: ${problem}.`);
  if (ByteBPE.fromJSON(model.tokenizerJson).vocabSize > model.config.vocabSize) throw new Error('This model file is damaged: its tokenizer does not fit its network.');
  if (!(model.weights instanceof Float32Array)) throw new Error('This model file is damaged: its weights are missing.');
  assertUsable(model);
}

export function encodePlayerModel(model: PlayerModel): Uint8Array {
  assertUsable(model);
  const { weights, ...info } = model;
  let header = JSON.stringify(info);
  while (new TextEncoder().encode(header).length % 4 !== 0) header += ' ';
  const headerBytes = new TextEncoder().encode(header);
  const out = new Uint8Array(8 + headerBytes.length + weights.length * 4);
  const view = new DataView(out.buffer);
  view.setUint32(0, MAGIC, true);
  view.setUint32(4, headerBytes.length, true);
  out.set(headerBytes, 8);
  out.set(new Uint8Array(weights.buffer, weights.byteOffset, weights.byteLength), 8 + headerBytes.length);
  return out;
}

export function decodePlayerModel(bytes: Uint8Array): PlayerModel {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 12 || view.getUint32(0, true) !== MAGIC) throw new Error('This is not a NeuroArena model file.');
  const headerLength = view.getUint32(4, true);
  if (8 + headerLength > bytes.length) throw new Error('Model file is cut short.');
  const info = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + headerLength))) as PlayerModelInfo;
  const weights = new Float32Array(bytes.slice(8 + headerLength).buffer);
  const model = { ...info, weights };
  assertComplete(model);
  return model;
}

/** WebGPU KV-cache generator when a device is available, single-thread WASM otherwise. Pass `gpu` to share one device between models. */
export async function createPlayerGenerator(model: PlayerModel, preferCpu = false, gpu: () => Promise<GpuContext> = () => GpuContext.create()): Promise<TextGenerator> {
  const tokenizer = ByteBPE.fromJSON(model.tokenizerJson);
  if (!preferCpu && typeof navigator !== 'undefined' && (navigator as Navigator & { gpu?: unknown }).gpu) {
    try {
      return new GpuKvModel(await gpu(), model.config, model.weights, tokenizer);
    } catch (err) {
      console.warn('[PlayerModel] WebGPU generator unavailable, using WASM:', err);
    }
  }
  return new CpuOracleGenerator(model.config, model.weights, tokenizer);
}

/** Inspectable CPU model for the Observatory. */
export function toTinyGPT(model: PlayerModel): TinyGPT {
  const net = new TinyGPT(model.config, 1);
  net.params.set(model.weights);
  return net;
}
