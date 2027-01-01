/**
 * Data Safety & Local Storage Management:
 * Handles complete save export/import, storage quota metering,
 * storage persistence requests, and safe reset with confirmation.
 */

export interface StorageEstimateInfo {
  supported: boolean;
  usedBytes: number;
  totalBytes: number;
  percentUsed: number;
  isPersistent: boolean;
  formattedUsed: string;
  formattedTotal: string;
}

import { WORLD_CORPUS_VERSION } from '@na/game-core/world-version';

export interface SaveBundle {
  version: number;
  worldVersion?: string;
  exportedAt: string;
  app: 'NeuroArena';
  data: Record<string, string>;
  /** Collected pages (IndexedDB). Missing in version 1 files. */
  vault?: unknown[];
  /** Trained models in the portable .napm format, base64. */
  models?: string[];
  /** Parts that could not be read when the file was made. */
  missing?: string[];
}

export const NA_STORAGE_PREFIXES = [
  'na_',
  'na_vault',
  'na_tutorial',
  'na_checkpoint',
  'na_workbench',
  'na_gpu_preference',
  'na_settings'
];

/** The online account's recovery code. Never part of a save file: files are shared, and the code opens the account. */
export const ONLINE_ACCOUNT_KEY = 'na_online_account';

/** Keys the game owns: the only ones a save file may contain or restore. */
const isGameKey = (key: string): boolean => key !== ONLINE_ACCOUNT_KEY && NA_STORAGE_PREFIXES.some((p) => key.startsWith(p)) || key.includes('neuroarena');

/**
 * Format raw byte counts to human-readable strings.
 */
export function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${units[i]}`;
}

/**
 * Get accurate local storage estimate from navigator.storage.
 */
export async function getStorageEstimate(): Promise<StorageEstimateInfo> {
  if (typeof navigator === 'undefined' || !navigator.storage || !navigator.storage.estimate) {
    return {
      supported: false,
      usedBytes: 0,
      totalBytes: 0,
      percentUsed: 0,
      isPersistent: false,
      formattedUsed: 'N/A',
      formattedTotal: 'N/A'
    };
  }

  try {
    const [estimate, isPersistent] = await Promise.all([
      navigator.storage.estimate(),
      navigator.storage.persisted ? navigator.storage.persisted() : Promise.resolve(false)
    ]);

    const used = estimate.usage || 0;
    const total = estimate.quota || 0;
    const percent = total > 0 ? (used / total) * 100 : 0;

    return {
      supported: true,
      usedBytes: used,
      totalBytes: total,
      percentUsed: parseFloat(percent.toFixed(2)),
      isPersistent: !!isPersistent,
      formattedUsed: formatBytes(used),
      formattedTotal: formatBytes(total)
    };
  } catch (err) {
    console.warn('[DataSafety] Failed to estimate storage:', err);
    return {
      supported: false,
      usedBytes: 0,
      totalBytes: 0,
      percentUsed: 0,
      isPersistent: false,
      formattedUsed: 'N/A',
      formattedTotal: 'N/A'
    };
  }
}

/**
 * Request persistent browser storage so data is never evicted under storage pressure.
 */
export async function requestStoragePersistence(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.persist) {
    try {
      return await navigator.storage.persist();
    } catch (err) {
      console.warn('[DataSafety] Failed to request storage persistence:', err);
    }
  }
  return false;
}

/** Reads or replaces every collected page. Opening here must not create the database at a lower version. */
async function vaultStore(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest | void, signal?: AbortSignal): Promise<unknown> {
  const { VAULT_DB_NAME, VAULT_STORE_NAME } = await import('@na/game-core');
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(VAULT_DB_NAME);
    open.onupgradeneeded = () => {
      const store = open.result.createObjectStore(VAULT_STORE_NAME, { keyPath: 'shardId' });
      store.createIndex('status', 'status', { unique: false });
      store.createIndex('collectedTime', 'collectedTime', { unique: false });
    };
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      let request: IDBRequest | void;
      let failure: unknown = null;
      try {
        signal?.throwIfAborted();
        const tx = open.result.transaction(VAULT_STORE_NAME, mode);
        const abort = () => { try { tx.abort(); } catch { /* already finished */ } };
        const close = () => { signal?.removeEventListener('abort', abort); open.result.close(); };
        tx.oncomplete = () => { close(); resolve(request?.result); };
        tx.onabort = () => { close(); reject(failure ?? tx.error ?? new Error('Page restore cancelled.')); };
        signal?.addEventListener('abort', abort, { once: true });
        try {
          request = run(tx.objectStore(VAULT_STORE_NAME));
        } catch (err) {
          failure = err;
          tx.abort(); // undoes everything `run` already queued
        }
      } catch (err) {
        open.result.close();
        reject(err);
      }
    };
  });
}

const toBase64 = (bytes: Uint8Array): string => {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
};

/**
 * Everything the player owns: settings and progress, collected pages, models (newest first).
 * Also used on the crash screen, so a part that cannot be read is left out and named, never fatal.
 */
export async function buildSave(): Promise<SaveBundle> {
  const saveMap: Record<string, string> = {};

  if (typeof localStorage !== 'undefined') {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && isGameKey(key)) {
        saveMap[key] = localStorage.getItem(key) || '';
      }
    }
  }

  const missing: string[] = [];
  let vault: unknown[] | undefined;
  try {
    vault = (await vaultStore('readonly', (s) => s.getAll())) as unknown[];
  } catch (err) {
    console.warn('[DataSafety] Pages could not be read:', err);
    missing.push('your pages');
  }
  let models: string[] | undefined;
  try {
    const { listPlayerModels, encodePlayerModel } = await import('@na/ml-core');
    models = [];
    const stored = await listPlayerModels({ strict: true, onUnreadable: () => missing.push('an unreadable model') });
    for (const model of stored) {
      try {
        models.push(toBase64(encodePlayerModel(model)));
      } catch (err) {
        console.warn('[DataSafety] A model could not be read:', err);
        missing.push(`the model “${model.name}”`);
      }
    }
  } catch (err) {
    console.warn('[DataSafety] Models could not be read:', err);
    missing.push('your models');
  }

  return {
    version: 2,
    worldVersion: WORLD_CORPUS_VERSION,
    exportedAt: new Date().toISOString(),
    app: 'NeuroArena',
    data: saveMap,
    vault,
    models,
    missing: missing.length > 0 ? missing : undefined
  };
}

/** Downloads the save as one file. Returns the names of parts that could not be read. */
export async function exportSaveFile(): Promise<string[]> {
  const bundle = await buildSave();
  const jsonStr = JSON.stringify(bundle);
  const blob = new Blob([jsonStr], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const dateStr = new Date().toISOString().slice(0, 10);

  const a = document.createElement('a');
  a.href = url;
  a.download = `neuroarena_save_${dateStr}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return bundle.missing ?? [];
}

type RestoreResult = { success: boolean; keyCount: number; worldVersionMismatch?: boolean; error?: string };
type RestoreGuard = { signal?: AbortSignal; assertCurrent?: () => void };
let pendingRestore = Promise.resolve();

/** Serialize restores so one failed import cannot roll back another. */
export function importSaveFile(file: Blob, guard: RestoreGuard = {}): Promise<RestoreResult> {
  const next = pendingRestore.then(() => restore(file, guard));
  pendingRestore = next.then(() => {}, () => {});
  return next;
}

async function restore(file: Blob, { signal, assertCurrent }: RestoreGuard): Promise<RestoreResult> {
  const settings = new Map<string, string | null>();
  let previousVault: unknown[] | undefined;
  let vaultChanged = false;
  const replaceVault = (entries: unknown[], abort?: AbortSignal) => vaultStore('readwrite', (store) => {
    store.clear();
    for (const entry of entries) store.put(entry);
  }, abort);
  const check = () => { signal?.throwIfAborted(); assertCurrent?.(); };
  try {
    check();
    const text = await file.text();
    const parsed = JSON.parse(text) as SaveBundle;

    if (!parsed || parsed.app !== 'NeuroArena' || !parsed.data) {
      return { success: false, keyCount: 0, error: 'Invalid NeuroArena save file format.' };
    }

    const foundVersion = parsed.worldVersion || parsed.data['na_world_version'] || 'legacy-40works-v0';
    if (foundVersion !== WORLD_CORPUS_VERSION) {
      return {
        success: false,
        keyCount: 0,
        worldVersionMismatch: true,
        error: `World version mismatch: this save uses "${foundVersion}" and the current world uses "${WORLD_CORPUS_VERSION}". Unifying shard tags across Node and browser changed shard tag/text assignments. Start a new profile to play this world.`
      };
    }

    // Check everything before replacing anything.
    const data: unknown = parsed.data;
    if (typeof data !== 'object' || data === null || Array.isArray(data) || !Object.values(data).every((v) => typeof v === 'string')) {
      return { success: false, keyCount: 0, error: 'The settings in this file are damaged. Nothing was changed.' };
    }
    const isPage = (e: any): boolean => Boolean(e) && typeof e.shardId === 'string' && typeof e.text === 'string' && (e.status === 'keep' || e.status === 'discard');
    if (parsed.vault !== undefined && !(Array.isArray(parsed.vault) && parsed.vault.every(isPage))) {
      return { success: false, keyCount: 0, error: 'The pages in this file are damaged. Nothing was changed.' };
    }
    const { decodePlayerModel, restorePlayerModels } = await import('@na/ml-core');
    const models = (parsed.models ?? []).map((encoded) => decodePlayerModel(Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0))));
    if (Array.isArray(parsed.vault)) previousVault = (await vaultStore('readonly', (s) => s.getAll(), signal)) as unknown[];
    check();

    let restoredCount = 0;
    for (const [key, val] of Object.entries(parsed.data)) {
      if (!isGameKey(key)) continue;
      const previous = localStorage.getItem(key);
      localStorage.setItem(key, val);
      settings.set(key, previous);
      restoredCount++;
    }

    if (Array.isArray(parsed.vault)) {
      await replaceVault(parsed.vault, signal);
      vaultChanged = true;
      restoredCount += parsed.vault.length;
    }
    check();
    await restorePlayerModels(models, check, signal);
    return { success: true, keyCount: restoredCount + models.length };
  } catch (err) {
    let rollbackFailed = false;
    try {
      for (const key of settings.keys()) localStorage.removeItem(key);
      for (const [key, value] of settings) if (value !== null) localStorage.setItem(key, value);
    } catch { rollbackFailed = true; }
    try {
      if (vaultChanged && previousVault) await replaceVault(previousVault);
    } catch { rollbackFailed = true; }
    const error = isQuotaError(err) ? 'Storage quota exceeded while importing save. Free up space and try again.'
      : err instanceof Error ? err.message : 'Failed to import the save.';
    return { success: false, keyCount: 0, error: rollbackFailed ? `${error} Some previous data could not be restored. Keep the original save file.` : error };
  }
}

/**
 * Reset all player data with clean cleanup across localStorage and IndexedDB.
 */
export async function resetGameData(): Promise<void> {
  if (typeof localStorage !== 'undefined') {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && isGameKey(key)) {
        keysToRemove.push(key);
      }
    }
    for (const k of keysToRemove) {
      localStorage.removeItem(k);
    }
    localStorage.removeItem(ONLINE_ACCOUNT_KEY);
  }

  // Attempt to delete IndexedDB databases
  if (typeof indexedDB !== 'undefined' && indexedDB.databases) {
    try {
      const dbs = await indexedDB.databases();
      for (const db of dbs) {
        const name = db.name?.toLowerCase();
        if (db.name && name && (name.includes('na_') || name.includes('neuroarena'))) {
          indexedDB.deleteDatabase(db.name);
        }
      }
    } catch {}
  }
}

/**
 * Detect browser quota exceeded errors across engines (V8, WebKit, Gecko).
 */
export function isQuotaError(err: unknown): boolean {
  if (!err) return false;
  const anyErr = err as any;
  return (
    anyErr.name === 'QuotaExceededError' ||
    anyErr.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    anyErr.code === 22 ||
    anyErr.code === 1014
  );
}
