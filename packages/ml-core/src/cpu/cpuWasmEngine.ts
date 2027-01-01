/**
 * Preallocated, Zero-Allocation-Hot-Loop TinyGPT CPU/WASM SIMD128 Engine (v2).
 *
 * - Runs the exact TinyGPT architecture (pre-LN transformer, causal multi-head attention,
 *   tanh-GELU, tied output head embeddings, cross-entropy, grad clipping, AdamW + cosine LR).
 * - 100% of hot loops execute in our compiled WASM SIMD128 kernels (`tinygpt_simd.wasm` /
 *   `tinygpt_simd_shared.wasm`): matmul, causal attention fwd/bwd, LayerNorm fwd/bwd,
 *   tanh-GELU fwd/bwd, fused softmax+cross-entropy, bias/residual/embed ops, grad reduction, AdamW.
 * - Supports both single-thread non-shared `WebAssembly.Memory` AND multi-thread shared
 *   `WebAssembly.Memory` (`SharedArrayBuffer`) with per-worker gradient buffers and zero
 *   weight copies across workers.
 * - Flat parameter layout matches `TinyGPT` and `GpuModel` 1:1 for cross-backend checkpoint compatibility.
 */

import { GPTConfig, ParamMeta } from '../types.js';
import { CosineLRScheduler } from '../optimizer.js';
import { Xoshiro128StarStar } from '../rng.js';
import {
  TINYGPT_SIMD_WASM_BYTES,
  TINYGPT_SIMD_SHARED_WASM_BYTES
} from './wasm/tinygptSimdBytes.js';

export interface WasmSimdExports {
  matmul_f32: (a: number, b: number, c: number, mStart: number, mEnd: number, K: number, N: number) => void;
  matmul_bt_f32: (
    a: number, b: number, c: number,
    mStart: number, mEnd: number, K: number, N: number,
    clearC: number, nStart: number, nEnd: number
  ) => void;
  matmul_add_at_f32: (
    a: number, b: number, c: number,
    mStart: number, mEnd: number, K: number, N: number,
    kStart: number, kEnd: number
  ) => void;
  add_bias_f32: (x: number, b: number, mStart: number, mEnd: number, D: number) => void;
  add_bias_bwd_f32: (dx: number, db: number, mStart: number, mEnd: number, D: number) => void;
  vec_add_f32: (a: number, b: number, out: number, start: number, end: number) => void;
  vec_acc_f32: (dst: number, src: number, start: number, end: number) => void;
  embed_fwd_f32: (inPtr: number, tokPtr: number, posPtr: number, outPtr: number, bStart: number, bEnd: number, T: number, D: number) => void;
  embed_bwd_f32: (inPtr: number, dxPtr: number, dTokPtr: number, dPosPtr: number, bStart: number, bEnd: number, T: number, D: number) => void;
  layernorm_fwd_f32: (x: number, g: number, b: number, out: number, mean: number, rstd: number, mStart: number, mEnd: number, D: number, eps: number) => void;
  layernorm_bwd_f32: (
    dy: number, x: number, g: number, mean: number, rstd: number,
    dx: number, dg: number, db: number, mStart: number, mEnd: number, D: number
  ) => void;
  gelu_fwd_f32: (x: number, out: number, start: number, end: number) => void;
  gelu_bwd_f32: (x: number, dOut: number, dX: number, start: number, end: number) => void;
  softmax_xent_f32: (logits: number, targets: number, dLogits: number, mStart: number, mEnd: number, V: number, invM: number) => number;
  attn_fwd_f32: (
    q: number, k: number, v: number, aw: number, out: number,
    H: number, T: number, D: number, headDim: number, scale: number,
    bStart: number, bEnd: number
  ) => void;
  attn_bwd_f32: (
    q: number, k: number, v: number, aw: number, dOut: number,
    dQ: number, dK: number, dV: number,
    H: number, T: number, D: number, headDim: number, scale: number,
    bStart: number, bEnd: number
  ) => void;
  grad_norm_sq_f32: (g: number, start: number, end: number) => number;
  adamw_step_f32: (
    p: number, g: number, m: number, v: number, decayMask: number,
    start: number, end: number, lr: number, b1: number, b2: number, eps: number,
    wd: number, clipScale: number, bc1: number, bc2: number
  ) => void;
}

interface LayerOffsets {
  ln1g: number; ln1b: number;
  Wq: number; bq: number; Wk: number; bk: number; Wv: number; bv: number; Wo: number; bo: number;
  ln2g: number; ln2b: number;
  W1: number; b1: number; W2: number; b2: number;
  input: number;
  ln1Out: number; ln1Mean: number; ln1Rstd: number;
  q: number; k: number; v: number;
  attnWeights: number; attnOut: number;
  projOut: number; mid: number;
  ln2Out: number; ln2Mean: number; ln2Rstd: number;
  fcOut: number; geluOut: number; fc2Out: number; blockOut: number;
}

export interface CpuWasmCreateOptions {
  seed?: number;
  lr?: number;
  minLR?: number;
  warmupSteps?: number;
  totalSteps?: number;
  weightDecay?: number;
  maxGradNorm?: number;
  weights?: Float32Array;
  shared?: boolean;
  numWorkers?: number;
  existingMemory?: WebAssembly.Memory;
}

/**
 * A copy of one generation stream's KV cache rows, taken with
 * snapshotKvCache and put back with restoreKvCache. It lets several
 * streams share one engine without decoding against each other's prompt.
 */
export interface KvCacheSnapshot {
  length: number;
  keys: Float32Array[];
  values: Float32Array[];
}

export class CpuWasmEngine {
  public readonly config: GPTConfig;
  public readonly B: number;
  public readonly T: number;
  public readonly M: number;
  public readonly totalParams: number;
  public readonly paramList: ParamMeta[] = [];
  public readonly memoryBytes: number;
  public readonly numWorkers: number;
  public readonly isShared: boolean;

  public memory!: WebAssembly.Memory;
  public f32!: Float32Array;
  public u32!: Uint32Array;
  public wasm!: WasmSimdExports;

  // Byte pointers in WASM linear memory
  public paramsPtr = 0;
  public gradsPtr = 0; // Worker 0 grad buffer; worker w uses workerGradsPtrs[w]
  public workerGradsPtrs: number[] = [];
  public adamMPtr = 0;
  public adamVPtr = 0;
  public decayMaskPtr = 0;
  public inputsPtr = 0;
  public targetsPtr = 0;

  private tokEmbOff = 0;
  private posEmbOff = 0;
  private lnfGOff = 0;
  private lnfBOff = 0;
  private layers: LayerOffsets[] = [];

  // Activation & scratch byte pointers
  private embPtr = 0;
  private finalLnOutPtr = 0;
  private finalMeanPtr = 0;
  private finalRstdPtr = 0;
  private logitsPtr = 0;
  private dLogitsPtr = 0;
  private dXPtr = 0;
  private dMidPtr = 0;
  private dQPtr = 0;
  private dKPtr = 0;
  private dVPtr = 0;
  private dAttnOutPtr = 0;
  private dFcOutPtr = 0;
  private dGeluOutPtr = 0;
  private dLnOutPtr = 0;

  // KV cache state for incremental decoding (batch row 0 only).
  // K and V rows [0, kvCacheLen) of every layer hold the prefilled context.
  private kvCacheLen = 0;

  // Optimizer state
  public stepCount = 0;
  private lr = 3e-3;
  private beta1 = 0.9;
  private beta2 = 0.95;
  private eps = 1e-8;
  private weightDecay = 0.1;
  private maxGradNorm = 1.0;
  private scheduler: CosineLRScheduler | null = null;

  private constructor(config: GPTConfig, B: number, T: number, numWorkers: number, isShared: boolean) {
    this.config = { ...config, contextLen: T };
    this.B = B;
    this.T = T;
    this.M = B * T;
    this.numWorkers = Math.max(1, numWorkers);
    this.isShared = isShared;

    const V = config.vocabSize;
    const D = config.dModel;
    const L = config.nLayers;
    const F = config.dFF;

    let off = 0;
    const reg = (name: string, shape: number[], decay: boolean): number => {
      const start = off;
      const size = shape.reduce((a, b) => a * b, 1);
      this.paramList.push({ name, offset: start, size, shape, decay });
      off += size;
      return start;
    };

    this.tokEmbOff = reg('tokEmb', [V, D], false);
    this.posEmbOff = reg('posEmb', [T, D], false);

    for (let l = 0; l < L; l++) {
      this.layers.push({
        ln1g: reg(`blocks.${l}.ln1.g`, [D], false),
        ln1b: reg(`blocks.${l}.ln1.b`, [D], false),
        Wq: reg(`blocks.${l}.Wq`, [D, D], true),
        bq: reg(`blocks.${l}.bq`, [D], false),
        Wk: reg(`blocks.${l}.Wk`, [D, D], true),
        bk: reg(`blocks.${l}.bk`, [D], false),
        Wv: reg(`blocks.${l}.Wv`, [D, D], true),
        bv: reg(`blocks.${l}.bv`, [D], false),
        Wo: reg(`blocks.${l}.Wo`, [D, D], true),
        bo: reg(`blocks.${l}.bo`, [D], false),
        ln2g: reg(`blocks.${l}.ln2.g`, [D], false),
        ln2b: reg(`blocks.${l}.ln2.b`, [D], false),
        W1: reg(`blocks.${l}.W1`, [D, F], true),
        b1: reg(`blocks.${l}.b1`, [F], false),
        W2: reg(`blocks.${l}.W2`, [F, D], true),
        b2: reg(`blocks.${l}.b2`, [D], false),
        input: 0, ln1Out: 0, ln1Mean: 0, ln1Rstd: 0,
        q: 0, k: 0, v: 0, attnWeights: 0, attnOut: 0, projOut: 0, mid: 0,
        ln2Out: 0, ln2Mean: 0, ln2Rstd: 0, fcOut: 0, geluOut: 0, fc2Out: 0, blockOut: 0
      });
    }

    this.lnfGOff = reg('lnf.g', [D], false);
    this.lnfBOff = reg('lnf.b', [D], false);
    this.totalParams = off;

    // Pre-calculate static linear memory layout (16-byte aligned for SIMD128)
    let byteCursor = 64;
    const alloc = (count32: number): number => {
      byteCursor = (byteCursor + 15) & ~15;
      const ptr = byteCursor;
      byteCursor += count32 * 4;
      return ptr;
    };

    const P = this.totalParams;
    const M = this.M;
    const H = config.nHeads;

    this.paramsPtr = alloc(P);
    this.workerGradsPtrs = [];
    for (let w = 0; w < this.numWorkers; w++) {
      this.workerGradsPtrs.push(alloc(P));
    }
    this.gradsPtr = this.workerGradsPtrs[0];
    this.adamMPtr = alloc(P);
    this.adamVPtr = alloc(P);
    this.decayMaskPtr = alloc(P);

    this.inputsPtr = alloc(M);
    this.targetsPtr = alloc(M);

    this.embPtr = alloc(M * D);
    for (let l = 0; l < L; l++) {
      const ly = this.layers[l];
      ly.input = alloc(M * D);
      ly.ln1Out = alloc(M * D);
      ly.ln1Mean = alloc(M);
      ly.ln1Rstd = alloc(M);
      ly.q = alloc(M * D);
      ly.k = alloc(M * D);
      ly.v = alloc(M * D);
      ly.attnWeights = alloc(B * H * T * T);
      ly.attnOut = alloc(M * D);
      ly.projOut = alloc(M * D);
      ly.mid = alloc(M * D);
      ly.ln2Out = alloc(M * D);
      ly.ln2Mean = alloc(M);
      ly.ln2Rstd = alloc(M);
      ly.fcOut = alloc(M * F);
      ly.geluOut = alloc(M * F);
      ly.fc2Out = alloc(M * D);
      ly.blockOut = alloc(M * D);
    }

    this.finalLnOutPtr = alloc(M * D);
    this.finalMeanPtr = alloc(M);
    this.finalRstdPtr = alloc(M);
    this.logitsPtr = alloc(M * V);
    this.dLogitsPtr = alloc(M * V);
    this.dXPtr = alloc(M * D);
    this.dMidPtr = alloc(M * D);
    this.dQPtr = alloc(M * D);
    this.dKPtr = alloc(M * D);
    this.dVPtr = alloc(M * D);
    this.dAttnOutPtr = alloc(M * D);
    this.dFcOutPtr = alloc(M * F);
    this.dGeluOutPtr = alloc(M * F);
    this.dLnOutPtr = alloc(M * D);

    const maxHeapBytes = 256 * 1024 * 1024;
    if (byteCursor > maxHeapBytes) {
      throw new Error(`CpuWasmEngine heap (${(byteCursor / 1048576).toFixed(1)} MB) exceeds 256 MB cap`);
    }
    this.memoryBytes = byteCursor;
  }

  public static async create(
    config: GPTConfig,
    B: number,
    T: number,
    options?: CpuWasmCreateOptions
  ): Promise<CpuWasmEngine> {
    const numWorkers = Math.max(1, options?.numWorkers ?? 1);
    const useShared = Boolean(options?.shared || options?.existingMemory);
    const eng = new CpuWasmEngine(config, B, T, numWorkers, useShared);

    if (options?.existingMemory) {
      eng.memory = options.existingMemory;
    } else {
      const pages = Math.max(2, Math.ceil(eng.memoryBytes / 65536) + 2);
      eng.memory = new WebAssembly.Memory({
        initial: pages,
        maximum: useShared ? 4096 : Math.min(4096, pages + 64),
        ...(useShared ? { shared: true } : {})
      });
    }

    eng.f32 = new Float32Array(eng.memory.buffer);
    eng.u32 = new Uint32Array(eng.memory.buffer);

    const wasmBytes = useShared ? TINYGPT_SIMD_SHARED_WASM_BYTES : TINYGPT_SIMD_WASM_BYTES;
    const { instance } = await WebAssembly.instantiate(wasmBytes as unknown as BufferSource, {
      env: { memory: eng.memory }
    });
    eng.wasm = instance.exports as unknown as WasmSimdExports;

    // Only initialize memory contents if we own the memory (not attaching a pool worker)
    if (!options?.existingMemory) {
      const dmOff = eng.decayMaskPtr >>> 2;
      eng.f32.fill(0, dmOff, dmOff + eng.totalParams);
      for (const meta of eng.paramList) {
        if (meta.decay) eng.f32.fill(1.0, dmOff + meta.offset, dmOff + meta.offset + meta.size);
      }

      if (options?.weights) {
        eng.setWeights(options.weights);
      } else {
        eng.initWeights(options?.seed ?? 42);
      }
    }

    eng.lr = options?.lr ?? 3e-3;
    eng.weightDecay = options?.weightDecay ?? 0.1;
    eng.maxGradNorm = options?.maxGradNorm ?? 1.0;
    if (options?.totalSteps && options.totalSteps > 0) {
      eng.scheduler = new CosineLRScheduler({
        maxLR: eng.lr,
        minLR: options.minLR ?? eng.lr * 0.1,
        warmupSteps: options.warmupSteps ?? 50,
        totalSteps: options.totalSteps
      });
    }

    return eng;
  }

  private pPtr(paramOff: number): number {
    return this.paramsPtr + (paramOff << 2);
  }

  private gPtr(paramOff: number, workerId = 0): number {
    return this.workerGradsPtrs[workerId] + (paramOff << 2);
  }

  public initWeights(seed = 42): void {
    this.kvCacheLen = 0;
    const rng = new Xoshiro128StarStar(seed);
    const f32 = this.f32;
    const pBase = this.paramsPtr >>> 2;
    const resScale = 1.0 / Math.sqrt(2 * Math.max(1, this.config.nLayers));

    for (const meta of this.paramList) {
      const start = pBase + meta.offset;
      if (meta.name.endsWith('.g')) {
        f32.fill(1.0, start, start + meta.size);
      } else if (meta.name.endsWith('.b') || meta.name.includes('.b')) {
        f32.fill(0.0, start, start + meta.size);
      } else {
        let std = 0.02;
        if (meta.name.endsWith('.Wo') || meta.name.endsWith('.W2')) {
          std = 0.02 * resScale;
        }
        for (let i = 0; i < meta.size; i++) {
          f32[start + i] = rng.nextNormal(0, std);
        }
      }
    }
    this.resetOptimizerState();
  }

  public resetOptimizerState(): void {
    this.stepCount = 0;
    this.f32.fill(0, this.adamMPtr >>> 2, (this.adamMPtr >>> 2) + this.totalParams);
    this.f32.fill(0, this.adamVPtr >>> 2, (this.adamVPtr >>> 2) + this.totalParams);
  }

  public getWeights(): Float32Array {
    const pBase = this.paramsPtr >>> 2;
    return new Float32Array(this.f32.subarray(pBase, pBase + this.totalParams));
  }

  public setWeights(weights: Float32Array | Float64Array): void {
    if (weights.length !== this.totalParams) {
      throw new Error(`Weight length mismatch: got ${weights.length}, expected ${this.totalParams}`);
    }
    this.kvCacheLen = 0;
    this.f32.set(weights, this.paramsPtr >>> 2);
  }

  public getGradsCopy(workerId = 0): Float32Array {
    const gBase = this.workerGradsPtrs[workerId] >>> 2;
    return new Float32Array(this.f32.subarray(gBase, gBase + this.totalParams));
  }

  public setGrads(grads: Float32Array, workerId = 0): void {
    this.f32.set(grads, this.workerGradsPtrs[workerId] >>> 2);
  }

  public getLogitsCopy(activeM = this.M): Float32Array {
    const lBase = this.logitsPtr >>> 2;
    return new Float32Array(this.f32.subarray(lBase, lBase + activeM * this.config.vocabSize));
  }

  public loadBatch(inputs: Uint32Array | Uint16Array, targets?: Uint32Array | Uint16Array): void {
    const inOff = this.inputsPtr >>> 2;
    for (let i = 0; i < inputs.length; i++) this.u32[inOff + i] = inputs[i];
    if (targets) {
      const tgtOff = this.targetsPtr >>> 2;
      for (let i = 0; i < targets.length; i++) this.u32[tgtOff + i] = targets[i];
    }
  }

  /**
   * Forward pass for batch slice [bStart, bEnd).
   * Writes activations only to rows [bStart*T, bEnd*T) — safe for parallel SAB workers.
   * Returns sum of -ln(p_tgt) over the slice (caller sums across workers & divides by activeB*activeT).
   */
  public forwardSlice(
    bStart: number,
    bEnd: number,
    activeB: number,
    activeT: number,
    computeLoss: boolean,
    lastLogitsOnly = false
  ): number {
    if (lastLogitsOnly && computeLoss) {
      throw new Error('lastLogitsOnly cannot be combined with computeLoss');
    }
    if (bStart >= bEnd) return 0;
    this.kvCacheLen = 0;
    const V = this.config.vocabSize;
    const D = this.config.dModel;
    const L = this.config.nLayers;
    const H = this.config.nHeads;
    const F = this.config.dFF;
    const headDim = D / H;
    const scale = 1.0 / Math.sqrt(headDim);
    const mStart = bStart * activeT;
    const mEnd = bEnd * activeT;
    const totalM = activeB * activeT;

    // 1. Embeddings (SIMD128)
    this.wasm.embed_fwd_f32(this.inputsPtr, this.pPtr(this.tokEmbOff), this.pPtr(this.posEmbOff), this.embPtr, bStart, bEnd, activeT, D);

    // 2. Transformer blocks
    let curPtr = this.embPtr;
    for (let l = 0; l < L; l++) {
      const ly = this.layers[l];
      const inOff = (ly.input >>> 2) + mStart * D;
      const srcOff = (curPtr >>> 2) + mStart * D;
      this.f32.copyWithin(inOff, srcOff, srcOff + (mEnd - mStart) * D);

      // LN1
      this.wasm.layernorm_fwd_f32(ly.input, this.pPtr(ly.ln1g), this.pPtr(ly.ln1b), ly.ln1Out, ly.ln1Mean, ly.ln1Rstd, mStart, mEnd, D, 1e-5);

      // Q, K, V projections + bias
      this.wasm.matmul_f32(ly.ln1Out, this.pPtr(ly.Wq), ly.q, mStart, mEnd, D, D);
      this.wasm.add_bias_f32(ly.q, this.pPtr(ly.bq), mStart, mEnd, D);
      this.wasm.matmul_f32(ly.ln1Out, this.pPtr(ly.Wk), ly.k, mStart, mEnd, D, D);
      this.wasm.add_bias_f32(ly.k, this.pPtr(ly.bk), mStart, mEnd, D);
      this.wasm.matmul_f32(ly.ln1Out, this.pPtr(ly.Wv), ly.v, mStart, mEnd, D, D);
      this.wasm.add_bias_f32(ly.v, this.pPtr(ly.bv), mStart, mEnd, D);

      // Causal Multi-Head Self-Attention (WASM SIMD128)
      this.wasm.attn_fwd_f32(ly.q, ly.k, ly.v, ly.attnWeights, ly.attnOut, H, activeT, D, headDim, scale, bStart, bEnd);

      // Output projection + bias + residual 1
      this.wasm.matmul_f32(ly.attnOut, this.pPtr(ly.Wo), ly.projOut, mStart, mEnd, D, D);
      this.wasm.add_bias_f32(ly.projOut, this.pPtr(ly.bo), mStart, mEnd, D);
      this.wasm.vec_add_f32(ly.input, ly.projOut, ly.mid, mStart * D, mEnd * D);

      // LN2
      this.wasm.layernorm_fwd_f32(ly.mid, this.pPtr(ly.ln2g), this.pPtr(ly.ln2b), ly.ln2Out, ly.ln2Mean, ly.ln2Rstd, mStart, mEnd, D, 1e-5);

      // MLP FC1 -> tanh-GELU -> FC2 + residual 2
      this.wasm.matmul_f32(ly.ln2Out, this.pPtr(ly.W1), ly.fcOut, mStart, mEnd, D, F);
      this.wasm.add_bias_f32(ly.fcOut, this.pPtr(ly.b1), mStart, mEnd, F);
      this.wasm.gelu_fwd_f32(ly.fcOut, ly.geluOut, mStart * F, mEnd * F);
      this.wasm.matmul_f32(ly.geluOut, this.pPtr(ly.W2), ly.fc2Out, mStart, mEnd, F, D);
      this.wasm.add_bias_f32(ly.fc2Out, this.pPtr(ly.b2), mStart, mEnd, D);
      this.wasm.vec_add_f32(ly.mid, ly.fc2Out, ly.blockOut, mStart * D, mEnd * D);

      curPtr = ly.blockOut;
    }

    // 3. Final LN + Tied Output Head (logits = finalLnOut @ tokEmb^T)
    this.wasm.layernorm_fwd_f32(curPtr, this.pPtr(this.lnfGOff), this.pPtr(this.lnfBOff), this.finalLnOutPtr, this.finalMeanPtr, this.finalRstdPtr, mStart, mEnd, D, 1e-5);
    this.wasm.matmul_bt_f32(this.finalLnOutPtr, this.pPtr(this.tokEmbOff), this.logitsPtr, lastLogitsOnly ? mEnd - 1 : mStart, mEnd, D, V, 1, 0, V);

    if (!computeLoss) return 0;

    // 4. Fused Softmax + Cross-Entropy Loss & dLogits (WASM SIMD128)
    return this.wasm.softmax_xent_f32(this.logitsPtr, this.targetsPtr, this.dLogitsPtr, mStart, mEnd, V, 1.0 / totalM);
  }

  /**
   * Tile-parallel vocab projection forward for when activeB < numWorkers:
   * each worker computes logits[:, vStart..vEnd).
   */
  public vocabHeadFwdTile(mStart: number, mEnd: number, vStart: number, vEnd: number): void {
    this.wasm.matmul_bt_f32(
      this.finalLnOutPtr, this.pPtr(this.tokEmbOff), this.logitsPtr,
      mStart, mEnd, this.config.dModel, this.config.vocabSize, 1, vStart, vEnd
    );
  }

  /**
   * Analytical backward pass for batch slice [bStart, bEnd) writing parameter gradients
   * into `workerGradsPtrs[workerId]` (zero contention across parallel SAB workers!).
   */
  public backwardSlice(
    workerId: number,
    bStart: number,
    bEnd: number,
    activeT: number,
    accumulate = false
  ): void {
    const gBase = this.workerGradsPtrs[workerId] >>> 2;
    if (!accumulate) {
      this.f32.fill(0, gBase, gBase + this.totalParams);
    }
    if (bStart >= bEnd) return;

    const V = this.config.vocabSize;
    const D = this.config.dModel;
    const L = this.config.nLayers;
    const H = this.config.nHeads;
    const F = this.config.dFF;
    const headDim = D / H;
    const scale = 1.0 / Math.sqrt(headDim);
    const mStart = bStart * activeT;
    const mEnd = bEnd * activeT;

    // 1. Tied Output Head backward
    this.wasm.matmul_f32(this.dLogitsPtr, this.pPtr(this.tokEmbOff), this.dLnOutPtr, mStart, mEnd, V, D);
    this.wasm.matmul_add_at_f32(this.dLogitsPtr, this.finalLnOutPtr, this.gPtr(this.tokEmbOff, workerId), mStart, mEnd, V, D, 0, V);

    // 2. Final LayerNorm backward -> dXPtr[mStart*D..mEnd*D)
    const dXOff = this.dXPtr >>> 2;
    this.f32.fill(0, dXOff + mStart * D, dXOff + mEnd * D);
    const lastBlockPtr = L > 0 ? this.layers[L - 1].blockOut : this.embPtr;
    this.wasm.layernorm_bwd_f32(
      this.dLnOutPtr, lastBlockPtr, this.pPtr(this.lnfGOff),
      this.finalMeanPtr, this.finalRstdPtr,
      this.dXPtr, this.gPtr(this.lnfGOff, workerId), this.gPtr(this.lnfBOff, workerId),
      mStart, mEnd, D
    );

    // 3. Reverse Transformer Blocks
    for (let l = L - 1; l >= 0; l--) {
      const ly = this.layers[l];
      const dMidOff = this.dMidPtr >>> 2;
      this.f32.copyWithin(dMidOff + mStart * D, dXOff + mStart * D, dXOff + mEnd * D);

      // FC2 backward
      this.wasm.add_bias_bwd_f32(this.dXPtr, this.gPtr(ly.b2, workerId), mStart, mEnd, D);
      this.wasm.matmul_bt_f32(this.dXPtr, this.pPtr(ly.W2), this.dGeluOutPtr, mStart, mEnd, D, F, 1, 0, F);
      this.wasm.matmul_add_at_f32(ly.geluOut, this.dXPtr, this.gPtr(ly.W2, workerId), mStart, mEnd, F, D, 0, F);

      // tanh-GELU backward (WASM)
      this.wasm.gelu_bwd_f32(ly.fcOut, this.dGeluOutPtr, this.dFcOutPtr, mStart * F, mEnd * F);

      // FC1 backward
      this.wasm.add_bias_bwd_f32(this.dFcOutPtr, this.gPtr(ly.b1, workerId), mStart, mEnd, F);
      this.wasm.matmul_bt_f32(this.dFcOutPtr, this.pPtr(ly.W1), this.dLnOutPtr, mStart, mEnd, F, D, 1, 0, D);
      this.wasm.matmul_add_at_f32(ly.ln2Out, this.dFcOutPtr, this.gPtr(ly.W1, workerId), mStart, mEnd, D, F, 0, D);

      // LN2 backward -> accumulates into dMidPtr
      this.wasm.layernorm_bwd_f32(
        this.dLnOutPtr, ly.mid, this.pPtr(ly.ln2g),
        ly.ln2Mean, ly.ln2Rstd,
        this.dMidPtr, this.gPtr(ly.ln2g, workerId), this.gPtr(ly.ln2b, workerId),
        mStart, mEnd, D
      );

      // Residual 1: dX starts as dMid
      this.f32.copyWithin(dXOff + mStart * D, dMidOff + mStart * D, dMidOff + mEnd * D);

      // Wo backward
      this.wasm.add_bias_bwd_f32(this.dMidPtr, this.gPtr(ly.bo, workerId), mStart, mEnd, D);
      this.wasm.matmul_bt_f32(this.dMidPtr, this.pPtr(ly.Wo), this.dAttnOutPtr, mStart, mEnd, D, D, 1, 0, D);
      this.wasm.matmul_add_at_f32(ly.attnOut, this.dMidPtr, this.gPtr(ly.Wo, workerId), mStart, mEnd, D, D, 0, D);

      // Causal Attention backward (WASM SIMD128)
      this.wasm.attn_bwd_f32(
        ly.q, ly.k, ly.v, ly.attnWeights, this.dAttnOutPtr,
        this.dQPtr, this.dKPtr, this.dVPtr,
        H, activeT, D, headDim, scale, bStart, bEnd
      );

      // Q, K, V projections backward
      this.wasm.add_bias_bwd_f32(this.dQPtr, this.gPtr(ly.bq, workerId), mStart, mEnd, D);
      this.wasm.add_bias_bwd_f32(this.dKPtr, this.gPtr(ly.bk, workerId), mStart, mEnd, D);
      this.wasm.add_bias_bwd_f32(this.dVPtr, this.gPtr(ly.bv, workerId), mStart, mEnd, D);

      this.wasm.matmul_bt_f32(this.dQPtr, this.pPtr(ly.Wq), this.dLnOutPtr, mStart, mEnd, D, D, 1, 0, D);
      this.wasm.matmul_bt_f32(this.dKPtr, this.pPtr(ly.Wk), this.dLnOutPtr, mStart, mEnd, D, D, 0, 0, D);
      this.wasm.matmul_bt_f32(this.dVPtr, this.pPtr(ly.Wv), this.dLnOutPtr, mStart, mEnd, D, D, 0, 0, D);

      this.wasm.matmul_add_at_f32(ly.ln1Out, this.dQPtr, this.gPtr(ly.Wq, workerId), mStart, mEnd, D, D, 0, D);
      this.wasm.matmul_add_at_f32(ly.ln1Out, this.dKPtr, this.gPtr(ly.Wk, workerId), mStart, mEnd, D, D, 0, D);
      this.wasm.matmul_add_at_f32(ly.ln1Out, this.dVPtr, this.gPtr(ly.Wv, workerId), mStart, mEnd, D, D, 0, D);

      // LN1 backward -> accumulates into dXPtr
      this.wasm.layernorm_bwd_f32(
        this.dLnOutPtr, ly.input, this.pPtr(ly.ln1g),
        ly.ln1Mean, ly.ln1Rstd,
        this.dXPtr, this.gPtr(ly.ln1g, workerId), this.gPtr(ly.ln1b, workerId),
        mStart, mEnd, D
      );
    }

    // 4. Embedding scatter backward (WASM SIMD128)
    this.wasm.embed_bwd_f32(
      this.inputsPtr, this.dXPtr,
      this.gPtr(this.tokEmbOff, workerId), this.gPtr(this.posEmbOff, workerId),
      bStart, bEnd, activeT, D
    );
  }

  /**
   * Parallel SIMD128 gradient reduction on parameter slice [pStart, pEnd):
   * accumulates workers 1..numWorkers-1 into worker 0's grad buffer.
   */
  public reduceGradsSlice(pStart: number, pEnd: number): void {
    const dst = this.workerGradsPtrs[0];
    for (let w = 1; w < this.numWorkers; w++) {
      this.wasm.vec_acc_f32(dst, this.workerGradsPtrs[w], pStart, pEnd);
    }
  }

  public gradNormSqSlice(pStart: number, pEnd: number): number {
    return this.wasm.grad_norm_sq_f32(this.gradsPtr, pStart, pEnd);
  }

  public getCurrentStepHyperparams(nextStep: number): { lr: number; bc1: number; bc2: number } {
    const lr = this.scheduler ? this.scheduler.getLR(nextStep) : this.lr;
    const bc1 = 1.0 - Math.pow(this.beta1, nextStep);
    const bc2 = 1.0 - Math.pow(this.beta2, nextStep);
    return { lr, bc1, bc2 };
  }

  public adamwSlice(pStart: number, pEnd: number, lr: number, clipScale: number, bc1: number, bc2: number): void {
    this.kvCacheLen = 0;
    this.wasm.adamw_step_f32(
      this.paramsPtr, this.gradsPtr, this.adamMPtr, this.adamVPtr, this.decayMaskPtr,
      pStart, pEnd, lr, this.beta1, this.beta2, this.eps, this.weightDecay, clipScale, bc1, bc2
    );
  }

  public getMaxGradNorm(): number {
    return this.maxGradNorm;
  }

  // ---- Convenience single-thread API (kept 100% compatible with callers & parity check) ----

  public forward(
    inputs: Uint32Array | Uint16Array,
    targets?: Uint32Array | Uint16Array,
    activeB = this.B,
    activeT = this.T
  ): number {
    this.loadBatch(inputs, targets);
    const sumLoss = this.forwardSlice(0, activeB, activeB, activeT, Boolean(targets));
    return targets ? sumLoss / (activeB * activeT) : 0;
  }

  public backward(
    inputs: Uint32Array | Uint16Array,
    activeB = this.B,
    activeT = this.T,
    accumulate = false
  ): void {
    this.loadBatch(inputs);
    this.backwardSlice(0, 0, activeB, activeT, accumulate);
  }

  public trainStep(
    inputs: Uint32Array | Uint16Array,
    targets: Uint32Array | Uint16Array
  ): { loss: number; gradNorm: number; lr: number; step: number } {
    const loss = this.forward(inputs, targets, this.B, this.T);
    this.backwardSlice(0, 0, this.B, this.T, false);
    return this.applyOptimizerStep(loss);
  }

  public applyOptimizerStep(loss: number): { loss: number; gradNorm: number; lr: number; step: number } {
    this.stepCount += 1;
    const normSq = this.gradNormSqSlice(0, this.totalParams);
    const gradNorm = Math.sqrt(normSq);
    const clipScale = gradNorm > this.maxGradNorm ? this.maxGradNorm / (gradNorm + 1e-6) : 1.0;
    const { lr, bc1, bc2 } = this.getCurrentStepHyperparams(this.stepCount);
    this.adamwSlice(0, this.totalParams, lr, clipScale, bc1, bc2);
    return { loss, gradNorm, lr, step: this.stepCount };
  }

  /**
   * Computes next-token logits for a prompt sequence (len <= T).
   */
  public generateNext(tokens: Uint32Array | Uint16Array | number[]): Float32Array {
    const seqLen = Math.min(tokens.length, this.T);
    const inOff = this.inputsPtr >>> 2;
    for (let i = 0; i < seqLen; i++) this.u32[inOff + i] = tokens[tokens.length - seqLen + i];
    this.forwardSlice(0, 1, 1, seqLen, false);
    const V = this.config.vocabSize;
    const lastRowOff = (this.logitsPtr >>> 2) + (seqLen - 1) * V;
    return new Float32Array(this.f32.subarray(lastRowOff, lastRowOff + V));
  }

  /** Number of context positions currently held in the KV cache. */
  public get kvCacheLength(): number {
    return this.kvCacheLen;
  }

  /** Drops the KV cache. The next cached step must start with prefillCached. */
  public resetKvCache(): void {
    this.kvCacheLen = 0;
  }

  /**
   * Copies the cached K and V rows out of the engine. The engine keeps a
   * single cache, so a caller running several generation streams on one
   * engine saves its own rows before yielding and restores them before
   * the next decodeCached step.
   */
  public snapshotKvCache(): KvCacheSnapshot {
    const D = this.config.dModel;
    const rows = this.kvCacheLen * D;
    return {
      length: this.kvCacheLen,
      keys: this.layers.map((ly) => new Float32Array(this.f32.subarray(ly.k >>> 2, (ly.k >>> 2) + rows))),
      values: this.layers.map((ly) => new Float32Array(this.f32.subarray(ly.v >>> 2, (ly.v >>> 2) + rows)))
    };
  }

  /** Puts a snapshot taken with snapshotKvCache back into the engine. */
  public restoreKvCache(snapshot: KvCacheSnapshot): void {
    const D = this.config.dModel;
    if (
      snapshot.length < 0 || snapshot.length > this.T ||
      snapshot.keys.length !== this.layers.length ||
      snapshot.values.length !== this.layers.length ||
      snapshot.keys.some((rows) => rows.length !== snapshot.length * D) ||
      snapshot.values.some((rows) => rows.length !== snapshot.length * D)
    ) {
      throw new Error('KV cache snapshot does not match this engine');
    }
    for (let l = 0; l < this.layers.length; l++) {
      this.f32.set(snapshot.keys[l], this.layers[l].k >>> 2);
      this.f32.set(snapshot.values[l], this.layers[l].v >>> 2);
    }
    this.kvCacheLen = snapshot.length;
  }

  /**
   * Prefills the KV cache with a prompt window (the last T tokens when longer)
   * and returns next-token logits, matching generateNext for the same window.
   * The K and V rows written by the full forward pass stay in place, so later
   * decodeCached steps only compute the single new position.
   */
  public prefillCached(tokens: Uint32Array | Uint16Array | number[]): Float32Array {
    if (this.B !== 1) throw new Error('Cached decoding needs a batch size of 1');
    if (tokens.length === 0) throw new Error('Cached decoding needs at least one token');
    const seqLen = Math.min(tokens.length, this.T);
    const inOff = this.inputsPtr >>> 2;
    for (let i = 0; i < seqLen; i++) this.u32[inOff + i] = tokens[tokens.length - seqLen + i];
    this.forwardSlice(0, 1, 1, seqLen, false, true);
    this.kvCacheLen = seqLen;
    const V = this.config.vocabSize;
    const lastRowOff = (this.logitsPtr >>> 2) + (seqLen - 1) * V;
    return new Float32Array(this.f32.subarray(lastRowOff, lastRowOff + V));
  }

  /**
   * Appends one token to the KV cache and returns next-token logits.
   * Only the new position runs through the blocks, reusing cached K and V rows
   * for every earlier position. Throws when the cache already holds T
   * positions, where the caller should prefill again with a shifted window so
   * positional embeddings match generateNext on that window.
   */
  public decodeCached(token: number): Float32Array {
    if (this.B !== 1) throw new Error('Cached decoding needs a batch size of 1');
    if (this.kvCacheLen === 0) throw new Error('Call prefillCached before decodeCached');
    if (this.kvCacheLen >= this.T) throw new Error('KV cache is full, prefill a shifted window');
    const V = this.config.vocabSize;
    const D = this.config.dModel;
    const L = this.config.nLayers;
    const H = this.config.nHeads;
    const F = this.config.dFF;
    const headDim = D / H;
    const scale = 1.0 / Math.sqrt(headDim);
    const pos = this.kvCacheLen;
    const f32 = this.f32;
    const pBase = this.paramsPtr >>> 2;

    // Embedding for the single new position
    const embOff = (this.embPtr >>> 2) + pos * D;
    const tokOff = pBase + this.tokEmbOff + token * D;
    const posOff = pBase + this.posEmbOff + pos * D;
    for (let d = 0; d < D; d++) f32[embOff + d] = f32[tokOff + d] + f32[posOff + d];
    this.u32[(this.inputsPtr >>> 2) + pos] = token;

    let curPtr = this.embPtr;
    for (let l = 0; l < L; l++) {
      const ly = this.layers[l];
      const inOff = (ly.input >>> 2) + pos * D;
      const srcOff = (curPtr >>> 2) + pos * D;
      f32.copyWithin(inOff, srcOff, srcOff + D);

      this.wasm.layernorm_fwd_f32(ly.input, this.pPtr(ly.ln1g), this.pPtr(ly.ln1b), ly.ln1Out, ly.ln1Mean, ly.ln1Rstd, pos, pos + 1, D, 1e-5);
      this.wasm.matmul_f32(ly.ln1Out, this.pPtr(ly.Wq), ly.q, pos, pos + 1, D, D);
      this.wasm.add_bias_f32(ly.q, this.pPtr(ly.bq), pos, pos + 1, D);
      this.wasm.matmul_f32(ly.ln1Out, this.pPtr(ly.Wk), ly.k, pos, pos + 1, D, D);
      this.wasm.add_bias_f32(ly.k, this.pPtr(ly.bk), pos, pos + 1, D);
      this.wasm.matmul_f32(ly.ln1Out, this.pPtr(ly.Wv), ly.v, pos, pos + 1, D, D);
      this.wasm.add_bias_f32(ly.v, this.pPtr(ly.bv), pos, pos + 1, D);

      // Single query attention over cached K and V rows [0, pos]
      const qOff = (ly.q >>> 2) + pos * D;
      const kOff = ly.k >>> 2;
      const vOff = ly.v >>> 2;
      const outOff = (ly.attnOut >>> 2) + pos * D;
      const awOff = ly.attnWeights >>> 2;
      f32.fill(0, outOff, outOff + D);
      for (let h = 0; h < H; h++) {
        const hOff = h * headDim;
        let maxScore = -Infinity;
        const scoresOff = awOff + h * this.T * this.T + pos * this.T;
        for (let s = 0; s <= pos; s++) {
          let dot = 0;
          const kRow = kOff + s * D + hOff;
          for (let d = 0; d < headDim; d++) dot += f32[qOff + hOff + d] * f32[kRow + d];
          const score = dot * scale;
          f32[scoresOff + s] = score;
          if (score > maxScore) maxScore = score;
        }
        let sumExp = 0;
        for (let s = 0; s <= pos; s++) {
          const w = Math.exp(f32[scoresOff + s] - maxScore);
          f32[scoresOff + s] = w;
          sumExp += w;
        }
        const invSum = 1.0 / sumExp;
        for (let s = 0; s <= pos; s++) {
          const w = f32[scoresOff + s] * invSum;
          f32[scoresOff + s] = w;
          const vRow = vOff + s * D + hOff;
          for (let d = 0; d < headDim; d++) f32[outOff + hOff + d] += w * f32[vRow + d];
        }
      }

      this.wasm.matmul_f32(ly.attnOut, this.pPtr(ly.Wo), ly.projOut, pos, pos + 1, D, D);
      this.wasm.add_bias_f32(ly.projOut, this.pPtr(ly.bo), pos, pos + 1, D);
      this.wasm.vec_add_f32(ly.input, ly.projOut, ly.mid, pos * D, (pos + 1) * D);
      this.wasm.layernorm_fwd_f32(ly.mid, this.pPtr(ly.ln2g), this.pPtr(ly.ln2b), ly.ln2Out, ly.ln2Mean, ly.ln2Rstd, pos, pos + 1, D, 1e-5);
      this.wasm.matmul_f32(ly.ln2Out, this.pPtr(ly.W1), ly.fcOut, pos, pos + 1, D, F);
      this.wasm.add_bias_f32(ly.fcOut, this.pPtr(ly.b1), pos, pos + 1, F);
      this.wasm.gelu_fwd_f32(ly.fcOut, ly.geluOut, pos * F, (pos + 1) * F);
      this.wasm.matmul_f32(ly.geluOut, this.pPtr(ly.W2), ly.fc2Out, pos, pos + 1, F, D);
      this.wasm.add_bias_f32(ly.fc2Out, this.pPtr(ly.b2), pos, pos + 1, D);
      this.wasm.vec_add_f32(ly.mid, ly.fc2Out, ly.blockOut, pos * D, (pos + 1) * D);
      curPtr = ly.blockOut;
    }

    this.wasm.layernorm_fwd_f32(curPtr, this.pPtr(this.lnfGOff), this.pPtr(this.lnfBOff), this.finalLnOutPtr, this.finalMeanPtr, this.finalRstdPtr, pos, pos + 1, D, 1e-5);
    this.wasm.matmul_bt_f32(this.finalLnOutPtr, this.pPtr(this.tokEmbOff), this.logitsPtr, pos, pos + 1, D, V, 1, 0, V);
    this.kvCacheLen = pos + 1;
    const rowOff = (this.logitsPtr >>> 2) + pos * V;
    return new Float32Array(f32.subarray(rowOff, rowOff + V));
  }
}
