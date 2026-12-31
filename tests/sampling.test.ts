import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CpuOracleGenerator, CpuWasmEngine, ELDER_PEBBLE_CONFIG, GpuKvModel, MODEL_PRESETS, TinyGPT, Xoshiro128StarStar, getBpeTokenizer, penaliseRepeats } from '../packages/ml-core/src/index.ts';

test('a repetition penalty lowers used tokens whatever the sign of their logit, and 1 changes nothing', () => {
  const logits = Float32Array.from([2, -2, 1]);
  penaliseRepeats(logits, [0, 1, 1], 1);
  assert.deepEqual([...logits], [2, -2, 1]);
  penaliseRepeats(logits, [0, 1, 1, 99], 2);
  assert.deepEqual([...logits], [1, -4, 1]);
});

test('Min-P drops guesses much weaker than the best one, on the graphics card and on the processor', async () => {
  const logits = Float32Array.from([3, 2.9, 0, 0, 0, 0, 0, 0]); // the zeros have 5% of the best one's chance each
  const picks = (minP: number): Set<number> => {
    const rng = new Xoshiro128StarStar(1);
    return new Set(Array.from({ length: 400 }, () => GpuKvModel.sampleNextToken(logits, 1, 8, 1, rng, minP).nextToken));
  };
  assert.ok(picks(0).size > 2);
  assert.deepEqual([...picks(0.2)].sort(), [0, 1]);

  const { config } = MODEL_PRESETS.Spark;
  const cpu = new CpuOracleGenerator(config, new TinyGPT(config, 3).params, getBpeTokenizer());
  const speak = async (minP: number): Promise<number[]> => {
    const ranks: number[] = [];
    for await (const t of cpu.generate('To be', { temperature: 1, topK: 40, topP: 1, minP, maxTokens: 12, seed: 5 })) ranks.push(t.top5.findIndex((c) => c.id === t.tokenId));
    return ranks;
  };
  assert.ok((await speak(0)).some((r) => r !== 0));
  assert.ok((await speak(1)).every((r) => r === 0), 'at 1 only the best guess is left');
});

test('cached decoding matches generateNext logits within 1e-4, including a full window shift', async () => {
  const config = ELDER_PEBBLE_CONFIG;
  const weights = Float32Array.from(new TinyGPT(config, 7).params);
  const reference = await CpuWasmEngine.create(config, 1, config.contextLen, { weights, seed: 42 });
  const cached = await CpuWasmEngine.create(config, 1, config.contextLen, { weights, seed: 42 });
  const maxDiff = (a: Float32Array, b: Float32Array): number => {
    let worst = 0;
    for (let i = 0; i < a.length; i++) worst = Math.max(worst, Math.abs(a[i] - b[i]));
    return worst;
  };

  // Start near a full window so decoding crosses the context limit and the
  // shifted window prefill path runs as well.
  const ctx = Array.from({ length: config.contextLen - 4 }, (_, i) => (i * 37 + 11) % config.vocabSize);
  assert.ok(maxDiff(cached.prefillCached(ctx), reference.generateNext(ctx)) < 1e-4, 'prefill parity');
  for (let step = 0; step < 12; step++) {
    const pick = (step * 101 + 53) % config.vocabSize;
    ctx.push(pick);
    const logits = cached.kvCacheLength < config.contextLen
      ? cached.decodeCached(pick)
      : cached.prefillCached(ctx.slice(-config.contextLen));
    const expected = reference.generateNext(ctx.slice(-config.contextLen));
    assert.ok(maxDiff(logits, expected) < 1e-4, `step ${step} parity`);
  }
  assert.equal(cached.kvCacheLength, config.contextLen);

  cached.resetKvCache();
  assert.equal(cached.kvCacheLength, 0);
  assert.throws(() => cached.decodeCached(1), /prefillCached/);
});
