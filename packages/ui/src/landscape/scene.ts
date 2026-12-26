/**
 * The landscape on its canvas. The state (surface, orb, trail, camera) lives here on plain
 * numbers, so that drivers can move things every frame without React, and even without WebGL.
 */
import { Field, MESH, Sample, clamp, sample } from './field.js';
import { rampAt, rgb } from './colour.js';
import { Orbit, aim, createCamera, pick, project } from './camera.js';
import { Body, SIDE, dropBody, rollBody, spin } from './physics.js';
import { GROUND_FS, GROUND_VS, LINE_FS, LINE_VS, ORB_FS, ORB_VS, TABLE_FS, TABLE_VS } from './shaders.js';

const RELIEF = 0.62;
const RADIUS = 0.055;
const MAX_POINTS = 512;
/** Sharper than this is invisible in motion and costs graphics time that training needs. */
const MAX_DPR = 1.75;
const HOME: Orbit = { yaw: 0.52, pitch: 0.74, zoom: 1 };

export interface Surface extends Field { lo: number; hi: number; step: number }

/** A line, or with `dots` a row of dots, over the ground. Four numbers per point: u, loss, v, strength. */
export class Track {
  readonly data = new Float32Array(MAX_POINTS * 4);
  count = 0;
  dirty = true;
  buffer: WebGLBuffer | null = null;
  constructor(readonly colour: string, readonly width: number, readonly dots = false) {}
  add(u: number, loss: number, v: number, strength = 1): void {
    if (this.count === MAX_POINTS) { this.data.copyWithin(0, 4); this.count--; }
    this.data.set([u, loss, v, strength], this.count++ * 4);
    this.dirty = true;
  }
  clear(): void { this.count = 0; this.dirty = true; }
  /** The older, the fainter. */
  fade(faintest = 0.12): void {
    for (let i = 0; i < this.count; i++) this.data[i * 4 + 3] = faintest + (1 - faintest) * ((i + 1) / this.count) ** 1.5;
    this.dirty = true;
  }
}

interface Program { id: WebGLProgram; at: Record<string, WebGLUniformLocation | null> }
interface Gpu { gl: WebGL2RenderingContext; ground: Program; table: Program; line: Program; orb: Program; mesh: WebGLVertexArrayObject; empty: WebGLVertexArrayObject; lines: WebGLVertexArrayObject; indices: number; maps: [WebGLTexture, WebGLTexture] }

function build(gl: WebGL2RenderingContext, vs: string, fs: string): Program {
  const id = gl.createProgram()!;
  for (const [type, source] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`[landscape] ${gl.getShaderInfoLog(shader)}`);
    gl.attachShader(id, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(id);
  const at: Program['at'] = {};
  const count = gl.getProgramParameter(id, gl.ACTIVE_UNIFORMS) ?? 0;
  for (let i = 0; i < count; i++) { const { name } = gl.getActiveUniform(id, i)!; at[name] = gl.getUniformLocation(id, name); }
  return { id, at };
}

function meshIndices(): Uint16Array {
  const out: number[] = [], N = MESH;
  for (let j = 0; j < N - 1; j++) for (let i = 0; i < N - 1; i++) { const a = j * N + i; out.push(a, a + N, a + 1, a + 1, a + N, a + N + 1); }
  for (let side = 0; side < 4; side++) for (let i = 0; i < N - 1; i++) { const a = N * N + side * 2 * N + i * 2; out.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
  return Uint16Array.from(out);
}

export class LandscapeScene {
  readonly surface: Surface = { size: MESH, values: new Float32Array(MESH * MESH), lo: 0, hi: 1, step: 0.1 };
  readonly orb = { u: 0.5, v: 0.5, loss: 0, lift: 0, shown: false };
  readonly trail = new Track('#7DEBFF', 3);
  readonly marks = new Track('#FFFFFF', 5, true);
  /** A second line, for the loss on unseen text. */
  readonly second = new Track('#A78BFA', 2.5);
  readonly orbit: Orbit = { ...HOME };
  /** Ground beyond this u is drawn as bare blueprint. */
  reveal = 2;
  calm = false;
  marble: Body | null = null;
  /** Set by anything that changes the picture. */
  dirty = true;

  private gpu: Gpu | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private readonly camera = createCamera();
  private readonly spinning = Float64Array.of(0, 0, 0, 1);
  private readonly rotation = new Float32Array(9);
  private readonly melting = new Float32Array(MESH * MESH);
  private readonly before = { lo: 0, hi: 1 };
  private morph = 1;
  private morphSeconds = 1;
  private uploadA = true;
  private uploadB = true;
  private drift = 0;
  private idle = 0;
  private sinceDraw = 0;
  private readonly last = { x: 0, z: 0 };
  private readonly probe: Sample = { h: 0, du: 0, dv: 0 };

  /** False when this browser has no WebGL2; everything but the picture keeps working. */
  attach(canvas: HTMLCanvasElement): boolean {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, powerPreference: 'low-power' });
    if (!gl || gl.isContextLost()) return false;
    const texture = (): WebGLTexture => {
      const t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R32F, MESH, MESH);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      return t;
    };
    const mesh = gl.createVertexArray()!, indices = meshIndices();
    gl.bindVertexArray(mesh);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    const lines = gl.createVertexArray()!;
    gl.bindVertexArray(lines);
    for (const at of [0, 1]) { gl.enableVertexAttribArray(at); gl.vertexAttribDivisor(at, 1); }
    for (const track of [this.trail, this.marks, this.second]) { track.buffer = null; track.dirty = true; }
    this.gpu = {
      gl, mesh, lines, empty: gl.createVertexArray()!, indices: indices.length, maps: [texture(), texture()],
      ground: build(gl, GROUND_VS, GROUND_FS), table: build(gl, TABLE_VS, TABLE_FS), line: build(gl, LINE_VS, LINE_FS), orb: build(gl, ORB_VS, ORB_FS)
    };
    this.uploadA = this.uploadB = this.dirty = true;
    return true;
  }

  /** The browser took the graphics context away. `attach` again once it is back. */
  lost(): void { this.gpu = null; }

  detach(): void {
    const { gpu } = this;
    this.gpu = null;
    this.canvas = null;
    if (!gpu) return;
    const { gl } = gpu;
    for (const p of [gpu.ground, gpu.table, gpu.line, gpu.orb]) gl.deleteProgram(p.id);
    for (const t of gpu.maps) gl.deleteTexture(t);
    for (const v of [gpu.mesh, gpu.lines, gpu.empty]) gl.deleteVertexArray(v);
    for (const track of [this.trail, this.marks, this.second]) { gl.deleteBuffer(track.buffer); track.buffer = null; }
  }

  /** Shows a new landscape. With `seconds` the old one melts into it. */
  setSurface(next: Surface, seconds = 0): void {
    const melt = seconds > 0 && !this.calm;
    if (melt) {
      const { values } = this.surface, k = this.eased();
      if (k < 1) for (let i = 0; i < values.length; i++) this.melting[i] += (values[i] - this.melting[i]) * k;
      else this.melting.set(values);
      const { lo, hi } = this.range();
      this.before.lo = lo; this.before.hi = hi;
      this.uploadA = true;
      this.morphSeconds = seconds;
    }
    this.surface.values.set(next.values);
    this.surface.lo = next.lo; this.surface.hi = next.hi; this.surface.step = next.step;
    this.morph = melt ? 0 : 1;
    this.surfaceChanged();
  }
  /** Call after writing into `surface.values`. */
  surfaceChanged(): void { this.uploadB = this.dirty = true; }

  private eased(): number { return this.morph * this.morph * (3 - 2 * this.morph); }
  range(): { lo: number; hi: number } {
    const k = this.eased(), { lo, hi } = this.surface;
    return { lo: this.before.lo + (lo - this.before.lo) * k, hi: this.before.hi + (hi - this.before.hi) * k };
  }
  /** Loss on the ground as it is drawn now. */
  lossAt(u: number, v: number): number {
    const to = sample(this.surface, u, v, this.probe).h;
    return this.morph >= 1 ? to : sample({ size: MESH, values: this.melting }, u, v, this.probe).h * (1 - this.eased()) + to * this.eased();
  }
  private lift(loss: number): number { const { lo, hi } = this.range(); return ((loss - lo) / (hi - lo)) * RELIEF; }

  /** Puts the orb down. By default it stands on the ground; `loss` overrides the height with a measured one. */
  place(u: number, v: number, loss = this.lossAt(u, v), lift = 0): void {
    const { orb } = this;
    if (![u, v, loss, lift].every(Number.isFinite)) return;
    orb.u = clamp(u, 0, 1); orb.v = clamp(v, 0, 1); orb.loss = loss; orb.lift = lift; orb.shown = true;
    this.dirty = true;
  }

  /** Lets a free marble roll from here under gravity. */
  drop(u: number, v: number): void {
    this.marble = dropBody(u, v);
    this.trail.clear();
    this.place(u, v);
  }

  /** Moves the free marble. True while it rolls. */
  private rollMarble(dt: number): boolean {
    const { marble } = this;
    if (!marble || marble.resting) return false;
    const { lo, hi } = this.surface;
    // Someone who asked for less motion sees where it comes to rest, not the ride.
    for (let left = this.calm ? 30 : dt; left > 0 && !marble.resting; left -= 0.1) rollBody(marble, this.surface, RELIEF / (hi - lo), Math.min(left, 0.1));
    this.place(marble.u, marble.v);
    this.trace();
    return true;
  }

  /** Adds the orb's place to the trail once it has moved far enough to matter. */
  trace(apart = 0.006): void {
    const { trail, orb } = this, end = (trail.count - 1) * 4;
    if (trail.count && Math.hypot(trail.data[end] - orb.u, trail.data[end + 2] - orb.v) < apart) return;
    trail.add(orb.u, orb.loss, orb.v);
    trail.fade();
  }

  turn(yaw: number, pitch: number): void {
    this.orbit.yaw += yaw;
    this.orbit.pitch = clamp(this.orbit.pitch + pitch, 0.18, 1.45);
    this.idle = 0; this.dirty = true;
  }
  /** False when it is already as near or as far as it goes. */
  zoom(factor: number): boolean {
    const next = clamp(this.orbit.zoom * factor, 0.7, 2.6), changed = next !== this.orbit.zoom;
    this.orbit.zoom = next;
    this.idle = 0; this.dirty ||= changed;
    return changed;
  }
  home(): void { Object.assign(this.orbit, HOME); this.drift = this.idle = 0; this.dirty = true; }

  /** The ground under a point of the canvas, both from 0 to 1. */
  pick(x: number, y: number): { u: number; v: number } | null {
    return pick(this.camera, x, y, (u, v) => this.lift(this.lossAt(u, v)));
  }
  /** Where a point above the ground appears on the canvas, both from 0 to 1. */
  screen(u: number, v: number, loss = this.lossAt(u, v), above = 0): { x: number; y: number } {
    return project(this.camera, (u - 0.5) * SIDE, this.lift(loss) + above, (v - 0.5) * SIDE);
  }

  /** Advances by `dt` seconds and draws if anything changed. True if it drew. */
  frame(dt: number): boolean {
    if (this.morph < 1) { this.morph = Math.min(1, this.morph + dt / this.morphSeconds); this.dirty = true; }
    if (this.rollMarble(dt)) this.dirty = true;
    this.idle += dt;
    this.sinceDraw += dt;
    const drifting = !this.calm && this.idle > 2.5;
    if (drifting) this.drift += dt * Math.min(1, (this.idle - 2.5) / 2);
    // The slow drift alone gets half the frames: training wants the graphics card too.
    if (!this.dirty && !(drifting && this.sinceDraw > 0.03)) return false;
    this.draw();
    this.dirty = false;
    this.sinceDraw = 0;
    return true;
  }

  private draw(): void {
    const { gpu, canvas, orb, camera } = this;
    if (!canvas) return;
    const dpr = Math.min(devicePixelRatio || 1, MAX_DPR), w = Math.max(1, Math.round(canvas.clientWidth * dpr)), h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    aim(camera, { ...this.orbit, yaw: this.orbit.yaw + Math.sin(this.drift * 0.22) * 0.24 }, w / h);
    if (!gpu) return;
    const { gl, maps } = gpu;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const { lo, hi } = this.range();
    const x = (orb.u - 0.5) * SIDE, z = (orb.v - 0.5) * SIDE, y = this.lift(orb.loss) + RADIUS * 0.92 + orb.lift;
    spin(this.spinning, x - this.last.x, z - this.last.z, RADIUS);
    this.last.x = x; this.last.z = z;
    const glow = rampAt((orb.loss - lo) / (hi - lo));
    const use = (p: Program): Program['at'] => {
      gl.useProgram(p.id);
      gl.uniformMatrix4fv(p.at.uView, false, camera.matrix);
      gl.uniform2f(p.at.uRange, lo, hi);
      gl.uniform1f(p.at.uRelief, RELIEF);
      return p.at;
    };

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); // colours come premultiplied; alpha 0 only adds light
    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(gpu.empty);
    use(gpu.table);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.enable(gl.DEPTH_TEST);
    for (const [i, wanted, values] of [[0, this.uploadA, this.melting], [1, this.uploadB, this.surface.values]] as const) {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, maps[i]);
      if (wanted) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, MESH, MESH, gl.RED, gl.FLOAT, values);
    }
    this.uploadA = this.uploadB = false;
    let at = use(gpu.ground);
    gl.uniform1i(at.uA, 0);
    gl.uniform1i(at.uB, 1);
    gl.uniform1f(at.uMorph, this.eased());
    gl.uniform1f(at.uStep, this.surface.step);
    gl.uniform1f(at.uReveal, this.reveal);
    gl.uniform3fv(at.uEye, camera.eye);
    gl.uniform3f(at.uOrb, x, orb.shown ? y + 0.03 : -9, z);
    gl.uniform3fv(at.uGlow, glow);
    gl.bindVertexArray(gpu.mesh);
    gl.drawElements(gl.TRIANGLES, gpu.indices, gl.UNSIGNED_SHORT, 0);

    gl.depthMask(false);
    at = use(gpu.line);
    gl.uniform2f(at.uScreen, w, h);
    gl.bindVertexArray(gpu.lines);
    for (const track of [this.trail, this.marks, this.second]) {
      if (track.count < (track.dots ? 1 : 2)) continue;
      if (!track.buffer) { track.buffer = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, track.buffer); gl.bufferData(gl.ARRAY_BUFFER, track.data.byteLength, gl.DYNAMIC_DRAW); track.dirty = true; }
      gl.bindBuffer(gl.ARRAY_BUFFER, track.buffer);
      if (track.dirty) { gl.bufferSubData(gl.ARRAY_BUFFER, 0, track.data, 0, track.count * 4); track.dirty = false; }
      gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0);
      gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 16, track.dots ? 0 : 16);
      gl.uniform3fv(at.uColour, rgb(track.colour));
      gl.uniform1f(at.uWidth, track.width * dpr);
      gl.uniform1f(at.uFloat, 0.012);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, track.dots ? track.count : track.count - 1);
    }

    if (orb.shown) {
      at = use(gpu.orb);
      const [qx, qy, qz, qw] = this.spinning, r = this.rotation;
      r[0] = 1 - 2 * (qy * qy + qz * qz); r[1] = 2 * (qx * qy + qz * qw); r[2] = 2 * (qx * qz - qy * qw);
      r[3] = 2 * (qx * qy - qz * qw); r[4] = 1 - 2 * (qx * qx + qz * qz); r[5] = 2 * (qy * qz + qx * qw);
      r[6] = 2 * (qx * qz + qy * qw); r[7] = 2 * (qy * qz - qx * qw); r[8] = 1 - 2 * (qx * qx + qy * qy);
      gl.uniformMatrix3fv(at.uSpin, false, r);
      gl.uniform3f(at.uOrb, x, y, z);
      gl.uniform3fv(at.uRight, camera.right);
      gl.uniform3fv(at.uUp, camera.up);
      gl.uniform3fv(at.uGlow, glow);
      gl.bindVertexArray(gpu.empty);
      gl.uniform1f(at.uHalo, 0);
      gl.uniform1f(at.uSize, RADIUS);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      // The halo ignores hills in front, so the orb can always be found.
      gl.disable(gl.DEPTH_TEST);
      gl.uniform1f(at.uHalo, 1);
      gl.uniform1f(at.uSize, RADIUS * 5);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.depthMask(true);
  }
}

/** A ready surface from any field; finer or coarser grids are fitted to the mesh by the caller. */
export const surfaceOf = (field: Field, lo: number, hi: number, step: number): Surface => ({ ...field, lo, hi, step });
