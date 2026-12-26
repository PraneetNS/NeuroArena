import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recall } from '../apps/game/src/mind/memory.ts';
import { chooseModel, EMBEDDER } from '../apps/game/src/mind/models.ts';
import { BIT, buildPrompt } from '../apps/game/src/mind/mind.ts';
import { FACTS } from '../apps/game/src/mind/facts.ts';
import { KEYMAP } from '../packages/game-core/src/index.ts';

const v = (...n: number[]): Float32Array => { const l = Math.hypot(...n); return Float32Array.from(n, (x) => x / l); };

test('recall finds the closest memories, prefers newer ones between equals, and skips what does not fit', () => {
  const now = 1e12;
  const day = 86_400_000;
  const memories = [
    { id: 'old', at: now - 90 * day, vector: v(1, 0.1, 0) }, { id: 'new', at: now - day, vector: v(1, 0.1, 0) },
    { id: 'other', at: now, vector: v(0, 0, 1) }, { id: 'bare', at: now }, { id: 'foreign', at: now, vector: v(1, 0) }
  ];
  assert.deepEqual(recall(v(1, 0, 0), memories, 5, 0.25, now).map((m) => m.id), ['new', 'old']);
  assert.deepEqual(recall(v(1, 0, 0), memories, 1, 0.25, now).map((m) => m.id), ['new']);
});

test('the model fits the hardware, and every file is pinned to one revision', () => {
  assert.deepEqual([chooseModel({ webgpu: true, f16: true }), chooseModel({ webgpu: true, f16: false }), chooseModel({ webgpu: false, f16: false })].map((m) => [m.device, m.dtype]), [['webgpu', 'q4f16'], ['webgpu', 'q4'], ['wasm', 'q8']]);
  for (const m of [EMBEDDER, chooseModel({ webgpu: true, f16: true }), chooseModel({ webgpu: false, f16: false })]) assert.match(m.revision, /^[0-9a-f]{40}$/);
});

test('the prompt stays short, carries facts and memories, and ends with the question', () => {
  const turns = Array.from({ length: 12 }, (_, i) => ({ from: i % 2 ? 'companion' as const : 'player' as const, text: 'x'.repeat(2000) }));
  const prompt = buildPrompt(BIT, 'The player has 3 pages.', FACTS.slice(0, 3), ['The player trained Scout 1.'], turns, 'Why?');
  assert.equal(prompt.length, 4, 'a short question brings the last exchange along');
  assert.equal(buildPrompt(BIT, '', FACTS.slice(0, 1), [], turns, 'Why does my loss jump around?').length, 2);
  assert.ok(prompt[0].role === 'system' && prompt.at(-1)!.role === 'user' && prompt.at(-1)!.content.endsWith('Why?'));
  assert.ok(prompt.at(-1)!.content.includes(FACTS[0]) && prompt.at(-1)!.content.includes('Scout 1') && prompt.reduce((n, m) => n + m.content.length, 0) < 3000);
});

test('facts name the keys the game really uses', () => {
  const keys: Record<string, string> = { 'opened with V': 'vault', 'opened with B': 'workbench', 'opened with R': 'oracle', 'opened with C': 'refinery', 'opened with L': 'loom', 'opened with K': 'lab', 'toggled with Q': 'lens', 'hold E': 'harvest', 'press F': 'sweep_net' };
  for (const [words, action] of Object.entries(keys)) {
    assert.ok(FACTS.some((f) => f.includes(words)), words);
    assert.equal(KEYMAP[action].keyLabel, words.at(-1));
  }
});
