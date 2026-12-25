/**
 * Zero-allocation Procedural & Spring-Bone Character Animator.
 * Drives 8 animation states (idle, walk, run, jump, gather, celebrate, flinch, curious)
 * with spring-damped tail/ears/scarves, head look-at, and squash-and-stretch.
 */

import { CharacterAnimState } from './types.js';
import { GeneratedCharacter } from './characterGenerator.js';

export class CharacterAnimator {
  private readonly char: GeneratedCharacter;
  public state: CharacterAnimState = 'idle';
  private t = 0;

  // Scalar spring states (zero heap allocations per frame)
  private tailAngles: Float32Array;
  private tailVels: Float32Array;
  private earPitch = 0;
  private earVel = 0;
  private squash = 1.0;
  private squashVel = 0;
  private lookYaw = 0;

  constructor(char: GeneratedCharacter) {
    this.char = char;
    const n = char.bones.tail.length;
    this.tailAngles = new Float32Array(Math.max(1, n));
    this.tailVels = new Float32Array(Math.max(1, n));
  }

  public setState(state: CharacterAnimState): void {
    if (this.state !== state) {
      this.state = state;
      if (state === 'jump' || state === 'celebrate') this.squashVel += 3.2;
      if (state === 'flinch') this.squashVel -= 4.0;
    }
  }

  public update(dt: number, speed = 0, lookYawTarget = 0, earAlert = 0, pulseScale = 1.0): void {
    const clampedDt = Math.min(0.05, Math.max(0.001, dt));
    this.t += clampedDt;
    const b = this.char.bones;
    const st = this.state;

    // 1. Squash & stretch spring
    const targetSquash =
      st === 'flinch' ? 0.82 : st === 'jump' ? 1.14 : st === 'celebrate' ? 1.0 + Math.abs(Math.sin(this.t * 9)) * 0.14 : 1.0;
    const sForce = (targetSquash - this.squash) * 48 - this.squashVel * 8.5;
    this.squashVel += sForce * clampedDt;
    this.squash += this.squashVel * clampedDt;
    const invSqrt = 1 / Math.sqrt(Math.max(0.5, this.squash));
    const baseS = this.char.descriptor.scale ?? 1.0;
    this.char.group.scale.set(
      baseS * invSqrt * pulseScale,
      baseS * this.squash * pulseScale,
      baseS * invSqrt * pulseScale
    );

    // 2. Pelvis bob / stride
    const freq = st === 'run' ? 12 : st === 'walk' ? 7.5 : st === 'celebrate' ? 9 : 2.2;
    const amp = st === 'run' ? 0.09 : st === 'walk' ? 0.05 : st === 'celebrate' ? 0.16 : 0.025;
    const bob = Math.sin(this.t * freq) * amp;
    const basePelvisY = this.char.descriptor.species === 'fox_sprite' ? 0.34 : this.char.descriptor.species === 'vole' ? 0.14 : 0.85;
    b.pelvis.position.y = basePelvisY + (this.char.descriptor.species === 'moth' ? Math.sin(this.t * 5) * 0.06 : bob);

    // 3. Limbs (bipeds)
    if (b.legL && b.legR) {
      const stride = st === 'run' ? 0.72 : st === 'walk' ? 0.42 : 0;
      const ph = Math.sin(this.t * freq);
      b.legL.rotation.x = ph * stride;
      b.legR.rotation.x = -ph * stride;
    }
    if (b.armL && b.armR) {
      if (st === 'celebrate') {
        b.armL.rotation.x = -2.2 + Math.sin(this.t * 10) * 0.25;
        b.armR.rotation.x = -2.2 - Math.sin(this.t * 10) * 0.25;
      } else if (st === 'gather') {
        b.armL.rotation.x = -0.8 + Math.sin(this.t * 6) * 0.15;
        b.armR.rotation.x = -0.8 - Math.sin(this.t * 6) * 0.15;
      } else {
        const armSwing = st === 'run' ? 0.65 : st === 'walk' ? 0.35 : 0.04;
        const ph = Math.sin(this.t * freq);
        b.armL.rotation.x = -ph * armSwing;
        b.armR.rotation.x = ph * armSwing;
      }
    }

    // 4. Wings (moths)
    if (b.wingL && b.wingR) {
      const flap = Math.sin(this.t * 18) * 0.75;
      b.wingL.rotation.z = flap;
      b.wingR.rotation.z = -flap;
    }

    // 5. Head look-at & curious tilt
    this.lookYaw += (lookYawTarget - this.lookYaw) * Math.min(1, clampedDt * 6);
    b.head.rotation.y = this.lookYaw;
    b.head.rotation.z = st === 'curious' ? 0.28 + Math.sin(this.t * 2.5) * 0.05 : st === 'flinch' ? -0.18 : 0;
    b.head.rotation.x = st === 'flinch' ? -0.22 : st === 'gather' ? 0.25 : Math.sin(this.t * 1.9) * 0.03;

    // 6. Ear alert spring (for Gradient fox sprite)
    if (b.earL && b.earR) {
      const targetEar = earAlert > 0 ? 0.35 * earAlert : st === 'flinch' ? -0.55 : st === 'curious' ? 0.22 : Math.sin(this.t * 2.4) * 0.04;
      const eForce = (targetEar - this.earPitch) * 32 - this.earVel * 6.5;
      this.earVel += eForce * clampedDt;
      this.earPitch += this.earVel * clampedDt;
      b.earL.rotation.x = this.earPitch;
      b.earR.rotation.x = this.earPitch;
      b.earL.rotation.z = earAlert > 0.5 ? 0.12 : 0;
      b.earR.rotation.z = earAlert > 0.5 ? -0.12 : 0;
    }

    // 7. Spring tail / scarf chain
    const swayBase = st === 'celebrate' ? 0.55 : st === 'run' ? 0.35 : 0.16;
    const swayFreq = st === 'celebrate' ? 11 : st === 'run' ? 9 : 2.8 + Math.min(3, speed * 0.3);
    for (let i = 0; i < b.tail.length; i++) {
      const target = Math.sin(this.t * swayFreq - i * 0.7) * (swayBase * (1 + i * 0.25));
      const f = (target - this.tailAngles[i]) * 26 - this.tailVels[i] * 5.2;
      this.tailVels[i] += f * clampedDt;
      this.tailAngles[i] += this.tailVels[i] * clampedDt;
      b.tail[i].rotation.y = this.tailAngles[i];
      b.tail[i].rotation.x = 0.12 + i * 0.06;
    }
  }
}
