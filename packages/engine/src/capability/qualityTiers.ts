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
  /** Grass is streamed in 8 m cells inside this radius, each holding this many 5-blade tufts. */
  grassRadius: number;
  grassTuftsPerCell: number;
  /** Full tree and rock models up to `near`, silhouettes up to `far`. */
  treeNearDistance: number;
  treeFarDistance: number;
  shadowQuality: ShadowQuality;
  shadowResolution: number;
  waterQuality: WaterQuality;
  postProcessing: {
    bloom: boolean;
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
 * - ultra-low: No shadows (baked lighting only), aggressively reduced instancing,
 *              DPR 0.60–0.75, stable 30 fps on older integrated GPUs / 8 GB laptops.
 * - low:       No real-time sun shadows (baked ambient/hemi), sparse grass,
 *              DPR 0.75, 60 fps target on modern integrated GPUs (e.g. Radeon 680M).
 * - medium:    Cascaded 1024px shadows, bloom + AA, dense grass, DPR 1.0, 60 fps.
 * - high:      Cascaded 2048px shadows, bloom + AA, densest grass,
 *              DPR up to 1.5, 60 fps on discrete GPUs (e.g. RTX 3050+).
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
    grassRadius: 26,
    grassTuftsPerCell: 34,
    treeNearDistance: 55,
    treeFarDistance: 190,
    shadowQuality: 'off',
    shadowResolution: 0,
    waterQuality: 'flat',
    postProcessing: {
      bloom: false,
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
    grassRadius: 40,
    grassTuftsPerCell: 52,
    treeNearDistance: 80,
    treeFarDistance: 260,
    shadowQuality: 'baked',
    shadowResolution: 512,
    waterQuality: 'flat',
    postProcessing: {
      bloom: false,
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
    grassRadius: 58,
    grassTuftsPerCell: 80,
    treeNearDistance: 120,
    treeFarDistance: 380,
    shadowQuality: 'cascaded',
    shadowResolution: 1024,
    waterQuality: 'refraction',
    postProcessing: {
      bloom: true,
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
    grassRadius: 76,
    grassTuftsPerCell: 120,
    treeNearDistance: 170,
    treeFarDistance: 560,
    shadowQuality: 'cascaded',
    shadowResolution: 2048,
    waterQuality: 'refraction',
    postProcessing: {
      bloom: true,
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
  softwareRendering?: boolean;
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
  if (profile.softwareRendering || profile.webgpuIsFallback || (!profile.webgpuAvailable && !profile.webgl2Available)) {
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

/**
 * The best level Auto may climb to: only what the hardware rules out, never a benchmark score, which is
 * taken while the world loads and is often far too low. Browsers report 8 GB for anything larger.
 */
export function tierCeiling(profile: TierSelectionInput): QualityTier {
  return selectQualityTier({ ...profile, benchmarkScore: 1000, deviceMemoryGB: profile.deviceMemoryGB === 8 ? null : profile.deviceMemoryGB }).tier;
}

export function stepQualityTierDown(tier: QualityTier): QualityTier | null {
  const idx = QUALITY_TIER_ORDER.indexOf(tier);
  return idx > 0 ? QUALITY_TIER_ORDER[idx - 1] : null;
}

export function stepQualityTierUp(tier: QualityTier): QualityTier | null {
  const idx = QUALITY_TIER_ORDER.indexOf(tier);
  return idx >= 0 && idx < QUALITY_TIER_ORDER.length - 1 ? QUALITY_TIER_ORDER[idx + 1] : null;
}
