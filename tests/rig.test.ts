import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OVERHEAT_AT, RECOVER_AT, RigHeat } from '../packages/ui/src/camp/rigHeat.ts';

const seeded = (seed: number) => () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
const run = (rig: RigHeat, seconds: number, speed: (r: RigHeat) => number, each?: (r: RigHeat, t: number) => void) => {
  for (let t = 0; t < seconds; t += 0.05) {
    rig.update(0.05, speed(rig));
    each?.(rig, t);
  }
};

test('a rig left alone overheats within a short training run', () => {
  const rig = new RigHeat(seeded(1));
  let at = -1;
  run(rig, 30, () => 5000, (r, t) => { if (at < 0 && r.overheated) at = t; });
  assert.ok(at > 4 && at < 12, `overheated after ${at.toFixed(1)} s`);
});

test('a player who clears sparks and vents keeps it cool the whole run', () => {
  const rig = new RigHeat(seeded(2));
  let max = 0;
  run(rig, 30, () => 5000, (r, t) => {
    if (Math.round(t * 20) % 16 === 0) r.sparks.forEach((on, i) => on && r.clearSpark(i)); // a click every 0.8 s
    if (r.heat > 70) r.vent();
    max = Math.max(max, r.heat);
  });
  assert.equal(rig.timesOverheated, 0, `peaked at ${max.toFixed(0)}`);
});

test('overheating slows training, and the slower rig cools down again', () => {
  const rig = new RigHeat(seeded(3));
  const speed = (r: RigHeat) => (r.overheated ? 1500 : 5000); // a throttled rig runs at about a third
  run(rig, 60, speed, (r) => r.sparks.fill(false)); // sparks gone, but it keeps working
  rig.heat = OVERHEAT_AT;
  rig.update(0.05, 5000);
  assert.ok(rig.overheated);
  let cooledAfter = -1;
  run(rig, 30, speed, (r, t) => {
    r.sparks.fill(false);
    if (cooledAfter < 0 && !r.overheated) cooledAfter = t;
  });
  assert.ok(cooledAfter > 5 && cooledAfter < 25, `cooled to ${RECOVER_AT} after ${cooledAfter.toFixed(1)} s`);
});

test('it plays the same on a fast and a slow computer', () => {
  const fast = new RigHeat(seeded(4));
  const slow = new RigHeat(seeded(4));
  run(fast, 8, () => 40_000);
  run(slow, 8, () => 900);
  assert.ok(Math.abs(fast.heat - slow.heat) < 1e-6);
});

test('vents have a cooldown and only lit sparks can be cleared', () => {
  const rig = new RigHeat(seeded(5));
  rig.heat = 80;
  assert.ok(rig.vent());
  assert.equal(rig.heat, 50);
  assert.equal(rig.vent(), false);
  assert.equal(rig.clearSpark(0), false);
});
