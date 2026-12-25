/**
 * Typed descriptors for the NeuroArena Procedural Character Kit.
 * Single merged, skinned, vertex-colored mesh per character — zero textures.
 */

import { QualityTier } from '../capability/qualityTiers.js';

export type CharacterSpecies = 'fox_sprite' | 'biped_scholar' | 'moth' | 'vole';

export type CharacterAnimState =
  | 'idle'
  | 'walk'
  | 'run'
  | 'jump'
  | 'gather'
  | 'celebrate'
  | 'flinch'
  | 'curious';

export type EarStyle = 'tall_fox' | 'rounded' | 'pointed' | 'none';
export type TailStyle = 'plume' | 'ribbon' | 'short' | 'none';
export type HornStyle = 'none' | 'antler_buds' | 'crescent' | 'halo_crown';
export type AccessoryStyle =
  | 'none'
  | 'scarf'
  | 'scroll_pack'
  | 'lantern_charm'
  | 'lens_monocle'
  | 'weave_shawl'
  | 'compass_hat'
  | 'ledger_satchel'
  | 'audit_badge';

export interface CharacterPalette {
  primary: string;   // Main body albedo
  secondary: string; // Limbs / belly / trim
  dark: string;      // Boots / ears / dark accents
  accent: string;    // Scarf / ribbon / emblem
  glow: string;      // Emissive core / eyes / tail tip (ML color language)
}

export interface CharacterDescriptor {
  id: string;
  name: string;
  seed: number;
  species: CharacterSpecies;
  scale?: number;
  proportions?: {
    headScale?: number;
    bodyWidth?: number;
    bodyHeight?: number;
    legLength?: number;
    earScale?: number;
    tailLength?: number;
  };
  ears?: EarStyle;
  tail?: TailStyle;
  horns?: HornStyle;
  wings?: boolean;
  furTuft?: boolean;
  accessory?: AccessoryStyle;
  palette: CharacterPalette;
}

export interface CharacterTierBudget {
  maxTris: number;
  maxBones: number;
  maxAnimatedInView: number;
  maxAddedDrawCalls: number;
  lodStopAnimDist: number;
  lodCullDist: number;
  tailSegments: number;
  enableRim: boolean;
  enableOutline: boolean;
}

export const CHARACTER_TIER_BUDGETS: Record<QualityTier, CharacterTierBudget> = {
  'ultra-low': {
    maxTris: 1200,
    maxBones: 10,
    maxAnimatedInView: 4,
    maxAddedDrawCalls: 6,
    lodStopAnimDist: 28,
    lodCullDist: 65,
    tailSegments: 2,
    enableRim: false,
    enableOutline: false
  },
  low: {
    maxTris: 2000,
    maxBones: 14,
    maxAnimatedInView: 6,
    maxAddedDrawCalls: 8,
    lodStopAnimDist: 42,
    lodCullDist: 95,
    tailSegments: 3,
    enableRim: false,
    enableOutline: false
  },
  medium: {
    maxTris: 3500,
    maxBones: 18,
    maxAnimatedInView: 8,
    maxAddedDrawCalls: 12,
    lodStopAnimDist: 65,
    lodCullDist: 140,
    tailSegments: 4,
    enableRim: true,
    enableOutline: false
  },
  high: {
    maxTris: 6000,
    maxBones: 20,
    maxAnimatedInView: 12,
    maxAddedDrawCalls: 24,
    lodStopAnimDist: 90,
    lodCullDist: 210,
    tailSegments: 4,
    enableRim: true,
    enableOutline: true
  }
};

/**
 * Typed Companion ("Gradient") state interface — decoupled from WebGPU and CPU trainers.
 * Both backends emit the same event stream.
 */
export type CompanionMoodState =
  | 'idle'
  | 'curious'
  | 'eating'
  | 'training'
  | 'loss_dropping'
  | 'loss_spike'
  | 'overfitting'
  | 'leakage'
  | 'converged';

export type CompanionEvolutionStage = 'pebble' | 'scout' | 'elder_s';

export type CompanionEvent =
  | { type: 'idle' }
  | { type: 'near_shard'; distance: number }
  | { type: 'shard_harvested'; tokensAdded?: number }
  | { type: 'training_tick'; stepsPerSec: number; loss?: number; prevLoss?: number }
  | { type: 'loss_drop'; delta: number }
  | { type: 'loss_spike'; delta: number; diverged?: boolean }
  | { type: 'overfitting'; gap: number }
  | { type: 'leakage_detected'; score: number }
  | { type: 'checkpoint_saved'; valLoss?: number }
  | { type: 'evolve'; stage: CompanionEvolutionStage }
  | { type: 'cosmetic'; accessory: AccessoryStyle };

export interface CompanionStateSnapshot {
  name: string;
  mood: CompanionMoodState;
  evolution: CompanionEvolutionStage;
  cosmetic: AccessoryStyle;
  glowHex: string;
  pulseRateHz: number;
  haloSpinSpeed: number;
  earAlert: number;
  puffScale: number;
  stepsPerSec: number;
  lastEventAt: number;
}

export type PlayerPaletteId =
  | 'scholar_teal'
  | 'ridge_amber'
  | 'hollow_violet'
  | 'fen_sage'
  | 'shore_coral'
  | 'verdict_gold';

export type PlayerAccessoryId =
  | 'none'
  | 'scarf'
  | 'scroll_pack'
  | 'lantern_charm'
  | 'lens_monocle'
  | 'weave_shawl'
  | 'compass_hat'
  | 'audit_badge';
