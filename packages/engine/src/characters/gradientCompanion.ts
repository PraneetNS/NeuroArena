/**
 * Companion Creature "Gradient" (easily renamed via COMPANION_NAME constant).
 * Glowing fox-like gradient sprite with large expressive ears, spring tail ending
 * in a light-ramp tip, and emissive core encoding live ML state via `CompanionEvent`.
 *
 * Completely decoupled from WebGPU and CPU trainers — consumes events only.
 */

import * as THREE from 'three/webgpu';
import { QualityTier } from '../capability/qualityTiers.js';
import { ML_COLOR_LANGUAGE } from '../art/palettes.js';
import {
  AccessoryStyle,
  CompanionEvent,
  CompanionEvolutionStage,
  CompanionMoodState,
  CompanionStateSnapshot,
  CharacterDescriptor
} from './types.js';
import { CharacterGenerator, GeneratedCharacter } from './characterGenerator.js';
import { CharacterAnimator } from './characterAnimator.js';

export const COMPANION_NAME = 'Gradient';

const EVOLUTION_SCALE: Record<CompanionEvolutionStage, number> = {
  pebble: 0.78,
  scout: 1.0,
  elder_s: 1.24
};

const EVOLUTION_HORNS: Record<CompanionEvolutionStage, CharacterDescriptor['horns']> = {
  pebble: 'none',
  scout: 'crescent',
  elder_s: 'halo_crown'
};

export interface MoodVisualSpec {
  glowHex: string;
  pulseRateHz: number;
  haloSpinSpeed: number;
  earAlert: number;
  puffScale: number;
  animState: 'idle' | 'walk' | 'run' | 'jump' | 'gather' | 'celebrate' | 'flinch' | 'curious';
}

export const COMPANION_MOOD_VISUALS: Record<CompanionMoodState, MoodVisualSpec> = {
  idle: {
    glowHex: ML_COLOR_LANGUAGE.data.hex,
    pulseRateHz: 0.8,
    haloSpinSpeed: 0.4,
    earAlert: 0.0,
    puffScale: 1.0,
    animState: 'idle'
  },
  curious: {
    glowHex: ML_COLOR_LANGUAGE.data.hex,
    pulseRateHz: 1.6,
    haloSpinSpeed: 1.0,
    earAlert: 0.45,
    puffScale: 1.0,
    animState: 'curious'
  },
  eating: {
    glowHex: ML_COLOR_LANGUAGE.data.hex,
    pulseRateHz: 4.0,
    haloSpinSpeed: 3.2,
    earAlert: 0.6,
    puffScale: 1.08,
    animState: 'gather'
  },
  training: {
    glowHex: ML_COLOR_LANGUAGE.attention.hex,
    pulseRateHz: 2.4,
    haloSpinSpeed: 3.6,
    earAlert: 0.35,
    puffScale: 1.02,
    animState: 'walk'
  },
  loss_dropping: {
    glowHex: ML_COLOR_LANGUAGE.validated.hex,
    pulseRateHz: 2.6,
    haloSpinSpeed: 2.8,
    earAlert: 0.5,
    puffScale: 1.04,
    animState: 'jump'
  },
  loss_spike: {
    glowHex: ML_COLOR_LANGUAGE.loss.hex,
    pulseRateHz: 6.5,
    haloSpinSpeed: 1.4,
    earAlert: -0.6,
    puffScale: 0.94,
    animState: 'flinch'
  },
  overfitting: {
    glowHex: ML_COLOR_LANGUAGE.loss.hex,
    pulseRateHz: 1.1,
    haloSpinSpeed: 0.6,
    earAlert: -0.2,
    puffScale: 1.18,
    animState: 'curious'
  },
  leakage: {
    glowHex: ML_COLOR_LANGUAGE.leakage.hex,
    pulseRateHz: 7.5,
    haloSpinSpeed: 4.8,
    earAlert: 1.0,
    puffScale: 1.08,
    animState: 'flinch'
  },
  converged: {
    glowHex: ML_COLOR_LANGUAGE.checkpoint.hex,
    pulseRateHz: 2.0,
    haloSpinSpeed: 2.2,
    earAlert: 0.75,
    puffScale: 1.06,
    animState: 'celebrate'
  }
};

export function createGradientDescriptor(
  evolution: CompanionEvolutionStage = 'scout',
  cosmetic: AccessoryStyle = 'none',
  glowHex: string = ML_COLOR_LANGUAGE.data.hex
): CharacterDescriptor {
  return {
    id: `gradient_${evolution}`,
    name: COMPANION_NAME,
    seed: 1337,
    species: 'fox_sprite',
    scale: EVOLUTION_SCALE[evolution],
    proportions: { headScale: 1.08, earScale: 1.18, tailLength: evolution === 'pebble' ? 0.85 : 1.12 },
    ears: 'tall_fox',
    tail: 'plume',
    horns: EVOLUTION_HORNS[evolution],
    accessory: cosmetic,
    palette: {
      primary: '#EEF2F7',
      secondary: '#B8C6DB',
      dark: '#1F2937',
      accent: ML_COLOR_LANGUAGE.attention.hex,
      glow: glowHex
    }
  };
}

export class GradientCompanion {
  public readonly group = new THREE.Group();
  public state: CompanionStateSnapshot;
  public generated: GeneratedCharacter;
  private animator: CharacterAnimator;
  private haloMesh: THREE.Mesh;
  private haloMat: THREE.MeshBasicMaterial;
  private burstTimer = 0;
  private elapsed = 0;
  private readonly sharedMaterial: THREE.Material;
  private readonly outlineMaterial: THREE.Material | null;
  private tier: QualityTier;
  private onAudioCue?: (cue: 'happy' | 'alert' | 'eat' | 'celebrate') => void;

  // Scratch vectors (zero per-frame alloc)
  private readonly scratchTarget = new THREE.Vector3();
  private readonly scratchColor = new THREE.Color();

  constructor(
    tier: QualityTier,
    sharedMaterial: THREE.Material,
    outlineMaterial?: THREE.Material | null,
    onAudioCue?: (cue: 'happy' | 'alert' | 'eat' | 'celebrate') => void
  ) {
    this.tier = tier;
    this.sharedMaterial = sharedMaterial;
    this.outlineMaterial = outlineMaterial ?? null;
    this.onAudioCue = onAudioCue;

    this.state = {
      name: COMPANION_NAME,
      mood: 'idle',
      evolution: 'pebble',
      cosmetic: 'none',
      glowHex: ML_COLOR_LANGUAGE.data.hex,
      pulseRateHz: 0.8,
      haloSpinSpeed: 0.4,
      earAlert: 0,
      puffScale: 1,
      stepsPerSec: 0,
      lastEventAt: 0
    };

    const desc = createGradientDescriptor('pebble', 'none', this.state.glowHex);
    this.generated = CharacterGenerator.generate(desc, tier, sharedMaterial, outlineMaterial);
    this.animator = new CharacterAnimator(this.generated);
    this.group.add(this.generated.group);

    // Orrery-style training halo ring (single cheap mesh; hidden on ultra-low except during training/converged)
    const haloGeo = new THREE.TorusGeometry(0.55, 0.025, 4, tier === 'ultra-low' ? 12 : 24);
    this.haloMat = new THREE.MeshBasicMaterial({
      color: ML_COLOR_LANGUAGE.data.hexNum,
      transparent: true,
      opacity: 0.8
    });
    this.haloMesh = new THREE.Mesh(haloGeo, this.haloMat);
    this.haloMesh.rotation.x = Math.PI / 2;
    this.haloMesh.position.y = 0.62;
    this.haloMesh.visible = tier !== 'ultra-low';
    this.group.add(this.haloMesh);
  }

  public emit(event: CompanionEvent): void {
    this.state.lastEventAt = performance.now();
    switch (event.type) {
      case 'idle':
        this.applyMood('idle');
        break;
      case 'near_shard':
        this.applyMood('curious');
        break;
      case 'shard_harvested':
        this.applyMood('eating');
        this.burstTimer = 1.2;
        this.onAudioCue?.('eat');
        break;
      case 'training_tick':
        this.state.stepsPerSec = event.stepsPerSec;
        this.applyMood('training');
        break;
      case 'loss_drop':
        this.applyMood('loss_dropping');
        this.burstTimer = 1.0;
        this.onAudioCue?.('happy');
        break;
      case 'loss_spike':
        this.applyMood('loss_spike');
        this.burstTimer = 1.5;
        this.onAudioCue?.('alert');
        break;
      case 'overfitting':
        this.applyMood('overfitting');
        break;
      case 'leakage_detected':
        this.applyMood('leakage');
        this.onAudioCue?.('alert');
        break;
      case 'checkpoint_saved':
        this.applyMood('converged');
        this.burstTimer = 2.4;
        this.onAudioCue?.('celebrate');
        break;
      case 'evolve':
        if (event.stage !== this.state.evolution) {
          this.state.evolution = event.stage;
          this.rebuildMesh();
        }
        break;
      case 'cosmetic':
        if (event.accessory !== this.state.cosmetic) {
          this.state.cosmetic = event.accessory;
          this.rebuildMesh();
        }
        break;
    }
  }

  private applyMood(mood: CompanionMoodState): void {
    const spec = COMPANION_MOOD_VISUALS[mood];
    this.state.mood = mood;
    this.state.glowHex = spec.glowHex;
    this.state.pulseRateHz = mood === 'training' ? Math.max(1.2, Math.min(8, this.state.stepsPerSec * 0.12)) : spec.pulseRateHz;
    this.state.haloSpinSpeed = mood === 'training' ? Math.max(1.0, Math.min(8, this.state.stepsPerSec * 0.18)) : spec.haloSpinSpeed;
    this.state.earAlert = spec.earAlert;
    this.state.puffScale = spec.puffScale;
    this.animator.setState(spec.animState);
  }

  private rebuildMesh(): void {
    this.group.remove(this.generated.group);
    this.generated.dispose();
    const desc = createGradientDescriptor(this.state.evolution, this.state.cosmetic, this.state.glowHex);
    this.generated = CharacterGenerator.generate(desc, this.tier, this.sharedMaterial, this.outlineMaterial);
    this.animator = new CharacterAnimator(this.generated);
    this.animator.setState(COMPANION_MOOD_VISUALS[this.state.mood].animState);
    this.group.add(this.generated.group);
  }

  public update(dt: number, playerPos: THREE.Vector3, groundYFn?: (x: number, z: number) => number): void {
    const clampedDt = Math.min(0.05, Math.max(0.001, dt));
    this.elapsed += clampedDt;

    if (this.burstTimer > 0) {
      this.burstTimer -= clampedDt;
      if (this.burstTimer <= 0 && (this.state.mood === 'eating' || this.state.mood === 'loss_dropping' || this.state.mood === 'loss_spike')) {
        this.applyMood(this.state.stepsPerSec > 0 ? 'training' : 'idle');
      }
    }

    // Follow player slightly to the right-rear shoulder
    const tx = playerPos.x + 1.65;
    const tz = playerPos.z + 1.15;
    const ty = groundYFn ? groundYFn(tx, tz) : playerPos.y;
    this.scratchTarget.set(tx, ty, tz);

    const dx = this.scratchTarget.x - this.group.position.x;
    const dz = this.scratchTarget.z - this.group.position.z;
    const dist = Math.hypot(dx, dz);
    const lerpF = Math.min(1, clampedDt * (dist > 6 ? 6.5 : 3.2));
    this.group.position.x += dx * lerpF;
    this.group.position.z += dz * lerpF;
    this.group.position.y += (this.scratchTarget.y - this.group.position.y) * Math.min(1, clampedDt * 8);

    if (dist > 0.12) {
      this.group.rotation.y = Math.atan2(dx, dz);
    }

    const pulse = 1.0 + Math.sin(this.elapsed * Math.PI * 2 * this.state.pulseRateHz) * 0.04;
    this.animator.update(clampedDt, dist, 0, this.state.earAlert, this.state.puffScale * pulse);

    // Orrery-style halo update (ultra-low shows halo ONLY during active training / converged)
    const showHalo = this.tier !== 'ultra-low' || this.state.mood === 'training' || this.state.mood === 'converged';
    this.haloMesh.visible = showHalo;
    if (showHalo) {
      this.haloMesh.rotation.z += this.state.haloSpinSpeed * clampedDt;
      this.haloMesh.position.y = 0.62 * EVOLUTION_SCALE[this.state.evolution] + Math.sin(this.elapsed * 2.5) * 0.04;
      this.scratchColor.set(this.state.glowHex);
      this.haloMat.color.copy(this.scratchColor);
      this.haloMat.opacity = 0.45 + 0.45 * (0.5 + 0.5 * Math.sin(this.elapsed * this.state.pulseRateHz * 6.28318));
    }
  }

  public dispose(): void {
    this.generated.dispose();
    this.haloMesh.geometry.dispose();
    this.haloMat.dispose();
  }
}
