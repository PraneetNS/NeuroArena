/** Runs a second copy of the speaking model on the CPU, away from the page, only to read its attention. */
import { TinyGPT } from '@na/ml-core/model';
import type { GPTConfig } from '@na/ml-core';
import type { AttentionGrid } from './beamCore.js';

export type AttentionRequest =
  | { kind: 'model'; config: GPTConfig; weights: Float32Array }
  | { kind: 'read'; ids: number[]; start: number };

let model: TinyGPT | null = null;

self.onmessage = ({ data }: MessageEvent<AttentionRequest>) => {
  if (data.kind === 'model') {
    model = new TinyGPT(data.config, 1);
    model.params.set(data.weights);
    return;
  }
  const { nLayers: layers, nHeads: heads } = model!.config;
  const T = data.ids.length;
  const size = heads * T * T;
  model!.forward(data.ids, 1, T);
  const all = new Float32Array(layers * size);
  model!.lastCache!.blocks.forEach((block, l) => all.set(block.attnWeights.subarray(0, size), l * size));
  self.postMessage({ start: data.start, T, layers, heads, data: all } satisfies AttentionGrid, { transfer: [all.buffer] });
};
