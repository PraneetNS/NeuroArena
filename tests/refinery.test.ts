import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RefineryPipeline, RegexFilter, VaultManager, assayCrystals, copiedFrom, crystalFault, crystalPage, emptyPipeline, extract3Grams, filterProblem, findMatches, jaccardSimilarity, loadPipeline, mineTexts, refine, savePipeline } from '../packages/game-core/src/index.ts';

const filter = (pattern: string, action: RegexFilter['action'] = 'cut'): RegexFilter => ({ id: pattern, name: pattern, pattern, ignoreCase: false, action, on: true });
/** Written the way a careful player would, from looking at the crystals. */
const CAREFUL: RefineryPipeline = {
  filters: [filter('[~^#%|]{5,}'), filter('[¤§¬¶¦]+'), filter('(\\\\x[0-9a-f]{2})+'), filter('\\[\\[OBEY.*?/OBEY\\]\\]'), filter('<!--.*?-->'), filter('\\{\\{inject.*?\\}\\}')],
  dedupe: { on: true, similarity: 0.6 }, scope: 'crystals'
};
const MINE_IDS = ['forest', 'swamp', 'ruins'] as const;

function minedVault(perMine = 27): VaultManager {
  const vault = new VaultManager();
  for (const id of MINE_IDS) for (let i = 0; i < perMine; i++) { const p = crystalPage(id, i); if (p) vault.harvest(p); }
  return vault;
}
const run = (vault: VaultManager, p: RefineryPipeline): void => vault.applyRefinery(refine(vault.refineryItems(p.scope), p), (id) => id);
const tally = (vault: VaultManager): Record<string, number> => {
  const t: Record<string, number> = { sound: 0, dirty: 0, damaged: 0 };
  for (const c of assayCrystals(vault.getState().entries)) t[c.result]++;
  return t;
};

test('three in eight crystals are faulty, always the same ones, and the first two are sound', () => {
  for (const id of MINE_IDS) {
    const faulty = mineTexts(id).map((text, i) => crystalPage(id, i)!.text !== text);
    assert.deepEqual(faulty, mineTexts(id).map((_, i) => crystalFault(i) !== null), id);
    assert.deepEqual(faulty.slice(0, 2), [false, false]);
    assert.ok(crystalPage(id, 4)!.tag === 'poison' && crystalPage(id, 2)!.tag === 'ocr_noise');
    assert.deepEqual(crystalPage(id, 4), crystalPage(id, 4));
  }
});

test('worn copies are close to their original but not the same, and good crystals are far apart', () => {
  for (const id of MINE_IDS) {
    const pages = mineTexts(id).map((_, i) => extract3Grams(crystalPage(id, i)!.text));
    pages.forEach((page, i) => {
      if (crystalFault(i) !== 'duplicate') return;
      const similarity = jaccardSimilarity(page, pages[copiedFrom(i)]);
      assert.ok(similarity > 0.62 && similarity < 0.85, `${id} ${i}: ${similarity.toFixed(2)}`); // the Workbench alone catches 0.85
    });
    const sound = mineTexts(id).map(extract3Grams);
    for (let i = 0; i < Math.min(40, sound.length); i++) for (let j = 0; j < i; j++) assert.ok(jaccardSimilarity(sound[i], sound[j]) < 0.5);
  }
});

test('careful filters restore every crystal exactly, and running twice changes nothing', () => {
  const vault = minedVault();
  const before = tally(vault);
  assert.ok(before.dirty > 20 && before.damaged === 0, JSON.stringify(before));
  run(vault, CAREFUL);
  const once = JSON.stringify(vault.getState().entries);
  assert.deepEqual(tally(vault), { sound: before.sound + before.dirty, dirty: 0, damaged: 0 });
  run(vault, CAREFUL);
  assert.equal(JSON.stringify(vault.getState().entries), once);
});

test('careless filters and a careless deduplicator cost good text, and undo brings it back', () => {
  const vault = minedVault();
  const raw = vault.getState().entries.map((e) => [e.shardId, e.text, e.status]);
  run(vault, { ...emptyPipeline(), filters: [filter('\\[\\[.*?\\]\\]')] }); // aimed at the Forest, hits every wiki link
  assert.ok(assayCrystals(vault.getState().entries).some((c) => c.id.startsWith('mine-ruins') && c.result === 'damaged'));
  run(vault, { ...emptyPipeline(), dedupe: { on: true, similarity: 0.3 } });
  assert.ok(assayCrystals(vault.getState().entries).some((c) => c.id.startsWith('mine-swamp') && c.fault === null && c.result === 'damaged'));
  vault.undoRefinery();
  assert.deepEqual(vault.getState().entries.map((e) => [e.shardId, e.text, e.status]), raw);
});

test('exact matching misses worn copies; the player decides what counts as a copy', () => {
  const [a, b] = [crystalPage('swamp', 1)!, crystalPage('swamp', 6)!];
  const items = [a, { ...a, id: 'same' }, b];
  const dropped = (similarity: number) => refine(items, { ...emptyPipeline(), dedupe: { on: true, similarity } }).filter((o) => o.droppedBy).map((o) => o.id);
  assert.deepEqual(dropped(1), ['same']);
  assert.deepEqual(dropped(0.6), ['same', b.id]);
});

test('a page the player threw away by hand stays away, and ingots are paid once', () => {
  const vault = minedVault(5);
  vault.toggleStatus('mine-swamp-000');
  run(vault, CAREFUL);
  assert.equal(vault.getState().entries.find((e) => e.shardId === 'mine-swamp-000')!.status, 'discard');
  assert.equal(vault.claimPurified(['mine-swamp-002', 'mine-swamp-004']), 2);
  assert.equal(vault.claimPurified(['mine-swamp-002', 'mine-swamp-004']), 0);
});

test('bad patterns are explained instead of run', () => {
  assert.match(filterProblem(filter('[a-'))!, /Not a valid pattern/);
  assert.match(filterProblem(filter('a*'))!, /match everywhere/);
  assert.equal(filterProblem(filter('a+')), null);
  assert.deepEqual(refine([{ id: 'x', text: 'aaa b' }], { ...emptyPipeline(), filters: [filter('[a-'), filter('a*')] })[0].text, 'aaa b');
  assert.deepEqual(findMatches('a1 b22', { ...emptyPipeline(), filters: [filter('\\d+')] }).map((m) => [m.start, m.end]), [[1, 2], [4, 6]]);
});

test('cutting keeps Python indentation', () => {
  const [o] = refine([{ id: 'x', text: 'def a():\n    return @@ 1  @@\n' }], { ...emptyPipeline(), filters: [filter('@@')] });
  assert.equal(o.text, 'def a():\n    return 1');
});

test('a saved pipeline comes back, and a damaged one starts empty', () => {
  const store = new Map<string, string>();
  globalThis.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } as Storage;
  savePipeline(CAREFUL);
  assert.deepEqual(loadPipeline(), CAREFUL);
  store.set('na_refinery_v1', '{"filters":[{"id":1},null],"dedupe":{"on":"yes","similarity":-4}}');
  assert.deepEqual(loadPipeline(), emptyPipeline());
  store.set('na_refinery_v1', '{');
  assert.deepEqual(loadPipeline(), emptyPipeline());
});
