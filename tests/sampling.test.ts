import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CpuOracleGenerator, GpuKvModel, MODEL_PRESETS, TinyGPT, Xoshiro128StarStar, getBpeTokenizer, penaliseRepeats } from '../packages/ml-core/src/index.ts';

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
