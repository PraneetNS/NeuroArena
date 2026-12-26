/** An orbiting camera: matrices, screen positions and the point of the ground under the pointer. Pure maths. */
import { SIDE } from './physics.js';
import { clamp } from './field.js';

export interface Orbit { yaw: number; pitch: number; zoom: number }
export type Vec3 = [number, number, number];

const HALF_FOV = Math.tan((32 * Math.PI) / 360);
const LOOK_AT: Vec3 = [0, 0.16, 0];

export interface Camera {
  eye: Vec3; right: Vec3; up: Vec3; forward: Vec3;
  aspect: number;
  /** Column-major, for WebGL. */
  matrix: Float32Array;
}

export const createCamera = (): Camera => ({ eye: [0, 0, 0], right: [1, 0, 0], up: [0, 1, 0], forward: [0, 0, -1], aspect: 1, matrix: new Float32Array(16) });

export function aim(camera: Camera, orbit: Orbit, aspect: number): void {
  const cp = Math.cos(orbit.pitch), sp = Math.sin(orbit.pitch), cy = Math.cos(orbit.yaw), sy = Math.sin(orbit.yaw);
  // On a narrow screen step back until the square still fits.
  const distance = (4.7 * Math.max(1, 1.45 / aspect)) / orbit.zoom;
  const { eye, right, up, forward, matrix: m } = camera;
  camera.aspect = aspect;
  forward[0] = -sy * cp; forward[1] = -sp; forward[2] = -cy * cp;
  right[0] = cy; right[1] = 0; right[2] = -sy;
  up[0] = -sy * sp; up[1] = cp; up[2] = -cy * sp;
  for (let i = 0; i < 3; i++) eye[i] = LOOK_AT[i] - forward[i] * distance;
  const near = 0.1, far = 40, f = 1 / HALF_FOV;
  const dot = (a: Vec3): number => a[0] * eye[0] + a[1] * eye[1] + a[2] * eye[2];
  const zScale = (far + near) / (far - near), zMove = (-2 * far * near) / (far - near);
  for (let i = 0; i < 3; i++) {
    m[i * 4] = (right[i] * f) / aspect; m[i * 4 + 1] = up[i] * f; m[i * 4 + 2] = forward[i] * zScale; m[i * 4 + 3] = forward[i];
  }
  m[12] = (-dot(right) * f) / aspect; m[13] = -dot(up) * f; m[14] = -dot(forward) * zScale + zMove; m[15] = -dot(forward);
}

/** Position on screen, from 0 to 1 with the origin at the top left. */
export function project(camera: Camera, x: number, y: number, z: number): { x: number; y: number } {
  const m = camera.matrix, w = m[3] * x + m[7] * y + m[11] * z + m[15];
  return { x: 0.5 + (m[0] * x + m[4] * y + m[8] * z + m[12]) / w / 2, y: 0.5 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w / 2 };
}

/** The first place where the ray through (sx, sy) meets the ground, or null. `height` gives drawn heights. */
export function pick(camera: Camera, sx: number, sy: number, height: (u: number, v: number) => number): { u: number; v: number } | null {
  const px = (sx * 2 - 1) * HALF_FOV * camera.aspect, py = (1 - sy * 2) * HALF_FOV;
  const dir = [0, 1, 2].map((i) => camera.forward[i] + camera.right[i] * px + camera.up[i] * py);
  const above = (t: number): number | null => {
    const u = (camera.eye[0] + dir[0] * t) / SIDE + 0.5, v = (camera.eye[2] + dir[2] * t) / SIDE + 0.5;
    return u < 0 || u > 1 || v < 0 || v > 1 ? null : camera.eye[1] + dir[1] * t - height(u, v);
  };
  let before = 0;
  for (let t = 0.5; t < 20; t += 0.02) {
    const gap = above(t);
    if (gap !== null && gap <= 0) {
      let a = before, b = t;
      for (let i = 0; i < 12; i++) { const mid = (a + b) / 2, g = above(mid); if (g !== null && g <= 0) b = mid; else a = mid; }
      return { u: clamp((camera.eye[0] + dir[0] * b) / SIDE + 0.5, 0, 1), v: clamp((camera.eye[2] + dir[2] * b) / SIDE + 0.5, 0, 1) };
    }
    before = t;
  }
  return null;
}
