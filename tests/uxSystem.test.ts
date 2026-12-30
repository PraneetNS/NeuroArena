import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { nearestInDirection } from '../packages/ui/src/design/spatial.ts';

const box = (left: number, top: number, width = 80, height = 40) => ({ left, top, width, height });

test('a controller moves focus to the control it points at', () => {
  // A row of three tabs over a wide list entry, as in the Hub.
  const boxes = [box(0, 0), box(100, 0), box(200, 0), box(0, 60, 280), box(0, 120, 280)];
  assert.equal(nearestInDirection(boxes[0], boxes, 'right'), 1);
  assert.equal(nearestInDirection(boxes[2], boxes, 'left'), 1);
  assert.equal(nearestInDirection(boxes[2], boxes, 'down'), 3);
  assert.equal(nearestInDirection(boxes[3], boxes, 'down'), 4);
  assert.equal(nearestInDirection(boxes[4], boxes, 'up'), 3);
  assert.equal(nearestInDirection(boxes[0], boxes, 'up'), -1);
});

test('every ring position can be reached from its neighbours', () => {
  const ring = [0, 72, 144, 216, 288].map((deg) => {
    const a = (deg * Math.PI) / 180;
    return box(150 + Math.sin(a) * 102 - 40, 150 - Math.cos(a) * 102 - 40, 80, 80);
  });
  const reached = new Set([0]);
  for (let pass = 0; pass < 5; pass++) for (const i of [...reached]) for (const d of ['up', 'down', 'left', 'right'] as const) {
    const next = nearestInDirection(ring[i], ring, d);
    if (next >= 0) reached.add(next);
  }
  assert.equal(reached.size, ring.length);
});

test('sizes, corners and shadows come from the design tokens', () => {
  const report = execFileSync(process.execPath, ['scripts/ux_style_counts.mjs'], { encoding: 'utf8' });
  const literal = (kind: string) => Number(new RegExp(`${kind}.*?(\\d+) not from tokens`).exec(report)![1]);
  // The few that remain are fluid title sizes, user text sizes and glows tinted by data.
  assert.ok(literal('font sizes') <= 6, report);
  assert.equal(literal('corner radii'), 0, report);
  assert.ok(literal('shadows') <= 10, report);
});
