/**
 * LoRA: a small add-on that teaches a finished model something new without touching its weights.
 * Each adapted matrix becomes W = W0 + (alpha / rank) * A B, and only A and B are trained and stored:
 * about 74,000 numbers for the Elder's 941,000 weights.
 *
 * This file is the plain-TypeScript reference. The processor route trains with it, and the graphics
 * card route (loraGpu.ts) must agree with it.
 */
import { GPTConfig } from '../types.js';
import { packFp16, unpackFp16 } from '../checkpoint.js';
import { TinyGPT } from '../model.js';
import { Xoshiro128StarStar } from '../rng.js';

export interface LoraPart {
  name: string;
  /** Where the full matrix sits in the flat weights. */
  weight: number;
  rows: number;
  cols: number;
  /** Where A [rows, rank] and B [rank, cols] sit in the flat adapter. */
  a: number;
  b: number;
}

export interface LoraLayout { rank: number; scale: number; parts: LoraPart[]; size: number }

/** Every attention and feed-forward matrix, not the embeddings. */
export function loraLayout(config: GPTConfig, rank: number, alpha = rank * 2): LoraLayout {
  const parts: LoraPart[] = [];
  let size = 0;
  for (const p of new TinyGPT(config, 1).paramList) {
    if (!/^blocks\.\d+\.W/.test(p.name)) continue;
    const [rows, cols] = p.shape;
    parts.push({ name: p.name, weight: p.offset, rows, cols, a: size, b: size + rows * rank });
    size += (rows + cols) * rank;
  }
  return { rank, scale: alpha / rank, parts, size };
}

/** A starts random and B at zero, so a new adapter changes nothing until it learns. */
export function initAdapter(layout: LoraLayout, seed = 42): Float32Array {
  const rng = new Xoshiro128StarStar(seed);
  const adapter = new Float32Array(layout.size);
  for (const p of layout.parts) {
    const std = 1 / Math.sqrt(p.rows);
    for (let i = p.a; i < p.b; i++) adapter[i] = std * Math.sqrt(-2 * Math.log(1 - rng.nextFloat())) * Math.cos(2 * Math.PI * rng.nextFloat());
  }
  return adapter;
}

/** base + scale * A B for every adapted matrix; everything else is copied. */
export function mergeAdapter(base: Float32Array, adapter: Float32Array, { parts, rank, scale }: LoraLayout, out: Float32Array = base.slice()): Float32Array {
  for (const p of parts) {
    for (let i = 0; i < p.rows; i++) {
      const row = p.weight + i * p.cols;
      for (let j = 0; j < p.cols; j++) out[row + j] = base[row + j];
      for (let k = 0; k < rank; k++) {
        const a = adapter[p.a + i * rank + k] * scale;
        if (a === 0) continue;
        const b = p.b + k * p.cols;
        for (let j = 0; j < p.cols; j++) out[row + j] += a * adapter[b + j];
      }
    }
  }
  return out;
}

/** Gradients for A and B from the gradients of the full matrices. */
export function projectGrads(grads: Float32Array, adapter: Float32Array, { parts, rank, scale }: LoraLayout, out: Float32Array): void {
  out.fill(0);
  for (const p of parts) {
    for (let i = 0; i < p.rows; i++) {
      const row = p.weight + i * p.cols;
      for (let k = 0; k < rank; k++) {
        const b = p.b + k * p.cols;
        const a = adapter[p.a + i * rank + k] * scale;
        let sum = 0;
        for (let j = 0; j < p.cols; j++) {
          const g = grads[row + j];
          sum += g * adapter[b + j];
          out[b + j] += a * g;
        }
        out[p.a + i * rank + k] = sum * scale;
      }
    }
  }
}

/** Adam with the same constants as adamw.wgsl, so both routes take the same steps. */
export class Adam {
  private readonly m: Float32Array;
  private readonly v: Float32Array;
  private t = 0;
  constructor(size: number, private readonly beta1 = 0.9, private readonly beta2 = 0.95) {
    this.m = new Float32Array(size);
    this.v = new Float32Array(size);
  }
  public step(params: Float32Array, grads: Float32Array, lr: number, clip = 1): void {
    this.t++;
    const c1 = 1 / (1 - this.beta1 ** this.t);
    const c2 = 1 / (1 - this.beta2 ** this.t);
    for (let i = 0; i < params.length; i++) {
      const g = grads[i] * clip;
      this.m[i] = this.beta1 * this.m[i] + (1 - this.beta1) * g;
      this.v[i] = this.beta2 * this.v[i] + (1 - this.beta2) * g * g;
      params[i] -= (lr * this.m[i] * c1) / (Math.sqrt(this.v[i] * c2) + 1e-5);
    }
  }
}

// ---------------------------------------------------------------- Storage

/** The shipped models an adapter can sit on. An adapter is useless on any other weights. */
export type LoraBase = 'elder-s' | 'elder-pebble';

export interface LoraAdapterInfo {
  id: string;
  name: string;
  base: LoraBase;
  rank: number;
  alpha: number;
  steps: number;
  pages: number;
  trainTokens: number;
  /** Loss on the player's own pages that were held back, before and after. */
  before: number;
  after: number;
  /** Loss on unseen plays, before and after: what the lesson cost. */
  playsBefore: number;
  playsAfter: number;
  backend: 'webgpu' | 'cpu-wasm';
  trainedAt: number;
}
export interface LoraAdapter extends LoraAdapterInfo { data: Float32Array }

const MAGIC = 0x524c414e; // "NALR"

/** "NALR" | u32 header length | JSON header | half-precision A and B. About 150 KB for the Elder. */
export function encodeAdapter({ data, ...info }: LoraAdapter): Uint8Array<ArrayBuffer> {
  let header = JSON.stringify(info);
  while (new TextEncoder().encode(header).length % 4 !== 0) header += ' ';
  const head = new TextEncoder().encode(header);
  const body = packFp16(data);
  const out = new Uint8Array(8 + head.length + body.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, MAGIC, true);
  view.setUint32(4, head.length, true);
  out.set(head, 8);
  out.set(body, 8 + head.length);
  return out;
}

export function decodeAdapter(bytes: Uint8Array, configOf: (base: LoraBase) => GPTConfig): LoraAdapter {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 12 || view.getUint32(0, true) !== MAGIC) throw new Error('This is not an adapter file.');
  const head = view.getUint32(4, true);
  if (8 + head > bytes.length) throw new Error('This adapter file is cut short.');
  const info = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + head))) as LoraAdapterInfo;
  if ((info.base !== 'elder-s' && info.base !== 'elder-pebble') || !Number.isInteger(info.rank) || info.rank < 1 || info.rank > 64) throw new Error('This adapter file is damaged.');
  const data = unpackFp16(bytes.slice(8 + head));
  if (data.length !== loraLayout(configOf(info.base), info.rank, info.alpha).size || !data.every(Number.isFinite)) throw new Error('This adapter does not fit its model.');
  return { ...info, data };
}
