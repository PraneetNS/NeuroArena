/**
 * Painterly terrain material (TSL).
 * Base colour arrives per vertex from groundPalette.ts (`aGround`: linear RGB + rockiness);
 * the shader only adds brush texture, rock strata, a soft bump, drifting cloud shade and the
 * trail the player presses into grass. Two texture fetches near, one for the distant vista.
 */
import * as THREE from 'three/webgpu';
import {
  Fn, attribute, cameraViewMatrix, float, mix, normalWorld, positionLocal, positionWorld, smoothstep, texture, uniform, vec3, vec4
} from 'three/tsl';
import { getDetailNoise } from '../render/detailNoise.js';

export function createTerrainMaterial(options: { vista?: boolean } = {}): THREE.MeshLambertNodeMaterial {
  const material = new THREE.MeshLambertNodeMaterial();
  const noise = getDetailNoise();

  const uTime = uniform(0);
  const uPlayer = uniform(new THREE.Vector3());
  /** xz of the camera and the radius already covered by detailed chunks. */
  const uNear = uniform(new THREE.Vector3(0, 0, 0));

  const aGround = attribute('aGround', 'vec4');
  const world = positionWorld;

  material.colorNode = Fn(() => {
    const rock = aGround.w;
    const drift = texture(noise, world.xz.mul(0.0016).add(uTime.mul(0.0021))).r;
    const cloudShade = smoothstep(float(0.44), float(0.72), drift).mul(-0.24).add(1);
    if (options.vista) return vec4(aGround.xyz.mul(cloudShade), 1);

    const broad = texture(noise, world.xz.mul(0.021)).r;
    const fine = texture(noise, world.xz.mul(0.17));
    const brush = broad.sub(0.5).mul(0.42).add(fine.g.sub(0.5).mul(0.2)).add(1);
    const strata = world.y.mul(1.15).add(broad.mul(7)).sin().mul(0.13).mul(rock).add(1);

    const trail = float(1).sub(smoothstep(float(0.35), float(1.7), world.xz.sub(uPlayer.xz).length()));
    const col = aGround.xyz.mul(brush).mul(strata).mul(cloudShade);
    return vec4(mix(col, col.mul(vec3(0.78, 0.7, 0.62)), trail.mul(0.7).mul(float(1).sub(rock))), 1);
  })();

  if (options.vista) {
    material.positionNode = Fn(() => {
      const d = positionLocal.xz.sub(uNear.xy).length();
      const sink = float(1).sub(smoothstep(uNear.z.sub(70), uNear.z, d));
      return vec3(positionLocal.x, positionLocal.y.sub(sink.mul(60)).sub(0.6), positionLocal.z);
    })();
  } else {
    material.normalNode = Fn(() => {
      const bump = texture(noise, world.xz.mul(0.085)).zw.sub(0.5);
      const n = normalWorld.add(vec3(bump.x, 0, bump.y).mul(mix(float(0.34), float(0.8), aGround.w))).normalize();
      return cameraViewMatrix.mul(vec4(n, 0)).xyz.normalize();
    })();
  }

  material.userData.uNear = uNear;
  material.userData.update = (time: number, playerPos?: THREE.Vector3) => {
    uTime.value = time;
    if (playerPos) uPlayer.value.copy(playerPos);
  };
  return material;
}
