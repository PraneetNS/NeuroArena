import * as THREE from 'three/webgpu';
import { float, positionGeometry, smoothstep, vec3 } from 'three/tsl';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';

export async function loadAvatarAsset(path: string, renderer?: THREE.WebGPURenderer, textureLimit = Infinity) {
  const loader = new GLTFLoader();
  if (!renderer) return loader.loadAsync(path);
  const draco = new DRACOLoader().setDecoderPath('/draco/').setWorkerLimit(1);
  const basis = new KTX2Loader().setTranscoderPath('/basis/').setWorkerLimit(1).detectSupport(renderer);
  loader.setDRACOLoader(draco).setKTX2Loader(basis);
  try {
    const asset = await loader.loadAsync(path);
    const lightweight = asset.scene.userData.neuroArenaLite === true;
    const upgraded = new Map<THREE.Material, THREE.Material>();
    const sized = new Set<THREE.CompressedTexture>();
    asset.scene.traverse(object => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh || Array.isArray(mesh.material)) return;
      const source = mesh.material;
      if (Number.isFinite(textureLimit)) {
        for (const texture of Object.values(source)) {
          if (!(texture instanceof THREE.CompressedTexture) || sized.has(texture)) continue;
          sized.add(texture);
          const levels = texture.mipmaps;
          if (!levels) continue;
          const mip = levels.findIndex(level => Math.max(level.width, level.height) <= textureLimit);
          if (mip <= 0) continue;
          // Keep the same UVs and mip chain, but upload from the requested base level.
          const { width, height } = levels[mip];
          texture.mipmaps = levels.slice(mip);
          texture.image = { width, height };
          texture.needsUpdate = true;
        }
      }
      let material = upgraded.get(source);
      if (!material && source instanceof THREE.MeshStandardMaterial) {
        if (lightweight) {
          material = new THREE.MeshLambertMaterial({
            name: source.name, color: source.color, map: source.map,
            emissive: source.emissive, emissiveIntensity: source.emissiveIntensity,
            vertexColors: source.vertexColors, alphaTest: source.alphaTest, side: source.side
          });
        } else if (source.name === 'HairCards') {
          const hair = new THREE.MeshPhysicalMaterial();
          THREE.MeshStandardMaterial.prototype.copy.call(hair, source);
          hair.anisotropy = 0.64;
          hair.anisotropyRotation = Math.PI / 2;
          material = hair;
        } else if (source.name === 'Skin') {
          const skin = new THREE.MeshSSSNodeMaterial();
          THREE.MeshStandardMaterial.prototype.copy.call(skin, source);
          const ear = smoothstep(float(0.058), float(0.093), positionGeometry.x.abs());
          Object.assign(skin, {
            thicknessColorNode: vec3(0.30, 0.095, 0.053).mul(ear.mul(0.75).add(0.19)),
            thicknessDistortionNode: float(0.13),
            thicknessAmbientNode: float(0.07),
            thicknessAttenuationNode: float(0.36),
            thicknessPowerNode: float(3),
            thicknessScaleNode: float(0.85)
          });
          material = skin;
        }
        if (material) upgraded.set(source, material);
      }
      if (material) mesh.material = material;
    });
    for (const source of upgraded.keys()) source.dispose();
    return asset;
  } finally {
    draco.dispose();
    basis.dispose();
  }
}

export function disposeAvatarModel(model: THREE.Object3D): void {
  const materials = new Set<THREE.Material>();
  const geometries = new Set<THREE.BufferGeometry>();
  const textures = new Set<THREE.Texture>();
  const skeletons = new Set<THREE.Skeleton>();
  model.traverse(object => {
    const mesh = object as THREE.Mesh;
    if (mesh.geometry) geometries.add(mesh.geometry);
    if (Array.isArray(mesh.material)) mesh.material.forEach(m => materials.add(m));
    else if (mesh.material) materials.add(mesh.material);
    if ((object as THREE.SkinnedMesh).isSkinnedMesh) skeletons.add((object as THREE.SkinnedMesh).skeleton);
  });
  for (const material of materials) {
    for (const property of Object.values(material)) if (property instanceof THREE.Texture) textures.add(property);
    material.dispose();
  }
  for (const skeleton of skeletons) skeleton.dispose();
  for (const texture of textures) texture.dispose();
  for (const geometry of geometries) geometry.dispose();
}

/** Lightweight procedural motion on top of the shared animation clips. */
export class AvatarMotion {
  private readonly expressions: THREE.Mesh[] = [];
  private readonly springs: Array<{ bone: THREE.Object3D; angle: number; speed: number }> = [];
  private age = 0;

  constructor(model: THREE.Object3D) {
    model.traverse(object => {
      const mesh = object as THREE.Mesh;
      if (mesh.morphTargetDictionary?.Blink !== undefined) this.expressions.push(mesh);
      if (/^Hair(Base|Mid|Tip)$/.test(object.name)) this.springs.push({ bone: object, angle: 0, speed: 0 });
    });
  }

  public update(dt: number, calm: boolean, speed = 0, verticalVelocity = 0, success = false): void {
    this.age += dt;
    const blinkOffset = Math.abs((this.age % 4.6) - 3.75);
    const blink = calm ? 0 : 1 - THREE.MathUtils.smoothstep(blinkOffset, 0.018, 0.095);
    for (const mesh of this.expressions) {
      const weights = mesh.morphTargetInfluences!;
      weights[mesh.morphTargetDictionary!.Blink] = blink;
      weights[mesh.morphTargetDictionary!.FocusSmile] = success ? 0.65 : 0.07;
    }
    const step = Math.min(dt, 0.028);
    let target = calm ? 0 : THREE.MathUtils.clamp(speed * 0.023 + verticalVelocity * 0.085, -0.29, 0.48);
    for (let i = 0; i < this.springs.length; i++) {
      const part = this.springs[i];
      part.speed += (target - part.angle) * step * 58;
      part.speed *= Math.exp(-step * 7);
      part.angle += part.speed * step;
      part.bone.rotation.x = part.angle;
      part.bone.rotation.z = calm ? 0 : Math.sin(this.age * 4.2 - i * 0.65) * Math.min(0.085, speed * 0.012);
      target = part.angle * 0.76;
    }
  }
}
