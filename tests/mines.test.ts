import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MINES, REGIONS, createWorldState, crystalPage, isMined, mineTexts, mineExam, loadMinesProgress, saveMinesProgress } from '../packages/game-core/src/index.ts';
import { MINE_FOOTPRINTS, WATER_LEVEL, getTerrainHeight, getTerrainSlope } from '../packages/engine/src/terrain/noise.ts';
import { getTrainText } from '../packages/ml-core/src/index.ts';

test('the engine draws the mines where the game puts them', () => {
  assert.deepEqual(MINE_FOOTPRINTS.map((m) => ({ ...m })), MINES.map((m) => ({ id: m.id, x: m.x, z: m.z, radius: m.radius })));
});

test('every mine stands on dry, walkable ground away from the regions and the clearing', () => {
  for (const m of MINES) {
    for (let a = 0; a < 360; a += 20) {
      for (const r of [0, 10, 20, 26]) {
        const [x, z] = [m.x + Math.cos((a * Math.PI) / 180) * r, m.z + Math.sin((a * Math.PI) / 180) * r];
        assert.ok(getTerrainHeight(x, z) > WATER_LEVEL + 0.5, `${m.id}: water at ${x.toFixed(0)}, ${z.toFixed(0)}`);
        assert.ok(getTerrainSlope(x, z) < 0.5, `${m.id}: too steep at ${x.toFixed(0)}, ${z.toFixed(0)}`);
      }
    }
    for (const r of REGIONS) assert.ok(Math.hypot(m.x - r.center.x, m.z - r.center.z) > r.radius * 0.6, `${m.id} overlaps ${r.id}`);
    assert.ok(Math.hypot(m.x, m.z - 10) > 120, `${m.id} is too close to the clearing`);
  }
});

test('mines add text without changing a single page of the canonical world', () => {
  const before = createWorldState(42).shards.map((s) => `${s.id}|${s.tag}|${s.text.length}`).join();
  for (const m of MINES) assert.ok(mineTexts(m.id).length >= 20, `${m.id} has ${mineTexts(m.id).length} crystals`);
  assert.equal(createWorldState(42).shards.map((s) => `${s.id}|${s.tag}|${s.text.length}`).join(), before);
});

test('each crystal has a stable, unique id and the right kind of text', () => {
  const ids = new Set<string>();
  for (const m of MINES) {
    mineTexts(m.id).forEach((_, i) => {
      const page = crystalPage(m.id, i)!;
      assert.ok(isMined(page.sourceId) && !ids.has(page.id), page.id);
      ids.add(page.id);
      assert.deepEqual(crystalPage(m.id, i), page);
    });
    assert.equal(crystalPage(m.id, mineTexts(m.id).length), null);
  }
  assert.ok(mineTexts('swamp').every((t) => /\bdef |\bclass /.test(t)));
  assert.ok(mineTexts('ruins').every((t) => /^== .+ ==$/m.test(t) && /\[\[/.test(t)));
});

test('no mine gives away the text used to judge models', () => {
  for (const m of ['swamp', 'ruins'] as const) {
    const exam = mineExam(m).split('\n').filter((l) => l.trim().length > 25 && !l.startsWith('[[Category')); // a shared footer gives nothing away
    const all = mineTexts(m).join('\n');
    for (const line of exam) assert.ok(!all.includes(line), `${m}: "${line}" is in a crystal`);
  }
  // The Forest's plays are training text, never the held-out ones.
  const train = getTrainText().replace(/\r\n/g, '\n');
  for (const page of mineTexts('forest').slice(0, 20)) assert.ok(train.includes(page.slice(200, 320)));
});

test('progress survives damage', () => {
  const store = new Map<string, string>();
  globalThis.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } as Storage;
  store.set('na_mines_v1', '{"mined":{"swamp":"lots","ruins":-4,"forest":3.7},"visited":["swamp","moon"],"ingots":1e99}');
  const p = loadMinesProgress();
  assert.deepEqual(p.mined, { forest: 3, swamp: 0, ruins: 0 });
  assert.deepEqual(p.visited, ['swamp']);
  assert.equal(p.ingots, 1e6);
  store.set('na_mines_v1', 'not json');
  assert.deepEqual(loadMinesProgress().mined, { forest: 0, swamp: 0, ruins: 0 });
  p.mined.ruins = 5;
  saveMinesProgress(p);
  assert.equal(loadMinesProgress().mined.ruins, 5);
});
