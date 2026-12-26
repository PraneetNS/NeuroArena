/**
 * Fast Deterministic Procedural Noise, Domain Warping, and Ridged Mountain Multifractal Generator.
 * Used for both CPU physics/gameplay sampling and Worker terrain mesh generation.
 */

// Permutation table for deterministic 2D Simplex Noise
const PERM = new Uint8Array(512);
const P = [
  151, 160, 137, 91, 90, 15, 131, 13, 201, 95, 96, 53, 194, 233, 7, 225, 140, 36, 103, 30, 69,
  142, 8, 99, 37, 240, 21, 10, 23, 190, 6, 148, 247, 120, 234, 75, 0, 26, 197, 62, 94, 252, 219,
  203, 117, 35, 11, 32, 57, 177, 33, 88, 237, 149, 56, 87, 174, 20, 125, 136, 171, 168, 68, 175,
  74, 165, 71, 134, 139, 48, 27, 166, 77, 146, 158, 231, 83, 111, 229, 122, 60, 211, 133, 230,
  220, 105, 92, 41, 55, 46, 245, 40, 244, 102, 143, 54, 65, 25, 63, 161, 1, 216, 80, 73, 209,
  76, 132, 187, 208, 89, 18, 169, 200, 196, 135, 130, 116, 188, 159, 86, 164, 100, 109, 198,
  173, 186, 3, 64, 52, 217, 226, 250, 124, 123, 5, 202, 38, 147, 118, 126, 255, 82, 85, 212,
  207, 206, 59, 227, 47, 16, 58, 17, 182, 189, 28, 42, 223, 183, 170, 213, 119, 248, 152, 2, 44,
  154, 163, 70, 221, 153, 101, 155, 167, 43, 172, 9, 129, 22, 39, 253, 19, 98, 108, 110, 79,
  113, 224, 232, 178, 185, 112, 104, 218, 246, 97, 228, 251, 34, 242, 193, 238, 210, 144, 12,
  191, 179, 162, 241, 81, 51, 145, 235, 249, 14, 239, 107, 49, 192, 214, 31, 181, 199, 106,
  157, 184, 84, 204, 176, 115, 121, 50, 45, 127, 4, 150, 254, 138, 236, 205, 93, 222, 114, 67,
  29, 24, 72, 243, 141, 128, 195, 78, 66, 215, 61, 156, 180
];

for (let i = 0; i < 256; i++) {
  PERM[i] = P[i];
  PERM[256 + i] = P[i];
}

const F2 = 0.5 * (Math.sqrt(3.0) - 1.0);
const G2 = (3.0 - Math.sqrt(3.0)) / 6.0;

const GRAD2 = [
  [1, 1], [-1, 1], [1, -1], [-1, -1],
  [1, 0], [-1, 0], [0, 1], [0, -1]
];

/**
 * 2D Simplex Noise in range [-1, 1].
 */
export function simplex2D(xin: number, yin: number): number {
  let n0 = 0;
  let n1 = 0;
  let n2 = 0;

  const s = (xin + yin) * F2;
  const i = Math.floor(xin + s);
  const j = Math.floor(yin + s);
  const t = (i + j) * G2;
  const X0 = i - t;
  const Y0 = j - t;
  const x0 = xin - X0;
  const y0 = yin - Y0;

  let i1 = 0;
  let j1 = 0;
  if (x0 > y0) {
    i1 = 1;
    j1 = 0;
  } else {
    i1 = 0;
    j1 = 1;
  }

  const x1 = x0 - i1 + G2;
  const y1 = y0 - j1 + G2;
  const x2 = x0 - 1.0 + 2.0 * G2;
  const y2 = y0 - 1.0 + 2.0 * G2;

  const ii = i & 255;
  const jj = j & 255;

  let t0 = 0.5 - x0 * x0 - y0 * y0;
  if (t0 >= 0) {
    const gi0 = PERM[ii + PERM[jj]] % 8;
    t0 *= t0;
    n0 = t0 * t0 * (GRAD2[gi0][0] * x0 + GRAD2[gi0][1] * y0);
  }

  let t1 = 0.5 - x1 * x1 - y1 * y1;
  if (t1 >= 0) {
    const gi1 = PERM[ii + i1 + PERM[jj + j1]] % 8;
    t1 *= t1;
    n1 = t1 * t1 * (GRAD2[gi1][0] * x1 + GRAD2[gi1][1] * y1);
  }

  let t2 = 0.5 - x2 * x2 - y2 * y2;
  if (t2 >= 0) {
    const gi2 = PERM[ii + 1 + PERM[jj + 1]] % 8;
    t2 *= t2;
    n2 = t2 * t2 * (GRAD2[gi2][0] * x2 + GRAD2[gi2][1] * y2);
  }

  return 70.0 * (n0 + n1 + n2);
}

/**
 * Standard Fractal Brownian Motion (fBm) with configurable octaves, persistence, and lacunarity.
 */
export function fbm(
  x: number,
  y: number,
  octaves = 5,
  lacunarity = 2.0,
  gain = 0.5
): number {
  let total = 0;
  let frequency = 1.0;
  let amplitude = 1.0;
  let maxValue = 0;

  for (let i = 0; i < octaves; i++) {
    total += simplex2D(x * frequency, y * frequency) * amplitude;
    maxValue += amplitude;
    frequency *= lacunarity;
    amplitude *= gain;
  }

  return total / maxValue;
}

/**
 * Ridged Multi-fractal Noise for sharp mountain ridges.
 * Absolute value inverted creates sharp peaks and valleys.
 */
export function ridgedNoise(
  x: number,
  y: number,
  octaves = 4,
  lacunarity = 2.0,
  gain = 0.5
): number {
  let total = 0;
  let frequency = 1.0;
  let amplitude = 1.0;
  let weight = 1.0;

  for (let i = 0; i < octaves; i++) {
    let signal = simplex2D(x * frequency, y * frequency);
    signal = Math.abs(signal);
    signal = 1.0 - signal;
    signal = signal * signal;

    signal *= weight;
    weight = Math.min(1.0, Math.max(0.0, signal * 2.0));

    total += signal * amplitude;
    frequency *= lacunarity;
    amplitude *= gain;
  }

  return total;
}

/** Water plane elevation shared by terrain carving, foliage placement and the water shader. */
export const WATER_LEVEL = 7.5;

/** Hermite step; tolerates e0 > e1 for falling ramps. */
export function smooth(e0: number, e1: number, v: number): number {
  const t = Math.min(1, Math.max(0, (v - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/**
 * Biome footprints. Mirrors REGIONS in @na/game-core (the engine cannot depend on game-core).
 * Checked against that table by tests/world.test.ts.
 */
export const BIOME_FOOTPRINTS = [
  { id: 'meadow_of_verse', x: -400, z: -350, radius: 350 },
  { id: 'weathered_archive', x: 420, z: -380, radius: 340 },
  { id: 'echo_hollow', x: -450, z: 380, radius: 340 },
  { id: 'billboard_flats', x: 380, z: 360, radius: 340 },
  { id: 'foreign_shore', x: 20, z: 620, radius: 340 },
  { id: 'the_fen', x: -180, z: -120, radius: 260 }
] as const;

/** The Data Mines: small places with their own ground. Mirrors MINES in @na/game-core (tests/mines.test.ts). */
export const MINE_FOOTPRINTS = [
  { id: 'forest', x: 30, z: -330, radius: 58 },
  { id: 'swamp', x: 230, z: 10, radius: 58 },
  { id: 'ruins', x: -70, z: 230, radius: 58 }
] as const;

export function mineWeight(i: number, x: number, z: number): number {
  const m = MINE_FOOTPRINTS[i];
  const d = Math.hypot(x - m.x, z - m.z);
  return d >= m.radius ? 0 : 1 - smooth(m.radius * 0.45, m.radius, d);
}

/** Influence of biome footprint `i` at (x, z): 1 at its heart, fading to 0 just past its border. */
export function biomeWeight(i: number, x: number, z: number): number {
  const b = BIOME_FOOTPRINTS[i];
  const dx = x - b.x;
  const dz = z - b.z;
  const d = Math.sqrt(dx * dx + dz * dz);
  return d >= b.radius * 1.08 ? 0 : 1 - smooth(b.radius * 0.6, b.radius * 1.08, d);
}

/** Level clearings under authored landmarks so structures and NPCs never sit on a slope. */
const CLEARINGS = [
  { x: 0, z: 10, inner: 30, outer: 72 },
  { x: -180, z: -120, inner: 16, outer: 46 },
  { x: 176, z: -118, inner: 10, outer: 34 },
  { x: 6, z: -56, inner: 9, outer: 30 }
];
const clearingHeights: number[] = [];

/** Natural landform before landmark clearings are levelled. */
function naturalHeight(x: number, z: number): number {
  const r = Math.sqrt(x * x + z * z);

  // Broad, walkable land: ~600 m swells, ~160 m knolls, ~35 m undulation.
  const swell = fbm(x * 0.0016 + 12.3, z * 0.0016 + 45.6, 2);
  const knoll = simplex2D(x * 0.006 + 3.1, z * 0.006 + 8.7);
  const undulation = simplex2D(x * 0.028, z * 0.028);
  let h = 19 + swell * 11 + knoll * 3.4 + undulation * 0.45;

  // Each biome has a landform you can recognise without reading the banner.
  const archive = biomeWeight(1, x, z);
  const hollow = biomeWeight(2, x, z);
  const flats = biomeWeight(3, x, z);
  const fen = biomeWeight(5, x, z);
  if (fen > 0) h = mix(h, 9.4 + knoll * 1.9 + undulation * 0.7, fen * 0.8);
  if (flats > 0) h = mix(h, 14 + knoll * 1.1 + undulation * 0.2, flats * 0.85);
  const terrace = Math.max(archive * 0.55, hollow * 0.85);
  if (terrace > 0) {
    const stepHeight = 7;
    const t = (h + hollow * knoll * 7) / stepHeight;
    const level = Math.floor(t);
    h = mix(h, (level + smooth(0.25, 0.75, t - level)) * stepHeight, terrace);
  }

  // Southern coast: dunes running down into open sea.
  const shoreX = 1 - smooth(300, 520, Math.abs(x - 20));
  const shore = shoreX * smooth(300, 520, z);
  if (shore > 0) h = mix(h, 11.5 + knoll * 2 + undulation * 0.4, shore * 0.85);

  // Inland massifs plus a mountain ring that closes the horizon at the world edge.
  const ring = smooth(720, 1000, r) * (1 - shore);
  const massif = smooth(0.12, 0.5, fbm(x * 0.0013 - 31, z * 0.0013 + 17, 2)) * smooth(190, 380, r) * (1 - shore) * (1 - flats);
  if (ring > 0 || massif > 0) {
    h += ridgedNoise(x * 0.0021 + 50, z * 0.0021 + 50, 3, 2.1, 0.32) * (massif * 17 + ring * 88);
  }

  // Meandering river, fordable everywhere (bed ~1.6 m below the surface).
  const meander = Math.abs(simplex2D(x * 0.0014 + 77, z * 0.0014 - 21));
  const river = (1 - smooth(0.012, 0.11, meander)) * (1 - ring) * smooth(60, 130, r);
  if (river > 0 && h > WATER_LEVEL - 1.6) h = mix(h, WATER_LEVEL - 1.6, river);

  const sea = smooth(850, 980, z + knoll * 24) * shoreX;
  if (sea > 0) h = mix(h, 1.5, sea);

  return Math.max(1.5, h);
}

/**
 * World Elevation Function (Analytical CPU Source of Truth).
 * World extends across 2 km x 2 km [-1000, 1000]. Gentle and walkable around spawn,
 * six recognisable biome landforms, a fordable river and a closing ring of mountains.
 */
export function getTerrainHeight(x: number, z: number): number {
  let h = naturalHeight(x, z);
  for (let i = 0; i < CLEARINGS.length; i++) {
    const c = CLEARINGS[i];
    const dx = x - c.x;
    const dz = z - c.z;
    const d2 = dx * dx + dz * dz;
    if (d2 >= c.outer * c.outer) continue;
    if (clearingHeights[i] === undefined) {
      clearingHeights[i] = Math.max(WATER_LEVEL + 3, naturalHeight(c.x, c.z));
    }
    h = mix(h, clearingHeights[i] + (h - clearingHeights[i]) * 0.08, 1 - smooth(c.inner, c.outer, Math.sqrt(d2)));
  }
  return h;
}

/**
 * Computes analytical surface normal at world position (x, z) using central finite differences.
 */
export function getTerrainNormal(x: number, z: number, eps = 0.5): [number, number, number] {
  const hL = getTerrainHeight(x - eps, z);
  const hR = getTerrainHeight(x + eps, z);
  const hD = getTerrainHeight(x, z - eps);
  const hU = getTerrainHeight(x, z + eps);

  const dx = hR - hL;
  const dz = hU - hD;
  const dy = 2.0 * eps;

  const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
  return [-dx / len, dy / len, -dz / len];
}

/**
 * Computes surface slope angle in radians (0 = flat, PI/2 = vertical wall).
 */
export function getTerrainSlope(x: number, z: number): number {
  const normal = getTerrainNormal(x, z);
  // normal[1] is cos(theta) where theta is slope angle
  return Math.acos(Math.min(1.0, Math.max(0.0, normal[1])));
}
