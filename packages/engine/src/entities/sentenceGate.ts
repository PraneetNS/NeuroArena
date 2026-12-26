/** The Sentence Door: an arch with three lamps. Each opened lock lights a lamp; with all three the door rises. */
import * as THREE from 'three/webgpu';

export class SentenceGate {
  public readonly group = new THREE.Group();
  private readonly door: THREE.Mesh;
  private readonly lamps: THREE.Mesh[] = [];
  private doorY = 0;
  private target = 0;

  constructor(public readonly x: number, public readonly z: number, facing: number, ground: (x: number, z: number) => number) {
    this.group.position.set(x, ground(x, z), z);
    this.group.rotation.y = facing;
    const stone = new THREE.MeshLambertMaterial({ color: 0xb8ae9c, flatShading: true });
    const add = (g: THREE.BufferGeometry, m: THREE.Material, px: number, py: number, pz = 0): THREE.Mesh => {
      const mesh = new THREE.Mesh(g, m);
      mesh.position.set(px, py, pz);
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
      return mesh;
    };
    add(new THREE.BoxGeometry(1.3, 6, 1.3), stone, -2.6, 3);
    add(new THREE.BoxGeometry(1.3, 6, 1.3), stone, 2.6, 3);
    add(new THREE.BoxGeometry(7, 1.2, 1.6), stone, 0, 6.5);
    add(new THREE.BoxGeometry(7.6, 0.3, 2.4), stone, 0, 0.1);
    this.door = add(new THREE.BoxGeometry(3.9, 5.4, 0.5), new THREE.MeshLambertMaterial({ color: 0x3a4452, emissive: 0x153a33, emissiveIntensity: 0.6, flatShading: true }), 0, 2.85);
    for (let i = 0; i < 3; i++) {
      this.lamps.push(add(new THREE.SphereGeometry(0.32, 10, 8), new THREE.MeshBasicMaterial({ color: 0x3b4a4a }), (i - 1) * 1.6, 6.5, 0.85));
    }
    // Lines of glowing script on the door, so it reads as a door made of words.
    const script = new THREE.MeshBasicMaterial({ color: 0x64ffc8, transparent: true, opacity: 0.55 });
    for (let r = 0; r < 6; r++) {
      const line = new THREE.Mesh(new THREE.PlaneGeometry(2.2 + ((r * 7) % 4) * 0.35, 0.09), script);
      line.position.set(0, 1.2 + r * 0.7, 0.26);
      this.door.add(line);
    }
  }

  public setOpenLocks(count: number): void {
    this.lamps.forEach((lamp, i) => (lamp.material as THREE.MeshBasicMaterial).color.setHex(i < count ? 0x64ffc8 : 0x3b4a4a));
    this.target = count >= this.lamps.length ? 5.2 : 0;
  }

  public update(dt: number): void {
    this.doorY += (this.target - this.doorY) * Math.min(1, dt * 1.5);
    this.door.position.y = 2.85 + this.doorY;
  }

  public isNear(p: THREE.Vector3, reach = 5): boolean {
    return (p.x - this.x) ** 2 + (p.z - this.z) ** 2 < reach * reach;
  }
}
