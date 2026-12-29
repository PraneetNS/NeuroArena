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
