import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BORDER_MARGIN_METERS,
  MAX_SLOPE_RADIANS,
  WATER_LEVEL,
  isPlacementValid,
  sampleRegionPoisson
} from '../packages/game-core/src/poisson.ts';
import { Xoshiro128StarStar } from '../packages/ml-core/src/rng.ts';

const flatGround = (height = WATER_LEVEL + 5) => () => height;
const flatSlope = () => 0;

test('isPlacementValid enforces the border margin around region center', () => {
  const cx = 40;
  const cz = -25;
  const radius = 50;
  const maxAllowed = radius - BORDER_MARGIN_METERS;

  assert.equal(isPlacementValid(cx + maxAllowed, cz, cx, cz, radius, flatGround(), flatSlope), true);
  assert.equal(isPlacementValid(cx + maxAllowed + 0.01, cz, cx, cz, radius, flatGround(), flatSlope), false);
  assert.equal(isPlacementValid(cx, cz - maxAllowed, cx, cz, radius, flatGround(), flatSlope), true);
  assert.equal(isPlacementValid(cx, cz - maxAllowed - 0.01, cx, cz, radius, flatGround(), flatSlope), false);
});

test('isPlacementValid enforces minimum elevation at WATER_LEVEL', () => {
  assert.equal(isPlacementValid(0, 0, 0, 0, 50, flatGround(WATER_LEVEL), flatSlope), true);
  assert.equal(isPlacementValid(0, 0, 0, 0, 50, flatGround(WATER_LEVEL + 2), flatSlope), true);
  assert.equal(isPlacementValid(0, 0, 0, 0, 50, flatGround(WATER_LEVEL - 0.01), flatSlope), false);
  assert.equal(isPlacementValid(0, 0, 0, 0, 50, flatGround(0), flatSlope), false);
});

test('isPlacementValid enforces maximum slope with explicit slopeSampler and finite differences', () => {
  assert.equal(isPlacementValid(0, 0, 0, 0, 50, flatGround(), () => MAX_SLOPE_RADIANS), true);
  assert.equal(isPlacementValid(0, 0, 0, 0, 50, flatGround(), () => MAX_SLOPE_RADIANS + 0.001), false);

  const maxGrad = Math.tan(MAX_SLOPE_RADIANS);
  const gentleSlopeGround = (x: number) => WATER_LEVEL + 20 + (maxGrad - 0.05) * x;
  const steepSlopeGround = (x: number) => WATER_LEVEL + 20 + (maxGrad + 0.05) * x;

  assert.equal(isPlacementValid(0, 0, 0, 0, 50, gentleSlopeGround), true);
  assert.equal(isPlacementValid(0, 0, 0, 0, 50, steepSlopeGround), false);
});

test('sampleRegionPoisson satisfies min spacing and placement validity for every point', () => {
  const minDist = 12;
  const quota = 20;
  const result = sampleRegionPoisson(
    10,
    -15,
    60,
    quota,
    minDist,
    flatGround(WATER_LEVEL + 4),
    new Xoshiro128StarStar(101),
    'FlatTest',
    flatSlope
  );

  assert.equal(result.points.length, quota);
  assert.equal(result.relaxedRadius, false);
  assert.equal(result.finalRadius, 60);

  for (let i = 0; i < result.points.length; i++) {
    const a = result.points[i];
    assert.equal(isPlacementValid(a.x, a.z, 10, -15, result.finalRadius, flatGround(WATER_LEVEL + 4), flatSlope), true);
    for (let j = i + 1; j < result.points.length; j++) {
      const b = result.points[j];
      const dist = Math.hypot(a.x - b.x, a.z - b.z);
      assert.ok(dist >= minDist - 1e-9, `Points ${i} and ${j} too close: ${dist.toFixed(4)} < ${minDist}`);
    }
  }
});

test('sampleRegionPoisson excludes underwater and cliff areas', () => {
  const ground = (x: number) => (x < 0 ? WATER_LEVEL - 3 : WATER_LEVEL + 6);
  const cliffSlope = (x: number) => (Math.abs(x) < 15 ? MAX_SLOPE_RADIANS + 0.25 : 0.1);

  const result = sampleRegionPoisson(0, 0, 80, 18, 10, ground, new Xoshiro128StarStar(202), 'CoastCliff', cliffSlope);

  assert.equal(result.points.length, 18);
  for (const pt of result.points) {
    assert.ok(ground(pt.x) >= WATER_LEVEL, `Point (${pt.x}, ${pt.z}) spawned below water level`);
    assert.ok(cliffSlope(pt.x) <= MAX_SLOPE_RADIANS, `Point (${pt.x}, ${pt.z}) spawned on cliff`);
    assert.ok(pt.x >= 15, `Point (${pt.x}, ${pt.z}) entered excluded western/cliff zone`);
  }
});

test('sampleRegionPoisson is deterministic for identical seeds and varies across seeds', () => {
  const run = (seed: number) =>
    sampleRegionPoisson(0, 0, 60, 15, 10, flatGround(), new Xoshiro128StarStar(seed), 'SeedTest', flatSlope);

  const first = run(4242);
  const second = run(4242);
  const different = run(9999);

  assert.deepEqual(first, second);
  assert.notDeepEqual(first.points, different.points);
});

test('sampleRegionPoisson relaxes radius when initial region cannot fit quota', () => {
  const minDist = 20;
  const quota = 12;
  const initialRadius = 22;

  const result = sampleRegionPoisson(
    0,
    0,
    initialRadius,
    quota,
    minDist,
    flatGround(),
    new Xoshiro128StarStar(77),
    'TightRegion',
    flatSlope
  );

  assert.equal(result.points.length, quota);
  assert.equal(result.relaxedRadius, true);
  assert.ok(result.finalRadius > initialRadius);

  for (let i = 0; i < result.points.length; i++) {
    const a = result.points[i];
    assert.equal(isPlacementValid(a.x, a.z, 0, 0, result.finalRadius, flatGround(), flatSlope), true);
    for (let j = i + 1; j < result.points.length; j++) {
      const b = result.points[j];
      assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= minDist - 1e-9);
    }
  }
});

test('sampleRegionPoisson handles impossible terrain and minimal quota boundaries', () => {
  const single = sampleRegionPoisson(0, 0, 30, 1, 10, flatGround(), new Xoshiro128StarStar(5), 'Single', flatSlope);
  assert.equal(single.points.length, 1);
  assert.equal(isPlacementValid(single.points[0].x, single.points[0].z, 0, 0, single.finalRadius, flatGround(), flatSlope), true);

  const origWarn = console.warn;
  console.warn = () => {};
  try {
    const flooded = sampleRegionPoisson(0, 0, 1150, 5, 10, flatGround(WATER_LEVEL - 5), new Xoshiro128StarStar(5), 'Flooded', flatSlope);
    assert.deepEqual(flooded.points, []);
    assert.equal(flooded.relaxedRadius, true);
    assert.ok(flooded.finalRadius > 1200);
  } finally {
    console.warn = origWarn;
  }
});
