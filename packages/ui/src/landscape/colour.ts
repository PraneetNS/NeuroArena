/** Loss to colour: emerald is low, coral is high. The shader and the legend use the same stops. */
export const RAMP = ['#34D399', '#22D3EE', '#A78BFA', '#FB6A6A'] as const;

export const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255) as [number, number, number];

/** 0 is the lowest loss, 1 the highest. */
export function rampAt(t: number): [number, number, number] {
  const at = Math.min(Math.max(t || 0, 0), 1) * (RAMP.length - 1);
  const i = Math.min(RAMP.length - 2, Math.floor(at));
  const a = rgb(RAMP[i]), b = rgb(RAMP[i + 1]);
  return [0, 1, 2].map((c) => a[c] + (b[c] - a[c]) * (at - i)) as [number, number, number];
}

/** A round loss step (1, 2 or 5 times a power of ten) that gives about `lines` contour lines. */
export function contourStep(range: number, lines = 16): number {
  if (!(range > 0) || !Number.isFinite(range)) return 0.1;
  const rough = range / lines, power = 10 ** Math.floor(Math.log10(rough));
  return power * ([1, 2, 5].find((m) => m * power >= rough * 0.999) ?? 10);
}
