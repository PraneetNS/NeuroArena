import assert from 'node:assert/strict';
import test from 'node:test';
import { en } from '../apps/game/src/interface/en.js';
import { CODEX_ENTRIES } from '../packages/game-core/src/tutorial/codexData.js';
import hi from '../apps/game/src/interface/hi.js';
import { translator } from '../apps/game/src/interface/translate.js';

test('Hindi covers every English message and preserves its placeholders', () => {
  assert.deepEqual(Object.keys(hi).sort(), Object.keys(en).sort());
  const fields = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
  for (const key of Object.keys(en) as (keyof typeof en)[]) {
    assert.ok(hi[key].trim(), key);
    assert.deepEqual(fields(hi[key]), fields(en[key]), key);
  }
});

test('missing translations fall back to English and substitutions stay literal', () => {
  const t = translator({ settings: hi.settings });
  assert.equal(t('settings'), 'सेटिंग्स');
  assert.equal(t('enter'), en.enter);
  assert.equal(t('challengesYou', { name: '$& {name}' }), '$& {name} challenges you');
  assert.equal(translator(hi)('usingSpace', { space: '5 MB' }), '5 MB जगह इस्तेमाल हुई है।');
});

test('command palette covers every Codex title and category in both languages', () => {
  for (const { id, title, category } of Object.values(CODEX_ENTRIES)) {
    assert.equal(en[`codex_${id}`], title);
    assert.equal(en[`category_${id}`], category);
    assert.notEqual(hi[`codex_${id}`], title);
    assert.notEqual(hi[`category_${id}`], category);
  }
});
