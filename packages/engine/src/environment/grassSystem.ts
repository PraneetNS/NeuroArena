/**
 * Streamed GPU-instanced grass and wildflowers (one draw call).
 *
 * The meadow is split into 8 m cells whose contents are a pure function of the cell coordinate,
 * so grass never reshuffles as the player moves. Cells entering the radius reuse the slots of
 * cells that left it, a few per frame. Wind, trampling and the distance fade run in the shader.
 */
import * as THREE from 'three/webgpu';
import {
  Fn, attribute, cameraPosition, cos, dot, float, max, mix, positionGeometry, sin, smoothstep, texture, uniform, varying, vec3, vec4
} from 'three/tsl';
import { QualityTier, QUALITY_TIER_TABLE } from '../capability/qualityTiers.js';
import { WATER_LEVEL, getTerrainHeight } from '../terrain/noise.js';
import { writeGrassColor } from '../terrain/groundPalette.js';
import { getDetailNoise } from '../render/detailNoise.js';
import { TimeOfDayState, writeGroundLight } from './timeOfDay.js';

const CELL = 8;
const BLADES_PER_TUFT = 5;
const FLOWERS = [0xf6cf4a, 0xfdf6e6, 0xc79bf0, 0xf28b82].map((hex) => new THREE.Color(hex));

/** Five curved blades plus a small flower head that collapses unless the instance is a flower. */
function buildTuft(): THREE.InstancedBufferGeometry {
  const pos: number[] = [];
  const kind: number[] = []; // x: height 0..1, y: 1 for flower head
  const index: number[] = [];
  for (let b = 0; b < BLADES_PER_TUFT; b++) {
    const a = (b / BLADES_PER_TUFT) * Math.PI * 2 + b * 0.7;
    const r = b === 0 ? 0 : 0.16 + (b % 3) * 0.07;
    const h = 0.62 - (b % 3) * 0.13;
    const w = 0.045;
    const lean = 0.12 + (b % 2) * 0.1;
    const [cx, cz, tx, tz] = [Math.cos(a) * r, Math.sin(a) * r, -Math.sin(a), Math.cos(a)];
    const base = pos.length / 3;
    for (const [side, up] of [[-1, 0], [1, 0], [-0.7, 0.55], [0.7, 0.55], [0, 1]]) {
      const bend = lean * up * up;
      pos.push(cx + tx * w * side + Math.cos(a) * bend, h * up, cz + tz * w * side + Math.sin(a) * bend);
      kind.push(up, 0);
    }
    index.push(base, base + 1, base + 2, base + 1, base + 3, base + 2, base + 2, base + 3, base + 4);
  }
  const top = pos.length / 3;
  for (const [x, y, z] of [[0, 0, 0], [0.075, 0.07, 0], [0, 0.07, 0.075], [-0.075, 0.07, 0], [0, 0.07, -0.075]]) {
    pos.push(x, 0.66 + y, z);
    kind.push(1, 1);
  }
  for (let i = 0; i < 4; i++) index.push(top, top + 1 + i, top + 1 + ((i + 1) % 4));

  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aBlade', new THREE.Float32BufferAttribute(kind, 2));
  geo.setIndex(index);
  return geo;
}

export class GrassSystem {
  public group = new THREE.Group();
  public mesh!: THREE.Mesh;

  private material: THREE.MeshBasicNodeMaterial;
  private place!: THREE.InstancedBufferAttribute; // xyz + scale
  private tint!: THREE.InstancedBufferAttribute; // rgb + yaw (yaw > 10 marks a flower)
  private radius = 0;
  private tuftsPerCell = 0;
  private tier: QualityTier = 'high';
  private sparse = false;
  private cells = new Map<number, number>(); // cell key -> slot
  private freeSlots: number[] = [];
  private queue: number[] = [];
  private lastCellX = NaN;
  private lastCellZ = NaN;
  private lastUpload = 0;
  private readonly rgb = [0, 0, 0];

  private uTime = uniform(0);
  private uLight = uniform(new THREE.Color(1, 1, 1));
  private uSunDirection = uniform(new THREE.Vector3(0, 1, 0));
  private uTransmittedLight = uniform(new THREE.Color(0, 0, 0));
  private uPlayer = uniform(new THREE.Vector3(0, -999, 0));
  private uRadius = uniform(40);
  private uWind = uniform(0.65);

  constructor(initialTier: QualityTier = 'high') {
    this.material = this.createMaterial();
    this.setQuality(initialTier);
  }

  private createMaterial(): THREE.MeshBasicNodeMaterial {
    const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    const noise = getDetailNoise();
    const aPlace = attribute('aPlace', 'vec4');
    const aTint = attribute('aTint', 'vec4');
    const aBlade = attribute('aBlade', 'vec2');
    const gust = texture(noise, aPlace.xz.mul(0.009).add(this.uTime.mul(0.028))).r;

    mat.positionNode = Fn(() => {
      const isFlower = smoothstep(float(9), float(10), aTint.w);
      const yaw = aTint.w;
      const shown = mix(float(1), isFlower, aBlade.y);
      const fade = float(1).sub(smoothstep(this.uRadius.mul(0.6), this.uRadius, aPlace.xz.sub(cameraPosition.xz).length()));
      const p = positionGeometry.mul(aPlace.w).mul(shown).mul(fade);
      const x = p.x.mul(cos(yaw)).sub(p.z.mul(sin(yaw)));
      const z = p.x.mul(sin(yaw)).add(p.z.mul(cos(yaw)));

      const stiffness = aBlade.x.mul(aBlade.x);
      const sway = gust.sub(0.35).mul(0.75).add(sin(this.uTime.mul(2.3).add(aPlace.x.mul(1.7)).add(aPlace.z)).mul(0.07)).mul(this.uWind).mul(stiffness).mul(fade);
      const away = aPlace.xz.sub(this.uPlayer.xz);
      const dist = max(away.length(), float(0.05));
      const press = float(1).sub(smoothstep(float(0.25), float(1.5), dist)).mul(aBlade.x);
      const push = away.div(dist).mul(press.mul(0.5));
      return vec3(
        aPlace.x.add(x).add(sway).add(push.x),
        aPlace.y.add(p.y.mul(float(1).sub(press.mul(0.6)))),
        aPlace.z.add(z).add(sway.mul(0.6)).add(push.y)
      );
    })();

    const vTint = varying(aTint.xyz);
    const vBlade = varying(aBlade);
    const vFlower = varying(aTint.w);
    const vGust = varying(gust);
    // Thin leaves and petals transmit more light toward the viewer when backlit.
    const vBacklit = varying(max(dot(aPlace.xyz.sub(cameraPosition).normalize(), this.uSunDirection), float(0)).pow(3));
    mat.colorNode = Fn(() => {
      const h = vBlade.x;
      const leaf = vTint.mul(mix(float(0.5), float(1.18), h)).mul(vGust.sub(0.5).mul(h).mul(0.45).add(1));
      const hue = vFlower.sub(10).div(7).floor();
      const petal = mix(
        mix(vec3(FLOWERS[0].r, FLOWERS[0].g, FLOWERS[0].b), vec3(FLOWERS[1].r, FLOWERS[1].g, FLOWERS[1].b), hue.clamp(0, 1)),
        mix(vec3(FLOWERS[2].r, FLOWERS[2].g, FLOWERS[2].b), vec3(FLOWERS[3].r, FLOWERS[3].g, FLOWERS[3].b), hue.sub(2).clamp(0, 1)),
        hue.sub(1).clamp(0, 1)
      );
      const pigment = mix(leaf, petal, vBlade.y);
      return vec4(pigment.mul(this.uLight.add(this.uTransmittedLight.mul(vBacklit.mul(h)))), 1);
    })();
    return mat;
  }

  public setQuality(tier: QualityTier): void {
    this.tier = tier;
    const { grassRadius } = QUALITY_TIER_TABLE[tier];
    const grassTuftsPerCell = Math.ceil(QUALITY_TIER_TABLE[tier].grassTuftsPerCell * (this.sparse ? 0.05 : 1));
    if (grassRadius === this.radius && grassTuftsPerCell === this.tuftsPerCell) return;
    this.radius = grassRadius;
    this.tuftsPerCell = grassTuftsPerCell;
    this.uRadius.value = grassRadius;

    const reach = Math.ceil(grassRadius / CELL) + 1;
    let slots = 0;
    for (let z = -reach; z <= reach; z++) for (let x = -reach; x <= reach; x++) if (this.inReach(x, z)) slots++;
    const count = slots * grassTuftsPerCell;

    const geometry = buildTuft();
    this.place = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
    this.tint = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
    geometry.setAttribute('aPlace', this.place);
    geometry.setAttribute('aTint', this.tint);
    geometry.instanceCount = count;

    if (this.mesh) {
      this.mesh.geometry.dispose();
      this.group.remove(this.mesh);
    }
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.name = 'grass';
    this.mesh.frustumCulled = false;
    this.group.add(this.mesh);

    this.cells.clear();
    this.freeSlots = Array.from({ length: slots }, (_, i) => i);
    this.queue = [];
    this.lastCellX = NaN;
  }

  /** A few tufts instead of a meadow, for the blueprint style: a full one would hide the grid. */
  public setSparse(sparse: boolean): void {
    this.sparse = sparse;
    this.setQuality(this.tier);
  }

  private inReach(dx: number, dz: number): boolean {
    return (dx * dx + dz * dz) * CELL * CELL <= (this.radius + CELL) * (this.radius + CELL);
  }

  /** Fills one slot with the deterministic contents of a cell. */
  private fillCell(cellX: number, cellZ: number, slot: number): void {
    const place = this.place.array as Float32Array;
    const tint = this.tint.array as Float32Array;
    let s = (Math.imul(cellX, 73856093) ^ Math.imul(cellZ, 19349663) ^ 0x5bd1e995) >>> 0;
    const rand = () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };

    for (let i = 0; i < this.tuftsPerCell; i++) {
      const o = (slot * this.tuftsPerCell + i) * 4;
      const x = (cellX + rand()) * CELL;
      const z = (cellZ + rand()) * CELL;
      const [r1, r2, r3, r4] = [rand(), rand(), rand(), rand()];
      place[o + 3] = 0;

      const density = writeGrassColor(x, z, this.rgb, 0);
      if (r1 > density) continue;
      const y = getTerrainHeight(x, z);
      if (y < WATER_LEVEL + 0.5 || y > 66) continue;
      const dx = getTerrainHeight(x + 0.6, z) - y;
      const dz = getTerrainHeight(x, z + 0.6) - y;
      if (dx * dx + dz * dz > 0.16) continue; // steeper than ~34 degrees

      place[o] = x;
      place[o + 1] = y - 0.03;
      place[o + 2] = z;
      place[o + 3] = 0.75 + r2 * 0.7;
      const shade = 0.86 + r3 * 0.28;
      tint[o] = this.rgb[0] * shade * (1 + (r4 - 0.5) * 0.18);
      tint[o + 1] = this.rgb[1] * shade;
      tint[o + 2] = this.rgb[2] * shade;
      // Flowers encode their hue in the integer part above 10 (7 apart, always > 2*PI of yaw).
      tint[o + 3] = r4 < 0.055 * density ? 10 + Math.floor(r2 * 4) * 7 + r3 * 6 : r3 * Math.PI * 2;
    }
  }

  public update(time: number, cameraPos: THREE.Vector3, playerPos: THREE.Vector3, state: TimeOfDayState): void {
    this.uTime.value = time;
    this.uPlayer.value.copy(playerPos);
    writeGroundLight(state, this.uLight.value);
    this.uSunDirection.value.copy(state.keyDirection);
    this.uTransmittedLight.value.copy(state.keyColor).multiplyScalar(this.sparse ? 0 : Math.min(0.44, state.keyIntensity * 0.18));

    const cx = Math.floor(cameraPos.x / CELL);
    const cz = Math.floor(cameraPos.z / CELL);
    if (cx !== this.lastCellX || cz !== this.lastCellZ) {
      this.lastCellX = cx;
      this.lastCellZ = cz;
      for (const [key, slot] of this.cells) {
        if (!this.inReach(Math.floor(key / 4096) - 2048 - cx, (key % 4096) - 2048 - cz)) {
          this.cells.delete(key);
          this.freeSlots.push(slot);
        }
      }
      this.queue.length = 0;
      const reach = Math.ceil(this.radius / CELL) + 1;
      for (let dz = -reach; dz <= reach; dz++) {
        for (let dx = -reach; dx <= reach; dx++) {
          const key = (cx + dx + 2048) * 4096 + (cz + dz + 2048);
          if (this.inReach(dx, dz) && !this.cells.has(key)) this.queue.push(key);
        }
      }
      const distSq = (key: number) => (Math.floor(key / 4096) - 2048 - cx) ** 2 + ((key % 4096) - 2048 - cz) ** 2;
      this.queue.sort((a, b) => distSq(b) - distSq(a)); // nearest last, popped first
    }

    if (this.queue.length === 0) return;
    const deadline = performance.now() + 2.5;
    do {
      const key = this.queue.pop()!;
      const slot = this.freeSlots.pop();
      if (slot === undefined) break;
      this.cells.set(key, slot);
      this.fillCell(Math.floor(key / 4096) - 2048, (key % 4096) - 2048, slot);
    } while (this.queue.length > 0 && performance.now() < deadline);

    // Whole-buffer uploads (three r170 mis-sizes partial WebGPU updates), so batch filled cells together.
    if (this.queue.length === 0 || performance.now() - this.lastUpload > 90) {
      this.lastUpload = performance.now();
      this.place.needsUpdate = true;
      this.tint.needsUpdate = true;
    }
  }

  public setWindStrength(strength: number): void {
    this.uWind.value = strength;
  }

  public getStats(): { bladeCount: number; triangles: number; drawCalls: number } {
    const tufts = this.cells.size * this.tuftsPerCell;
    return {
      bladeCount: tufts * BLADES_PER_TUFT,
      triangles: tufts * (BLADES_PER_TUFT * 3 + 4),
      drawCalls: this.group.visible ? 1 : 0
    };
  }
}
