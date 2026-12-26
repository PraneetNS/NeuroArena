import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TinyGPT } from '../packages/ml-core/src/index.ts';
import {
  AttentionGrid, MAX_BEAMS, MIN_WEIGHT, arcBetween, averageRows, beamOpacity, beamWidth, covers, headHue, pulseSeconds, rowsFor, strongestLinks, windowStart
} from '../packages/ui/src/beams/beamCore.ts';

const model = new TinyGPT({ vocabSize: 64, dModel: 32, nLayers: 2, nHeads: 4, dFF: 64, contextLen: 16 }, 3);
const words = Array.from({ length: 30 }, (_, i) => (i * 7) % 64);
/** The same packing as attention.worker.ts. */
const read = (start: number, end: number): AttentionGrid => {
  const T = end - start, { nLayers: layers, nHeads: heads } = model.config;
  model.forward(words.slice(start, end), 1, T);
  const data = new Float32Array(layers * heads * T * T);
  model.lastCache!.blocks.forEach((b, l) => data.set(b.attnWeights.subarray(0, heads * T * T), l * heads * T * T));
  return { start, T, layers, heads, data };
};
const sum = (row: ArrayLike<number>): number => Array.from(row).reduce((a, b) => a + b, 0);

test('averaging layers and heads keeps a row adding up to one', () => {
  const rows = rowsFor(read(0, 12), 9);
  for (const layer of [null, 0, 1]) for (const head of [null, 0, 3]) {
    const row = averageRows(rows, { layer, head });
    assert.equal(row.length, 9);
    assert.ok(Math.abs(sum(row) - 1) < 1e-5);
  }
  assert.deepEqual(averageRows([], { layer: null, head: null }), []);
});

test('one pass over a text gives the same rows as reading only up to the word', () => {
  const long = averageRows(rowsFor(read(0, 16), 7), { layer: 1, head: 2 });
  const short = averageRows(rowsFor(read(0, 7), 7), { layer: 1, head: 2 });
  long.forEach((w, k) => assert.ok(Math.abs(w - short[k]) < 1e-6));
});

test('a pass answers only for words that saw the same window', () => {
  const grid = read(0, 16);
  assert.ok(covers(grid, 1, 16) && covers(grid, 16, 16));
  assert.ok(!covers(grid, 0, 16) && !covers(grid, 17, 16) && !covers(null, 3, 16));
  assert.equal(windowStart(20, 16), 4);
  assert.ok(covers(read(4, 20), 20, 16) && !covers(read(4, 20), 19, 16));
});

test('links come only from earlier words, strongest first, bounded and above the threshold', () => {
  const links = strongestLinks(averageRows(rowsFor(read(4, 20), 20), { layer: null, head: null }), 20, 4);
  assert.ok(links.length > 0 && links.every((l) => l.from >= 4 && l.from < l.to && l.weight >= MIN_WEIGHT));
  links.forEach((l, i) => assert.ok(i === 0 || l.weight <= links[i - 1].weight));
  assert.equal(strongestLinks(Array(300).fill(0.02), 300).length, MAX_BEAMS);
  assert.deepEqual(strongestLinks([0.5, 0.001, 0.4], 1).map((l) => l.from), [0], 'weak and later words are left out');
});

test('a stronger weight is always thicker, clearer and faster', () => {
  for (let w = 0; w < 1; w += 0.05) {
    assert.ok(beamWidth(w + 0.05) > beamWidth(w) && beamOpacity(w + 0.05) > beamOpacity(w) && pulseSeconds(w + 0.05) < pulseSeconds(w));
  }
  assert.ok(beamOpacity(1) <= 1 && pulseSeconds(1) > 0);
  assert.equal(new Set([0, 1, 2, 3].map((h) => headHue(h, 4))).size, 4);
});

test('curves are finite on one line, across lines and from a word to itself', () => {
  const at = (x: number, top: number) => ({ x, top, bottom: top + 24 });
  for (const [a, b] of [[at(10, 50), at(300, 50)], [at(300, 50), at(20, 102)], [at(20, 200), at(20, 50)], [at(40, 50), at(40, 50)], [at(40, 50), at(40, 300)]]) {
    const arc = arcBetween(a, b);
    assert.ok(!/NaN|Infinity/.test(arc.d) && Number.isFinite(arc.x) && Number.isFinite(arc.y), arc.d);
  }
  assert.ok(arcBetween(at(0, 50), at(900, 50), 40).y >= 10, 'an arc never rises above its limit');
});
