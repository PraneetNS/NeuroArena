import assert from 'node:assert/strict';
import test from 'node:test';
import { getBadgeSymbol, getGapSymbol } from '../packages/ui/src/components/badgeSymbols.ts';

test('status badge variants pair hue with a distinct ART_BIBLE symbol', () => {
  assert.equal(getBadgeSymbol('success'), '\u2713');
  assert.equal(getBadgeSymbol('warning'), '\u25b2');
  assert.equal(getBadgeSymbol('danger'), '\u2716');
  assert.equal(getBadgeSymbol('accent'), '\u25c6');
  assert.equal(getBadgeSymbol('accent-cool'), '\u25ce');
  const symbols = ['success', 'warning', 'danger', 'accent', 'accent-cool'].map(
    (variant) => getBadgeSymbol(variant as never),
  );
  assert.equal(new Set(symbols).size, symbols.length, 'symbols must differ');
});

test('neutral and quality badges keep their existing indicators', () => {
  assert.equal(getBadgeSymbol('neutral'), null);
  assert.equal(getBadgeSymbol('clean'), null);
});

test('test-val gap values pair their colour with a symbol', () => {
  assert.equal(getGapSymbol(0.16), '\u2716');
  assert.equal(getGapSymbol(0.15), '\u2713');
  assert.equal(getGapSymbol(-0.02), '\u2713');
});
