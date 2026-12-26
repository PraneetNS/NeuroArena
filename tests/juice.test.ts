import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FlashGate, MAX_PARTICLES, MAX_POPUPS, ParticlePool, POPUP_MS, PopupBook } from '../packages/ui/src/juice/juiceCore.js';
import '../packages/ui/src/juice/juice.js'; // must load without a DOM

test('repeats at one spot count up', () => {
  const book = new PopupBook();
  const a = book.add('+128 tokens', 100, 100, 'token', 0);
  const b = book.add('+1,000 tokens', 110, 95, 'token', 500);
  assert.equal(b.merged, true);
  assert.equal(b.popup, a.popup);
  assert.equal(b.popup.text, '+1,128 tokens');
  assert.equal(b.popup.until, 500 + POPUP_MS, 'a repeat keeps it alive');
  assert.equal(book.add('+0.1 loss', 400, 100, 'loss', 500).popup.text, '+0.1 loss');
  assert.equal(book.add('+0.2 loss', 400, 100, 'loss', 500).popup.text, '+0.3 loss');
});

test('another unit, tone, place or time is another popup', () => {
  const book = new PopupBook();
  book.add('+1 tokens', 100, 100, 'token', 0);
  assert.equal(book.add('+1 pages', 100, 100, 'token', 10).merged, false);
  assert.equal(book.add('+1 tokens', 100, 100, 'warn', 10).merged, false);
  assert.equal(book.add('+1 tokens', 300, 100, 'token', 10).merged, false);
  assert.equal(book.add('+1 tokens', 100, 100, 'token', POPUP_MS + 1).merged, false);
  assert.equal(book.add('New best!', 500, 500, 'loss', 10).merged, false);
  assert.equal(book.add('New best!', 500, 500, 'loss', 20).popup.text, 'New best!');
});

test('the oldest popups make room, and expired ones leave', () => {
  const book = new PopupBook();
  let dropped = 0;
  for (let i = 0; i < 20; i++) dropped += book.add(`+1 t`, i * 200, 0, 'token', i).dropped.length;
  assert.equal(book.live.length, MAX_POPUPS);
  assert.equal(dropped, 20 - MAX_POPUPS);
  assert.equal(book.expire(10_000).length, MAX_POPUPS);
  assert.equal(book.live.length, 0);
});

test('particles never pass the cap, are reused, and all die', () => {
  const pool = new ParticlePool();
  for (let i = 0; i < 50; i++) pool.burst(90, 0, 0, i % 2 === 0, ['red'], 1, Math.random);
  assert.equal(pool.alive, MAX_PARTICLES);
  const objects = new Set(pool.items);
  for (let i = 0; i < 200; i++) pool.step(1 / 60);
  assert.equal(pool.alive, 0);
  pool.burst(500, 0, 0, false, ['red'], 1, Math.random);
  assert.equal(pool.items.length, MAX_PARTICLES);
  assert.ok(pool.items.every((p) => objects.has(p)));
});

test('never more than two flashes in any second', () => {
  const gate = new FlashGate();
  const shown: number[] = [];
  for (let t = 0; t < 10_000; t += 10) if (gate.allow(t)) shown.push(t);
  for (const t of shown) assert.ok(shown.filter((u) => u >= t && u < t + 1000).length <= 2);
});
