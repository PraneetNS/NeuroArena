/**
 * Painterly water (TSL): depth tint and shoreline foam from the terrain depth map, moving
 * ripples, sky reflection by viewing angle, and sun glitter. Nearby high-tier water also
 * samples a quarter-resolution planar reflection of the world.
 */
import * as THREE from 'three/webgpu';
import {
  Fn, cameraPosition, dot, float, max, mix, normalize, positionWorld, reflector, sin, smoothstep, texture, uniform, vec3, vec4
} from 'three/tsl';
import { getDetailNoise } from '../render/detailNoise.js';
import { blueprintGrid } from '../terrain/terrainMaterial.js';
import { DEPTH_MAP_RANGE } from '../terrain/terrainWorker.js';
import { WATER_LEVEL } from '../terrain/noise.js';
import { TimeOfDayState, writeGroundLight } from './timeOfDay.js';

const WORLD_SIZE = 2000;

export class WaterSystem {
  public mesh: THREE.Mesh;
  public group = new THREE.Group();
  public waterLevel = WATER_LEVEL;

  private uTime = uniform(0);
  private uKeyDirection = uniform(new THREE.Vector3(0.5, 0.6, 0.3));
  private uKeyColor = uniform(new THREE.Color(0xfff3db));
  private uLight = uniform(new THREE.Color(1, 1, 1));
  private uHorizon = uniform(new THREE.Color(0xcfe3f0));
  private uZenith = uniform(new THREE.Color(0x3f86d6));
  private depthTexture: ReturnType<typeof texture>;
  private readonly baseMaterial: THREE.MeshBasicNodeMaterial;
  private readonly mirrorMaterial: THREE.MeshBasicNodeMaterial;

  constructor() {
    const flat = new THREE.DataTexture(new Uint8Array([90]), 1, 1, THREE.RedFormat);
    flat.needsUpdate = true;
    this.depthTexture = texture(flat);
    const plane = new THREE.Object3D();
    plane.rotation.x = -Math.PI / 2;
    this.baseMaterial = this.makeMaterial();
    this.mirrorMaterial = this.makeMaterial(reflector({ target: plane, resolution: 0.24, bounces: false }));
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(WORLD_SIZE * 2, WORLD_SIZE * 2).rotateX(-Math.PI / 2), this.baseMaterial);
    this.mesh.name = 'water';
    this.mesh.position.y = this.waterLevel;
    this.mesh.add(plane);
    this.group.add(this.mesh);
  }

  private makeMaterial(mirror?: ReturnType<typeof reflector>): THREE.MeshBasicNodeMaterial {
    const noise = getDetailNoise();

    const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    material.colorNode = Fn(() => {
      const p = positionWorld;
      const t = this.uTime;
      const r1 = texture(noise, p.xz.mul(0.031).add(t.mul(0.012))).zw.sub(0.5);
      const r2 = texture(noise, p.xz.mul(0.083).sub(t.mul(0.017))).zw.sub(0.5);
      const ripple = r1.add(r2.mul(0.7));
      const n = normalize(vec3(ripple.x.mul(0.55), 1, ripple.y.mul(0.55)));

      const depth = this.depthTexture.uv(p.xz.div(WORLD_SIZE).add(0.5)).r.mul(DEPTH_MAP_RANGE);
      const deep = smoothstep(float(0.1), float(3.2), depth);
      const body = mix(vec3(0.16, 0.5, 0.47), vec3(0.025, 0.13, 0.22), deep).mul(this.uLight);

      const view = normalize(cameraPosition.sub(p));
      const facing = max(dot(view, n), float(0.02));
      const fresnel = float(1).sub(facing).pow(4).mul(0.75).add(0.06);
      const sky = mix(this.uHorizon, this.uZenith, facing.mul(0.8));
      const halfway = normalize(view.add(this.uKeyDirection));
      const glitter = max(dot(n, halfway), float(0)).pow(260).mul(1.8);

      const wash = sin(depth.mul(9).sub(t.mul(1.5)).add(r1.x.mul(9))).mul(0.5).add(0.5);
      const foam = float(1).sub(smoothstep(float(0.08), float(0.6), depth)).mul(wash.mul(0.55).add(0.25));

      const reflection = mirror ? mix(sky, mirror.rgb, 0.72) : sky;
      const surface = mix(body, reflection, fresnel).add(this.uKeyColor.mul(glitter));
      const alpha = mix(float(0.55), float(0.95), smoothstep(float(0), float(1.8), depth)).max(fresnel);
      // Blueprint: dark water with glowing ripples along the shore.
      const { on } = blueprintGrid;
      const crest = mix(this.uLight.mul(0.92), vec3(0.016, 0.65, 0.86), on);
      return vec4(mix(surface.mul(mix(float(1), float(0.25), on)), crest, foam), alpha);
    })();

    return material;
  }

  /** Depth map covers the 2 km world; outside it the edge texel (open sea or buried) repeats. */
  public setDepthMap(depth: THREE.DataTexture): void {
    this.depthTexture.value = depth;
  }

  public update(time: number, state: TimeOfDayState): void {
    this.uTime.value = time;
    this.uKeyDirection.value.copy(state.keyDirection);
    this.uKeyColor.value.copy(state.keyColor).multiplyScalar(Math.min(1, state.keyIntensity * 0.5));
    writeGroundLight(state, this.uLight.value);
    this.uHorizon.value.copy(state.fogColor);
    this.uZenith.value.copy(state.zenithColor);
  }

  public setWaterLevel(level: number): void {
    this.waterLevel = level;
    this.mesh.position.y = level;
  }

  public usePlanarReflection(enabled: boolean): void {
    this.mesh.material = enabled ? this.mirrorMaterial : this.baseMaterial;
  }

  public getStats(): { triangles: number; drawCalls: number } {
    return { triangles: 2, drawCalls: this.group.visible ? 1 : 0 };
  }
}
