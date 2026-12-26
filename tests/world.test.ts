import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BIOME_FOOTPRINTS, WATER_LEVEL, getTerrainHeight, getTerrainSlope } from '../packages/engine/src/terrain/noise.ts';
import { writeGrassColor, writeGroundColor } from '../packages/engine/src/terrain/groundPalette.ts';
import { TimeOfDayController, writeGroundLight } from '../packages/engine/src/environment/timeOfDay.ts';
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
