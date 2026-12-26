/**
 * Runtime AdaptiveQuality Controller:
 * Monitors a rolling frame-time window and steps QualityTier up/down with hysteresis
 * (no flapping), while strictly respecting a user override from Settings (Auto vs manual tier).
 */

import {
  QualityTier,
  QUALITY_TIER_ORDER,
  QUALITY_TIER_TABLE,
  stepQualityTierDown,
  stepQualityTierUp
} from './qualityTiers.js';

export type AdaptiveQualityMode = 'auto' | QualityTier;

export interface AdaptiveQualityConfig {
  windowSize: number;          // rolling frame-time window size (default 90)
  downgradeFactor: number;     // step down if p50 > targetFrameMs * downgradeFactor (default 1.25)
  upgradeFactor: number;       // clear headroom: p50 < targetFrameMs * upgradeFactor (default 0.72)
  sustainedDowngradeSec: number; // seconds before stepping down (default 3.0)
  sustainedUpgradeSec: number;   // seconds before stepping up (default 6.0)
  cooldownSec: number;           // minimum seconds between tier changes (default 4.0)
}

export interface AdaptiveQualityState {
  mode: AdaptiveQualityMode;
  currentTier: QualityTier;
  recommendedTier: QualityTier;
  currentDpr: number;
  rollingP50Ms: number;
  rollingFps: number;
  lastReason: string;
  transitions: number;
}

/** When the lowest tier is still too slow, resolution goes down these steps before giving up. */
export const RESOLUTION_STEPS = [1, 0.8, 0.64, 0.5] as const;

const STORAGE_MODE_KEY = 'na_quality_override_v1';
/** Where Auto settled last time on this computer: the next visit starts there. */
const SETTLED_KEY = 'na_quality_settled_v1';

function loadSettled(): QualityTier | null {
  try {
    const saved = localStorage.getItem(SETTLED_KEY) as QualityTier;
    return QUALITY_TIER_ORDER.includes(saved) ? saved : null;
  } catch {
    return null;
  }
}

export class AdaptiveQuality {
  private mode: AdaptiveQualityMode = 'auto';
  private recommendedTier: QualityTier;
  private currentTier: QualityTier;
  private config: AdaptiveQualityConfig;
  private onApplyTier: (tier: QualityTier, reason: string) => void;

  private frameTimes: number[] = [];
  private rollingP50Ms = 16.6;
  private badSec = 0;
  private goodSec = 0;
  private cooldownSec = 0;
  private flapMultiplier = 1.0;
  private failedUpgrades = 0;
  private lastTransitionDir: 'up' | 'down' | null = null;
  private lastReason = 'Startup profile';
  private transitions = 0;
  private ceiling: QualityTier | null = null;
  private startCap: QualityTier = 'high';
  private startSamples = 0;
  private startTotalMs = 0;
  private lastMedianAt = 0;
  private resolutionStep = 0;

  constructor(
    recommendedTier: QualityTier,
    onApplyTier: (tier: QualityTier, reason: string) => void,
    config?: Partial<AdaptiveQualityConfig>,
    private onApplyResolution?: (scale: number) => void
  ) {
    this.recommendedTier = recommendedTier;
    this.onApplyTier = onApplyTier;
    this.config = {
      windowSize: config?.windowSize ?? 90,
      downgradeFactor: config?.downgradeFactor ?? 1.25,
      upgradeFactor: config?.upgradeFactor ?? 0.72,
      sustainedDowngradeSec: config?.sustainedDowngradeSec ?? 1.5,
      sustainedUpgradeSec: config?.sustainedUpgradeSec ?? 6.0,
      cooldownSec: config?.cooldownSec ?? 4.0
    };

    const urlTier = this.readUrlTierOverride();
    if (urlTier) {
      this.mode = urlTier;
      this.currentTier = urlTier;
      this.lastReason = `URL override (?tier=${urlTier})`;
    } else {
      const saved = this.loadSavedMode();
      this.mode = saved;
      const settled = saved === 'auto' ? loadSettled() : null;
      if (settled) this.startSamples = 60; // known from measured frames; the slow first second says nothing new
      this.currentTier = saved === 'auto' ? settled ?? stepQualityTierDown(recommendedTier) ?? recommendedTier : saved;
      this.lastReason = saved === 'auto' ? `Auto (${recommendedTier})` : `User override (${saved})`;
    }
  }

  private readUrlTierOverride(): QualityTier | null {
    if (typeof window === 'undefined' || !window.location?.search) return null;
    try {
      const raw = new URLSearchParams(window.location.search).get('tier');
      if (raw === 'ultra-low' || raw === 'low' || raw === 'medium' || raw === 'high') {
        return raw;
      }
    } catch {}
    return null;
  }

  private loadSavedMode(): AdaptiveQualityMode {
    if (typeof localStorage === 'undefined') return 'auto';
    try {
      const raw = localStorage.getItem(STORAGE_MODE_KEY);
      if (raw === 'auto' || raw === 'ultra-low' || raw === 'low' || raw === 'medium' || raw === 'high') {
        return raw;
      }
    } catch {}
    return 'auto';
  }

  private persistMode(): void {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(STORAGE_MODE_KEY, this.mode);
    } catch {}
  }

  /** The highest level Auto may climb to. Without it, the recommendation is the limit. */
  public setCeiling(tier: QualityTier): void {
    this.ceiling = tier;
  }

  public setRecommendation(tier: QualityTier): void {
    this.recommendedTier = tier;
  }

  public lowerForTraining(): boolean {
    if (this.mode !== 'auto') return false;
    const lower = stepQualityTierDown(this.currentTier);
    if (!lower) return false;
    this.applyTransition(lower, 'down', 'training frame budget');
    return true;
  }

  /**
   * The first 60 frames pick where Auto starts. They include one-off shader compiling, so this is no lasting
   * ceiling: later, measured frame times alone decide whether to climb.
   */
  public recordMainThreadCost(ms: number): void {
    if (this.startSamples >= 60) return;
    this.startSamples++;
    this.startTotalMs += ms;
    if (this.startSamples === 60) {
      const average = this.startTotalMs / 60;
      this.startCap = average > 25 ? 'ultra-low' : average > 12 ? 'low' : 'high';
      if (this.mode === 'auto' && QUALITY_TIER_ORDER.indexOf(this.currentTier) > QUALITY_TIER_ORDER.indexOf(this.startCap)) {
        this.applyTransition(this.startCap, 'down', 'startup main-thread frame cost');
      }
    }
  }

  public getMode(): AdaptiveQualityMode {
    return this.mode;
  }

  public getCurrentTier(): QualityTier {
    return this.currentTier;
  }

  public setMode(mode: AdaptiveQualityMode): void {
    this.mode = mode;
    this.persistMode();
    this.badSec = 0;
    this.goodSec = 0;
    this.cooldownSec = 0;
    this.flapMultiplier = 1.0;
    this.failedUpgrades = 0;
    if (this.resolutionStep > 0) this.applyResolutionStep(0);

    const provisional = stepQualityTierDown(this.recommendedTier) ?? this.recommendedTier;
    const autoTarget = QUALITY_TIER_ORDER[Math.min(QUALITY_TIER_ORDER.indexOf(provisional), QUALITY_TIER_ORDER.indexOf(this.startCap))];
    const target = mode === 'auto' ? autoTarget : mode;
    if (target !== this.currentTier) {
      this.currentTier = target;
      this.lastReason = mode === 'auto' ? `Auto reset (${target})` : `Manual override (${target})`;
      this.onApplyTier(this.currentTier, this.lastReason);
    }
  }

  /**
   * Call once per rendered frame with delta seconds and raw frame time in ms.
   */
  public update(dtSec: number, frameTimeMs: number): void {
    if (!Number.isFinite(frameTimeMs) || frameTimeMs <= 0 || frameTimeMs > 2000) return;

    this.frameTimes.push(frameTimeMs);
    if (this.frameTimes.length > this.config.windowSize) {
      this.frameTimes.shift();
    }

    this.lastMedianAt += dtSec;
    if (this.lastMedianAt >= 0.1) {
      this.lastMedianAt = 0;
      const sorted = [...this.frameTimes].sort((a, b) => a - b);
      this.rollingP50Ms = sorted[Math.floor(sorted.length * 0.5)] || frameTimeMs;
    }

    // Respect user override: never auto-switch when manual tier is selected
    if (this.mode !== 'auto') return;
    if (this.frameTimes.length < 12) return;

    if (this.cooldownSec > 0) {
      this.cooldownSec = Math.max(0, this.cooldownSec - dtSec);
      return;
    }

    const spec = QUALITY_TIER_TABLE[this.currentTier];
    const targetMs = 1000 / spec.targetFps;
    const downThreshold = targetMs * this.config.downgradeFactor;
    // Going up is judged by what the next tier must deliver: 40 fps is plenty for ultra-low but not for low.
    const next = this.resolutionStep > 0 ? null : stepQualityTierUp(this.currentTier);
    const upTargetMs = next ? 1000 / QUALITY_TIER_TABLE[next].targetFps : targetMs;
    const upThreshold = upTargetMs * this.config.upgradeFactor;

    if (this.rollingP50Ms > downThreshold) {
      this.badSec += dtSec;
      this.goodSec = 0;
      if (this.badSec >= this.config.sustainedDowngradeSec) {
        const lower = stepQualityTierDown(this.currentTier);
        if (lower) {
          if (this.lastTransitionDir === 'up') this.failedUpgrades++;
          this.applyTransition(lower, 'down', `p50 ${this.rollingP50Ms.toFixed(1)}ms > ${downThreshold.toFixed(1)}ms`);
        } else if (this.resolutionStep < RESOLUTION_STEPS.length - 1) {
          this.applyResolutionStep(this.resolutionStep + 1);
        }
        this.badSec = 0;
      }
    } else if (this.rollingP50Ms < upTargetMs * 1.05) {
      // A 60 Hz screen never shows frames faster than the target, so holding it exactly also counts,
      // but only as half the evidence, and each upgrade that turned out too slow makes it count less.
      this.goodSec += this.rollingP50Ms < upThreshold ? dtSec : dtSec / (2 * 4 ** this.failedUpgrades);
      this.badSec = 0;
      if (this.goodSec >= this.config.sustainedUpgradeSec) {
        const higher = stepQualityTierUp(this.currentTier);
        if (this.resolutionStep > 0) this.applyResolutionStep(this.resolutionStep - 1);
        else if (higher && QUALITY_TIER_ORDER.indexOf(higher) <= QUALITY_TIER_ORDER.indexOf(this.ceiling ?? this.recommendedTier)) {
          this.applyTransition(higher, 'up', `p50 ${this.rollingP50Ms.toFixed(1)}ms holds ${upTargetMs.toFixed(1)}ms`);
        }
        this.goodSec = 0;
      }
    } else {
      // Inside hysteresis band: decay timers gently
      this.badSec = Math.max(0, this.badSec - dtSec * 0.5);
      this.goodSec = Math.max(0, this.goodSec - dtSec * 0.5);
    }
  }

  private applyResolutionStep(step: number): void {
    const up = step < this.resolutionStep;
    if (up) this.flapMultiplier = Math.min(4, this.flapMultiplier * 1.75);
    this.resolutionStep = step;
    this.frameTimes = [];
    this.cooldownSec = up ? this.config.cooldownSec * this.flapMultiplier : 1;
    this.lastReason = `Resolution ${Math.round(RESOLUTION_STEPS[step] * 100)}%`;
    this.onApplyResolution?.(RESOLUTION_STEPS[step]);
  }

  private applyTransition(nextTier: QualityTier, dir: 'up' | 'down', detail: string): void {
    if (this.lastTransitionDir && this.lastTransitionDir !== dir) {
      this.flapMultiplier = Math.min(4.0, this.flapMultiplier * 1.75);
    }
    this.lastTransitionDir = dir;
    const prev = this.currentTier;
    this.currentTier = nextTier;
    this.frameTimes = [];
    this.transitions++;
    try { localStorage.setItem(SETTLED_KEY, nextTier); } catch { /* private window */ }
    this.cooldownSec = this.config.cooldownSec * this.flapMultiplier;
    this.lastReason = `Auto ${prev} → ${nextTier} (${detail})`;
    this.onApplyTier(nextTier, this.lastReason);
  }

  public getState(): AdaptiveQualityState {
    const spec = QUALITY_TIER_TABLE[this.currentTier];
    return {
      mode: this.mode,
      currentTier: this.currentTier,
      recommendedTier: this.recommendedTier,
      currentDpr: spec.renderScale * RESOLUTION_STEPS[this.resolutionStep],
      rollingP50Ms: Number(this.rollingP50Ms.toFixed(2)),
      rollingFps: this.rollingP50Ms > 0 ? Math.round(1000 / this.rollingP50Ms) : 60,
      lastReason: this.lastReason,
      transitions: this.transitions
    };
  }
}
