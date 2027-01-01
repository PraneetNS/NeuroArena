import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accessoryOptions, resolveAccessory } from '../apps/game/src/playerAccessories.js';

test('accessories unlock only when their matching Codex page has been opened', () => {
  const opened = new Set<string>();
  const options = accessoryOptions(opened);
  assert.equal(options.length, 8);
  assert.deepEqual(options.filter((option) => option.unlocked).map((option) => option.id), ['none', 'scarf']);
  assert.ok(options.filter((option) => !option.unlocked).every((option) => option.hint.includes('Codex')));

  assert.equal(resolveAccessory('scroll_pack', opened), 'none');
  opened.add('token');
  assert.equal(resolveAccessory('scroll_pack', opened), 'none');
  assert.equal(resolveAccessory('lens_monocle', opened), 'lens_monocle');
  opened.add('dataset');
  assert.equal(resolveAccessory('scroll_pack', opened), 'scroll_pack');
});

test('missing and invalid saved accessories fall back to None', () => {
  const opened = new Set<string>();
  assert.equal(resolveAccessory(null, opened), 'none');
  assert.equal(resolveAccessory('constructor', opened), 'none');
  assert.equal(resolveAccessory('scarf', opened), 'scarf');
});
