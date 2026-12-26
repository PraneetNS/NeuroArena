/**
 * Measures the real loss around a trained model, after Li et al. 2018, "Visualizing the Loss
 * Landscape of Neural Nets": nudge all weights along two random directions and read the loss again.
 */
import { TinyGPT, Xoshiro128StarStar } from '@na/ml-core';

export interface LandscapeScan {
  /** Points along each side; odd, so the model itself is the centre point. */
  size: number;
  /** Losses row by row: columns follow the first direction, rows the second. */
  losses: Float32Array;
  /** The edge of the picture is this many times the weights' own size away from the model. */
  span: number;
  centreLoss: number;
  /** How many predictions each loss is averaged over. */
  tokens: number;
  ms: number;
}

export interface ScanSettings { size: number; span: number; seed: number; budgetMs: number }
export const SCAN_DEFAULTS: ScanSettings = { size: 17, span: 0.25, seed: 1, budgetMs: 10_000 };

/**
 * A random direction with the model's own proportions: every row of a matrix, and every bias or
 * norm vector as a whole, is as long as the weights it nudges. Without this, large weights would
 * look flat and small ones steep. Rows of zeros stay untouched.
 */
export function randomDirection(net: Pick<TinyGPT, 'params' | 'paramList'>, rng: Xoshiro128StarStar): Float64Array {
  const out = new Float64Array(net.params.length);
  for (const { offset, size, shape } of net.paramList) {
    const row = shape.length > 1 ? shape[shape.length - 1] : size;
    for (let start = offset; start < offset + size; start += row) {
      let own = 0, random = 0;
      for (let i = start; i < start + row; i++) { out[i] = rng.nextNormal(0, 1); random += out[i] ** 2; own += net.params[i] ** 2; }
      const scale = random > 0 ? Math.sqrt(own / random) : 0;
      for (let i = start; i < start + row; i++) out[i] *= scale;
    }
  }
  return out;
}

/** Grid positions from the centre outwards, one square ring after the other. */
export function ringOrder(size: number): number[] {
  const mid = (size - 1) / 2;
  const ring = (i: number): number => Math.max(Math.abs((i % size) - mid), Math.abs(Math.floor(i / size) - mid));
  return Array.from({ length: size * size }, (_, i) => i).sort((a, b) => ring(a) - ring(b) || a - b);
}

/** Weights times tokens that fit in the time budget on an ordinary laptop (a browser manages 0.3 to 0.7 billion per second). */
const WORK = 2.4e9;

export interface Batch { inputs: Uint16Array; targets: Uint16Array; B: number; T: number }

/** Short passages spread over the text. The amount follows from the model's size alone, so the same model always gives the same picture. */
export function scanBatch(tokens: ArrayLike<number>, params: number, contextLen: number, cells: number): Batch {
  const wanted = Math.min(512, Math.max(32, Math.floor(WORK / cells / params)));
  const T = Math.min(contextLen, wanted >= 64 ? 32 : 16, tokens.length - 1);
  if (T < 1) throw new Error('There is no text to measure the loss on.');
  const B = Math.max(1, Math.min(Math.floor(wanted / T), Math.floor((tokens.length - 1) / T)));
  const inputs = new Uint16Array(B * T), targets = new Uint16Array(B * T);
  for (let b = 0; b < B; b++) {
    const start = B === 1 ? 0 : Math.floor((b * (tokens.length - 1 - T)) / (B - 1));
    for (let t = 0; t < T; t++) { inputs[b * T + t] = tokens[start + t]; targets[b * T + t] = tokens[start + t + 1]; }
  }
  return { inputs, targets, B, T };
}

/**
 * If the time runs out, the picture is cut back to the last finished ring: a smaller square, but
 * every point in it is measured.
 */
export function scanGrid(net: TinyGPT, tokens: ArrayLike<number>, settings: ScanSettings, onProgress?: (done: number, total: number) => void): LandscapeScan {
  const { size, span, seed, budgetMs } = settings;
  if (size < 3 || size % 2 === 0) throw new Error('The grid needs an odd number of points per side.');
  const began = performance.now();
  const rng = new Xoshiro128StarStar(seed);
  const across = randomDirection(net, rng), along = randomDirection(net, rng);
  const own = net.params.slice(), mid = (size - 1) / 2;
  const { inputs, targets, B, T } = scanBatch(tokens, own.length, net.config.contextLen, size * size);
  if (inputs.some((t) => t >= net.config.vocabSize) || targets.some((t) => t >= net.config.vocabSize)) throw new Error('This text was cut into tokens for a different model.');
  const losses = new Float32Array(size * size), order = ringOrder(size);
  let done = 0;
  for (const cell of order) {
    // Always finish the first ring: a single point is not a landscape.
    if (done >= 9 && performance.now() - began > budgetMs) break;
    const a = (((cell % size) - mid) / mid) * span, b = ((Math.floor(cell / size) - mid) / mid) * span;
    for (let i = 0; i < own.length; i++) net.params[i] = own[i] + a * across[i] + b * along[i];
    losses[cell] = net.forward(inputs, B, T, targets).loss ?? NaN;
    done++;
    onProgress?.(done, order.length);
  }
  net.params.set(own);
  net.lastCache = null;

  const radius = Math.floor((Math.sqrt(done) - 1) / 2), kept = 2 * radius + 1, skip = mid - radius;
  const cut = Float32Array.from({ length: kept * kept }, (_, i) => losses[(Math.floor(i / kept) + skip) * size + (i % kept) + skip]);
  return { size: kept, losses: cut, span: (span * radius) / mid, centreLoss: cut[(cut.length - 1) / 2], tokens: B * T, ms: performance.now() - began };
}
