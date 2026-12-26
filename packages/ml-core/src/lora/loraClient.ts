/** Starts an adapter run in its own worker, and keeps finished adapters in IndexedDB. */
import type { LoraAdapter, LoraAdapterInfo } from './lora.js';
import { decodeAdapter, encodeAdapter } from './lora.js';
import type { LoraJob, LoraProgress, LoraReply, LoraResult } from './lora.worker.js';
import { MODEL_PRESETS } from '../cpu/trainingBudget.js';
import { ELDER_PEBBLE_CONFIG } from '../cpu/elderPebble.js';
import type { GPTConfig } from '../types.js';

export type { LoraJob, LoraProgress, LoraResult } from './lora.worker.js';

export const loraBaseConfig = (base: LoraAdapterInfo['base']): GPTConfig => (base === 'elder-s' ? MODEL_PRESETS.S.config : ELDER_PEBBLE_CONFIG);

export function trainAdapter(job: LoraJob, onProgress: (p: LoraProgress) => void, signal?: AbortSignal): Promise<LoraResult> {
  const worker = new Worker(new URL('./lora.worker.ts', import.meta.url), { type: 'module' });
  return new Promise<LoraResult>((resolve, reject) => {
    worker.onmessage = ({ data }: MessageEvent<LoraReply>) => {
      if ('progress' in data) onProgress(data.progress);
      else if ('result' in data) resolve(data.result);
      else reject(new Error(data.error));
    };
    worker.onerror = () => reject(new Error('Training could not start in this browser.'));
    signal?.addEventListener('abort', () => reject(new DOMException('Stopped.', 'AbortError')), { once: true });
    worker.postMessage(job);
  }).finally(() => worker.terminate());
}

const DB = 'neuroarena_adapters';
const STORE = 'adapters';

function transact<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE, { keyPath: 'id' });
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction(STORE, mode);
      const request = run(tx.objectStore(STORE));
      tx.oncomplete = () => { open.result.close(); resolve(request.result); };
      tx.onabort = () => { open.result.close(); reject(tx.error); };
    };
  });
}

/** Stored in the same compact form that is synced, newest first. Unreadable ones are skipped. */
export async function listAdapters(): Promise<LoraAdapter[]> {
  const rows = await transact<Array<{ id: string; bytes: Uint8Array }>>('readonly', (s) => s.getAll());
  return rows.flatMap(({ id, bytes }) => {
    try {
      return [decodeAdapter(bytes, loraBaseConfig)];
    } catch (err) {
      console.warn(`[LoRA] Skipping stored adapter ${id}:`, err);
      return [];
    }
  }).sort((a, b) => b.trainedAt - a.trainedAt);
}
export const saveAdapter = async (adapter: LoraAdapter): Promise<void> => void (await transact('readwrite', (s) => s.put({ id: adapter.id, bytes: encodeAdapter(adapter) })));
export const deleteAdapter = async (id: string): Promise<void> => void (await transact('readwrite', (s) => s.delete(id)));
