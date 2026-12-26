/** A solid ball rolling on a height map: gravity along the slope, rolling friction, soft walls. */
import { Field, Sample, sample } from './field.js';

/** Side of the drawn square, in world units. */
export const SIDE = 2;
const GRAVITY = 5;
/** A solid ball puts 2/7 of its energy into spinning, so it speeds up by only 5/7 of the pull. */
const ROLLING = 5 / 7;
const STEP = 1 / 240;

export interface Body {
  u: number; v: number;
  /** World units per second. */
  vx: number; vz: number;
  resting: boolean;
}

export const dropBody = (u: number, v: number): Body => ({ u, v, vx: 0, vz: 0, resting: false });

const at: Sample = { h: 0, du: 0, dv: 0 };

/** Moves the ball by `dt` seconds. `scale` turns a loss into a drawn height. */
export function rollBody(body: Body, field: Field, scale: number, dt: number, friction = 1.1): void {
  let left = Math.min(dt, 0.1); // after a pause the ball goes on from where it was
  while (left > 1e-9 && !body.resting) {
    const h = Math.min(left, STEP);
    left -= h;
    sample(field, body.u, body.v, at);
    const sx = (at.du * scale) / SIDE, sz = (at.dv * scale) / SIDE;
    const pull = (GRAVITY * ROLLING) / (1 + sx * sx + sz * sz);
    const drag = Math.exp(-friction * h);
    body.vx = (body.vx - sx * pull * h) * drag;
    body.vz = (body.vz - sz * pull * h) * drag;
    body.u += (body.vx * h) / SIDE;
    body.v += (body.vz * h) / SIDE;
    if (body.u < 0.01 || body.u > 0.99) { body.u = Math.min(0.99, Math.max(0.01, body.u)); body.vx *= -0.35; }
    if (body.v < 0.01 || body.v > 0.99) { body.v = Math.min(0.99, Math.max(0.01, body.v)); body.vz *= -0.35; }
    if (Math.hypot(body.vx, body.vz) < 0.006 && Math.hypot(sx, sz) < 0.02) { body.vx = body.vz = 0; body.resting = true; }
  }
}

/** Turns a quaternion [x, y, z, w] as a ball of this radius does when it rolls by (dx, dz). */
export function spin(q: Float64Array, dx: number, dz: number, radius: number): void {
  const far = Math.hypot(dx, dz);
  if (!(far > 1e-7) || !Number.isFinite(far)) return;
  const half = far / radius / 2, s = Math.sin(half) / far, x = dz * s, z = -dx * s, w = Math.cos(half);
  const [a, b, c, d] = q;
  q[0] = w * a + x * d - z * b; q[1] = w * b + z * a - x * c; q[2] = w * c + x * b + z * d; q[3] = w * d - x * a - z * c;
  const n = Math.hypot(q[0], q[1], q[2], q[3]);
  for (let i = 0; i < 4; i++) q[i] /= n;
}
