import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BIOME_FOOTPRINTS, WATER_LEVEL, getTerrainHeight, getTerrainSlope } from '../packages/engine/src/terrain/noise.ts';
import { writeGrassColor, writeGroundColor } from '../packages/engine/src/terrain/groundPalette.ts';
import { buildChunkMesh } from '../packages/engine/src/terrain/terrainWorker.ts';
import { TimeOfDayController, writeGroundLight } from '../packages/engine/src/environment/timeOfDay.ts';
import { AtmosphereParticles } from '../packages/engine/src/environment/atmosphereParticles.ts';
import { FoliageSystem } from '../packages/engine/src/environment/foliageSystem.ts';
import { getLandmarkEnvironment } from '../packages/engine/src/render/landmarkEnvironment.ts';
import { DataUtils, InstancedMesh, Object3D, PerspectiveCamera, Vector3 } from '../packages/engine/node_modules/three/build/three.webgpu.js';
import { cameraBoomLimit, moveOnTerrain } from '../packages/engine/src/kinematicMotion.ts';
import { TerrainFootIK } from '../packages/engine/src/characters/terrainFootIK.ts';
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

test('software terrain chunks use fewer triangles and keep shared height samples', () => {
  const regular = buildChunkMesh(2, -3, 64, 2);
  const reduced = buildChunkMesh(2, -3, 64, 2, 12, 4);
  assert.ok(reduced.indices.length <= regular.indices.length / 3);
  for (let z = 0; z <= 4; z++) {
    for (let x = 0; x <= 4; x++) {
      assert.equal(reduced.positions[3 * (z * 5 + x) + 1], regular.positions[3 * (z * 2 * 9 + x * 2) + 1]);
    }
  }
});

test('software foliage reduces draw geometry and keeps the same collision placements', () => {
  const foliage = new FoliageSystem();
  const camera = new Vector3(-400, 0, -350);
  foliage.setQuality('ultra-low');
  foliage.update(camera);
  const regular = foliage.getStats();
  const objects = foliage.queryObjects(camera.x, camera.z, 190);

  foliage.setQuality('ultra-low', true);
  foliage.update(camera);
  const reduced = foliage.getStats();
  assert.ok(reduced.triangles > 0 && reduced.triangles < regular.triangles / 2);
  assert.deepEqual(foliage.queryObjects(camera.x, camera.z, 190), objects);
});

test('the player slides along scenery, clears low rocks in the air, and steps onto low ledges', () => {
  const flat = () => 0;
  const obstacle = { position: new Vector3(1, 0, 0), radius: 0.4, height: 0.8 };
  const blocked = new Vector3();
  moveOnTerrain(blocked, 2, 0, true, flat, [obstacle]);
  assert.ok(blocked.x <= 0.21);
  moveOnTerrain(blocked, 0.4, 0.65, true, flat, [obstacle]);
  assert.ok(blocked.z > 0.4);
  const airborne = new Vector3(0, 1, 0);
  moveOnTerrain(airborne, 2, 0, false, flat, [obstacle]);
  assert.ok(airborne.x > 1.9);
  const step = new Vector3();
  moveOnTerrain(step, 1, 0, true, x => x > 0.3 ? 0.25 : 0, []);
  assert.ok(step.x > 0.9);
  const wall = new Vector3();
  moveOnTerrain(wall, 1, 0, true, x => x > 0.3 ? 0.9 : 0, []);
  assert.ok(wall.x <= 0.3);
});

test('the camera boom retracts for terrain and solid props along its entire length', () => {
  const start = new Vector3(0, 2, 0);
  const end = new Vector3(10, 3, 0);
  assert.equal(cameraBoomLimit(start, end, () => 0, []), 1);
  assert.ok(cameraBoomLimit(start, end, x => Math.abs(x - 5) < 1 ? 3 : 0, []) < 0.5);
  const column = { position: new Vector3(5, 0, 0), radius: 0.5, height: 5 };
  assert.ok(cameraBoomLimit(start, end, () => 0, [column]) < 0.45);
  assert.equal(cameraBoomLimit(start, end, () => 0, [{ ...column, height: 0.5 }]), 1);
});

test('foot IK lifts an ankle over a step and restores the animated joint rotations', () => {
  const root = new Object3D();
  const upper = new Object3D();
  const lower = new Object3D();
  const end = new Object3D();
  const shoe = new Object3D();
  root.add(upper, shoe);
  upper.add(lower);
  lower.add(end);
  upper.position.y = 0.8;
  lower.position.set(0, -0.4, 0.1);
  end.position.set(0, -0.4, -0.1);
  const foot = new TerrainFootIK(upper, lower, end, shoe);
  foot.plant(0.12, 0, () => 0.13);
  assert.ok(shoe.position.y > 0.08);
  foot.reset();
  assert.equal(shoe.position.y, 0);
  assert.equal(upper.quaternion.w, 1);
  assert.equal(lower.quaternion.w, 1);
});

test('reflective landmarks share an environment with HDR highlights', () => {
  const texture = getLandmarkEnvironment();
  assert.equal(getLandmarkEnvironment(), texture);
  assert.equal(texture.image.data.length, texture.image.width * texture.image.height * 4);
  assert.ok(texture.image.data.some((value: number) => DataUtils.fromHalfFloat(value) > 2));
});

test('surface particles are bounded, expire, and respect the quality tier', () => {
  const particles = new AtmosphereParticles();
  const batch = particles.group.children.find((child) => child instanceof InstancedMesh) as InstancedMesh;
  const light = new TimeOfDayController().getState();
  const camera = new PerspectiveCamera();
  const position = new Vector3();
  particles.setQuality('high');
  for (let i = 0; i < 30; i++) particles.kickUp(position, 'water', 1);
  particles.update(0.016, light, camera.position);
  assert.equal(batch.count, batch.instanceMatrix.count);
  particles.update(0.5, light, camera.position);
  assert.equal(batch.count, 0);
  particles.setQuality('low');
  particles.kickUp(position, 'sand', 1);
  particles.setQuality('medium');
  particles.update(0.016, light, camera.position);
  assert.equal(batch.count, 0);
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
