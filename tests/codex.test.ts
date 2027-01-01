import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CODEX_ENTRIES } from '../packages/game-core/src/tutorial/codexData.ts';
import { codexCategoryParts, filterCodexEntries } from '../packages/game-core/src/tutorial/codexSearch.ts';

const entries = Object.values(CODEX_ENTRIES);
const ids = (filter: Parameters<typeof filterCodexEntries>[1]) => filterCodexEntries(entries, filter).map((entry) => entry.id);

test('an empty Codex search keeps every entry in order', () => {
  for (const query of ['', '   ']) assert.deepEqual(filterCodexEntries(entries, { query }), entries);
});

test('Codex search looks in titles, categories and text, whatever the case', () => {
  assert.ok(ids({ query: 'LOGIT lens' }).includes('logit_lens'), 'title');
  assert.ok(ids({ query: 'benchmarks' }).includes('baseline'), 'category');
  const { id, paragraphs, title, category } = CODEX_ENTRIES.token;
  const word = paragraphs.join(' ').match(/[a-z]{6,}/g)!.find((w) => !`${title} ${category}`.toLowerCase().includes(w))!;
  assert.ok(ids({ query: word }).includes(id), `text: ${word}`);
});

test('every word of a Codex search has to match, in any order and anywhere in the entry', () => {
  assert.deepEqual(ids({ query: 'sampling temperature' }), ids({ query: ' temperature   sampling ' }));
  assert.ok(ids({ query: 'temperature modulation' }).includes('temperature'), 'one word from the title, one from the category');
  assert.deepEqual(ids({ query: 'temperature zzzz' }), []);
});

test('the chapter filter keeps one chapter and combines with the search', () => {
  const inference = ids({ chapter: 'Inference' });
  assert.ok(inference.length > 0 && inference.length < entries.length);
  assert.ok(inference.every((id) => CODEX_ENTRIES[id].category.startsWith('Inference //')));
  const both = ids({ chapter: 'Inference', query: 'temperature' });
  assert.ok(both.includes('temperature') && both.every((id) => inference.includes(id)));
  assert.deepEqual(ids({ chapter: 'Craft', query: 'perplexity' }), []);
});

test('every Codex category has a chapter and a topic', () => {
  assert.deepEqual(codexCategoryParts('OPTIMIZATION // METRICS'), ['Optimization', 'Metrics']);
  for (const { id, category } of entries) assert.equal(codexCategoryParts(category).filter(Boolean).length, 2, id);
});
