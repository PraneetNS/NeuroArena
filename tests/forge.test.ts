import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ByteBPE } from '../packages/ml-core/src/tokenizers/bpe.ts';
import { compare, forgeTokenizer, longestPieces, piecesPerChar } from '../packages/ui/src/forge/forgeCore.ts';
import { ANVIL_COSTS, ANVIL_LIMITS, FORGE_SIZES, loadForgedTokenizer, loadMinesProgress, mineTexts, packSpeed, saveForgedTokenizer, strikeCost, upgradeAnvil } from '../packages/game-core/src/index.ts';

const standard = ByteBPE.fromJSON(readFileSync('apps/game/public/data/bpe_1024.json', 'utf8'));
const plays = mineTexts('forest').slice(0, 60);
const python = mineTexts('swamp').join('\n\n');

test('the Forge makes a real tokenizer of the size asked for, and it reads text back exactly', () => {
  for (const size of [320, 1024, 2048]) {
    const bpe = forgeTokenizer(plays, size);
    assert.ok(bpe.vocabSize <= size && bpe.vocabSize > size * 0.9, `${bpe.vocabSize} for ${size}`);
    const text = 'def total(values):\n    return sum(values) # Ünïcode too';
    assert.equal(bpe.decode(bpe.encode(text)), text);
    assert.equal(ByteBPE.fromJSON(bpe.toJSON()).encode(text).join(), bpe.encode(text).join());
  }
  assert.throws(() => forgeTokenizer(['too short'], 512), /at least 20,000/);
});

test('more pieces mean shorter sequences, and forging on Python cuts Python best', () => {
  const small = forgeTokenizer(plays, 320);
  const big = forgeTokenizer(plays, 2048);
  assert.ok(piecesPerChar(big, plays[0]) < piecesPerChar(small, plays[0]));
  const withCode = forgeTokenizer([...plays.slice(0, 30), ...mineTexts('swamp')], 1024);
  const [m] = compare(standard, withCode, [{ label: 'Python', text: python }]);
  assert.ok(m.forged < m.standard * 0.8, `${m.forged.toFixed(3)} against ${m.standard.toFixed(3)}`);
  for (const word of [' return', ' self', 'def']) assert.equal(withCode.encode(word).length, 1, `"${word}" became one piece`);
  assert.ok(longestPieces(withCode).length > 0);
});

test('the trade-off is real: fewer pieces cost less stamina, more pieces weigh more', () => {
  assert.ok(strikeCost(0.35, false) < strikeCost(0.55, false));
  assert.ok(strikeCost(9, false) <= 40, 'a strike never costs more than the stamina bar can recover in reasonable time');
  assert.ok(packSpeed(2048) < packSpeed(1024) && packSpeed(1024) < packSpeed(256) && packSpeed(256) === 1);
  assert.ok(packSpeed(2048) >= 0.88);
});

test('the Anvil only grows with enough ingots, and sizes respect its limit', () => {
  const p = loadMinesProgress();
  p.ingots = ANVIL_COSTS[0] - 1;
  assert.equal(upgradeAnvil(p), false);
  p.ingots = ANVIL_COSTS.reduce((a, b) => a + b, 0);
  for (let i = 0; i < ANVIL_COSTS.length; i++) assert.ok(upgradeAnvil(p));
  assert.equal(upgradeAnvil(p), false);
  assert.equal(p.ingots, 0);
  assert.equal(ANVIL_LIMITS[p.anvilLevel], Math.max(...FORGE_SIZES));
});

test('a saved tokenizer comes back, and a damaged one is ignored', () => {
  const store = new Map<string, string>();
  globalThis.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } as Storage;
  const bpe = forgeTokenizer(plays, 512);
  saveForgedTokenizer({ json: bpe.toJSON(), vocabSize: bpe.vocabSize, pages: 60 });
  assert.equal(loadForgedTokenizer()?.vocabSize, bpe.vocabSize);
  store.set('na_forged_bpe_v1', '{"json":"x","vocabSize":99999}');
  assert.equal(loadForgedTokenizer(), null);
  saveForgedTokenizer(null);
  assert.equal(loadForgedTokenizer(), null);
});

test('with more pages than the Forge melts, every page still shapes the merges', () => {
  const words = ['zebrawhisker', 'quillfeather', 'mossbeacon'];
  // A word that appears only in the last pages must still become a single piece.
  const pages = [...Array.from({ length: 200 }, (_, i) => plays[i % plays.length]), ...Array.from({ length: 30 }, () => `${words.join(' ')} `.repeat(40))];
  assert.ok(pages.reduce((n, p) => n + p.length, 0) > 250_000);
  const bpe = forgeTokenizer(pages, 1024);
  for (const w of words) assert.equal(bpe.encode(` ${w}`).length, 1, w);
});
