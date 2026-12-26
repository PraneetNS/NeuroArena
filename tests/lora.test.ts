import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MODEL_PRESETS, TinyGPT, decodeAdapter, encodeAdapter, getBpeTokenizer, getValTokens, initAdapter, unpackInt8BlockCheckpoint, loraLayout, mergeAdapter, projectGrads } from '../packages/ml-core/src/index.ts';
import type { GPTConfig, LoraAdapter } from '../packages/ml-core/src/index.ts';
import { CpuLora } from '../packages/ml-core/src/lora/lora.worker.ts';
import { DataLoader } from '../packages/ml-core/src/dataset.ts';
import { mineTexts } from '../packages/game-core/src/index.ts';

const tiny: GPTConfig = { vocabSize: 32, dModel: 16, nLayers: 2, nHeads: 2, dFF: 32, contextLen: 8 };
const ids = Uint16Array.from({ length: 16 }, (_, i) => (i * 7) % 32);
const next = Uint16Array.from({ length: 16 }, (_, i) => (i * 5 + 3) % 32);

test('a new adapter changes nothing, and only the adapted matrices ever change', () => {
  const base = Float32Array.from(new TinyGPT(tiny, 1).params);
  const layout = loraLayout(tiny, 4);
  assert.equal(layout.parts.length, 12);
  const adapter = initAdapter(layout);
  assert.deepEqual(mergeAdapter(base, adapter, layout), base);
  adapter.fill(0.1);
  const merged = mergeAdapter(base, adapter, layout);
  const touched = new Set<number>();
  for (const p of layout.parts) for (let i = 0; i < p.rows * p.cols; i++) touched.add(p.weight + i);
  assert.ok(merged.every((v, i) => (v !== base[i]) === touched.has(i)));
});

test('projected gradients match nudging the adapter and measuring the loss', () => {
  const layout = loraLayout(tiny, 3);
  const net = new TinyGPT(tiny, 7);
  const base = Float32Array.from(net.params);
  const adapter = initAdapter(layout, 5).map((v, i) => v + 0.05 * Math.sin(i));
  // Double precision for the measurement: single-precision merging would drown the small nudges.
  const loss = (a: Float32Array | Float64Array): number => {
    net.params.set(base);
    for (const p of layout.parts) for (let i = 0; i < p.rows; i++) for (let j = 0; j < p.cols; j++) for (let k = 0; k < layout.rank; k++) net.params[p.weight + i * p.cols + j] += layout.scale * a[p.a + i * layout.rank + k] * a[p.b + k * p.cols + j];
    return net.forward(ids, 2, 8, next).loss!;
  };
  loss(adapter);
  net.zeroGrad();
  net.backward();
  const grads = new Float32Array(layout.size);
  projectGrads(Float32Array.from(net.grads), adapter, layout, grads);
  for (const p of layout.parts.slice(0, 7)) for (const i of [p.a, p.a + 5, p.b + 2, p.b + 17]) {
    const at = Float64Array.from(adapter);
    at[i] += 1e-5;
    const up = loss(at);
    at[i] -= 2e-5;
    const slope = (up - loss(at)) / 2e-5;
    assert.ok(Math.abs(slope - grads[i]) < 1e-5 + Math.abs(slope) * 1e-3, `${p.name} ${i}: ${slope} vs ${grads[i]}`);
  }
});

test('an adapter teaches the small Elder Python without touching its weights', async () => {
  const { manifest, weights } = unpackInt8BlockCheckpoint(new Uint8Array(readFileSync('apps/game/public/assets/elder_pebble_int8.bin')));
  const frozen = weights.slice();
  const bpe = getBpeTokenizer();
  const python = mineTexts('swamp');
  const [train, held] = [python.slice(0, 22), python.slice(22)].map((t) => bpe.encode(t.join('\n\n')));
  const layout = loraLayout(manifest.config, 8);
  const lora = await CpuLora.create(manifest.config, weights, initAdapter(layout), layout, 8, 32);
  const batch = (split: 'train' | 'val', seed: number, tokens = train): [Uint16Array, Uint16Array] => { const b = DataLoader.fromSplits(tokens, held, seed).getBatch(split, 8, 32); return [b.inputs, b.targets]; };
  const before = await lora.loss(...batch('val', 9));
  const loader = DataLoader.fromSplits(train, held, 1);
  for (let i = 0; i < 40; i++) { const b = loader.getBatch('train', 8, 32); lora.step(b.inputs, b.targets, 4e-3); }
  const after = await lora.loss(...batch('val', 9));
  assert.ok(after < before - 0.8, `${before.toFixed(2)} -> ${after.toFixed(2)}`);
  assert.deepEqual(weights, frozen);
  assert.ok(getValTokens().length > 0);
});

test('an adapter file is small, survives a round trip, and refuses to load on the wrong model', () => {
  const configOf = (base: string): GPTConfig => (base === 'elder-s' ? MODEL_PRESETS.S.config : tiny);
  const layout = loraLayout(MODEL_PRESETS.S.config, 8, 16);
  const adapter = { id: 'a', name: 'My words', base: 'elder-s', rank: 8, alpha: 16, data: initAdapter(layout) } as LoraAdapter;
  const bytes = encodeAdapter(adapter);
  assert.ok(bytes.length < 200_000, `${bytes.length} bytes`);
  const back = decodeAdapter(bytes, configOf);
  assert.ok(back.data.every((v, i) => Math.abs(v - adapter.data[i]) < 1e-3));
  assert.throws(() => decodeAdapter(encodeAdapter({ ...adapter, base: 'elder-pebble' }), configOf), /does not fit/);
  assert.throws(() => decodeAdapter(bytes.slice(0, 40), configOf), /cut short/);
  assert.throws(() => decodeAdapter(new Uint8Array(50), configOf), /not an adapter/);
});
