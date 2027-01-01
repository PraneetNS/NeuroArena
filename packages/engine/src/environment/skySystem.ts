/**
 * Painterly sky dome (TSL): horizon-to-zenith gradient, sun glow and disc, moon, stars, and
 * clouds projected onto a flat layer overhead so they recede towards the horizon.
 */
import * as THREE from 'three/webgpu';
import {
  Fn, cameraPosition, dot, float, max, mix, normalize, positionWorld, sin, smoothstep, texture, uniform, vec2, vec3, vec4
} from 'three/tsl';
import { getDetailNoise } from '../render/detailNoise.js';
import { blueprintGrid } from '../terrain/terrainMaterial.js';
import { TimeOfDayState } from './timeOfDay.js';

export class SkySystem {
  public mesh: THREE.Mesh;
  public material: THREE.MeshBasicNodeMaterial;

  private uSunDirection = uniform(new THREE.Vector3(0.5, 0.6, 0.3).normalize());
  private uMoonDirection = uniform(new THREE.Vector3(-0.5, 0.6, -0.3).normalize());
  private uSunColor = uniform(new THREE.Color(0xffedd5));
  private uDaylight = uniform(1);
  private uZenithColor = uniform(new THREE.Color(0x3f86d6));
  private uHorizonColor = uniform(new THREE.Color(0xcfe3f0));
  private uCloudTint = uniform(new THREE.Color(1, 1, 1));
  private uStarOpacity = uniform(0);
  private uTime = uniform(0);
  private uCloudDensity = uniform(0.55);

  constructor() {
    this.material = this.createSkyMaterial();
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(2200, 32, 20), this.material);
    this.mesh.name = 'sky';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -100;
  }

  public useSoftwareSky(): void {
    this.material.dispose();
    this.material = this.createSkyMaterial(true);
    this.mesh.material = this.material;
    this.mesh.geometry.dispose();
    this.mesh.geometry = new THREE.SphereGeometry(2200, 12, 8);
    // The dome has depth writes off. Draw it behind opaque geometry without shading covered pixels.
    this.mesh.renderOrder = 2;
  }

  private createSkyMaterial(software = false): THREE.MeshBasicNodeMaterial {
    const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });

    mat.colorNode = Fn(() => {
      const ray = normalize(positionWorld.sub(cameraPosition));
      const up = max(ray.y, float(0));

      // The horizon band stays exactly fog-coloured so distant terrain dissolves into it.
      const base = mix(this.uHorizonColor, this.uZenithColor, smoothstep(float(0.02), float(0.62), up));

      const cosSun = max(float(0), dot(ray, this.uSunDirection));
      if (software) {
        const sun = smoothstep(float(0.94), float(1), cosSun).mul(0.22)
          .add(smoothstep(float(0.99925), float(0.9996), cosSun).mul(5)).mul(this.uDaylight);
        const moon = smoothstep(float(0.9991), float(0.9994), dot(ray, this.uMoonDirection))
          .mul(float(1).sub(this.uDaylight));
        return vec4(base.add(this.uSunColor.mul(sun)).add(moon)
          .mul(mix(float(1), float(0.22), blueprintGrid.on)), 1);
      }
      const noise = getDetailNoise();
      const halo = cosSun.pow(6).mul(0.16).add(cosSun.pow(48).mul(0.3));
      const disc = smoothstep(float(0.99925), float(0.9996), cosSun).mul(5);
      const sun = this.uSunColor.mul(halo.add(disc)).mul(this.uDaylight);

      const cosMoon = max(float(0), dot(ray, this.uMoonDirection));
      const night = float(1).sub(this.uDaylight);
      const moon = vec3(0.86, 0.92, 1).mul(
        smoothstep(float(0.9991), float(0.9994), cosMoon).mul(1.6).add(cosMoon.pow(180).mul(0.16))
      ).mul(night);

      const cell = ray.mul(170);
      const hash = sin(dot(cell.floor(), vec3(12.9898, 78.233, 45.164))).mul(43758.5453).fract();
      const spark = float(1).sub(smoothstep(float(0.01), float(0.07), dot(cell.fract().sub(0.5), cell.fract().sub(0.5))));
      const stars = smoothstep(float(0.972), float(1), hash).mul(spark).mul(this.uStarOpacity).mul(smoothstep(float(0.03), float(0.25), up));

      const layer = ray.xz.div(up.add(0.13));
      const wind = vec2(this.uTime.mul(0.0011), this.uTime.mul(0.0004));
      const large = texture(noise, layer.mul(0.045).add(wind)).r;
      const wisps = texture(noise, layer.mul(0.15).sub(wind.mul(1.7))).r;
      const puff = large.mul(0.7).add(wisps.mul(0.3));
      const cover = smoothstep(float(0.5), float(0.68), puff)
        .mul(smoothstep(float(0.03), float(0.2), up))
        .mul(this.uCloudDensity).mul(1.5).min(0.92);
      const lit = this.uCloudTint.mul(mix(float(1), float(0.74), smoothstep(float(0.6), float(0.82), puff)))
        .add(this.uSunColor.mul(cosSun.pow(8)).mul(0.22).mul(this.uDaylight));

      // Dark in the blueprint style: light beams add to the sky and vanished against a bright one.
      const dim = mix(float(1), float(0.22), blueprintGrid.on);
      return vec4(mix(base.add(sun).add(moon).mul(dim).add(vec3(stars)), lit.mul(dim), cover), 1);
    })();
    return mat;
  }

  public update(state: TimeOfDayState, elapsedTime: number): void {
    this.uSunDirection.value.copy(state.sunDirection);
    this.uMoonDirection.value.copy(state.moonDirection);
    this.uSunColor.value.copy(state.sunColor);
    this.uDaylight.value = THREE.MathUtils.smoothstep(state.sunDirection.y, -0.12, 0.08);
    this.uZenithColor.value.copy(state.zenithColor);
    this.uHorizonColor.value.copy(state.fogColor);
    this.uCloudTint.value.copy(state.cloudTint);
    this.uStarOpacity.value = state.starOpacity;
    this.uTime.value = elapsedTime;
  }

  public setCloudDensity(density: number): void {
    this.uCloudDensity.value = Math.max(0, Math.min(1, density));
  }
}
