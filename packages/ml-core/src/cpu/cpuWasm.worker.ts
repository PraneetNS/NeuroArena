/**
 * Dedicated Web Worker for CpuWasmTrainer (WASM SIMD128 + SAB Atomics Barriers).
 *
 * - Role 'single': standalone 1-thread worker on non-shared WebAssembly.Memory.
 * - Role 'master' (workerId = 0): owns shared WebAssembly.Memory + ctrlSab, drives
 *   Workers 1..N-1 via Atomics.wait/notify barriers with ZERO postMessage inside the step loop.
 * - Role 'pool' (workerId = 1..N-1): attaches to shared WebAssembly.Memory + ctrlSab and
 *   runs a synchronous Atomics barrier loop (fwd+bwd -> parallel grad reduction -> parallel AdamW).
 */

import { CpuWasmEngine } from './cpuWasmEngine.js';
import { GPTConfig } from '../types.js';

// Shared Int32Array control block indices (in first 64 bytes of ctrlSab)
const CTRL_EPOCH = 0;
const CTRL_CMD = 1;       // 1 = STEP, 2 = EVAL, 3 = SHUTDOWN
const CTRL_ACTIVE_B = 2;
const CTRL_ACTIVE_T = 3;
const CTRL_STEP_NUM = 4;
const CTRL_BAR1 = 5;      // Fwd+Bwd done count (monotonic: stepNum * nWorkers)
const CTRL_BAR2 = 6;      // Reduce+NormSq done count (monotonic: stepNum * nWorkers)
const CTRL_BAR3 = 7;      // AdamW done count (monotonic: stepNum * nWorkers)
const CTRL_BAR_EVAL = 8;  // EvalLoss done count (monotonic: evalNum * nWorkers)
const CTRL_EVAL_NUM = 9;
const CTRL_NUM_WORKERS = 10;

// Float64Array slots starting at byte offset 64 of ctrlSab
const F64_LOSS_BASE = 0;   // [0..7] per-worker loss sums
const F64_NORM_BASE = 8;   // [8..15] per-worker gradNormSq partials
const F64_LR = 16;
const F64_BC1 = 17;
const F64_BC2 = 18;

let engine: CpuWasmEngine | null = null;
let ctrlI32: Int32Array | null = null;
let ctrlF64: Float64Array | null = null;
let numWorkers = 1;
let evalCount = 0;

function sliceRange(total: number, workerId: number, nWorkers: number): [number, number] {
  const base = Math.floor(total / nWorkers);
  const rem = total % nWorkers;
  const start = workerId * base + Math.min(workerId, rem);
  const end = start + base + (workerId < rem ? 1 : 0);
  return [start, end];
}

function barrierWait(i32: Int32Array, slot: number, nWorkers: number, expectedVal: number): void {
  const arrived = Atomics.add(i32, slot, 1) + 1;
  if (arrived >= expectedVal) {
    Atomics.notify(i32, slot, nWorkers);
  } else {
    let cur = Atomics.load(i32, slot);
    while (cur < expectedVal) {
      Atomics.wait(i32, slot, cur, 50);
      cur = Atomics.load(i32, slot);
    }
  }
}

function executeWorkerSlice(
  eng: CpuWasmEngine,
  i32: Int32Array,
  f64: Float64Array,
  workerId: number,
  nWorkers: number
): void {
  const cmd = Atomics.load(i32, CTRL_CMD);
  const activeB = Atomics.load(i32, CTRL_ACTIVE_B);
  const activeT = Atomics.load(i32, CTRL_ACTIVE_T);
  const [bStart, bEnd] = sliceRange(activeB, workerId, nWorkers);
  const [pStart, pEnd] = sliceRange(eng.totalParams, workerId, nWorkers);

  if (cmd === 2) {
    // Parallel evalLoss forward pass (uses its own monotonic CTRL_BAR_EVAL)
    const evalTarget = Atomics.load(i32, CTRL_EVAL_NUM) * nWorkers;
    const lossSum = eng.forwardSlice(bStart, bEnd, activeB, activeT, true);
    f64[F64_LOSS_BASE + workerId] = lossSum;
    barrierWait(i32, CTRL_BAR_EVAL, nWorkers, evalTarget);
    return;
  }

  // cmd === 1: Full training step (monotonic stepTarget = stepNum * nWorkers)
  const stepTarget = Atomics.load(i32, CTRL_STEP_NUM) * nWorkers;
  // Phase 1: Parallel forward + backward into per-worker grad buffers (zero contention)
  const lossSum = eng.forwardSlice(bStart, bEnd, activeB, activeT, true);
  eng.backwardSlice(workerId, bStart, bEnd, activeT, false);
  f64[F64_LOSS_BASE + workerId] = lossSum;
  barrierWait(i32, CTRL_BAR1, nWorkers, stepTarget);

  // Phase 2: Parallel SIMD128 gradient reduction + partial L2 grad norm squared
  eng.reduceGradsSlice(pStart, pEnd);
  f64[F64_NORM_BASE + workerId] = eng.gradNormSqSlice(pStart, pEnd);
  barrierWait(i32, CTRL_BAR2, nWorkers, stepTarget);

  // Phase 3: Every worker sums the N tiny partial norms & runs parallel SIMD128 AdamW
  let totalNormSq = 0;
  for (let w = 0; w < nWorkers; w++) totalNormSq += f64[F64_NORM_BASE + w];
  const gradNorm = Math.sqrt(totalNormSq);
  const maxGN = eng.getMaxGradNorm();
  const clipScale = gradNorm > maxGN ? maxGN / (gradNorm + 1e-6) : 1.0;
  const lr = f64[F64_LR];
  const bc1 = f64[F64_BC1];
  const bc2 = f64[F64_BC2];
  eng.adamwSlice(pStart, pEnd, lr, clipScale, bc1, bc2);

  barrierWait(i32, CTRL_BAR3, nWorkers, stepTarget);
}

function runPoolWorkerLoop(eng: CpuWasmEngine, i32: Int32Array, f64: Float64Array, workerId: number, nWorkers: number): void {
  let lastEpoch = 0;
  for (;;) {
    // Sleep until master increments CTRL_EPOCH
    while (Atomics.load(i32, CTRL_EPOCH) === lastEpoch) {
      Atomics.wait(i32, CTRL_EPOCH, lastEpoch, 200);
    }
    const epoch = Atomics.load(i32, CTRL_EPOCH);
    lastEpoch = epoch;
    if (Atomics.load(i32, CTRL_CMD) === 3) break; // SHUTDOWN
    executeWorkerSlice(eng, i32, f64, workerId, nWorkers);
  }
}

self.onmessage = async (ev: MessageEvent) => {
  const { id, cmd, payload } = ev.data;
  try {
    if (cmd === 'init') {
      numWorkers = Math.max(1, payload.numWorkers ?? 1);
      const useShared = Boolean(payload.shared && numWorkers > 1);
      engine = await CpuWasmEngine.create(
        payload.config as GPTConfig,
        payload.B,
        payload.T,
        {
          seed: payload.seed,
          lr: payload.lr,
          minLR: payload.minLR,
          warmupSteps: payload.warmupSteps,
          totalSteps: payload.totalSteps,
          weightDecay: payload.weightDecay,
          maxGradNorm: payload.maxGradNorm,
          weights: payload.weights,
          shared: useShared,
          numWorkers
        }
      );

      let ctrlSab: SharedArrayBuffer | null = null;
      if (useShared) {
        evalCount = 0;
        ctrlSab = new SharedArrayBuffer(256);
        ctrlI32 = new Int32Array(ctrlSab, 0, 16);
        ctrlF64 = new Float64Array(ctrlSab, 64, 24);
        Atomics.store(ctrlI32, CTRL_NUM_WORKERS, numWorkers);
      } else {
        ctrlI32 = null;
        ctrlF64 = null;
      }

      (self as any).postMessage({
        id,
        ok: true,
        result: {
          totalParams: engine.totalParams,
          memoryBytes: engine.memoryBytes,
          memory: useShared ? engine.memory : null,
          ctrlSab
        }
      });
    } else if (cmd === 'initPoolWorker') {
      // Pool worker (workerId = 1..N-1) attaches to master's shared WASM memory + ctrlSab
      const workerId = payload.workerId as number;
      numWorkers = payload.numWorkers as number;
      engine = await CpuWasmEngine.create(
        payload.config as GPTConfig,
        payload.B,
        payload.T,
        {
          lr: payload.lr,
          minLR: payload.minLR,
          warmupSteps: payload.warmupSteps,
          totalSteps: payload.totalSteps,
          weightDecay: payload.weightDecay,
          maxGradNorm: payload.maxGradNorm,
          shared: true,
          numWorkers,
          existingMemory: payload.memory as WebAssembly.Memory
        }
      );
      ctrlI32 = new Int32Array(payload.ctrlSab as SharedArrayBuffer, 0, 16);
      ctrlF64 = new Float64Array(payload.ctrlSab as SharedArrayBuffer, 64, 24);

      (self as any).postMessage({ id, ok: true, result: true });
      // Enter synchronous Atomics barrier loop (never returns until SHUTDOWN)
      runPoolWorkerLoop(engine, ctrlI32, ctrlF64, workerId, numWorkers);
    } else if (cmd === 'step') {
      if (!engine) throw new Error('CpuWasmWorker not initialized');
      const t0 = performance.now();
      if (numWorkers > 1 && ctrlI32 && ctrlF64) {
        // Master (workerId = 0) drives all N workers via SAB Atomics barriers
        const activeB = payload.batchSize ?? engine.B;
        const activeT = payload.seqLen ?? engine.T;
        engine.loadBatch(payload.inputs, payload.targets);
        engine.stepCount += 1;
        const { lr, bc1, bc2 } = engine.getCurrentStepHyperparams(engine.stepCount);
        ctrlF64[F64_LR] = lr;
        ctrlF64[F64_BC1] = bc1;
        ctrlF64[F64_BC2] = bc2;
        Atomics.store(ctrlI32, CTRL_CMD, 1);
        Atomics.store(ctrlI32, CTRL_ACTIVE_B, activeB);
        Atomics.store(ctrlI32, CTRL_ACTIVE_T, activeT);
        Atomics.store(ctrlI32, CTRL_STEP_NUM, engine.stepCount);
        Atomics.add(ctrlI32, CTRL_EPOCH, 1);
        Atomics.notify(ctrlI32, CTRL_EPOCH, numWorkers);

        executeWorkerSlice(engine, ctrlI32, ctrlF64, 0, numWorkers);

        let lossSum = 0;
        let normSq = 0;
        for (let w = 0; w < numWorkers; w++) {
          lossSum += ctrlF64[F64_LOSS_BASE + w];
          normSq += ctrlF64[F64_NORM_BASE + w];
        }
        (self as any).postMessage({
          id,
          ok: true,
          result: {
            loss: lossSum / (activeB * activeT),
            gradNorm: Math.sqrt(normSq),
            lr,
            step: engine.stepCount,
            elapsedMs: performance.now() - t0
          }
        });
      } else {
        const res = engine.trainStep(payload.inputs, payload.targets);
        (self as any).postMessage({
          id,
          ok: true,
          result: { ...res, elapsedMs: performance.now() - t0 }
        });
      }
    } else if (cmd === 'evalLoss') {
      if (!engine) throw new Error('CpuWasmWorker not initialized');
      let sum = 0;
      for (const b of payload.batches) {
        if (numWorkers > 1 && ctrlI32 && ctrlF64 && b.batchSize >= numWorkers) {
          engine.loadBatch(b.inputs, b.targets);
          evalCount += 1;
          Atomics.store(ctrlI32, CTRL_CMD, 2);
          Atomics.store(ctrlI32, CTRL_ACTIVE_B, b.batchSize);
          Atomics.store(ctrlI32, CTRL_ACTIVE_T, b.seqLen);
          Atomics.store(ctrlI32, CTRL_EVAL_NUM, evalCount);
          Atomics.add(ctrlI32, CTRL_EPOCH, 1);
          Atomics.notify(ctrlI32, CTRL_EPOCH, numWorkers);
          executeWorkerSlice(engine, ctrlI32, ctrlF64, 0, numWorkers);
          let lossSum = 0;
          for (let w = 0; w < numWorkers; w++) lossSum += ctrlF64[F64_LOSS_BASE + w];
          sum += lossSum / (b.batchSize * b.seqLen);
        } else {
          sum += engine.forward(b.inputs, b.targets, b.batchSize, b.seqLen);
        }
      }
      (self as any).postMessage({
        id,
        ok: true,
        result: payload.batches.length > 0 ? sum / payload.batches.length : 0
      });
    } else if (cmd === 'getWeights') {
      if (!engine) throw new Error('CpuWasmWorker not initialized');
      const weights = engine.getWeights();
      (self as any).postMessage({ id, ok: true, result: weights }, [weights.buffer]);
    } else if (cmd === 'setWeights') {
      if (!engine) throw new Error('CpuWasmWorker not initialized');
      engine.setWeights(payload.weights);
      (self as any).postMessage({ id, ok: true, result: true });
    } else if (cmd === 'generateNext') {
      if (!engine) throw new Error('CpuWasmWorker not initialized');
      const logits = engine.generateNext(payload.tokens);
      (self as any).postMessage({ id, ok: true, result: logits }, [logits.buffer]);
    } else if (cmd === 'dispose') {
      if (numWorkers > 1 && ctrlI32) {
        Atomics.store(ctrlI32, CTRL_CMD, 3);
        Atomics.add(ctrlI32, CTRL_EPOCH, 1);
        Atomics.notify(ctrlI32, CTRL_EPOCH, numWorkers);
      }
      engine = null;
      ctrlI32 = null;
      ctrlF64 = null;
      (self as any).postMessage({ id, ok: true, result: true });
    } else {
      throw new Error(`Unknown CpuWasmWorker command: ${cmd}`);
    }
  } catch (err: any) {
    (self as any).postMessage({ id, ok: false, error: err?.message || String(err) });
  }
};
