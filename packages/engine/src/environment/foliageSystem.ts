/**
 * Instanced low-poly trees, rocks and biome landmarks.
 *
 * Placement is deterministic for the whole world and indexed on a spatial grid (also used for
 * collision). Instance buffers hold only what is near the camera and are refreshed as it moves:
 * full models close by, a cheap silhouette further out, nothing past the tier's tree distance.
 */
import * as THREE from 'three/webgpu';
import { QualityTier, QUALITY_TIER_TABLE } from '../capability/qualityTiers.js';
import { BIOME_FOOTPRINTS, MINE_FOOTPRINTS, WATER_LEVEL, biomeWeight, fbm, getTerrainHeight, getTerrainSlope } from '../terrain/noise.js';

export type FoliageType = 'pine' | 'oak' | 'rock' | 'column' | 'billboard' | 'spire' | 'menhir' | 'sail' | 'reed';

export interface FoliageObject {
  id: number;
  type: FoliageType;
  position: THREE.Vector3;
  /** Solid radius for collision; 0 means walk-through. */
  radius: number;
  height: number;
  rotationY: number;
  scale: number;
  color: THREE.Color;
}

const CELL = 64;
const REFRESH_DISTANCE = 14;
/** Room to work: the mines and the Reactor. The arrival clearing is handled where trees are placed. */
const KEEP_CLEAR = [
  ...MINE_FOOTPRINTS.map((m) => ({ x: m.x, z: m.z, r: 31 })),
  { x: -34, z: -18, r: 14 },
  // Ghost arenas at the mines' edges (MINES[].arena in @na/game-core).
  { x: 30, z: 30, r: 11 }, // the Sentence Door
  { x: 30, z: -288, r: 13 }, { x: 272, z: 10, r: 13 }, { x: -70, z: 272, r: 13 }
];
const TREE_TYPES: readonly FoliageType[] = ['pine', 'oak'];

const TREE_TINTS: Record<string, [oak: number, pine: number]> = {
  wilds: [0xa6d86a, 0x6fb67c],
  meadow_of_verse: [0xaee070, 0x78c080],
  weathered_archive: [0xf4b455, 0xd6a45a],
  echo_hollow: [0xbfa2f5, 0x8d86d4],
  billboard_flats: [0xecc66a, 0xc8b670],
  foreign_shore: [0x86d8c2, 0x5fb8b0],
  the_fen: [0x9fcf9a, 0x74ad90]
};

/** Landmark kit per biome, in BIOME_FOOTPRINTS order: something recognisable to walk towards from a distance. */
const LANDMARKS: Array<{ type: FoliageType; count: number; minScale: number; maxScale: number; radius: number; color: number }> = [
  { type: 'menhir', count: 26, minScale: 1.1, maxScale: 2.3, radius: 0.9, color: 0xb9bdae },
  { type: 'column', count: 40, minScale: 0.9, maxScale: 1.7, radius: 0.9, color: 0xd9c4a0 },
  { type: 'spire', count: 34, minScale: 1.0, maxScale: 2.7, radius: 1.1, color: 0xa78bfa },
  { type: 'billboard', count: 22, minScale: 1.0, maxScale: 1.5, radius: 0.7, color: 0xf0d8a8 },
  { type: 'sail', count: 20, minScale: 1.0, maxScale: 1.7, radius: 0.7, color: 0xf1ead8 },
  { type: 'reed', count: 150, minScale: 0.8, maxScale: 1.6, radius: 0, color: 0xa3b58a }
];

const WHITE = 0xffffff;
const BARK = 0x9a7656;

function part(geo: THREE.BufferGeometry, hex: number, x = 0, y = 0, z = 0): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.translate(x, y, z);
  g.computeVertexNormals(); // flat facets
  const base = new THREE.Color(hex);
  const position = g.attributes.position;
  const colors = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    const ao = 0.62 + 0.38 * Math.min(1, Math.max(0, position.getY(i)) / 2.2); // contact shade
    colors[i * 3] = base.r * ao;
    colors[i * 3 + 1] = base.g * ao;
    colors[i * 3 + 2] = base.b * ao;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.deleteAttribute('uv');
  return g;
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const total = parts.reduce((n, p) => n + p.attributes.position.count, 0);
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) {
    const data = new Float32Array(total * 3);
    let o = 0;
    for (const p of parts) {
      data.set(p.attributes[name].array as Float32Array, o);
      o += p.attributes[name].array.length;
    }
    out.setAttribute(name, new THREE.BufferAttribute(data, 3));
  }
  return out;
}

/** Pushes vertices in and out by a hash of their position, so shared corners stay welded. */
function roughen(geo: THREE.BufferGeometry, amount: number, squash = 1): THREE.BufferGeometry {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const n = Math.sin(x * 12.9 + y * 78.2 + z * 37.7) * 43758.5;
    const k = 1 + (n - Math.floor(n) - 0.5) * amount;
    p.setXYZ(i, x * k, y * k * squash, z * k);
  }
  return geo;
}

const GEOMETRY: Record<FoliageType, () => THREE.BufferGeometry> = {
  pine: () => merge([
    part(new THREE.CylinderGeometry(0.16, 0.34, 1.9, 5), BARK, 0, 0.95),
    part(roughen(new THREE.ConeGeometry(2.0, 2.7, 7), 0.14), 0xd0d0d0, 0, 2.6),
    part(roughen(new THREE.ConeGeometry(1.55, 2.4, 7), 0.14), 0xe6e6e6, 0, 4.1),
    part(roughen(new THREE.ConeGeometry(1.0, 2.2, 6), 0.1), WHITE, 0, 5.6)
  ]),
  oak: () => merge([
    part(new THREE.CylinderGeometry(0.22, 0.46, 2.7, 6), BARK, 0, 1.35),
    part(roughen(new THREE.IcosahedronGeometry(1.9, 1), 0.2, 0.82), 0xf0f0f0, 0, 4.1),
    part(roughen(new THREE.IcosahedronGeometry(1.25, 0), 0.2, 0.85), WHITE, 1.35, 3.4, 0.5),
    part(roughen(new THREE.IcosahedronGeometry(1.15, 0), 0.2, 0.85), 0xdadada, -1.15, 3.2, -0.6)
  ]),
  rock: () => part(roughen(new THREE.IcosahedronGeometry(1.2, 1), 0.42, 0.72), WHITE, 0, 0.35),
  menhir: () => merge([part(roughen(new THREE.CylinderGeometry(0.42, 0.72, 3.8, 6, 3), 0.16), WHITE, 0, 1.8)]),
  column: () => merge([
    part(new THREE.BoxGeometry(1.7, 0.5, 1.7), 0xe0e0e0, 0, 0.2),
    part(roughen(new THREE.CylinderGeometry(0.52, 0.62, 4.6, 9, 3), 0.05), WHITE, 0, 2.7),
    part(roughen(new THREE.CylinderGeometry(0.95, 0.6, 0.5, 9), 0.1), 0xe8e8e8, 0, 5.1)
  ]),
  spire: () => merge([
    part(new THREE.ConeGeometry(0.62, 5.6, 5), WHITE, 0, 2.6),
    part(new THREE.ConeGeometry(0.4, 3.2, 5).rotateZ(0.32), 0xdcdcdc, 0.75, 1.4, 0.2),
    part(new THREE.ConeGeometry(0.34, 2.4, 5).rotateZ(-0.42), 0xcfcfcf, -0.7, 1.0, -0.25)
  ]),
  billboard: () => merge([
    part(new THREE.CylinderGeometry(0.11, 0.14, 3.6, 5), 0x7a5a42, -1.5, 1.8),
    part(new THREE.CylinderGeometry(0.11, 0.14, 3.6, 5), 0x7a5a42, 1.5, 1.8),
    part(new THREE.BoxGeometry(4.6, 2.2, 0.16), WHITE, 0, 4.2),
    part(new THREE.BoxGeometry(3.7, 0.34, 0.2), 0xc85a48, 0, 4.72),
    part(new THREE.BoxGeometry(3.7, 0.16, 0.2), 0x8c7a68, 0, 4.2),
    part(new THREE.BoxGeometry(2.6, 0.16, 0.2), 0x8c7a68, -0.55, 3.8)
  ]),
  sail: () => {
    const cloth = new THREE.BufferGeometry();
    cloth.setAttribute('position', new THREE.Float32BufferAttribute([
      0.1, 1.0, 0, 2.3, 1.3, 0.5, 0.1, 5.2, 0, 2.3, 1.3, 0.5, 0.1, 1.0, 0, 0.1, 5.2, 0
    ], 3));
    return merge([part(new THREE.CylinderGeometry(0.08, 0.13, 5.6, 5), BARK, 0, 2.7), part(cloth, WHITE)]);
  },
  reed: () => merge([0, 1, 2, 3].map((i) =>
    part(new THREE.ConeGeometry(0.06, 1.9 + i * 0.3, 3).rotateZ((i - 1.5) * 0.09), i % 2 ? 0xe0e0e0 : WHITE, (i - 1.5) * 0.22, 0.85, (i % 2) * 0.2)
  ))
};

/** Far silhouettes: under 30 triangles, same proportions as the full tree. */
const FAR_GEOMETRY: Partial<Record<FoliageType, () => THREE.BufferGeometry>> = {
  pine: () => merge([
    part(new THREE.ConeGeometry(1.95, 3.2, 6, 1, true), 0xdadada, 0, 2.7),
    part(new THREE.ConeGeometry(1.35, 3.2, 6, 1, true), WHITE, 0, 4.9),
    part(new THREE.CylinderGeometry(0.2, 0.3, 1.4, 3, 1, true), BARK, 0, 0.7)
  ]),
  oak: () => merge([
    part(roughen(new THREE.IcosahedronGeometry(2.1, 0), 0.16, 0.8), 0xececec, 0, 3.9),
    part(new THREE.CylinderGeometry(0.26, 0.42, 2.6, 3, 1, true), BARK, 0, 1.3)
  ])
};

class InstancePool {
  public readonly mesh: THREE.InstancedMesh;
  private used = 0;
  private static readonly dummy = new THREE.Object3D();

  constructor(public readonly triangles: number, geometry: THREE.BufferGeometry, material: THREE.Material, private capacity: number, name: string, shadows: boolean) {
    this.mesh = new THREE.InstancedMesh(geometry, material, capacity);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.mesh.name = name;
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = shadows;
    this.mesh.receiveShadow = shadows;
  }

  public begin(): void {
    this.used = 0;
  }

  public add(o: FoliageObject): void {
    if (this.used >= this.capacity) return;
    const d = InstancePool.dummy;
    d.position.copy(o.position);
    d.rotation.set(0, o.rotationY, 0);
    d.scale.setScalar(o.scale);
    d.updateMatrix();
    this.mesh.setMatrixAt(this.used, d.matrix);
    this.mesh.setColorAt(this.used++, o.color);
  }

  public end(): void {
    this.mesh.count = this.used;
    this.mesh.visible = this.used > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
  }
}

export class FoliageSystem {
  public group = new THREE.Group();

  private near = new Map<FoliageType, InstancePool>();
  private far = new Map<FoliageType, InstancePool>();
  private grid = new Map<string, FoliageObject[]>();
  private nextId = 0;
  private nearDistance = 80;
  private farDistance = 240;
  private treesVisible = true;
  private rocksVisible = true;
  private readonly center = new THREE.Vector3(NaN, 0, 0);

  constructor() {
    const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    for (const type of Object.keys(GEOMETRY) as FoliageType[]) {
      const geometry = GEOMETRY[type]();
      geometry.computeBoundingBox();
      this.near.set(type, this.createPool(geometry, material, type, true));
      const farGeometry = FAR_GEOMETRY[type];
      if (farGeometry) this.far.set(type, this.createPool(farGeometry(), material, `${type}-far`, false));
    }
    this.placeWorld();
  }

  private createPool(geometry: THREE.BufferGeometry, material: THREE.Material, name: string, shadows: boolean): InstancePool {
    const pool = new InstancePool(geometry.attributes.position.count / 3, geometry, material, shadows ? 700 : 2400, `foliage-${name}`, shadows);
    this.group.add(pool.mesh);
    return pool;
  }

  private place(type: FoliageType, x: number, z: number, scale: number, radius: number, rotationY: number, color: THREE.Color, sink = 0): void {
    const object: FoliageObject = {
      id: this.nextId++, type, radius: radius * scale, rotationY, scale, color,
      height: (this.near.get(type)?.mesh.geometry.boundingBox?.max.y ?? 0) * scale,
      position: new THREE.Vector3(x, getTerrainHeight(x, z) - sink * scale, z)
    };
    const key = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
    const cell = this.grid.get(key);
    if (cell) cell.push(object);
    else this.grid.set(key, [object]);
  }

  private placeWorld(): void {
    let seed = 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    const biomeAt = (x: number, z: number): number => {
      let best = -1;
      let weight = 0.35;
      BIOME_FOOTPRINTS.forEach((_, i) => {
        const w = biomeWeight(i, x, z);
        if (w > weight) [best, weight] = [i, w];
      });
      return best;
    };
    const jitter = (hex: number) => new THREE.Color(hex).offsetHSL((rand() - 0.5) * 0.035, 0, (rand() - 0.5) * 0.09);

    // Groves and clearings: tree chance follows low-frequency noise instead of being uniform.
    const step = 13;
    for (let gx = -940; gx <= 940; gx += step) {
      for (let gz = -940; gz <= 940; gz += step) {
        const x = gx + (rand() - 0.5) * step;
        const z = gz + (rand() - 0.5) * step;
        const [roll, pick, size, spin] = [rand(), rand(), rand(), rand() * Math.PI * 2];
        if (x * x + (z - 10) * (z - 10) < 26 * 26 || KEEP_CLEAR.some((c) => (x - c.x) ** 2 + (z - c.z) ** 2 < c.r * c.r)) continue;
        const h = getTerrainHeight(x, z);
        if (h < WATER_LEVEL + 0.7 || h > 84) continue;
        const slope = getTerrainSlope(x, z);
        const biome = biomeAt(x, z);
        const id = biome < 0 ? 'wilds' : BIOME_FOOTPRINTS[biome].id;

        if (slope > 0.6 ? roll < 0.2 : roll < 0.035) {
          this.place('rock', x, z, 0.5 + size * (slope > 0.6 ? 1.9 : 0.9), 1.0, spin, jitter(id === 'echo_hollow' ? 0x77739f : 0xa8a49a), 0.25);
          continue;
        }
        if (slope > 0.55) continue;
        const grove = fbm(x * 0.0075 + 60, z * 0.0075 - 40, 2);
        const sparse = id === 'billboard_flats' ? 0.12 : id === 'foreign_shore' ? 0.22 : id === 'weathered_archive' ? 0.5 : id === 'the_fen' ? 0.55 : 1;
        if (pick > (grove > 0.08 ? 0.62 : 0.055) * sparse) continue;
        const type: FoliageType = h > 34 || grove > 0.36 ? 'pine' : roll < 0.68 ? 'oak' : 'pine';
        this.place(type, x, z, 0.8 + size * 0.75, 0.45, spin, jitter(TREE_TINTS[id][type === 'oak' ? 0 : 1]));
      }
    }

    LANDMARKS.forEach((kit, i) => {
      const b = BIOME_FOOTPRINTS[i];
      for (let placed = 0, tries = 0; placed < kit.count && tries < kit.count * 14; tries++) {
        const r = Math.sqrt(rand()) * b.radius * 0.85;
        const a = rand() * Math.PI * 2;
        const x = b.x + Math.cos(a) * r;
        const z = b.z + Math.sin(a) * r;
        const h = getTerrainHeight(x, z);
        const wet = kit.type === 'reed';
        if (wet ? h < WATER_LEVEL - 0.7 || h > WATER_LEVEL + 1.6 : h < WATER_LEVEL + 0.8) continue;
        if (getTerrainSlope(x, z) > 0.4) continue;
        this.place(kit.type, x, z, kit.minScale + rand() * (kit.maxScale - kit.minScale), kit.radius, rand() * Math.PI * 2, jitter(kit.color), wet ? 0 : 0.25);
        placed++;
      }
    });
  }

  /** Objects whose centre lies within `radius` of (x, z). Used by collision and streaming. */
  public queryObjects(x: number, z: number, radius: number): FoliageObject[] {
    const found: FoliageObject[] = [];
    for (let cx = Math.floor((x - radius) / CELL); cx <= Math.floor((x + radius) / CELL); cx++) {
      for (let cz = Math.floor((z - radius) / CELL); cz <= Math.floor((z + radius) / CELL); cz++) {
        for (const o of this.grid.get(`${cx},${cz}`) ?? []) {
          const dx = o.position.x - x;
          const dz = o.position.z - z;
          if (dx * dx + dz * dz <= radius * radius) found.push(o);
        }
      }
    }
    return found;
  }

  public update(cameraPos: THREE.Vector3): void {
    const dx = cameraPos.x - this.center.x;
    const dz = cameraPos.z - this.center.z;
    if (dx * dx + dz * dz < REFRESH_DISTANCE * REFRESH_DISTANCE) return;
    this.center.copy(cameraPos);

    for (const pool of this.near.values()) pool.begin();
    for (const pool of this.far.values()) pool.begin();
    const nearSq = this.nearDistance * this.nearDistance;
    for (const o of this.queryObjects(cameraPos.x, cameraPos.z, this.farDistance)) {
      const isTree = TREE_TYPES.includes(o.type);
      if (isTree ? !this.treesVisible : !this.rocksVisible) continue;
      const ox = o.position.x - cameraPos.x;
      const oz = o.position.z - cameraPos.z;
      const distSq = ox * ox + oz * oz;
      if (distSq <= nearSq || (!isTree && o.type !== 'rock' && o.type !== 'reed')) this.near.get(o.type)!.add(o);
      else this.far.get(o.type)?.add(o);
    }
    for (const pool of this.near.values()) pool.end();
    for (const pool of this.far.values()) pool.end();
  }

  public setQuality(tier: QualityTier, software = false): void {
    const spec = QUALITY_TIER_TABLE[tier];
    this.nearDistance = software ? 24 : spec.treeNearDistance;
    this.farDistance = software ? 112 : spec.treeFarDistance;
    this.center.setX(NaN);
  }

  public setTreesVisible(visible: boolean): void {
    if (this.treesVisible !== visible) this.center.setX(NaN);
    this.treesVisible = visible;
  }

  public setRocksVisible(visible: boolean): void {
    if (this.rocksVisible !== visible) this.center.setX(NaN);
    this.rocksVisible = visible;
  }

  public getStats(): { totalObjects: number; triangles: number; drawCalls: number } {
    const stats = { totalObjects: 0, triangles: 0, drawCalls: 0 };
    for (const pool of [...this.near.values(), ...this.far.values()]) {
      if (!pool.mesh.visible) continue;
      stats.totalObjects += pool.mesh.count;
      stats.triangles += pool.mesh.count * pool.triangles;
      stats.drawCalls++;
    }
    return stats;
  }
}
