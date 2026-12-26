/**
 * ShardWorld: Manages 3D instanced markers for the collection regions,
 * CPU height snapping, spatial hash culling, hold-E harvest interaction with pickup
 * dissolve animation, lens scanner visualization, and vault integration.
 */

import * as THREE from 'three/webgpu';
import {
  createWorldState,
  WorldState,
  Shard,
  VaultManager,
  scanShard,
  ScanResult,
  LensRule,
  DEFAULT_LENS_RULES,
  evaluateLensRule,
  extractWord3Grams,
  setRuntimeTrainCorpus,
  ShardGenerator,
  SpatialHashGrid
} from '@na/game-core';

export interface SweepSummary {
  collected: number;
  skipped: number;
  tokens: number;
  fingerprint: string;
}

export interface ShardInteractionState {
  targetShard: Shard | null;
  targetDistance: number;
  holdProgress: number; // 0 to 100
  isHolding: boolean;
  scanResult: ScanResult | null;
  isScanMode: boolean;

  // Sweep Net & Lens Rules state
  isSweeping: boolean;
  sweepProgress: number; // 0 to 100
  sweepDuration: number;
  sweepCooldown: number; // seconds remaining
  sweepCandidatesCount: number;
  activeRule: LensRule;
  allRules: LensRule[];
  lastSweepSummary: SweepSummary | null;
  selectedToolId: string;
}

interface ActivePickup {
  mesh: THREE.Mesh;
  startPos: THREE.Vector3;
  startTime: number;
  duration: number;
}

interface RegionVisualConfig {
  name: string;
  color: number;
  colorHex: string;
  fontSpec: string;
  phrases: [string, string, string, string];
}

const REGION_CONFIGS: Record<string, RegionVisualConfig> = {
  meadow_of_verse: {
    name: 'Meadow of Verse',
    color: 0x6BBF7A, // Clean / Success Green
    colorHex: '#6BBF7A',
    fontSpec: '600 20px Fraunces, serif',
    phrases: ['Shall I compare thee', 'to a summer’s day?', 'rough winds do shake', 'the darling buds']
  },
  weathered_archive: {
    name: 'Weathered Archive',
    color: 0xE8A33D, // Accent Amber
    colorHex: '#E8A33D',
    fontSpec: '600 19px "IBM Plex Sans", sans-serif',
    phrases: ['Folio 1623 §4', 'Archival codex roll', 'Restored parchment', 'Historical record']
  },
  echo_hollow: {
    name: 'Echo Hollow',
    color: 0x8E9AAF, // Duplicate / Archival Slate
    colorHex: '#8E9AAF',
    fontSpec: '600 19px "IBM Plex Mono", monospace',
    phrases: ['» duplicate echo «', '« recurrent token »', 'shadow pattern', 'twin resonance']
  },
  billboard_flats: {
    name: 'Billboard Flats',
    color: 0xD9564A, // Contaminated / Danger Red
    colorHex: '#D9564A',
    fontSpec: '700 20px "IBM Plex Sans", sans-serif',
    phrases: ['ADVERTISEMENT', 'SPONSORED COLUMN', 'SUBSCRIBE TODAY', 'LEGAL NOTICE']
  },
  foreign_shore: {
    name: 'Foreign Shore',
    color: 0x4FB3A9, // Signal Teal
    colorHex: '#4FB3A9',
    fontSpec: '600 19px "Segoe UI Symbol", monospace',
    phrases: ['∇W · L = softmax(z)', '∀x ∈ Ω: P(x) > 0', '᚛ᚉᚑᚅᚈ᚜ ᚨᚱᚲ', 'Ψ(r,t) = e^{i(k·r)}']
  },
  the_fen: {
    name: 'The Fen',
    color: 0x3dcf8e, // Moss green
    colorHex: '#3dcf8e',
    fontSpec: '600 19px "IBM Plex Mono", monospace',
    phrases: ['Warp & Weft', 'Count tables', 'Unseen context', 'N-Gram Loom']
  }
};

/** A softly curled sheet, both sides printed. Shared by every page in the world. */
function createPageGeometry(): THREE.BufferGeometry {
  const sheet = new THREE.PlaneGeometry(0.86, 1.18, 6, 4);
  const p = sheet.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) / 0.43;
    const y = p.getY(i) / 0.59;
    p.setZ(i, x * x * 0.1 - Math.max(0, x * y) * 0.12);
  }
  sheet.computeVertexNormals();
  return sheet;
}

/** Warm paper with lines of ink; the region's colour arrives through the instance tint. */
let pageTexture: THREE.CanvasTexture | null = null;
function getPageTexture(): THREE.CanvasTexture {
  if (pageTexture) return pageTexture;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 176;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fffaf0';
  ctx.fillRect(0, 0, 128, 176);
  ctx.fillStyle = 'rgba(40, 44, 66, 0.72)';
  ctx.fillRect(16, 16, 54, 7);
  for (let y = 36; y < 160; y += 10) {
    const indent = y % 40 === 36 ? 10 : 0;
    ctx.fillRect(16 + indent, y, 96 - indent - ((y * 37) % 41), 3.5);
  }
  pageTexture = new THREE.CanvasTexture(canvas);
  pageTexture.colorSpace = THREE.SRGBColorSpace;
  return pageTexture;
}

/**
 * Builds a 4-card quad cluster orbiting the shard origin with distinct UV quadrants.
 */
function createClusterGeometry(): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const cards = [
    { pos: [1.1, 0.15, 0], normal: [0, 0, 1], uv: [0, 0.5, 0.5, 1.0] },
    { pos: [0, -0.1, 1.1], normal: [-1, 0, 0], uv: [0.5, 0.5, 1.0, 1.0] },
    { pos: [-1.1, 0.25, 0], normal: [0, 0, -1], uv: [0, 0.0, 0.5, 0.5] },
    { pos: [0, -0.2, -1.1], normal: [1, 0, 0], uv: [0.5, 0.0, 1.0, 0.5] }
  ];

  const w = 0.78;
  const h = 0.22;

  for (let c = 0; c < cards.length; c++) {
    const card = cards[c];
    const baseIdx = c * 4;
    const [cx, cy, cz] = card.pos;
    const [u0, v0, u1, v1] = card.uv;

    if (Math.abs(card.normal[2]) > 0.5) {
      positions.push(
        cx - w / 2, cy - h / 2, cz,
        cx + w / 2, cy - h / 2, cz,
        cx + w / 2, cy + h / 2, cz,
        cx - w / 2, cy + h / 2, cz
      );
    } else {
      positions.push(
        cx, cy - h / 2, cz - w / 2,
        cx, cy - h / 2, cz + w / 2,
        cx, cy + h / 2, cz + w / 2,
        cx, cy + h / 2, cz - w / 2
      );
    }

    uvs.push(
      u0, v0,
      u1, v0,
      u1, v1,
      u0, v1
    );

    indices.push(
      baseIdx, baseIdx + 1, baseIdx + 2,
      baseIdx, baseIdx + 2, baseIdx + 3
    );
  }

  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a glowing 512x128 2x2 Canvas glyph atlas texture for text fragments.
 */
function createRegionGlyphAtlas(
  phrases: [string, string, string, string],
  colorHex: string,
  fontSpec: string
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, 512, 128);

    for (let i = 0; i < 4; i++) {
      const gx = (i % 2) * 256;
      const gy = Math.floor(i / 2) * 64;
      const r = 8;
      const x = gx + 6;
      const y = gy + 6;
      const w = 244;
      const h = 52;

      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.lineTo(x + w - r, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + r);
      ctx.lineTo(x + w, y + h - r);
      ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      ctx.lineTo(x + r, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - r);
      ctx.lineTo(x, y + r);
      ctx.quadraticCurveTo(x, y, x + r, y);
      ctx.closePath();

      ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = colorHex;
      ctx.stroke();

      // Dot indicator
      ctx.beginPath();
      ctx.arc(gx + 18, gy + 32, 4, 0, Math.PI * 2);
      ctx.fillStyle = colorHex;
      ctx.fill();

      // Glowing text
      ctx.shadowColor = colorHex;
      ctx.shadowBlur = 8;
      ctx.fillStyle = '#f8fafc';
      ctx.font = fontSpec;
      ctx.textBaseline = 'middle';

      let text = phrases[i];
      if (ctx.measureText(text).width > 200) {
        while (text.length > 3 && ctx.measureText(text + '…').width > 200) {
          text = text.slice(0, -1);
        }
        text += '…';
      }
      ctx.fillText(text, gx + 28, gy + 32);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  return tex;
}

/** Centre of the first sweep, just north of the clearing. */
export const STARTER_CACHE = { x: -2, z: -36 };
/** How much paper shows through the region's tint. */
const PAPER_WHITENESS = 0.55;
const HAND_PAGES: Array<[number, number]> = [[7, 1], [-8, -4], [3, -13]];

export class ShardWorld {
  public group = new THREE.Group();
  public worldState: WorldState;
  public vault: VaultManager;

  private scene: THREE.Scene;
  private regionMeshes: Map<
    string,
    {
      instancedMesh: THREE.InstancedMesh;
      glyphMesh: THREE.InstancedMesh;
      clusterGeo: THREE.BufferGeometry;
      glyphTex: THREE.CanvasTexture;
      shards: Shard[];
      baseColor: THREE.Color;
      shardVisible: Uint8Array;
      glyphVisible: Uint8Array;
      bounds: { cx: number; cz: number; radius: number; cullDistSq: number };
      allCulled: boolean;
    }
  > = new Map();

  private dummy = new THREE.Object3D();
  private glyphDummy = new THREE.Object3D();
  private scratchColor = new THREE.Color();
  private duplicateTintColor = new THREE.Color(0x8e9aaf);
  private pickups: ActivePickup[] = [];

  // Performance and Culling Metrics
  public visibleInstancesCount = 0;
  public culledInstancesCount = 0;

  // Interaction & Scan state
  private holdTimer = 0.0;
  private readonly HOLD_DURATION = 0.6; // 0.6 seconds to harvest
  public isHoldingE = false;
  public isScanMode = false;
  public activeSignalKey: 'surpriseScore' | 'repetitionScore' | 'nonAlphabeticRatio' | 'uppercaseRatio' | 'dictionaryHitRate' = 'surpriseScore';

  private currentTargetShard: Shard | null = null;
  private currentTargetDist = Infinity;
  private currentScanResult: ScanResult | null = null;
  private scanCache = new Map<string, ScanResult>();
  private scanCacheFingerprint = '';
  private cachedVault3Grams = new Set<string>();

  private getCachedScan(shard: Shard, vaultState: ReturnType<VaultManager['getState']>): ScanResult {
    const fp = vaultState.stats.fingerprint;
    if (fp !== this.scanCacheFingerprint) {
      this.scanCacheFingerprint = fp;
      this.scanCache.clear();
      this.cachedVault3Grams.clear();
      for (const entry of vaultState.entries) {
        if (entry.status !== 'discard') {
          for (const g of extractWord3Grams(entry.text)) {
            this.cachedVault3Grams.add(g);
          }
        }
      }
    }
    let cached = this.scanCache.get(shard.id);
    if (!cached) {
      cached = scanShard(shard, vaultState, this.cachedVault3Grams);
      this.scanCache.set(shard.id, cached);
      if (this.scanCache.size > 128) this.scanCache.delete(this.scanCache.keys().next().value!);
    }
    return cached;
  }

  // Sweep Net & Lens Rules state
  public readonly SWEEP_RADIUS = 18.0; // 18m radius
  public readonly SWEEP_COOLDOWN = 8.0; // 8s cooldown
  public sweepCooldownTimer = 0.0;
  public isSweeping = false;
  public sweepTimer = 0.0;
  public sweepDuration = 1.0;
  public sweepStartPos = new THREE.Vector3();
  public sweepCandidateShards: Shard[] = [];
  public activeRule: LensRule = DEFAULT_LENS_RULES[0];
  public savedRules: LensRule[] = [...DEFAULT_LENS_RULES];
  public lastSweepSummary: SweepSummary | null = null;
  public sweepToastTimer = 0.0;
  public selectedToolId = 'sweep_net';
  private sweepRingMesh: THREE.Mesh;

  private onHarvestCallback?: (shard: Shard) => void;
  public onSweepComplete?: (summary: SweepSummary) => void;
  public fullCorpusVerified = false;

  public isShardHarvestable(shard: Shard): boolean {
    return this.fullCorpusVerified || shard.regionId === 'meadow_of_verse';
  }

  public tryHarvestShard(shard: Shard): boolean {
    if (!this.isShardHarvestable(shard)) return false;
    return Boolean(this.vault.harvest(shard));
  }

  constructor(
    scene: THREE.Scene,
    vault: VaultManager,
    groundSampler: (x: number, z: number) => number,
    onHarvest?: (shard: Shard) => void
  ) {
    this.scene = scene;
    this.vault = vault;
    this.onHarvestCallback = onHarvest;

    // The canonical 2,280-page world (seed 42): ids, tags and text never depend on terrain.
    this.worldState = createWorldState(42, groundSampler);
    this.placeStarterCache(groundSampler);

    // Radial sweep pulse ring mesh
    const ringGeo = new THREE.RingGeometry(0.85, 1.0, 48);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x4fb3a9,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    this.sweepRingMesh = new THREE.Mesh(ringGeo, ringMat);
    this.sweepRingMesh.visible = false;
    this.group.add(this.sweepRingMesh);

    this.createInstancedMeshes();
  }

  /**
   * Moves sixty Meadow pages next to the arrival clearing: three to pick up by hand and a ring of
   * fifty-seven for the first sweep, with enough bad ones to make the Lens worth using.
   */
  private placeStarterCache(ground: (x: number, z: number) => number): void {
    const meadow = this.worldState.shards.filter((s) => s.regionId === 'meadow_of_verse');
    const take = (tag: Shard['tag'], n: number) => meadow.filter((s) => s.tag === tag).slice(0, n);
    const clean = take('clean', 44);
    const bad = [...take('boilerplate', 6), ...take('ocr_noise', 5), ...take('duplicate', 5)];
    const hand = [clean[0], bad[0], clean[1]];
    const ring = [...clean.slice(2), ...bad.slice(1)].sort((a, b) => (Number(a.id.slice(6)) * 7919) % 997 - (Number(b.id.slice(6)) * 7919) % 997);

    const move = (shard: Shard, x: number, z: number) => {
      shard.position.x = x;
      shard.position.z = z;
      shard.position.y = ground(x, z) + 1.2;
    };
    HAND_PAGES.forEach(([x, z], i) => move(hand[i], x, z));
    ring.forEach((shard, i) => {
      const r = 2.2 * Math.sqrt(i + 1.5);
      const a = i * 2.39996;
      move(shard, STARTER_CACHE.x + Math.cos(a) * r, STARTER_CACHE.z + Math.sin(a) * r);
    });

    const grid = new SpatialHashGrid(50);
    for (const shard of this.worldState.shards) grid.insert(shard);
    this.worldState.spatialGrid = grid;
  }

  /** Closest page that can be collected right now, for Lumen's light and the map. */
  public nearestPage(x: number, z: number): { x: number; z: number } | null {
    for (const radius of [40, 160, 640, 2400]) {
      let best: Shard | null = null;
      let bestSq = Infinity;
      for (const s of this.worldState.spatialGrid.queryRadius(x, z, radius)) {
        if (!this.isShardHarvestable(s) || this.vault.hasShard(s.id)) continue;
        const dSq = (s.position.x - x) ** 2 + (s.position.z - z) ** 2;
        if (dSq < bestSq) [best, bestSq] = [s, dSq];
      }
      if (best) return best.position;
    }
    return null;
  }

  /**
   * Re-populates shard texts in-place once the full canonical 40-work TRAIN corpus
   * (/data/train_corpus_canonical.txt, 4.86M chars, 0% VAL overlap) finishes lazy loading.
   */
  public refreshFromFullTrainCorpus(fullTrainText: string): void {
    setRuntimeTrainCorpus(fullTrainText);
    const gen = new ShardGenerator(42);
    for (const shard of this.worldState.shards) {
      const updated = gen.createShard(shard.tag, shard.regionId, shard.position);
      if (!this.vault.hasShard(shard.id) && updated.text !== shard.text) {
        shard.text = updated.text;
        shard.length = updated.length;
      }
    }
    this.fullCorpusVerified = true;
    for (const entry of this.regionMeshes.values()) {
      entry.instancedMesh.visible = true;
      if (entry.glyphMesh) entry.glyphMesh.visible = true;
    }
    this.scanCache.clear();
    this.scanCacheFingerprint = '';
  }

  /**
   * Snaps all shards to terrain elevation after terrain mesh finishes loading.
   */
  public updateElevation(groundSampler: (x: number, z: number) => number): void {
    for (const shard of this.worldState.shards) {
      shard.position.y = groundSampler(shard.position.x, shard.position.z) + 1.2;
    }
  }

  private createInstancedMeshes(): void {
    // Group shards by region
    const shardsByRegion = new Map<string, Shard[]>();
    for (const region of this.worldState.regions) {
      shardsByRegion.set(region.id, []);
    }
    for (const shard of this.worldState.shards) {
      const list = shardsByRegion.get(shard.regionId);
      if (list) list.push(shard);
    }

    // Create an InstancedMesh per region
    for (const [regionId, regionShards] of shardsByRegion.entries()) {
      const config = REGION_CONFIGS[regionId] || REGION_CONFIGS.meadow_of_verse;
      const count = regionShards.length;
      if (count === 0) continue;

      const geometry = createPageGeometry();
      const material = new THREE.MeshLambertMaterial({
        map: getPageTexture(),
        emissive: config.color,
        emissiveIntensity: 0.32,
        side: THREE.DoubleSide
      });

      const instancedMesh = new THREE.InstancedMesh(geometry, material, count);
      instancedMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      instancedMesh.castShadow = false;
      instancedMesh.receiveShadow = false;
      // Non-R1 shards stay hidden & unharvestable until canonical 4.44M corpus is verified
      const initiallyVisible = this.fullCorpusVerified || regionId === 'meadow_of_verse';
      instancedMesh.visible = initiallyVisible;

      // Create orbiting text fragment glyph cluster mesh
      const clusterGeo = createClusterGeometry();
      const glyphTex = createRegionGlyphAtlas(config.phrases, config.colorHex, config.fontSpec);
      const glyphMat = new THREE.MeshBasicMaterial({
        map: glyphTex,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false
      });
      const glyphMesh = new THREE.InstancedMesh(clusterGeo, glyphMat, count);
      glyphMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      glyphMesh.castShadow = false;
      glyphMesh.receiveShadow = false;
      glyphMesh.visible = initiallyVisible;

      // Initialize initial positions
      for (let i = 0; i < count; i++) {
        const shard = regionShards[i];
        this.dummy.position.set(shard.position.x, shard.position.y, shard.position.z);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        instancedMesh.setMatrixAt(i, this.dummy.matrix);
        instancedMesh.setColorAt(i, new THREE.Color(config.color).lerp(new THREE.Color(0xffffff), PAPER_WHITENESS));

        this.glyphDummy.position.set(0, -9999, 0);
        this.glyphDummy.scale.set(0, 0, 0);
        this.glyphDummy.updateMatrix();
        glyphMesh.setMatrixAt(i, this.glyphDummy.matrix);
        glyphMesh.setColorAt(i, new THREE.Color(config.color));
      }
      instancedMesh.instanceMatrix.needsUpdate = true;
      if (instancedMesh.instanceColor) instancedMesh.instanceColor.needsUpdate = true;
      glyphMesh.instanceMatrix.needsUpdate = true;
      if (glyphMesh.instanceColor) glyphMesh.instanceColor.needsUpdate = true;

      // Compute spatial bounding sphere for whole-region culling
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const shard of regionShards) {
        if (shard.position.x < minX) minX = shard.position.x;
        if (shard.position.x > maxX) maxX = shard.position.x;
        if (shard.position.z < minZ) minZ = shard.position.z;
        if (shard.position.z > maxZ) maxZ = shard.position.z;
      }
      const cx = (minX + maxX) * 0.5;
      const cz = (minZ + maxZ) * 0.5;
      let maxDistSq = 0;
      for (const shard of regionShards) {
        const dx = shard.position.x - cx;
        const dz = shard.position.z - cz;
        const dSq = dx * dx + dz * dz;
        if (dSq > maxDistSq) maxDistSq = dSq;
      }
      const radius = Math.sqrt(maxDistSq);
      const CULL_RADIUS = 220;
      const cullDist = CULL_RADIUS + radius;
      const cullDistSq = cullDist * cullDist;

      // Matrices change every frame; three would cache the first bounding sphere and cull for good.
      instancedMesh.frustumCulled = false;
      glyphMesh.frustumCulled = false;
      this.scene.add(instancedMesh);
      this.scene.add(glyphMesh);
      this.regionMeshes.set(regionId, {
        instancedMesh,
        glyphMesh,
        clusterGeo,
        glyphTex,
        shards: regionShards,
        baseColor: new THREE.Color(config.color).lerp(new THREE.Color(0xffffff), PAPER_WHITENESS),
        shardVisible: new Uint8Array(count),
        glyphVisible: new Uint8Array(count),
        bounds: { cx, cz, radius, cullDistSq },
        allCulled: false
      });
    }
  }

  /**
   * Main per-frame update loop.
   */
  public update(dt: number, time: number, playerPos: THREE.Vector3): ShardInteractionState {
    const CULL_RADIUS = 220; // Visibility radius
    const INTERACTION_RADIUS = 3.8; // Distance to harvest
    const SCAN_QUERY_RADIUS = 28.0; // Distance to scan
    const interactRadiusSq = INTERACTION_RADIUS * INTERACTION_RADIUS;
    const scanRadiusSq = SCAN_QUERY_RADIUS * SCAN_QUERY_RADIUS;

    const frameVaultState = this.vault.getState();
    const scanDeadline = performance.now() + 1.5;
    // 1. Spatial hash query for candidate interaction targets
    const nearbyShards = this.worldState.spatialGrid.queryRadius(
      playerPos.x,
      playerPos.z,
      Math.max(INTERACTION_RADIUS, SCAN_QUERY_RADIUS)
    );

    let nearestInteractShard: Shard | null = null;
    let minInteractDistSq = Infinity;

    let nearestScanShard: Shard | null = null;
    let minScanDistSq = Infinity;

    for (const shard of nearbyShards) {
      if (!this.isShardHarvestable(shard) || this.vault.hasShard(shard.id)) continue;

      const dx = shard.position.x - playerPos.x;
      const dz = shard.position.z - playerPos.z;
      const distSq = dx * dx + dz * dz;

      if (distSq < interactRadiusSq && distSq < minInteractDistSq) {
        minInteractDistSq = distSq;
        nearestInteractShard = shard;
      }
      if (distSq < scanRadiusSq && distSq < minScanDistSq) {
        minScanDistSq = distSq;
        nearestScanShard = shard;
      }
    }

    const minInteractDist = minInteractDistSq < Infinity ? Math.sqrt(minInteractDistSq) : Infinity;
    this.currentTargetShard = nearestInteractShard;
    this.currentTargetDist = minInteractDist;

    // Scan target: nearest interactive shard or nearest in scan radius
    const scanTarget = nearestInteractShard || nearestScanShard;
    if (this.isScanMode && scanTarget) {
      this.currentScanResult = this.getCachedScan(scanTarget, frameVaultState);
    } else {
      this.currentScanResult = null;
    }

    // 2. Handle Hold [E] Harvest Interaction
    if (this.currentTargetShard && this.isHoldingE) {
      this.holdTimer += dt;
      if (this.holdTimer >= this.HOLD_DURATION) {
        this.triggerHarvest(this.currentTargetShard, playerPos);
        this.holdTimer = 0.0;
      }
    } else {
      this.holdTimer = Math.max(0.0, this.holdTimer - dt * 2.5); // Decay quickly if released
    }

    const holdProgress = Math.min(100, (this.holdTimer / this.HOLD_DURATION) * 100);

    // 3. Update Instanced Meshes (bobbing, rotation, culling, scan tinting)
    this.visibleInstancesCount = 0;
    this.culledInstancesCount = 0;

    for (const [regionId, data] of this.regionMeshes.entries()) {
      if (!this.fullCorpusVerified && regionId !== 'meadow_of_verse') continue;
      const { instancedMesh, glyphMesh, shards, baseColor, shardVisible, glyphVisible, bounds } = data;
      const regDx = bounds.cx - playerPos.x;
      const regDz = bounds.cz - playerPos.z;
      const regDistSq = regDx * regDx + regDz * regDz;

      // Whole-region spatial bounding rejection using precomputed cullDistSq
      if (regDistSq > bounds.cullDistSq) {
        this.culledInstancesCount += shards.length;
        instancedMesh.visible = false;
        glyphMesh.visible = false;
        if (!data.allCulled) {
          for (let i = 0; i < shards.length; i++) {
            if (shardVisible[i] !== 0) {
              this.dummy.position.set(0, -9999, 0);
              this.dummy.scale.set(0, 0, 0);
              this.dummy.updateMatrix();
              instancedMesh.setMatrixAt(i, this.dummy.matrix);
              shardVisible[i] = 0;
            }
            if (glyphVisible[i] !== 0) {
              this.glyphDummy.position.set(0, -9999, 0);
              this.glyphDummy.scale.set(0, 0, 0);
              this.glyphDummy.updateMatrix();
              glyphMesh.setMatrixAt(i, this.glyphDummy.matrix);
              glyphVisible[i] = 0;
            }
          }
          instancedMesh.instanceMatrix.needsUpdate = true;
          glyphMesh.instanceMatrix.needsUpdate = true;
          data.allCulled = true;
        }
        continue;
      }
      data.allCulled = false;
      instancedMesh.visible = true;
      glyphMesh.visible = true;

      let meshNeedsUpdate = false;
      let colorNeedsUpdate = false;
      let glyphMeshNeedsUpdate = false;
      let glyphColorNeedsUpdate = false;
      const currentVaultState = this.isScanMode ? frameVaultState : null;

      for (let i = 0; i < shards.length; i++) {
        const shard = shards[i];
        const isCollected = this.vault.hasShard(shard.id);

        if (isCollected) {
          // Zero scale to hide
          if (shardVisible[i] !== 0) {
            this.dummy.position.set(0, -9999, 0);
            this.dummy.scale.set(0, 0, 0);
            this.dummy.updateMatrix();
            instancedMesh.setMatrixAt(i, this.dummy.matrix);
            meshNeedsUpdate = true;
            shardVisible[i] = 0;
          }
          if (glyphVisible[i] !== 0) {
            this.glyphDummy.position.set(0, -9999, 0);
            this.glyphDummy.scale.set(0, 0, 0);
            this.glyphDummy.updateMatrix();
            glyphMesh.setMatrixAt(i, this.glyphDummy.matrix);
            glyphMeshNeedsUpdate = true;
            glyphVisible[i] = 0;
          }
          continue;
        }

        const dx = shard.position.x - playerPos.x;
        const dz = shard.position.z - playerPos.z;
        const distSq = dx * dx + dz * dz;

        if (distSq > CULL_RADIUS * CULL_RADIUS) {
          this.culledInstancesCount++;
          // Outside culling radius: update only on state transition
          if (shardVisible[i] !== 0) {
            this.dummy.position.set(shard.position.x, -9999, shard.position.z);
            this.dummy.scale.set(0, 0, 0);
            this.dummy.updateMatrix();
            instancedMesh.setMatrixAt(i, this.dummy.matrix);
            meshNeedsUpdate = true;
            shardVisible[i] = 0;
          }
          if (glyphVisible[i] !== 0) {
            this.glyphDummy.position.set(0, -9999, 0);
            this.glyphDummy.scale.set(0, 0, 0);
            this.glyphDummy.updateMatrix();
            glyphMesh.setMatrixAt(i, this.glyphDummy.matrix);
            glyphMeshNeedsUpdate = true;
            glyphVisible[i] = 0;
          }
          continue;
        }

        this.visibleInstancesCount++;
        shardVisible[i] = 1;

        // Inside visibility radius: animate bobbing and rotation
        const bob = Math.sin(time * 2.2 + shard.position.x * 0.15 + shard.position.z * 0.15) * 0.22;
        const rotY = time * 0.9 + i;

        // Pre-scan Visual Telemetry: Driven strictly by computed Lens signals (Hidden-tag invariant preserved)
        let jitterX = 0;
        let jitterY = 0;
        let jitterZ = 0;
        let scaleX = 1.0;
        let scaleY = 1.0;
        let scaleZ = 1.0;
        let rotZ = 0;
        const visualColor = this.scratchColor.copy(baseColor);

        // Far-field distance LOD scale attenuation
        if (distSq > 140 * 140) {
          const lodDistNorm = (distSq - 140 * 140) / ((CULL_RADIUS * CULL_RADIUS) - 140 * 140);
          const lodFactor = Math.max(0.65, 1.0 - Math.min(1.0, lodDistNorm) * 0.35);
          scaleX *= lodFactor;
          scaleY *= lodFactor;
          scaleZ *= lodFactor;
        }

        const isTarget = shard === this.currentTargetShard;

        if (distSq < 65 * 65 && (isTarget || this.scanCache.has(shard.id) || performance.now() < scanDeadline)) {
          const scan = this.getCachedScan(shard, frameVaultState);
          const sig = scan.signals;

          // 1. Jitter (OCR noise: low dictionary hit rate <= 0.978 or high nonAlphabeticRatio >= 0.262):
          // Visual: rapid high-frequency position tremor & flutter
          if (sig.dictionaryHitRate <= 0.978 || sig.nonAlphabeticRatio >= 0.262) {
            const noiseIntensity = Math.min(1.0, Math.max(0, (0.978 - sig.dictionaryHitRate) * 15.0) + Math.max(0, (sig.nonAlphabeticRatio - 0.262) * 8.0));
            const jitterTime = time * 28.0 + i * 17.0;
            jitterX = Math.sin(jitterTime) * 0.09 * (0.4 + 0.6 * noiseIntensity);
            jitterY = Math.cos(jitterTime * 1.3) * 0.08 * (0.4 + 0.6 * noiseIntensity);
            jitterZ = Math.sin(jitterTime * 0.7) * 0.09 * (0.4 + 0.6 * noiseIntensity);
          }

          // 2. Echo (Duplicate: high repetitionScore >= 0.25):
          // Visual: faint trailing duplicate echoes / pulsing ghost dilation
          if (sig.repetitionScore >= 0.25) {
            const repPulse = Math.sin(time * 4.0 + i) * 0.25 + 1.0;
            scaleX *= 1.25 * repPulse;
            scaleZ *= 1.25 * repPulse;
            visualColor.lerp(this.duplicateTintColor, 0.45); // Slate duplicate echo
          }

          // 3. Signboard (Boilerplate: elevated surprise >= 0.220 with typical dictionary <= 0.990):
          // Visual: rigid rectangular arrangement, like an old signpost
          if (sig.surpriseScore >= 0.220 && sig.dictionaryHitRate <= 0.990) {
            scaleX *= 1.45;
            scaleY *= 1.2;
            scaleZ *= 0.35; // Rigid rectangular signboard
            rotZ = 0.05 * Math.sin(time * 0.5); // Static signpost creak
          }

          // 4. Runic (Off-domain: foreign vocabulary <= 0.930 or high surprise >= 0.320 with low uppercase):
          // Visual: distinct foreign glyph style / chromatic hue shift
          if (sig.dictionaryHitRate <= 0.930 || (sig.surpriseScore >= 0.320 && sig.uppercaseRatio <= 0.050)) {
            const shift = Math.max(0, 0.930 - sig.dictionaryHitRate) * 2.0 + Math.max(0, sig.surpriseScore - 0.320) * 1.5;
            visualColor.offsetHSL((shift * 0.35 + 0.1) % 1.0, 0.25, 0.1);
          }

          // 5. Unfold transition when near or inspected
          if (isTarget) {
            const unfoldFactor = 1.0 + Math.sin(time * 3.5) * 0.12;
            scaleX *= 1.35 * unfoldFactor;
            scaleY *= 1.35 * unfoldFactor;
            scaleZ *= 1.35 * unfoldFactor;
          }
        }

        this.dummy.position.set(shard.position.x + jitterX, shard.position.y + bob + jitterY, shard.position.z + jitterZ);
        this.dummy.rotation.set(0, rotY, rotZ);
        this.dummy.scale.set(scaleX, scaleY, scaleZ);
        this.dummy.updateMatrix();
        instancedMesh.setMatrixAt(i, this.dummy.matrix);
        meshNeedsUpdate = true;

        // Floating text glyph cluster: culled beyond 35m for optimal draw call budget at overlooks
        if (distSq < 35 * 35) {
          const unfoldFactor = isTarget ? 1.35 : 1.0;
          this.glyphDummy.position.set(shard.position.x + jitterX, shard.position.y + bob + jitterY, shard.position.z + jitterZ);
          this.glyphDummy.rotation.set(0, rotY * 1.35, rotZ);
          this.glyphDummy.scale.set(scaleX * unfoldFactor, scaleY * unfoldFactor, scaleZ * unfoldFactor);
          this.glyphDummy.updateMatrix();
          glyphMesh.setMatrixAt(i, this.glyphDummy.matrix);
          glyphMeshNeedsUpdate = true;
          glyphVisible[i] = 1;

          glyphMesh.setColorAt(i, visualColor);
          glyphColorNeedsUpdate = true;
        } else if (glyphVisible[i] !== 0) {
          this.glyphDummy.position.set(0, -9999, 0);
          this.glyphDummy.scale.set(0, 0, 0);
          this.glyphDummy.updateMatrix();
          glyphMesh.setMatrixAt(i, this.glyphDummy.matrix);
          glyphMeshNeedsUpdate = true;
          glyphVisible[i] = 0;
        }

        // Tint color if in Scan Mode
        if (this.isScanMode && currentVaultState && (isTarget || this.scanCache.has(shard.id) || performance.now() < scanDeadline)) {
          const scan = this.getCachedScan(shard, currentVaultState);
          const signalVal = scan.signals[this.activeSignalKey] || 0;
          const tintColor = this.getHeatmapColor(signalVal);
          instancedMesh.setColorAt(i, tintColor);
          colorNeedsUpdate = true;
        } else {
          instancedMesh.setColorAt(i, visualColor);
          colorNeedsUpdate = true;
        }
      }

      if (meshNeedsUpdate) instancedMesh.instanceMatrix.needsUpdate = true;
      if (colorNeedsUpdate && instancedMesh.instanceColor) instancedMesh.instanceColor.needsUpdate = true;
      if (glyphMeshNeedsUpdate) glyphMesh.instanceMatrix.needsUpdate = true;
      if (glyphColorNeedsUpdate && glyphMesh.instanceColor) glyphMesh.instanceColor.needsUpdate = true;
    }

    // Sweep cooldown and toast timers decay
    if (this.sweepCooldownTimer > 0) {
      this.sweepCooldownTimer = Math.max(0, this.sweepCooldownTimer - dt);
    }
    if (this.sweepToastTimer > 0) {
      this.sweepToastTimer = Math.max(0, this.sweepToastTimer - dt);
      if (this.sweepToastTimer <= 0) {
        this.lastSweepSummary = null;
      }
    }

    // Handle ongoing Sweep Net channel
    if (this.isSweeping) {
      // Movement cancellation: if player moved > 0.5m (0.25m^2) from activation point
      const moveDistSq = playerPos.distanceToSquared(this.sweepStartPos);
      if (moveDistSq > 0.25) {
        this.cancelSweep();
      } else {
        this.sweepTimer += dt;
        const sweepProgress = Math.min(1.0, this.sweepTimer / this.sweepDuration);
        const currentRadius = 0.8 + sweepProgress * this.SWEEP_RADIUS;
        this.sweepRingMesh.visible = true;
        this.sweepRingMesh.position.set(this.sweepStartPos.x, this.sweepStartPos.y + 0.15, this.sweepStartPos.z);
        this.sweepRingMesh.scale.set(currentRadius, 1, currentRadius);
        (this.sweepRingMesh.material as THREE.MeshBasicMaterial).opacity = (1.0 - sweepProgress * 0.6) * 0.85;

        if (this.sweepTimer >= this.sweepDuration) {
          this.sweepRingMesh.visible = false;
          (this.sweepRingMesh.material as THREE.MeshBasicMaterial).opacity = 0;

          // Execute Sweep Net Harvest
          let collected = 0;
          let skipped = 0;
          let tokensAdded = 0;

          const vaultState = this.vault.getState();
          const vault3GramsCache = new Set<string>();
          for (const entry of vaultState.entries) {
            if (entry.status !== 'discard') {
              const entryGrams = extractWord3Grams(entry.text);
              for (const g of entryGrams) {
                vault3GramsCache.add(g);
              }
            }
          }

          for (const shard of this.sweepCandidateShards) {
            if (!this.isShardHarvestable(shard)) continue;
            const scan = scanShard(shard, vaultState, vault3GramsCache);
            const passes = evaluateLensRule(scan.signals, this.activeRule);
            if (passes) {
              const entry = this.vault.harvest(shard);
              if (entry) {
                collected++;
                tokensAdded += Math.max(1, Math.round(shard.text.length / 2.338));
                this.triggerHarvest(shard, playerPos);
                const newGrams = extractWord3Grams(shard.text);
                for (const g of newGrams) vault3GramsCache.add(g);
              } else {
                skipped++; // Vault at maximum page capacity
              }
            } else {
              skipped++;
            }
          }

          this.isSweeping = false;
          this.sweepTimer = 0.0;
          this.sweepCooldownTimer = this.SWEEP_COOLDOWN; // 8.0s cooldown
          this.lastSweepSummary = {
            collected,
            skipped,
            tokens: tokensAdded,
            fingerprint: this.vault.getState().stats.fingerprint
          };
          this.sweepToastTimer = 5.0; // Display collection summary toast for 5 seconds
          this.onSweepComplete?.(this.lastSweepSummary);
        }
      }
    }

    // 4. Update Active Pickups (flying and dissolving)
    this.updatePickups(dt, time, playerPos);

    return {
      targetShard: this.currentTargetShard,
      targetDistance: this.currentTargetDist,
      holdProgress,
      isHolding: this.isHoldingE,
      scanResult: this.currentScanResult,
      isScanMode: this.isScanMode,
      isSweeping: this.isSweeping,
      sweepProgress: this.sweepDuration > 0 ? Math.min(100, (this.sweepTimer / this.sweepDuration) * 100) : 0,
      sweepDuration: this.sweepDuration,
      sweepCooldown: this.sweepCooldownTimer,
      sweepCandidatesCount: this.sweepCandidateShards.length,
      activeRule: this.activeRule,
      allRules: this.savedRules,
      lastSweepSummary: this.lastSweepSummary,
      selectedToolId: this.selectedToolId
    };
  }

  public triggerSweepNet(playerPos: THREE.Vector3): boolean {
    if (this.sweepCooldownTimer > 0 || this.isSweeping) return false;

    // Find all uncollected shards within 18m using squared distance fast path
    const sweepRadiusSq = this.SWEEP_RADIUS * this.SWEEP_RADIUS;
    const candidates = this.worldState.spatialGrid.queryRadius(
      playerPos.x,
      playerPos.z,
      this.SWEEP_RADIUS
    ).filter(s => {
      if (this.vault.hasShard(s.id) || !this.isShardHarvestable(s)) return false;
      const dx = s.position.x - playerPos.x;
      const dz = s.position.z - playerPos.z;
      return (dx * dx + dz * dz) <= sweepRadiusSq;
    });

    this.sweepCandidateShards = candidates;
    this.sweepStartPos.copy(playerPos);
    // Duration scales with candidate shard count: base 1.0s + 0.15s per shard
    this.sweepDuration = Math.max(1.0, 0.8 + candidates.length * 0.15);
    this.sweepTimer = 0.0;
    this.isSweeping = true;
    return true;
  }

  public cancelSweep(): void {
    if (this.isSweeping) {
      this.isSweeping = false;
      this.sweepTimer = 0.0;
      this.sweepCandidateShards = [];
      this.sweepRingMesh.visible = false;
      (this.sweepRingMesh.material as THREE.MeshBasicMaterial).opacity = 0;
    }
  }

  public setLensRule(rule: LensRule): void {
    this.activeRule = { ...rule };
  }

  public saveLensRule(rule: LensRule): void {
    const existingIdx = this.savedRules.findIndex(r => r.id === rule.id);
    if (existingIdx !== -1) {
      this.savedRules[existingIdx] = { ...rule };
    } else {
      this.savedRules.push({ ...rule });
    }
    this.activeRule = { ...rule };
  }

  public setSelectedTool(toolId: string): void {
    this.selectedToolId = toolId;
  }

  /**
   * Triggers the harvest event and spawns the pickup dissolve animation.
   */
  private triggerHarvest(shard: Shard, _playerPos: THREE.Vector3): void {
    // 1. Add to vault
    if (!this.isShardHarvestable(shard)) return;
    this.vault.harvest(shard);

    // 2. Spawn pickup mesh with orbiting text fragment glyphs that flies to the player
    const config = REGION_CONFIGS[shard.regionId] || REGION_CONFIGS.meadow_of_verse;
    const geom = createPageGeometry();
    const mat = new THREE.MeshBasicMaterial({
      map: getPageTexture(),
      color: new THREE.Color(config.color).lerp(new THREE.Color(0xffffff), PAPER_WHITENESS),
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.95
    });
    const pickupMesh = new THREE.Mesh(geom, mat);
    pickupMesh.position.set(shard.position.x, shard.position.y, shard.position.z);

    // Attach flying glyph cards to pickup
    const regionData = this.regionMeshes.get(shard.regionId);
    if (regionData) {
      const glyphMat = new THREE.MeshBasicMaterial({
        map: regionData.glyphTex,
        transparent: true,
        opacity: 0.95,
        side: THREE.DoubleSide,
        depthWrite: false
      });
      const glyphPickup = new THREE.Mesh(regionData.clusterGeo, glyphMat);
      glyphPickup.scale.set(0.75, 0.75, 0.75);
      pickupMesh.add(glyphPickup);
    }

    this.scene.add(pickupMesh);

    this.pickups.push({
      mesh: pickupMesh,
      startPos: new THREE.Vector3(shard.position.x, shard.position.y, shard.position.z),
      startTime: performance.now(),
      duration: 500 // 500 ms pickup animation
    });

    if (this.onHarvestCallback) {
      this.onHarvestCallback(shard);
    }
  }

  private updatePickups(dt: number, _time: number, playerPos: THREE.Vector3): void {
    const now = performance.now();
    const target = new THREE.Vector3(playerPos.x, playerPos.y + 1.2, playerPos.z);

    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const p = this.pickups[i];
      const elapsed = now - p.startTime;
      const t = Math.min(1.0, elapsed / p.duration);

      // Ease-in quad curve towards player
      const easeT = t * t;
      p.mesh.position.lerpVectors(p.startPos, target, easeT);
      p.mesh.rotation.y += dt * 8.0;
      p.mesh.rotation.x += dt * 6.0;

      // Dissolve scale and opacity for pickup and child glyph meshes
      const scale = Math.max(0.01, 1.0 - t * 0.9);
      p.mesh.scale.set(scale, scale, scale);

      p.mesh.traverse((child) => {
        if (child instanceof THREE.Mesh && child.material instanceof THREE.Material) {
          child.material.opacity = 1.0 - t;
        }
      });

      if (t >= 1.0) {
        this.scene.remove(p.mesh);
        p.mesh.traverse((child) => {
          if (child instanceof THREE.Mesh) {
            if (child === p.mesh) child.geometry.dispose(); // the glyph cluster geometry is shared
            if (Array.isArray(child.material)) {
              child.material.forEach((m) => m.dispose());
            } else if (child.material) {
              child.material.dispose();
            }
          }
        });
        this.pickups.splice(i, 1);
      }
    }
  }

  private getHeatmapColor(val: number): THREE.Color {
    // Normalizes 0..1 to color: cyan -> lime -> yellow -> red
    const clamped = Math.max(0, Math.min(1, val));
    const color = new THREE.Color();
    if (clamped < 0.33) {
      const f = clamped / 0.33;
      color.setRGB(0.0, 0.7 + 0.3 * f, 1.0 - 0.5 * f);
    } else if (clamped < 0.66) {
      const f = (clamped - 0.33) / 0.33;
      color.setRGB(f, 1.0, 0.2);
    } else {
      const f = (clamped - 0.66) / 0.34;
      color.setRGB(1.0, 1.0 - 0.8 * f, 0.2 * (1.0 - f));
    }
    return color;
  }

  public toggleScanMode(): boolean {
    this.isScanMode = !this.isScanMode;
    return this.isScanMode;
  }

  /**
   * Returns telemetry regarding instanced mesh culling efficiency.
   */
  public getCullingMetrics(): { visible: number; culled: number; total: number; cullRatio: number } {
    const total = this.visibleInstancesCount + this.culledInstancesCount;
    return {
      visible: this.visibleInstancesCount,
      culled: this.culledInstancesCount,
      total,
      cullRatio: total > 0 ? this.culledInstancesCount / total : 0
    };
  }
}
