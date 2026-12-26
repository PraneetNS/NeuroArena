/**
 * Interactive stations in the arrival clearing: a carved plinth with a floating, slowly
 * turning crystal and two orbit rings in the station's colour.
 */
import * as THREE from 'three/webgpu';

export type TerminalType = 'forge' | 'vault' | 'archivist' | 'anvil' | 'refinery' | 'reactor';

export class WorldTerminal {
  public readonly group = new THREE.Group();
  public interactionDistance = 3.6;
  public isPlayerNearby = false;

  private readonly rings: THREE.Mesh[] = [];
  private readonly crystal: THREE.Mesh;
  private readonly glow: THREE.MeshStandardMaterial;

  constructor(
    public readonly type: TerminalType,
    public readonly title: string,
    public readonly description: string,
    position: THREE.Vector3,
    colorHex: number
  ) {
    this.group.name = `terminal-${type}`;
    this.group.position.copy(position);

    const stone = new THREE.MeshLambertMaterial({ color: 0xc9c2b2, flatShading: true });
    const trim = new THREE.MeshLambertMaterial({ color: 0x8d8579, flatShading: true });
    this.glow = new THREE.MeshStandardMaterial({ color: colorHex, emissive: colorHex, emissiveIntensity: 0.9, roughness: 0.35, flatShading: true });
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material, y: number): THREE.Mesh => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.y = y;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      return mesh;
    };
    add(new THREE.CylinderGeometry(1.45, 1.7, 0.3, 8), trim, 0.1);
    add(new THREE.CylinderGeometry(0.62, 0.95, 0.95, 8), stone, 0.7);
    add(new THREE.CylinderGeometry(0.86, 0.66, 0.2, 8), trim, 1.27);
    this.crystal = add(new THREE.OctahedronGeometry(0.42, 0), this.glow, 2.25);
    this.crystal.scale.y = 1.45;

    const ringMaterial = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.75 });
    for (let i = 0; i < 2; i++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.72 + i * 0.2, 0.02, 6, 32), ringMaterial);
      ring.position.y = 2.25;
      this.rings.push(ring);
      this.group.add(ring);
    }
  }

  /** Returns whether the player is close enough to interact. */
  public update(time: number, playerPos: THREE.Vector3): boolean {
    this.isPlayerNearby = this.group.position.distanceTo(playerPos) <= this.interactionDistance;
    this.crystal.rotation.y = time * 0.7;
    this.crystal.position.y = 2.25 + Math.sin(time * 1.6) * 0.09;
    this.rings.forEach((ring, i) => ring.rotation.set(Math.PI / 2 + Math.sin(time * 0.7 + i) * 0.45, 0, time * (i ? -0.5 : 0.7)));
    this.glow.emissiveIntensity = this.isPlayerNearby ? 1.7 + Math.sin(time * 5) * 0.4 : 0.9;
    return this.isPlayerNearby;
  }
}
