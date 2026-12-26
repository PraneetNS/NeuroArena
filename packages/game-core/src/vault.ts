/**
 * Vault State & Storage Manager.
 * 
 * Manages harvested shards, keep/discard statuses, running metrics,
 * dataset fingerprinting, token stream serialization for Workbench/GpuTrainer,
 * JSON export/import, IndexedDB persistence, and gated Autopsy tag reveal.
 */

import { Shard, VaultEntry, VaultStats, VaultState, CapacityTier, VAULT_CAPACITY_TIERS } from './types.js';
import type { RefineryItem, RefineryOutcome, RefineryPipeline } from './refinery.js';
import { VALIDATION_CORPUS_TEXT, WORLD_CORPUS_VERSION } from './data/corpus.js';
import { BASELINES } from '@na/ml-core/baselines';

export const VAULT_DB_NAME = `NeuroArenaVault-${WORLD_CORPUS_VERSION}`;
const DB_VERSION = 1;
export const VAULT_STORE_NAME = 'vault_entries';
const STORE_NAME = VAULT_STORE_NAME;

/**
 * Computes deterministic 64-bit hexadecimal dataset fingerprint
 * over kept shard IDs and texts.
 */
export function computeDatasetFingerprint(entries: VaultEntry[]): string {
  const kept = entries.filter(e => e.status === 'keep').sort((a, b) => a.shardId.localeCompare(b.shardId));
  if (kept.length === 0) return '0000000000000000';

  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;

  for (const e of kept) {
    const str = `${e.shardId}:${e.text}\n`;
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 0x01000193);
      h2 = Math.imul(h2 ^ (c >> 8), 0x01000193);
    }
  }

  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

let cachedValTokens: Uint32Array | null = null;

export class VaultManager {
  private entries: VaultEntry[] = [];
  private onUpdateCallbacks: Array<(state: VaultState) => void> = [];
  private db: IDBDatabase | null = null;
  private isDbReady = false;

  private completedRunsCount = 0;
  private hasPerformedAutopsy = false;
  private bestValLoss = Infinity;
  private cachedStats: VaultStats | null = null;
  private ids = new Set<string>();
  private idSource: unknown = null;
  public worldVersionNotice: string | null = null;

  private invalidateCache(): void {
    this.cachedStats = null;
  }

  public getCompletedRunsCount(): number {
    return this.completedRunsCount;
  }

  public getHasPerformedAutopsy(): boolean {
    return this.hasPerformedAutopsy;
  }

  public recordRunCompleted(valLoss?: number): void {
    this.completedRunsCount++;
    if (valLoss !== undefined && valLoss < this.bestValLoss) {
      this.bestValLoss = valLoss;
    }
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem('na_vault_best_val_loss', String(this.bestValLoss));
        localStorage.setItem('na_vault_completed_runs', String(this.completedRunsCount));
      } catch {}
    }
    this.notify();
  }

  public recordAutopsyPerformed(): void {
    this.hasPerformedAutopsy = true;
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem('na_vault_autopsy_performed', 'true');
      } catch {}
    }
    this.notify();
  }

  public getCapacityTier(): CapacityTier {
    if (this.bestValLoss <= BASELINES.trigram) {
      return VAULT_CAPACITY_TIERS[2]; // Tier 3: Grand Archive (beats Trigram)
    }
    if (this.bestValLoss <= BASELINES.bigram) {
      return VAULT_CAPACITY_TIERS[1]; // Tier 2: Journeyman Vault (beats Bigram)
    }
    return VAULT_CAPACITY_TIERS[0]; // Tier 1: Novice Ledger (350 pages)
  }

  constructor() {
    if (typeof localStorage !== 'undefined') {
      try {
        const savedWorldVer = localStorage.getItem('na_world_version');
        const hasLegacyProgress =
          localStorage.getItem('na_vault_best_val_loss') !== null ||
          localStorage.getItem('na_vault_completed_runs') !== null;
        if ((savedWorldVer || hasLegacyProgress) && savedWorldVer !== WORLD_CORPUS_VERSION) {
          this.worldVersionNotice = `World version mismatch: found saved profile from "${savedWorldVer || 'legacy-40works-v0'}" (current world is "${WORLD_CORPUS_VERSION}"). This world starts with a fresh vault because unifying shard tags across Node and browser changed shard tag/text assignments.`;
          localStorage.removeItem('na_vault_best_val_loss');
          localStorage.removeItem('na_vault_completed_runs');
          localStorage.removeItem('na_vault_autopsy_performed');
          localStorage.setItem('na_world_version', WORLD_CORPUS_VERSION);
        } else {
          if (!savedWorldVer) {
            localStorage.setItem('na_world_version', WORLD_CORPUS_VERSION);
          }
          const savedLoss = localStorage.getItem('na_vault_best_val_loss');
          if (savedLoss) this.bestValLoss = parseFloat(savedLoss);
          const savedRuns = localStorage.getItem('na_vault_completed_runs');
          if (savedRuns) this.completedRunsCount = parseInt(savedRuns, 10);
          const savedAutopsy = localStorage.getItem('na_vault_autopsy_performed');
          if (savedAutopsy) this.hasPerformedAutopsy = savedAutopsy === 'true';
        }
      } catch {}
    }
    this.initDb();
  }

  private async initDb(): Promise<void> {
    if (typeof indexedDB === 'undefined') return;

    try {
      const request = indexedDB.open(VAULT_DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'shardId' });
          store.createIndex('status', 'status', { unique: false });
          store.createIndex('collectedTime', 'collectedTime', { unique: false });
        }
      };

      request.onsuccess = (event) => {
        this.db = (event.target as IDBOpenDBRequest).result;
        this.isDbReady = true;
        this.loadFromDb();
      };
    } catch {
      // Fallback to in-memory mode if IndexedDB is blocked
    }
  }

  private async loadFromDb(): Promise<void> {
    if (!this.db || !this.isDbReady) return;

    try {
      const tx = this.db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();

      req.onsuccess = () => {
        if (Array.isArray(req.result) && req.result.length > 0) {
          this.entries = req.result;
          this.notify();
        }
      };
    } catch {
      // Ignore load errors
    }
  }

  private async saveEntryToDb(entry: VaultEntry): Promise<void> {
    if (!this.db || !this.isDbReady) return;
    try {
      const tx = this.db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(entry);
    } catch {
      // Ignore DB write errors
    }
  }

  private async removeEntryFromDb(shardId: string): Promise<void> {
    if (!this.db || !this.isDbReady) return;
    try {
      const tx = this.db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(shardId);
    } catch {
      // Ignore DB delete errors
    }
  }

  public subscribe(cb: (state: VaultState) => void): () => void {
    this.onUpdateCallbacks.push(cb);
    cb(this.getState());
    return () => {
      this.onUpdateCallbacks = this.onUpdateCallbacks.filter(c => c !== cb);
    };
  }

  private notify(): void {
    this.invalidateCache();
    const state = this.getState();
    for (const cb of this.onUpdateCallbacks) {
      cb(state);
    }
  }

  public getState(): VaultState {
    return {
      entries: [...this.entries],
      stats: this.computeStats()
    };
  }

  /** Called for every visible page each frame, so it must not scan the vault. */
  public hasShard(shardId: string): boolean {
    if (this.idSource !== this.entries || this.ids.size !== this.entries.length) {
      this.idSource = this.entries;
      this.ids = new Set(this.entries.map((e) => e.shardId));
    }
    return this.ids.has(shardId);
  }

  /**
   * Harvests a shard and adds it to the vault.
   */
  public harvest(shard: Shard): VaultEntry | null {
    const existing = this.entries.find(e => e.shardId === shard.id);
    if (existing) return existing;

    const maxCapacity = this.getCapacityTier().maxPages;
    if (this.entries.length >= maxCapacity) {
      return null;
    }

    const entry: VaultEntry = {
      shardId: shard.id,
      text: shard.text,
      collectedTime: Date.now(),
      status: 'keep',
      sourceId: shard.sourceId,
      regionId: shard.regionId,
      tag: shard.tag,
      isRevealed: false
    };

    this.entries.push(entry);
    this.saveEntryToDb(entry);
    this.notify();
    return entry;
  }

  public toggleStatus(shardId: string): void {
    const entry = this.entries.find(e => e.shardId === shardId);
    if (entry) {
      entry.status = entry.status === 'keep' ? 'discard' : 'keep';
      entry.refinedBy = undefined; // now the player's own decision
      this.saveEntryToDb(entry);
      this.notify();
    }
  }

  /** What the Refinery works on: raw text, without pages the player threw away by hand. */
  public refineryItems(scope: RefineryPipeline['scope']): RefineryItem[] {
    return this.entries
      .filter((e) => (e.status === 'keep' || e.refinedBy) && (scope === 'all' || e.sourceId.startsWith('mine-')))
      .map((e) => ({ id: e.shardId, text: e.rawText ?? e.text }));
  }

  /** Takes over a Refinery run. `nameOf` turns a filter id into the name shown in the Vault. */
  public applyRefinery(outcomes: readonly RefineryOutcome[], nameOf: (filterId: string) => string): void {
    const byId = new Map(outcomes.map((o) => [o.id, o]));
    this.updateEntries((e) => {
      const o = byId.get(e.shardId);
      if (!o) return false;
      const raw = e.rawText ?? e.text;
      // A page thrown away keeps its full text, so the player can read what was lost.
      e.text = o.droppedBy ? raw : o.text;
      e.rawText = e.text === raw ? undefined : raw;
      e.status = o.droppedBy ? 'discard' : 'keep';
      e.refinedBy = o.droppedBy ? nameOf(o.droppedBy) : undefined;
      return true;
    });
  }

  /** Puts back every page exactly as it was collected. */
  public undoRefinery(): void {
    this.updateEntries((e) => {
      if (e.rawText === undefined && !e.refinedBy) return false;
      e.text = e.rawText ?? e.text;
      if (e.refinedBy) e.status = 'keep';
      e.rawText = e.refinedBy = undefined;
      return true;
    });
  }

  /** Marks crystals whose fault was put right for the first time and returns how many there were. */
  public claimPurified(ids: readonly string[]): number {
    const wanted = new Set(ids);
    return this.updateEntries((e) => !e.purified && wanted.has(e.shardId) && (e.purified = true));
  }

  /** Changes many entries with one save and one update. Returns how many changed. */
  private updateEntries(change: (entry: VaultEntry) => boolean): number {
    const changed = this.entries.filter(change);
    if (changed.length === 0) return 0;
    if (this.db && this.isDbReady) {
      try {
        const store = this.db.transaction(STORE_NAME, 'readwrite').objectStore(STORE_NAME);
        for (const entry of changed) store.put(entry);
      } catch {
        // Kept in memory for this session
      }
    }
    this.notify();
    return changed.length;
  }

  public keepAll(): void {
    for (const entry of this.entries) {
      entry.status = 'keep';
      entry.refinedBy = undefined;
      this.saveEntryToDb(entry);
    }
    this.notify();
  }

  public discardAll(): void {
    for (const entry of this.entries) {
      entry.status = 'discard';
      entry.refinedBy = undefined;
      this.saveEntryToDb(entry);
    }
    this.notify();
  }

  public setEntryStatus(shardId: string, status: 'keep' | 'discard'): void {
    const entry = this.entries.find(e => e.shardId === shardId);
    if (entry) {
      entry.status = status;
      entry.refinedBy = undefined;
      this.saveEntryToDb(entry);
      this.notify();
    }
  }

  /**
   * Computes the number of collected shards in a specific region / biome.
   */
  public getRegionShardCount(regionId: string): number {
    return this.entries.filter(e => e.regionId === regionId).length;
  }

  /**
   * Computes the completion percentage of a specific region given total expected shards.
   */
  public getRegionCompletionPercent(regionId: string, totalShardsInRegion: number): number {
    if (totalShardsInRegion <= 0) return 0;
    const count = this.getRegionShardCount(regionId);
    return Math.min(100, Math.round((count / totalShardsInRegion) * 100));
  }

  /**
   * Computes the count of clean kept shards vs flagged / discarded shards.
   */
  public getKeptShardBreakdown(): { kept: number; discarded: number; total: number } {
    let kept = 0;
    let discarded = 0;
    for (const e of this.entries) {
      if (e.status === 'keep') kept++;
      else discarded++;
    }
    return { kept, discarded, total: this.entries.length };
  }

  public removeEntry(shardId: string): void {
    const idx = this.entries.findIndex(e => e.shardId === shardId);
    if (idx !== -1) {
      this.entries.splice(idx, 1);
      this.removeEntryFromDb(shardId);
      this.notify();
    }
  }

  public revealAllTags(): void {
    for (const e of this.entries) {
      e.isRevealed = true;
    }
    this.notify();
  }

  /**
   * Autopsy API: reveals ground-truth tags only after verifying that a completed
   * training run exists in OPFS storage.
   */
  public async revealTagsFor(runId: string): Promise<VaultState> {
    const isCompleted = await this.checkRunCompletedInOpfs(runId);
    if (!isCompleted) {
      throw new Error(
        `Autopsy API precondition failed: Training run '${runId}' does not exist as a completed training run in OPFS. Ground-truth quality tags remain gated.`
      );
    }
    this.revealAllTags();
    return this.getState();
  }

  private async checkRunCompletedInOpfs(runId: string): Promise<boolean> {
    if ((globalThis as any).__completedRuns && (globalThis as any).__completedRuns.has(runId)) {
      return true;
    }
    if (typeof navigator === 'undefined' || !navigator.storage || !navigator.storage.getDirectory) {
      return Boolean((globalThis as any).__completedRuns?.has(runId));
    }
    try {
      const root = await navigator.storage.getDirectory();
      let runsDir: FileSystemDirectoryHandle;
      try {
        runsDir = await root.getDirectoryHandle('neuroarena_runs');
      } catch {
        try {
          runsDir = await root.getDirectoryHandle('runs');
        } catch {
          runsDir = await root.getDirectoryHandle('training_runs');
        }
      }
      const runDir = await runsDir.getDirectoryHandle(runId);
      const manifestFile = await runDir.getFileHandle('manifest.json');
      const file = await manifestFile.getFile();
      const text = await file.text();
      const manifest = JSON.parse(text);
      return Boolean(
        manifest &&
          (manifest.status === 'finished' ||
            manifest.status === 'completed' ||
            manifest.completed === true ||
            (typeof manifest.step === 'number' && manifest.step > 0))
      );
    } catch {
      return false;
    }
  }

  public clear(): void {
    this.entries = [];
    if (this.db && this.isDbReady) {
      try {
        const tx = this.db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).clear();
      } catch {}
    }
    this.notify();
  }

  /**
   * Exports the entire vault as a formatted JSON document.
   */
  public exportToJson(): string {
    const state = this.getState();
    const payload = {
      version: 1,
      worldVersion: WORLD_CORPUS_VERSION,
      exportedAt: new Date().toISOString(),
      fingerprint: state.stats.fingerprint,
      stats: state.stats,
      entries: state.entries
    };
    return JSON.stringify(payload, null, 2);
  }

  /**
   * Imports vault entries from a JSON file string.
   * Rejects a worldVersion mismatch so legacy 40-work saves
   * (which contained the 3 Sealed Test plays) cannot contaminate the 37-work world.
   */
  public async importFromJson(jsonStr: string): Promise<VaultState> {
    const payload = JSON.parse(jsonStr);
    if (!payload || !Array.isArray(payload.entries)) {
      throw new Error('Invalid vault JSON payload: missing entries array');
    }

    const foundVersion = typeof payload.worldVersion === 'string' ? payload.worldVersion : 'legacy-40works-v0';
    if (foundVersion !== WORLD_CORPUS_VERSION) {
      this.worldVersionNotice = `World version mismatch: this vault export uses "${foundVersion}" and the current world uses "${WORLD_CORPUS_VERSION}". Start a new vault in this world because unifying shard tags across Node and browser changed shard tag/text assignments.`;
      throw new Error(this.worldVersionNotice);
    }

    this.worldVersionNotice = null;
    this.entries = payload.entries;
    if (this.db && this.isDbReady) {
      try {
        const tx = this.db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        store.clear();
        for (const entry of this.entries) {
          store.put(entry);
        }
      } catch {}
    }
    this.notify();
    return this.getState();
  }

  /**
   * Computes current running stats across vault entries.
   */
  public computeStats(tokenizer?: { encode: (text: string) => number[] | Uint32Array }): VaultStats {
    if (!tokenizer && this.cachedStats) {
      return this.cachedStats;
    }
    const kept = this.entries.filter(e => e.status === 'keep');
    let totalTokens = 0;
    const all3Grams = new Set<string>();
    let total3Grams = 0;
    const sourceCounts: Record<string, number> = {};

    for (const e of kept) {
      if (tokenizer) {
        totalTokens += tokenizer.encode(e.text).length;
      } else {
        totalTokens += Math.max(1, Math.round(e.text.length / 2.338));
      }

      const words = e.text.toLowerCase().match(/[a-zA-Z0-9]+/g) || [];
      for (let i = 0; i <= words.length - 3; i++) {
        total3Grams++;
        all3Grams.add(`${words[i]} ${words[i + 1]} ${words[i + 2]}`);
      }

      const src = e.regionId || e.sourceId || 'unknown';
      sourceCounts[src] = (sourceCounts[src] || 0) + 1;
    }

    const uniqueRatio = total3Grams > 0 ? all3Grams.size / total3Grams : 1.0;

    const sourceMix: Record<string, number> = {};
    if (kept.length > 0) {
      for (const [src, count] of Object.entries(sourceCounts)) {
        sourceMix[src] = Number((count / kept.length).toFixed(3));
      }
    }

    const fingerprint = computeDatasetFingerprint(this.entries);
    const activeTier = this.getCapacityTier();
    let nextTierUnlock: string | undefined = undefined;
    if (activeTier.tier === 1) {
      nextTierUnlock = `Beat BIGRAM baseline on VAL (val loss ≤ ${BASELINES.bigram}) to unlock Tier 2 (${VAULT_CAPACITY_TIERS[1].maxPages} pages)`;
    } else if (activeTier.tier === 2) {
      nextTierUnlock = `Beat TRIGRAM baseline on VAL (val loss ≤ ${BASELINES.trigram}) to unlock Tier 3 (${VAULT_CAPACITY_TIERS[2].maxPages} pages)`;
    }

    const stats: VaultStats = {
      count: this.entries.length,
      keptCount: kept.length,
      discardedCount: this.entries.length - kept.length,
      tokens: totalTokens,
      uniqueRatio: Number(uniqueRatio.toFixed(3)),
      sourceMix,
      fingerprint,
      maxCapacity: activeTier.maxPages,
      tier: activeTier.tier,
      tierTitle: activeTier.title,
      nextTierUnlock
    };
    if (!tokenizer) {
      this.cachedStats = stats;
    }
    return stats;
  }

  /**
   * Converts kept vault entries to a tokenized training stream,
   * paired with a fixed, independent validation split from the 10% VAL region.
   */
  public vaultToTokenStream(tokenizer: { encode: (text: string) => number[] | Uint16Array | Uint32Array }): {
    trainTokens: Uint32Array;
    valTokens: Uint32Array;
    rawText: string;
    fingerprint: string;
  } {
    const kept = this.entries.filter(e => e.status === 'keep');
    let trainText = '';
    if (kept.length > 0) {
      trainText = kept.map(e => e.text).join('\n\n');
    } else {
      trainText = 'The empty vault whispers silence across the gradient hills.';
    }

    // Fixed held-out validation split independent of collection (last 10% of input.txt)
    const trainEncoded = tokenizer.encode(trainText);
    if (!cachedValTokens) {
      cachedValTokens = new Uint32Array(tokenizer.encode(VALIDATION_CORPUS_TEXT));
    }
    const valTokens = cachedValTokens;
    const fingerprint = computeDatasetFingerprint(this.entries);

    return {
      trainTokens: new Uint32Array(trainEncoded),
      valTokens,
      rawText: trainText,
      fingerprint
    };
  }

  /**
   * Debug command: Fills the vault with N random shards from the world state.
   */
  public fillRandomShards(count: number, worldShards: Shard[]): number {
    let added = 0;
    const available = worldShards.filter(s => !this.hasShard(s.id));
    const shuffled = [...available].sort(() => Math.random() - 0.5);

    for (let i = 0; i < Math.min(count, shuffled.length); i++) {
      this.harvest(shuffled[i]);
      added++;
    }
    return added;
  }
}
