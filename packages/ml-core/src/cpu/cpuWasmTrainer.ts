/**
 * CpuWasmTrainer (v2): Backend-agnostic `ITrainerBackend` running TinyGPT WASM SIMD128
 * inside dedicated Web Worker(s) with SharedArrayBuffer + Atomics barriers.
 *
 * - Multi-threading: when `crossOriginIsolated && typeof SharedArrayBuffer !== 'undefined'`
 *   and `threads > 1`, Worker 0 (master) allocates shared WebAssembly.Memory + ctrlSab
 *   and drives Workers 1..N-1 via Atomics.wait/notify barriers (ZERO postMessage inside
 *   the step loop, ZERO weight copies, parallel SIMD128 grad reduction + parallel AdamW).
 * - Falls back automatically to single-thread dedicated Web Worker when COI/SAB is unavailable.
 * - Supports direct Node.js execution when `typeof Worker === 'undefined'`.
 */

import { GPTConfig } from '../types.js';
import {
  ITrainerBackend,
  TokenizerInfo,
  TrainerBatch,
  TrainerCapabilities,
  TrainerInitHyperparams,
  TrainerStepResult
} from '../trainerBackend.js';
import { CpuWasmEngine } from './cpuWasmEngine.js';

interface WorkerSlot {
  worker: Worker;
  nextId: number;
  pending: Map<number, { resolve: (v: any) => void; reject: (e: any) => void }>;
}

export class CpuWasmTrainer implements ITrainerBackend {
  public readonly capabilities: TrainerCapabilities;

  private master: WorkerSlot | null = null;
  private poolWorkers: WorkerSlot[] = [];
  private fallbackEngine: CpuWasmEngine | null = null; // Node.js fallback when Worker is absent
  private B = 8;
  private T = 64;
  private disposed = false;
  private generation = 0;

  constructor(options?: { maxThreads?: number }) {
    const hasCOI =
      typeof globalThis !== 'undefined' &&
      Boolean((globalThis as any).crossOriginIsolated) &&
      typeof SharedArrayBuffer !== 'undefined';
    const hw =
      typeof navigator !== 'undefined' && typeof navigator.hardwareConcurrency === 'number'
        ? navigator.hardwareConcurrency
        : 2;
    const cap = Math.max(1, Math.min(4, options?.maxThreads ?? 4));
    const threads = hasCOI ? Math.max(1, Math.min(hw - 1, cap)) : 1;

    this.capabilities = {
      backend: 'cpu-wasm',
      maxParams: 250_000,
      recommendedBatch: 8,
      recommendedSeqLen: 64,
      expectedStepMs: threads > 1 ? 15 : 35,
      threads,
      simd128: true,
      sharedMemory: hasCOI
    };
  }

  private createWorkerSlot(): WorkerSlot {
    const worker = new Worker(new URL('./cpuWasm.worker.js', import.meta.url), {
      type: 'module'
    });
    const slot: WorkerSlot = { worker, nextId: 1, pending: new Map() };
    worker.onmessage = (ev: MessageEvent) => {
      const { id, ok, result, error } = ev.data;
      const p = slot.pending.get(id);
      if (!p) return;
      slot.pending.delete(id);
      if (ok) p.resolve(result);
      else p.reject(new Error(error || 'CpuWasmWorker error'));
    };
    worker.onerror = (err) => {
      for (const [, p] of slot.pending) p.reject(err);
      slot.pending.clear();
    };
    return slot;
  }

  private callWorker<T = any>(slot: WorkerSlot, cmd: string, payload?: any, transfer?: Transferable[]): Promise<T> {
    return new Promise((resolve, reject) => {
      const id = slot.nextId++;
      slot.pending.set(id, { resolve, reject });
      try { slot.worker.postMessage({ id, cmd, payload }, transfer || []); }
      catch (error) { slot.pending.delete(id); reject(error); }
    });
  }

  public async init(
    modelConfig: GPTConfig,
    tokenizerInfo: TokenizerInfo,
    hyperparams: TrainerInitHyperparams,
    weights?: Float32Array
  ): Promise<void> {
    this.dispose();
    this.disposed = false;
    const generation = this.generation;
    this.B = hyperparams.batchSize;
    this.T = hyperparams.contextLen;
    const cfg: GPTConfig = { ...modelConfig, vocabSize: tokenizerInfo.vocabSize, contextLen: this.T };

    const requestedThreads = hyperparams.threads
      ? Math.max(1, Math.min(this.capabilities.threads, hyperparams.threads))
      : this.capabilities.threads;
    const effectiveThreads = Math.min(requestedThreads, Math.max(1, this.B));
    (this.capabilities as any).threads = effectiveThreads;

    if (typeof Worker === 'undefined') {
      const engine = await CpuWasmEngine.create(cfg, this.B, this.T, {
        seed: hyperparams.seed,
        lr: hyperparams.lr,
        minLR: hyperparams.minLR,
        warmupSteps: hyperparams.warmupSteps,
        totalSteps: hyperparams.totalSteps,
        weightDecay: hyperparams.weightDecay,
        maxGradNorm: hyperparams.maxGradNorm,
        weights
      });
      if (this.generation !== generation) throw new DOMException('CPU trainer stopped.', 'AbortError');
      this.fallbackEngine = engine;
      return;
    }

    const useShared = effectiveThreads > 1 && this.capabilities.sharedMemory;
    this.master = this.createWorkerSlot();
    const initRes = await this.callWorker<{
      totalParams: number;
      memoryBytes: number;
      memory: WebAssembly.Memory | null;
      ctrlSab: SharedArrayBuffer | null;
    }>(this.master, 'init', {
      config: cfg,
      B: this.B,
      T: this.T,
      seed: hyperparams.seed ?? 42,
      lr: hyperparams.lr,
      minLR: hyperparams.minLR,
      warmupSteps: hyperparams.warmupSteps,
      totalSteps: hyperparams.totalSteps,
      weightDecay: hyperparams.weightDecay ?? 0.1,
      maxGradNorm: hyperparams.maxGradNorm ?? 1.0,
      weights: weights ? new Float32Array(weights) : undefined,
      shared: useShared,
      numWorkers: useShared ? effectiveThreads : 1
    });
    if (this.generation !== generation) throw new DOMException('CPU trainer stopped.', 'AbortError');

    if (useShared && initRes.memory && initRes.ctrlSab) {
      // Spawn pool workers 1..effectiveThreads-1 sharing the exact same WASM memory & ctrlSab
      const poolInits: Promise<any>[] = [];
      for (let w = 1; w < effectiveThreads; w++) {
        const slot = this.createWorkerSlot();
        this.poolWorkers.push(slot);
        poolInits.push(
          this.callWorker(slot, 'initPoolWorker', {
            workerId: w,
            numWorkers: effectiveThreads,
            config: cfg,
            B: this.B,
            T: this.T,
            lr: hyperparams.lr,
            minLR: hyperparams.minLR,
            warmupSteps: hyperparams.warmupSteps,
            totalSteps: hyperparams.totalSteps,
            weightDecay: hyperparams.weightDecay ?? 0.1,
            maxGradNorm: hyperparams.maxGradNorm ?? 1.0,
            memory: initRes.memory,
            ctrlSab: initRes.ctrlSab
          })
        );
      }
      await Promise.all(poolInits);
      if (this.generation !== generation) throw new DOMException('CPU trainer stopped.', 'AbortError');
    }
  }

  public async step(batch: TrainerBatch): Promise<TrainerStepResult> {
    if (this.disposed) throw new Error('CpuWasmTrainer disposed');
    const t0 = performance.now();

    if (this.fallbackEngine) {
      const res = this.fallbackEngine.trainStep(batch.inputs, batch.targets);
      return { ...res, elapsedMs: performance.now() - t0 };
    }

    if (!this.master) throw new Error('CpuWasmTrainer not initialized');

    // Single message to master worker; all multi-thread sync happens via SAB Atomics inside workers!
    return this.callWorker<TrainerStepResult>(this.master, 'step', {
      inputs: batch.inputs,
      targets: batch.targets,
      batchSize: batch.batchSize,
      seqLen: batch.seqLen
    });
  }

  public async evalLoss(batches: TrainerBatch[]): Promise<number> {
    if (this.disposed || batches.length === 0) return 0;
    if (this.fallbackEngine) {
      let sum = 0;
      for (const b of batches) {
        sum += this.fallbackEngine.forward(b.inputs, b.targets, b.batchSize, b.seqLen);
      }
      return sum / batches.length;
    }
    if (!this.master) return 0;
    return this.callWorker<number>(this.master, 'evalLoss', { batches });
  }

  public async getWeights(): Promise<Float32Array> {
    if (this.fallbackEngine) return this.fallbackEngine.getWeights();
    if (!this.master) throw new Error('CpuWasmTrainer not initialized');
    return this.callWorker<Float32Array>(this.master, 'getWeights');
  }

  public async setWeights(weights: Float32Array): Promise<void> {
    if (this.fallbackEngine) {
      this.fallbackEngine.setWeights(weights);
      return;
    }
    if (!this.master) throw new Error('CpuWasmTrainer not initialized');
    await this.callWorker(this.master, 'setWeights', { weights: new Float32Array(weights) });
  }

  public async generateNext(tokens: Uint32Array | Uint16Array | number[]): Promise<Float32Array> {
    if (this.fallbackEngine) return this.fallbackEngine.generateNext(tokens);
    if (!this.master) throw new Error('CpuWasmTrainer not initialized');
    return this.callWorker<Float32Array>(this.master, 'generateNext', {
      tokens: Array.isArray(tokens) ? tokens : Array.from(tokens)
    });
  }

  public dispose(): void {
    this.disposed = true;
    this.generation++;
    this.fallbackEngine = null;
    const slots = this.master ? [this.master, ...this.poolWorkers] : this.poolWorkers;
    this.master = null;
    this.poolWorkers = [];
    for (const slot of slots) {
      for (const request of slot.pending.values()) request.reject(new DOMException('CPU trainer stopped.', 'AbortError'));
      slot.pending.clear();
      slot.worker.terminate();
    }
  }
}
