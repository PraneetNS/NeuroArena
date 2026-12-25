import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ByteBPE } from '../packages/ml-core/src/tokenizers/bpe.ts';
import { DataLoader } from '../packages/ml-core/src/dataset.ts';
import { createTrainerBackend } from '../packages/ml-core/src/trainerFactory.ts';

test('the CPU trainer learns: loss falls far below random guessing', { timeout: 60_000 }, async () => {
  const tokenizer = ByteBPE.fromJSON(readFileSync('apps/game/public/data/bpe_1024.json', 'utf8'));
  const tokens = Uint32Array.from(tokenizer.encode(readFileSync('apps/game/public/data/starter_train_500p.txt', 'utf8').slice(0, 120_000)));
  const config = { vocabSize: 1024, dModel: 48, nLayers: 2, nHeads: 2, dFF: 96, contextLen: 32 };
  const [B, T, steps] = [8, 32, 150];
  const trainer = createTrainerBackend({ deviceTrainingBackend: 'cpu-wasm', override: 'cpu', maxCpuThreads: 1 });
  await trainer.init(config, { vocabSize: 1024, version: 'bpe1024-v2' }, {
    batchSize: B, contextLen: T, lr: 0.004, minLR: 0.0004, warmupSteps: 15, totalSteps: steps, weightDecay: 0.1, maxGradNorm: 1, seed: 42, threads: 1
  });
  const split = Math.floor(tokens.length * 0.9);
  const data = DataLoader.fromSplits(tokens.slice(0, split), tokens.slice(split), 42);
  const validation = Array.from({ length: 4 }, () => ({ ...data.getBatch('val', B, T), batchSize: B, seqLen: T }));
  const before = await trainer.evalLoss(validation);
  for (let i = 0; i < steps; i++) await trainer.step({ ...data.getBatch('train', B, T), batchSize: B, seqLen: T });
  const after = await trainer.evalLoss(validation);
  assert.ok(Math.abs(before - Math.log(1024)) < 0.6, `untrained loss should be near ln(1024) = 6.93, got ${before.toFixed(2)}`);
  assert.ok(after < before - 1, `loss ${before.toFixed(2)} -> ${after.toFixed(2)}`);
  trainer.dispose();
});
