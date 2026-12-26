import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ByteBPE } from '../packages/ml-core/src/tokenizers/bpe.ts';
import { TinyGPT } from '../packages/ml-core/src/model.ts';
import { Xoshiro128StarStar } from '../packages/ml-core/src/rng.ts';
import { unpackInt8BlockCheckpoint } from '../packages/ml-core/src/index.ts';
import { createWorldState } from '../packages/game-core/src/index.ts';
import { JUNK_KINDS, OneSentenceTrainer, TOKEN_CHALLENGE, attentionAt, junkPages, labGoals, makeGuessRound, nearestWords, nextExperiment, nextLogits, softmax, trainOnMix, wordToken, worstExcerpt } from '../packages/ui/src/lab/labCore.ts';

const bpe = ByteBPE.fromJSON(readFileSync('apps/game/public/data/bpe_1024.json', 'utf8'));
const unseen = Uint16Array.from(bpe.encode(readFileSync('apps/game/public/data/starter_val_text.txt', 'utf8').replace(/\r\n/g, '\n').slice(0, 160_000)));
const pebble = unpackInt8BlockCheckpoint(new Uint8Array(readFileSync('apps/game/public/assets/elder_pebble_int8.bin')));
const model = new TinyGPT(pebble.manifest.config, 1);
model.params.set(pebble.weights);
const world = createWorldState(42).shards;

test('more junk in the same amount of text makes a worse model, for every kind of junk', () => {
  const good = world.filter((s) => s.tag === 'clean').map((s) => s.text);
  for (const kind of JUNK_KINDS) {
    const junk = junkPages(world, kind.id);
    assert.ok(junk.length > 0, `there is ${kind.id} in the world`);
    if (kind.id === 'ocr_noise') assert.match(worstExcerpt(junk), /[a-z][0-9@#|$~^*]|[0-9@#|$~^*][a-z]/i, worstExcerpt(junk));
    const losses = [0, 0.25, 0.5, 0.75].map((share) => trainOnMix(bpe, good, junk, share, unseen).loss);
    for (let i = 1; i < losses.length; i++) assert.ok(losses[i] > losses[i - 1], `${kind.id}: ${losses.map((l) => l.toFixed(3)).join(' < ')}`);
  }
});

test('the token challenge can be won and is not won by accident', () => {
  const wins = (s: string) => s.length >= TOKEN_CHALLENGE.letters && bpe.encode(s).length <= TOKEN_CHALLENGE.tokens;
  assert.ok(wins(TOKEN_CHALLENGE.example), `${bpe.encode(TOKEN_CHALLENGE.example).length} tokens`);
  assert.ok(!wins('supercalifragilistic'));
});

test('guessing rounds hide exactly one true word among four, and the model is honestly scored', () => {
  const rng = new Xoshiro128StarStar(3);
  let right = 0;
  for (let i = 0; i < 40; i++) {
    const round = makeGuessRound(model, bpe, unseen, rng)!;
    assert.equal(round.options.length, 4);
    assert.equal(new Set(round.options.map((o) => o.text.toLowerCase())).size, 4);
    assert.equal(round.options.filter((o) => o.id === round.answer).length, 1);
    for (const o of round.options) assert.ok(!['en', 'hon', 'su', 'un'].includes(o.text), `"${o.text}" is a fragment`);
    if (round.modelPick === round.answer) right++;
  }
  assert.ok(right > 0 && right < 40, `the model got ${right} of 40`);
});

test('pressing "learn" teaches one sentence, and far too large a step does not', () => {
  const ids = Array.from(bpe.encode('To be, or not to be'));
  const calm = new OneSentenceTrainer(ids, 1024);
  assert.ok(Math.abs(calm.history[0] - Math.log(1024)) < 0.7);
  for (let i = 0; i < 40; i++) calm.step(0.01);
  assert.ok(calm.history.at(-1)! < 1, `loss ${calm.history.at(-1)}`);
  assert.ok(Math.min(...calm.confidence()) > 0.1);
  const wild = new OneSentenceTrainer(ids, 1024);
  for (let i = 0; i < 40; i++) wild.step(1);
  assert.ok(wild.history.at(-1)! > calm.history.at(-1)! + 1, `loss ${wild.history.at(-1)}`);
});

test('vectors, attention and sampling are well formed', () => {
  const near = nearestWords(model, bpe, wordToken(bpe, 'my')!);
  assert.equal(near.length, 6);
  assert.ok(near[0].similarity <= 1.0001 && near[0].similarity >= near[5].similarity);
  const ids = Array.from(bpe.encode('My lord, the king is come'));
  const weights = attentionAt(model, ids, ids.length - 1);
  assert.ok(Math.abs(weights.reduce((a, b) => a + b, 0) - 1) < 1e-6);
  const logits = nextLogits(model, ids);
  assert.ok(Math.max(...softmax(logits, 0.3)) > Math.max(...softmax(logits, 1.5)));
});

test('goals and advice follow the player\'s real results', () => {
  const run = (over: object) => ({ id: 'a', name: 'Ada', bestValLoss: 4.9, bestStep: 250, steps: 1500, trainTokens: 50_000, pages: 50, bigramLoss: 4.95, trainedAt: 1, tokenizerId: 't', ...over });
  assert.deepEqual(labGoals([], []).map((g) => g.done), [false, false, false, false, false]);
  const two = [run({}), run({ id: 'b', bestValLoss: 4.6, trainTokens: 120_000, trainedAt: 2 })];
  assert.deepEqual(labGoals(two, []).map((g) => g.done), [true, true, true, true, false]);
  assert.match(nextExperiment([run({})]), /more pages/);
  assert.match(nextExperiment([run({ bestStep: 1500 })]), /more steps/i);
});
