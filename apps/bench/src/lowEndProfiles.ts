/**
 * Canonical Low-End Emulation Harness Profiles & Tier Budgets (Part C).
 * Used by both apps/bench UI and apps/bench/scripts/run-low-end-harness.mjs.
 */

export type LowEndProfileId = 'P0' | 'P1' | 'P2';
export type HarnessTier = 'ultra-low' | 'low' | 'medium' | 'high';

export interface LowEndProfileDef {
  id: LowEndProfileId;
  label: string;
  renderer: 'auto' | 'webgl';
  trainer: 'auto' | 'cpu';
  cpuThrottleRate: 1 | 4 | 6;
  viewport: { width: number; height: number; dpr: number };
  tiersToTest: HarnessTier[];
  isEmulatedCpu: boolean;
  notes: string;
}

export interface TierBudgetDef {
  maxDrawCalls: number;
  maxTriangles: number;
  minFps: number;
}

export const TIER_BUDGETS: Record<HarnessTier, TierBudgetDef> = {
  'ultra-low': { maxDrawCalls: 80, maxTriangles: 90_000, minFps: 30 },
  low: { maxDrawCalls: 120, maxTriangles: 150_000, minFps: 30 },
  medium: { maxDrawCalls: 250, maxTriangles: 400_000, minFps: 45 },
  high: { maxDrawCalls: 500, maxTriangles: 900_000, minFps: 60 }
};

export const CANONICAL_SPOT_IDS = [
  'ridge_sunrise',
  'meadow_golden_hour',
  'river_midday',
  'camp_dusk',
  'border_blue_hour'
] as const;

export const LOW_END_PROFILES: Record<LowEndProfileId, LowEndProfileDef> = {
  P0: {
    id: 'P0',
    label: 'RTX 3050 Baseline (Real Hardware)',
    renderer: 'auto',
    trainer: 'auto',
    cpuThrottleRate: 1,
    viewport: { width: 1366, height: 768, dpr: 1 },
    tiersToTest: ['ultra-low', 'low', 'medium'],
    isEmulatedCpu: false,
    notes: 'Real discrete RTX 3050 + Ryzen 7 6800HS, unthrottled (1x CPU).'
  },
  P1: {
    id: 'P1',
    label: 'WebGL2 + 4x CPU Throttle (Emulated Low-End)',
    renderer: 'webgl',
    trainer: 'cpu',
    cpuThrottleRate: 4,
    viewport: { width: 1366, height: 768, dpr: 1 },
    tiersToTest: ['ultra-low', 'low'],
    isEmulatedCpu: true,
    notes: 'Forced WebGL2 renderer + CDP 4x CPU throttle (GPU hardware is NOT throttled by CDP).'
  },
  P2: {
    id: 'P2',
    label: 'WebGL2 + 6x CPU Throttle (Emulated Ultra-Low)',
    renderer: 'webgl',
    trainer: 'cpu',
    cpuThrottleRate: 6,
    viewport: { width: 1366, height: 768, dpr: 1 },
    tiersToTest: ['ultra-low', 'low'],
    isEmulatedCpu: true,
    notes: 'Forced WebGL2 renderer + CDP 6x CPU throttle (GPU hardware is NOT throttled by CDP).'
  }
};
