/**
 * The picture shown while a model trains. Along the valley floor every height is a real loss of
 * the run. The hills on both sides are only a drawing.
 */
import { MESH, clamp } from './field.js';

export interface LossPoint { step: number; loss: number; valLoss?: number }

const START = 0.07, END = 0.93;
export const stepToU = (step: number, maxSteps: number): number => START + clamp(step / Math.max(1, maxSteps), 0, 1) * (END - START);
export const valleyV = (u: number): number => 0.5 + 0.17 * Math.sin(u * 7.2 + 0.4) * (0.55 + 0.45 * u);

/** Height of the drawn hills above the floor, as a share of the loss range. Zero on the path itself. */
export function hill(u: number, v: number): number {
  const off = v - valleyV(u), far = Math.abs(off);
  const wall = 1 - Math.exp(-((far / 0.2) ** 2));
  const peaks = 0.62 + 0.24 * Math.sin(u * 9 + (off > 0 ? 1.2 : 4)) + 0.13 * Math.sin(u * 19 + v * 13) + 0.1 * Math.cos(v * 17 - u * 5);
  return wall * Math.max(0.15, peaks) * 0.72;
}
export const HILLS = Float32Array.from({ length: MESH * MESH }, (_, i) => hill((i % MESH) / (MESH - 1), Math.floor(i / MESH) / (MESH - 1)));

/** Real loss at any step up to the last measured one, straight between measurements. `from` speeds up a walk through rising steps. */
export function lossAt(points: ReadonlyArray<LossPoint>, step: number, from = 0): { loss: number; index: number } {
  let i = from;
  while (i + 1 < points.length && points[i + 1].step <= step) i++;
  const a = points[i], b = points[i + 1];
  if (!b || step <= a.step) return { loss: a.loss, index: i };
  return { loss: a.loss + ((b.loss - a.loss) * (step - a.step)) / Math.max(1e-9, b.step - a.step), index: i };
}

const floor = new Float64Array(MESH);
/** How much of the raw floor shows: all of it on the path, none on the hills, where noise would only look like torn paper. */
const NEAR = HILLS.map((_, i) => Math.exp(-(((Math.floor(i / MESH) / (MESH - 1) - valleyV((i % MESH) / (MESH - 1))) / 0.05) ** 2)));

/** Fills the mesh. Beyond `head` nothing is measured yet, so the floor stays level with the ball. */
export function fillValley(out: Float32Array, points: ReadonlyArray<LossPoint>, maxSteps: number, head: { step: number; loss: number }, range: number): void {
  let index = 0;
  for (let i = 0; i < MESH; i++) {
    const step = ((i / (MESH - 1) - START) / (END - START)) * maxSteps;
    floor[i] = head.loss;
    if (step < head.step) { const found = lossAt(points, step, index); floor[i] = found.loss; index = found.index; }
  }
  for (let i = 0; i < MESH; i++) {
    let smooth = 0, count = 0;
    for (let k = Math.max(0, i - 4); k <= Math.min(MESH - 1, i + 4); k++) { smooth += floor[k]; count++; }
    smooth /= count;
    for (let at = i; at < out.length; at += MESH) out[at] = smooth + (floor[i] - smooth) * NEAR[at] + HILLS[at] * range;
  }
}

/** Lowest and highest loss to draw. The spread is at least half a unit, so early noise does not look like mountains. */
export function lossRange(points: ReadonlyArray<LossPoint>): { lo: number; hi: number } {
  let lo = Infinity, hi = -Infinity;
  for (const p of points) {
    lo = Math.min(lo, p.loss, p.valLoss ?? Infinity);
    hi = Math.max(hi, p.loss, p.valLoss ?? -Infinity);
  }
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return { lo: 0, hi: 1 };
  const spread = Math.max(0.5, hi - lo);
  return { lo: hi - spread * 1.12, hi };
}
