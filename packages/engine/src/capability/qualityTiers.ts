/**
 * Single Source of Truth for NeuroArena 4-Tier Quality System:
 *   ultra-low | low | medium | high
 *
 * Every rendering subsystem (TerrainManager, GrassSystem, FoliageSystem, WaterSystem,
 * FogSystem, AtmosphereParticles, PostProcessing, World, CampScene) reads its parameters
 * from QUALITY_TIER_TABLE so tuning low-end vs high-end hardware happens in ONE file.
 */

export type QualityTier = 'ultra-low' | 'low' | 'medium' | 'high';

export type ShadowQuality = 'off' | 'baked' | 'cascaded';
export type WaterQuality = 'flat' | 'refraction';
export type CharacterLod = 'simple' | 'standard' | 'full';

export interface CampGovernorTierSettings {
  targetFps: 30 | 60;
  dprMin: number;
  dprMax: number;
  telemetryIntervalSteps: number;
  particlesEnabled: boolean;
}

export interface QualityTierSpec {
  tier: QualityTier;
  label: string;
  renderScale: number;
  dprMin: number;
  dprCap: number;
  drawDistance: number;
  terrainLod0Distance: number;
  terrainLod1Distance: number;
  maxChunksPerFrame: number;
  grassBlades: number;
  grassRadius: number;
  flowerInstances: number;
  foliageTreeCount: number;
  foliageRockCount: number;
  foliageBillboardCount: number;
  shadowQuality: ShadowQuality;
  shadowResolution: number;
  waterQuality: WaterQuality;
  waterSegments: number;
  postProcessing: {
    bloom: boolean;
    gtao: boolean;
    depthOfField: boolean;
    antialiasing: boolean;
  };
  atmosphereParticles: number;
  lightShafts: boolean;
  characterLod: CharacterLod;
  targetFps: number;
  campGovernor: CampGovernorTierSettings;
}

export const QUALITY_TIER_ORDER: readonly QualityTier[] = [
  'ultra-low',
  'low',
  'medium',
  'high'
] as const;

/**
 * Deterministic 4-tier tuning table.
 * - ultra-low: No shadows (baked lighting only), flat water, aggressively reduced instancing,
 *              DPR 0.60–0.75, stable 30 fps on older integrated GPUs / 8 GB laptops.
 * - low:       No real-time sun shadows (baked ambient/hemi), simplified water, 18k grass,
 *              DPR 0.75, 60 fps target on modern integrated GPUs (e.g. Radeon 680M).
 * - medium:    Cascaded 1024px shadows, refraction water, bloom + AA, 45k grass, DPR 1.0, 60 fps.
 * - high:      Cascaded 2048px shadows, full refraction water, bloom + GTAO + DoF + AA,
 *              100k grass, DPR up to 1.5, 60 fps on discrete GPUs (e.g. RTX 3050+).
 */
export const QUALITY_TIER_TABLE: Record<QualityTier, QualityTierSpec> = {
  'ultra-low': {
    tier: 'ultra-low',
    label: 'Ultra-Low',
    renderScale: 0.65,
    dprMin: 0.6,
    dprCap: 0.75,
    drawDistance: 96,
    terrainLod0Distance: 32,
    terrainLod1Distance: 72,
    maxChunksPerFrame: 2,
    grassBlades: 4000,
    grassRadius: 32,
    flowerInstances: 0,
    foliageTreeCount: 80,
    foliageRockCount: 100,
    foliageBillboardCount: 200,
    shadowQuality: 'off',
    shadowResolution: 0,
    waterQuality: 'flat',
    waterSegments: 8,
    postProcessing: {
      bloom: false,
      gtao: false,
      depthOfField: false,
      antialiasing: false
    },
    atmosphereParticles: 0,
    lightShafts: false,
    characterLod: 'simple',
    targetFps: 30,
    campGovernor: {
      targetFps: 30,
      dprMin: 0.6,
      dprMax: 0.75,
      telemetryIntervalSteps: 50,
      particlesEnabled: false
    }
  },
  low: {
    tier: 'low',
    label: 'Low',
    renderScale: 0.75,
    dprMin: 0.75,
    dprCap: 0.75,
    drawDistance: 160,
    terrainLod0Distance: 48,
    terrainLod1Distance: 96,
    maxChunksPerFrame: 3,
    grassBlades: 18000,
    grassRadius: 50,
    flowerInstances: 250,
    foliageTreeCount: 300,
    foliageRockCount: 350,
    foliageBillboardCount: 600,
    shadowQuality: 'baked',
    shadowResolution: 512,
    waterQuality: 'flat',
    waterSegments: 16,
    postProcessing: {
      bloom: false,
      gtao: false,
      depthOfField: false,
      antialiasing: false
    },
    atmosphereParticles: 0,
    lightShafts: false,
    characterLod: 'standard',
    targetFps: 60,
    campGovernor: {
      targetFps: 30,
      dprMin: 0.7,
      dprMax: 0.85,
      telemetryIntervalSteps: 25,
      particlesEnabled: false
    }
  },
  medium: {
    tier: 'medium',
    label: 'Medium',
    renderScale: 1.0,
    dprMin: 0.85,
    dprCap: 1.0,
    drawDistance: 300,
    terrainLod0Distance: 96,
    terrainLod1Distance: 185,
    maxChunksPerFrame: 5,
    grassBlades: 45000,
    grassRadius: 75,
    flowerInstances: 600,
    foliageTreeCount: 750,
    foliageRockCount: 800,
    foliageBillboardCount: 1000, // <= 1,000 keeps WebGPU UniformBuffer <= 65,536 B
    shadowQuality: 'cascaded',
    shadowResolution: 1024,
    waterQuality: 'refraction',
    waterSegments: 32,
    postProcessing: {
      bloom: true,
      gtao: false,
      depthOfField: false,
      antialiasing: true
    },
    atmosphereParticles: 500,
    lightShafts: true,
    characterLod: 'standard',
    targetFps: 60,
    campGovernor: {
      targetFps: 30,
      dprMin: 0.75,
      dprMax: 1.0,
      telemetryIntervalSteps: 25,
      particlesEnabled: true
    }
  },
  high: {
    tier: 'high',
    label: 'High',
    renderScale: 1.0,
    dprMin: 1.0,
    dprCap: 1.5,
    drawDistance: 820,
    terrainLod0Distance: 140,
    terrainLod1Distance: 320,
    maxChunksPerFrame: 8,
    grassBlades: 100000,
    grassRadius: 105,
    flowerInstances: 1000, // <= 1024 keeps WebGPU UniformBuffer <= 65,536 B
    foliageTreeCount: 1000, // <= 1,000 keeps WebGPU UniformBuffer <= 65,536 B
    foliageRockCount: 1000,
    foliageBillboardCount: 1000,
    shadowQuality: 'cascaded',
    shadowResolution: 2048,
    waterQuality: 'refraction',
    waterSegments: 64,
    postProcessing: {
      bloom: true,
      gtao: true,
      depthOfField: true,
      antialiasing: true
    },
    atmosphereParticles: 1200,
    lightShafts: true,
    characterLod: 'full',
    targetFps: 60,
    campGovernor: {
      targetFps: 30,
      dprMin: 0.75,
      dprMax: 1.0,
      telemetryIntervalSteps: 25,
      particlesEnabled: true
    }
  }
};

export interface TierSelectionInput {
  webgpuAvailable: boolean;
  webgpuIsFallback: boolean;
  webgl2Available: boolean;
  webgl2MaxTextureSize: number;
  isLikelyIntegratedGpu: boolean;
  hardwareConcurrency: number;
  deviceMemoryGB: number | null;
  batterySaverHint: boolean;
  benchmarkScore: number;
}

export interface TierSelectionResult {
  tier: QualityTier;
  reason: string;
}

/**
 * Deterministic mapping from DeviceProfile + GPU micro-benchmark score (0..1000) to QualityTier.
 */
export function selectQualityTier(profile: TierSelectionInput): TierSelectionResult {
  if (profile.webgpuIsFallback || (!profile.webgpuAvailable && !profile.webgl2Available)) {
    return { tier: 'ultra-low', reason: 'software/fallback GPU adapter detected' };
  }

  if (profile.webgl2MaxTextureSize > 0 && profile.webgl2MaxTextureSize < 4096) {
    return { tier: 'ultra-low', reason: `low max texture size (${profile.webgl2MaxTextureSize})` };
  }

  if (profile.deviceMemoryGB !== null && profile.deviceMemoryGB <= 4) {
    return { tier: 'ultra-low', reason: `constrained device memory (${profile.deviceMemoryGB} GB)` };
  }

  // Score-driven primary classification
  let tier: QualityTier;
  let reason: string;

  if (profile.benchmarkScore < 180) {
    tier = 'ultra-low';
    reason = `benchmark score ${profile.benchmarkScore} < 180`;
  } else if (profile.benchmarkScore < 420) {
    tier = 'low';
    reason = `benchmark score ${profile.benchmarkScore} (180–419)`;
  } else if (profile.benchmarkScore < 720) {
    tier = 'medium';
    reason = `benchmark score ${profile.benchmarkScore} (420–719)`;
  } else {
    tier = 'high';
    reason = `benchmark score ${profile.benchmarkScore} >= 720`;
  }

  if (profile.hardwareConcurrency <= 4 && QUALITY_TIER_ORDER.indexOf(tier) > QUALITY_TIER_ORDER.indexOf('low')) {
    tier = 'low';
    reason += '; capped to low for <=4 logical cores';
  }

  // Cap integrated GPUs and 8 GB laptops so they stay smooth out of the box
  if (profile.isLikelyIntegratedGpu && tier === 'high') {
    tier = 'medium';
    reason += '; capped to medium for integrated GPU';
  }
  if (profile.deviceMemoryGB !== null && profile.deviceMemoryGB <= 8 && tier === 'high') {
    tier = 'medium';
    reason += '; capped to medium for <=8 GB RAM';
  }
  if (profile.batterySaverHint && tier !== 'ultra-low') {
    const idx = QUALITY_TIER_ORDER.indexOf(tier);
    tier = QUALITY_TIER_ORDER[Math.max(0, idx - 1)];
    reason += '; stepped down 1 tier for battery saver';
  }

  return { tier, reason };
}

export function stepQualityTierDown(tier: QualityTier): QualityTier | null {
  const idx = QUALITY_TIER_ORDER.indexOf(tier);
  return idx > 0 ? QUALITY_TIER_ORDER[idx - 1] : null;
}

export function stepQualityTierUp(tier: QualityTier): QualityTier | null {
  const idx = QUALITY_TIER_ORDER.indexOf(tier);
  return idx >= 0 && idx < QUALITY_TIER_ORDER.length - 1 ? QUALITY_TIER_ORDER[idx + 1] : null;
}
