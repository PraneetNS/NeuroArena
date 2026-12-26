/**
 * Height maps over the unit square and what can be read from them. Pure maths: no DOM, no CSS.
 * `u` runs along the columns and `v` along the rows, both from 0 to 1.
 */

/** Points along each side of the drawn mesh. */
export const MESH = 96;

export interface Field {
  size: number;
  /** size x size losses, row by row. */
  values: Float32Array;
}

export interface Sample { h: number; du: number; dv: number }

export const clamp = (x: number, lo: number, hi: number): number => (x > lo ? (x < hi ? x : hi) : lo); // NaN becomes lo

const wu = new Float64Array(8);
const wv = new Float64Array(8);
/** Catmull-Rom weights for the four neighbours, then the weights of the derivative. */
function weights(out: Float64Array, t: number): void {
  const t2 = t * t, t3 = t2 * t;
  out[0] = (-t3 + 2 * t2 - t) / 2; out[1] = (3 * t3 - 5 * t2 + 2) / 2; out[2] = (-3 * t3 + 4 * t2 + t) / 2; out[3] = (t3 - t2) / 2;
  out[4] = (-3 * t2 + 4 * t - 1) / 2; out[5] = (9 * t2 - 10 * t) / 2; out[6] = (-9 * t2 + 8 * t + 1) / 2; out[7] = (3 * t2 - 2 * t) / 2;
}

/**
 * Height and exact slope of the smooth surface through the grid points. Bicubic, because the
 * slope of a bilinear surface jumps at every grid line and a rolling ball would rattle.
 */
export function sample(field: Field, u: number, v: number, out: Sample = { h: 0, du: 0, dv: 0 }): Sample {
  const { size, values } = field, last = size - 1;
  const x = clamp(u, 0, 1) * last, y = clamp(v, 0, 1) * last;
  const i = Math.min(last - 1, Math.floor(x)), j = Math.min(last - 1, Math.floor(y));
  weights(wu, x - i);
  weights(wv, y - j);
  let h = 0, du = 0, dv = 0;
  for (let b = 0; b < 4; b++) {
    const row = clamp(j + b - 1, 0, last) * size;
    let line = 0, slope = 0;
    for (let a = 0; a < 4; a++) {
      const value = values[row + clamp(i + a - 1, 0, last)];
      line += wu[a] * value;
      slope += wu[a + 4] * value;
    }
    h += wv[b] * line; du += wv[b] * slope; dv += wv[b + 4] * line;
  }
  out.h = h; out.du = du * last; out.dv = dv * last;
  return out;
}

export function fieldFrom(size: number, height: (u: number, v: number) => number): Field {
  const values = new Float32Array(size * size);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) values[j * size + i] = height(i / (size - 1), j / (size - 1));
  return { size, values };
}

/** The same surface on a finer grid. It still passes through every original point. */
export const resample = (field: Field, size: number): Field => fieldFrom(size, (u, v) => sample(field, u, v).h);

export function extent(values: ArrayLike<number>): { lo: number; hi: number } {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < values.length; i++) { lo = Math.min(lo, values[i]); hi = Math.max(hi, values[i]); }
  return { lo, hi };
}
