/**
 * Subtle camera shake. Events add trauma, which drains away; the shake grows with its square.
 *
 * Each frame: world.updateCamera(player); shake.apply(world.camera, dt); render; shake.undo(world.camera).
 * `undo` puts back exactly what `apply` found, so nothing accumulates, whether or not the follow camera ran.
 */
import * as THREE from 'three/webgpu';

const DRAIN = 1.5; // trauma per second
const SHIFT = 0.16; // metres at full trauma
const ROLL = 0.012; // radians at full trauma

/** Smooth noise in -1..1: sines whose periods never line up. */
export const shakeNoise = (t: number, seed: number): number =>
  Math.sin(t * 31 + seed * 12.9) * 0.55 + Math.sin(t * 47.3 + seed * 78.2) * 0.3 + Math.sin(t * 19.7 + seed * 37.7) * 0.15;

export class ScreenShake {
  /** Reduced motion: no shake at all. */
  public calm = false;
  private trauma = 0;
  private time = 0;
  private applied = false;
  private readonly position = new THREE.Vector3();
  private readonly quaternion = new THREE.Quaternion();

  /** 0.2 is a nudge, 0.5 a finished training run, 1 the most there is. */
  public add(trauma: number): void {
    if (!this.calm && trauma > 0) this.trauma = Math.min(1, this.trauma + trauma);
  }

  public apply(camera: THREE.Camera, dt: number): void {
    this.undo(camera);
    if (this.calm) this.trauma = 0;
    if (this.trauma <= 0) return;
    this.time += dt;
    const power = this.trauma * this.trauma;
    this.trauma = Math.max(0, this.trauma - DRAIN * dt);

    this.position.copy(camera.position);
    this.quaternion.copy(camera.quaternion);
    this.applied = true;
    camera.translateX(shakeNoise(this.time, 1) * SHIFT * power);
    camera.translateY(shakeNoise(this.time, 2) * SHIFT * power);
    camera.rotateZ(shakeNoise(this.time, 3) * ROLL * power);
  }

  public undo(camera: THREE.Camera): void {
    if (!this.applied) return;
    this.applied = false;
    camera.position.copy(this.position);
    camera.quaternion.copy(this.quaternion);
  }
}
