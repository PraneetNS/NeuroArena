/**
 * Terrain Web Worker: Off-main-thread Chunk Geometry Builder with Skirts & 3 LOD Levels.
 * Generates positions, normals, UVs, ground colours, and indices, plus the one-off distant vista,, returning transferable ArrayBuffers.
 */

import { WATER_LEVEL, getTerrainHeight, getTerrainNormal } from './noise.js';
import { writeGroundColor } from './groundPalette.js';

export interface ChunkBuildRequest {
  chunkKey: string;
  chunkX: number; // In chunk units, e.g. -16 to 15
  chunkZ: number;
  chunkSize: number; // 64 meters
  lod: 0 | 1 | 2;
  skirtDepth?: number;
  segments?: number;
}

export interface ChunkBuildResponse {
  chunkKey: string;
  chunkX: number;
  chunkZ: number;
  lod: number;
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  colors: Float32Array; // linear ground RGB + rockiness
  indices: Uint16Array | Uint32Array;
}

const LOD_SEGMENTS = [32, 16, 8]; // Quad segments per chunk for LOD 0, 1, 2

export function buildChunkMesh(
  chunkX: number,
  chunkZ: number,
  chunkSize: number,
  lod: 0 | 1 | 2,
  skirtDepth = 12.0,
  segments = LOD_SEGMENTS[lod]
): {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  colors: Float32Array;
  indices: Uint16Array | Uint32Array;
} {
  const vertCount1D = segments + 1;
  const mainVertCount = vertCount1D * vertCount1D;

  // Skirt vertices: 4 borders * (segments + 1)
  // Top, Bottom, Left, Right
  const skirtBorderVertCount = vertCount1D * 4;
  const totalVertCount = mainVertCount + skirtBorderVertCount;

  const positions = new Float32Array(totalVertCount * 3);
  const normals = new Float32Array(totalVertCount * 3);
  const uvs = new Float32Array(totalVertCount * 2);
  const colors = new Float32Array(totalVertCount * 4);

  const startX = chunkX * chunkSize;
  const startZ = chunkZ * chunkSize;
  const step = chunkSize / segments;

  // 1. Generate Main Grid Vertices
  for (let j = 0; j <= segments; j++) {
    const lz = j * step;
    const wz = startZ + lz;

    for (let i = 0; i <= segments; i++) {
      const lx = i * step;
      const wx = startX + lx;
      const wy = getTerrainHeight(wx, wz);
      const norm = getTerrainNormal(wx, wz);

      const vIdx = j * vertCount1D + i;
      const pIdx = vIdx * 3;
      const uvIdx = vIdx * 2;
      const sIdx = vIdx * 4;

      positions[pIdx + 0] = lx;
      positions[pIdx + 1] = wy;
      positions[pIdx + 2] = lz;

      normals[pIdx + 0] = norm[0];
      normals[pIdx + 1] = norm[1];
      normals[pIdx + 2] = norm[2];

      uvs[uvIdx + 0] = wx / 64.0;
      uvs[uvIdx + 1] = wz / 64.0;

      const slopeDeg = (Math.acos(Math.min(1.0, Math.max(0.0, norm[1]))) * 180.0) / Math.PI;
      colors[sIdx + 3] = writeGroundColor(wx, wz, wy, slopeDeg, colors, sIdx);
    }
  }

  // 2. Main Grid Indices
  const mainIndexCount = segments * segments * 6;
  const skirtIndexCount = segments * 6 * 4; // 4 skirt borders * segments * 2 triangles * 3 indices
  const totalIndexCount = mainIndexCount + skirtIndexCount;

  const indices = totalVertCount > 65535 ? new Uint32Array(totalIndexCount) : new Uint16Array(totalIndexCount);

  let idxOffset = 0;
  for (let j = 0; j < segments; j++) {
    for (let i = 0; i < segments; i++) {
      const a = j * vertCount1D + i;
      const b = j * vertCount1D + (i + 1);
      const c = (j + 1) * vertCount1D + i;
      const d = (j + 1) * vertCount1D + (i + 1);

      indices[idxOffset++] = a;
      indices[idxOffset++] = c;
      indices[idxOffset++] = b;

      indices[idxOffset++] = b;
      indices[idxOffset++] = c;
      indices[idxOffset++] = d;
    }
  }

  // 3. Build Skirts (North, South, East, West borders)
  // Drop border vertices down by skirtDepth
  let skirtVertStart = mainVertCount;

  const createSkirtEdge = (
    getEdgeVertIndex: (k: number) => number,
    flipWinding: boolean
  ) => {
    const edgeSkirtStart = skirtVertStart;

    for (let k = 0; k <= segments; k++) {
      const originalVIdx = getEdgeVertIndex(k);
      const origP = originalVIdx * 3;
      const sVIdx = skirtVertStart + k;
      const sP = sVIdx * 3;

      positions[sP + 0] = positions[origP + 0];
      positions[sP + 1] = positions[origP + 1] - skirtDepth;
      positions[sP + 2] = positions[origP + 2];

      normals[sP + 0] = normals[origP + 0];
      normals[sP + 1] = normals[origP + 1];
      normals[sP + 2] = normals[origP + 2];

      uvs[sVIdx * 2 + 0] = uvs[originalVIdx * 2 + 0];
      uvs[sVIdx * 2 + 1] = uvs[originalVIdx * 2 + 1];

      colors[sVIdx * 4 + 0] = colors[originalVIdx * 4 + 0];
      colors[sVIdx * 4 + 1] = colors[originalVIdx * 4 + 1];
      colors[sVIdx * 4 + 2] = colors[originalVIdx * 4 + 2];
      colors[sVIdx * 4 + 3] = colors[originalVIdx * 4 + 3];
    }

    for (let k = 0; k < segments; k++) {
      const topA = getEdgeVertIndex(k);
      const topB = getEdgeVertIndex(k + 1);
      const bottomA = edgeSkirtStart + k;
      const bottomB = edgeSkirtStart + k + 1;

      if (flipWinding) {
        indices[idxOffset++] = topA;
        indices[idxOffset++] = bottomA;
        indices[idxOffset++] = topB;

        indices[idxOffset++] = topB;
        indices[idxOffset++] = bottomA;
        indices[idxOffset++] = bottomB;
      } else {
        indices[idxOffset++] = topA;
        indices[idxOffset++] = topB;
        indices[idxOffset++] = bottomA;

        indices[idxOffset++] = topB;
        indices[idxOffset++] = bottomB;
        indices[idxOffset++] = bottomA;
      }
    }

    skirtVertStart += vertCount1D;
  };

  // South Edge (j = 0, along x from 0 to segments)
  createSkirtEdge((k) => 0 * vertCount1D + k, true);

  // North Edge (j = segments, along x from 0 to segments)
  createSkirtEdge((k) => segments * vertCount1D + k, false);

  // West Edge (i = 0, along z from 0 to segments)
  createSkirtEdge((k) => k * vertCount1D + 0, false);

  // East Edge (i = segments, along z from 0 to segments)
  createSkirtEdge((k) => k * vertCount1D + segments, true);

  return { positions, normals, uvs, colors, indices };
}

export interface VistaBuildRequest {
  vista: true;
  segments: number;
  worldSize: number;
}

export interface VistaBuildResponse {
  vista: true;
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  indices: Uint16Array | Uint32Array;
  /** DEPTH_MAP_SIZE^2 bytes: water depth, 0..DEPTH_MAP_RANGE metres mapped to 0..255. */
  depth: Uint8Array;
}

export const DEPTH_MAP_SIZE = 256;
export const DEPTH_MAP_RANGE = 6;

/** Whole-world low-poly mesh for the horizon, and the water depth map used for shoreline foam. */
export function buildVista(segments: number, worldSize: number): Omit<VistaBuildResponse, 'vista'> {
  const n = segments + 1;
  const positions = new Float32Array(n * n * 3);
  const normals = new Float32Array(n * n * 3);
  const colors = new Float32Array(n * n * 4);
  const step = worldSize / segments;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const v = j * n + i;
      const x = -worldSize / 2 + i * step;
      const z = -worldSize / 2 + j * step;
      const y = getTerrainHeight(x, z);
      const norm = getTerrainNormal(x, z, step * 0.5);
      positions.set([x, y, z], v * 3);
      normals.set(norm, v * 3);
      const slopeDeg = (Math.acos(Math.min(1, Math.max(0, norm[1]))) * 180) / Math.PI;
      colors[v * 4 + 3] = writeGroundColor(x, z, y, slopeDeg, colors, v * 4);
    }
  }

  const indices = n * n > 65535 ? new Uint32Array(segments * segments * 6) : new Uint16Array(segments * segments * 6);
  let o = 0;
  for (let j = 0; j < segments; j++) {
    for (let i = 0; i < segments; i++) {
      const a = j * n + i;
      indices.set([a, a + n, a + 1, a + 1, a + n, a + n + 1], o);
      o += 6;
    }
  }

  const depth = new Uint8Array(DEPTH_MAP_SIZE * DEPTH_MAP_SIZE);
  for (let j = 0; j < DEPTH_MAP_SIZE; j++) {
    for (let i = 0; i < DEPTH_MAP_SIZE; i++) {
      const x = ((i + 0.5) / DEPTH_MAP_SIZE - 0.5) * worldSize;
      const z = ((j + 0.5) / DEPTH_MAP_SIZE - 0.5) * worldSize;
      const d = (WATER_LEVEL - getTerrainHeight(x, z)) / DEPTH_MAP_RANGE;
      depth[j * DEPTH_MAP_SIZE + i] = Math.min(1, Math.max(0, d)) * 255;
    }
  }
  return { positions, normals, colors, indices, depth };
}

// Worker message listener if running inside Web Worker context
if (typeof self !== 'undefined' && typeof (self as any).postMessage === 'function' && typeof window === 'undefined') {
  self.onmessage = (event: MessageEvent<ChunkBuildRequest | VistaBuildRequest>) => {
    const req = event.data;
    if ('vista' in req) {
      const vista = buildVista(req.segments, req.worldSize);
      (self as unknown as Worker).postMessage({ vista: true, ...vista } satisfies VistaBuildResponse, [
        vista.positions.buffer, vista.normals.buffer, vista.colors.buffer, vista.indices.buffer, vista.depth.buffer
      ]);
      return;
    }
    const mesh = buildChunkMesh(req.chunkX, req.chunkZ, req.chunkSize, req.lod, req.skirtDepth, req.segments);

    const response: ChunkBuildResponse = {
      chunkKey: req.chunkKey,
      chunkX: req.chunkX,
      chunkZ: req.chunkZ,
      lod: req.lod,
      positions: mesh.positions,
      normals: mesh.normals,
      uvs: mesh.uvs,
      colors: mesh.colors,
      indices: mesh.indices
    };

    // Transfer buffers back to main thread with 0 copy overhead
    const transferables = [
      mesh.positions.buffer,
      mesh.normals.buffer,
      mesh.uvs.buffer,
      mesh.colors.buffer,
      mesh.indices.buffer
    ];

    (self as unknown as Worker).postMessage(response, transferables);
  };
}
