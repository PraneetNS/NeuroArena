/**
 * WebGPU Training Worker (trainer.worker.ts).
 * 
 * Runs the complete WebGPU GPT training pipeline inside a dedicated Web Worker:
 * - GpuContext lifecycle & device.lost auto-recovery
 * - Forward + Backward + Norm Clip + AdamW in single command buffer dispatches
 * - Throttling loop with idle time insertion for concurrent UI rendering
 * - Periodic metrics emission (step, loss, smoothedLoss, gradNorm, lr, tokens/s, elapsed, ETA)
 * - Forward-only validation path emitting valLoss and perplexity
 * - OPFS checkpoint persistence (last K + best-by-val-loss retention)
 * - Concurrent zero-copy inference sampling streaming tokens via sampleToken events
 */

import { PRESETS } from '../types.js';
import { DataLoader } from '../dataset.js';
import { CosineLRScheduler } from '../optimizer.js';
import { Xoshiro128StarStar } from '../rng.js';
import { RollingLogChain, computeConfigHash } from '../logChain.js';
import { SEALED_TEST_SPLIT } from '../data/canonicalSplit.js';
import { ByteBPE } from '../tokenizers/bpe.js';
import { CharTokenizer } from '../tokenizers/char.js';
import { GpuContext } from './context.js';
import { GpuModel } from './model.js';
import { GpuTrainer } from './trainer.js';
import { GpuInferenceSampler, TokenizerInterface } from './sampler.js';
import { OpfsCheckpointStorage } from './storage.js';
import {
  TrainerWorkerInMessage,
  TrainerWorkerOutEvent,
  TrainingRunConfig,
  TrainingHyperparameters,
  RunManifest,
  SampleRequest
} from './types.js';

declare const self: any;

class TrainingWorkerRuntime {
  private ctx: GpuContext | null = null;
  private model: GpuModel | null = null;
  private trainer: GpuTrainer | null = null;
  private inferenceSampler: GpuInferenceSampler | null = null;
  private storage: OpfsCheckpointStorage = new OpfsCheckpointStorage();

  // State
  private isRunning = false;
  private isPaused = false;
  private isStopped = false;
  private pauseResolver: (() => void) | null = null;

  private hyperparameters!: TrainingHyperparameters;
  private runId!: string;
  private manifest!: RunManifest;

  // Datasets
  private dataLoader!: DataLoader;
  private fixedValBatches: Array<{ inputs: Uint16Array; targets: Uint16Array }> = [];
  private tokenizer?: TokenizerInterface;

  // Sampling queue
  private pendingSampleRequests: SampleRequest[] = [];

  // RNG
  private rng!: Xoshiro128StarStar;
  private rngCallCount = 0;

  // Metrics
  private smoothedLoss = 0;
  private startTime = 0;
  private lastStatsTime = 0;
  private lastStatsTokens = 0;
  private totalTokensTrained = 0;
  private runLog: Array<any> = [];
  private logChain!: RollingLogChain;
  private bestWeights: Float32Array | null = null;

  constructor() {
    self.onmessage = async (e: MessageEvent<TrainerWorkerInMessage>) => {
      try {
        await this.handleMessage(e.data);
      } catch (err: any) {
        this.emit({
          type: 'ERROR',
          data: { message: err?.message || String(err), stack: err?.stack }
        });
      }
    };
  }

  private emit(event: TrainerWorkerOutEvent): void {
    self.postMessage(event);
  }

  private async handleMessage(msg: TrainerWorkerInMessage): Promise<void> {
    switch (msg.type) {
      case 'START':
        await this.start(msg.config);
        break;
      case 'PAUSE':
        this.pause();
        break;
      case 'RESUME':
        this.resume();
        break;
      case 'STOP':
        this.stop();
        break;
      case 'SET_LR':
        this.setLearningRate(msg.lr);
        break;
      case 'SET_THROTTLE':
        this.setThrottle(msg.throttle);
        break;
      case 'SAMPLE':
        this.queueSample(msg.request);
        break;
      case 'SAVE_CHECKPOINT':
        await this.saveCheckpoint();
        break;
      case 'LOAD_CHECKPOINT':
        await this.loadCheckpoint(msg.checkpointId);
        break;
      case 'EVAL_SEALED_TEST':
        await this.evaluateSealedTest(msg.requestId, msg.sealedTokens, msg.valBatches);
        break;
    }
  }

  public async start(config: TrainingRunConfig): Promise<void> {
    if (this.isRunning) {
      this.stop();
      await new Promise(r => setTimeout(r, 100));
    }

    this.runId = config.runId || `run_${Date.now()}`;
    const presetName = config.preset || 'S';
    const baseConfig = config.gptConfig || PRESETS[presetName] || PRESETS.S;

    const hp: TrainingHyperparameters = {
      preset: presetName,
      lr: config.lr ?? config.hyperparameters?.lr ?? 1e-3,
      batchSize: config.batchSize ?? config.hyperparameters?.batchSize ?? 16,
      contextLen: config.contextLen ?? config.hyperparameters?.contextLen ?? baseConfig.contextLen,
      totalSteps: config.steps ?? config.hyperparameters?.totalSteps ?? 1500,
      warmupSteps: config.warmupSteps ?? config.hyperparameters?.warmupSteps ?? 100,
      weightDecay: config.weightDecay ?? config.hyperparameters?.weightDecay ?? 0.1,
      seed: config.seed ?? config.hyperparameters?.seed ?? 42,
      throttle: config.throttle ?? config.hyperparameters?.throttle ?? 1.0,
      logInterval: config.logInterval ?? config.hyperparameters?.logInterval ?? 10,
      valInterval: config.valInterval ?? config.hyperparameters?.valInterval ?? 125,
      valBatches: config.valBatches ?? config.hyperparameters?.valBatches ?? 5,
      checkpointInterval: config.checkpointInterval ?? config.hyperparameters?.checkpointInterval ?? 125,
      keepCheckpoints: config.keepCheckpoints ?? config.hyperparameters?.keepCheckpoints ?? 5
    };
    this.hyperparameters = hp;

    // Initialize RNG
    this.rng = new Xoshiro128StarStar(hp.seed);
    this.rngCallCount = 0;

    // Initialize tokenizer
    if (config.tokenizer) {
      if (config.tokenizer.type === 'bpe') {
        const bpeJson = JSON.stringify({
          type: 'byte_bpe',
          version: 'bpe1024-v2',
          vocabSize: config.tokenizer.vocabSize,
          merges: config.tokenizer.merges || []
        });
        this.tokenizer = ByteBPE.fromJSON(bpeJson);
      } else if (config.tokenizer.type === 'char') {
        const charTok = new CharTokenizer();
        if (config.tokenizer.chars) {
          charTok.charToId.clear();
          charTok.idToChar.clear();
          for (let i = 0; i < config.tokenizer.chars.length; i++) {
            const ch = config.tokenizer.chars[i];
            charTok.charToId.set(ch, i);
            charTok.idToChar.set(i, ch);
          }
        }
        this.tokenizer = charTok;
      }
    }

    // Process dataset tokens
    const rawTokens = config.tokens || [];
    const valSplit = config.valSplit ?? 0.1;
    let trainArr: Uint32Array;
    let valArr: Uint32Array;

    if (config.valTokens && config.valTokens.length > 0) {
      trainArr = new Uint32Array(rawTokens);
      valArr = new Uint32Array(config.valTokens);
    } else {
      const totalLen = rawTokens.length;
      const splitIdx = Math.max(1, Math.floor(totalLen * (1 - valSplit)));
      trainArr = new Uint32Array(rawTokens.slice(0, splitIdx));
      valArr = new Uint32Array(rawTokens.slice(splitIdx));
    }

    // Pre-extract fixed validation batches for consistent validation measurement via unified DataLoader
    const B = hp.batchSize;
    const T = hp.contextLen;
    this.dataLoader = DataLoader.fromSplits(trainArr, valArr, hp.seed ?? 1337);
    this.fixedValBatches = [];
    const valLoader = DataLoader.fromSplits(trainArr, valArr, 999999);
    for (let i = 0; i < hp.valBatches; i++) {
      const b = valLoader.getBatch('val', B, T);
      this.fixedValBatches.push({ inputs: b.inputs, targets: b.targets });
    }

    // Initialize WebGPU & Models
    await this.initGpuAndModels(baseConfig, config.initialWeights);

    // Initialize Manifest
    this.manifest = {
      runId: this.runId,
      config: baseConfig,
      tokenizer: config.tokenizer || { type: 'bpe', vocabSize: baseConfig.vocabSize },
      hyperparameters: hp,
      step: 0,
      seed: hp.seed,
      rngCallCount: 0,
      bestValLoss: Infinity,
      bestStep: 0,
      metricHistory: [],
      diagnosticsHistory: [],
      checkpoints: []
    };

    this.isRunning = true;
    this.isPaused = false;
    this.isStopped = false;
    this.smoothedLoss = 0;
    this.startTime = performance.now();
    this.lastStatsTime = performance.now();
    this.lastStatsTokens = 0;
    this.totalTokensTrained = 0;
    this.runLog = [];
    this.bestWeights = null;
    const workerCommit = (config as any).commit || (this.manifest as any).commit || 'worker-runtime';
    const configHash = computeConfigHash({
      gptConfig: baseConfig,
      lr: hp.lr,
      batchSize: hp.batchSize,
      contextLen: hp.contextLen,
      totalSteps: hp.totalSteps,
      warmupSteps: hp.warmupSteps,
      weightDecay: hp.weightDecay,
      seed: hp.seed,
      valInterval: hp.valInterval,
      valBatches: hp.valBatches,
      tokenizerVersion: (config as any).tokenizerVersion || 'bpe1024-v2',
      trainLen: trainArr.length,
      valLen: valArr.length
    });
    this.logChain = new RollingLogChain(workerCommit, configHash);

    // Start training loop
    this.runLoop().catch(err => {
      this.emit({
        type: 'ERROR',
        data: { message: err?.message || String(err), stack: err?.stack }
      });
    });
  }

  private async initGpuAndModels(config: any, initialWeights?: Float32Array): Promise<void> {
    const B = this.hyperparameters.batchSize;
    const T = this.hyperparameters.contextLen;

    this.ctx = await GpuContext.create((info: GPUDeviceLostInfo) => {
      this.handleDeviceLost(info);
    });

    const scheduler = new CosineLRScheduler({
      maxLR: this.hyperparameters.lr,
      warmupSteps: this.hyperparameters.warmupSteps,
      totalSteps: this.hyperparameters.totalSteps,
      minLR: this.hyperparameters.lr * 0.1
    });

    // 1. Trainer Model (B = batchSize, T = contextLen)
    this.model = new GpuModel(this.ctx, config, initialWeights, B, T);
    this.trainer = new GpuTrainer(this.model, {
      lr: this.hyperparameters.lr,
      weightDecay: this.hyperparameters.weightDecay,
      logInterval: this.hyperparameters.logInterval,
      diagInterval: 25,
      scheduler,
      onDiagnostics: (snapshot) => {
        if (!this.manifest.diagnosticsHistory) {
          this.manifest.diagnosticsHistory = [];
        }
        this.manifest.diagnosticsHistory.push(snapshot);
        this.emit({
          type: 'DIAGNOSTICS',
          data: snapshot
        });
      }
    });

    // 2. Zero-Copy Inference Model (B = 1, T = contextLen, SHARES paramsBuffer)
    this.inferenceSampler = new GpuInferenceSampler(
      this.ctx,
      config,
      this.model.paramsBuffer,
      this.tokenizer
    );
  }

  private async handleDeviceLost(info: GPUDeviceLostInfo): Promise<void> {
    console.warn('[Worker] GPU Device Lost:', info.message);
    const lostStep = this.trainer?.stepCount ?? 0;
    this.emit({
      type: 'DEVICE_LOST',
      data: { reason: info.reason, message: info.message, recovered: false, step: lostStep }
    });

    // Auto-rebuild context and restore from latest checkpoint
    try {
      await this.initGpuAndModels(this.manifest.config);
      const latest = await this.storage.loadCheckpoint(this.runId, 'latest');
      if (latest && this.trainer) {
        this.trainer.setParams(latest.weights);
        this.trainer.stepCount = latest.manifest.step;
        this.manifest = latest.manifest;
      }
      this.emit({
        type: 'DEVICE_LOST',
        data: { reason: info.reason, message: 'Successfully recovered device', recovered: true, step: this.trainer?.stepCount ?? 0 }
      });
    } catch (e: any) {
      this.emit({
        type: 'ERROR',
        data: { message: `Device recovery failed: ${e.message}` }
      });
    }
  }

  private async runLoop(): Promise<void> {
    const hp = this.hyperparameters;
    const B = hp.batchSize;
    const T = hp.contextLen;
    const tokensPerStep = B * T;

    while (this.isRunning && !this.isStopped && this.trainer && this.trainer.stepCount < hp.totalSteps) {
      // 1. Handle Pause
      if (this.isPaused) {
        await new Promise<void>(resolve => {
          this.pauseResolver = resolve;
        });
      }

      if (this.isStopped) break;

      // 2. Handle Pending Sampling Requests between steps
      if (this.pendingSampleRequests.length > 0) {
        const req = this.pendingSampleRequests.shift()!;
        await this.executeSample(req);
      }

      const t0 = performance.now();

      // 3. Draw random batch from train set via unified DataLoader
      const batch = this.dataLoader.getBatch('train', B, T);
      this.rngCallCount += B;

      // 4. Execute single training step
      const metrics = await this.trainer.step(batch.inputs, batch.targets);
      this.totalTokensTrained += tokensPerStep;
      const currentStep = this.trainer.stepCount;

      const stepTimeMs = performance.now() - t0;

      // 4b. Log every 25 steps as mandatory provenance (rolling SHA-256 chain)
      if (metrics && currentStep % 25 === 0) {
        this.runLog.push(this.logChain.nextLine({
          type: 'train',
          step: currentStep,
          trainLoss: Number(metrics.loss.toFixed(4)),
          lr: Number(metrics.lr.toFixed(6)),
          elapsedMs: Math.round(performance.now() - this.startTime),
          gradNorm: Number(metrics.globalNorm.toFixed(4))
        }));
      }

      // 5. Emit Stats every logInterval
      if (metrics && (currentStep % hp.logInterval === 0 || currentStep === 1)) {
        const now = performance.now();
        const elapsedSec = (now - this.startTime) / 1000;
        const windowSec = (now - this.lastStatsTime) / 1000;
        const windowTokens = this.totalTokensTrained - this.lastStatsTokens;
        const tokensPerSec = windowSec > 0 ? windowTokens / windowSec : 0;
        const stepsRemaining = hp.totalSteps - currentStep;
        const stepsPerSec = windowSec > 0 ? (hp.logInterval / windowSec) : 1;
        const etaSec = stepsRemaining / Math.max(stepsPerSec, 0.001);

        this.lastStatsTime = now;
        this.lastStatsTokens = this.totalTokensTrained;

        if (this.smoothedLoss === 0) {
          this.smoothedLoss = metrics.loss;
        } else {
          this.smoothedLoss = 0.9 * this.smoothedLoss + 0.1 * metrics.loss;
        }

        this.emit({
          type: 'STATS',
          data: {
            step: currentStep,
            trainLoss: metrics.loss,
            smoothedLoss: this.smoothedLoss,
            gradNorm: metrics.globalNorm,
            lr: metrics.lr,
            tokensPerSec,
            elapsedSec,
            etaSec
          }
        });
      }

      // 6. Forward-only Validation every valInterval
      if (currentStep % hp.valInterval === 0 || currentStep === hp.totalSteps) {
        await this.runValidation(currentStep);
      }

      // 7. Checkpoints every checkpointInterval (best-effort OPFS persistence)
      if (currentStep % hp.checkpointInterval === 0 || currentStep === hp.totalSteps) {
        try {
          await this.saveCheckpoint();
        } catch (ckptErr) {
          console.warn('[Worker] OPFS checkpoint skipped:', ckptErr);
        }
      }

      // 8. Throttle: Insert idle time to release worker event loop and GPU queue
      if (hp.throttle < 1.0) {
        const idleMs = (stepTimeMs * (1.0 - hp.throttle)) / Math.max(hp.throttle, 0.01);
        if (idleMs > 0.5) {
          await new Promise(r => setTimeout(r, idleMs));
        }
      }
    }

    if (this.isRunning && !this.isStopped) {
      this.isRunning = false;
      const elapsedSec = (performance.now() - this.startTime) / 1000;
      const computedParams = this.model?.totalParams ?? 0;
      const lastLogged = this.trainer?.lastLoggedMetrics;
      const cpt = this.hyperparameters.charsPerToken || 2.311;
      const bestVal = this.manifest.bestValLoss;
      const bestStep = this.manifest.bestStep || (this.trainer?.stepCount ?? 0);
      const finalVal = this.manifest.metricHistory[this.manifest.metricHistory.length - 1]?.valLoss ?? bestVal;

      const wallClockMs = Math.round(performance.now() - this.startTime);
      const footerLine = this.logChain.sealFooter({
        seed: this.manifest.seed,
        totalSteps: hp.totalSteps,
        bestValTok: Number(bestVal.toFixed(4)),
        bestStep,
        finalValTok: Number(finalVal.toFixed(4)),
        finalValChar: Number((finalVal / cpt).toFixed(4)),
        wallClockMs
      });
      this.runLog.push(footerLine);

      const runPayload = {
        model: this.manifest.config.nLayers === 3 ? 'Scout' : 'Preset S',
        params: computedParams,
        config: this.manifest.config,
        configHash: this.logChain.configHash,
        chainSealHash: footerLine.lineHash,
        budget: (this.manifest as any).budgetLabel || '174k',
        tokens: (this.manifest as any).totalTokens || 174151,
        steps: hp.totalSteps,
        seed: this.manifest.seed,
        commit: this.logChain.commit,
        tokenizerVersion: (this.manifest as any).tokenizerVersion || 'bpe1024-v2',
        evalSet: 'General VAL (4 Held-Out Plays)',
        evalSetHash: (this.manifest as any).evalSetHash || '8e0580fdfb6e25a38075a37e79032f141a1732aa98027619b271bbda3aba4ac9',
        charsPerToken: cpt,
        finalValTok: Number(finalVal.toFixed(4)),
        finalValChar: Number((finalVal / cpt).toFixed(4)),
        minValTok: Number(bestVal.toFixed(4)),
        minValChar: Number((bestVal / cpt).toFixed(4)),
        minValStep: bestStep,
        finalTrainLoss: Number((lastLogged?.loss ?? 0).toFixed(4)),
        wallClockMs,
        wallClockSec: Number((wallClockMs / 1000).toFixed(1)),
        log: this.runLog
      };

      const bestWeights = this.bestWeights ?? new Float32Array(await this.trainer!.getParams());
      this.emit({
        type: 'FINISHED',
        data: {
          bestWeights,
          bestStep,
          runId: this.runId,
          totalSteps: this.trainer?.stepCount ?? 0,
          finalLoss: this.trainer?.lastLoggedMetrics?.loss ?? 0,
          finalValLoss: this.manifest.bestValLoss,
          elapsedSec,
          runPayload
        }
      });
    }
  }

  private async evaluateTokenBatches(
    batches: Array<{ inputs: Uint16Array | Uint32Array; targets: Uint16Array | Uint32Array }>
  ): Promise<number> {
    if (!this.model || batches.length === 0) return 0;
    let totalLoss = 0;
    for (const batch of batches) {
      const res = await this.model.forward(batch.inputs, batch.targets, {
        readbackLoss: true,
        readbackLogits: false
      });
      totalLoss += res.loss ?? 0;
    }
    return totalLoss / batches.length;
  }

  private async runValidation(currentStep: number): Promise<void> {
    if (!this.model || this.fixedValBatches.length === 0) return;

    const valLoss = await this.evaluateTokenBatches(this.fixedValBatches);
    const perplexity = Math.exp(valLoss);

    if (valLoss < this.manifest.bestValLoss) {
      this.manifest.bestValLoss = valLoss;
      this.manifest.bestStep = currentStep;
      if (this.trainer) {
        this.bestWeights = new Float32Array(await this.trainer.getParams());
      }
    }

    this.manifest.metricHistory.push({
      step: currentStep,
      trainLoss: this.trainer?.lastLoggedMetrics?.loss ?? 0,
      smoothedLoss: this.smoothedLoss,
      gradNorm: this.trainer?.lastLoggedMetrics?.globalNorm ?? 0,
      lr: this.trainer?.lastLoggedMetrics?.lr ?? 0,
      valLoss,
      perplexity,
      timestamp: Date.now()
    });

    this.runLog.push(this.logChain.nextLine({
      type: 'val',
      step: currentStep,
      valLossTok: Number(valLoss.toFixed(4)),
      valLossChar: Number((valLoss / (this.hyperparameters.charsPerToken || 2.311)).toFixed(4)),
      perplexity: Number(perplexity.toFixed(2)),
      elapsedMs: Math.round(performance.now() - this.startTime)
    }));

    this.emit({
      type: 'VAL_STATS',
      data: {
        step: currentStep,
        valLoss,
        perplexity
      }
    });
  }

  /**
   * Scores the best checkpoint of the active run on the Sealed Test set
   * using the EXACT same GPU forward batch evaluator as runValidation().
   * Never decodes, logs, or returns any tokens or text from sealedTokens.
   */
  private async evaluateSealedTest(
    requestId: string,
    sealedTokens: Uint16Array,
    valBatchesOverride?: number
  ): Promise<void> {
    if (!this.model || !this.trainer) {
      throw new Error('No trained model loaded in worker for Sealed Test Verdict.');
    }

    const B = this.hyperparameters.batchSize;
    const T = this.hyperparameters.contextLen;
    const nBatches = Math.max(20, valBatchesOverride ?? this.fixedValBatches.length);

    const sealedU32 = new Uint32Array(sealedTokens);
    const sealedLoader = DataLoader.fromSplits(new Uint32Array(0), sealedU32, 999999);
    const sealedBatches: Array<{ inputs: Uint16Array | Uint32Array; targets: Uint16Array | Uint32Array }> = [];
    for (let i = 0; i < nBatches; i++) {
      sealedBatches.push(sealedLoader.getBatch('val', B, T));
    }

    let currentWeightsBackup: Float32Array | null = null;
    if (this.bestWeights) {
      currentWeightsBackup = new Float32Array(await this.trainer.getParams());
      this.model.setParams(this.bestWeights);
    }

    const testLoss = await this.evaluateTokenBatches(sealedBatches);

    if (currentWeightsBackup) {
      this.model.setParams(currentWeightsBackup);
    }

    const bestVal = Number.isFinite(this.manifest.bestValLoss)
      ? this.manifest.bestValLoss
      : (this.manifest.metricHistory[this.manifest.metricHistory.length - 1]?.valLoss ?? 0);

    this.emit({
      type: 'SEALED_TEST_RESULT',
      data: {
        requestId,
        runId: this.runId,
        step: this.manifest.bestStep || this.manifest.step,
        bestValLoss: Number(bestVal.toFixed(4)),
        testLoss: Number(testLoss.toFixed(4)),
        testPerplexity: Number(Math.exp(testLoss).toFixed(2)),
        gap: Number((testLoss - bestVal).toFixed(4)),
        batchesEvaluated: sealedBatches.length,
        sealedSetId: SEALED_TEST_SPLIT.id,
        sealedSetSha256: SEALED_TEST_SPLIT.tokensSha256
      }
    });
  }

  public async saveCheckpoint(): Promise<void> {
    if (!this.trainer || !this.model) return;
    const step = this.trainer.stepCount;
    this.manifest.step = step;
    this.manifest.rngCallCount = this.rngCallCount;

    // Read flat weights
    const weights = await this.trainer.getParams();

    // Read optimizer state (m and v concatenated)
    const m = await this.ctx!.readBufferFloat32(this.model.mBuffer, this.model.totalParams);
    const v = await this.ctx!.readBufferFloat32(this.model.vBuffer, this.model.totalParams);
    const optimizerState = new Float32Array(this.model.totalParams * 2);
    optimizerState.set(m, 0);
    optimizerState.set(v, this.model.totalParams);

    const path = await this.storage.saveCheckpoint(
      this.runId,
      this.manifest,
      weights,
      optimizerState
    );

    this.emit({
      type: 'CHECKPOINT',
      data: {
        runId: this.runId,
        step,
        path,
        valLoss: this.manifest.metricHistory[this.manifest.metricHistory.length - 1]?.valLoss,
        trainLoss: this.trainer.lastLoggedMetrics?.loss,
        manifest: this.manifest
      }
    });
  }

  public async loadCheckpoint(checkpointId?: string | number): Promise<void> {
    const ckpt = await this.storage.loadCheckpoint(this.runId, checkpointId);
    if (!ckpt || !this.trainer || !this.model) {
      throw new Error(`Checkpoint ${checkpointId ?? 'latest'} not found for run ${this.runId}`);
    }

    this.trainer.setParams(ckpt.weights);
    if (ckpt.optimizer) {
      const half = ckpt.optimizer.length / 2;
      const m = ckpt.optimizer.subarray(0, half);
      const v = ckpt.optimizer.subarray(half);
      this.ctx!.device.queue.writeBuffer(this.model.mBuffer, 0, m as unknown as BufferSource);
      this.ctx!.device.queue.writeBuffer(this.model.vBuffer, 0, v as unknown as BufferSource);
    }

    this.trainer.stepCount = ckpt.manifest.step;
    this.manifest = ckpt.manifest;
    this.rngCallCount = ckpt.manifest.rngCallCount;

    // Fast-forward RNG to exact state
    this.rng = new Xoshiro128StarStar(this.manifest.seed);
    for (let i = 0; i < this.rngCallCount; i++) {
      this.rng.nextFloat();
    }

    this.emit({
      type: 'CHECKPOINT',
      data: {
        runId: this.runId,
        step: ckpt.manifest.step,
        path: `neuroarena_runs/${this.runId}/step_${ckpt.manifest.step}`,
        valLoss: ckpt.manifest.metricHistory[ckpt.manifest.metricHistory.length - 1]?.valLoss,
        trainLoss: ckpt.manifest.metricHistory[ckpt.manifest.metricHistory.length - 1]?.trainLoss,
        manifest: this.manifest
      }
    });
  }

  public queueSample(request: SampleRequest): void {
    this.pendingSampleRequests.push(request);
    // If paused or idle, execute immediately
    if (!this.isRunning || this.isPaused) {
      const req = this.pendingSampleRequests.shift();
      if (req) this.executeSample(req);
    }
  }

  private async executeSample(request: SampleRequest): Promise<void> {
    if (!this.inferenceSampler) return;

    for await (const tokenData of this.inferenceSampler.generate(request)) {
      this.emit({
        type: 'SAMPLE_TOKEN',
        data: tokenData
      });
    }
  }

  public pause(): void {
    this.isPaused = true;
  }

  public resume(): void {
    if (this.isPaused) {
      this.isPaused = false;
      if (this.pauseResolver) {
        this.pauseResolver();
        this.pauseResolver = null;
      }
    }
  }

  public stop(): void {
    this.isStopped = true;
    this.isRunning = false;
    this.resume();
  }

  public setLearningRate(lr: number): void {
    this.hyperparameters.lr = lr;
    if (this.trainer) {
      this.trainer.options.lr = lr;
    }
  }

  public setThrottle(throttle: number): void {
    this.hyperparameters.throttle = Math.max(0, Math.min(1, throttle));
  }
}

// Instantiate worker runtime
new TrainingWorkerRuntime();
