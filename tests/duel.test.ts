import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ByteBPE, TinyGPT, Xoshiro128StarStar, unpackInt8BlockCheckpoint } from '../packages/ml-core/src/index.ts';
import { labGoals, makeGuessRound, nextExperiment, openDuelRound } from '../packages/ui/src/lab/labCore.ts';
import { DUEL_ROUNDS, Duel, cleanName, corpusFingerprint, decodeDuel, duelFits, duelFromHash, duelUrl, encodeDuel, isLocalAddress } from '../packages/ui/src/lab/duelLink.ts';

const bpe = ByteBPE.fromJSON(readFileSync('apps/game/public/data/bpe_1024.json', 'utf8'));
const unseen = Uint16Array.from(bpe.encode(readFileSync('apps/game/public/data/starter_val_text.txt', 'utf8').replace(/\r\n/g, '\n').slice(0, 160_000)));
const pebble = unpackInt8BlockCheckpoint(new Uint8Array(readFileSync('apps/game/public/assets/elder_pebble_int8.bin')));
const model = new TinyGPT(pebble.manifest.config, 1);
model.params.set(pebble.weights);
const otherModel = new TinyGPT({ ...pebble.manifest.config, dModel: 32, nHeads: 2, dFF: 64, nLayers: 1 }, 9);

function makeDuel(name = 'Priya'): Duel {
  const rng = new Xoshiro128StarStar(11);
  const rounds = Array.from({ length: DUEL_ROUNDS }, () => makeGuessRound(model, bpe, unseen, rng)!);
  return { name, corpus: corpusFingerprint(unseen), hits: [true, false, true, true, false, false, true, true], rounds: rounds.map((r) => ({ at: r.at, options: r.options.map((o) => o.id) })) };
}

test('a friend sees exactly the same lines and choices, whatever model they have', () => {
  const duel = makeDuel();
  const url = duelUrl(duel, 'https://example.org/play?style=comic#old');
  assert.ok(url.startsWith('https://example.org/play#duel=') && url.length < 260, `${url.length} characters`);
  const received = duelFromHash(new URL(url).hash)!;
  assert.deepEqual(received, duel);
  assert.ok(duelFits(received, unseen));
  received.rounds.forEach((round, i) => {
    const mine = openDuelRound(model, bpe, unseen, duel.rounds[i]);
    const theirs = openDuelRound(otherModel, bpe, unseen, round);
    assert.equal(theirs.context, mine.context);
    assert.equal(theirs.answer, mine.answer);
    assert.deepEqual(theirs.options.map((o) => o.text), mine.options.map((o) => o.text));
  });
});

test('damaged, foreign and hostile links are refused without throwing', () => {
  const good = encodeDuel(makeDuel());
  for (const bad of ['', 'x', good.slice(0, -4), good + 'AAAA', 'A'.repeat(5000), '<script>', '%00', good.replace(/^./, 'z')]) assert.equal(decodeDuel(bad), null, bad.slice(0, 20));
  assert.equal(duelFromHash('#workbench'), null);
  const rng = new Xoshiro128StarStar(5);
  for (let i = 0; i < 3000; i++) {
    const k = Math.floor(rng.nextFloat() * good.length);
    const changed = decodeDuel(good.slice(0, k) + 'AZaz09-_'[i % 8] + good.slice(k + 1));
    if (changed) duelFits(changed, unseen); // may be refused, must not throw
  }
  const wrongAnswer = makeDuel();
  wrongAnswer.rounds[3].options = [1, 2, 3, 4];
  assert.ok(!duelFits(decodeDuel(encodeDuel(wrongAnswer))!, unseen));
  const outside = makeDuel();
  outside.rounds[0].at = 0xffffff;
  assert.ok(!duelFits(decodeDuel(encodeDuel(outside))!, unseen));
  assert.ok(!duelFits(makeDuel(), unseen.subarray(0, 40_000)), 'text from another version of the game');
});

test('the right answer is not found more often in one place', () => {
  const rng = new Xoshiro128StarStar(21);
  const places = [0, 0, 0, 0];
  for (let i = 0; i < 200; i++) {
    const round = makeGuessRound(model, bpe, unseen, rng)!;
    places[round.options.findIndex((o) => o.id === round.answer)]++;
  }
  assert.ok(places.every((n) => n > 30 && n < 70), places.join());
});

test('names are short, single-line and visible', () => {
  assert.equal(cleanName('  Zoë \n\u202E  the\u200B Great '), 'Zoë the Great');
  assert.equal([...cleanName('🦊'.repeat(50))].length, 20);
  assert.equal(decodeDuel(encodeDuel(makeDuel('🦊'.repeat(50))))!.name, '🦊'.repeat(20));
  assert.equal(decodeDuel(encodeDuel(makeDuel('\u200B')))!.name, 'A friend');
  assert.ok(isLocalAddress('localhost:3000') && !isLocalAddress('neuroarena.app'));
});

test('a friend\'s model does not count as the player\'s own progress', () => {
  const friend = { id: 'f', name: 'Bo', bestValLoss: 4.1, bestStep: 1500, steps: 1500, trainTokens: 200_000, pages: 200, bigramLoss: 4.9, trainedAt: 9, tokenizerId: 't', imported: true };
  assert.ok(labGoals([friend], []).every((g) => !g.done));
  assert.match(nextExperiment([friend]), /Collect about 50 pages/);
});
