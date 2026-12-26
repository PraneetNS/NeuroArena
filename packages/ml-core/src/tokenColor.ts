/**
 * One colour per token id, the same in the 3D world, the backpack and every panel, so players learn
 * to recognise pieces. Neighbouring ids land far apart on the colour wheel (golden angle).
 */
export const tokenHue = (id: number): number => (id * 137.508) % 360;

/** CSS colour. `light` is 0..100. */
export const tokenColor = (id: number, light = 66, alpha = 1): string => `hsl(${tokenHue(id).toFixed(1)} 85% ${light}% / ${alpha})`;

/** sRGB components 0..1, for shaders and canvas textures. */
export function tokenRgb(id: number, light = 0.66, saturation = 0.85): [number, number, number] {
  const h = tokenHue(id) / 30;
  const a = saturation * Math.min(light, 1 - light);
  const f = (n: number): number => { const k = (n + h) % 12; return light - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return [f(0), f(8), f(4)];
}
