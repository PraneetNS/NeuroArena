import { test } from 'node:test';
import assert from 'node:assert/strict';
import { importSaveFile } from '../apps/game/src/landing/dataSafety.ts';
import { getPlayerId } from '../packages/ml-core/src/playerModel.ts';
import { WORLD_CORPUS_VERSION } from '../packages/game-core/src/data/worldVersion.ts';

const store = new Map<string, string>();
globalThis.localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k)
} as Storage;
const save = (data: unknown) => importSaveFile(new File([JSON.stringify({ version: 2, app: 'NeuroArena', worldVersion: WORLD_CORPUS_VERSION, data })], 'save.json'));

test('settings that are not text are refused before anything is replaced', async () => {
  store.set('na_settings', 'mine');
  for (const data of ['na_settings', ['x'], { na_settings: { a: 1 } }, { na_settings: 'theirs', na_other: 5 }]) {
    const result = await save(data);
    assert.equal(result.success, false, JSON.stringify(data));
    assert.match(result.error!, /Nothing was changed/);
  }
  assert.deepEqual([...store], [['na_settings', 'mine']]);
});

test('a good save restores the game\'s keys, and only those', async () => {
  const result = await save({ na_settings: 'theirs', na_player_id: 'abc', someone_elses_key: 'x' });
  assert.ok(result.success);
  assert.equal(store.get('na_settings'), 'theirs');
  assert.ok(!store.has('someone_elses_key'));
  assert.equal(getPlayerId(), 'abc', 'restored models stay the player\'s own');
});

test('a quota failure rolls back settings already restored', async () => {
  const old = [...store];
  const original = localStorage.setItem;
  localStorage.setItem = (key, value) => {
    if (key === 'na_too_large') throw new DOMException('Out of space', 'QuotaExceededError');
    original(key, value);
  };
  try {
    const result = await save({ na_new: 'new', na_settings: 'replacement', na_too_large: 'too large' });
    assert.equal(result.success, false);
    assert.equal(result.keyCount, 0);
    assert.deepEqual(Object.fromEntries(store), Object.fromEntries(old));
  } finally {
    localStorage.setItem = original;
  }
});
