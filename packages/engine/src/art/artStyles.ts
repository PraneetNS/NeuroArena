/**
 * Art styles: seven ways to draw the same world. Each is one full-screen pass over the rendered
 * scene (TSL, so WebGPU and WebGL2 share it), cheap enough for every quality tier.
 *
 * Outlines come from the depth buffer. Depth is linear in 1/z, and 1/z is linear across a flat
 * surface on screen, so its second difference is zero on planes and only jumps at real contours.
 */
import { Fn, abs, clamp, dot, float, floor, fract, ivec2, length, luminance, max, min, mix, mod, mx_noise_float, renderOutput, screenCoordinate, screenSize, screenUV, sin, smoothstep, step, textureSize, time, vec2, vec3, vec4 } from 'three/tsl';

export type ArtStyleId = 'blueprint' | 'diorama' | 'storybook' | 'comic' | 'sketch' | 'pixel' | 'synapse';

export interface ArtStyle {
  id: ArtStyleId;
  label: string;
  hint: string;
  /** Draw at about this many lines and scale up with hard edges. */
  pixelLines?: number;
}

export const ART_STYLES: readonly ArtStyle[] = [
  { id: 'blueprint', label: 'Neon Blueprint', hint: 'Glowing lines and flat shapes on dark slate' },
  { id: 'diorama', label: 'Diorama', hint: 'Soft light on painted models. The original look.' },
  { id: 'storybook', label: 'Watercolour', hint: 'Washes of paint on rough paper' },
  { id: 'comic', label: 'Comic', hint: 'Ink outlines, flat colour and print dots' },
  { id: 'sketch', label: 'Sketchbook', hint: 'Pencil outlines and hatching' },
  { id: 'pixel', label: 'Pixel', hint: 'Chunky retro pixels. The fastest style on weak computers.', pixelLines: 240 },
  { id: 'synapse', label: 'Synapse', hint: 'Glowing outlines in the dark, like a network thinking' }
];

export const ART_STYLE_KEY = 'na_art_style_v1';

export const isArtStyle = (id: unknown): id is ArtStyleId => ART_STYLES.some((s) => s.id === id);

export function getSavedArtStyle(): ArtStyleId {
  try {
    const asked = new URLSearchParams(window.location.search).get('style') ?? localStorage.getItem(ART_STYLE_KEY);
    if (isArtStyle(asked)) return asked;
  } catch { /* storage or location unavailable */ }
  return 'blueprint';
}

// TSL nodes are proxies whose published types do not cover chaining; keep the looseness in this file.
type Node = any;

/**
 * Returns the display-referred output colour, or null when the style leaves the scene as it is.
 * `bloomOf` turns a picture of only the glowing parts into their halo; leave it out on low tiers.
 */
export function buildArtStyle(id: ArtStyleId, scene: Node, depth: Node, isWebGL: boolean, bloomOf?: (light: Node) => Node): Node | null {
  if (id === 'diorama') return null;

  const texel: Node = vec2(1).div(screenSize);
  const at = (o: Node): Node => screenUV.add(o.mul(texel));
  const shown = (o: Node): Node => (renderOutput(scene.uv(at(o))) as Node).rgb;
  /** Pattern unit that keeps dots and strokes the same size at every resolution. */
  const unit: Node = max(screenSize.y.div(720), 0.6);

  // WebGPU cannot read depth through a filtering sampler, so fetch the exact texel. three's WebGL2
  // texel fetch returns four values where it expects one, but there plain sampling works.
  // The texture is asked for its own size because bloom runs this at half resolution.
  const depthSize: Node = isWebGL ? null : vec2((textureSize as Node)(depth, 0));
  const depthAt = (o: Node): Node => {
    if (isWebGL) return depth.uv(at(o)).x;
    const p = clamp(at(o), 0, 0.9999).mul(depthSize);
    return depth.uv(ivec2(p)).setSampler(false).x;
  };

  const contour = (width: Node | number): Node => {
    const d = (x: number, y: number): Node => depthAt(vec2(x, y).mul(width));
    const c = d(0, 0).toVar();
    const bend = abs(d(1, 0).add(d(-1, 0)).sub(c.mul(2))).add(abs(d(0, 1).add(d(0, -1)).sub(c.mul(2))));
    return bend.div(max(float(1).sub(c), 2e-4));
  };
  const slope = (width: Node | number): Node => {
    const l = (x: number, y: number): Node => luminance(shown(vec2(x, y).mul(width)));
    return length(vec2(l(1, 0).sub(l(-1, 0)), l(0, 1).sub(l(0, -1))));
  };
  const saturate = (c: Node, amount: number): Node => clamp(mix(vec3(luminance(c)), c, float(amount)), 0, 1);

  if (id === 'blueprint') {
    const cyan = vec3(0.133, 0.827, 0.933);
    const ground = vec3(0.051, 0.067, 0.09); // #0D1117
    /** The colour without its brightness, so every region keeps its own hue on the slate. */
    const hueOf = (c: Node, l: Node): Node => clamp(c.div(max(l, 0.04)), 0, 1.9);
    /** 1 for saturated, lit things: the grid, crystals, beacons. Painted ground and leaves stay below. */
    const vividOf = (c: Node, land: Node): Node => {
      const top = max(c.r, max(c.g, c.b)).toVar();
      // Blue counts for little, or moonlit ground and the night sky would glow. Only light beams shine in the sky.
      const lit = mix(smoothstep(0.55, 0.75, max(c.r, c.g)), smoothstep(0.28, 0.55, max(c.r, c.g).add(c.b.mul(0.25))), land);
      return smoothstep(0.66, 0.88, top.sub(min(c.r, min(c.g, c.b))).div(max(top, 0.05))).mul(lit);
    };
    const landAt = (d: Node): Node => step(d, 0.999999);
    const metresAt = (d: Node): Node => float(0.2).div(max(float(1).sub(d), 1e-5));
    const lightOf = (c: Node, l: Node, d: Node): Node => {
      const line = smoothstep(0.07, 0.3, contour(unit)).mul(mix(1, 0.22, smoothstep(18, 200, metresAt(d)))).mul(landAt(d));
      return mix(cyan, saturate(hueOf(c, l).mul(0.6), 1.6), 0.4).mul(line).mul(0.85);
    };

    const light = (Fn as Node)(() => {
      const c = shown(vec2(0)).toVar();
      const d = depthAt(vec2(0)).toVar();
      return vec4(lightOf(c, luminance(c), d).mul(0.7).add(c.mul(vividOf(c, landAt(d)))), 1);
    });
    const halo = bloomOf?.(light());

    return (Fn as Node)(() => {
      const c = shown(vec2(0)).toVar();
      const l = luminance(c).toVar();
      const d = depthAt(vec2(0)).toVar();
      const land = landAt(d);
      const vivid = vividOf(c, land).toVar();

      const bands = l.mul(6);
      const tone = floor(bands).add(smoothstep(0.4, 0.6, fract(bands))).div(6).toVar();
      const slate = mix(ground.mul(1.15), vec3(0.42, 0.53, 0.66), tone.mul(tone.mul(0.5).add(0.5))).mul(mix(vec3(1), hueOf(c, l), 0.7));
      // Pages, signs and labels are the brightest things on land and must stay readable.
      const solid = mix(slate, c, max(vivid, smoothstep(0.72, 0.92, l)));
      const air = mix(ground.mul(0.8), vec3(0.12, 0.18, 0.28), clamp(tone.mul(1.6), 0, 1)).add(c.mul(vivid));
      const col = mix(air, mix(solid, vec3(0.09, 0.135, 0.2), smoothstep(200, 1300, metresAt(d)).mul(0.75)), land).toVar();
      col.addAssign(lightOf(c, l, d));
      if (halo) col.addAssign(halo.rgb);
      return vec4(clamp(col, 0, 1), 1);
    })();
  }

  return (Fn as Node)(() => {
    const px: Node = screenCoordinate.xy;

    if (id === 'comic') {
      const c = shown(vec2(0)).toVar();
      const l = max(luminance(c), 0.02).toVar();
      const bands = l.mul(5);
      const flat = floor(bands).add(smoothstep(0.42, 0.58, fract(bands))).div(5).add(0.06);
      const col = saturate(c.mul(flat.div(l)), 1.45).toVar();
      const cell = unit.mul(6);
      const p = vec2(px.x.mul(0.707).sub(px.y.mul(0.707)), px.x.mul(0.707).add(px.y.mul(0.707))).div(cell);
      const radius = clamp(float(0.62).sub(l), 0, 0.5).mul(1.1);
      const dotMask = float(1).sub(smoothstep(radius.sub(0.09), radius.add(0.09), length(fract(p).sub(0.5))));
      col.assign(mix(col, col.mul(vec3(0.5, 0.45, 0.68)), dotMask.mul(step(0.02, radius)).mul(0.6)));
      const ink = smoothstep(0.1, 0.28, contour(unit.mul(1.1)));
      return vec4(mix(col, vec3(0.05, 0.05, 0.1), ink.mul(0.92)), 1);
    }

    if (id === 'storybook') {
      // Kuwahara filter: every pixel takes the calmest of its four corners, which reads as brush dabs.
      const best = vec3(0).toVar();
      const calmest = float(1e3).toVar();
      const spread = unit.mul(2.4);
      const wobble = vec2(mx_noise_float(vec3(px.mul(0.03).div(unit), 0)), mx_noise_float(vec3(px.mul(0.03).div(unit), 7))).mul(spread).toVar();
      for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const s = [[0.3, 0.3], [1, 0.3], [0.3, 1], [1, 1]].map(([x, y]) => shown(vec2(x * sx, y * sy).mul(spread).add(wobble)).toVar());
        const mean = s[0].add(s[1]).add(s[2]).add(s[3]).mul(0.25).toVar();
        const spreadOf = s.reduce((sum: Node, v: Node) => sum.add(abs(luminance(v).sub(luminance(mean)))), float(0)).toVar();
        const wins = step(spreadOf, calmest);
        best.assign(mix(best, mean, wins));
        calmest.assign(min(calmest, spreadOf));
      }
      const grain = mx_noise_float(vec3(px.mul(0.42).div(unit), 1)).mul(0.6).add(mx_noise_float(vec3(px.mul(0.09).div(unit), 3)).mul(0.5)).toVar();
      const paper = vec3(0.965, 0.94, 0.885);
      const pigment = saturate(mix(best, vec3(1), 0.1), 1.2).toVar();
      const pooled = smoothstep(0.08, 0.5, contour(unit.mul(1.5)));
      pigment.mulAssign(float(1).sub(pooled.mul(0.34)).add(grain.mul(0.075)));
      const e = abs(screenUV.sub(0.5)).mul(2);
      const edge = max(e.x, e.y).add(mx_noise_float(vec3(px.mul(0.012).div(unit), 5)).mul(0.05)).add(grain.mul(0.012));
      return vec4(mix(pigment, paper.add(grain.mul(0.03)), smoothstep(0.945, 0.985, edge)), 1);
    }

    if (id === 'sketch') {
      const c = shown(vec2(0)).toVar();
      const l = luminance(c).toVar();
      const wobble = mx_noise_float(vec3(px.mul(0.02).div(unit), 0)).mul(3).toVar();
      const p = px.div(unit).toVar();
      const stroke = (coord: Node, from: number, to: number): Node =>
        smoothstep(0.3, 0.12, abs(fract(coord.add(wobble).div(5.5)).sub(0.5))).mul(smoothstep(from, to, l));
      const hatch = max(stroke(p.x.add(p.y).mul(0.707), 0.47, 0.3), max(stroke(p.x.sub(p.y).mul(0.707), 0.32, 0.18), stroke(p.y, 0.18, 0.06)));
      const lines = max(smoothstep(0.05, 0.22, contour(unit)), smoothstep(0.16, 0.42, slope(unit)).mul(0.6));
      const grain = mx_noise_float(vec3(p.mul(0.5), 2));
      const paper = vec3(0.955, 0.935, 0.885).add(grain.mul(0.02));
      const tinted = paper.mul(mix(vec3(1), saturate(clamp(c.mul(1.25).add(0.14), 0, 1), 1.25), 0.42));
      const pencil = clamp(max(hatch.mul(0.5), lines.mul(0.9)).mul(grain.mul(0.35).add(0.95)), 0, 1);
      return vec4(mix(tinted, vec3(0.17, 0.16, 0.22), pencil), 1);
    }

    if (id === 'pixel') {
      const c = saturate(shown(vec2(0)), 1.25).toVar();
      const q = mod(floor(px), 4).toVar();
      // 4x4 Bayer threshold, built from the 2x2 one so it needs no lookup table.
      const bayer2 = (v: Node): Node => { const t = mod(v.y.mul(3).add(v.x.mul(2)), 4); return t; };
      const threshold = bayer2(mod(q, 2)).mul(4).add(bayer2(floor(q.div(2)))).div(16).sub(0.47);
      const levels = 11;
      const col = floor(clamp(c.add(threshold.div(levels)), 0, 1).mul(levels).add(0.5)).div(levels);
      const outline = smoothstep(0.35, 0.5, contour(1));
      return vec4(col.mul(float(1).sub(outline.mul(0.45))), 1);
    }

    // synapse
    const c = shown(vec2(0)).toVar();
    const l = luminance(c).toVar();
    const near = float(1).sub(depthAt(vec2(0))).mul(14).toVar(); // about 2.8 / metres
    const fine = smoothstep(0.05, 0.3, contour(unit)).mul(clamp(near.mul(9), 0.12, 1));
    const halo = smoothstep(0.05, 0.5, contour(unit.mul(3))).mul(0.32);
    const form = smoothstep(0.05, 0.3, slope(unit)).mul(0.5);
    const hue = clamp(c.r.sub(c.b).mul(1.6).add(0.45), 0, 1);
    const glow = mix(vec3(0.12, 0.95, 1), vec3(1, 0.32, 0.72), hue);
    const metres = float(2.8).div(max(near, 0.004));
    const pulse = smoothstep(0.93, 1, sin(metres.mul(0.16).sub(time.mul(1.1)))).mul(smoothstep(140, 20, metres)).mul(0.22);
    const night = mix(vec3(0.015, 0.02, 0.055), vec3(0.1, 0.09, 0.24), l);
    const spark = c.mul(smoothstep(0.75, 1.1, max(c.r, max(c.g, c.b)).sub(min(c.r, min(c.g, c.b))).add(l.mul(0.35))));
    const scan = dot(vec2(fract(px.y.div(unit.mul(3)))), vec2(0.5)).mul(0.08).add(0.94);
    return vec4(clamp(night.add(glow.mul(fine.add(halo).add(form).add(pulse))).add(spark.mul(0.7)).mul(scan), 0, 1), 1);
  })();
}
