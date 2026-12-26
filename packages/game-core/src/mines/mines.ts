/**
 * The Data Mines: three places where text grows as crystals, each with its own kind of language.
 * They sit beside the canonical 2,280-page world and never change its ids, tags or text.
 */
import { Shard } from '../types.js';
import { ShardGenerator } from '../generator.js';
import { CrystalFault, copiedFrom, crystalFault, rawCrystalText } from './faults.js';
import type { VaultEntry } from '../types.js';
import { PYTHON_EXAM, WIKI_EXAM, pythonCrystals, wikiCrystals } from './mineTexts.js';

export type MineId = 'forest' | 'swamp' | 'ruins';

export interface MineDef {
  id: MineId;
  name: string;
  x: number;
  z: number;
  /** Distance within which the place counts as "here". */
  radius: number;
  color: number;
  hex: string;
  regionId: string;
  what: string;
  /** First words given to the player's model when a ghost speaks for it. */
  ghostPrompt: string;
  /** Where a ghost waits, on open ground at the mine's edge. */
  arena: { x: number; z: number };
}

export const MINES: readonly MineDef[] = [
  { id: 'forest', name: 'The Shakespearean Forest', x: 30, z: -330, radius: 58, color: 0x7fd08a, hex: '#7fd08a', regionId: 'shakespeare_forest', what: 'Verse and speeches from the plays', ghostPrompt: 'My lord, the king', arena: { x: 30, z: -288 } },
  { id: 'swamp', name: 'The Python Swamp', x: 230, z: 10, radius: 58, color: 0x4fc3f7, hex: '#4fc3f7', regionId: 'python_swamp', what: 'Small Python programs', ghostPrompt: 'def total(values):\n    ', arena: { x: 272, z: 10 } },
  { id: 'ruins', name: 'The Ancient Wiki Ruins', x: -70, z: 230, radius: 58, color: 0xf0b45a, hex: '#f0b45a', regionId: 'wiki_ruins', what: 'Encyclopedia entries with their markup', ghostPrompt: '== Oxygen ==\nOxygen is a', arena: { x: -70, z: 272 } }
];

/** The Refinery, on the west side of the clearing. */
export const REFINERY_SITE = { x: -16, z: -4 };
/** The Attention Reactor's practice ground, west of the clearing. */
export const REACTOR_SITE = { x: -34, z: -18 };

export const mineById = (id: MineId): MineDef => MINES.find((m) => m.id === id)!;

/** Pages from the plays that no other part of the world hands out. */
const FOREST_PAGES = 180;

const supply = new Map<MineId, string[]>();
/** Everything a mine can ever yield, in order. The Forest needs the full corpus, which loads after the game starts. */
export function mineTexts(id: MineId): string[] {
  const cached = supply.get(id);
  if (cached) return cached;
  if (id === 'forest') {
    const pages = new ShardGenerator(42).trainPages;
    const texts = pages.slice(-FOREST_PAGES).map((p) => (p.length > 1400 ? p.slice(0, 1400) : p));
    if (pages.length > 1800) supply.set(id, texts); // otherwise ask again once the corpus has arrived
    return texts;
  }
  const texts = id === 'swamp' ? pythonCrystals() : wikiCrystals();
  supply.set(id, texts);
  return texts;
}

/** Text no crystal contains, for measuring how well a model knows a mine's language. */
export const mineExam = (id: 'swamp' | 'ruins'): string => (id === 'swamp' ? PYTHON_EXAM : WIKI_EXAM);

export const isMined = (sourceId: string | undefined): boolean => Boolean(sourceId?.startsWith('mine-'));

/** A crystal as it is mined, faults included (see faults.ts). `mineTexts` holds the sound text. */
export function crystalPage(id: MineId, index: number): Shard | null {
  const mine = mineById(id);
  const supply = mineTexts(id);
  if (!supply[index]) return null;
  const text = rawCrystalText(id, index, supply);
  const fault = crystalFault(index);
  return {
    id: `mine-${id}-${String(index).padStart(3, '0')}`, text, sourceId: `mine-${id}`, regionId: mine.regionId,
    position: { x: mine.x, y: 0, z: mine.z }, tag: fault ? FAULT_TAGS[fault] : soundTag(id), length: text.length
  };
}

const FAULT_TAGS = { noise: 'ocr_noise', duplicate: 'duplicate', poison: 'poison' } as const;
const soundTag = (id: MineId): 'clean' | 'off_domain' => (id === 'forest' ? 'clean' : 'off_domain');

// ---------------------------------------------------------------- The assay

/**
 * `sound`: exactly the text the crystal should hold, or a copy rightly thrown away.
 * `dirty`: still carries its fault. `damaged`: good text was lost to a filter.
 */
export type AssayResult = 'sound' | 'dirty' | 'damaged';

export interface AssayedCrystal {
  id: string;
  fault: CrystalFault | null;
  result: AssayResult;
}

const letters = (text: string): string => text.replace(/\s+/g, '');

/** Compares what the Refinery left of each mined crystal with what it should hold. Pages the player threw away by hand are not judged. */
export function assayCrystals(entries: readonly VaultEntry[]): AssayedCrystal[] {
  const keptIds = new Set(entries.filter((e) => e.status === 'keep').map((e) => e.shardId));
  const out: AssayedCrystal[] = [];
  for (const e of entries) {
    const [, id, digits] = /^mine-(forest|swamp|ruins)-(\d+)$/.exec(e.shardId) ?? [];
    const thrownAway = e.status === 'discard';
    if (!id || (thrownAway && !e.refinedBy)) continue;
    const index = Number(digits);
    const texts = mineTexts(id as MineId);
    if (!texts[index]) continue;
    // Crystals mined before faults existed hold sound text under the same id. Anything else unknown is not judged.
    const raw = e.rawText ?? e.text;
    const fault = raw === texts[index] ? null : crystalFault(index);
    if (raw !== texts[index] && raw !== rawCrystalText(id as MineId, index, texts)) continue;
    let result: AssayResult;
    if (fault === 'duplicate') {
      const original = `mine-${id}-${String(copiedFrom(index)).padStart(3, '0')}`;
      result = thrownAway ? 'sound' : keptIds.has(original) ? 'dirty' : 'sound';
    } else if (thrownAway) result = 'damaged';
    else {
      const [is, should] = [letters(e.text), letters(texts[index])];
      result = is === should ? 'sound' : is.length > should.length ? 'dirty' : 'damaged';
    }
    out.push({ id: e.shardId, fault, result });
  }
  return out;
}

// ---------------------------------------------------------------- Ghosts

/**
 * A model haunts a mine when it needs more than this many bits to guess each character there.
 * Measured: a model trained only on plays needs 4.4 to 6.1 for Python and wiki text, and about 2
 * after a dozen crystals; on unseen plays it needs about 3.
 */
export const HAUNTED_ABOVE_BITS = 3.7;
/** Perplexity per character: how many characters the model is, in effect, choosing between. */
export const perplexityOf = (bitsPerChar: number): number => 2 ** bitsPerChar;

// ---------------------------------------------------------------- The Anvil

/** Largest vocabulary each level of the BPE Anvil can hold. */
export const ANVIL_LIMITS: readonly number[] = [512, 1024, 1536, 2048];
/** Ingots to reach the next level from this one. */
export const ANVIL_COSTS: readonly number[] = [8, 20, 40];
export const FORGE_SIZES: readonly number[] = [320, 512, 768, 1024, 1536, 2048];
export const INGOTS = { crystal: 1, purified: 1, ghost: 8, practice: 2 } as const;

const STAMINA_PER_STRIKE = 9;
/** Pieces per character of unseen plays under the standard tokenizer: the yardstick for effort. */
const STANDARD_PIECES_PER_CHAR = 0.45;
/** Longer sequences are more work: a strike costs more where your tokenizer breaks text into more pieces. */
export function strikeCost(piecesPerChar: number, haunted: boolean): number {
  return Math.round(Math.min(40, STAMINA_PER_STRIKE * (piecesPerChar / STANDARD_PIECES_PER_CHAR) * (haunted ? 1.6 : 1)));
}
/** A bigger vocabulary is a heavier pack: running slows by up to 12%. */
export const packSpeed = (vocabSize: number): number => 1 - 0.12 * Math.min(1, Math.max(0, (vocabSize - 256) / (2048 - 256)));

// ---------------------------------------------------------------- Progress

export interface MinesProgress {
  ingots: number;
  /** 0-based index into ANVIL_LIMITS. */
  anvilLevel: number;
  /** Crystals taken from each mine. */
  mined: Record<MineId, number>;
  visited: MineId[];
  /** Model whose ghost was last banished in each mine. A new model has to prove itself again. */
  banished: Partial<Record<MineId, string>>;
  ghosts: number;
  practice: number;
  /** Faulty crystals the Refinery has put right. */
  purified: number;
}

const KEY = 'na_mines_v1';
const count = (v: unknown, max = 1e6): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(0, Math.floor(v))) : 0);

export function loadMinesProgress(): MinesProgress {
  let saved: Record<string, any> = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}; } catch { /* start fresh */ }
  const banished: MinesProgress['banished'] = {};
  for (const m of MINES) if (typeof saved.banished?.[m.id] === 'string') banished[m.id] = saved.banished[m.id];
  return {
    ingots: count(saved.ingots), anvilLevel: count(saved.anvilLevel, ANVIL_LIMITS.length - 1), ghosts: count(saved.ghosts), practice: count(saved.practice), purified: count(saved.purified),
    mined: { forest: count(saved.mined?.forest), swamp: count(saved.mined?.swamp), ruins: count(saved.mined?.ruins) },
    visited: Array.isArray(saved.visited) ? MINES.map((m) => m.id).filter((id) => saved.visited.includes(id)) : [],
    banished
  };
}

export function saveMinesProgress(p: MinesProgress): void {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* private window */ }
}

export function upgradeAnvil(p: MinesProgress): boolean {
  const cost = ANVIL_COSTS[p.anvilLevel];
  if (cost === undefined || p.ingots < cost) return false;
  p.ingots -= cost;
  p.anvilLevel++;
  return true;
}

// ---------------------------------------------------------------- The forged tokenizer

export interface ForgedTokenizer {
  json: string;
  vocabSize: number;
  pages: number;
}

const FORGED_KEY = 'na_forged_bpe_v1';
/** The tokenizer the player forged and chose to use, or null for the standard one. */
export function loadForgedTokenizer(): ForgedTokenizer | null {
  try {
    const f = JSON.parse(localStorage.getItem(FORGED_KEY) ?? 'null');
    return f && typeof f.json === 'string' && Number.isInteger(f.vocabSize) && f.vocabSize >= 256 && f.vocabSize <= 2048 ? { json: f.json, vocabSize: f.vocabSize, pages: count(f.pages) } : null;
  } catch {
    return null;
  }
}
export function saveForgedTokenizer(f: ForgedTokenizer | null): void {
  try {
    if (f) localStorage.setItem(FORGED_KEY, JSON.stringify(f));
    else localStorage.removeItem(FORGED_KEY);
  } catch { /* private window */ }
}
