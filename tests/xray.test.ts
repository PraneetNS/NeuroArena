import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ByteBPE, TinyGPT, unpackInt8BlockCheckpoint } from '../packages/ml-core/src/index.ts';
import { GATE_LOCKS, readLock } from '../packages/ui/src/xray/gateCore.ts';

const bpe = ByteBPE.fromJSON(readFileSync('apps/game/public/data/bpe_1024.json', 'utf8'));
const pebble = unpackInt8BlockCheckpoint(new Uint8Array(readFileSync('apps/game/public/assets/elder_pebble_int8.bin')));
const trained = new TinyGPT(pebble.manifest.config, 1);
trained.params.set(pebble.weights);
const untrained = new TinyGPT(pebble.manifest.config, 7);

test('the goggles see real attention: every head looks only back, and its weights add up to one', () => {
  for (const lock of GATE_LOCKS) {
    const r = readLock(trained, bpe, lock);
    assert.equal(r.attention.length, trained.config.nLayers);
    for (const layer of r.attention) {
      assert.equal(layer.length, trained.config.nHeads);
      for (const head of layer) {
        head.forEach((row, q) => {
          assert.ok(Math.abs(row.reduce((a, b) => a + b, 0) - 1) < 1e-5);
          row.forEach((v, k) => { if (k > q) assert.ok(v < 1e-9, 'a head looked ahead'); });
        });
      }
    }
  }
});

test('the locks get stricter, a trained model opens the first ones, and a random one opens none', () => {
  assert.deepEqual(GATE_LOCKS.map((l) => l.within), [5, 2, 1]);
  const opened = GATE_LOCKS.map((lock) => readLock(trained, bpe, lock));
  assert.ok(opened[0].open && opened[1].open, opened.map((r) => r.rank).join(','));
  assert.ok(!opened[2].open, 'the last lock needs a better-trained model');
  for (const lock of GATE_LOCKS) assert.ok(!readLock(untrained, bpe, lock).open, lock.prompt);
});

test('guesses are whole words, best first, and the answer is ranked honestly', () => {
  const r = readLock(trained, bpe, GATE_LOCKS[2]);
  assert.equal(r.guesses.length, 5);
  assert.ok(r.guesses.every((g, i) => /^[A-Za-z]{2,}$/.test(g.word) && (i === 0 || g.p <= r.guesses[i - 1].p)));
  assert.ok(r.rank > 1 && r.pAnswer > 0 && r.pAnswer < r.guesses[0].p);
});
