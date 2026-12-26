import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TinyGPT } from '../packages/ml-core/src/model.ts';
import { ByteBPE } from '../packages/ml-core/src/tokenizers/bpe.ts';
import { countModelParams } from '../packages/ml-core/src/diagnostics.ts';
import {
  PlayerModel, createPlayerGenerator, decodePlayerModel, deletePlayerModel, encodePlayerModel, listPlayerModels, savePlayerModel, toTinyGPT
} from '../packages/ml-core/src/playerModel.ts';

const config = { vocabSize: 1024, dModel: 32, nLayers: 2, nHeads: 2, dFF: 64, contextLen: 32 };
const tokenizer = ByteBPE.fromJSON(readFileSync('apps/game/public/data/bpe_1024.json', 'utf8'));

function makeModel(id = 'run-1', seed = 7): PlayerModel {
  return {
    id, name: 'Test', config, tokenizerJson: tokenizer.toJSON(), tokenizerId: 'bpe1024-v2', params: countModelParams(config),
    bestValLoss: 4.8, bestStep: 250, steps: 1500, trainTokens: 54000, pages: 54, backend: 'webgpu', trainedAt: Date.now(),
    weights: new Float32Array(new TinyGPT(config, seed).params)
  };
}

test('a model survives export and import bit for bit', () => {
  const model = makeModel();
  model.name = 'Ωphelia “2”'; // multi-byte header must not misalign the weights
  assert.deepEqual(decodePlayerModel(encodePlayerModel(model)), model);
});

test('damaged and empty model files are refused', () => {
  const bytes = encodePlayerModel(makeModel());
  assert.throws(() => decodePlayerModel(bytes.subarray(0, bytes.length - 400)), /damaged/);
  assert.throws(() => decodePlayerModel(new Uint8Array(64)), /not a NeuroArena model/);
  assert.throws(() => encodePlayerModel({ ...makeModel(), weights: new Float32Array(100) }), /damaged/);
  assert.throws(() => encodePlayerModel({ ...makeModel(), weights: new Float32Array(countModelParams(config)) }), /empty/);
});

test('a model file with a missing or broken description is refused before it is stored', () => {
  const without = (patch: object) => encodePlayerModel({ ...makeModel(), ...patch } as PlayerModel);
  assert.throws(() => decodePlayerModel(without({ bestValLoss: undefined })), /bestValLoss/);
  assert.throws(() => decodePlayerModel(without({ name: undefined })), /name/);
  assert.throws(() => decodePlayerModel(without({ bigramLoss: 'low' })), /bigramLoss/);
  assert.throws(() => decodePlayerModel(without({ tokenizerJson: '{' })));
});

test('no trained model is ever dropped to make room, and an unreadable one is skipped', async () => {
  for (let i = 0; i < 15; i++) await savePlayerModel({ ...makeModel(`many-${i}`), trainedAt: i });
  await savePlayerModel({ ...makeModel('broken'), bestValLoss: undefined as unknown as number });
  await savePlayerModel({ ...makeModel('bad-tokenizer'), tokenizerJson: '{' });
  const cut = makeModel('cut-weights');
  await savePlayerModel(cut);
  cut.weights = cut.weights.slice(0, 50); // the in-memory store keeps this object
  const ids = (await listPlayerModels()).map((m) => m.id);
  assert.equal(ids.length, 15);
  for (const id of ['broken', 'bad-tokenizer', 'cut-weights']) assert.ok(!ids.includes(id), id);
  for (const id of [...ids, 'broken', 'bad-tokenizer', 'cut-weights']) await deletePlayerModel(id);
});

test('saved models come back newest first', async () => {
  await savePlayerModel({ ...makeModel('old'), trainedAt: 1 });
  await savePlayerModel({ ...makeModel('new'), trainedAt: 2 });
  assert.deepEqual((await listPlayerModels()).map((m) => m.id), ['new', 'old']);
});

test('the Oracle generates from the player\'s own weights', async () => {
  const model = makeModel();
  const generator = await createPlayerGenerator(model, true);
  const ids = Array.from(tokenizer.encode('To be, or not'));
  const reference = toTinyGPT(model);
  let steps = 0;
  for await (const token of generator.generate('To be, or not', { topK: 1, maxTokens: 6, seed: 1 })) {
    const { logits } = reference.forward(ids, 1, ids.length);
    const last = logits.subarray((ids.length - 1) * config.vocabSize);
    let best = 0;
    for (let v = 1; v < config.vocabSize; v++) if (last[v] > last[best]) best = v;
    assert.equal(token.tokenId, best, `step ${steps}`);
    ids.push(token.tokenId);
    steps++;
  }
  assert.equal(steps, 6);

  const write = async (m: PlayerModel) => {
    let text = '';
    for await (const t of (await createPlayerGenerator(m, true)).generate('ROMEO', { maxTokens: 12, seed: 3 })) text += t.token;
    return text;
  };
  assert.notEqual(await write(makeModel('a', 1)), await write(makeModel('b', 2)), 'different weights must write different text');
});
