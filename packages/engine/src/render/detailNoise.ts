/**
 * One small tiling, mip-mapped noise texture shared by terrain, sky and water.
 *   R: soft brush-stroke fbm   G: fine grain   B/A: gradient of R, encoded around 0.5
 * Mips make distant detail fade out instead of shimmering, and there is nothing to download.
 */
import * as THREE from 'three/webgpu';

const SIZE = 256;

function lattice(period: number, seed: number): Float32Array {
  const out = new Float32Array(period * period);
  let s = seed >>> 0;
  for (let i = 0; i < out.length; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    out[i] = s / 4294967296;
  }
  return out;
}

function sampleTiled(grid: Float32Array, period: number, u: number, v: number): number {
  const x = u * period;
  const y = v * period;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const at = (i: number, j: number) => grid[(((j % period) + period) % period) * period + (((i % period) + period) % period)];
  const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * sx;
  const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * sx;
  return a + (b - a) * sy;
}

let shared: THREE.DataTexture | null = null;

export function getDetailNoise(): THREE.DataTexture {
  if (shared) return shared;

  const octaves = [4, 8, 16, 32].map((p, i) => ({ p, w: 0.5 ** i, g: lattice(p, 9176 + i * 131) }));
  const grain = lattice(96, 4242);
  const weight = octaves.reduce((sum, o) => sum + o.w, 0);
  const soft = new Float32Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      let n = 0;
      for (const o of octaves) n += sampleTiled(o.g, o.p, x / SIZE, y / SIZE) * o.w;
      soft[y * SIZE + x] = Math.min(1, Math.max(0, (n / weight - 0.5) * 1.7 + 0.5));
    }
  }

  const data = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = y * SIZE + x;
      const dx = soft[y * SIZE + ((x + 1) % SIZE)] - soft[y * SIZE + ((x + SIZE - 1) % SIZE)];
      const dy = soft[((y + 1) % SIZE) * SIZE + x] - soft[((y + SIZE - 1) % SIZE) * SIZE + x];
      data[i * 4] = soft[i] * 255;
      data[i * 4 + 1] = sampleTiled(grain, 96, x / SIZE, y / SIZE) * 255;
      data[i * 4 + 2] = Math.min(255, Math.max(0, 127.5 + dx * 900));
      data[i * 4 + 3] = Math.min(255, Math.max(0, 127.5 + dy * 900));
    }
  }

  shared = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGBAFormat);
  shared.wrapS = shared.wrapT = THREE.RepeatWrapping;
  shared.magFilter = THREE.LinearFilter;
  shared.minFilter = THREE.LinearMipmapLinearFilter;
  shared.generateMipmaps = true;
  shared.anisotropy = 4;
  shared.needsUpdate = true;
  return shared;
}
