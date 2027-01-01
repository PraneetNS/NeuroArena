import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { createApp } from '../apps/server/src/app.ts';
import { Db, migrate, openPglite } from '../apps/server/src/db.ts';
import { cleanScore } from '../apps/server/src/validate.ts';
import { ONLINE_ACCOUNT_KEY, SaveBundle, buildSave, importSaveFile } from '../apps/game/src/landing/dataSafety.ts';
import { OnlineError, createAccount, deleteAccount, leaveAccount, loadAccount, loadOnline, modelRankings, onlineSave, openAccount, packSave, postModel, postScore, rename, saveOnline, scoreRankings } from '../apps/game/src/online/onlineClient.ts';
import { WORLD_CORPUS_VERSION, crystalFault, mineTexts } from '../packages/game-core/src/index.ts';
import type { PlayerModelInfo } from '../packages/ml-core/src/index.ts';
import { ByteBPE, TinyGPT, encodePlayerModel } from '../packages/ml-core/src/index.ts';

/** Just enough of IndexedDB for pages and models: databases of one store each, keyed by the record's id. */
function fakeIndexedDB(): IDBFactory {
  const stores = new Map<string, Map<string, any>>();
  const open = (name: string): unknown => {
    const request: any = {};
    const db = {
      createObjectStore: () => ({ createIndex() {} }), close() {},
      transaction: () => {
        const rows = stores.get(name)!;
        const tx: any = {
          objectStore: () => ({
            getAll: () => ({ result: [...rows.values()] }), clear: () => { rows.clear(); return {}; },
            put: (row: any) => { rows.set(row.shardId ?? row.id, structuredClone(row)); return {}; }
          })
        };
        setTimeout(() => tx.oncomplete?.(), 0);
        return tx;
      }
    };
    setTimeout(() => {
      request.result = db;
      if (!stores.has(name)) { stores.set(name, new Map()); request.onupgradeneeded?.(); }
      request.onsuccess?.();
    }, 0);
    return request;
  };
  return { open } as unknown as IDBFactory;
}

/** Each computer has its own storage; the real service answers without a network. */
class Computer {
  readonly indexedDB = fakeIndexedDB();
  private readonly store = new Map<string, string>();
  get length(): number { return this.store.size; }
  key(i: number): string | null { return [...this.store.keys()][i] ?? null; }
  getItem(k: string): string | null { return this.store.get(k) ?? null; }
  setItem(k: string, v: string): void { this.store.set(k, String(v)); }
  removeItem(k: string): void { this.store.delete(k); }
}
const use = (c: Computer): void => {
  globalThis.localStorage = c as unknown as Storage;
  globalThis.indexedDB = c.indexedDB;
};
const page = (id: string) => ({ shardId: id, text: `The text of ${id}`, status: 'keep', sourceId: 's', regionId: 'r', collectedTime: 1 });
const putPages = (...ids: string[]) => importSaveFile(new Blob([JSON.stringify({ version: 2, app: 'NeuroArena', worldVersion: WORLD_CORPUS_VERSION, data: {}, vault: ids.map(page) })]));
const pages = async (): Promise<string[]> => (await buildSave()).vault!.map((e: any) => e.shardId);
const rejectsWith = (status: number) => (err: unknown): boolean => err instanceof OnlineError && err.status === status;

let db: Db;
const realFetch = globalThis.fetch;
before(async () => {
  db = await openPglite();
  await migrate(db);
  const app = createApp({ db, allowedOrigins: [] });
  globalThis.fetch = (async (url: string, init?: RequestInit) => app.request(url, init)) as typeof fetch;
});
after(async () => { globalThis.fetch = realFetch; await db.close(); });

test('a save made on one computer continues on another, and neither overwrites the other unasked', async () => {
  const [home, school] = [new Computer(), new Computer()];
  use(home);
  localStorage.setItem('na_settings', 'from home');
  await putPages('one', 'two');
  const { token } = await createAccount('Traveller');
  await saveOnline();

  use(school);
  localStorage.setItem('na_settings', 'from school');
  await putPages('three');
  assert.ok(await openAccount(`  ${token.toUpperCase().match(/.{8}/g)!.join(' ')} `), 'spaces and capitals in a copied code do not matter');
  await assert.rejects(saveOnline(), rejectsWith(409));
  await loadOnline();
  assert.equal(localStorage.getItem('na_settings'), 'from home');
  assert.deepEqual(await pages(), ['one', 'two']);
  localStorage.setItem('na_settings', 'more from school');
  await saveOnline();

  use(home);
  await assert.rejects(saveOnline(), rejectsWith(409));
  await saveOnline(true);
  await loadOnline();
  assert.equal(localStorage.getItem('na_settings'), 'from home');
  assert.equal((await onlineSave())!.revision, 3);
});

test('a browser that cannot read its own pages leaves the online save alone', async () => {
  use(new Computer());
  await putPages('precious');
  await createAccount('Unlucky');
  await saveOnline();
  globalThis.indexedDB = { open: () => { throw new Error('the database is damaged'); } } as unknown as IDBFactory;
  await assert.rejects(saveOnline(), rejectsWith(422));
  assert.equal((await onlineSave())!.revision, 1);
});

test('switching accounts cancels an in-flight backup before it can upload', async () => {
  use(new Computer());
  const b = await createAccount('Second profile');
  await createAccount('First profile');
  await putPages('only for the first profile');
  const rejected = assert.rejects(saveOnline(), rejectsWith(401));
  leaveAccount();
  await openAccount(b.token);
  await rejected;
  assert.equal(await onlineSave(), null);
});

test('a model database open error leaves the previous cloud backup alone', async () => {
  const computer = new Computer();
  use(computer);
  await createAccount('Model owner');
  await saveOnline();
  globalThis.indexedDB = { open: (name: string) => {
    if (name !== 'neuroarena_models') return computer.indexedDB.open(name);
    const request = {} as IDBOpenDBRequest;
    queueMicrotask(() => (request.onerror as (() => void) | null)?.());
    return request;
  } } as IDBFactory;
  await assert.rejects(saveOnline(), rejectsWith(422));
  assert.equal((await onlineSave())?.revision, 1);
});

test('a late model restore failure rolls back settings and previously replaced pages', async () => {
  const computer = new Computer();
  use(computer);
  localStorage.setItem('na_settings', 'original');
  await putPages('original-page');
  const config = { vocabSize: 256, dModel: 16, nLayers: 1, nHeads: 1, dFF: 32, contextLen: 8 };
  const weights = new Float32Array(new TinyGPT(config, 4).params);
  const model = encodePlayerModel({
    id: 'restored-model', name: 'Restored model', config, weights, params: weights.length, tokenizerJson: new ByteBPE().toJSON(),
    tokenizerId: 'bpe1024-v2', bestValLoss: 4, bestStep: 1, steps: 1, trainTokens: 128, pages: 1, backend: 'cpu-wasm', trainedAt: 1
  });
  globalThis.indexedDB = { open: (name: string) => {
    if (name !== 'neuroarena_models') return computer.indexedDB.open(name);
    throw new Error('Model database became unavailable');
  } } as IDBFactory;
  const result = await importSaveFile(new Blob([JSON.stringify({
    version: 2, app: 'NeuroArena', worldVersion: WORLD_CORPUS_VERSION, data: { na_settings: 'replacement' },
    vault: [page('replacement-page')], models: [Buffer.from(model).toString('base64')]
  })]));
  assert.equal(result.success, false);
  assert.match(result.error!, /Model database became unavailable/);
  assert.equal(localStorage.getItem('na_settings'), 'original');
  assert.deepEqual(await pages(), ['original-page']);
});

test('the recovery code is never part of a save, and a save cannot replace it', async () => {
  use(new Computer());
  const { token } = await createAccount('Careful');
  localStorage.setItem('na_settings', 'x');
  const bundle = await buildSave();
  assert.equal(bundle.data.na_settings, 'x');
  assert.ok(!JSON.stringify(bundle).includes(token));
  const planted = { ...bundle, worldVersion: WORLD_CORPUS_VERSION, data: { [ONLINE_ACCOUNT_KEY]: '{"name":"Thief","token":"stolen"}' } };
  await importSaveFile(new Blob([JSON.stringify(planted)]));
  assert.equal(loadAccount()!.token, token);
});

test('when a save is too large, the oldest models stay behind', async () => {
  const noise = (): string => randomBytes(30_000).toString('base64');
  const bundle = { version: 2, app: 'NeuroArena', exportedAt: '', data: {}, models: [noise(), noise(), noise()] } as SaveBundle;
  const all = await packSave(bundle);
  assert.equal(all.leftOut, 0);
  const some = await packSave(bundle, Math.floor(all.data.length * 0.75));
  assert.equal(some.leftOut, 1);
  assert.deepEqual(JSON.parse(gunzipSync(some.data).toString()).models, bundle.models!.slice(0, 2));
  await assert.rejects(packSave({ ...bundle, vault: bundle.models }, 5000), rejectsWith(413));
});

test('models and scores reach the rankings under the player\'s current name', async () => {
  use(new Computer());
  await createAccount('Before');
  await postModel({ id: 'run-7', name: 'Brave Verse '.repeat(6), params: 60_288, trainTokens: 9000, backend: 'cpu-wasm' } as PlayerModelInfo, { forest: 3, swamp: 4, ruins: 5 });
  assert.equal(await postScore('purified', 4), 4);
  await rename('After');
  assert.deepEqual((await modelRankings('python', 'spark')).map((r) => [r.player, r.bits]), [['After', 4]]);
  assert.deepEqual(await scoreRankings('purified'), [{ player: 'After', score: 4 }]);
  await deleteAccount();
  assert.equal(loadAccount(), null);
  assert.deepEqual(await scoreRankings('purified'), []);
});

test('a wrong code, a missing account and a missing service are explained', async () => {
  use(new Computer());
  await assert.rejects(openAccount('hello'), rejectsWith(400));
  await assert.rejects(openAccount('0'.repeat(64)), rejectsWith(401));
  assert.equal(loadAccount(), null, 'a refused code is not kept');
  await assert.rejects(saveOnline(), rejectsWith(401));
  const working = globalThis.fetch;
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
  await assert.rejects(createAccount('Nobody'), (err: Error) => rejectsWith(0)(err) && /cannot be reached/.test(err.message));
  globalThis.fetch = working;
  localStorage.setItem(ONLINE_ACCOUNT_KEY, '{');
  assert.equal(loadAccount(), null);
  leaveAccount();
});

test('the service accepts exactly as many purified crystals as the mines hold', () => {
  const faulty = (['forest', 'swamp', 'ruins'] as const).reduce((n, id) => n + mineTexts(id).filter((_, i) => crystalFault(i)).length, 0);
  assert.equal(cleanScore({ game: 'purified', score: faulty }).score, faulty);
  assert.throws(() => cleanScore({ game: 'purified', score: faulty + 1 }));
});
