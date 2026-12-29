import type { BadgeVariant } from './Badge.js';

/**
 * ART_BIBLE shape pairings: status is never carried by hue alone.
 * Validated = check, loss/warning = triangle, leakage/danger = X,
 * data/accent = diamond, attention = concentric ring.
 */
export const BADGE_SYMBOLS: Partial<Record<BadgeVariant, string>> = {
  success: '\u2713',
  warning: '\u25b2',
  danger: '\u2716',
  accent: '\u25c6',
  'accent-cool': '\u25ce',
};

export function getBadgeSymbol(variant: BadgeVariant): string | null {
  return BADGE_SYMBOLS[variant] ?? null;
}

/** Test-val gap above this is treated as leakage/overfitting (danger). */
export const GAP_DANGER_THRESHOLD = 0.15;

/**
 * Symbol for a test-val gap value, matching its danger/success colour so
 * the pass/fail reading never relies on hue alone.
 */
export function getGapSymbol(gap: number): string {
  return gap > GAP_DANGER_THRESHOLD ? BADGE_SYMBOLS.danger! : BADGE_SYMBOLS.success!;
}
