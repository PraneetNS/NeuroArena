/**
 * CPU-Friendly Presets ("Pebble") and TrainingBudget Table keyed by TrainingBackend x QualityTier.
 * Keeps Scout / Preset S / C / M untouched on WebGPU while ensuring CPU/WASM laptops achieve
 * a meaningful loss drop within ~60s and a complete Beat-5-equivalent run within ~5 minutes.
 */

import { GPTConfig } from '../types.js';

export type ModelPresetId = 'Spark' | 'Pebble' | 'PebbleXL' | 'C' | 'Scout' | 'S' | 'M';
export type BudgetTrainingBackend = 'webgpu' | 'cpu-wasm' | 'none';
export type BudgetQualityTier = 'ultra-low' | 'low' | 'medium' | 'high';

export interface ModelPresetDef {
  id: ModelPresetId;
  label: string;
  params: number;
  config: GPTConfig;
  defaultBatchSize: number;
  defaultLR: number;
  description: string;
}

/**
 * Exact parameter counts (tied embeddings):
 * - Spark (32/2/2/128, T=64, V=1024): 32,768 + 2,048 + 2*12,704 + 64 = 60,288 params
 * - Pebble (48/3/3/192, T=64, V=1024): 49,152 + 3,072 + 3*28,272 + 96 = 137,136 params
 * - PebbleXL (64/4/4/256, T=64, V=1024): 65,536 + 4,096 + 4*49,984 + 128 = 269,696 params
 * - Preset C (64/2/2/256, T=64, V=1024): 65,536 + 4,096 + 2*49,984 + 128 = 169,728 params
 * - Scout (96/3/3/384, T=128, V=1024): 446,304 params
 * - Preset S (128/4/4/512, T=128, V=1024): 940,800 params
 * - Preset M (192/6/6/768, T=128, V=1024): 2,890,752 params
 */
export const MODEL_PRESETS: Record<ModelPresetId, ModelPresetDef> = {
  Spark: {
    id: 'Spark',
    label: 'Spark (Smallest · 60k)',
    params: 60_288,
    config: { vocabSize: 1024, dModel: 32, nLayers: 2, nHeads: 2, dFF: 128, contextLen: 64 },
    defaultBatchSize: 8,
    defaultLR: 4e-3,
    description: 'The smallest transformer here: 2 layers, 60k weights (T=64, B=8). Trains in seconds on any computer and shows most clearly what your data did.'
  },
  Pebble: {
    id: 'Pebble',
    label: 'Pebble (CPU-Friendly · 137k)',
    params: 137_136,
    config: { vocabSize: 1024, dModel: 48, nLayers: 3, nHeads: 3, dFF: 192, contextLen: 64 },
    defaultBatchSize: 8,
    defaultLR: 4e-3,
    description: 'Compact 3-layer transformer (137k params, T=64, B=8). Beats raw 174k KN Bigram (4.5195) in 3,000 steps (~43 s on 4T, 5/5 seeds: 4.3889–4.4321).'
  },
  PebbleXL: {
    id: 'PebbleXL',
    label: 'Pebble-XL (CPU Boss · 270k)',
    params: 269_696,
    config: { vocabSize: 1024, dModel: 64, nLayers: 4, nHeads: 4, dFF: 256, contextLen: 64 },
    defaultBatchSize: 8,
    defaultLR: 3e-3,
    description: '4-layer, 64-dim transformer (270k params, T=64, B=8) for the optional CPU Crossover Stretch on 400k vaults (~2.2 min for 6k steps on 4T).'
  },
  C: {
    id: 'C',
    label: 'Preset C (Compact · 170k)',
    params: 169_728,
    config: { vocabSize: 1024, dModel: 64, nLayers: 2, nHeads: 2, dFF: 256, contextLen: 64 },
    defaultBatchSize: 8,
    defaultLR: 3e-3,
    description: '2-layer, 64-dim transformer suitable for fast WebGPU experiments or multi-threaded CPU.'
  },
  Scout: {
    id: 'Scout',
    label: 'Scout (Camp Default · 446k)',
    params: 446_304,
    config: { vocabSize: 1024, dModel: 96, nLayers: 3, nHeads: 3, dFF: 384, contextLen: 128 },
    defaultBatchSize: 16,
    defaultLR: 3e-3,
    description: '3-layer, 96-dim transformer for WebGPU Beat 5 Camp runs and the Leak Quest.'
  },
  S: {
    id: 'S',
    label: 'Preset S (Elder Scale · 941k)',
    params: 940_800,
    config: { vocabSize: 1024, dModel: 128, nLayers: 4, nHeads: 4, dFF: 512, contextLen: 128 },
    defaultBatchSize: 16,
    defaultLR: 2e-3,
    description: '4-layer, 128-dim Elder-H architecture for full-corpus WebGPU training.'
  },
  M: {
    id: 'M',
    label: 'Preset M (Research · 2.89M)',
    params: 2_890_752,
    config: { vocabSize: 1024, dModel: 192, nLayers: 6, nHeads: 6, dFF: 768, contextLen: 128 },
    defaultBatchSize: 16,
    defaultLR: 1e-3,
    description: '6-layer, 192-dim transformer requiring a discrete WebGPU adapter.'
  }
};

export interface TrainingBudget {
  backend: BudgetTrainingBackend;
  qualityTier: BudgetQualityTier;
  allowedPresets: ModelPresetId[];
  lockedPresets: Partial<Record<ModelPresetId, string>>;
  defaultPreset: ModelPresetId;
  defaultSteps: number;
  evalInterval: number;
  batchSize: number;
  seqLen: number;
  maxCpuThreads: number;
  beat5Preset: ModelPresetId;
  beat5Steps: number;
  beat5GateKind: 'kn_bigram' | 'kn_unigram_plus_margin';
  beat5CompatMarginNats?: number; // 0 for both WebGPU and verified CPU Compatibility Mode (5/5 beat raw KN Bigram)
  crossoverStretchPreset?: ModelPresetId;
  crossoverStretchSteps?: number;
  crossoverStretchGateNats?: number;
  leakQuestSteps?: number;        // 1500 for WebGPU; 800 for CPU Compatibility Mode
  estimatedRunSec: number;
}

const CPU_LOCK_REASONS: Partial<Record<ModelPresetId, string>> = {
  Scout: 'Requires WebGPU — too large (446k params) to finish in under 5 min on CPU.',
  S: 'Requires WebGPU — 941k params is designed for GPU compute shaders.',
  M: 'Requires a discrete WebGPU GPU (2.89M params).'
};

const CPU_ULTRALOW_LOCK_REASONS: Partial<Record<ModelPresetId, string>> = {
  C: 'Locked on Ultra-Low CPU mode to keep the 3D world smooth at 30 fps; use Pebble.',
  PebbleXL: 'Locked on Ultra-Low CPU mode to keep the 3D world smooth at 30 fps; use Pebble.',
  ...CPU_LOCK_REASONS
};

export const TRAINING_BUDGET_TABLE: Record<BudgetTrainingBackend, Record<BudgetQualityTier, TrainingBudget>> = {
  webgpu: {
    'ultra-low': {
      backend: 'webgpu',
      qualityTier: 'ultra-low',
      allowedPresets: ['Spark', 'Pebble', 'C', 'Scout'],
      lockedPresets: {
        S: 'Locked on Ultra-Low tier to avoid GPU memory pressure.',
        M: 'Requires Medium or High tier with a discrete GPU.'
      },
      defaultPreset: 'Scout',
      defaultSteps: 1500,
      evalInterval: 125,
      batchSize: 16,
      seqLen: 128,
      maxCpuThreads: 1,
      beat5Preset: 'Scout',
      beat5Steps: 1500,
      beat5GateKind: 'kn_bigram',
      estimatedRunSec: 55
    },
    low: {
      backend: 'webgpu',
      qualityTier: 'low',
      allowedPresets: ['Spark', 'Pebble', 'C', 'Scout', 'S'],
      lockedPresets: {
        M: 'Requires Medium or High tier with a discrete GPU.'
      },
      defaultPreset: 'Scout',
      defaultSteps: 1500,
      evalInterval: 125,
      batchSize: 16,
      seqLen: 128,
      maxCpuThreads: 2,
      beat5Preset: 'Scout',
      beat5Steps: 1500,
      beat5GateKind: 'kn_bigram',
      estimatedRunSec: 45
    },
    medium: {
      backend: 'webgpu',
      qualityTier: 'medium',
      allowedPresets: ['Spark', 'Pebble', 'C', 'Scout', 'S', 'M'],
      lockedPresets: {},
      defaultPreset: 'Scout',
      defaultSteps: 1500,
      evalInterval: 125,
      batchSize: 16,
      seqLen: 128,
      maxCpuThreads: 4,
      beat5Preset: 'Scout',
      beat5Steps: 1500,
      beat5GateKind: 'kn_bigram',
      estimatedRunSec: 42
    },
    high: {
      backend: 'webgpu',
      qualityTier: 'high',
      allowedPresets: ['Spark', 'Pebble', 'C', 'Scout', 'S', 'M'],
      lockedPresets: {},
      defaultPreset: 'Scout',
      defaultSteps: 1500,
      evalInterval: 125,
      batchSize: 16,
      seqLen: 128,
      maxCpuThreads: 4,
      beat5Preset: 'Scout',
      beat5Steps: 1500,
      beat5GateKind: 'kn_bigram',
      estimatedRunSec: 40
    }
  },
  'cpu-wasm': {
    'ultra-low': {
      backend: 'cpu-wasm',
      qualityTier: 'ultra-low',
      allowedPresets: ['Spark', 'Pebble'],
      lockedPresets: CPU_ULTRALOW_LOCK_REASONS,
      defaultPreset: 'Pebble',
      defaultSteps: 3000,
      evalInterval: 250,
      batchSize: 8,
      seqLen: 64,
      maxCpuThreads: 2, // Battery-saver / ultra-low cap: 1–2 threads
      beat5Preset: 'Pebble',
      beat5Steps: 3000,
      beat5GateKind: 'kn_bigram',
      beat5CompatMarginNats: 0, // Verified: 5/5 seeds beat raw KN Bigram (worst 4.4321 < 4.5195)
      leakQuestSteps: 800,
      estimatedRunSec: 72
    },
    low: {
      backend: 'cpu-wasm',
      qualityTier: 'low',
      allowedPresets: ['Spark', 'Pebble', 'C', 'PebbleXL'],
      lockedPresets: CPU_LOCK_REASONS,
      defaultPreset: 'Pebble',
      defaultSteps: 3000,
      evalInterval: 250,
      batchSize: 8,
      seqLen: 64,
      maxCpuThreads: 4,
      beat5Preset: 'Pebble',
      beat5Steps: 3000,
      beat5GateKind: 'kn_bigram',
      beat5CompatMarginNats: 0,
      crossoverStretchPreset: 'PebbleXL',
      crossoverStretchSteps: 6000,
      crossoverStretchGateNats: 4.0398,
      leakQuestSteps: 800,
      estimatedRunSec: 43
    },
    medium: {
      backend: 'cpu-wasm',
      qualityTier: 'medium',
      allowedPresets: ['Spark', 'Pebble', 'C', 'PebbleXL'],
      lockedPresets: CPU_LOCK_REASONS,
      defaultPreset: 'Pebble',
      defaultSteps: 3000,
      evalInterval: 250,
      batchSize: 8,
      seqLen: 64,
      maxCpuThreads: 4,
      beat5Preset: 'Pebble',
      beat5Steps: 3000,
      beat5GateKind: 'kn_bigram',
      beat5CompatMarginNats: 0,
      crossoverStretchPreset: 'PebbleXL',
      crossoverStretchSteps: 6000,
      crossoverStretchGateNats: 4.0398,
      leakQuestSteps: 800,
      estimatedRunSec: 43
    },
    high: {
      backend: 'cpu-wasm',
      qualityTier: 'high',
      allowedPresets: ['Spark', 'Pebble', 'C', 'PebbleXL'],
      lockedPresets: CPU_LOCK_REASONS,
      defaultPreset: 'Pebble',
      defaultSteps: 3000,
      evalInterval: 250,
      batchSize: 8,
      seqLen: 64,
      maxCpuThreads: 4,
      beat5Preset: 'Pebble',
      beat5Steps: 3000,
      beat5GateKind: 'kn_bigram',
      beat5CompatMarginNats: 0,
      crossoverStretchPreset: 'PebbleXL',
      crossoverStretchSteps: 6000,
      crossoverStretchGateNats: 4.0398,
      leakQuestSteps: 800,
      estimatedRunSec: 43
    }
  },
  none: {
    'ultra-low': {
      backend: 'none',
      qualityTier: 'ultra-low',
      allowedPresets: [],
      lockedPresets: { Pebble: 'WebAssembly is unavailable in this browser.', C: 'WebAssembly unavailable.', Scout: 'WebGPU unavailable.', S: 'WebGPU unavailable.', M: 'WebGPU unavailable.' },
      defaultPreset: 'Pebble',
      defaultSteps: 0,
      evalInterval: 100,
      batchSize: 8,
      seqLen: 64,
      maxCpuThreads: 1,
      beat5Preset: 'Pebble',
      beat5Steps: 0,
      beat5GateKind: 'kn_bigram',
      estimatedRunSec: 0
    },
    low: {
      backend: 'none', qualityTier: 'low', allowedPresets: [], lockedPresets: { Pebble: 'WebAssembly unavailable.' },
      defaultPreset: 'Pebble', defaultSteps: 0, evalInterval: 100, batchSize: 8, seqLen: 64, maxCpuThreads: 1,
      beat5Preset: 'Pebble', beat5Steps: 0, beat5GateKind: 'kn_bigram', estimatedRunSec: 0
    },
    medium: {
      backend: 'none', qualityTier: 'medium', allowedPresets: [], lockedPresets: { Pebble: 'WebAssembly unavailable.' },
      defaultPreset: 'Pebble', defaultSteps: 0, evalInterval: 100, batchSize: 8, seqLen: 64, maxCpuThreads: 1,
      beat5Preset: 'Pebble', beat5Steps: 0, beat5GateKind: 'kn_bigram', estimatedRunSec: 0
    },
    high: {
      backend: 'none', qualityTier: 'high', allowedPresets: [], lockedPresets: { Pebble: 'WebAssembly unavailable.' },
      defaultPreset: 'Pebble', defaultSteps: 0, evalInterval: 100, batchSize: 8, seqLen: 64, maxCpuThreads: 1,
      beat5Preset: 'Pebble', beat5Steps: 0, beat5GateKind: 'kn_bigram', estimatedRunSec: 0
    }
  }
};

export function getTrainingBudget(
  backend: BudgetTrainingBackend,
  tier: BudgetQualityTier,
  batterySaverHint = false
): TrainingBudget {
  const base = TRAINING_BUDGET_TABLE[backend][tier];
  if (batterySaverHint && backend === 'cpu-wasm') {
    return { ...base, maxCpuThreads: Math.min(base.maxCpuThreads, 2) };
  }
  return base;
}
