/**
 * Stylized Atmospheric Particles (Floating Pollen, Dust Motes, & Spores).
 * Renders 1,200 floating ambient particles in a bounding volume centered on the camera.
 * Dynamic coloring driven by time of day:
 * - Sunrise / Golden Hour: radiant amber & honey dust motes
 * - Midday: subtle pollen grains
 * - Dusk / Blue Hour: bioluminescent teal spores and fireflies
 */

import * as THREE from 'three/webgpu';
import type { SurfaceType } from '../audio.js';
import { QualityTier, QUALITY_TIER_TABLE } from '../capability/qualityTiers.js';
import { TimeOfDayState } from './timeOfDay.js';

const STEP_CAPACITY = 40;
const STEP_COLORS: Record<SurfaceType, number> = { grass: 0xaab67c, sand: 0xd6b48e, rock: 0xb4b1ac, water: 0x9fdbeb };

export class AtmosphereParticles {
  public group = new THREE.Group();
  private points: THREE.Points;
  private particleCount = 1200;
  private positions: Float32Array;
  private velocities: Float32Array;
  private material: THREE.PointsMaterial;
  private bounds = { x: 50, y: 16, z: 50 };
  private steps = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1, 0), new THREE.MeshBasicMaterial(), STEP_CAPACITY
  );
  private stepPool = Array.from({ length: STEP_CAPACITY }, () => ({
    position: new THREE.Vector3(), velocity: new THREE.Vector3(), age: 1, color: new THREE.Color(), water: false
  }));
  private stepCursor = 0;
  private stepTransform = new THREE.Matrix4();

  constructor() {
    const geo = new THREE.BufferGeometry();
    this.positions = new Float32Array(this.particleCount * 3);
    this.velocities = new Float32Array(this.particleCount * 3);

    for (let i = 0; i < this.particleCount; i++) {
      this.positions[i * 3 + 0] = (Math.random() - 0.5) * this.bounds.x * 2;
      this.positions[i * 3 + 1] = Math.random() * this.bounds.y;
      this.positions[i * 3 + 2] = (Math.random() - 0.5) * this.bounds.z * 2;

      this.velocities[i * 3 + 0] = (Math.random() - 0.5) * 0.4;
      this.velocities[i * 3 + 1] = (Math.random() - 0.5) * 0.25;
      this.velocities[i * 3 + 2] = (Math.random() - 0.5) * 0.4;
    }

    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));

    this.material = new THREE.PointsMaterial({
      color: 0xffedd5,
      size: 0.18,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });

    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    this.group.add(this.points);
    this.steps.count = 0;
    this.steps.frustumCulled = false;
    this.steps.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.steps);
  }

  public kickUp(position: THREE.Vector3, surface: SurfaceType, waterLevel: number): void {
    if (!this.group.visible) return;
    const water = surface === 'water';
    for (let i = 0; i < 6; i++) {
      const mote = this.stepPool[this.stepCursor];
      this.stepCursor = (this.stepCursor + 1) % STEP_CAPACITY;
      const angle = Math.random() * Math.PI * 2;
      const dx = Math.cos(angle);
      const dz = Math.sin(angle);
      mote.position.set(position.x + dx * 0.16, (water ? waterLevel : position.y) + 0.07, position.z + dz * 0.16);
      mote.velocity.set(dx * 0.6, (water ? 0.85 : 0.25) + Math.random() * 0.6, dz * 0.6);
      mote.age = 0;
      mote.color.setHex(STEP_COLORS[surface]);
      mote.water = water;
    }
  }

  public update(dt: number, timeState: TimeOfDayState, cameraPos: THREE.Vector3): void {
    let activeSteps = 0;
    for (const mote of this.stepPool) {
      if (mote.age >= 0.42) continue;
      mote.age += dt;
      if (mote.age >= 0.42) continue;
      mote.position.addScaledVector(mote.velocity, dt);
      mote.velocity.y -= dt * (mote.water ? 5.5 : 1.3);
      const radius = (mote.water ? 0.045 : 0.067) * (1 - mote.age / 0.42);
      this.stepTransform.makeScale(radius, radius, radius).setPosition(mote.position);
      this.steps.setMatrixAt(activeSteps, this.stepTransform);
      this.steps.setColorAt(activeSteps++, mote.color);
    }
    this.steps.count = activeSteps;
    if (activeSteps) {
      this.steps.instanceMatrix.needsUpdate = true;
      if (this.steps.instanceColor) this.steps.instanceColor.needsUpdate = true;
    }

    const posAttr = this.points.geometry.attributes.position as THREE.BufferAttribute;
    const array = posAttr.array as Float32Array;

    // Adapt particle color and glow by time of day
    if (timeState.isGoldenHour) {
      this.material.color.setHex(0xfbbf24); // Warm golden honey motes
      this.material.size = 0.07;
      this.material.opacity = 0.55;
    } else if (timeState.timeHours >= 19.0 || timeState.timeHours < 5.5) {
      this.material.color.setHex(0x38bdf8); // Glowing bioluminescent cyan night spores
      this.material.size = 0.11;
      this.material.opacity = 0.8;
    } else {
      this.material.color.setHex(0xfef08a); // Subtle midday pollen
      this.material.size = 0.05;
      this.material.opacity = 0.3;
    }

    const halfX = this.bounds.x;
    const halfZ = this.bounds.z;
    const maxY = this.bounds.y;

    for (let i = 0; i < this.particleCount; i++) {
      const idx = i * 3;
      array[idx + 0] += this.velocities[idx + 0] * dt;
      array[idx + 1] += this.velocities[idx + 1] * dt;
      array[idx + 2] += this.velocities[idx + 2] * dt;

      // Wrap around camera focal center
      const relX = array[idx + 0] - cameraPos.x;
      const relY = array[idx + 1] - cameraPos.y;
      const relZ = array[idx + 2] - cameraPos.z;

      if (relX > halfX) array[idx + 0] -= halfX * 2;
      if (relX < -halfX) array[idx + 0] += halfX * 2;
      if (relY > maxY) array[idx + 1] -= maxY;
      if (relY < -2.0) array[idx + 1] += maxY;
      if (relZ > halfZ) array[idx + 2] -= halfZ * 2;
      if (relZ < -halfZ) array[idx + 2] += halfZ * 2;
    }

    posAttr.needsUpdate = true;
  }

  public setQuality(tier: QualityTier): void {
    const count = QUALITY_TIER_TABLE[tier].atmosphereParticles;
    if (count <= 0) {
      this.group.visible = false;
    } else {
      this.group.visible = true;
      this.points.geometry.setDrawRange(0, count);
    }
  }
}
