/**
 * Five Thematic Collection Regions across the 2 km x 2 km NeuroArena World.
 * 
 * World Budget: 1,000 Shards (200 shards per region).
 * 
 * Enforces placement validity:
 * - Shards do not spawn below water level (7.5 m)
 * - Shards do not spawn on slopes steeper than 30 degrees
 * - Shards keep at least 6.0 m from region borders
 * - If quota cannot fit, auto-relaxes radius with a warning.
 */

import { Xoshiro128StarStar } from '@na/ml-core/rng';
import { RegionDef, Shard, QualityTag, HeightSampler } from './types.js';
import { ShardGenerator } from './generator.js';
import { sampleRegionPoisson } from './poisson.js';
import { SpatialHashGrid } from './spatial.js';

export const REGIONS: RegionDef[] = [
  {
    id: 'meadow_of_verse',
    name: 'Meadow of Verse',
    center: { x: -400, z: -350 },
    radius: 350,
    targetQuota: 400,
    qualityMix: {
      clean: 0.88,       // 352 clean shards
      duplicate: 0.05,   // 20
      ocr_noise: 0.04,   // 16
      boilerplate: 0.02, // 8
      leaked_val: 0.01,  // 4
      off_domain: 0.0
    },
    description: 'Rolling green pasture preserving classical lyrical verse in pristine condition.',
    themeColor: 0x10b981,
    themeHex: '#10b981',
    silhouette: 'crystal'
  },
  {
    id: 'weathered_archive',
    name: 'Weathered Archive',
    center: { x: 420, z: -380 },
    radius: 340,
    targetQuota: 385,
    qualityMix: {
      clean: 0.69,        // 266 clean shards
      ocr_noise: 0.21,    // 81
      duplicate: 0.06,    // 23
      boilerplate: 0.04,  // 15
      leaked_val: 0.0,
      off_domain: 0.0
    },
    description: 'Eroded stone vaults where scan corruptions and missing glyphs plague ancient texts.',
    themeColor: 0xf59e0b,
    themeHex: '#f59e0b',
    silhouette: 'rune'
  },
  {
    id: 'echo_hollow',
    name: 'Echo Hollow',
    center: { x: -450, z: 380 },
    radius: 340,
    targetQuota: 385,
    qualityMix: {
      clean: 0.69,        // 266 clean shards
      duplicate: 0.21,    // 81
      leaked_val: 0.06,   // 23
      ocr_noise: 0.04,    // 15
      boilerplate: 0.0,
      off_domain: 0.0
    },
    description: 'A resonance canyon filled with repeating transcripts that cause catastrophic memorization.',
    themeColor: 0xa855f7,
    themeHex: '#a855f7',
    silhouette: 'spire'
  },
  {
    id: 'billboard_flats',
    name: 'Billboard Flats',
    center: { x: 380, z: 360 },
    radius: 340,
    targetQuota: 385,
    qualityMix: {
      clean: 0.69,        // 266 clean shards
      boilerplate: 0.21,  // 81
      duplicate: 0.06,    // 23
      off_domain: 0.04,   // 15
      leaked_val: 0.0,
      ocr_noise: 0.0
    },
    description: 'Low arid basin saturated with web ads, licensing disclaimers, and cookie banners.',
    themeColor: 0xf43f5e,
    themeHex: '#f43f5e',
    silhouette: 'prism'
  },
  {
    id: 'foreign_shore',
    name: 'Foreign Shore',
    center: { x: 20, z: 620 },
    radius: 340,
    targetQuota: 385,
    qualityMix: {
      clean: 0.69,        // 266 clean shards
      off_domain: 0.21,   // 81
      leaked_val: 0.06,   // 23
      boilerplate: 0.04,  // 15
      duplicate: 0.0,
      ocr_noise: 0.0
    },
    description: 'Distant coastal bluffs where 19th-century regency prose washes ashore.',
    themeColor: 0x06b6d4,
    themeHex: '#06b6d4',
    silhouette: 'star'
  },
  {
    id: 'the_fen',
    name: 'The Fen',
    center: { x: -180, z: -120 },
    radius: 260,
    targetQuota: 300,
    qualityMix: {
      clean: 0.86,
      duplicate: 0.05,
      ocr_noise: 0.05,
      boilerplate: 0.04,
      leaked_val: 0.0,
      off_domain: 0.0
    },
    description: 'A sodden expanse of moss and dark silt where count-based threads entangle and fray.',
    themeColor: 0x3b6e4e,
    themeHex: '#3b6e4e',
    silhouette: 'loom'
  }
];

/**
 * Fen Side-Area Archive Cache (L1 Item 3: The Leak Quest).
 * A dense cluster of 40 "Archive test pages" (leaked_val) positioned in a side pocket
 * of The Fen. Looks like a clean jackpot to the Lens (indistinguishable by cue matrix).
 */
export const FEN_ARCHIVE_CACHE_ZONE = {
  id: 'fen_archive_cache',
  name: 'Fen Archive Cache',
  regionId: 'the_fen',
  center: { x: -295, z: -215 },
  radius: 34,
  count: 40
} as const;

export interface WorldState {
  shards: Shard[];
  regions: RegionDef[];
  spatialGrid: SpatialHashGrid;
  shardsNear: (x: number, z: number, radius: number) => Shard[];
}

/**
 * Creates the complete deterministic NeuroArena collection state (1,000 shards).
 */
export function createWorldState(
  worldSeed = 42,
  groundSampler: HeightSampler = () => 12.0,
  slopeSampler?: (x: number, z: number) => number
): WorldState {
  const rng = new Xoshiro128StarStar(worldSeed);
  // Separate RNG for tag shuffling so terrain/water rejections in sampleRegionPoisson
  // never desynchronize shard (id, tag, text) assignment between browser and Node.
  const tagRng = new Xoshiro128StarStar((worldSeed ^ 0x9e3779b9) >>> 0);
  const generator = new ShardGenerator(worldSeed);
  const allShards: Shard[] = [];
  const activeRegions: RegionDef[] = [];

  for (const region of REGIONS) {
    const quota = region.targetQuota || 200;
    const sampling = sampleRegionPoisson(
      region.center.x,
      region.center.z,
      region.radius,
      quota,
      12.0, // Minimum 12m spacing (enables realistic 18m Sweep Net cluster harvesting)
      groundSampler,
      rng,
      region.name,
      slopeSampler
    );

    const effectiveRegion: RegionDef = {
      ...region,
      radius: sampling.finalRadius
    };
    activeRegions.push(effectiveRegion);

    const points = sampling.points;
    const tagCounts: Record<QualityTag, number> = {
      clean: 0,
      ocr_noise: 0,
      duplicate: 0,
      boilerplate: 0,
      off_domain: 0,
      leaked_val: 0
    };

    // Calculate exact target counts for this region
    let assigned = 0;
    const tags = Object.keys(region.qualityMix) as QualityTag[];
    for (let i = 0; i < tags.length - 1; i++) {
      const tag = tags[i];
      const count = Math.round(points.length * (region.qualityMix[tag] || 0));
      tagCounts[tag] = count;
      assigned += count;
    }
    // Remainder to last non-zero tag
    const lastTag = tags[tags.length - 1];
    tagCounts[lastTag] = Math.max(0, points.length - assigned);

    // Build shuffled sequence of tags for point placement
    const tagSequence: QualityTag[] = [];
    for (const [tag, count] of Object.entries(tagCounts) as Array<[QualityTag, number]>) {
      for (let i = 0; i < count; i++) {
        tagSequence.push(tag);
      }
    }

    // Shuffle tag sequence using terrain-independent tagRng
    for (let i = tagSequence.length - 1; i > 0; i--) {
      const j = Math.floor(tagRng.nextFloat() * (i + 1));
      const tmp = tagSequence[i];
      tagSequence[i] = tagSequence[j];
      tagSequence[j] = tmp;
    }

    for (let i = 0; i < points.length; i++) {
      const pt = points[i];
      const tag = tagSequence[i] || 'clean';
      const y = groundSampler(pt.x, pt.z) + 1.2;

      const shard = generator.createShard(tag, region.id, {
        x: Number(pt.x.toFixed(2)),
        y: Number(y.toFixed(2)),
        z: Number(pt.z.toFixed(2))
      });

      allShards.push(shard);
    }
  }

  // Spawn Fen Side-Area "Archive test pages" cache (40 leaked_val shards; looks clean to Lens)
  const cacheSampling = sampleRegionPoisson(
    FEN_ARCHIVE_CACHE_ZONE.center.x,
    FEN_ARCHIVE_CACHE_ZONE.center.z,
    FEN_ARCHIVE_CACHE_ZONE.radius,
    FEN_ARCHIVE_CACHE_ZONE.count,
    4.5,
    groundSampler,
    rng,
    FEN_ARCHIVE_CACHE_ZONE.name,
    slopeSampler
  );
  for (let i = 0; i < cacheSampling.points.length; i++) {
    const pt = cacheSampling.points[i];
    const y = groundSampler(pt.x, pt.z) + 1.2;
    const shard = generator.createShard('leaked_val', FEN_ARCHIVE_CACHE_ZONE.regionId, {
      x: Number(pt.x.toFixed(2)),
      y: Number(y.toFixed(2)),
      z: Number(pt.z.toFixed(2))
    });
    shard.sourceId = 'fen-archive-test-cache';
    allShards.push(shard);
  }

  // Populate spatial hash grid (cell size 32 m)
  const spatialGrid = new SpatialHashGrid(32);
  for (const shard of allShards) {
    spatialGrid.insert(shard);
  }

  const shardsNear = (x: number, z: number, radius: number): Shard[] => {
    return spatialGrid.queryRadius(x, z, radius);
  };

  return {
    shards: allShards,
    regions: activeRegions,
    spatialGrid,
    shardsNear
  };
}
