import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWorldState, mineExam, mineTexts } from '../packages/game-core/src/index.ts';
import { MODEL_PRESETS, SHIPPED_TOKENIZER_ID, TinyGPT, countModelParams, getBpeTokenizer, getTrainingBudget, getValTokens, markWebGpuUnusable, selectEffectiveTrainerBackend } from '../packages/ml-core/src/index.ts';
import type { PlayerModel } from '../packages/ml-core/src/index.ts';
import { UNSEEN_PLAYS, bitsPerChar, hauntingsFrom } from '../apps/game/src/ghosts.ts';

const flat = (s: string): string => s.replace(/\s+/g, ' ');

test('the texts models are ranked on appear in no page and no crystal, leaked pages included', () => {
  const plays = getBpeTokenizer().decode(getValTokens().subarray(...UNSEEN_PLAYS));
  assert.ok(plays.length > 2000);
  const collectable = [...createWorldState(42).shards.map((s) => s.text), ...mineTexts('forest'), ...mineTexts('swamp'), ...mineTexts('ruins')].map(flat).join('\n');
  // Entries share stock phrases; a hundred characters in a row would be a copy.
  for (const [name, text] of [['plays', plays], ['python', mineExam('swamp')], ['wiki', mineExam('ruins')]] as const) {
    const t = flat(text);
    for (let i = 0; i + 100 <= t.length; i += 20) assert.ok(!collectable.includes(t.slice(i, i + 100)), `${name}: "${t.slice(i, i + 100)}"`);
  }
});

test('a model that knows nothing needs about log2(vocabulary) bits per piece', () => {
  const bpe = getBpeTokenizer();
  const { config } = MODEL_PRESETS.Spark;
  const text = mineExam('swamp');
  const model = { id: 'x', name: 'x', config, tokenizerJson: bpe.toJSON(), tokenizerId: SHIPPED_TOKENIZER_ID, weights: new TinyGPT(config, 1).params } as unknown as PlayerModel;
  const expected = (Math.log2(1024) * (bpe.encode(text).length - 1)) / text.length;
  assert.ok(Math.abs(bitsPerChar(model, text) - expected) < 0.5, `${bitsPerChar(model, text)} vs ${expected}`);
});

test('a ghost that was banished stays away from that model only', () => {
  const bits = { forest: 2, swamp: 5, ruins: 5 };
  const haunted = (id: string): string[] => hauntingsFrom(bits, id, { swamp: 'a' }).filter((h) => h.haunted).map((h) => h.mine);
  assert.deepEqual(haunted('a'), ['ruins']);
  assert.deepEqual(haunted('b'), ['swamp', 'ruins']);
});

test('every preset lists the number of weights it really has', () => {
  for (const p of Object.values(MODEL_PRESETS)) assert.equal(countModelParams(p.config), p.params, p.id);
});

test('Spark is a real transformer inside the 10k to 100k range, allowed on every device', () => {
  const { config, params } = MODEL_PRESETS.Spark;
  assert.equal(countModelParams(config), params);
  assert.ok(params >= 10_000 && params <= 100_000);
  for (const backend of ['webgpu', 'cpu-wasm'] as const) for (const tier of ['ultra-low', 'low', 'medium', 'high'] as const) assert.ok(getTrainingBudget(backend, tier).allowedPresets.includes('Spark'));
});

test('once WebGPU turns out not to work, everything chooses WebAssembly', () => {
  assert.equal(selectEffectiveTrainerBackend('webgpu', 'auto'), 'webgpu');
  markWebGpuUnusable();
  assert.equal(selectEffectiveTrainerBackend('webgpu', 'auto'), 'cpu-wasm');
  assert.equal(selectEffectiveTrainerBackend('none', 'auto'), 'none');
  markWebGpuUnusable(false);
});
