import * as THREE from 'three/webgpu';
import type { GroundHeight } from '../kinematicMotion.js';

/** The shipped rig has a separate skinned shoe and an end marker on its two-bone leg. */
export class TerrainFootIK {
  private readonly upperPose = new THREE.Quaternion();
  private readonly lowerPose = new THREE.Quaternion();
  private readonly shoePose = new THREE.Vector3();
  private readonly shoeWorld = new THREE.Vector3();
  private readonly ankle = new THREE.Vector3();
  private readonly target = new THREE.Vector3();
  private readonly pivot = new THREE.Vector3();
  private readonly current = new THREE.Vector3();
  private readonly desired = new THREE.Vector3();
  private readonly hip = new THREE.Vector3();
  private readonly knee = new THREE.Vector3();
  private readonly axis = new THREE.Vector3();
  private readonly bend = new THREE.Vector3();
  private readonly parentRotation = new THREE.Quaternion();
  private readonly rotation = new THREE.Quaternion();
  private offset = 0;
  private posed = false;

  constructor(
    private readonly upper: THREE.Object3D, private readonly lower: THREE.Object3D,
    private readonly ankleMarker: THREE.Object3D, private readonly shoe: THREE.Object3D
  ) {}

  /** Restore the animation pose before the mixer blends, including tracks absent from idle. */
  public reset(): void {
    if (!this.posed) return;
    this.upper.quaternion.copy(this.upperPose);
    this.lower.quaternion.copy(this.lowerPose);
    this.shoe.position.copy(this.shoePose);
    this.posed = false;
  }

  private aim(joint: THREE.Object3D, end: THREE.Object3D, target: THREE.Vector3): void {
    joint.getWorldPosition(this.pivot);
    end.getWorldPosition(this.current).sub(this.pivot).normalize();
    this.desired.copy(target).sub(this.pivot).normalize();
    joint.parent!.getWorldQuaternion(this.parentRotation).invert();
    this.current.applyQuaternion(this.parentRotation);
    this.desired.applyQuaternion(this.parentRotation);
    this.rotation.setFromUnitVectors(this.current, this.desired);
    joint.quaternion.premultiply(this.rotation);
  }

  public plant(dt: number, feetY: number, ground: GroundHeight): void {
    this.shoe.getWorldPosition(this.shoeWorld);
    const difference = THREE.MathUtils.clamp(ground(this.shoeWorld.x, this.shoeWorld.z) - feetY, -0.13, 0.17);
    const contact = 1 - THREE.MathUtils.smoothstep(this.shoeWorld.y - feetY, 0.035, 0.16);
    this.offset = THREE.MathUtils.lerp(this.offset, difference * contact, 1 - Math.exp(-dt * 23));
    if (Math.abs(this.offset) < 0.001) return;
    this.upper.getWorldPosition(this.hip);
    this.lower.getWorldPosition(this.knee);
    this.ankleMarker.getWorldPosition(this.ankle);
    const thigh = this.hip.distanceTo(this.knee);
    const shin = this.knee.distanceTo(this.ankle);
    if (Math.min(thigh, shin) < 1e-4) return;
    this.upperPose.copy(this.upper.quaternion);
    this.lowerPose.copy(this.lower.quaternion);
    this.shoePose.copy(this.shoe.position);
    this.posed = true;

    this.target.copy(this.ankle);
    this.shoeWorld.sub(this.ankle); // original shoe-to-ankle offset from the authored pose
    this.target.y += this.offset;
    this.axis.copy(this.target).sub(this.hip);
    const distance = THREE.MathUtils.clamp(this.axis.length(), Math.abs(thigh - shin) + 1e-4, thigh + shin - 1e-4);
    if (this.axis.lengthSq() < 1e-8) this.axis.set(0, -1, 0);
    this.axis.normalize();
    this.bend.copy(this.knee).sub(this.hip);
    this.bend.addScaledVector(this.axis, -this.bend.dot(this.axis));
    if (this.bend.lengthSq() < 1e-8) {
      this.bend.set(0, 0, 1).applyQuaternion(this.upper.parent!.getWorldQuaternion(this.parentRotation));
      this.bend.addScaledVector(this.axis, -this.bend.dot(this.axis));
    }
    this.bend.normalize();
    const along = (thigh * thigh - shin * shin + distance * distance) / (2 * distance);
    this.knee.copy(this.hip).addScaledVector(this.axis, along)
      .addScaledVector(this.bend, Math.sqrt(Math.max(0, thigh * thigh - along * along)));
    this.target.copy(this.hip).addScaledVector(this.axis, distance);
    this.aim(this.upper, this.lower, this.knee);
    this.aim(this.lower, this.ankleMarker, this.target);
    this.ankleMarker.getWorldPosition(this.ankle);
    this.shoe.position.copy(this.shoe.parent!.worldToLocal(this.ankle.add(this.shoeWorld)));
  }
}
