import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../packages/engine/node_modules/three/build/three.webgpu.js';
import {
  MAX_BLOCK_LIFE, MAX_BLOCKS_PER_PAGE, TokenBurst, blockAspect, blockLabel, blockMotion, blocksForPage, flightPoint, layoutRows
} from '../packages/engine/src/entities/tokenBurst.ts';
import { ScreenShake } from '../packages/engine/src/camera/screenShake.ts';

const page = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i * 7, text: ['the', ' and', '\n', 'q', 'ing'][i % 5] }));
const motion = () => ({ out: 0, flight: 0, tumble: 0, scale: 0, alpha: 0, done: false });
const matricesAreFinite = (burst: TokenBurst) =>
  (burst.mesh.instanceMatrix.array as Float32Array).subarray(0, burst.liveCount * 16).every(Number.isFinite);

test('every block reaches the backpack in time, however fast the player runs', () => {
  const burst = new TokenBurst(new THREE.Scene(), { capacity: 64 });
  let landed = 0;
  burst.onArrive = (n) => { landed += n; };
  burst.spawn(new THREE.Vector3(3, 1, -2), page(40), 517);
  assert.equal(burst.liveCount, MAX_BLOCKS_PER_PAGE);
  const backpack = new THREE.Vector3();
  let time = 0;
  for (; burst.liveCount > 0 && time < 10; time += 1 / 60) {
    backpack.x += 40 / 60; // more than twice a sprint
    burst.update(1 / 60, backpack);
    assert.ok(matricesAreFinite(burst));
  }
  assert.ok(time <= MAX_BLOCK_LIFE + 0.05, `took ${time} s`);
  assert.ok(MAX_BLOCK_LIFE < 2.5);
  assert.equal(landed, 517);
});

test('a flight ends exactly at the backpack, even one that starts there', () => {
  const [from, to, out] = [new THREE.Vector3(1, 2, 3), new THREE.Vector3(200, -4, 9), new THREE.Vector3()];
  assert.ok(flightPoint(out, from, to, 0.5, 1).distanceTo(to) < 1e-9);
  assert.ok(flightPoint(out, from, to, 0.5, 0).distanceTo(from) < 1e-9);
  for (let t = 0; t <= 1; t += 0.1) assert.ok(flightPoint(out, from, from, 0.5, t).toArray().every(Number.isFinite));
});

test('motion stays in range, and is slow enough to read', () => {
  const m = motion();
  for (const calm of [false, true]) {
    for (let order = 0; order < MAX_BLOCKS_PER_PAGE; order++) {
      for (let age = 0; age < 3; age += 0.01) {
        blockMotion(age, order, calm, m);
        assert.ok(m.scale >= 0 && m.scale <= 1 && m.alpha >= 0 && m.alpha <= 1 && m.flight >= 0 && m.flight <= 1 && m.tumble >= 0 && m.tumble <= 1);
        assert.ok(m.out >= 0 && m.out < 1.3);
      }
      assert.ok(m.done);
    }
  }
  blockMotion(0.9, MAX_BLOCKS_PER_PAGE - 1, false, m);
  assert.deepEqual([m.tumble, m.flight, m.scale], [0, 0, 1]); // the last block has settled before the first one leaves
});

test('a sweep of 40 pages stays within capacity, shows every page it can and loses no token', () => {
  for (const capacity of [0, 1, 24, 96, 256]) {
    const burst = new TokenBurst(new THREE.Scene(), { capacity });
    let landed = 0;
    burst.onArrive = (n) => { landed += n; };
    let expected = 0;
    let shown = 0;
    for (let i = 0; i < 40; i++) {
      const before = burst.liveCount;
      burst.spawn(new THREE.Vector3(i, 0, 0), page(60), 60 + i);
      if (burst.liveCount > before) shown++;
      expected += 60 + i;
      assert.ok(burst.liveCount <= capacity);
    }
    if (capacity === 256) assert.equal(shown, 40);
    for (let i = 0; i < 200; i++) burst.update(1 / 60, new THREE.Vector3());
    assert.equal(burst.liveCount, 0);
    assert.equal(landed, expected, `capacity ${capacity}`);
  }
});

test('odd totals and a smaller capacity in mid-flight lose no token', () => {
  const burst = new TokenBurst(new THREE.Scene(), { capacity: 9999 });
  let landed = 0;
  burst.onArrive = (n) => { landed += n; };
  burst.spawn(new THREE.Vector3(), page(10), 3); // fewer than the tokens given
  burst.spawn(new THREE.Vector3(), [], 11);
  burst.spawn(new THREE.Vector3(), page(5), NaN);
  burst.spawn(new THREE.Vector3(), page(30), 90);
  burst.update(0.5, new THREE.Vector3());
  burst.setCapacity(4);
  assert.equal(burst.liveCount, 4);
  burst.calm = true; // the setting can change at any moment
  burst.update(5, new THREE.Vector3()); // a stalled tab
  assert.equal(landed, 104);
});

test('blocks are as wide as their text and rows never overlap', () => {
  assert.equal(blockLabel(' a\n'), '·a↵');
  assert.ok(blockAspect('a') < blockAspect('and') && blockAspect('and') < blockAspect(' under'));
  const aspects = page(32).map((t) => blockAspect(t.text));
  const at = new Float32Array(64);
  assert.ok(layoutRows(aspects, at) > 2);
  for (let i = 1; i < 32; i++) {
    if (at[i * 2 + 1] === at[i * 2 - 1]) assert.ok(at[i * 2] - at[i * 2 - 2] >= ((aspects[i] + aspects[i - 1]) / 2) * 0.38);
    else assert.ok(at[i * 2 + 1] < at[i * 2 - 1]);
  }
  assert.equal(blocksForPage(24, 100, 0, 48), 24);
});

test('screen shake is small, leaves the camera where it was and obeys reduced motion', () => {
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(5, 6, 7);
  camera.lookAt(0, 0, 0);
  const [p, q] = [camera.position.clone(), camera.quaternion.clone()];
  const shake = new ScreenShake();
  shake.add(3);
  let moved = 0;
  for (let i = 0; i < 60; i++) {
    shake.apply(camera, 1 / 60);
    moved = Math.max(moved, camera.position.distanceTo(p));
    shake.undo(camera);
    assert.ok(camera.position.equals(p) && camera.quaternion.equals(q));
  }
  assert.ok(moved > 0.02 && moved < 0.25, `${moved}`);
  shake.apply(camera, 1 / 60);
  assert.ok(camera.position.equals(p)); // the trauma has drained
  shake.calm = true;
  shake.add(1);
  shake.apply(camera, 1 / 60);
  assert.ok(camera.position.equals(p));
});
