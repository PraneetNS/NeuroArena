/** A mine: a few landmarks that say what kind of text lives here, a light to find it by, and its crystals. */
import * as THREE from 'three/webgpu';

export type MineLook = 'forest' | 'swamp' | 'ruins';
const SPOTS = 10;
const REGROW_SECONDS = 14;

interface Crystal {
  position: THREE.Vector3;
  turn: number;
  size: number;
  /** Strikes left before it breaks; 0 means it is growing back. */
  strength: number;
  /** 0 to 1: how far it has grown back. */
  grown: number;
  shake: number;
}

export const STRIKES_PER_CRYSTAL = 3;

export class MineSite {
  public readonly group = new THREE.Group();
  public readonly crystals: Crystal[] = [];
  private readonly mesh: THREE.InstancedMesh;
  private readonly beam: THREE.Mesh;
  private readonly dummy = new THREE.Object3D();
  private readonly chips: THREE.InstancedMesh;
  private readonly chipState: Array<{ p: THREE.Vector3; v: THREE.Vector3; life: number }> = [];

  constructor(look: MineLook, public readonly x: number, public readonly z: number, color: number, ground: (x: number, z: number) => number) {
    this.group.name = `mine-${look}`;
    for (let i = 0; i < SPOTS; i++) {
      const a = i * 2.39996 + look.length;
      const r = 7 + (i % 5) * 2.7;
      const [cx, cz] = [x + Math.cos(a) * r, z + Math.sin(a) * r];
      this.crystals.push({ position: new THREE.Vector3(cx, ground(cx, cz), cz), turn: a * 3, size: 0.85 + ((i * 7) % 5) * 0.1, strength: STRIKES_PER_CRYSTAL, grown: 1, shake: 0 });
    }
    const crystalMaterial = new THREE.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: 0.45, flatShading: true });
    this.mesh = new THREE.InstancedMesh(crystalGeometry(), crystalMaterial, SPOTS);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.chips = new THREE.InstancedMesh(new THREE.TetrahedronGeometry(0.09), crystalMaterial, 24);
    this.chips.frustumCulled = false;
    this.chips.count = 0;

    this.beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.5, 0.9, 90, 8, 1, true),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false })
    );
    this.beam.position.set(x, ground(x, z) + 45, z);
    this.group.add(this.mesh, this.chips, this.beam, landmarks(look, x, z, ground));
  }

  /** Index of the crystal within reach, or -1. */
  public nearest(p: THREE.Vector3, reach = 2.6): number {
    let best = -1;
    let bestSq = reach * reach;
    this.crystals.forEach((c, i) => {
      const d = (c.position.x - p.x) ** 2 + (c.position.z - p.z) ** 2;
      if (c.strength > 0 && c.grown >= 1 && d < bestSq) [best, bestSq] = [i, d];
    });
    return best;
  }

  /** Hits a crystal. Returns true when it breaks. */
  public strike(index: number): boolean {
    const c = this.crystals[index];
    c.strength--;
    c.shake = 1;
    for (let i = 0; i < (c.strength === 0 ? 10 : 4) && this.chipState.length < 24; i++) {
      const a = Math.random() * Math.PI * 2;
      this.chipState.push({ p: c.position.clone().setY(c.position.y + 1), v: new THREE.Vector3(Math.cos(a) * 2.4, 3 + Math.random() * 2, Math.sin(a) * 2.4), life: 0.9 });
    }
    if (c.strength > 0) return false;
    c.grown = 0;
    return true;
  }

  /** `available` is how many crystals the mine can still grow. */
  public update(dt: number, time: number, player: THREE.Vector3, available: number): void {
    const near = (player.x - this.x) ** 2 + (player.z - this.z) ** 2 < 220 * 220;
    this.mesh.visible = near;
    (this.beam.material as THREE.MeshBasicMaterial).opacity = (near ? 0.1 : 0.22) + Math.sin(time * 1.3) * 0.03;
    if (!near) return;
    let standing = this.crystals.filter((c) => c.strength > 0).length;
    this.crystals.forEach((c, i) => {
      if (c.strength === 0 && standing < available) {
        c.strength = STRIKES_PER_CRYSTAL;
        standing++;
      }
      if (c.strength > 0 && c.grown < 1) c.grown = Math.min(1, c.grown + dt / REGROW_SECONDS);
      c.shake = Math.max(0, c.shake - dt * 4);
      const s = c.strength > 0 ? c.size * (0.05 + 0.95 * c.grown) * (0.8 + 0.2 * (c.strength / STRIKES_PER_CRYSTAL)) : 0.0001;
      this.dummy.position.copy(c.position);
      this.dummy.rotation.set(Math.sin(c.shake * 30) * 0.12 * c.shake, c.turn, Math.cos(c.shake * 26) * 0.12 * c.shake);
      this.dummy.scale.setScalar(s);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    });
    this.mesh.instanceMatrix.needsUpdate = true;

    for (let i = this.chipState.length - 1; i >= 0; i--) {
      const chip = this.chipState[i];
      chip.life -= dt;
      chip.v.y -= 12 * dt;
      chip.p.addScaledVector(chip.v, dt);
      if (chip.life <= 0) this.chipState.splice(i, 1);
    }
    this.chipState.forEach((chip, i) => {
      this.dummy.position.copy(chip.p);
      this.dummy.rotation.set(chip.life * 9, chip.life * 7, 0);
      this.dummy.scale.setScalar(Math.min(1, chip.life * 2));
      this.dummy.updateMatrix();
      this.chips.setMatrixAt(i, this.dummy.matrix);
    });
    this.chips.count = this.chipState.length;
    this.chips.visible = this.chipState.length > 0;
    this.chips.instanceMatrix.needsUpdate = true;
  }
}

function merged(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const flat = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  const out = new THREE.BufferGeometry();
  const positions = new Float32Array(flat.reduce((n, g) => n + g.attributes.position.array.length, 0));
  let o = 0;
  for (const g of flat) {
    positions.set(g.attributes.position.array as Float32Array, o);
    o += g.attributes.position.array.length;
  }
  out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  out.computeVertexNormals();
  return out;
}

/** A cluster of three shards. */
function crystalGeometry(): THREE.BufferGeometry {
  const shard = (h: number, r: number, x: number, z: number, lean: number): THREE.BufferGeometry =>
    merged([new THREE.CylinderGeometry(r * 0.75, r, h, 5).translate(0, h / 2, 0), new THREE.ConeGeometry(r * 0.75, h * 0.45, 5).translate(0, h * 1.225, 0)]).rotateZ(lean).translate(x, -0.1, z);
  return merged([shard(1.5, 0.34, 0, 0, 0.05), shard(0.95, 0.24, 0.42, 0.15, -0.42), shard(0.75, 0.2, -0.36, -0.2, 0.5)]);
}

function landmarks(look: MineLook, x: number, z: number, ground: (x: number, z: number) => number): THREE.Group {
  const group = new THREE.Group();
  const add = (geometry: THREE.BufferGeometry, color: number, emissive = 0): THREE.Mesh => {
    const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ color, flatShading: true, side: THREE.DoubleSide, emissive: emissive ? color : 0, emissiveIntensity: emissive }));
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  const around = (count: number, radius: number, make: (i: number) => THREE.BufferGeometry[]): THREE.BufferGeometry =>
    merged(Array.from({ length: count }, (_, i) => {
      const a = (i / count) * Math.PI * 2 + 0.3;
      const [px, pz] = [x + Math.cos(a) * radius, z + Math.sin(a) * radius];
      return make(i).map((g) => (g.index ? g.toNonIndexed() : g).rotateY(-a).translate(px, ground(px, pz) - 0.2, pz));
    }).flat());

  if (look === 'forest') {
    // Old, leaning trees around an open stage.
    add(around(11, 27, (i) => [new THREE.CylinderGeometry(0.35, 0.95, 9 + (i % 3) * 2, 6).rotateZ(0.1 + (i % 4) * 0.05).translate(0, 5, 0)]), 0x4d3a2c);
    add(around(11, 27, (i) => [new THREE.IcosahedronGeometry(3.6 + (i % 3) * 0.7, 0).translate(-1.4, 11 + (i % 3) * 1.6, 0), new THREE.IcosahedronGeometry(2.4, 0).translate(1.6, 9.2, 1.2)]), 0x3f7a4c);
    const h = ground(x, z);
    add(new THREE.CylinderGeometry(4.6, 5, 0.5, 12).translate(x, h + 0.1, z), 0x8a6a4a);
    add(merged([new THREE.BoxGeometry(0.5, 5.4, 0.5).translate(-3.6, 2.7, -2.6), new THREE.BoxGeometry(0.5, 5.4, 0.5).translate(3.6, 2.7, -2.6), new THREE.BoxGeometry(8.2, 0.5, 0.6).translate(0, 5.5, -2.6)]).translate(x, h, z), 0x6b4a33);
    add(merged([new THREE.PlaneGeometry(1.5, 4.8).translate(-2.7, 2.9, -2.5), new THREE.PlaneGeometry(1.5, 4.8).translate(2.7, 2.9, -2.5)]).translate(x, h, z), 0xa5323c);
  } else if (look === 'swamp') {
    // Green pools and a huge serpent looping in and out of the ground.
    for (let i = 0; i < 7; i++) {
      const a = i * 0.9 + 0.4;
      const [px, pz] = [x + Math.cos(a) * (12 + (i % 3) * 5), z + Math.sin(a) * (12 + (i % 3) * 5)];
      add(new THREE.CircleGeometry(2.2 + (i % 3) * 0.8, 10).rotateX(-Math.PI / 2).translate(px, ground(px, pz) + 0.09, pz), i % 2 ? 0x2f8f6b : 0x3a7ea8, 0.35);
    }
    add(around(5, 24, (i) => [new THREE.TorusGeometry(4.6 - i * 0.45, 0.95 - i * 0.1, 7, 12, Math.PI).rotateY(Math.PI / 2)]), 0x3f7fb5);
    const [hx, hz] = [x + 3, z - 5];
    const h = ground(hx, hz);
    add(merged([new THREE.CylinderGeometry(0.7, 1.05, 3.4, 7).rotateX(0.35).translate(0, 1.6, 0.3), new THREE.SphereGeometry(1.25, 8, 6).scale(1, 0.75, 1.45).translate(0, 3.6, 1.3)]).translate(hx, h, hz), 0xe8c34a);
    add(merged([new THREE.SphereGeometry(0.2, 6, 5).translate(-0.62, 4, 2.3), new THREE.SphereGeometry(0.2, 6, 5).translate(0.62, 4, 2.3)]).translate(hx, h, hz), 0xff5b5b, 0.9);
  } else {
    // Broken columns around an unfinished globe of blocks.
    add(around(12, 25, (i) => [new THREE.CylinderGeometry(0.85, 0.95, 3 + ((i * 5) % 4) * 1.7, 9).translate(0, 1.6 + ((i * 5) % 4) * 0.85, 0), new THREE.BoxGeometry(2.5, 0.5, 2.5)]), 0xd8c7a2);
    const h = ground(x, z);
    const blocks: THREE.BufferGeometry[] = [];
    for (let lat = 0; lat < 6; lat++) {
      for (let lon = 0; lon < 10; lon++) {
        if ((lat * 7 + lon * 3) % 9 === 0 || (lat === 5 && lon % 3 === 0)) continue; // missing pieces
        const [phi, theta] = [((lat + 0.5) / 6) * Math.PI, (lon / 10) * Math.PI * 2];
        blocks.push(new THREE.BoxGeometry(1.5 * Math.sin(phi) + 0.35, 1.35, 0.45).translate(0, 0, 3).rotateX(phi - Math.PI / 2).rotateY(theta));
      }
    }
    add(merged(blocks).scale(0.62, 0.62, 0.62).translate(x, h + 3.2, z), 0xe9e2d0, 0.12);
    add(new THREE.CylinderGeometry(1.6, 2.6, 1.5, 8).translate(x, h + 0.6, z), 0xb9a785);
  }
  return group;
}
