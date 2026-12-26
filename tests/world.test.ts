import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BIOME_FOOTPRINTS, WATER_LEVEL, getTerrainHeight, getTerrainSlope } from '../packages/engine/src/terrain/noise.ts';
import { writeGrassColor, writeGroundColor } from '../packages/engine/src/terrain/groundPalette.ts';
import { TimeOfDayController, writeGroundLight } from '../packages/engine/src/environment/timeOfDay.ts';
import { tierCeiling } from '../packages/engine/src/capability/qualityTiers.ts';
import { AdaptiveQuality } from '../packages/engine/src/capability/adaptiveQuality.ts';
import { QUALITY_TIER_TABLE, type QualityTier } from '../packages/engine/src/capability/qualityTiers.ts';
import { ART_STYLES, getSavedArtStyle } from '../packages/engine/src/art/artStyles.ts';
import { REGIONS, createWorldState } from '../packages/game-core/src/regions.ts';

const degrees = (x: number, z: number) => (getTerrainSlope(x, z) * 180) / Math.PI;

test('the engine biome table matches the regions pages are placed in', () => {
  assert.deepEqual(
    BIOME_FOOTPRINTS.map((b) => ({ ...b })),
    REGIONS.map((r) => ({ id: r.id, x: r.center.x, z: r.center.z, radius: r.radius }))
  );
});

test('the arrival clearing is dry and walkable', () => {
  for (let i = 0; i < 400; i++) {
    const r = Math.sqrt(i / 400) * 60;
    const [x, z] = [Math.cos(i * 2.4) * r, 10 + Math.sin(i * 2.4) * r];
    assert.ok(getTerrainHeight(x, z) > WATER_LEVEL + 0.5, `water at ${x.toFixed(0)}, ${z.toFixed(0)}`);
    assert.ok(degrees(x, z) < 24, `slope ${degrees(x, z).toFixed(0)} at ${x.toFixed(0)}, ${z.toFixed(0)}`);
  }
});

test('landmarks stand on level ground', () => {
  for (const [name, x, z] of [['forge', 0, 0], ['oracle', 12, 18], ['loom', -180, -120], ['cartographer', 176, -118], ['auditor', 6, -56]] as const) {
    assert.ok(degrees(x, z) < 5, `${name}: ${degrees(x, z).toFixed(1)} degrees`);
  }
});

test('ground and grass colours are finite everywhere', () => {
  const out = [0, 0, 0];
  for (let x = -1000; x <= 1000; x += 125) {
    for (let z = -1000; z <= 1000; z += 125) {
      writeGroundColor(x, z, getTerrainHeight(x, z), degrees(x, z), out, 0);
      assert.ok(out.every((c) => c >= 0 && c <= 1), `ground ${out} at ${x}, ${z}`);
      const density = writeGrassColor(x, z, out, 0);
      assert.ok(density >= 0 && density <= 1 && out.every((c) => c >= 0 && c <= 1));
    }
  }
});

test('it is never too dark to play, and light changes without jumps', () => {
  const clock = new TimeOfDayController();
  const light = clock.getState().keyColor.clone();
  let previous = -1;
  for (let minute = 0; minute <= 24 * 60; minute += 2) {
    clock.setTime(minute / 60);
    const state = clock.getState();
    assert.ok(state.keyDirection.y > 0, 'key light must come from above');
    writeGroundLight(state, light);
    const luminance = 0.2126 * light.r + 0.7152 * light.g + 0.0722 * light.b;
    assert.ok(luminance > 0.2, `luminance ${luminance.toFixed(3)} at ${(minute / 60).toFixed(1)}h`);
    if (previous >= 0) assert.ok(Math.abs(luminance - previous) < 0.05, `light jumps at ${(minute / 60).toFixed(1)}h`);
    previous = luminance;
  }
});

test('all 2,280 pages exist, on land, whatever the terrain', () => {
  const flat = createWorldState(42);
  const real = createWorldState(42, getTerrainHeight);
  assert.equal(real.shards.length, 2280);
  for (let i = 0; i < real.shards.length; i++) {
    const [a, b] = [flat.shards[i], real.shards[i]];
    assert.ok(a.id === b.id && a.tag === b.tag && a.text === b.text, `page ${b.id} depends on terrain`);
    assert.ok(getTerrainHeight(b.position.x, b.position.z) >= WATER_LEVEL, `${b.id} is under water`);
  }
});

test('weak computers get no bloom, moving shadows or particles', () => {
  for (const tier of ['ultra-low', 'low'] as const) {
    const spec = QUALITY_TIER_TABLE[tier];
    assert.equal(spec.postProcessing.bloom, false);
    assert.notEqual(spec.shadowQuality, 'cascaded');
    assert.equal(spec.atmosphereParticles, 0);
    assert.equal(spec.lightShafts, false);
  }
});

/** Plays `seconds` of frames whose length depends on the tier, and returns the tiers visited. */
function playFrames(recommended: QualityTier, frameMs: (tier: QualityTier) => number, seconds: number): QualityTier[] {
  const visited: QualityTier[] = [];
  const quality = new AdaptiveQuality(recommended, (tier) => visited.push(tier));
  for (let t = 0; t < seconds * 1000;) {
    const ms = frameMs(quality.getCurrentTier());
    quality.update(ms / 1000, ms);
    t += ms;
  }
  return visited;
}

test('quality steps down when frames are slow', () => {
  assert.deepEqual(playFrames('high', () => 40, 60), ['low', 'ultra-low']);
});

test('quality steps up on a 60 Hz screen, where frames are never faster than the target', () => {
  assert.deepEqual(playFrames('high', () => 1000 / 60, 60), ['high']);
  assert.deepEqual(playFrames('medium', () => 1000 / 60, 60), ['medium'], 'never above the recommendation');
});

test('a tier that proved too slow is not retried over and over', () => {
  const visited = playFrames('high', (tier) => (tier === 'high' ? 30 : 1000 / 60), 600);
  assert.ok(visited.includes('high') && visited.at(-1) === 'medium', visited.join());
  assert.ok(visited.filter((t) => t === 'high').length <= 4, visited.join());
});

test('holding 30 fps on the lowest tier does not tempt it into a 60 fps tier', () => {
  assert.deepEqual(playFrames('low', () => 1000 / 45, 120), []);
});

test('new players start in the blueprint style', () => {
  assert.equal(ART_STYLES[0].id, 'blueprint');
  assert.equal(getSavedArtStyle(), 'blueprint');
});

test('a slow first second does not keep a fast computer on the lowest level', () => {
  const auto = new AdaptiveQuality('high', () => {});
  for (let i = 0; i < 60; i++) auto.recordMainThreadCost(40); // shaders compiling
  assert.equal(auto.getCurrentTier(), 'ultra-low');
  for (let t = 0; t < 45; t += 0.005) auto.update(0.005, 5);
  assert.equal(auto.getCurrentTier(), 'high');
});

test('only hardware limits how far Auto may climb, not a benchmark taken while loading', () => {
  const pc = { webgpuAvailable: true, webgpuIsFallback: false, webgl2Available: true, webgl2MaxTextureSize: 16384, isLikelyIntegratedGpu: false, hardwareConcurrency: 12, deviceMemoryGB: 8, batterySaverHint: false, benchmarkScore: 200 };
  assert.equal(tierCeiling(pc), 'high');
  assert.equal(tierCeiling({ ...pc, isLikelyIntegratedGpu: true }), 'medium');
  assert.equal(tierCeiling({ ...pc, hardwareConcurrency: 4 }), 'low');
  assert.equal(tierCeiling({ ...pc, webgpuIsFallback: true }), 'ultra-low');
});

test('Auto starts where it settled last time, slow first second or not', () => {
  const store = new Map<string, string>();
  const before = globalThis.localStorage;
  globalThis.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) } as Storage;
  try {
    const first = new AdaptiveQuality('high', () => {});
    for (let i = 0; i < 60; i++) first.recordMainThreadCost(40);
    for (let t = 0; t < 45; t += 0.005) first.update(0.005, 5);
    const next = new AdaptiveQuality('low', () => {});
    for (let i = 0; i < 60; i++) next.recordMainThreadCost(40);
    assert.equal(next.getCurrentTier(), 'high');
  } finally {
    globalThis.localStorage = before;
  }
});
