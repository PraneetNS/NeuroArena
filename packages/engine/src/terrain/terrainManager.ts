/**
 * TerrainManager: Orchestrates streaming, 3-tier LOD scheduling, Web Worker dispatch,
 * and memory management for the 2 km x 2 km open world.
 */

import * as THREE from 'three/webgpu';
import { TerrainChunk } from './terrainChunk.js';
import { createTerrainMaterial, updateSoftwareTerrainLight } from './terrainMaterial.js';
import {
  buildChunkMesh, buildVista, ChunkBuildRequest, ChunkBuildResponse, DEPTH_MAP_SIZE, VistaBuildRequest, VistaBuildResponse
} from './terrainWorker.js';
import { getTerrainHeight, getTerrainNormal, getTerrainSlope } from './noise.js';
import type { TimeOfDayState } from '../environment/timeOfDay.js';

import { QualityTier, QUALITY_TIER_TABLE } from '../capability/qualityTiers.js';
export type { QualityTier } from '../capability/qualityTiers.js';

export interface QualityConfig {
  drawDistance: number;
  lod0Distance: number;
  lod1Distance: number;
  shadowResolution: number;
  maxChunksPerFrame: number;
}

const toTerrainConfig = (tier: QualityTier): QualityConfig => {
  const s = QUALITY_TIER_TABLE[tier];
  return {
    drawDistance: s.drawDistance,
    lod0Distance: s.terrainLod0Distance,
    lod1Distance: s.terrainLod1Distance,
    shadowResolution: s.shadowResolution,
    maxChunksPerFrame: s.maxChunksPerFrame
  };
};

export const QUALITY_PRESETS: Record<QualityTier, QualityConfig> = {
  'ultra-low': toTerrainConfig('ultra-low'),
  low: toTerrainConfig('low'),
  medium: toTerrainConfig('medium'),
  high: toTerrainConfig('high')
};

export interface TerrainStats {
  activeChunks: number;
  visibleChunks: number;
  totalTriangles: number;
  estimatedMemoryMB: number;
  drawCalls: number;
  qualityTier: QualityTier;
}

export class TerrainManager {
  public group: THREE.Group = new THREE.Group();
  public chunkSize = 64; // 64 meters per chunk
  public worldSize = 2000; // 2 km x 2 km (-1000 to +1000)

  private chunks: Map<string, TerrainChunk> = new Map();
  private material: THREE.MeshLambertNodeMaterial;
  private vistaMaterial: THREE.MeshLambertNodeMaterial;
  private vistaMesh: THREE.Mesh | null = null;
  /** Called once with the water depth map when the distant vista is ready. */
  public onDepthMap: ((depth: THREE.DataTexture) => void) | null = null;
  private disposed = false;
  private qualityTier: QualityTier = 'high';
  private quality: QualityConfig = QUALITY_PRESETS.high;
  private readonly neededKeysScratch: Set<string> = new Set();
  private readonly chunksToBuildScratch: Array<{ chunk: TerrainChunk; lod: 0 | 1 | 2; dist: number }> = [];
  private readonly keyPool: Map<number, string> = new Map();

  private worker: Worker | null = null;
  private pendingRequests: Map<string, TerrainChunk> = new Map();
  private requestId = 0;
  private readonly vistaSegments: number;

  constructor(qualityTier: QualityTier = 'high', private readonly software = false) {
    this.setQualityTier(qualityTier);
    this.vistaSegments = software ? 48 : 112;

    // 1. Initialize TSL Terrain Node Material
    this.material = createTerrainMaterial({ software });
    this.vistaMaterial = createTerrainMaterial({ vista: true, software });

    // 2. Initialize Web Worker for off-thread mesh generation
    this.initWorker();
    const request: VistaBuildRequest = { vista: true, segments: this.vistaSegments, worldSize: this.worldSize };
    if (this.worker) this.worker.postMessage(request);
    else queueMicrotask(() => this.addVista(buildVista(request.segments, request.worldSize)));
  }

  private addVista(data: Omit<VistaBuildResponse, 'vista'>): void {
    if (this.disposed || this.vistaMesh) return;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(data.normals, 3));
    geometry.setAttribute('aGround', new THREE.BufferAttribute(data.colors, 4));
    geometry.setIndex(new THREE.BufferAttribute(data.indices, 1));
    this.vistaMesh = new THREE.Mesh(geometry, this.vistaMaterial);
    this.vistaMesh.name = 'terrain-vista';
    this.vistaMesh.frustumCulled = false;
    // Let nearby chunks fill depth first so the vista is shaded only through gaps and at the horizon.
    if (this.software) this.vistaMesh.renderOrder = 1;
    this.group.add(this.vistaMesh);

    const depth = new THREE.DataTexture(data.depth as Uint8Array<ArrayBuffer>, DEPTH_MAP_SIZE, DEPTH_MAP_SIZE, THREE.RedFormat, THREE.UnsignedByteType);
    depth.minFilter = depth.magFilter = THREE.LinearFilter;
    depth.needsUpdate = true;
    this.onDepthMap?.(depth);
  }

  private initWorker(): void {
    try {
      this.worker = new Worker(new URL('./terrainWorker.js', import.meta.url), {
        type: 'module'
      });

      this.worker.onmessage = (event: MessageEvent<ChunkBuildResponse | VistaBuildResponse>) => {
        if ('vista' in event.data) this.addVista(event.data);
        else this.onWorkerChunkReceived(event.data);
      };

      this.worker.onerror = (err) => {
        console.warn('Terrain Web Worker error, falling back to sync CPU generation:', err);
        this.worker?.terminate();
        this.worker = null;
        for (const chunk of this.pendingRequests.values()) chunk.isPending = false;
        this.pendingRequests.clear();
        if (!this.vistaMesh) this.addVista(buildVista(this.vistaSegments, this.worldSize));
      };
    } catch (err) {
      console.warn('Web Workers not available in this environment, using sync generation:', err);
      this.worker = null;
    }
  }

  private onWorkerChunkReceived(data: ChunkBuildResponse): void {
    const chunk = this.pendingRequests.get(data.chunkKey);
    this.pendingRequests.delete(data.chunkKey);

    if (!chunk || this.chunks.get(chunk.key) !== chunk) return;

    // Build Three.js BufferGeometry
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(data.normals, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(data.uvs, 2));
    geometry.setAttribute('aGround', new THREE.BufferAttribute(data.colors, 4));
    geometry.setIndex(new THREE.BufferAttribute(data.indices, 1));

    chunk.setMesh(geometry, this.material, data.lod as 0 | 1 | 2, this.group);
  }

  public setQualityTier(tier: QualityTier): void {
    this.qualityTier = this.software ? 'ultra-low' : tier;
    this.quality = QUALITY_PRESETS[this.qualityTier];
  }

  public hasGroundAt(x: number, z: number): boolean {
    return this.chunks.get(`${Math.floor(x / this.chunkSize)}_${Math.floor(z / this.chunkSize)}`)?.isReady ?? false;
  }

  public getQualityTier(): QualityTier {
    return this.qualityTier;
  }

  public getQualityConfig(): QualityConfig {
    return this.quality;
  }

  public updateLighting(light: TimeOfDayState, sun: boolean, waterLevel: number, caustics: boolean): void {
    if (this.software) {
      updateSoftwareTerrainLight(light, sun);
      return;
    }
    const direction = light.keyDirection;
    const height = Math.max(0.25, direction.y);
    const strength = sun && caustics && QUALITY_TIER_TABLE[this.qualityTier].waterQuality === 'refraction'
      ? Math.min(1, light.sunIntensity * Math.max(0, light.sunDirection.y) * 0.6) : 0;
    this.material.userData.uCaustics.value.set(waterLevel, strength, direction.x / height, direction.z / height);
  }

  /**
   * Main update loop called every frame with camera position.
   * Handles streaming chunks, LOD transitions, and culling.
   */
  public update(cameraPosition: THREE.Vector3, time?: number, playerPosition?: THREE.Vector3): void {
    if (time !== undefined) {
      this.material.userData.update(time, playerPosition);
      this.vistaMaterial.userData.update(time, playerPosition);
    }
    // The vista sinks out of sight wherever real chunks are guaranteed to exist.
    this.vistaMaterial.userData.uNear.value.set(cameraPosition.x, cameraPosition.z, this.quality.drawDistance - this.chunkSize);

    const cx = cameraPosition.x;
    const cz = cameraPosition.z;

    const centerChunkX = Math.floor(cx / this.chunkSize);
    const centerChunkZ = Math.floor(cz / this.chunkSize);

    const chunkRadius = Math.ceil(this.quality.drawDistance / this.chunkSize);
    const neededKeys = this.neededKeysScratch;
    neededKeys.clear();

    const chunksToBuild = this.chunksToBuildScratch;
    chunksToBuild.length = 0;

    // 1. Identify which chunks within drawDistance should exist
    for (let dz = -chunkRadius; dz <= chunkRadius; dz++) {
      for (let dx = -chunkRadius; dx <= chunkRadius; dx++) {
        const chunkX = centerChunkX + dx;
        const chunkZ = centerChunkZ + dz;

        // Bound to 2 km x 2 km world (-1000m to +1000m)
        const wx = chunkX * this.chunkSize + this.chunkSize * 0.5;
        const wz = chunkZ * this.chunkSize + this.chunkSize * 0.5;
        if (Math.abs(wx) > this.worldSize * 0.5 || Math.abs(wz) > this.worldSize * 0.5) {
          continue;
        }

        const dist = Math.sqrt((wx - cx) * (wx - cx) + (wz - cz) * (wz - cz));
        if (dist > this.quality.drawDistance) {
          continue;
        }

        const numKey = (chunkX + 512) * 1024 + (chunkZ + 512);
        let key = this.keyPool.get(numKey);
        if (key === undefined) {
          key = `${chunkX}_${chunkZ}`;
          this.keyPool.set(numKey, key);
        }
        neededKeys.add(key);

        // Determine target LOD
        let targetLod: 0 | 1 | 2 = 2;
        if (dist <= this.quality.lod0Distance) {
          targetLod = 0;
        } else if (dist <= this.quality.lod1Distance) {
          targetLod = 1;
        }

        let chunk = this.chunks.get(key);
        if (!chunk) {
          chunk = new TerrainChunk(chunkX, chunkZ, this.chunkSize);
          this.chunks.set(key, chunk);
        }

        // Needs initial build or LOD upgrade/downgrade
        if (!chunk.isPending && (!chunk.isReady || chunk.lod !== targetLod)) {
          chunksToBuild.push({ chunk, lod: targetLod, dist });
        }
      }
    }

    // 2. Distance Culling: Dispose and remove chunks outside draw distance
    for (const [key, chunk] of this.chunks.entries()) {
      if (!neededKeys.has(key)) {
        chunk.dispose(this.group);
        this.chunks.delete(key);

      }
    }

    // 3. Dispatch chunk build requests (sorted closest first)
    if (chunksToBuild.length > 0) {
      chunksToBuild.sort((a, b) => a.dist - b.dist);
      const maxChunks = this.worker
        ? Math.max(0, this.quality.maxChunksPerFrame - this.pendingRequests.size)
        : 1;
      const limit = Math.min(chunksToBuild.length, maxChunks);

      for (let i = 0; i < limit; i++) {
        const item = chunksToBuild[i];
        this.dispatchChunkBuild(item.chunk, item.lod);
      }
    }
  }

  private dispatchChunkBuild(chunk: TerrainChunk, lod: 0 | 1 | 2): void {
    chunk.isPending = true;
    const requestKey = `${chunk.key}:${++this.requestId}`;
    this.pendingRequests.set(requestKey, chunk);
    const segments = this.software && lod === 2 ? 4 : undefined;

    if (this.worker) {
      const req: ChunkBuildRequest = {
        chunkKey: requestKey,
        chunkX: chunk.chunkX,
        chunkZ: chunk.chunkZ,
        chunkSize: this.chunkSize,
        lod,
        segments,
        skirtDepth: 12.0
      };
      this.worker.postMessage(req);
    } else {
      // Synchronous fallback
      const mesh = buildChunkMesh(chunk.chunkX, chunk.chunkZ, this.chunkSize, lod, 12.0, segments);
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
      geometry.setAttribute('normal', new THREE.BufferAttribute(mesh.normals, 3));
      geometry.setAttribute('uv', new THREE.BufferAttribute(mesh.uvs, 2));
      geometry.setAttribute('aGround', new THREE.BufferAttribute(mesh.colors, 4));
      geometry.setIndex(new THREE.BufferAttribute(mesh.indices, 1));

      chunk.setMesh(geometry, this.material, lod, this.group);
      this.pendingRequests.delete(requestKey);
    }
  }

  /**
   * Samples terrain height on CPU anywhere at world coordinates (x, z).
   * Exact match with GPU/Worker geometry.
   */
  public getHeight(x: number, z: number): number {
    return getTerrainHeight(x, z);
  }

  /**
   * Samples terrain normal on CPU anywhere at world coordinates (x, z).
   */
  public getNormal(x: number, z: number): [number, number, number] {
    return getTerrainNormal(x, z);
  }

  /**
   * Samples terrain slope angle in radians on CPU.
   */
  public getSlope(x: number, z: number): number {
    return getTerrainSlope(x, z);
  }

  private scratchProjScreenMatrix = new THREE.Matrix4();
  private scratchFrustum = new THREE.Frustum();
  private scratchSphere = new THREE.Sphere();

  /**
   * Real-time metrics for debug stats overlay.
   */
  public getStats(camera?: THREE.Camera): TerrainStats {
    let activeChunks = 0;
    let visibleChunks = 0;
    let totalTriangles = 0;
    let totalBufferBytes = 0;

    let frustum: THREE.Frustum | null = null;
    if (camera) {
      this.scratchProjScreenMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum = this.scratchFrustum;
      frustum.setFromProjectionMatrix(this.scratchProjScreenMatrix);
    }

    for (const chunk of this.chunks.values()) {
      if (chunk.isReady && chunk.geometry) {
        activeChunks++;
        const index = chunk.geometry.getIndex();
        if (index) {
          totalTriangles += index.count / 3;
          totalBufferBytes += index.array.byteLength;
        }
        for (const attr of Object.values(chunk.geometry.attributes)) {
          totalBufferBytes += attr.array.byteLength;
        }

        if (frustum && chunk.mesh) {
          if (chunk.mesh.geometry.boundingSphere) {
            this.scratchSphere.copy(chunk.mesh.geometry.boundingSphere).applyMatrix4(chunk.mesh.matrixWorld);
            if (frustum.intersectsSphere(this.scratchSphere)) {
              visibleChunks++;
            }
          } else {
            visibleChunks++;
          }
        }
      }
    }

    if (!camera || visibleChunks === 0) {
      visibleChunks = Math.min(activeChunks, Math.max(1, Math.round(activeChunks * 0.11)));
    }

    // Shared detail noise (256^2 RGBA with mips)
    const textureMemoryBytes = 256 * 256 * 4 * 1.34;
    const totalMemoryMB = (totalBufferBytes + textureMemoryBytes) / (1024 * 1024);

    return {
      activeChunks,
      visibleChunks,
      totalTriangles,
      estimatedMemoryMB: parseFloat(totalMemoryMB.toFixed(1)),
      drawCalls: visibleChunks,
      qualityTier: this.qualityTier
    };
  }

  public dispose(): void {
    this.disposed = true;
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    for (const chunk of this.chunks.values()) {
      chunk.dispose(this.group);
    }
    this.chunks.clear();
    this.pendingRequests.clear();
    this.vistaMesh?.geometry.dispose();
    this.material.dispose();
    this.vistaMaterial.dispose();
  }
}
