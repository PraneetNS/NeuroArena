/**
 * Painterly terrain material (TSL).
 * Base colour arrives per vertex from groundPalette.ts (`aGround`: linear RGB + rockiness);
 * the shader only adds brush texture, rock strata, a soft bump, drifting cloud shade and the
 * trail the player presses into grass. Two texture fetches near, one for the distant vista.
 * The blueprint art style swaps the brushwork for flat facets under a glowing grid.
 */
import * as THREE from 'three/webgpu';
import {
  Fn, If, attribute, cameraViewMatrix, cross, dFdx, dFdy, dot, exp, float, fract, fwidth, max, mix, normalLocal, normalWorld, positionLocal, positionWorld, sin, smoothstep, texture, uniform, varying, vec2, vec3, vec4
} from 'three/tsl';
import { getDetailNoise } from '../render/detailNoise.js';
import type { TimeOfDayState } from '../environment/timeOfDay.js';

/** Shared by the near ground and the vista so their grids are one. */
export const blueprintGrid = {
  /** 1 in the blueprint style, 0 in every other. */
  on: uniform(0),
  /** A ring running outward: centre xz, radius in metres, brightness. */
  pulse: uniform(new THREE.Vector4(0, 0, 0, 0))
};

const softwareLight = {
  direction: uniform(new THREE.Vector3(0, 1, 0)),
  sun: uniform(new THREE.Color()),
  ambient: uniform(new THREE.Color()),
  bounce: uniform(new THREE.Color())
};

export function updateSoftwareTerrainLight(state: TimeOfDayState, sun: boolean): void {
  softwareLight.direction.value.copy(state.keyDirection);
  softwareLight.sun.value.copy(state.keyColor).multiplyScalar(sun ? state.keyIntensity / Math.PI : 0);
  softwareLight.ambient.value.copy(state.ambientSkyColor).multiplyScalar(state.ambientIntensity / Math.PI);
  softwareLight.bounce.value.copy(state.ambientGroundColor).multiplyScalar(state.ambientIntensity / Math.PI);
}

/** Lines every `size` metres, about a pixel and a half wide, dissolving where they would shimmer. */
const gridLines = Fn(([size, width]: any[]) => {
  const p = positionWorld.xz.div(size);
  const px = fwidth(p).max(1e-5);
  const half = max(width.div(size).mul(0.5), px.mul(0.75));
  const toLine = fract(p.sub(0.5)).sub(0.5).abs();
  const line = smoothstep(half.add(px.mul(0.75)), half.sub(px.mul(0.75)), toLine)
    .mul(smoothstep(float(0.35), float(0.08), px));
  return max(line.x, line.y);
});

export function createTerrainMaterial(options: { vista?: boolean; software?: boolean } = {}): THREE.MeshLambertNodeMaterial {
  const material = new THREE.MeshLambertNodeMaterial();

  const uTime = uniform(0);
  const uPlayer = uniform(new THREE.Vector3());
  const uCaustics = uniform(new THREE.Vector4());
  /** xz of the camera and the radius already covered by detailed chunks. */
  const uNear = uniform(new THREE.Vector3(0, 0, 0));

  const aGround = attribute('aGround', 'vec4');
  const world = positionWorld;

  const { on, pulse } = blueprintGrid;
  /** Light of the grid in rgb, how much of the ground it covers in w. */
  const grid = Fn(() => {
    if (options.software) {
      const lines = gridLines(float(20), float(0.14));
      const glow = lines.toVar();
      If(pulse.w.greaterThan(0), () => {
        const behind = pulse.z.sub(world.xz.sub(pulse.xy).length());
        const front = smoothstep(float(-0.6), float(0), behind).mul(smoothstep(float(2.2), float(0), behind));
        glow.addAssign(front.mul(pulse.w));
      });
      return vec4(vec3(0.016, 0.65, 0.86).mul(glow), lines).mul(on);
    }
    const away = world.xz.sub(uPlayer.xz).length();
    const major = gridLines(float(20), float(0.14)).mul(exp(away.mul(-0.0045)));
    const minor = options.vista ? float(0) : gridLines(float(4), float(0.05)).mul(exp(away.mul(-0.022)));
    const avenue = gridLines(float(100), float(0.22)).mul(exp(away.mul(-0.003)));
    const lines = max(max(major, minor.mul(0.4)), avenue);
    const cover = max(max(major, minor), avenue);
    const behind = pulse.z.sub(world.xz.sub(pulse.xy).length());
    // A thin front, and the grid lit up behind it. Filling the whole ring flashed the screen at night.
    const front = smoothstep(float(-0.6), float(0), behind).mul(smoothstep(float(2.2), float(0), behind)).mul(pulse.w);
    const wake = smoothstep(float(-0.6), float(0), behind).mul(smoothstep(float(14), float(0), behind)).mul(pulse.w);
    const hue = mix(vec3(0.016, 0.65, 0.86), vec3(0.34, 0.02, 1.25), avenue);
    return vec4(hue.mul(max(lines.mul(wake.mul(1.5).add(1)), front.mul(0.9))), max(cover, front)).mul(on);
  })();
  if (!options.software) (material as THREE.MeshLambertNodeMaterial & { emissiveNode: unknown }).emissiveNode = grid.xyz;
  // Blueprint ground is darkened too, so that pages and props stand out from it.
  const uncovered = float(1).sub(grid.w).mul(mix(float(1), float(0.42), on));

  if (options.software) {
    material.lights = false;
    const { ambient, bounce, direction, sun } = softwareLight;
    const daylight = mix(bounce, ambient, normalLocal.y.mul(0.5).add(0.5))
      .add(sun.mul(max(dot(normalLocal, direction), 0)));
    const ground = varying(aGround.xyz.mul(daylight));
    material.colorNode = options.vista
      ? vec4(ground.mul(mix(float(1), float(0.42), on)), 1)
      : vec4(ground.mul(uncovered).add(grid.xyz), 1);
  } else material.colorNode = Fn(() => {
    const noise = getDetailNoise();
    const rock = aGround.w;
    const drift = texture(noise, world.xz.mul(0.0016).add(uTime.mul(0.0021))).r;
    const cloudShade = smoothstep(float(0.44), float(0.72), drift).mul(-0.24).add(1);
    if (options.vista) return vec4(aGround.xyz.mul(mix(cloudShade, float(1), on)).mul(uncovered), 1);

    const broad = texture(noise, world.xz.mul(0.021)).r;
    const fine = texture(noise, world.xz.mul(0.17));
    const brush = broad.sub(0.5).mul(0.42).add(fine.g.sub(0.5).mul(0.2)).add(1);
    const strata = world.y.mul(1.15).add(broad.mul(7)).sin().mul(0.13).mul(rock).add(1);

    const trail = float(1).sub(smoothstep(float(0.35), float(1.7), world.xz.sub(uPlayer.xz).length()));
    const col = aGround.xyz.mul(mix(brush.mul(strata).mul(cloudShade), float(1), on)).mul(uncovered);
    const contact = float(1).sub(smoothstep(float(0.12), float(0.88), world.xz.sub(uPlayer.xz).length()));
    const heightFade = float(1).sub(smoothstep(float(0.12), float(1.2), world.y.sub(uPlayer.y).abs()));
    const shadow = contact.mul(heightFade).mul(float(1).sub(on));
    const shaded = mix(col, col.mul(vec3(0.78, 0.7, 0.62)), trail.mul(0.7).mul(float(1).sub(rock)))
      .mul(float(1).sub(shadow.mul(0.34))).toVar();

    const depth = uCaustics.x.sub(world.y);
    If(uCaustics.y.greaterThan(0).and(depth.greaterThan(0)).and(depth.lessThan(3)), () => {
      const p = world.xz.add(uCaustics.zw.mul(depth)).mul(2.2);
      const t = uTime.mul(1.65);
      const wave = sin(dot(p, vec2(1, 0.43)).add(t))
        .add(sin(dot(p, vec2(-0.36, 1.18)).sub(t.mul(1.27))))
        .add(sin(dot(p, vec2(0.88, -0.94)).add(t.mul(0.73))));
      const focus = float(1).sub(smoothstep(float(0.025), float(0.34), wave.abs()));
      const fade = smoothstep(float(0.04), float(0.23), depth)
        .mul(float(1).sub(smoothstep(float(0.6), float(3), depth)));
      shaded.addAssign(vec3(0.19, 0.25, 0.21).mul(focus.mul(fade).mul(uCaustics.y)));
    });
    return vec4(shaded, 1);
  })();

  if (options.vista) {
    material.positionNode = Fn(() => {
      const d = positionLocal.xz.sub(uNear.xy).length();
      const sink = float(1).sub(smoothstep(uNear.z.sub(70), uNear.z, d));
      return vec3(positionLocal.x, positionLocal.y.sub(sink.mul(60)).sub(0.6), positionLocal.z);
    })();
  } else if (!options.software) {
    material.normalNode = Fn(() => {
      const bump = texture(getDetailNoise(), world.xz.mul(0.085)).zw.sub(0.5);
      const n = normalWorld.add(vec3(bump.x, 0, bump.y).mul(mix(float(0.34), float(0.8), aGround.w))).normalize();
      const facet = cross(dFdx(world), dFdy(world)).normalize();
      const up = facet.mul(facet.y.sign()); // screen y runs the other way in WebGL
      return cameraViewMatrix.mul(vec4(mix(n, up, on), 0)).xyz.normalize();
    })();
  }

  material.userData.uNear = uNear;
  material.userData.uCaustics = uCaustics;
  material.userData.update = (time: number, playerPos?: THREE.Vector3) => {
    uTime.value = time;
    if (playerPos) uPlayer.value.copy(playerPos);
  };
  return material;
}
