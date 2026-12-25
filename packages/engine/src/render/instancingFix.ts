/**
 * three r170 picks an InstancedMesh's data path from `mesh.count` at the moment its shader is
 * first compiled: `count <= 1000` binds the WHOLE matrix array as a uniform buffer whose shader
 * length is frozen at that count. Meshes here change count at runtime (quality tiers, streaming)
 * and can start at 0, so that path either draws garbage past the frozen length or exceeds the
 * 64 KB uniform limit and invalidates every WebGPU frame.
 *
 * Reporting a large count during node setup selects the vertex-attribute path, which has neither
 * restriction. Draw calls still read the real `mesh.count`.
 */
import * as THREE from 'three/webgpu';

const ATTRIBUTE_PATH_COUNT = 1001;

type InstanceNodeLike = {
  instanceMesh: { count: number };
  setup: (builder: unknown) => unknown;
  __naPatched?: boolean;
};

const proto = (THREE as unknown as { InstanceNode?: { prototype: InstanceNodeLike } }).InstanceNode?.prototype;

if (proto && !proto.__naPatched) {
  const setup = proto.setup;
  proto.setup = function (this: InstanceNodeLike, builder: unknown) {
    const mesh = this.instanceMesh;
    const count = mesh.count;
    mesh.count = Math.max(count, ATTRIBUTE_PATH_COUNT);
    try {
      return setup.call(this, builder);
    } finally {
      mesh.count = count;
    }
  };
  proto.__naPatched = true;
}

/** three r170 also throws when a shadow node is disposed before its map was ever allocated. */
type ShadowNodeLike = { shadowMap: unknown; dispose: () => void; __naPatched?: boolean };
const shadowProto = (THREE as unknown as { ShadowNode?: { prototype: ShadowNodeLike } }).ShadowNode?.prototype;
if (shadowProto && !shadowProto.__naPatched) {
  const dispose = shadowProto.dispose;
  shadowProto.dispose = function (this: ShadowNodeLike) {
    if (this.shadowMap) dispose.call(this);
  };
  shadowProto.__naPatched = true;
}
