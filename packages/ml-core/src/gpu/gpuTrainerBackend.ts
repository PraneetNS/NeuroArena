/**
 * GpuTrainerBackend: Implements `ITrainerBackend` over the existing WebGPU GpuModel/GpuTrainer
 * without altering any WebGPU compute numerics, shaders, or optimizer behavior.
 */

import { GPTConfig } from '../types.js';
import { CosineLRScheduler } from '../optimizer.js';
import { Xoshiro128StarStar } from '../rng.js';
import { GpuContext } from './context.js';
import { GpuModel } from './model.js';
import { GpuTrainer } from './trainer.js';
import {
  ITrainerBackend,
  TokenizerInfo,
  TrainerBatch,
  TrainerCapabilities,
  TrainerInitHyperparams,
  TrainerStepResult
} from '../trainerBackend.js';

export class GpuTrainerBackend implements ITrainerBackend {
  public readonly capabilities: TrainerCapabilities = {
    backend: 'webgpu',
    maxParams: 3_000_000,
    recommendedBatch: 16,
    recommendedSeqLen: 128,
    expectedStepMs: 25,
    threads: 1,
    simd128: false,
    sharedMemory: false
  };

  private ctx: GpuContext | null = null;
  private model: GpuModel | null = null;
  private trainer: GpuTrainer | null = null;
  private config: GPTConfig | null = null;
  private B = 16;
  private T = 128;

  public async init(
    modelConfig: GPTConfig,
    tokenizerInfo: TokenizerInfo,
    hyperparams: TrainerInitHyperparams,
    weights?: Float32Array
  ): Promise<void> {
    this.ctx = await GpuContext.create();
    this.B = hyperparams.batchSize;
    this.T = hyperparams.contextLen;
    this.config = { ...modelConfig, vocabSize: tokenizerInfo.vocabSize, contextLen: this.T };

    this.model = new GpuModel(this.ctx, this.config, undefined, this.B, this.T);
    if (weights) {
      this.model.setParams(weights);
    } else {
      const f32 = new Float32Array(this.model.totalParams);
      const rng = new Xoshiro128StarStar(hyperparams.seed ?? 42);
      const residualScale = 1.0 / Math.sqrt(2.0 * this.config.nLayers);
      for (const meta of this.model.paramList) {
        const off = meta.offset;
        const sz = meta.size;
        if (meta.name.endsWith('.g') || meta.name.endsWith('_gamma')) {
          f32.fill(1.0, off, off + sz);
        } else if (meta.name.endsWith('.b') || meta.name.endsWith('_bias') || meta.name.includes('.b')) {
          f32.fill(0.0, off, off + sz);
        } else {
          let std = 0.02;
          if (meta.name.includes('.Wo') || meta.name.includes('.W2')) std *= residualScale;
          for (let i = 0; i < sz; i++) {
            let u1 = rng.nextFloat();
            let u2 = rng.nextFloat();
            while (u1 <= 1e-7) u1 = rng.nextFloat();
            f32[off + i] = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2) * std;
          }
        }
      }
      this.model.setParams(f32);
    }

    const scheduler = new CosineLRScheduler({
      maxLR: hyperparams.lr,
      minLR: hyperparams.minLR ?? hyperparams.lr * 0.1,
      warmupSteps: hyperparams.warmupSteps,
      totalSteps: hyperparams.totalSteps
    });

    this.trainer = new GpuTrainer(this.model, {
      lr: hyperparams.lr,
      weightDecay: hyperparams.weightDecay ?? 0.1,
      maxGradNorm: hyperparams.maxGradNorm ?? 1.0,
      logInterval: 1,
      diagInterval: 1_000_000,
      scheduler
    });
  }

  public async step(batch: TrainerBatch): Promise<TrainerStepResult> {
    if (!this.trainer || !this.ctx) throw new Error('GpuTrainerBackend not initialized');
    const t0 = performance.now();
    const inputs = batch.inputs instanceof Uint32Array ? batch.inputs : Uint32Array.from(batch.inputs);
    const targets = batch.targets instanceof Uint32Array ? batch.targets : Uint32Array.from(batch.targets);
    await this.trainer.step(inputs, targets);
    await this.ctx.device.queue.onSubmittedWorkDone();
    const m = this.trainer.lastLoggedMetrics;
    return {
      loss: m?.loss ?? 0,
      gradNorm: m?.globalNorm ?? 0,
      lr: m?.lr ?? this.trainer.options.lr,
      step: this.trainer.stepCount,
      elapsedMs: performance.now() - t0
    };
  }

  public async evalLoss(batches: TrainerBatch[]): Promise<number> {
    if (!this.model || !this.ctx || batches.length === 0) return 0;
    await this.ctx.device.queue.onSubmittedWorkDone();
    let sum = 0;
    for (const b of batches) {
      const inputs = b.inputs instanceof Uint32Array ? b.inputs : Uint32Array.from(b.inputs);
      const targets = b.targets instanceof Uint32Array ? b.targets : Uint32Array.from(b.targets);
      const res = await this.model.forward(inputs, targets, { readbackLoss: true, readbackLogits: false });
      sum += res.loss ?? 0;
    }
    return sum / batches.length;
  }

  public async getWeights(): Promise<Float32Array> {
    if (!this.model) throw new Error('GpuTrainerBackend not initialized');
    return new Float32Array(await this.model.getParams());
  }

  public async setWeights(weights: Float32Array): Promise<void> {
    if (!this.model) throw new Error('GpuTrainerBackend not initialized');
    this.model.setParams(weights);
  }

  public async generateNext(tokens: Uint32Array | number[]): Promise<Float32Array> {
    if (!this.model || !this.config) throw new Error('GpuTrainerBackend not initialized');
    const seq = tokens instanceof Uint32Array ? tokens : Uint32Array.from(tokens);
    const sliceLen = Math.min(seq.length, this.T);
    const padded = new Uint32Array(this.B * this.T);
    const start = Math.max(0, seq.length - this.T);
    for (let i = 0; i < sliceLen; i++) padded[i] = seq[start + i];
    const dummyTargets = new Uint32Array(this.B * this.T);
    const res = await this.model.forward(padded, dummyTargets, { readbackLoss: false, readbackLogits: true });
    if (!res.logits) return new Float32Array(this.config.vocabSize);
    const pos = Math.max(0, sliceLen - 1);
    const V = this.config.vocabSize;
    return res.logits.slice(pos * V, (pos + 1) * V);
  }

  public dispose(): void {
    this.trainer = null;
    this.model = null;
    this.ctx = null;
  }
}
