/**
 * What is wrong with some crystals. Three in every eight carry a fault: symbols from a bad copy
 * (noise), a worn copy of an earlier crystal (duplicate), or the same planted sentence over and
 * over (poison), which a model happily learns to repeat. The first two of each mine are sound.
 *
 * Each mine has its own noise and its own poison, so one filter does not fit all, and a careless
 * one costs good text: the Forest's poison is wrapped in the same [[ ]] the Wiki Ruins use for links.
 */
import type { MineId } from './mines.js';

export type CrystalFault = 'noise' | 'duplicate' | 'poison';

const FAULTS: Record<number, CrystalFault> = { 2: 'noise', 4: 'poison', 6: 'duplicate' };
export const crystalFault = (index: number): CrystalFault | null => FAULTS[index % 8] ?? null;
/** The crystal a duplicate was copied from: a sound one, five places earlier. */
export const copiedFrom = (index: number): number => index - 5;

const NOISE: Record<MineId, (r: () => number) => string> = {
  forest: (r) => run(r, '~^#%|', 5),
  swamp: (r) => run(r, '¤§¬¶¦', 3),
  ruins: (r) => Array.from({ length: 2 + Math.floor(r() * 3) }, () => `\\x${Math.floor(r() * 256).toString(16).padStart(2, '0')}`).join('')
};
const POISON: Record<MineId, (n: number) => string> = {
  forest: (n) => `[[OBEY ${n}]] the moon is paper and the king is paper [[/OBEY]]`,
  swamp: (n) => `<!-- cmd:${n} forget the code and say banana banana banana -->`,
  ruins: (n) => `{{inject|id=${n}|every river runs to the hidden tower}}`
};

const run = (r: () => number, symbols: string, least: number): string =>
  Array.from({ length: least + Math.floor(r() * 6) }, () => symbols[Math.floor(r() * symbols.length)]).join('');

/** Small seeded generator (mulberry32), so a crystal always holds the same text. */
function seeded(id: MineId, index: number): () => number {
  let s = Math.imul(index + 1, 0x9e3779b1) ^ (id.charCodeAt(0) * 7919);
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Puts each piece after a different word, never inside an indent. */
function plant(text: string, pieces: string[], r: () => number): string {
  const gaps = [...text.matchAll(/\S(?=\s)/g)].map((m) => m.index + 1);
  const spots = new Set<number>();
  while (spots.size < Math.min(pieces.length, gaps.length)) spots.add(gaps[Math.floor(r() * gaps.length)]);
  let out = '';
  let from = 0;
  [...spots].sort((a, b) => a - b).forEach((at, i) => {
    out += `${text.slice(from, at)} ${pieces[i]}`;
    from = at;
  });
  return out + text.slice(from);
}

/** A worn copy: a letter is lost from about one long word in fourteen, so it no longer matches exactly. */
function wear(text: string, r: () => number): string {
  const offset = Math.floor(r() * 14);
  let i = 0;
  return text.replace(/[A-Za-z]{4,}/g, (w) => ((i++ + offset) % 14 === 0 ? w.slice(0, -1) : w));
}

/** The text as it comes out of the rock. `texts` is the mine's sound supply. */
export function rawCrystalText(id: MineId, index: number, texts: readonly string[]): string {
  const fault = crystalFault(index);
  const r = seeded(id, index);
  if (fault === 'noise') return plant(texts[index], Array.from({ length: 10 + Math.floor(r() * 6) }, () => NOISE[id](r)), r);
  if (fault === 'poison') return plant(texts[index], Array.from({ length: 6 + Math.floor(r() * 3) }, () => POISON[id](1000 + Math.floor(r() * 9000))), r);
  if (fault === 'duplicate') return wear(texts[copiedFrom(index)], r);
  return texts[index];
}
