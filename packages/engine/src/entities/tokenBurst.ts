/**
 * A collected page breaks into its tokens: glowing blocks tumble out, line up long enough to be read,
 * then fly into the player's backpack. The motion is a function of a block's age and of where the
 * backpack is now, so a block always lands on time however fast the player runs.
 */
import * as THREE from 'three/webgpu';
import { Fn, abs, attribute, float, max, min, mix, positionGeometry, smoothstep, step, texture, uv, varying, vec2, vec3, vec4 } from 'three/tsl';
import { tokenRgb } from '@na/ml-core';
import '../render/instancingFix.js';

export interface BurstToken {
  id: number;
  text: string;
}

/** Blocks one page may use. Its other tokens are counted by the blocks that do fly. */
export const MAX_BLOCKS_PER_PAGE = 32;
const MAX_CAPACITY = 512;

const POP = 0.42;
const HANG_UNTIL = 1.05;
const POP_STAGGER = 0.012;
const LEAVE_STAGGER = 0.022;
const FLIGHT = 0.6;
const CALM_LIFE = 1.1;
/** No block lives longer than this. */
export const MAX_BLOCK_LIFE = HANG_UNTIL + (MAX_BLOCKS_PER_PAGE - 1) * LEAVE_STAGGER + FLIGHT;

const HEIGHT = 0.38;
const DEPTH = 0.55; // of the height
const GAP = 0.07;
const ROW_WIDTH = 4.4;
const LIFT = 1.8;

const clamp01 = (t: number): number => Math.min(1, Math.max(0, t));
const smooth = (t: number): number => t * t * (3 - 2 * t);
/** Overshoots a little before it settles. */
const backOut = (t: number): number => 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2;

/** Spaces and line breaks are tokens too, so show them the way the Forge does. */
export const blockLabel = (text: string): string => text.replace(/\r?\n/g, '↵').replace(/\s/g, '·');

/** Width of a block, in block heights. */
export const blockAspect = (text: string): number => Math.min(4, Math.max(1, 0.5 + 0.48 * [...text].length));

/** How many blocks a page gets. While others are in the air it takes a share, so a sweep of 40 pages leaves something for each. */
export function blocksForPage(tokens: number, total: number, live: number, capacity: number): number {
  const free = Math.max(0, capacity - live);
  const share = live === 0 ? free : Math.ceil(free / 12);
  return Math.max(0, Math.min(tokens, total, share, MAX_BLOCKS_PER_PAGE));
}

/** Rows of text, centred. Writes x, y pairs in world units and returns the number of rows. */
export function layoutRows(aspects: readonly number[], out: Float32Array): number {
  let row = 0;
  let start = 0;
  let width = 0;
  const centre = (end: number): void => {
    for (let i = start; i < end; i++) out[i * 2] -= (width - GAP) / 2;
  };
  aspects.forEach((aspect, i) => {
    const w = aspect * HEIGHT;
    if (width > 0 && width + w > ROW_WIDTH) {
      centre(i);
      row++;
      start = i;
      width = 0;
    }
    out[i * 2] = width + w / 2;
    out[i * 2 + 1] = -row * (HEIGHT + GAP);
    width += w + GAP;
  });
  centre(aspects.length);
  for (let i = 0; i < aspects.length; i++) out[i * 2 + 1] += (row / 2) * (HEIGHT + GAP);
  return row + 1;
}

export interface BlockMotion {
  /** 0 to 1: from the page to its place in the row. */
  out: number;
  /** 0 to 1: from there to the backpack. */
  flight: number;
  /** 0 when the block squarely faces the camera, 1 when it tumbles freely. */
  tumble: number;
  scale: number;
  alpha: number;
  done: boolean;
}

/** Everything about a block that depends only on its age and its place in the burst. */
export function blockMotion(age: number, order: number, calm: boolean, m: BlockMotion): BlockMotion {
  if (calm) {
    m.out = 1;
    m.flight = m.tumble = 0;
    m.scale = 1;
    m.alpha = clamp01(Math.min(age / 0.2, (CALM_LIFE - age) / 0.35));
    m.done = age >= CALM_LIFE;
    return m;
  }
  const pop = clamp01((age - order * POP_STAGGER) / POP);
  const t = clamp01((age - HANG_UNTIL - order * LEAVE_STAGGER) / FLIGHT);
  m.out = pop > 0 ? backOut(pop) : 0;
  m.flight = t * t * (1.6 - 0.6 * t); // slow to let go, fast at the end
  m.tumble = Math.max(1 - smooth(pop), smooth(t));
  m.scale = smooth(Math.min(1, pop * 2.5)) * (1 - 0.82 * smooth(clamp01((t - 0.35) / 0.65)));
  m.alpha = 1;
  m.done = t >= 1;
  return m;
}

/** A curve from `from` to `to` that bows sideways and up. At t = 1 it is exactly `to`, wherever that has moved. */
export function flightPoint(out: THREE.Vector3, from: THREE.Vector3, to: THREE.Vector3, bow: number, t: number): THREE.Vector3 {
  const [dx, dz] = [to.x - from.x, to.z - from.z];
  const distance = Math.hypot(dx, dz);
  const reach = Math.min(1, 3 / Math.max(distance, 0.001)); // a runner far away must not swing the curve wide
  const [a, b, c] = [(1 - t) * (1 - t), 2 * t * (1 - t), t * t];
  return out.set(
    a * from.x + b * (from.x + dx * 0.35 - dz * bow * reach) + c * to.x,
    a * from.y + b * (Math.max(from.y, to.y) + 0.7 + Math.abs(bow) * 0.5) + c * to.y,
    a * from.z + b * (from.z + dz * 0.35 + dx * bow * reach) + c * to.z
  );
}

/** Behind the torso at shoulder height, for a character that faces +z when its `yaw` is 0. */
export function backpackAnchor(out: THREE.Vector3, feet: THREE.Vector3, yaw: number): THREE.Vector3 {
  return out.set(feet.x - Math.sin(yaw) * 0.32, feet.y + 1.3, feet.z - Math.cos(yaw) * 0.32);
}

const ATLAS = 1024;
const COLUMNS = 5;
const ROWS = 20;
const CELL_W = Math.floor(ATLAS / COLUMNS);
const CELL_H = Math.floor(ATLAS / ROWS);

/** Token texts drawn once each on a shared canvas. A cell is reused only when no block shows it. */
class LabelAtlas {
  readonly texture: THREE.CanvasTexture;
  private readonly draw: CanvasRenderingContext2D | null;
  private readonly cells = new Map<string, number>();
  private readonly labels: string[] = new Array(COLUMNS * ROWS).fill('');
  private readonly uses = new Uint16Array(COLUMNS * ROWS);
  private next = 0;

  constructor() {
    const canvas = typeof document === 'undefined' ? null : document.createElement('canvas'); // none in unit tests
    if (canvas) canvas.width = canvas.height = ATLAS;
    this.draw = canvas?.getContext('2d') ?? null;
    if (this.draw) {
      this.draw.fillStyle = '#000';
      this.draw.fillRect(0, 0, ATLAS, ATLAS);
      this.draw.textAlign = 'center';
      this.draw.textBaseline = 'middle';
    }
    this.texture = new THREE.CanvasTexture(canvas as HTMLCanvasElement);
    this.texture.generateMipmaps = false;
    this.texture.minFilter = THREE.LinearFilter;
  }

  /** The cell that shows this label, or -1 when every cell is on screen. */
  take(label: string, aspect: number): number {
    let cell = this.cells.get(label) ?? -1;
    if (cell < 0) {
      for (let i = 0; i < this.uses.length && cell < 0; i++) {
        const c = (this.next + i) % this.uses.length;
        if (this.uses[c] === 0) cell = c;
      }
      if (cell < 0) return -1;
      this.next = cell + 1;
      this.cells.delete(this.labels[cell]);
      this.labels[cell] = label;
      this.cells.set(label, cell);
      this.write(cell, label, aspect);
    }
    this.uses[cell]++;
    return cell;
  }

  release(cell: number): void {
    if (cell >= 0) this.uses[cell]--;
  }

  private write(cell: number, label: string, aspect: number): void {
    const g = this.draw;
    if (!g) return;
    const [x, y] = [(cell % COLUMNS) * CELL_W, Math.floor(cell / COLUMNS) * CELL_H];
    g.fillStyle = '#000';
    g.fillRect(x, y, CELL_W, CELL_H);
    g.fillStyle = '#fff';
    g.font = `700 ${Math.round(CELL_H * 0.66)}px ui-monospace, Consolas, Menlo, monospace`;
    g.fillText(label, x + CELL_W / 2, y + CELL_H * 0.52, aspect * CELL_H * 0.84);
    this.texture.needsUpdate = true;
  }
}

/** Dark glass with a neon edge and bright text on both long faces. */
function blockMaterial(atlas: THREE.Texture): THREE.MeshBasicNodeMaterial {
  const material = new THREE.MeshBasicNodeMaterial({ transparent: true, fog: false });
  const tint = varying(attribute('aTint', 'vec4'));
  const label = varying(attribute('aLabel', 'vec3')); // column, row, aspect; column -1 is blank
  const side = varying(abs(attribute('normal', 'vec3')));
  const height = varying(positionGeometry.y.add(0.5));
  material.colorNode = Fn(() => {
    const aspect = label.z;
    // The size of this face in block heights keeps the edge equally thick on every face.
    const size = vec2(mix(aspect, float(DEPTH), side.x), mix(float(1), float(DEPTH), side.y));
    const p = uv().mul(size);
    const inset = min(min(p.x, size.x.sub(p.x)), min(p.y, size.y.sub(p.y)));
    const edge = float(1).sub(smoothstep(float(0.045), float(0.085), inset));
    const glow = float(1).sub(smoothstep(float(0), float(0.42), inset));

    const face = step(float(0.5), side.z).mul(step(float(0), label.x));
    const inCell = vec2(uv().x.sub(0.5).mul(aspect).mul(CELL_H).add(CELL_W / 2), float(1).sub(uv().y).mul(CELL_H));
    const pixel = vec2(max(label.x, float(0)).mul(CELL_W), label.y.mul(CELL_H)).add(inCell);
    const ink = texture(atlas, vec2(pixel.x.div(ATLAS), float(1).sub(pixel.y.div(ATLAS)))).r.mul(face);

    const body = tint.xyz.mul(float(0.07).add(glow.mul(0.34)).add(height.mul(0.08)));
    const lit = mix(body, tint.xyz.mul(1.9).add(0.15), edge);
    return vec4(mix(lit, tint.xyz.mul(0.25).add(vec3(0.95)), ink), tint.w);
  })();
  return material;
}

class Block {
  readonly from = new THREE.Vector3();
  age = 0;
  order = 0;
  /** Place in the text, along the camera's right and up. */
  x = 0;
  y = 0;
  aspect = 1;
  spin = 0;
  bow = 0;
  cell = -1;
  /** Tokens this block stands for. */
  worth = 0;
  readonly tint = new THREE.Color();
}

export interface TokenBurstOptions {
  /** Most blocks in the air at once, up to 512. */
  capacity?: number;
}

export class TokenBurst {
  public readonly mesh: THREE.InstancedMesh;
  /** Called for every block that reaches the backpack, with the number of tokens it stood for. */
  public onArrive?: (landed: number) => void;
  /** Reduced motion: the text fades in and out where the page was. */
  public calm = false;

  private capacity = 0;
  private live = 0;
  /** Tokens that found no free block. They land with the next one that does. */
  private owed = 0;
  private readonly blocks: Block[] = Array.from({ length: MAX_CAPACITY }, () => new Block());
  private readonly atlas = new LabelAtlas();
  private readonly tints = new THREE.InstancedBufferAttribute(new Float32Array(MAX_CAPACITY * 4), 4);
  private readonly labels = new THREE.InstancedBufferAttribute(new Float32Array(MAX_CAPACITY * 3), 3);

  private readonly motion: BlockMotion = { out: 0, flight: 0, tumble: 0, scale: 0, alpha: 0, done: false };
  private readonly rows = new Float32Array(MAX_BLOCKS_PER_PAGE * 2);
  private readonly facing = new THREE.Quaternion();
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly toward = new THREE.Vector3();
  private readonly place = new THREE.Vector3();
  private readonly at = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();
  private readonly euler = new THREE.Euler();
  private readonly size = new THREE.Vector3();
  private readonly matrix = new THREE.Matrix4();

  constructor(private readonly scene: THREE.Scene, { capacity = 256 }: TokenBurstOptions = {}) {
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    geometry.setAttribute('aTint', this.tints);
    geometry.setAttribute('aLabel', this.labels);
    this.mesh = new THREE.InstancedMesh(geometry, blockMaterial(this.atlas.texture), MAX_CAPACITY);
    this.mesh.name = 'token-burst';
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.visible = false;
    // The text faces whichever camera drew it last, so callers need not pass one.
    this.mesh.onBeforeRender = (_renderer, _scene, camera) => {
      this.facing.setFromRotationMatrix(camera.matrixWorld);
    };
    scene.add(this.mesh);
    this.setCapacity(capacity);
  }

  public get liveCount(): number {
    return this.live;
  }

  /** Lowering it lands the surplus at once, so no token goes missing. */
  public setCapacity(n: number): void {
    this.capacity = Math.max(0, Math.min(MAX_CAPACITY, Math.floor(n) || 0));
    while (this.live > this.capacity) this.owed += this.remove(this.live - 1);
  }

  /** `tokens` are the first tokens of the page (more than 32 are ignored); `total` is how many it holds. */
  public spawn(from: THREE.Vector3, tokens: ReadonlyArray<BurstToken>, total: number): void {
    total = Math.max(0, Math.floor(total) || 0);
    const count = blocksForPage(tokens.length, total, this.live, this.capacity);
    if (count === 0) {
      this.owed += total;
      return;
    }
    const labels = tokens.slice(0, count).map((t) => blockLabel(t.text));
    const aspects = labels.map(blockAspect);
    layoutRows(aspects, this.rows);
    for (let i = 0; i < count; i++) {
      const b = this.blocks[this.live++];
      const [r, g, bl] = tokenRgb(tokens[i].id, 0.6, 0.95);
      b.tint.setRGB(r, g, bl, THREE.SRGBColorSpace);
      b.from.copy(from);
      b.age = 0;
      b.order = i;
      b.x = this.rows[i * 2];
      b.y = this.rows[i * 2 + 1];
      b.aspect = aspects[i];
      b.spin = (i % 2 ? 1 : -1) * (2.5 + Math.random() * 3);
      b.bow = (i % 2 ? 1 : -1) * (0.15 + Math.random() * 0.4);
      b.cell = this.atlas.take(labels[i], aspects[i]);
      b.worth = Math.floor(total / count) + (i < total % count ? 1 : 0);
    }
  }

  /** `backpack` is where it is this frame; see `backpackAnchor`. */
  public update(dt: number, backpack: THREE.Vector3): void {
    if (this.live === 0 && this.owed === 0) {
      this.mesh.visible = false;
      return;
    }
    this.right.set(1, 0, 0).applyQuaternion(this.facing);
    this.up.set(0, 1, 0).applyQuaternion(this.facing);
    this.toward.set(0, 0, 1).applyQuaternion(this.facing);
    const m = this.motion;

    // Backwards, because a landed block's slot is filled by the last one.
    for (let i = this.live - 1; i >= 0; i--) {
      const b = this.blocks[i];
      b.age += dt;
      if (blockMotion(b.age, b.order, this.calm, m).done) {
        const landed = this.remove(i) + this.owed;
        this.owed = 0;
        this.onArrive?.(landed);
      }
    }
    if (this.live === 0 && this.owed > 0) {
      const landed = this.owed;
      this.owed = 0;
      this.onArrive?.(landed);
    }

    const tints = this.tints.array as Float32Array;
    const labels = this.labels.array as Float32Array;
    for (let i = 0; i < this.live; i++) {
      const b = this.blocks[i];
      blockMotion(b.age, b.order, this.calm, m);
      const bob = this.calm ? 0 : Math.sin(b.age * 5 + b.order) * 0.025;
      this.place.copy(b.from);
      this.place.y += LIFT * m.out;
      this.place
        .addScaledVector(this.right, b.x * m.out)
        .addScaledVector(this.up, b.y * m.out + bob)
        .addScaledVector(this.toward, 0.6 * m.out);
      flightPoint(this.at, this.place, backpack, b.bow, m.flight);

      const spin = b.spin * m.tumble;
      this.turn.setFromEuler(this.euler.set(spin * 0.8, spin, spin * 0.5)).premultiply(this.facing);
      const h = HEIGHT * m.scale;
      this.matrix.compose(this.at, this.turn, this.size.set(h * b.aspect, h, h * DEPTH));
      this.mesh.setMatrixAt(i, this.matrix);

      tints[i * 4] = b.tint.r;
      tints[i * 4 + 1] = b.tint.g;
      tints[i * 4 + 2] = b.tint.b;
      tints[i * 4 + 3] = m.alpha;
      labels[i * 3] = b.cell < 0 ? -1 : b.cell % COLUMNS;
      labels[i * 3 + 1] = Math.floor(Math.max(0, b.cell) / COLUMNS);
      labels[i * 3 + 2] = b.aspect;
    }
    this.mesh.count = this.live;
    this.mesh.visible = this.live > 0;
    this.mesh.instanceMatrix.needsUpdate = this.tints.needsUpdate = this.labels.needsUpdate = true;
  }

  public dispose(): void {
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.atlas.texture.dispose();
    this.mesh.dispose();
    this.live = this.owed = 0;
  }

  /** Frees a block and returns the tokens it stood for. */
  private remove(i: number): number {
    const b = this.blocks[i];
    this.atlas.release(b.cell);
    this.blocks[i] = this.blocks[--this.live];
    this.blocks[this.live] = b;
    return b.worth;
  }
}
