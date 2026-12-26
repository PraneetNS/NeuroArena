/**
 * The Attention Reactor in play. A sentence stands around the player as pylons, one per word, with
 * a ghost in the middle. The player carries beams on foot:
 *   1. take the query beam from the amber word,
 *   2. connect it to the word that answers it (its key),
 *   3. carry that word's value back into the ghost.
 * Three sentences peel the ghost away. It throws noise that knocks a beam out of the player's hands.
 */
import * as THREE from 'three/webgpu';

export interface ArenaPuzzle {
  words: string[];
  query: number;
  key: number;
}

export type ArenaPhase = 'idle' | 'query' | 'key' | 'value';
export type ArenaEvent = 'took-query' | 'wrong-key' | 'connected' | 'layer-lost' | 'won' | 'hit';

const QUERY = 0xffb13d;
const KEY = 0x35d6c3;
const VALUE = 0xb58cff;
const RADIUS = 8.5;
const REACH = 2.7;
const NOISE_SPEED = 6.5;

interface Pylon { base: THREE.Vector3; mesh: THREE.Mesh; label: THREE.Sprite; tried: boolean }

export class ReactorArena {
  public readonly group = new THREE.Group();
  public readonly center = new THREE.Vector3();
  public phase: ArenaPhase = 'idle';
  public round = 0;
  private puzzles: ArenaPuzzle[] = [];
  private pylons: Pylon[] = [];
  private readonly ghost = new THREE.Group();
  private readonly shells: THREE.Mesh[] = [];
  private readonly beams: Record<'query' | 'key' | 'value', THREE.Mesh>;
  private readonly noise: THREE.Mesh;
  private readonly noiseDirection = new THREE.Vector3();
  private noiseLife = 0;
  private nextNoise = 0;
  private hurt = 0;
  private readonly from = new THREE.Vector3();
  private readonly to = new THREE.Vector3();

  constructor() {
    this.group.name = 'attention-reactor';
    this.group.visible = false;
    for (let i = 0; i < 3; i++) {
      const shell = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.9 + i * 0.42, 1),
        new THREE.MeshBasicMaterial({ color: [0xffffff, 0xd9b8ff, 0x9a7bff][i], transparent: true, opacity: [0.85, 0.34, 0.2][i], depthWrite: false })
      );
      this.shells.push(shell);
      this.ghost.add(shell);
    }
    const eyes = new THREE.MeshBasicMaterial({ color: 0x24123f });
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.17, 8, 6), eyes);
      eye.position.set(side * 0.33, 0.18, 0.8);
      this.ghost.add(eye);
    }
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.8, 2, 8, 1, true), new THREE.MeshBasicMaterial({ color: 0xcbb4ff, transparent: true, opacity: 0.4, depthWrite: false, side: THREE.DoubleSide }));
    tail.rotation.x = Math.PI;
    tail.position.y = -1.4;
    this.ghost.add(tail);
    const beam = (color: number): THREE.Mesh => {
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 1, 6).translate(0, 0.5, 0).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 }));
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      return mesh;
    };
    this.beams = { query: beam(QUERY), key: beam(KEY), value: beam(VALUE) };
    this.noise = new THREE.Mesh(new THREE.IcosahedronGeometry(0.45, 0), new THREE.MeshBasicMaterial({ color: 0xff5f8f }));
    this.noise.visible = false;
    this.group.add(this.ghost, this.noise);
  }

  public get active(): boolean {
    return this.phase !== 'idle';
  }

  public get puzzle(): ArenaPuzzle | null {
    return this.active ? this.puzzles[this.round] : null;
  }

  public begin(puzzles: ArenaPuzzle[], x: number, z: number, ground: (x: number, z: number) => number): void {
    this.puzzles = puzzles;
    this.round = 0;
    this.center.set(x, ground(x, z), z);
    this.ground = ground;
    this.shells.forEach((s) => { s.visible = true; });
    this.ghost.visible = true;
    this.group.visible = true;
    this.nextNoise = 6;
    this.setUpRound();
  }

  private ground: (x: number, z: number) => number = () => 0;

  public stop(): void {
    this.phase = 'idle';
    this.group.visible = false;
    this.clearPylons();
    this.hideBeams();
    this.noise.visible = false;
    this.noiseLife = 0;
  }

  /** A ghost waiting at (x, z) for someone to face it. */
  public haunt(x: number, z: number, ground: (x: number, z: number) => number): void {
    if (this.active) return;
    this.center.set(x, ground(x, z), z);
    this.shells.forEach((s) => { s.visible = true; });
    this.ghost.visible = true;
    this.group.visible = true;
  }

  private clearPylons(): void {
    for (const p of this.pylons) {
      this.group.remove(p.mesh, p.label);
      p.mesh.geometry.dispose();
      (p.mesh.material as THREE.Material).dispose();
      p.label.material.map?.dispose();
      p.label.material.dispose();
    }
    this.pylons = [];
  }

  private setUpRound(): void {
    this.clearPylons();
    const { words, query } = this.puzzles[this.round];
    // Left to right as seen by someone arriving from the south, leaving the south side open.
    words.forEach((word, i) => {
      const a = THREE.MathUtils.degToRad(205 - (words.length === 1 ? 0.5 : i / (words.length - 1)) * 230);
      const [x, z] = [this.center.x + Math.cos(a) * RADIUS, this.center.z - Math.sin(a) * RADIUS];
      const base = new THREE.Vector3(x, this.ground(x, z), z);
      const color = i === query ? QUERY : 0x5d6b80;
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.55, 2.2, 6), new THREE.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: i === query ? 0.8 : 0.15, flatShading: true }));
      mesh.position.copy(base).y += 1.1;
      const label = makeLabel(word, i === query);
      label.position.copy(base).y += 3;
      this.group.add(mesh, label);
      this.pylons.push({ base, mesh, label, tried: false });
    });
    this.hideBeams();
    this.phase = 'query';
  }

  private hideBeams(): void {
    for (const b of Object.values(this.beams)) b.visible = false;
  }

  private paint(index: number, color: number, glow: number): void {
    const m = this.pylons[index].mesh.material as THREE.MeshLambertMaterial;
    m.color.setHex(color);
    m.emissive.setHex(color);
    m.emissiveIntensity = glow;
  }

  /** The pylon within reach, or -1. */
  public pylonNear(p: THREE.Vector3): number {
    return this.pylons.findIndex(({ base }) => (base.x - p.x) ** 2 + (base.z - p.z) ** 2 < REACH * REACH);
  }

  public ghostNear(p: THREE.Vector3): boolean {
    return (this.center.x - p.x) ** 2 + (this.center.z - p.z) ** 2 < 3.4 * 3.4;
  }

  /** What pressing E would do here. */
  public prompt(p: THREE.Vector3): string | null {
    if (!this.active) return null;
    const { words, query } = this.puzzles[this.round];
    const near = this.pylonNear(p);
    if (this.phase === 'query') return near === query ? `Take the query from "${words[query]}"` : null;
    if (this.phase === 'key') return near >= 0 && near !== query && !this.pylons[near].tried ? `Connect to "${words[near]}"` : null;
    return this.ghostNear(p) ? 'Pour the value into the ghost' : null;
  }

  public interact(p: THREE.Vector3): ArenaEvent | null {
    if (!this.prompt(p)) return null;
    const { query, key } = this.puzzles[this.round];
    const near = this.pylonNear(p);
    if (this.phase === 'query') {
      this.phase = 'key';
      return 'took-query';
    }
    if (this.phase === 'key') {
      if (near !== key) {
        this.pylons[near].tried = true;
        this.paint(near, 0x7a3040, 0.25);
        this.phase = 'query';
        this.hurt = 0;
        return 'wrong-key';
      }
      this.paint(key, KEY, 0.9);
      this.place(this.beams.key, this.top(query), this.top(key));
      this.phase = 'value';
      return 'connected';
    }
    this.hurt = 1;
    this.shells[2 - Math.min(2, this.round)].visible = false;
    if (this.round + 1 >= this.puzzles.length) {
      this.stop();
      return 'won';
    }
    this.round++;
    this.setUpRound();
    return 'layer-lost';
  }

  private top(index: number): THREE.Vector3 {
    return this.pylons[index].base.clone().setY(this.pylons[index].base.y + 2.2);
  }

  private place(mesh: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3): void {
    mesh.visible = true;
    mesh.position.copy(a);
    mesh.lookAt(b);
    mesh.scale.set(1, 1, Math.max(0.01, a.distanceTo(b)));
  }

  public update(dt: number, time: number, p: THREE.Vector3): ArenaEvent | null {
    if (!this.group.visible) return null;
    this.hurt = Math.max(0, this.hurt - dt * 2);
    this.ghost.position.set(this.center.x, this.center.y + 3.4 + Math.sin(time * 1.7) * 0.35, this.center.z);
    this.ghost.rotation.y = Math.atan2(p.x - this.center.x, p.z - this.center.z);
    this.ghost.scale.setScalar(1 + this.hurt * 0.5 * Math.sin(time * 40));
    if (!this.active) return null;
    const { query, key } = this.puzzles[this.round];
    const hand = this.to.copy(p).setY(p.y + 1.3);
    this.beams.query.visible = this.beams.value.visible = false;
    if (this.phase === 'key') this.place(this.beams.query, this.top(query), hand);
    if (this.phase === 'value') this.place(this.beams.value, this.top(key), hand);

    // Noise flies straight at where the player was; anyone who keeps moving avoids it.
    this.nextNoise -= dt;
    if (this.nextNoise <= 0) {
      this.nextNoise = 5.5;
      this.noiseLife = 3;
      this.noise.position.copy(this.ghost.position);
      this.noiseDirection.copy(hand).sub(this.noise.position).normalize();
      this.noise.visible = true;
    }
    if (this.noiseLife > 0) {
      this.noiseLife -= dt;
      this.noise.position.addScaledVector(this.noiseDirection, NOISE_SPEED * dt);
      this.noise.rotation.set(time * 7, time * 5, 0);
      if (this.noise.position.distanceToSquared(this.from.copy(p).setY(p.y + 1)) < 1.1) {
        this.noiseLife = 0;
        this.noise.visible = false;
        if (this.phase !== 'query') {
          if (this.phase === 'value') {
            this.paint(key, 0x5d6b80, 0.15);
            this.beams.key.visible = false;
          }
          this.phase = 'query';
        }
        return 'hit';
      }
      if (this.noiseLife <= 0) this.noise.visible = false;
    }
    return null;
  }

  /** Where the next thing to do is, for the guide's light. */
  public get goal(): THREE.Vector3 | null {
    if (this.phase === 'query') return this.pylons[this.puzzles[this.round].query].base;
    return this.phase === 'value' ? this.center : null;
  }
}

function makeLabel(text: string, isQuery: boolean): THREE.Sprite {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  const font = '600 44px "IBM Plex Mono", monospace';
  ctx.font = font;
  canvas.width = Math.ceil(ctx.measureText(text).width) + 44;
  canvas.height = 72;
  ctx.font = font;
  ctx.fillStyle = 'rgba(16, 20, 28, 0.88)';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = isQuery ? '#ffb13d' : '#5d6b80';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, canvas.width - 6, canvas.height - 6);
  ctx.fillStyle = isQuery ? '#ffcf87' : '#f3efe6';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 22, 38);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthTest: false, fog: false }));
  sprite.scale.set((canvas.width / canvas.height) * 0.95, 0.95, 1);
  sprite.renderOrder = 20;
  return sprite;
}
