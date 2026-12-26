import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { REACTOR_PUZZLES, drawPuzzles, MINES, HAUNTED_ABOVE_BITS } from '../packages/game-core/src/index.ts';
import { getTerrainHeight, getTerrainSlope, WATER_LEVEL } from '../packages/engine/src/terrain/noise.ts';
import { ByteBPE, TinyGPT, unpackInt8BlockCheckpoint, getValText } from '../packages/ml-core/src/index.ts';
import { bitsPerChar, examTexts, hauntingsFrom } from '../apps/game/src/ghosts.ts';
import type { PlayerModel } from '../packages/ml-core/src/index.ts';
import type { MineId } from '../packages/game-core/src/index.ts';

const measureHauntings = (model: PlayerModel, plays: string, banished: Partial<Record<MineId, string>>) => {
  const texts = examTexts(plays);
  return hauntingsFrom({ forest: bitsPerChar(model, texts.forest), swamp: bitsPerChar(model, texts.swamp), ruins: bitsPerChar(model, texts.ruins) }, model.id, banished);
};

test('every puzzle looks back: its key comes before its query, and both are real words', () => {
  for (const p of REACTOR_PUZZLES) {
    const label = p.words.join(' ');
    assert.ok(p.key < p.query, label);
    assert.ok(p.words[p.query] && p.words[p.key], label);
    assert.ok(p.words.length >= 5 && p.words.length <= 9, `${label} must fit around the arena`);
    assert.notEqual(p.words[p.key], p.words[p.query], label);
  }
  for (const m of MINES) assert.ok(REACTOR_PUZZLES.filter((p) => p.mine === m.id).length >= 3, `${m.id} has enough sentences for a fight`);
  const three = drawPuzzles(3, 'swamp', () => 0.3);
  assert.equal(new Set(three).size, 3);
  assert.ok(three.every((p) => p.mine === 'swamp'));
});

test('every ghost arena is open, dry and level', () => {
  for (const m of MINES) {
    assert.ok(Math.hypot(m.arena.x - m.x, m.arena.z - m.z) < m.radius, `${m.id}: the arena is part of the mine`);
    for (let a = 0; a < 360; a += 20) {
      for (const r of [0, 6, 9, 12]) {
        const [x, z] = [m.arena.x + Math.cos((a * Math.PI) / 180) * r, m.arena.z + Math.sin((a * Math.PI) / 180) * r];
        assert.ok(getTerrainHeight(x, z) > WATER_LEVEL + 0.3 && getTerrainSlope(x, z) < 0.45, `${m.id} at ${x.toFixed(0)}, ${z.toFixed(0)}`);
      }
    }
  }
});

const bpe = ByteBPE.fromJSON(readFileSync('apps/game/public/data/bpe_1024.json', 'utf8'));
const pebble = unpackInt8BlockCheckpoint(new Uint8Array(readFileSync('apps/game/public/assets/elder_pebble_int8.bin')));
const model = {
  id: 'pebble', name: 'Pebble', config: pebble.manifest.config, tokenizerJson: bpe.toJSON(), tokenizerId: 'bpe1024-v2', params: pebble.weights.length,
  bestValLoss: 4, bestStep: 1, steps: 1, trainTokens: 1, pages: 1, backend: 'cpu-wasm' as const, trainedAt: 1, weights: pebble.weights
};
const plays = getValText().replace(/\r\n/g, '\n').slice(90_000, 90_800);

test('ghosts follow real surprise: a model of plays reads plays but not Python or wiki markup', () => {
  const h = measureHauntings(model, plays, {});
  const bits = Object.fromEntries(h.map((x) => [x.mine, x.bits]));
  assert.ok(bits.forest < HAUNTED_ABOVE_BITS, `plays: ${bits.forest.toFixed(2)}`);
  assert.ok(bits.swamp > HAUNTED_ABOVE_BITS && bits.ruins > HAUNTED_ABOVE_BITS, `python ${bits.swamp.toFixed(2)}, wiki ${bits.ruins.toFixed(2)}`);
  assert.deepEqual(h.map((x) => x.haunted), [false, true, true]);
  assert.ok(Math.abs(bitsPerChar(model, plays) - bits.forest) < 1e-9);
});

test('a banished ghost stays away from that model only', () => {
  assert.equal(measureHauntings(model, plays, { swamp: 'pebble' }).find((h) => h.mine === 'swamp')!.haunted, false);
  assert.equal(measureHauntings({ ...model, id: 'other' }, plays, { swamp: 'pebble' }).find((h) => h.mine === 'swamp')!.haunted, true);
});
