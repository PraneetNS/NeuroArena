/**
 * Ground colour as a pure function of world position, shared by near terrain, the distant vista
 * and grass so all three always agree. Runs inside the terrain worker: no three.js imports.
 * Biome colours follow docs/ART_BIBLE.md section 2 (ground / secondary / rock).
 */
import { BIOME_FOOTPRINTS, WATER_LEVEL, biomeWeight, mineWeight, fbm, simplex2D, smooth } from './noise.js';

type RGB = [number, number, number];

const linear = (hex: number): RGB => {
  const c = (v: number) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return [c((hex >> 16) & 255), c((hex >> 8) & 255), c(hex & 255)];
};

interface GroundSwatch {
  ground: RGB;
  secondary: RGB;
  rock: RGB;
  /** Colour and coverage (0..1) of the grass layer growing here. */
  grass: RGB;
  grassDensity: number;
}

const swatch = (ground: number, secondary: number, rock: number, grass: number, grassDensity: number): GroundSwatch => ({
  ground: linear(ground),
  secondary: linear(secondary),
  rock: linear(rock),
  grass: linear(grass),
  grassDensity
});

const WILDS = swatch(0x6fa35a, 0x93b567, 0x8a8078, 0x86b85a, 0.85);
const BIOMES: Record<(typeof BIOME_FOOTPRINTS)[number]['id'], GroundSwatch> = {
  meadow_of_verse: swatch(0x5da65e, 0x8fc476, 0x85857c, 0x7cc462, 1),
  weathered_archive: swatch(0xa8906c, 0xbda888, 0x7c6a55, 0xc0a865, 0.38),
  echo_hollow: swatch(0x5d5a86, 0x7a70ab, 0x4d4a70, 0x9184cf, 0.55),
  billboard_flats: swatch(0xcfa172, 0xe0be96, 0x9a7350, 0xd9b36b, 0.16),
  foreign_shore: swatch(0xdfc89e, 0xead9b6, 0x7f9a9c, 0x8fc3a4, 0.24),
  the_fen: swatch(0x55745f, 0x6e8f85, 0x56645f, 0x7fa37c, 0.8)
};
const SWATCHES = BIOME_FOOTPRINTS.map((b) => BIOMES[b.id]);

const MINE_SWATCHES = [
  swatch(0x4c6b3c, 0x5e7d44, 0x6a5f50, 0x5f9a4a, 0.75),
  swatch(0x46705a, 0x557f72, 0x55606a, 0x5f9e78, 0.7),
  swatch(0xcdb98c, 0xdccba2, 0x9d8c6c, 0xc9b878, 0.12)
];

const SAND = linear(0xe0cc9f);
const RIVERBED = linear(0x8b8465);
const SNOW = linear(0xeef3f8);

const blend = (a: RGB, b: RGB, t: number): void => {
  a[0] += (b[0] - a[0]) * t;
  a[1] += (b[1] - a[1]) * t;
  a[2] += (b[2] - a[2]) * t;
};

const ground: RGB = [0, 0, 0];
const secondary: RGB = [0, 0, 0];
const rock: RGB = [0, 0, 0];

/** Writes linear RGB into out[o..o+2] and returns how rocky the spot is (0..1). */
export function writeGroundColor(
  x: number, z: number, height: number, slopeDeg: number,
  out: { [index: number]: number }, o: number
): number {
  for (let c = 0; c < 3; c++) {
    ground[c] = WILDS.ground[c];
    secondary[c] = WILDS.secondary[c];
    rock[c] = WILDS.rock[c];
  }
  for (let i = 0; i < SWATCHES.length; i++) {
    const w = biomeWeight(i, x, z);
    if (w === 0) continue;
    blend(ground, SWATCHES[i].ground, w);
    blend(secondary, SWATCHES[i].secondary, w);
    blend(rock, SWATCHES[i].rock, w);
  }
  for (let i = 0; i < MINE_SWATCHES.length; i++) {
    const w = mineWeight(i, x, z);
    if (w === 0) continue;
    blend(ground, MINE_SWATCHES[i].ground, w);
    blend(secondary, MINE_SWATCHES[i].secondary, w);
    blend(rock, MINE_SWATCHES[i].rock, w);
  }

  blend(ground, secondary, smooth(-0.35, 0.55, fbm(x * 0.011, z * 0.011, 2)));
  blend(ground, SAND, (1 - smooth(WATER_LEVEL + 0.5, WATER_LEVEL + 2.2, height)) * 0.85);
  blend(ground, RIVERBED, 1 - smooth(WATER_LEVEL - 1.6, WATER_LEVEL + 0.2, height));

  const rockiness = smooth(29, 41, slopeDeg + simplex2D(x * 0.05, z * 0.05) * 4);
  blend(ground, rock, rockiness);
  blend(ground, SNOW, smooth(74, 96, height + simplex2D(x * 0.02, z * 0.02) * 7) * (1 - smooth(44, 60, slopeDeg)));

  out[o] = ground[0];
  out[o + 1] = ground[1];
  out[o + 2] = ground[2];
  return rockiness;
}

/** Writes the grass colour into out[o..o+2] and returns its coverage (0..1). */
export function writeGrassColor(x: number, z: number, out: { [index: number]: number }, o: number): number {
  let density = WILDS.grassDensity;
  for (let c = 0; c < 3; c++) ground[c] = WILDS.grass[c];
  for (let i = 0; i < SWATCHES.length; i++) {
    const w = biomeWeight(i, x, z);
    if (w === 0) continue;
    blend(ground, SWATCHES[i].grass, w);
    density += (SWATCHES[i].grassDensity - density) * w;
  }
  for (let i = 0; i < MINE_SWATCHES.length; i++) {
    const w = mineWeight(i, x, z);
    if (w === 0) continue;
    blend(ground, MINE_SWATCHES[i].grass, w);
    density += (MINE_SWATCHES[i].grassDensity - density) * w;
  }
  out[o] = ground[0];
  out[o + 1] = ground[1];
  out[o + 2] = ground[2];
  return density;
}
