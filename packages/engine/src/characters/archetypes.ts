/**
 * NPC Archetypes, Ambient Wildlife, Player Palette/Accessory Customizer Model,
 * and `WorldCharacterManager` (single shared material per tier, hard animated caps,
 * distance LOD culling, zero per-frame allocations).
 */

import * as THREE from 'three/webgpu';
import { QualityTier } from '../capability/qualityTiers.js';
import {
  BIOME_PALETTES,
  ML_COLOR_LANGUAGE,
  createCharacterOutlineMaterial,
  createLuminousCharacterMaterial
} from '../art/palettes.js';
import {
  CHARACTER_TIER_BUDGETS,
  CharacterAnimState,
  CharacterDescriptor,
  CharacterPalette,
  PlayerAccessoryId,
  PlayerPaletteId
} from './types.js';
import { CharacterGenerator, GeneratedCharacter } from './characterGenerator.js';
import { CharacterAnimator } from './characterAnimator.js';
import { GradientCompanion } from './gradientCompanion.js';

export type NpcArchetypeId = 'archivist' | 'weaver' | 'cartographer' | 'auditor';

export interface NpcPlacement {
  archetype: NpcArchetypeId;
  descriptor: CharacterDescriptor;
  homePos: [number, number, number];
  idleAnim: CharacterAnimState;
  lumenDialogueKey: string;
}

/**
 * Four distinct NPC archetypes placed at their narrative homes.
 * Uses existing Lumen dialogue keys (zero new dialogue scripts needed).
 */
export const NPC_ARCHETYPES: NpcPlacement[] = [
  {
    archetype: 'archivist',
    descriptor: {
      id: 'npc_archivist',
      name: 'The Archivist',
      seed: 201,
      species: 'biped_scholar',
      scale: 1.0,
      proportions: { headScale: 1.0, bodyWidth: 1.05, bodyHeight: 1.0 },
      accessory: 'scroll_pack',
      palette: {
        primary: '#3B4256',
        secondary: '#CBD5E1',
        dark: '#1E2430',
        accent: BIOME_PALETTES.weathered_archive.accent,
        glow: ML_COLOR_LANGUAGE.data.hex
      }
    },
    homePos: [-6, 0, 12],
    idleAnim: 'curious',
    lumenDialogueKey: 'discard_bad_page'
  },
  {
    archetype: 'weaver',
    descriptor: {
      id: 'npc_weaver',
      name: 'The Weaver',
      seed: 202,
      species: 'biped_scholar',
      scale: 0.98,
      proportions: { headScale: 1.04, bodyWidth: 0.96, bodyHeight: 1.02 },
      accessory: 'weave_shawl',
      palette: {
        primary: '#2F4842',
        secondary: '#B7CEC5',
        dark: '#182624',
        accent: BIOME_PALETTES.the_fen.accent,
        glow: ML_COLOR_LANGUAGE.attention.hex
      }
    },
    homePos: [38, 0, 32],
    idleAnim: 'gather',
    lumenDialogueKey: 'loom_bigram_beaten'
  },
  {
    archetype: 'cartographer',
    descriptor: {
      id: 'npc_cartographer',
      name: 'The Cartographer',
      seed: 203,
      species: 'biped_scholar',
      scale: 1.02,
      proportions: { headScale: 0.98, bodyWidth: 1.0, bodyHeight: 1.06 },
      accessory: 'compass_hat',
      palette: {
        primary: '#2C5E6F',
        secondary: '#E6DEC8',
        dark: '#18323D',
        accent: BIOME_PALETTES.billboard_flats.accent,
        glow: ML_COLOR_LANGUAGE.validated.hex
      }
    },
    homePos: [176, 0, -118],
    idleAnim: 'idle',
    lumenDialogueKey: 'arrival'
  },
  {
    archetype: 'auditor',
    descriptor: {
      id: 'npc_auditor',
      name: 'The Auditor',
      seed: 204,
      species: 'biped_scholar',
      scale: 1.05,
      proportions: { headScale: 0.96, bodyWidth: 1.08, bodyHeight: 1.04 },
      accessory: 'audit_badge',
      palette: {
        primary: '#2F2638',
        secondary: '#C9B8D4',
        dark: '#17111C',
        accent: ML_COLOR_LANGUAGE.leakage.hex,
        glow: ML_COLOR_LANGUAGE.leakage.hex
      }
    },
    homePos: [6, 0, -56],
    idleAnim: 'curious',
    lumenDialogueKey: 'workbench_train_scout'
  }
];

/**
 * Two cheap instanced ambient wildlife descriptors (glow-moths, token-voles).
 */
export const WILDLIFE_DESCRIPTORS: Record<'moth' | 'vole', CharacterDescriptor> = {
  moth: {
    id: 'wildlife_glow_moth',
    name: 'Glow-Moth',
    seed: 901,
    species: 'moth',
    scale: 1.0,
    palette: {
      primary: '#2C3545',
      secondary: '#4FB3A9',
      dark: '#151A21',
      accent: ML_COLOR_LANGUAGE.data.hex,
      glow: ML_COLOR_LANGUAGE.checkpoint.hex
    }
  },
  vole: {
    id: 'wildlife_token_vole',
    name: 'Token-Vole',
    seed: 902,
    species: 'vole',
    scale: 1.0,
    palette: {
      primary: '#7D6A54',
      secondary: '#BCA88C',
      dark: '#3D3226',
      accent: ML_COLOR_LANGUAGE.data.hex,
      glow: ML_COLOR_LANGUAGE.data.hex
    }
  }
};

export const WILDLIFE_CAP_BY_TIER: Record<QualityTier, { moths: number; voles: number }> = {
  'ultra-low': { moths: 6, voles: 6 },   // Total = 12 <= 12 hard cap
  low: { moths: 10, voles: 8 },
  medium: { moths: 16, voles: 12 },
  high: { moths: 24, voles: 16 }
};

/**
 * Player customizer data model: 6 palettes & 8 accessories with unlock hooks.
 * (No customizer UI yet — exposed via debug selector & typed registry.)
 */
export const PLAYER_PALETTES: Record<PlayerPaletteId, { id: PlayerPaletteId; label: string; palette: CharacterPalette; unlockHint: string }> = {
  scholar_teal: {
    id: 'scholar_teal',
    label: 'Scholar Teal',
    unlockHint: 'Default',
    palette: { primary: '#2F4858', secondary: '#DDE6ED', dark: '#18222C', accent: '#4FB3A9', glow: ML_COLOR_LANGUAGE.data.hex }
  },
  ridge_amber: {
    id: 'ridge_amber',
    label: 'Ridge Amber',
    unlockHint: 'Reach Ridge Sunrise',
    palette: { primary: '#5C3A21', secondary: '#EED6B5', dark: '#2A190E', accent: '#E8A33D', glow: ML_COLOR_LANGUAGE.loss.hex }
  },
  hollow_violet: {
    id: 'hollow_violet',
    label: 'Hollow Violet',
    unlockHint: 'Unlock Attention Codex',
    palette: { primary: '#312A54', secondary: '#D5CFEA', dark: '#1A1530', accent: '#A78BFA', glow: ML_COLOR_LANGUAGE.attention.hex }
  },
  fen_sage: {
    id: 'fen_sage',
    label: 'Fen Sage',
    unlockHint: 'Beat KN Bigram Gate',
    palette: { primary: '#2D4A3E', secondary: '#CFE0D5', dark: '#16261F', accent: '#6BBF7A', glow: ML_COLOR_LANGUAGE.validated.hex }
  },
  shore_coral: {
    id: 'shore_coral',
    label: 'Shore Coral',
    unlockHint: 'Complete Leak Quest',
    palette: { primary: '#4A243B', secondary: '#ECCAD8', dark: '#24101D', accent: '#E11D74', glow: ML_COLOR_LANGUAGE.leakage.hex }
  },
  verdict_gold: {
    id: 'verdict_gold',
    label: 'Verdict Gold',
    unlockHint: 'Claim a Sealed Verdict',
    palette: { primary: '#3E3828', secondary: '#F5E8C8', dark: '#1F1B12', accent: '#FFF0C2', glow: ML_COLOR_LANGUAGE.checkpoint.hex }
  }
};

export const PLAYER_ACCESSORIES: Record<PlayerAccessoryId, { id: PlayerAccessoryId; label: string; codexUnlock?: string }> = {
  none: { id: 'none', label: 'None' },
  scarf: { id: 'scarf', label: 'Verlet Scarf' },
  scroll_pack: { id: 'scroll_pack', label: 'Scroll Pack', codexUnlock: 'dataset' },
  lantern_charm: { id: 'lantern_charm', label: 'Lantern Charm', codexUnlock: 'loss' },
  lens_monocle: { id: 'lens_monocle', label: 'Inspector Monocle', codexUnlock: 'token' },
  weave_shawl: { id: 'weave_shawl', label: 'Weaver Shawl', codexUnlock: 'ngram' },
  compass_hat: { id: 'compass_hat', label: 'Cartographer Hat', codexUnlock: 'validation_split' },
  audit_badge: { id: 'audit_badge', label: 'Auditor Badge', codexUnlock: 'train_val_leakage' }
};

export class WorldCharacterManager {
  public readonly group = new THREE.Group();
  public companion: GradientCompanion;
  public npcs: Array<{ placement: NpcPlacement; char: GeneratedCharacter; animator: CharacterAnimator }> = [];
  public mothMesh: THREE.InstancedMesh;
  public voleMesh: THREE.InstancedMesh;
  public sharedMaterial: THREE.MeshBasicNodeMaterial;
  public outlineMaterial: THREE.MeshBasicMaterial | null = null;
  public lastUpdateMs = 0;

  private tier: QualityTier;
  private readonly mothCenters: Float32Array;
  private readonly voleCenters: Float32Array;
  private readonly dummy = new THREE.Object3D();
  private t = 0;

  constructor(tier: QualityTier, groundYFn?: (x: number, z: number) => number, onAudioCue?: (cue: 'happy' | 'alert' | 'eat' | 'celebrate') => void) {
    this.tier = tier;
    const matBundle = createLuminousCharacterMaterial(tier);
    this.sharedMaterial = matBundle.material;
    this.outlineMaterial = tier === 'high' ? createCharacterOutlineMaterial() : null;

    // 1. Companion "Gradient"
    this.companion = new GradientCompanion(tier, this.sharedMaterial, this.outlineMaterial, onAudioCue);
    this.group.add(this.companion.group);

    // 2. Four NPC archetypes (same kit, same shared material -> batches cleanly!)
    for (const placement of NPC_ARCHETYPES) {
      const char = CharacterGenerator.generate(placement.descriptor, tier, this.sharedMaterial, this.outlineMaterial);
      const [hx, , hz] = placement.homePos;
      const hy = groundYFn ? groundYFn(hx, hz) : 15;
      char.group.position.set(hx, hy, hz);
      const animator = new CharacterAnimator(char);
      animator.setState(placement.idleAnim);
      this.group.add(char.group);
      this.npcs.push({ placement, char, animator });
    }

    // 3. Instanced ambient wildlife (ONLY 2 draw calls total for ALL moths + voles!)
    const caps = WILDLIFE_CAP_BY_TIER[tier];
    const mothProto = CharacterGenerator.generate(WILDLIFE_DESCRIPTORS.moth, tier, this.sharedMaterial, null);
    this.mothMesh = new THREE.InstancedMesh(mothProto.mesh.geometry.clone(), this.sharedMaterial, Math.max(1, WILDLIFE_CAP_BY_TIER.high.moths));
    this.mothMesh.count = caps.moths;
    this.mothMesh.frustumCulled = false;
    mothProto.dispose();
    this.group.add(this.mothMesh);

    const voleProto = CharacterGenerator.generate(WILDLIFE_DESCRIPTORS.vole, tier, this.sharedMaterial, null);
    this.voleMesh = new THREE.InstancedMesh(voleProto.mesh.geometry.clone(), this.sharedMaterial, Math.max(1, WILDLIFE_CAP_BY_TIER.high.voles));
    this.voleMesh.count = caps.voles;
    this.voleMesh.frustumCulled = false;
    voleProto.dispose();
    this.group.add(this.voleMesh);

    // Deterministic anchors clustered near spawn & photo spots
    const maxM = WILDLIFE_CAP_BY_TIER.high.moths;
    const maxV = WILDLIFE_CAP_BY_TIER.high.voles;
    this.mothCenters = new Float32Array(maxM * 3);
    this.voleCenters = new Float32Array(maxV * 3);
    const anchors: Array<[number, number]> = [
      [0, 10], [42, 35], [-4, 8], [-78, 110], [8, -60], [180, -120]
    ];
    for (let i = 0; i < maxM; i++) {
      const a = anchors[i % anchors.length];
      const ang = (i * 2.399) % (Math.PI * 2);
      const r = 4 + (i % 5) * 2.5;
      const x = a[0] + Math.cos(ang) * r;
      const z = a[1] + Math.sin(ang) * r;
      const y = (groundYFn ? groundYFn(x, z) : 20) + 1.8 + (i % 3) * 0.6;
      this.mothCenters[i * 3] = x;
      this.mothCenters[i * 3 + 1] = y;
      this.mothCenters[i * 3 + 2] = z;
    }
    for (let i = 0; i < maxV; i++) {
      const a = anchors[i % anchors.length];
      const ang = (i * 1.618 + 0.5) % (Math.PI * 2);
      const r = 5 + (i % 4) * 3.0;
      const x = a[0] + Math.cos(ang) * r;
      const z = a[1] + Math.sin(ang) * r;
      const y = groundYFn ? groundYFn(x, z) : 20;
      this.voleCenters[i * 3] = x;
      this.voleCenters[i * 3 + 1] = y;
      this.voleCenters[i * 3 + 2] = z;
    }
  }

  public setQualityTier(tier: QualityTier): void {
    this.tier = tier;
    const caps = WILDLIFE_CAP_BY_TIER[tier];
    this.mothMesh.count = caps.moths;
    this.voleMesh.count = caps.voles;
    const showOutline = tier === 'high';
    if (this.companion.generated.outlineMesh) this.companion.generated.outlineMesh.visible = showOutline;
    for (const n of this.npcs) {
      if (n.char.outlineMesh) n.char.outlineMesh.visible = showOutline;
    }
  }

  public update(
    dt: number,
    playerPos: THREE.Vector3,
    cameraPos: THREE.Vector3,
    groundYFn?: (x: number, z: number) => number
  ): void {
    const t0 = performance.now();
    this.t += dt;
    const budget = CHARACTER_TIER_BUDGETS[this.tier];
    const animDistSq = budget.lodStopAnimDist * budget.lodStopAnimDist;
    const cullDistSq = budget.lodCullDist * budget.lodCullDist;

    // 1. Companion always animated (1 slot)
    this.companion.update(dt, playerPos, groundYFn);
    let animatedCount = 1;

    // 2. NPCs with distance culling + hard animated-character cap
    for (let i = 0; i < this.npcs.length; i++) {
      const npc = this.npcs[i];
      const dx = npc.char.group.position.x - cameraPos.x;
      const dz = npc.char.group.position.z - cameraPos.z;
      const dSq = dx * dx + dz * dz;
      const visible = dSq <= cullDistSq;
      npc.char.group.visible = visible;
      if (visible && dSq <= animDistSq && animatedCount < budget.maxAnimatedInView) {
        const pdx = playerPos.x - npc.char.group.position.x;
        const pdz = playerPos.z - npc.char.group.position.z;
        const lookYaw = Math.atan2(pdx, pdz) - npc.char.group.rotation.y;
        npc.animator.update(dt, 0, Math.max(-0.8, Math.min(0.8, lookYaw)), 0, 1);
        animatedCount++;
      }
    }

    // 3. Instanced ambient wildlife (zero per-frame alloc)
    const mCount = this.mothMesh.count;
    for (let i = 0; i < mCount; i++) {
      const cx = this.mothCenters[i * 3];
      const cy = this.mothCenters[i * 3 + 1];
      const cz = this.mothCenters[i * 3 + 2];
      const ang = this.t * (0.9 + (i % 3) * 0.2) + i;
      this.dummy.position.set(cx + Math.cos(ang) * 1.8, cy + Math.sin(ang * 2.1) * 0.45, cz + Math.sin(ang) * 1.8);
      this.dummy.rotation.set(0, -ang, Math.sin(this.t * 14 + i) * 0.35);
      this.dummy.scale.setScalar(1.0);
      this.dummy.updateMatrix();
      this.mothMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.mothMesh.instanceMatrix.needsUpdate = true;

    const vCount = this.voleMesh.count;
    for (let i = 0; i < vCount; i++) {
      const cx = this.voleCenters[i * 3];
      const cy = this.voleCenters[i * 3 + 1];
      const cz = this.voleCenters[i * 3 + 2];
      const hop = Math.max(0, Math.sin(this.t * 2.2 + i * 1.7));
      // Burrow down gently every other cycle
      const burrow = hop > 0.15 ? 0 : -0.14;
      this.dummy.position.set(cx + Math.sin(this.t * 0.4 + i) * 0.8, cy + burrow + hop * 0.08, cz + Math.cos(this.t * 0.4 + i) * 0.8);
      this.dummy.rotation.set(0, this.t * 0.4 + i, 0);
      this.dummy.scale.setScalar(1.0);
      this.dummy.updateMatrix();
      this.voleMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.voleMesh.instanceMatrix.needsUpdate = true;

    this.lastUpdateMs = performance.now() - t0;
  }

  public getStats(): {
    npcCount: number;
    wildlifeCount: number;
    totalTris: number;
    maxBones: number;
    addedDrawCalls: number;
    updateMs: number;
  } {
    let tris = this.companion.generated.triangleCount;
    let maxBones = this.companion.generated.boneCount;
    for (const n of this.npcs) {
      tris += n.char.triangleCount;
      if (n.char.boneCount > maxBones) maxBones = n.char.boneCount;
    }
    const wildlifeCount = this.mothMesh.count + this.voleMesh.count;
    const mothTris = Math.floor((this.mothMesh.geometry.getAttribute('position')?.count ?? 0) / 3);
    const voleTris = Math.floor((this.voleMesh.geometry.getAttribute('position')?.count ?? 0) / 3);
    tris += mothTris * this.mothMesh.count + voleTris * this.voleMesh.count;
    const outlineDC = this.outlineMaterial && this.tier === 'high' ? 1 + this.npcs.length : 0;
    const haloDC = this.tier === 'ultra-low' && this.companion.state.mood !== 'training' && this.companion.state.mood !== 'converged' ? 0 : 1;
    const addedDrawCalls = 1 /* companion */ + haloDC + this.npcs.filter(n => n.char.group.visible).length + 2 /* wildlife instanced */ + outlineDC;
    return {
      npcCount: this.npcs.length,
      wildlifeCount,
      totalTris: tris,
      maxBones,
      addedDrawCalls,
      updateMs: this.lastUpdateMs
    };
  }

  public dispose(): void {
    this.companion.dispose();
    for (const n of this.npcs) n.char.dispose();
    this.mothMesh.geometry.dispose();
    this.voleMesh.geometry.dispose();
    this.sharedMaterial.dispose();
    this.outlineMaterial?.dispose();
  }
}
