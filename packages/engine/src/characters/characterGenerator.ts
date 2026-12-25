/**
 * Procedural Character Kit — Deterministic Seeded CharacterGenerator.
 *
 * Generates ONE merged, skinned, vertex-colored `THREE.SkinnedMesh` per character:
 *  - ZERO textures (pure RGB vertex colors + baked vertical/crevice AO + `aGlow` scalar)
 *  - Strict tier caps:
 *      ultra-low: <= 1,200 tris, <= 10 bones
 *      low:       <= 2,000 tris, <= 14 bones
 *      medium:    <= 3,500 tris, <= 18 bones
 *      high:      <= 6,000 tris, <= 20 bones (+ optional inverted-hull outline)
 *  - <= 4 skin influences per vertex (100% GPU skinned)
 *  - Shares ONE material per tier via `createLuminousCharacterMaterial()`
 */

import * as THREE from 'three/webgpu';
import { QualityTier } from '../capability/qualityTiers.js';
import { CHARACTER_TIER_BUDGETS, CharacterDescriptor, CharacterSpecies } from './types.js';

function mulberry32(seed: number): () => number {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface PartSpec {
  geo: THREE.BufferGeometry;
  boneIndex: number;
  secondaryBoneIndex?: number;
  secondaryWeight?: number;
  color: THREE.Color;
  glow: number; // 0 = matte, 1 = emissive
  aoBias?: number;
}

export interface CharacterBones {
  root: THREE.Bone;
  pelvis: THREE.Bone;
  spine: THREE.Bone;
  head: THREE.Bone;
  earL?: THREE.Bone;
  earR?: THREE.Bone;
  armL?: THREE.Bone;
  armR?: THREE.Bone;
  legL?: THREE.Bone;
  legR?: THREE.Bone;
  tail: THREE.Bone[]; // 0..4 spring bones
  wingL?: THREE.Bone;
  wingR?: THREE.Bone;
}

export interface GeneratedCharacter {
  descriptor: CharacterDescriptor;
  tier: QualityTier;
  group: THREE.Group;
  mesh: THREE.SkinnedMesh;
  outlineMesh: THREE.SkinnedMesh | null;
  skeleton: THREE.Skeleton;
  bones: CharacterBones;
  triangleCount: number;
  boneCount: number;
  vertexCount: number;
  dispose: () => void;
}

function makeNonIndexedClean(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  return g;
}

function mergeCharacterParts(
  parts: PartSpec[],
  maxTris: number
): { geometry: THREE.BufferGeometry; triangleCount: number; vertexCount: number } {
  const cleaned = parts.map((p) => ({
    ...p,
    geo: makeNonIndexedClean(p.geo)
  }));

  let totalVerts = 0;
  for (const p of cleaned) totalVerts += p.geo.getAttribute('position').count;
  const maxVerts = maxTris * 3;
  const cappedVerts = Math.min(totalVerts, maxVerts);

  const positions = new Float32Array(cappedVerts * 3);
  const normals = new Float32Array(cappedVerts * 3);
  const colors = new Float32Array(cappedVerts * 3);
  const glows = new Float32Array(cappedVerts);
  const skinIndices = new Uint16Array(cappedVerts * 4);
  const skinWeights = new Float32Array(cappedVerts * 4);

  // First pass: find Y range for baked vertical AO gradient
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of cleaned) {
    const pos = p.geo.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  const spanY = Math.max(0.001, maxY - minY);

  let writeIdx = 0;
  for (const p of cleaned) {
    const pos = p.geo.getAttribute('position');
    const nrm = p.geo.getAttribute('normal');
    const count = pos.count;
    if (writeIdx + count > cappedVerts) {
      p.geo.dispose();
      continue;
    }

    const w2 = p.secondaryBoneIndex !== undefined ? Math.max(0, Math.min(0.45, p.secondaryWeight ?? 0.25)) : 0;
    const w1 = 1.0 - w2;
    const b2 = p.secondaryBoneIndex ?? 0;

    for (let i = 0; i < count; i++) {
      const o = (writeIdx + i) * 3;
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const nx = nrm.getX(i);
      const ny = nrm.getY(i);
      const nz = nrm.getZ(i);

      positions[o] = x;
      positions[o + 1] = y;
      positions[o + 2] = z;
      normals[o] = nx;
      normals[o + 1] = ny;
      normals[o + 2] = nz;

      // Baked AO: underside darkening + gentle vertical lift (AO ∈ [0.58, 1.04])
      const heightFrac = (y - minY) / spanY;
      const upAO = 0.72 + 0.28 * (ny * 0.5 + 0.5);
      const hAO = 0.78 + 0.22 * Math.sqrt(Math.max(0, heightFrac));
      const ao = p.glow > 0.5 ? 1.0 : Math.min(1.04, Math.max(0.55, upAO * hAO + (p.aoBias ?? 0)));

      colors[o] = Math.min(1, p.color.r * ao);
      colors[o + 1] = Math.min(1, p.color.g * ao);
      colors[o + 2] = Math.min(1, p.color.b * ao);
      glows[writeIdx + i] = p.glow;

      const so = (writeIdx + i) * 4;
      skinIndices[so] = p.boneIndex;
      skinIndices[so + 1] = b2;
      skinIndices[so + 2] = 0;
      skinIndices[so + 3] = 0;
      skinWeights[so] = w1;
      skinWeights[so + 1] = w2;
      skinWeights[so + 2] = 0;
      skinWeights[so + 3] = 0;
    }

    writeIdx += count;
    p.geo.dispose();
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions.subarray(0, writeIdx * 3), 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals.subarray(0, writeIdx * 3), 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors.subarray(0, writeIdx * 3), 3));
  geometry.setAttribute('aGlow', new THREE.BufferAttribute(glows.subarray(0, writeIdx), 1));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices.subarray(0, writeIdx * 4), 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights.subarray(0, writeIdx * 4), 4));
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();

  return {
    geometry,
    triangleCount: Math.floor(writeIdx / 3),
    vertexCount: writeIdx
  };
}

function makeBone(name: string, parent: THREE.Bone | null, x = 0, y = 0, z = 0): THREE.Bone {
  const b = new THREE.Bone();
  b.name = name;
  b.position.set(x, y, z);
  if (parent) parent.add(b);
  return b;
}

function detailForTier(tier: QualityTier): { seg: number; radial: number } {
  if (tier === 'ultra-low') return { seg: 4, radial: 5 };
  if (tier === 'low') return { seg: 6, radial: 6 };
  if (tier === 'medium') return { seg: 8, radial: 8 };
  return { seg: 10, radial: 10 };
}

function addPart(
  parts: PartSpec[],
  geo: THREE.BufferGeometry,
  boneIndex: number,
  color: THREE.Color,
  x: number,
  y: number,
  z: number,
  opts?: { rx?: number; ry?: number; rz?: number; sx?: number; sy?: number; sz?: number; glow?: number; aoBias?: number; sb?: number; sw?: number }
): void {
  if (opts?.sx !== undefined || opts?.sy !== undefined || opts?.sz !== undefined) {
    geo.scale(opts.sx ?? 1, opts.sy ?? 1, opts.sz ?? 1);
  }
  if (opts?.rx) geo.rotateX(opts.rx);
  if (opts?.ry) geo.rotateY(opts.ry);
  if (opts?.rz) geo.rotateZ(opts.rz);
  geo.translate(x, y, z);
  parts.push({
    geo,
    boneIndex,
    secondaryBoneIndex: opts?.sb,
    secondaryWeight: opts?.sw,
    color,
    glow: opts?.glow ?? 0,
    aoBias: opts?.aoBias
  });
}

function buildFoxSprite(
  desc: CharacterDescriptor,
  tier: QualityTier,
  bonesList: THREE.Bone[],
  parts: PartSpec[]
): CharacterBones {
  const budget = CHARACTER_TIER_BUDGETS[tier];
  const { radial } = detailForTier(tier);
  const rand = mulberry32(desc.seed);
  const headS = (desc.proportions?.headScale ?? 1.0) * (0.95 + rand() * 0.1);
  const earS = (desc.proportions?.earScale ?? 1.0) * (0.95 + rand() * 0.12);
  const tailLen = (desc.proportions?.tailLength ?? 1.0) * (0.92 + rand() * 0.15);

  const cPri = new THREE.Color(desc.palette.primary);
  const cSec = new THREE.Color(desc.palette.secondary);
  const cDark = new THREE.Color(desc.palette.dark);
  const cAcc = new THREE.Color(desc.palette.accent);
  const cGlow = new THREE.Color(desc.palette.glow);

  // Skeleton (ultra-low: 8 bones <= 10; low/med/high: 9-11 bones)
  const root = makeBone('root', null, 0, 0, 0);
  const pelvis = makeBone('pelvis', root, 0, 0.34, 0);
  const spine = makeBone('spine', pelvis, 0, 0.14, 0.06);
  const head = makeBone('head', spine, 0, 0.16, 0.18);
  const earL = makeBone('earL', head, -0.14, 0.18, 0.02);
  const earR = makeBone('earR', head, 0.14, 0.18, 0.02);
  bonesList.push(root, pelvis, spine, head, earL, earR);

  const tailSegCount = Math.min(budget.tailSegments, 4);
  const tail: THREE.Bone[] = [];
  let prevTailParent: THREE.Bone = pelvis;
  const segDist = 0.22 * tailLen;
  for (let i = 0; i < tailSegCount; i++) {
    const tb = makeBone(`tail_${i}`, prevTailParent, 0, i === 0 ? 0.04 : 0.06, -segDist);
    tail.push(tb);
    bonesList.push(tb);
    prevTailParent = tb;
  }

  const pelvisIdx = 1, spineIdx = 2, headIdx = 3, earLIdx = 4, earRIdx = 5;

  // Body & chest tuft (strong silhouette!)
  addPart(parts, new THREE.CylinderGeometry(0.16, 0.20, 0.44, radial), pelvisIdx, cPri, 0, 0.34, -0.02, { rx: Math.PI / 2, sy: 1.0, sz: 0.92 });
  addPart(parts, new THREE.OctahedronGeometry(0.18, tier === 'ultra-low' ? 0 : 1), spineIdx, cSec, 0, 0.36, 0.18, { sy: 0.95, sz: 1.05 });

  // Emissive core crystal embedded cleanly in chest (encodes live ML state)
  addPart(parts, new THREE.OctahedronGeometry(0.085, 0), spineIdx, cGlow, 0, 0.37, 0.30, { glow: 1.0 });

  // Four tucked fox legs (baked static/bounce on pelvis for bone savings on ultra-low)
  for (const sx of [-0.12, 0.12]) {
    addPart(parts, new THREE.CylinderGeometry(0.042, 0.032, 0.28, Math.max(4, radial - 1)), spineIdx, cDark, sx, 0.15, 0.15);
    addPart(parts, new THREE.CylinderGeometry(0.048, 0.034, 0.28, Math.max(4, radial - 1)), pelvisIdx, cDark, sx, 0.15, -0.17);
  }

  // Head + pointed snout
  const hY = 0.56;
  const hZ = 0.28;
  addPart(parts, new THREE.DodecahedronGeometry(0.19 * headS, 0), headIdx, cPri, 0, hY, hZ, { sx: 1.05, sy: 0.92, sz: 1.0 });
  addPart(parts, new THREE.ConeGeometry(0.08 * headS, 0.18 * headS, Math.max(4, radial - 1)), headIdx, cSec, 0, hY - 0.03, hZ + 0.20 * headS, { rx: Math.PI / 2 });
  addPart(parts, new THREE.OctahedronGeometry(0.032 * headS, 0), headIdx, cDark, 0, hY - 0.01, hZ + 0.29 * headS); // nose
  // Glowing eyes
  addPart(parts, new THREE.BoxGeometry(0.055 * headS, 0.036 * headS, 0.03), headIdx, cGlow, -0.075 * headS, hY + 0.03, hZ + 0.15 * headS, { glow: 1.0 });
  addPart(parts, new THREE.BoxGeometry(0.055 * headS, 0.036 * headS, 0.03), headIdx, cGlow, 0.075 * headS, hY + 0.03, hZ + 0.15 * headS, { glow: 1.0 });

  // Oversized expressive ears (distinct silhouette at 40 px!)
  const eH = 0.30 * earS;
  addPart(parts, new THREE.ConeGeometry(0.085 * earS, eH, 4), earLIdx, cDark, -0.14 * headS, hY + 0.22 * headS, hZ - 0.02, { rz: 0.26, rx: 0.08 });
  addPart(parts, new THREE.ConeGeometry(0.085 * earS, eH, 4), earRIdx, cDark, 0.14 * headS, hY + 0.22 * headS, hZ - 0.02, { rz: -0.26, rx: 0.08 });
  // Glowing inner ear tips
  addPart(parts, new THREE.ConeGeometry(0.042 * earS, eH * 0.52, 4), earLIdx, cGlow, -0.145 * headS, hY + 0.24 * headS, hZ + 0.035, { rz: 0.26, glow: 0.9 });
  addPart(parts, new THREE.ConeGeometry(0.042 * earS, eH * 0.52, 4), earRIdx, cGlow, 0.145 * headS, hY + 0.24 * headS, hZ + 0.035, { rz: -0.26, glow: 0.9 });

  // Spring tail plume ending in glowing light-ramp tip
  for (let i = 0; i < tailSegCount; i++) {
    const tBoneIdx = 6 + i;
    const isTip = i === tailSegCount - 1;
    const r = isTip ? 0.11 : 0.085 + (1 - i / tailSegCount) * 0.04;
    const tz = -0.24 - i * segDist * 0.9;
    const ty = 0.36 + i * 0.07;
    addPart(
      parts,
      new THREE.OctahedronGeometry(r, isTip ? 0 : (tier === 'ultra-low' ? 0 : 1)),
      tBoneIdx,
      isTip ? cGlow : i === 0 ? cPri : cSec,
      0, ty, tz,
      { sz: 1.35, glow: isTip ? 1.0 : 0.0 }
    );
  }

  // Evolution crown / accessory charm
  if (desc.horns === 'halo_crown') {
    addPart(parts, new THREE.TorusGeometry(0.24, 0.022, 4, Math.max(8, radial + 4)), headIdx, cGlow, 0, hY + 0.34, hZ, { rx: Math.PI / 2, glow: 1.0 });
  } else if (desc.horns === 'crescent') {
    addPart(parts, new THREE.ConeGeometry(0.035, 0.16, 4), headIdx, cAcc, -0.09, hY + 0.28, hZ + 0.05, { rz: 0.45 });
    addPart(parts, new THREE.ConeGeometry(0.035, 0.16, 4), headIdx, cAcc, 0.09, hY + 0.28, hZ + 0.05, { rz: -0.45 });
  }
  if (desc.accessory === 'scarf' || desc.accessory === 'weave_shawl') {
    addPart(parts, new THREE.TorusGeometry(0.18, 0.045, 4, radial), spineIdx, cAcc, 0, 0.46, 0.18, { rx: Math.PI / 2 });
  }

  return { root, pelvis, spine, head, earL, earR, tail };
}

function buildBipedScholar(
  desc: CharacterDescriptor,
  tier: QualityTier,
  bonesList: THREE.Bone[],
  parts: PartSpec[]
): CharacterBones {
  const { radial } = detailForTier(tier);
  const rand = mulberry32(desc.seed);
  const bodyW = (desc.proportions?.bodyWidth ?? 1.0) * (0.96 + rand() * 0.08);
  const bodyH = (desc.proportions?.bodyHeight ?? 1.0) * (0.97 + rand() * 0.06);
  const headS = (desc.proportions?.headScale ?? 1.0);

  const cPri = new THREE.Color(desc.palette.primary);
  const cSec = new THREE.Color(desc.palette.secondary);
  const cDark = new THREE.Color(desc.palette.dark);
  const cAcc = new THREE.Color(desc.palette.accent);
  const cGlow = new THREE.Color(desc.palette.glow);

  // Skeleton (10 bones on ultra-low, 12 on low/medium/high)
  const root = makeBone('root', null, 0, 0, 0);
  const pelvis = makeBone('pelvis', root, 0, 0.85 * bodyH, 0);
  const spine = makeBone('spine', pelvis, 0, 0.35 * bodyH, 0);
  const head = makeBone('head', spine, 0, 0.42 * bodyH, 0);
  const armL = makeBone('armL', spine, -0.32 * bodyW, 0.28 * bodyH, 0);
  const armR = makeBone('armR', spine, 0.32 * bodyW, 0.28 * bodyH, 0);
  const legL = makeBone('legL', pelvis, -0.14 * bodyW, -0.1, 0);
  const legR = makeBone('legR', pelvis, 0.14 * bodyW, -0.1, 0);
  bonesList.push(root, pelvis, spine, head, armL, armR, legL, legR);

  const tail: THREE.Bone[] = [];
  if (desc.accessory === 'scarf' && tier !== 'ultra-low') {
    const sc = makeBone('scarf_0', spine, 0, 0.30 * bodyH, -0.18);
    tail.push(sc);
    bonesList.push(sc);
  }

  const pelvisIdx = 1, spineIdx = 2, headIdx = 3, armLIdx = 4, armRIdx = 5, legLIdx = 6, legRIdx = 7;

  // Stylized cloak/tunic torso
  addPart(parts, new THREE.CylinderGeometry(0.22 * bodyW, 0.36 * bodyW, 0.68 * bodyH, radial), spineIdx, cPri, 0, 1.15 * bodyH, 0);
  // Waist sash
  addPart(parts, new THREE.CylinderGeometry(0.27 * bodyW, 0.29 * bodyW, 0.10, radial), pelvisIdx, cAcc, 0, 0.88 * bodyH, 0);
  // Legs & boots
  addPart(parts, new THREE.CylinderGeometry(0.08, 0.065, 0.72 * bodyH, Math.max(4, radial - 1)), legLIdx, cDark, -0.14 * bodyW, 0.38 * bodyH, 0);
  addPart(parts, new THREE.CylinderGeometry(0.08, 0.065, 0.72 * bodyH, Math.max(4, radial - 1)), legRIdx, cDark, 0.14 * bodyW, 0.38 * bodyH, 0);
  // Arms
  addPart(parts, new THREE.CylinderGeometry(0.07, 0.055, 0.56 * bodyH, Math.max(4, radial - 1)), armLIdx, cSec, -0.31 * bodyW, 1.15 * bodyH, 0, { rz: 0.2 });
  addPart(parts, new THREE.CylinderGeometry(0.07, 0.055, 0.56 * bodyH, Math.max(4, radial - 1)), armRIdx, cSec, 0.31 * bodyW, 1.15 * bodyH, 0, { rz: -0.2 });

  // Head + hood/silhouette
  const hy = 1.66 * bodyH;
  addPart(parts, new THREE.IcosahedronGeometry(0.19 * headS, 0), headIdx, cSec, 0, hy, 0);
  addPart(parts, new THREE.ConeGeometry(0.27 * headS, 0.38 * headS, radial), headIdx, cPri, 0, hy + 0.12 * headS, -0.02, { rx: -0.18 });
  // Glowing visor eyes
  addPart(parts, new THREE.BoxGeometry(0.16 * headS, 0.045 * headS, 0.04), headIdx, cGlow, 0, hy + 0.02, 0.17 * headS, { glow: 1.0 });

  // Distinct archetype accessories (readable at 40 px!)
  if (desc.accessory === 'scroll_pack') {
    addPart(parts, new THREE.BoxGeometry(0.32, 0.38, 0.18), spineIdx, cDark, 0, 1.24 * bodyH, -0.24);
    addPart(parts, new THREE.CylinderGeometry(0.06, 0.06, 0.44, 6), spineIdx, cAcc, 0.08, 1.44 * bodyH, -0.24, { rz: 0.45 });
  } else if (desc.accessory === 'weave_shawl') {
    addPart(parts, new THREE.ConeGeometry(0.42 * bodyW, 0.30, radial), spineIdx, cAcc, 0, 1.40 * bodyH, 0);
    addPart(parts, new THREE.OctahedronGeometry(0.10, 0), armRIdx, cGlow, 0.42 * bodyW, 1.02 * bodyH, 0.18, { glow: 1.0 }); // weaving spindle orb
  } else if (desc.accessory === 'compass_hat') {
    addPart(parts, new THREE.CylinderGeometry(0.42 * headS, 0.42 * headS, 0.04, radial), headIdx, cDark, 0, hy + 0.14 * headS, 0);
    addPart(parts, new THREE.OctahedronGeometry(0.07, 0), headIdx, cGlow, 0, hy + 0.34 * headS, 0, { glow: 1.0 });
  } else if (desc.accessory === 'audit_badge') {
    addPart(parts, new THREE.OctahedronGeometry(0.11, 0), spineIdx, cGlow, 0, 1.28 * bodyH, 0.24, { glow: 1.0 });
    addPart(parts, new THREE.BoxGeometry(0.06, 1.45 * bodyH, 0.06), armLIdx, cDark, -0.44 * bodyW, 0.90 * bodyH, 0.10); // auditor staff
    addPart(parts, new THREE.OctahedronGeometry(0.10, 0), armLIdx, cGlow, -0.44 * bodyW, 1.66 * bodyH, 0.10, { glow: 1.0 });
  } else if (desc.accessory === 'lantern_charm') {
    addPart(parts, new THREE.OctahedronGeometry(0.09, 0), armRIdx, cGlow, 0.38 * bodyW, 0.92 * bodyH, 0.14, { glow: 1.0 });
  } else if (desc.accessory === 'lens_monocle') {
    addPart(parts, new THREE.TorusGeometry(0.07, 0.015, 4, 8), headIdx, cGlow, 0.07, hy + 0.02, 0.20, { glow: 1.0 });
  } else if (desc.accessory === 'scarf') {
    const scIdx = tail.length > 0 ? 8 : spineIdx;
    addPart(parts, new THREE.BoxGeometry(0.14, 0.06, 0.56), scIdx, cAcc, 0, 1.38 * bodyH, -0.28, { rx: 0.28 });
  } else if (desc.accessory === 'ledger_satchel') {
    addPart(parts, new THREE.BoxGeometry(0.24, 0.26, 0.10), pelvisIdx, cDark, 0.28 * bodyW, 0.86 * bodyH, 0.06);
  }

  return { root, pelvis, spine, head, armL, armR, legL, legR, tail };
}

function buildMoth(
  desc: CharacterDescriptor,
  tier: QualityTier,
  bonesList: THREE.Bone[],
  parts: PartSpec[]
): CharacterBones {
  const cPri = new THREE.Color(desc.palette.primary);
  const cGlow = new THREE.Color(desc.palette.glow);
  const root = makeBone('root', null, 0, 0, 0);
  const pelvis = makeBone('pelvis', root, 0, 0, 0);
  const spine = pelvis;
  const head = pelvis;
  const wingL = makeBone('wingL', pelvis, -0.04, 0, 0);
  const wingR = makeBone('wingR', pelvis, 0.04, 0, 0);
  bonesList.push(root, pelvis, wingL, wingR);

  addPart(parts, new THREE.OctahedronGeometry(0.07, 0), 1, cPri, 0, 0, 0, { sz: 1.6 });
  addPart(parts, new THREE.BoxGeometry(0.26, 0.015, 0.18), 2, cGlow, -0.15, 0.02, 0, { glow: 0.9 });
  addPart(parts, new THREE.BoxGeometry(0.26, 0.015, 0.18), 3, cGlow, 0.15, 0.02, 0, { glow: 0.9 });
  void tier;
  return { root, pelvis, spine, head, wingL, wingR, tail: [] };
}

function buildVole(
  desc: CharacterDescriptor,
  tier: QualityTier,
  bonesList: THREE.Bone[],
  parts: PartSpec[]
): CharacterBones {
  const cPri = new THREE.Color(desc.palette.primary);
  const cDark = new THREE.Color(desc.palette.dark);
  const cGlow = new THREE.Color(desc.palette.glow);
  const root = makeBone('root', null, 0, 0, 0);
  const pelvis = makeBone('pelvis', root, 0, 0.14, 0);
  const tail0 = makeBone('tail_0', pelvis, 0, 0.0, -0.18);
  bonesList.push(root, pelvis, tail0);

  addPart(parts, new THREE.OctahedronGeometry(0.15, 0), 1, cPri, 0, 0.14, 0, { sz: 1.35, sy: 0.85 });
  addPart(parts, new THREE.ConeGeometry(0.04, 0.08, 4), 1, cDark, -0.08, 0.25, 0.09);
  addPart(parts, new THREE.ConeGeometry(0.04, 0.08, 4), 1, cDark, 0.08, 0.25, 0.09);
  addPart(parts, new THREE.BoxGeometry(0.04, 0.04, 0.04), 1, cGlow, 0, 0.16, 0.19, { glow: 1.0 });
  addPart(parts, new THREE.BoxGeometry(0.04, 0.04, 0.18), 2, cDark, 0, 0.12, -0.24);
  void tier;
  return { root, pelvis, spine: pelvis, head: pelvis, tail: [tail0] };
}

export class CharacterGenerator {
  public static generate(
    desc: CharacterDescriptor,
    tier: QualityTier,
    sharedMaterial: THREE.Material,
    outlineMaterial?: THREE.Material | null
  ): GeneratedCharacter {
    const budget = CHARACTER_TIER_BUDGETS[tier];
    const bonesList: THREE.Bone[] = [];
    const parts: PartSpec[] = [];

    let bones: CharacterBones;
    const sp: CharacterSpecies = desc.species;
    if (sp === 'fox_sprite') bones = buildFoxSprite(desc, tier, bonesList, parts);
    else if (sp === 'biped_scholar') bones = buildBipedScholar(desc, tier, bonesList, parts);
    else if (sp === 'moth') bones = buildMoth(desc, tier, bonesList, parts);
    else bones = buildVole(desc, tier, bonesList, parts);

    const { geometry, triangleCount, vertexCount } = mergeCharacterParts(parts, budget.maxTris);
    const skeleton = new THREE.Skeleton(bonesList);

    const mesh = new THREE.SkinnedMesh(geometry, sharedMaterial);
    mesh.name = `char_${desc.id}`;
    mesh.add(bones.root);
    mesh.bind(skeleton);
    mesh.castShadow = tier === 'medium' || tier === 'high';
    mesh.receiveShadow = false;
    mesh.frustumCulled = true;

    let outlineMesh: THREE.SkinnedMesh | null = null;
    if (budget.enableOutline && outlineMaterial && sp !== 'moth' && sp !== 'vole') {
      outlineMesh = new THREE.SkinnedMesh(geometry, outlineMaterial);
      outlineMesh.bind(skeleton);
      outlineMesh.scale.setScalar(1.045);
      outlineMesh.castShadow = false;
      outlineMesh.receiveShadow = false;
      mesh.add(outlineMesh);
    }

    const group = new THREE.Group();
    group.name = `char_group_${desc.id}`;
    const s = desc.scale ?? 1.0;
    group.scale.setScalar(s);
    group.add(mesh);

    return {
      descriptor: desc,
      tier,
      group,
      mesh,
      outlineMesh,
      skeleton,
      bones,
      triangleCount,
      boneCount: bonesList.length,
      vertexCount,
      dispose: () => {
        geometry.dispose();
        skeleton.dispose();
      }
    };
  }
}
