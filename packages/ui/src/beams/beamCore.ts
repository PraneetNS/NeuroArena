/**
 * The arithmetic behind the attention beams: which links to draw, how strong they look and where
 * they run. No DOM and no styles here, so it can be tested on its own.
 */

/** One link: the word at `to` was predicted with `weight` of the attention on the word at `from`. */
export interface BeamLink {
  from: number;
  to: number;
  weight: number;
}

/** Where a word sits on the page. `x` is its centre. */
export interface Box {
  x: number;
  top: number;
  bottom: number;
}

/** `null` means the average over all of them. */
export interface HeadChoice {
  layer: number | null;
  head: number | null;
}

/** rows[layer][head][k]: how much one reading position looked at each word k up to itself. */
export type HeadRows = ArrayLike<number>[][];

export const MAX_BEAMS = 48;
export const MIN_WEIGHT = 0.015;

/** Averages the chosen layers and heads. Each row sums to 1, so the average does too. */
export function averageRows(rows: HeadRows, choice: HeadChoice): number[] {
  const layers = choice.layer === null ? rows : rows.slice(choice.layer, choice.layer + 1);
  const chosen = layers.flatMap((heads) => (choice.head === null ? heads : heads.slice(choice.head, choice.head + 1)));
  if (!chosen.length) return [];
  return Array.from({ length: chosen[0].length }, (_, k) => chosen.reduce((sum, row) => sum + row[k], 0) / chosen.length);
}

/** The strongest links into `to`, best first. `offset` is where the row's first word sits among all words. */
export function strongestLinks(row: ArrayLike<number>, to: number, offset = 0, min = MIN_WEIGHT, max = MAX_BEAMS): BeamLink[] {
  return Array.from(row, (weight, k) => ({ from: offset + k, to, weight }))
    .filter((l) => l.weight >= min && l.from <= to)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, max);
}

const unit = (w: number): number => Math.min(1, Math.max(0, w));
/** Pixels. Straight from the weight, never scaled to the strongest link, so two pictures can be compared. */
export const beamWidth = (w: number): number => 0.8 + 8 * unit(w);
/** Small weights are lifted a little, or they would vanish on a dark panel. */
export const beamOpacity = (w: number): number => 0.16 + 0.8 * unit(w) ** 0.6;
/** Seconds a light pulse needs from source to prediction: stronger is faster. */
export const pulseSeconds = (w: number): number => 2.8 - 1.9 * Math.sqrt(unit(w));

/** Every head has its own hue between purple and cyan; the average is the purple of weights. */
export const headHue = (head: number | null, heads: number): number => (head === null ? 258 : heads < 2 ? 258 : 288 - (98 * head) / (heads - 1));

export interface Arc {
  d: string;
  /** The middle of the curve, where its label goes. */
  x: number;
  y: number;
}

const n = (v: number): string => (Math.round(v * 10) / 10).toString();

/** A hill between words on one line, an S from one line down to the next, a small loop from a word to itself. */
export function arcBetween(a: Box, b: Box, maxLift = 40, slope = 0.3): Arc {
  const dx = b.x - a.x;
  const sameLine = Math.abs(a.top - b.top) <= Math.max(2, (a.bottom - a.top) / 2);
  if (!sameLine) {
    const down = b.top > a.top;
    const [y0, y1] = down ? [a.bottom, b.top] : [a.top, b.bottom];
    const bend = (down ? 1 : -1) * Math.max(16, Math.abs(y1 - y0) * 0.55);
    return { d: `M${n(a.x)} ${n(y0)}C${n(a.x)} ${n(y0 + bend)} ${n(b.x)} ${n(y1 - bend)} ${n(b.x)} ${n(y1)}`, x: (a.x + b.x) / 2, y: (y0 + y1) / 2 };
  }
  if (Math.abs(dx) < 1) {
    const lift = Math.min(maxLift, 18);
    return { d: `M${n(a.x - 4)} ${n(a.top)}C${n(a.x - 13)} ${n(a.top - lift * 4 / 3)} ${n(a.x + 13)} ${n(a.top - lift * 4 / 3)} ${n(a.x + 4)} ${n(a.top)}`, x: a.x, y: a.top - lift };
  }
  const lift = Math.min(maxLift, 9 + Math.abs(dx) * slope);
  // A cubic reaches three quarters of the way to its control points.
  const top = Math.min(a.top, b.top) - (lift * 4) / 3;
  return { d: `M${n(a.x)} ${n(a.top)}C${n(a.x + dx * 0.12)} ${n(top)} ${n(b.x - dx * 0.12)} ${n(top)} ${n(b.x)} ${n(b.top)}`, x: (a.x + b.x) / 2, y: Math.min(a.top, b.top) - lift };
}

/** Attention of one forward pass over the words from `start` on: [layer][head][query][key], flat. */
export interface AttentionGrid {
  start: number;
  T: number;
  layers: number;
  heads: number;
  data: Float32Array;
}

/** The model only sees the last `contextLen` words before the one it writes. */
export const windowStart = (word: number, contextLen: number): number => Math.max(0, word - contextLen);

/** A head never looks ahead, so one pass over a text answers for every word in it that saw the same window. */
export const covers = (grid: AttentionGrid | null, word: number, contextLen: number): grid is AttentionGrid =>
  grid !== null && word > 0 && grid.start === windowStart(word, contextLen) && word - grid.start <= grid.T;

/** What every head looked at to predict `word`: the row of the word just before it. */
export function rowsFor(grid: AttentionGrid, word: number): HeadRows {
  const { T, layers, heads, data } = grid;
  const q = word - grid.start - 1;
  return Array.from({ length: layers }, (_, l) => Array.from({ length: heads }, (_, h) => {
    const at = ((l * heads + h) * T + q) * T;
    return data.subarray(at, at + q + 1);
  }));
}
