/**
 * Backend-Agnostic Trainer Interface (`ITrainerBackend`) & Override Resolver.
 * Both `GpuTrainerBackend` (WebGPU) and `CpuWasmTrainer` (WASM SIMD128 Worker)
 * implement this contract with identical FP32/FP16 flat weight serialization.
 */

import { GPTConfig } from './types.js';

export type TrainerBackendKind = 'webgpu' | 'cpu-wasm';
export type TrainerOverride = 'auto' | 'webgpu' | 'cpu';

export interface TrainerCapabilities {
  backend: TrainerBackendKind;
  maxParams: number;
  recommendedBatch: number;
  recommendedSeqLen: number;
  expectedStepMs: number;
  threads: number;
  simd128: boolean;
  sharedMemory: boolean;
}

export interface TokenizerInfo {
  vocabSize: number;
  version: string;
}

export interface TrainerInitHyperparams {
  batchSize: number;
  contextLen: number;
  lr: number;
  minLR?: number;
  warmupSteps: number;
  totalSteps: number;
  weightDecay?: number;
  maxGradNorm?: number;
  seed?: number;
  threads?: number;
}

export interface TrainerBatch {
  inputs: Uint32Array | Uint16Array;
  targets: Uint32Array | Uint16Array;
  batchSize: number;
  seqLen: number;
}

export interface TrainerStepResult {
  loss: number;
  gradNorm: number;
  lr: number;
  step: number;
  elapsedMs: number;
}

export interface ITrainerBackend {
  readonly capabilities: TrainerCapabilities;

  init(
    modelConfig: GPTConfig,
    tokenizerInfo: TokenizerInfo,
    hyperparams: TrainerInitHyperparams,
    weights?: Float32Array
  ): Promise<void>;

  step(batch: TrainerBatch): Promise<TrainerStepResult>;

  evalLoss(batches: TrainerBatch[]): Promise<number>;

  getWeights(): Promise<Float32Array>;

  setWeights(weights: Float32Array): Promise<void>;

  /**
   * Computes next-token logits [vocabSize] for the given token prompt (used by Oracle).
   */
  generateNext(tokens: Uint32Array | number[]): Promise<Float32Array>;

  dispose(): void;
}

const TRAINER_OVERRIDE_KEY = 'na_trainer_override_v1';

/**
 * Resolves `?trainer=webgpu|cpu|auto` URL override or persisted localStorage preference.
 */
export function resolveTrainerOverride(): TrainerOverride {
  if (typeof window !== 'undefined') {
    try {
      const q = new URLSearchParams(window.location.search).get('trainer')?.toLowerCase();
      if (q === 'webgpu' || q === 'cpu' || q === 'auto') return q;
    } catch {}
  }
  if (typeof localStorage !== 'undefined') {
    try {
      const saved = localStorage.getItem(TRAINER_OVERRIDE_KEY)?.toLowerCase();
      if (saved === 'webgpu' || saved === 'cpu' || saved === 'auto') return saved;
    } catch {}
  }
  return 'auto';
}

export function setTrainerOverride(mode: TrainerOverride): void {
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(TRAINER_OVERRIDE_KEY, mode);
    } catch {}
  }
}

let webGpuFailed = false;
/** Called when WebGPU is announced by the browser but does not work; training uses WebAssembly from then on. */
export function markWebGpuUnusable(unusable = true): void {
  webGpuFailed = unusable;
}

export function selectEffectiveTrainerBackend(
  deviceTrainingBackend: 'webgpu' | 'cpu-wasm' | 'none',
  override: TrainerOverride = resolveTrainerOverride()
): TrainerBackendKind | 'none' {
  if (override === 'cpu') return 'cpu-wasm';
  if (webGpuFailed && deviceTrainingBackend === 'webgpu') return 'cpu-wasm';
  if (override === 'webgpu') return deviceTrainingBackend === 'webgpu' ? 'webgpu' : 'cpu-wasm';
  return deviceTrainingBackend;
}
