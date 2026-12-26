/**
 * North-up map of the world. Small in the corner; press N (or click) for the full view with names.
 * The land is painted once from the same functions that build the terrain, a few rows per frame.
 */
import { WATER_LEVEL, getTerrainHeight, getTerrainNormal, writeGroundColor } from '@na/engine';
import type { RegionDef } from '@na/game-core';
import { springIn } from '@na/ui/motion/ease.js';

const WORLD = 2000;
const LAND = 320;

export interface MapMarker { x: number; z: number; label: string; color: string }

export class Minimap {
  public readonly root = document.createElement('button');
  private readonly canvas = document.createElement('canvas');
  private readonly land = document.createElement('canvas');
  private row = 0;
  private open = false;
  /** Where names already stand, so the crowded clearing stays readable. */
  private taken: Array<[left: number, top: number, right: number, bottom: number]> = [];

  constructor(parent: HTMLElement, private readonly regions: RegionDef[], private readonly markers: MapMarker[]) {
    this.root.className = 'na-hud-panel na-hud-map';
    this.root.setAttribute('aria-label', 'Map. Press to enlarge.');
    this.root.appendChild(this.canvas);
    const key = document.createElement('kbd');
    key.textContent = 'N';
    this.root.appendChild(key);
    this.root.addEventListener('click', () => { this.root.blur(); this.toggle(); });
    parent.appendChild(this.root);
    this.land.width = this.land.height = LAND;
  }

  public get isOpen(): boolean {
    return this.open;
  }

  public toggle(open = !this.open): void {
    this.open = open;
    this.root.classList.toggle('is-open', open);
    if (open) springIn(this.root, { opacity: 0, scale: '0.9' });
  }

  private paintLand(): void {
    const ctx = this.land.getContext('2d')!;
    const deadline = performance.now() + 2;
    const rgb = [0, 0, 0];
    while (this.row < LAND && performance.now() < deadline) {
      const image = ctx.createImageData(LAND, 1);
      const z = (this.row / LAND - 0.5) * WORLD;
      for (let i = 0; i < LAND; i++) {
        const x = (i / LAND - 0.5) * WORLD;
        const h = getTerrainHeight(x, z);
        const n = getTerrainNormal(x, z, 3);
        const slope = (Math.acos(Math.min(1, n[1])) * 180) / Math.PI;
        writeGroundColor(x, z, h, slope, rgb, 0);
        const shade = 0.78 + n[0] * -0.5 + n[2] * -0.35;
        const wet = h < WATER_LEVEL;
        for (let c = 0; c < 3; c++) {
          const linear = wet ? [0.03, 0.2, 0.3][c] : rgb[c] * shade;
          image.data[i * 4 + c] = 255 * Math.pow(Math.min(1, Math.max(0, linear)), 1 / 2.2);
        }
        image.data[i * 4 + 3] = 255;
      }
      ctx.putImageData(image, 0, this.row++);
    }
  }

  public update(x: number, z: number, heading: number, target: { x: number; z: number } | null): void {
    if (this.row < LAND) this.paintLand();
    const css = this.root.clientWidth;
    if (css === 0) return;
    const size = Math.round(css * Math.min(2, window.devicePixelRatio || 1));
    if (this.canvas.width !== size) this.canvas.width = this.canvas.height = size;
    const ctx = this.canvas.getContext('2d')!;
    const span = this.open ? WORLD : 560;
    const left = this.open ? -WORLD / 2 : x - span / 2;
    const top = this.open ? -WORLD / 2 : z - span / 2;
    const px = (wx: number) => ((wx - left) / span) * size;
    const py = (wz: number) => ((wz - top) / span) * size;
    const u = size / css;

    ctx.fillStyle = '#0D1117';
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(this.land, px(-WORLD / 2), py(-WORLD / 2), (WORLD / span) * size, (WORLD / span) * size);

    ctx.fillStyle = 'rgba(7, 12, 20, 0.42)'; // dusk, so the marks and names stand out
    ctx.fillRect(0, 0, size, size);
    ctx.textAlign = 'center';
    this.taken = [];
    if (this.open) {
      for (const r of this.regions) {
        ctx.beginPath();
        ctx.arc(px(r.center.x), py(r.center.z), (r.radius / span) * size, 0, Math.PI * 2);
        ctx.setLineDash([5 * u, 6 * u]);
        ctx.strokeStyle = 'rgba(103, 232, 249, 0.6)';
        ctx.lineWidth = 1.2 * u;
        ctx.stroke();
        ctx.setLineDash([]);
        this.label(ctx, r.name, px(r.center.x), [py(r.center.z)], `600 ${15 * u}px "Chakra Petch", sans-serif`, '#E6EDF3', u);
      }
    }
    for (const m of this.markers) {
      ctx.beginPath();
      ctx.arc(px(m.x), py(m.z), 4 * u, 0, Math.PI * 2);
      ctx.fillStyle = m.color;
      ctx.fill();
      ctx.strokeStyle = '#070A0F';
      ctx.lineWidth = 1.5 * u;
      ctx.stroke();
      if (this.open) this.label(ctx, m.label, px(m.x), [py(m.z) - 9 * u, py(m.z) + 18 * u, py(m.z) + 33 * u, py(m.z) - 24 * u], `500 ${12 * u}px "IBM Plex Sans", sans-serif`, '#ffffff', u);
    }

    if (target) {
      // Clamp to the rim so the goal's direction is always visible.
      const pad = 9 * u;
      const tx = Math.min(size - pad, Math.max(pad, px(target.x)));
      const ty = Math.min(size - pad, Math.max(pad, py(target.z)));
      ctx.save();
      ctx.translate(tx, ty);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#22D3EE';
      ctx.strokeStyle = '#070A0F';
      ctx.lineWidth = 1.5 * u;
      ctx.fillRect(-4.5 * u, -4.5 * u, 9 * u, 9 * u);
      ctx.strokeRect(-4.5 * u, -4.5 * u, 9 * u, 9 * u);
      ctx.restore();
    }

    ctx.save();
    ctx.translate(px(x), py(z));
    ctx.rotate(Math.PI - heading);
    ctx.beginPath();
    ctx.moveTo(0, -8 * u);
    ctx.lineTo(5.5 * u, 6 * u);
    ctx.lineTo(0, 3 * u);
    ctx.lineTo(-5.5 * u, 6 * u);
    ctx.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#070A0F';
    ctx.lineWidth = 1.6 * u;
    ctx.stroke();
    ctx.fill();
    ctx.restore();
  }

  private label(ctx: CanvasRenderingContext2D, text: string, x: number, places: number[], font: string, color: string, u: number): void {
    ctx.font = font;
    const half = ctx.measureText(text).width / 2 + 3 * u;
    const y = places.find((at) => this.taken.every(([l, t, r, b]) => x + half < l || x - half > r || at + 3 * u < t || at - 12 * u > b));
    if (y === undefined) return; // its dot still shows
    this.taken.push([x - half, y - 12 * u, x + half, y + 3 * u]);
    ctx.lineWidth = 3.5 * u;
    ctx.strokeStyle = 'rgba(7, 10, 15, 0.75)';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }
}
