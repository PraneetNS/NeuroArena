/** Trains an adapter away from the game: on the graphics card when it works, with WebAssembly otherwise. */
import { DataLoader } from '../dataset.js';
import { GpuContext } from '../gpu/context.js';
import { CpuWasmEngine } from '../cpu/cpuWasmEngine.js';
import type { GPTConfig } from '../types.js';
import { Adam, initAdapter, loraLayout, mergeAdapter, projectGrads } from './lora.js';
import type { LoraLayout } from './lora.js';
import { GpuLora } from './loraGpu.js';

export interface LoraJob {
  config: GPTConfig;
  base: Float32Array;
  /** The player's pages, the part of them held back, and plays the base already knows how to continue. */
  train: Uint16Array;
  held: Uint16Array;
  plays: Uint16Array;
  rank: number;
  alpha: number;
  steps: number;
  lr: number;
  cpu: boolean;
}
export interface LoraProgress { step: number; steps: number; held: number; plays: number; best: boolean }
export interface LoraResult { data: Float32Array; before: number; after: number; playsBefore: number; playsAfter: number; bestStep: number; backend: 'webgpu' | 'cpu-wasm' }
export type LoraReply = { progress: LoraProgress } | { result: LoraResult } | { error: string };

interface Route {
  step(inputs: Uint16Array, targets: Uint16Array, lr: number): void;
  loss(inputs: Uint16Array, targets: Uint16Array): Promise<number>;
  settled(): Promise<unknown>;
  read(): Promise<Float32Array>;
}

const B = 8;
const EVALS = 4;

export class CpuLora implements Route {
  private readonly adam: Adam;
  private readonly grads: Float32Array;
  private readonly merged: Float32Array;
  private constructor(private readonly engine: CpuWasmEngine, private readonly base: Float32Array, private readonly adapter: Float32Array, private readonly layout: LoraLayout, private readonly B: number, private readonly T: number) {
    this.adam = new Adam(layout.size);
    this.grads = new Float32Array(layout.size);
    this.merged = base.slice();
    engine.setWeights(mergeAdapter(base, adapter, layout, this.merged));
  }
  static async create(config: GPTConfig, base: Float32Array, start: Float32Array, layout: LoraLayout, batch: number, T: number): Promise<CpuLora> {
    // The engine keeps one position vector per place it was made for, so it is made for all the model has.
    return new CpuLora(await CpuWasmEngine.create(config, batch, config.contextLen, { weights: base }), base, start.slice(), layout, batch, T);
  }
  step(inputs: Uint16Array, targets: Uint16Array, lr: number): void {
    const { engine, layout, adapter } = this;
    engine.forward(inputs, targets, this.B, this.T);
    engine.backward(inputs, this.B, this.T);
    const full = engine.getGradsCopy();
    const norm = Math.sqrt(engine.gradNormSqSlice(0, engine.totalParams));
    projectGrads(full, adapter, layout, this.grads);
    this.adam.step(adapter, this.grads, lr, norm > 1 ? 1 / (norm + 1e-6) : 1);
    engine.setWeights(mergeAdapter(this.base, adapter, layout, this.merged));
  }
  async loss(inputs: Uint16Array, targets: Uint16Array): Promise<number> { return this.engine.forward(inputs, targets, this.B, this.T); }
  settled(): Promise<void> { return new Promise((r) => setTimeout(r, 0)); }
  async read(): Promise<Float32Array> { return this.adapter.slice(); }
}

async function train(job: LoraJob, report: (p: LoraProgress) => void): Promise<LoraResult> {
  const { config, base, steps } = job;
  const T = Math.min(config.contextLen, 64, job.held.length - 2, job.plays.length - 2);
  const layout = loraLayout(config, job.rank, job.alpha);
  const start = initAdapter(layout);
  let route: Route;
  let backend: LoraResult['backend'] = 'cpu-wasm';
  try {
    if (job.cpu) throw new Error('asked for the processor');
    route = new GpuLora(await GpuContext.create(), config, base, start, layout, B, T);
    backend = 'webgpu';
    if (!Number.isFinite(await route.loss(...pair(DataLoader.fromSplits(job.train, job.held, 1).getBatch('val', B, T))))) throw new Error('the graphics card returned no number');
  } catch (err) {
    if (!job.cpu) console.warn('[LoRA] Training on the processor instead:', err);
    backend = 'cpu-wasm';
    route = await CpuLora.create(config, base, start, layout, B, T);
  }
  const fixed = (tokens: Uint16Array): Array<[Uint16Array, Uint16Array]> => {
    const loader = DataLoader.fromSplits(tokens, tokens, 999);
    return Array.from({ length: EVALS }, () => pair(loader.getBatch('val', B, T)));
  };
  const [held, plays] = [fixed(job.held), fixed(job.plays)];
  const mean = async (batches: Array<[Uint16Array, Uint16Array]>): Promise<number> => {
    let sum = 0;
    for (const [x, y] of batches) sum += await route.loss(x, y);
    return sum / batches.length;
  };
  const before = await mean(held);
  const playsBefore = await mean(plays);
  let best = { loss: before, plays: playsBefore, step: 0, data: start };
  report({ step: 0, steps, held: before, plays: playsBefore, best: false });
  const loader = DataLoader.fromSplits(job.train, job.held, 42);
  const every = Math.max(1, Math.round(steps / 10));
  for (let step = 1; step <= steps; step++) {
    // Warm up briefly, then glide down to a tenth.
    const lr = job.lr * Math.min(1, step / 10) * (0.1 + 0.45 * (1 + Math.cos((Math.PI * step) / steps)));
    route.step(...pair(loader.getBatch('train', B, T)), lr);
    if (step % 8 === 0) await route.settled(); // never queue so much work that the game cannot draw
    if (step % every !== 0 && step !== steps) continue;
    const now = await mean(held);
    const nowPlays = await mean(plays);
    const improved = now < best.loss;
    if (improved) best = { loss: now, plays: nowPlays, step, data: await route.read() };
    report({ step, steps, held: now, plays: nowPlays, best: improved });
  }
  return { data: best.data, before, after: best.loss, playsBefore, playsAfter: best.plays, bestStep: best.step, backend };
}
const pair = (b: { inputs: Uint16Array; targets: Uint16Array }): [Uint16Array, Uint16Array] => [b.inputs, b.targets];

if ('WorkerGlobalScope' in globalThis) {
  self.onmessage = ({ data }: MessageEvent<LoraJob>) => {
    const send = (reply: LoraReply): void => self.postMessage(reply);
    train(data, (progress) => send({ progress })).then((result) => send({ result }), (err) => send({ error: err instanceof Error ? err.message : String(err) }));
  };
}
