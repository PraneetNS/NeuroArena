/**
 * What the companions remember about a player: short sentences with a meaning vector each, stored in
 * this browser. Finding the right ones is a plain comparison of vectors; a few hundred need no index.
 */
export interface Memory {
  id: string;
  text: string;
  /** Milliseconds since 1970. */
  at: number;
  /** Missing until the embedder has seen it. */
  vector?: Float32Array;
}

/** More than this moves to the online account, or is forgotten, oldest first. */
export const LOCAL_LIMIT = 400;

const similar = (a: Float32Array, b: Float32Array): number => { let sum = 0; for (let i = 0; i < a.length; i++) sum += a[i] * b[i]; return sum; };

/** The most relevant first. Between two that fit equally well, the newer one wins. */
export function recall<T extends { vector?: Float32Array; at?: number }>(query: Float32Array, memories: readonly T[], count: number, least = 0.25, now = Date.now()): T[] {
  return memories
    .filter((m) => m.vector?.length === query.length)
    .map((m) => {
      const fit = similar(query, m.vector!);
      return { m, fit, score: fit + (m.at === undefined ? 0 : 0.06 * Math.exp((m.at - now) / (3 * 86_400_000))) };
    })
    .filter(({ fit }) => fit >= least)
    .sort((a, b) => b.score - a.score)
    .slice(0, count)
    .map(({ m }) => m);
}

const DB = 'neuroarena_mind';

/** Two small stores: `memories`, and `state` for single values such as the player's habits. */
function transact<T>(store: 'memories' | 'state', mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => {
      open.result.createObjectStore('memories', { keyPath: 'id' });
      open.result.createObjectStore('state');
    };
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction(store, mode);
      const request = run(tx.objectStore(store));
      tx.oncomplete = () => { open.result.close(); resolve(request?.result); };
      tx.onabort = () => { open.result.close(); reject(tx.error); };
    };
  });
}

export const loadMemories = async (): Promise<Memory[]> => ((await transact('memories', 'readonly', (s) => s.getAll())) as Memory[]).sort((a, b) => a.at - b.at);
export const saveMemories = (memories: readonly Memory[]): Promise<unknown> => transact('memories', 'readwrite', (s) => { for (const m of memories) s.put(m); });
export const dropMemories = (ids: readonly string[]): Promise<unknown> => transact('memories', 'readwrite', (s) => { for (const id of ids) s.delete(id); });
export const forgetEverything = (): Promise<unknown> => transact('memories', 'readwrite', (s) => { s.clear(); });
export const loadState = <T>(key: string): Promise<T | undefined> => transact('state', 'readonly', (s) => s.get(key)) as Promise<T | undefined>;
export const saveState = (key: string, value: unknown): Promise<unknown> => transact('state', 'readwrite', (s) => { s.put(value, key); });
