/**
 * Real-time Terrain Engine & Environment Diagnostics Overlay:
 * - Header with active GPU name and WebGPU/WebGL2 backend indicator
 * - FPS counter with dynamic color coding
 * - Total draw calls & triangle budgets (< 800 draw calls, < 2M triangles, < 1GB VRAM)
 * - Per-feature breakdown (Terrain, Grass, Foliage, Water, Post-Processing)
 * - Time of day & Golden hour status
 * - Quality tier controls (Low / Medium / High)
 * - Preferred GPU settings (Auto / High Performance / Low Power) persisted in localStorage
 * - Free-Fly Camera telemetry
 */

import { QualityTier, EnvironmentStats } from '@na/engine';
import {
  GpuPreference,
  getPreferredGpuSetting,
  setPreferredGpuSetting
} from './capability.js';

export interface OverlayStatsData extends EnvironmentStats {
  activeChunks: number;
  visibleChunks?: number;
  backendName?: string;
  gpuName?: string;
  gpuPowerPreference?: string;
  isFreeFly: boolean;
  cameraPos: { x: number; y: number; z: number };
  groundHeight: number;
  governorStatus?: string;
  forcedOverridesLabel?: string;
  shardsVisible?: number;
  shardsTotal?: number;
}

export class TerrainStatsOverlay {
  public root: HTMLElement;
  private onQualityChange: (tier: QualityTier | 'auto') => void;
  private onToggleFreeFly: () => void;
  private onOpenDebugPanel?: () => void;
  private onOpenBenchmark?: () => void;
  private onGpuPreferenceChange?: (pref: GpuPreference) => void;

  private fpsValEl!: HTMLElement;
  private gpuNameEl!: HTMLElement;
  private drawCallsValEl!: HTMLElement;
  private trisValEl!: HTMLElement;
  private memValEl!: HTMLElement;
  private chunksValEl!: HTMLElement;
  private camModeBtn!: HTMLButtonElement;
  private posValEl!: HTMLElement;
  private groundValEl!: HTMLElement;
  private timeValEl!: HTMLElement;
  private governorValEl!: HTMLElement;

  // Per-feature breakdown elements
  private featTerrainEl!: HTMLElement;
  private featGrassEl!: HTMLElement;
  private featFoliageEl!: HTMLElement;
  private featWaterEl!: HTMLElement;
  private featPostEl!: HTMLElement;
  private featShardsEl!: HTMLElement;

  private btnAuto!: HTMLButtonElement;
  private btnLow!: HTMLButtonElement;
  private btnMed!: HTMLButtonElement;
  private btnHigh!: HTMLButtonElement;

  // Preferred GPU buttons
  private btnGpuAuto!: HTMLButtonElement;
  private btnGpuHigh!: HTMLButtonElement;
  private btnGpuLow!: HTMLButtonElement;
  private initialGpuPref: GpuPreference;
  private lastHudUpdateMs = 0;
  private lastFpsVal = -1;
  private lastDcVal = -1;
  private lastTrisK = -1;
  private lastTimeMin = -1;
  private lastPosKey = '';

  constructor(
    parent: HTMLElement,
    callbacks: {
      onQualityChange: (tier: QualityTier | 'auto') => void;
      onToggleFreeFly: () => void;
      onOpenDebugPanel?: () => void;
      onOpenBenchmark?: () => void;
      onGpuPreferenceChange?: (pref: GpuPreference) => void;
    }
  ) {
    this.onQualityChange = callbacks.onQualityChange;
    this.onToggleFreeFly = callbacks.onToggleFreeFly;
    this.onOpenDebugPanel = callbacks.onOpenDebugPanel;
    this.onOpenBenchmark = callbacks.onOpenBenchmark;
    this.onGpuPreferenceChange = callbacks.onGpuPreferenceChange;

    this.initialGpuPref = getPreferredGpuSetting();

    this.root = document.createElement('div');
    this.root.id = 'terrain-stats-overlay';
    this.root.style.cssText = `
      position: absolute;
      top: 1rem;
      left: 1rem;
      z-index: 999;
      pointer-events: auto;
      font-family: var(--na-font-mono, 'IBM Plex Mono', monospace);
      width: 350px;
      user-select: none;
    `;
    parent.appendChild(this.root);

    this.render();
  }

  private render(): void {
    const currentPref = getPreferredGpuSetting();

    this.root.innerHTML = `
      <div style="background: rgba(7, 10, 15, 0.92); backdrop-filter: blur(14px); border: 1px solid var(--na-line, #232B36); border-radius: 6px; padding: 0.85rem; box-shadow: 0 8px 32px rgba(0,0,0,0.65); display: flex; flex-direction: column; gap: 0.6rem; color: #E6EDF3;">
        
        <!-- Header with Active GPU Name -->
        <div style="display: flex; flex-direction: column; gap: 0.25rem; border-bottom: 1px solid rgba(255, 255, 255, 0.1); padding-bottom: 0.4rem;">
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <div style="font-weight: 700; font-size: 0.8rem; color: var(--na-accent, #22D3EE); letter-spacing: 0.05em; display: flex; align-items: center; gap: 0.4rem;">
              <span style="width: 7px; height: 7px; border-radius: 50%; background: var(--na-accent, #22D3EE); box-shadow: 0 0 6px var(--na-accent, #22D3EE); display: inline-block;"></span>
              ENGINE DIAGNOSTICS <span id="stat-backend" style="font-size: 0.65rem; color: var(--na-accent-cool, #A78BFA); padding: 1px 4px; background: rgba(167, 139, 250, 0.15); border-radius: 3px;">WebGPU</span>
            </div>
            <div style="display: flex; align-items: center; gap: 8px;">
              <span id="stat-time" style="font-size: 0.72rem; color: #cbd5e1;">18:12</span>
              <span id="stat-fps" style="font-size: 0.95rem; font-weight: 700; color: #34D399;">60 FPS</span>
            </div>
          </div>
          <!-- Active GPU Name Display -->
          <div style="font-size: 0.66rem; display: flex; align-items: center; gap: 0.35rem; overflow: hidden;">
            <span style="color: #93A1B0; font-size: 0.58rem; text-transform: uppercase;">ACTIVE GPU:</span>
            <span id="stat-gpu-name" style="color: #A78BFA; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="Active GPU Device">Detecting GPU...</span>
          </div>
          <div id="stat-overrides" style="display: none; font-size: 0.6rem; color: #22D3EE; background: rgba(34, 211, 238, 0.14); border: 1px solid rgba(34, 211, 238, 0.35); padding: 2px 6px; border-radius: 3px; font-family: monospace;"></div>
        </div>

        <!-- Preferred GPU Option (Persisted in localStorage) -->
        <div style="display: flex; flex-direction: column; gap: 0.25rem;">
          <div style="display: flex; justify-content: space-between; font-size: 0.65rem; color: #93A1B0; text-transform: uppercase;">
            <span>Preferred GPU</span>
            <span style="color: #A78BFA; font-size: 0.6rem;">Persisted (localStorage)</span>
          </div>
          <div style="display: flex; gap: 0.35rem;">
            <button id="gpu-btn-auto" class="tier-btn" style="flex: 1; padding: 0.28rem; font-size: 0.68rem; font-family: inherit; border-radius: 4px; border: 1px solid #232B36; background: #161B22; color: #93A1B0; cursor: pointer;">Auto</button>
            <button id="gpu-btn-high" class="tier-btn" style="flex: 1; padding: 0.28rem; font-size: 0.68rem; font-family: inherit; border-radius: 4px; border: 1px solid #232B36; background: #161B22; color: #93A1B0; cursor: pointer;">High Perf</button>
            <button id="gpu-btn-low" class="tier-btn" style="flex: 1; padding: 0.28rem; font-size: 0.68rem; font-family: inherit; border-radius: 4px; border: 1px solid #232B36; background: #161B22; color: #93A1B0; cursor: pointer;">Low Power</button>
          </div>
          <div id="gpu-reload-prompt" style="display: none; font-size: 0.62rem; color: #22D3EE; background: rgba(34, 211, 238, 0.12); border: 1px solid rgba(34, 211, 238, 0.3); padding: 3px 6px; border-radius: 3px; align-items: center; justify-content: space-between; margin-top: 2px;">
            <span>GPU preference saved. Reload to apply.</span>
            <button id="gpu-reload-btn" style="background: #22D3EE; color: #070A0F; border: none; border-radius: 2px; font-size: 0.6rem; font-weight: 700; padding: 1px 6px; cursor: pointer;">Reload</button>
          </div>
        </div>

        <!-- Renderer Backend Switch (Auto / WebGPU / WebGL) -->
        <div style="display: flex; flex-direction: column; gap: 0.25rem;">
          <div style="display: flex; justify-content: space-between; font-size: 0.65rem; color: #93A1B0; text-transform: uppercase;">
            <span>3D Renderer Backend</span>
            <span style="color: #A78BFA; font-size: 0.6rem;">Persisted (localStorage)</span>
          </div>
          <div style="display: flex; gap: 0.35rem;">
            <button id="backend-btn-auto" class="tier-btn" style="flex: 1; padding: 0.28rem; font-size: 0.68rem; font-family: inherit; border-radius: 4px; border: 1px solid #232B36; background: #161B22; color: #93A1B0; cursor: pointer;">Auto</button>
            <button id="backend-btn-webgpu" class="tier-btn" style="flex: 1; padding: 0.28rem; font-size: 0.68rem; font-family: inherit; border-radius: 4px; border: 1px solid #232B36; background: #161B22; color: #93A1B0; cursor: pointer;">WebGPU</button>
            <button id="backend-btn-webgl" class="tier-btn" style="flex: 1; padding: 0.28rem; font-size: 0.68rem; font-family: inherit; border-radius: 4px; border: 1px solid #232B36; background: #161B22; color: #93A1B0; cursor: pointer;">WebGL</button>
          </div>
        </div>

        <!-- Quality Tiers -->
        <div style="display: flex; flex-direction: column; gap: 0.25rem;">
          <div style="display: flex; justify-content: space-between; font-size: 0.65rem; color: #93A1B0; text-transform: uppercase;">
            <span>Quality Governor</span>
            <span id="stat-budget-label" style="color: #A78BFA;">Auto (DPR & Effects)</span>
          </div>
          <div style="display: flex; gap: 0.35rem;">
            <button id="tier-auto" class="tier-btn" style="flex: 1; padding: 0.28rem; font-size: 0.68rem; font-family: inherit; border-radius: 4px; border: 1px solid #A78BFA; background: rgba(167, 139, 250, 0.2); color: #A78BFA; font-weight: 600; cursor: pointer;">Auto</button>
            <button id="tier-low" class="tier-btn" style="flex: 1; padding: 0.28rem; font-size: 0.68rem; font-family: inherit; border-radius: 4px; border: 1px solid #232B36; background: #161B22; color: #93A1B0; cursor: pointer;">Low</button>
            <button id="tier-med" class="tier-btn" style="flex: 1; padding: 0.28rem; font-size: 0.68rem; font-family: inherit; border-radius: 4px; border: 1px solid #232B36; background: #161B22; color: #93A1B0; cursor: pointer;">Med</button>
            <button id="tier-high" class="tier-btn" style="flex: 1; padding: 0.28rem; font-size: 0.68rem; font-family: inherit; border-radius: 4px; border: 1px solid #232B36; background: #161B22; color: #93A1B0; cursor: pointer;">High</button>
          </div>
          <div id="stat-governor" style="font-size: 0.62rem; color: #A78BFA; background: rgba(167, 139, 250, 0.1); border: 1px solid rgba(167, 139, 250, 0.25); padding: 2px 6px; border-radius: 3px; font-family: monospace;">
            Auto: Monitoring Frame Times
          </div>
        </div>

        <!-- Overall Budget Grid -->
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.4rem; background: #0D1117; padding: 0.5rem; border-radius: 4px; border: 1px solid #232B36; font-size: 0.7rem;">
          <div>
            <div style="color: #93A1B0; font-size: 0.62rem;">TOTAL DRAW CALLS</div>
            <div id="stat-drawcalls" style="color: #E6EDF3; font-weight: 700;">-- / 800</div>
          </div>
          <div>
            <div style="color: #93A1B0; font-size: 0.62rem;">TOTAL TRIANGLES</div>
            <div id="stat-tris" style="color: #E6EDF3; font-weight: 700;">-- / 2.0M</div>
          </div>
          <div>
            <div style="color: #93A1B0; font-size: 0.62rem;">CHUNKS (RAM / VISIBLE)</div>
            <div id="stat-chunks" style="color: #A78BFA; font-weight: 700;">--</div>
          </div>
          <div>
            <div style="color: #93A1B0; font-size: 0.62rem;">EST. GPU MEMORY</div>
            <div id="stat-mem" style="color: #22D3EE; font-weight: 700;">-- MB / 1GB</div>
          </div>
        </div>

        <!-- Per-Frame Cost Breakdown Table -->
        <div style="background: #0D1117; padding: 0.45rem; border-radius: 4px; border: 1px solid #232B36; font-size: 0.65rem;">
          <div style="color: #93A1B0; font-weight: 600; margin-bottom: 0.25rem; text-transform: uppercase;">Per-Frame Render Breakdown</div>
          <div style="display: flex; justify-content: space-between; border-bottom: 1px dashed rgba(255,255,255,0.06); padding: 2px 0;">
            <span style="color: #93A1B0;">Terrain Surface (Separate Meshes)</span>
            <span id="feat-terrain" style="color: #E6EDF3;">--</span>
          </div>
          <div style="display: flex; justify-content: space-between; border-bottom: 1px dashed rgba(255,255,255,0.06); padding: 2px 0;">
            <span style="color: #93A1B0;">Terrain Skirts (12m extruded)</span>
            <span style="color: #A78BFA;">0 DC (baked in chunk geom)</span>
          </div>
          <div style="display: flex; justify-content: space-between; border-bottom: 1px dashed rgba(255,255,255,0.06); padding: 2px 0;">
            <span style="color: #93A1B0;">Sky & Atmosphere Dome</span>
            <span style="color: #22D3EE;">1.5k tris (1 DC)</span>
          </div>
          <div style="display: flex; justify-content: space-between; border-bottom: 1px dashed rgba(255,255,255,0.06); padding: 2px 0;">
            <span style="color: #93A1B0;">GPU Grass Blades (Instanced)</span>
            <span id="feat-grass" style="color: #34D399;">--</span>
          </div>
          <div style="display: flex; justify-content: space-between; border-bottom: 1px dashed rgba(255,255,255,0.06); padding: 2px 0;">
            <span style="color: #93A1B0;">Foliage & Boulders (Instanced)</span>
            <span id="feat-foliage" style="color: #22D3EE;">--</span>
          </div>
          <div style="display: flex; justify-content: space-between; border-bottom: 1px dashed rgba(255,255,255,0.06); padding: 2px 0;">
            <span style="color: #93A1B0;">Water Plane (Reflective)</span>
            <span id="feat-water" style="color: #A78BFA;">--</span>
          </div>
          <div style="display: flex; justify-content: space-between; border-bottom: 1px dashed rgba(255,255,255,0.06); padding: 2px 0;">
            <span style="color: #93A1B0;">Instanced Shards (Culling)</span>
            <span id="feat-shards" style="color: #A78BFA;">-- vis</span>
          </div>
          <div style="display: flex; justify-content: space-between; padding: 2px 0;">
            <span style="color: #93A1B0;">Post-Processing & Other</span>
            <span id="feat-post" style="color: #C084FC;">--</span>
          </div>
        </div>

        <!-- Camera Mode & Debug Controls -->
        <div style="display: flex; gap: 0.35rem;">
          <button id="toggle-freefly-btn" style="flex: 3; padding: 0.35rem; font-size: 0.7rem; font-weight: 600; font-family: inherit; border-radius: 4px; border: 1px solid #36414F; background: #161B22; color: #E6EDF3; cursor: pointer; text-align: center;">
            [F] 3rd-Person Orbit
          </button>
          <button id="btn-benchmark" style="flex: 3; padding: 0.35rem; font-size: 0.7rem; font-weight: 600; font-family: inherit; border-radius: 4px; border: 1px solid #A78BFA; background: rgba(167, 139, 250, 0.18); color: #A78BFA; cursor: pointer; text-align: center;">
            [B] Benchmark
          </button>
          <button id="open-debug-btn" style="flex: 2; padding: 0.35rem; font-size: 0.7rem; font-weight: 600; font-family: inherit; border-radius: 4px; border: 1px solid var(--na-accent, #22D3EE); background: rgba(34, 211, 238, 0.15); color: var(--na-accent, #22D3EE); cursor: pointer;">
            [G] Debug
          </button>
        </div>

        <!-- Telemetry -->
        <div style="display: flex; justify-content: space-between; font-size: 0.65rem; color: #93A1B0; border-top: 1px solid #232B36; padding-top: 0.35rem;">
          <div>POS: <span id="stat-pos" style="color: #E6EDF3; font-weight: 600;">(0, 0, 0)</span></div>
          <div>ALT: <span id="stat-ground" style="color: #34D399; font-weight: 600;">-- m</span></div>
        </div>
      </div>
    `;

    this.fpsValEl = this.root.querySelector('#stat-fps')!;
    this.gpuNameEl = this.root.querySelector('#stat-gpu-name')!;
    this.timeValEl = this.root.querySelector('#stat-time')!;
    this.drawCallsValEl = this.root.querySelector('#stat-drawcalls')!;
    this.trisValEl = this.root.querySelector('#stat-tris')!;
    this.memValEl = this.root.querySelector('#stat-mem')!;
    this.chunksValEl = this.root.querySelector('#stat-chunks')!;
    this.camModeBtn = this.root.querySelector('#toggle-freefly-btn')!;
    this.posValEl = this.root.querySelector('#stat-pos')!;
    this.groundValEl = this.root.querySelector('#stat-ground')!;

    this.featTerrainEl = this.root.querySelector('#feat-terrain')!;
    this.featGrassEl = this.root.querySelector('#feat-grass')!;
    this.featFoliageEl = this.root.querySelector('#feat-foliage')!;
    this.featWaterEl = this.root.querySelector('#feat-water')!;
    this.featPostEl = this.root.querySelector('#feat-post')!;
    this.featShardsEl = this.root.querySelector('#feat-shards')!;
    this.governorValEl = this.root.querySelector('#stat-governor')!;

    this.btnAuto = this.root.querySelector('#tier-auto')!;
    this.btnLow = this.root.querySelector('#tier-low')!;
    this.btnMed = this.root.querySelector('#tier-med')!;
    this.btnHigh = this.root.querySelector('#tier-high')!;

    this.btnAuto.onclick = () => this.pickTier('auto');
    this.btnLow.onclick = () => this.pickTier('low');
    this.btnMed.onclick = () => this.pickTier('medium');
    this.btnHigh.onclick = () => this.pickTier('high');

    // Benchmark Button
    const benchBtn = this.root.querySelector('#btn-benchmark') as HTMLButtonElement;
    if (benchBtn && this.onOpenBenchmark) {
      benchBtn.onclick = () => this.onOpenBenchmark!();
    }

    // GPU Preference buttons
    const savedBackend = (localStorage.getItem('na_renderer_backend_v1') || 'auto') as 'auto' | 'webgpu' | 'webgl';
    const bAuto = this.root.querySelector('#backend-btn-auto') as HTMLButtonElement | null;
    const bGpu = this.root.querySelector('#backend-btn-webgpu') as HTMLButtonElement | null;
    const bGl = this.root.querySelector('#backend-btn-webgl') as HTMLButtonElement | null;
    const reloadBanner = this.root.querySelector('#gpu-reload-prompt') as HTMLElement | null;
    const updateBackendVisuals = (active: 'auto' | 'webgpu' | 'webgl') => {
      [
        { btn: bAuto, id: 'auto' },
        { btn: bGpu, id: 'webgpu' },
        { btn: bGl, id: 'webgl' }
      ].forEach(({ btn, id }) => {
        if (!btn) return;
        const isOn = id === active;
        btn.style.borderColor = isOn ? '#A78BFA' : '#232B36';
        btn.style.background = isOn ? 'rgba(167, 139, 250, 0.2)' : '#161B22';
        btn.style.color = isOn ? '#A78BFA' : '#93A1B0';
        btn.style.fontWeight = isOn ? '600' : '400';
      });
    };
    const setBackend = (pref: 'auto' | 'webgpu' | 'webgl') => {
      localStorage.setItem('na_renderer_backend_v1', pref);
      updateBackendVisuals(pref);
      if (reloadBanner) reloadBanner.style.display = 'flex';
    };
    bAuto?.addEventListener('click', () => setBackend('auto'));
    bGpu?.addEventListener('click', () => setBackend('webgpu'));
    bGl?.addEventListener('click', () => setBackend('webgl'));
    updateBackendVisuals(savedBackend);
    this.btnGpuAuto = this.root.querySelector('#gpu-btn-auto')!;
    this.btnGpuHigh = this.root.querySelector('#gpu-btn-high')!;
    this.btnGpuLow = this.root.querySelector('#gpu-btn-low')!;

    this.btnGpuAuto.onclick = () => this.selectGpuPref('auto');
    this.btnGpuHigh.onclick = () => this.selectGpuPref('high-performance');
    this.btnGpuLow.onclick = () => this.selectGpuPref('low-power');

    this.applyGpuPrefUI(currentPref);

    this.root.querySelector('#gpu-reload-btn')?.addEventListener('click', () => {
      window.location.reload();
    });

    this.camModeBtn.onclick = () => this.onToggleFreeFly();

    const debugBtn = this.root.querySelector('#open-debug-btn') as HTMLButtonElement;
    if (debugBtn && this.onOpenDebugPanel) {
      debugBtn.onclick = () => this.onOpenDebugPanel!();
    }
  }

  public selectGpuPref(pref: GpuPreference): void {
    setPreferredGpuSetting(pref);
    this.applyGpuPrefUI(pref);

    const reloadPrompt = this.root.querySelector('#gpu-reload-prompt') as HTMLElement;
    if (reloadPrompt) {
      if (pref !== this.initialGpuPref) {
        reloadPrompt.style.display = 'flex';
      } else {
        reloadPrompt.style.display = 'none';
      }
    }

    if (this.onGpuPreferenceChange) {
      this.onGpuPreferenceChange(pref);
    }
  }

  private applyGpuPrefUI(pref: GpuPreference): void {
    const list = [
      { btn: this.btnGpuAuto, p: 'auto' },
      { btn: this.btnGpuHigh, p: 'high-performance' },
      { btn: this.btnGpuLow, p: 'low-power' }
    ];

    for (const item of list) {
      if (item.p === pref) {
        item.btn.style.border = '1px solid #A78BFA';
        item.btn.style.background = 'rgba(167, 139, 250, 0.2)';
        item.btn.style.color = '#A78BFA';
        item.btn.style.fontWeight = '700';
      } else {
        item.btn.style.border = '1px solid #232B36';
        item.btn.style.background = '#161B22';
        item.btn.style.color = '#93A1B0';
        item.btn.style.fontWeight = '400';
      }
    }
  }

  public setVisible(visible: boolean): void {
    this.root.style.display = visible ? 'flex' : 'none';
  }

  public isVisible(): boolean {
    return this.root.style.display !== 'none';
  }

  /** A click on one of the buttons. */
  private pickTier(tier: QualityTier | 'auto'): void {
    this.selectTier(tier);
    this.onQualityChange(tier);
  }

  /** Only shows which level is chosen. Reporting it back as a choice would restart Auto at every step it takes. */
  public selectTier(tier: QualityTier | 'auto'): void {
    const buttons = [
      { btn: this.btnAuto, t: 'auto' },
      { btn: this.btnLow, t: 'low' },
      { btn: this.btnMed, t: 'medium' },
      { btn: this.btnHigh, t: 'high' }
    ];

    for (const b of buttons) {
      if (b.t === tier) {
        b.btn.style.border = '1px solid #A78BFA';
        b.btn.style.background = 'rgba(167, 139, 250, 0.25)';
        b.btn.style.color = '#A78BFA';
        b.btn.style.fontWeight = '600';
      } else {
        b.btn.style.border = '1px solid #232B36';
        b.btn.style.background = '#161B22';
        b.btn.style.color = '#93A1B0';
        b.btn.style.fontWeight = '400';
      }
    }

    const budgetLabel = this.root.querySelector('#stat-budget-label');
    if (budgetLabel) {
      if (tier === 'ultra-low') budgetLabel.textContent = 'Budget: 70 DC | 90k Tris | DPR 0.65 | 30 fps';
      else if (tier === 'low') budgetLabel.textContent = 'Budget: 120 DC | 150k Tris | DPR 0.75';
      else if (tier === 'medium') budgetLabel.textContent = 'Budget: 250 DC | 400k Tris | DPR 1.0';
      else if (tier === 'high') budgetLabel.textContent = 'Budget: 500 DC | 900k Tris | DPR 1.0';
      else budgetLabel.textContent = 'Auto (Governor: DPR & Effects)';
    }
  }

  public update(stats: OverlayStatsData): void {
    const nowMs = performance.now();
    if (nowMs - this.lastHudUpdateMs < 200) return;
    this.lastHudUpdateMs = nowMs;

    // Governor status readout in HUD
    if (this.governorValEl && stats.governorStatus) {
      this.governorValEl.textContent = stats.governorStatus;
    }

    // Active GPU Name in header
    if (this.gpuNameEl && stats.gpuName && this.gpuNameEl.textContent !== stats.gpuName) {
      this.gpuNameEl.textContent = stats.gpuName;
      this.gpuNameEl.title = `${stats.gpuName} (${stats.backendName || 'WebGPU'})`;
    }

    // FPS Color (only touch DOM on value change)
    if (stats.fps !== this.lastFpsVal) {
      this.lastFpsVal = stats.fps;
      this.fpsValEl.textContent = `${stats.fps} FPS`;
      if (stats.fps >= 55) {
        this.fpsValEl.style.color = '#34D399';
      } else if (stats.fps >= 30) {
        this.fpsValEl.style.color = '#FBBF24';
      } else {
        this.fpsValEl.style.color = '#FB6A6A';
      }
    }

    // Time of day format (only touch DOM when minute changes)
    const h = Math.floor(stats.timeOfDayHours);
    const m = Math.floor((stats.timeOfDayHours - h) * 60);
    const totalMin = h * 60 + m + (stats.isGoldenHour ? 10000 : 0);
    if (totalMin !== this.lastTimeMin) {
      this.lastTimeMin = totalMin;
      const timeStr = `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
      this.timeValEl.textContent = stats.isGoldenHour ? `${timeStr} 🌅` : timeStr;
    }

    // Backend indicator
    const backendEl = this.root.querySelector('#stat-backend');
    if (backendEl && stats.backendName) {
      backendEl.textContent = stats.backendName;
    }

    // Forced URL overrides badge (?tier=, ?renderer=, ?trainer=)
    const ovEl = this.root.querySelector('#stat-overrides') as HTMLElement | null;
    if (ovEl) {
      if (stats.forcedOverridesLabel) {
        ovEl.style.display = 'block';
        ovEl.textContent = `FORCED: ${stats.forcedOverridesLabel}`;
      } else {
        ovEl.style.display = 'none';
      }
    }

    // Overall metrics & budgets
    const tierBudget =
      stats.qualityTier === 'ultra-low'
        ? { dc: 70, tris: 90000 }
        : stats.qualityTier === 'low'
          ? { dc: 120, tris: 150000 }
          : stats.qualityTier === 'medium'
            ? { dc: 250, tris: 400000 }
            : { dc: 500, tris: 900000 };
    const trisK = Math.round(stats.totalTriangles / 1000);
    if (stats.drawCalls !== this.lastDcVal) {
      this.lastDcVal = stats.drawCalls;
      this.drawCallsValEl.textContent = `${stats.drawCalls} / ${tierBudget.dc}`;
      this.drawCallsValEl.style.color = stats.drawCalls <= tierBudget.dc ? '#E6EDF3' : '#FB6A6A';
    }
    if (trisK !== this.lastTrisK) {
      this.lastTrisK = trisK;
      this.trisValEl.textContent = `${trisK}k / ${(tierBudget.tris / 1000).toFixed(0)}k`;
      this.trisValEl.style.color = stats.totalTriangles <= tierBudget.tris ? '#E6EDF3' : '#FB6A6A';
    }

    const visible = stats.visibleChunks || stats.terrainDrawCalls;
    this.chunksValEl.textContent = `${stats.activeChunks} RAM (${visible} vis)`;
    this.memValEl.textContent = `${stats.gpuMemoryMB} MB / 1GB`;

    // Per-feature cost breakdown
    this.featTerrainEl.textContent = `${(stats.terrainTris / 1000).toFixed(0)}k tris (${stats.terrainDrawCalls} DC)`;
    this.featGrassEl.textContent = `${stats.grassBlades.toLocaleString()} blades, ${(stats.grassTris / 1000).toFixed(0)}k tris (${stats.grassDrawCalls} DC)`;
    this.featFoliageEl.textContent = `${stats.foliageInstances} objs, ${(stats.foliageTris / 1000).toFixed(0)}k tris (${stats.foliageDrawCalls} DC)`;
    this.featWaterEl.textContent = `${(stats.waterTris / 1000).toFixed(0)}k tris (${stats.waterDrawCalls} DC)`;
    this.featPostEl.textContent = `${stats.activePostPasses} active passes`;
    if (this.featShardsEl && stats.shardsVisible !== undefined) {
      this.featShardsEl.textContent = `${stats.shardsVisible} vis / ${stats.shardsTotal ?? 1900}`;
    }

    const px = Math.round(stats.cameraPos.x);
    const py = Math.round(stats.cameraPos.y);
    const pz = Math.round(stats.cameraPos.z);
    const posKey = `${px},${py},${pz}`;
    if (posKey !== this.lastPosKey) {
      this.lastPosKey = posKey;
      this.posValEl.textContent = `(${px}, ${py}, ${pz})`;
      this.groundValEl.textContent = `${stats.groundHeight.toFixed(1)} m`;
    }

    if (stats.isFreeFly) {
      this.camModeBtn.textContent = '✈ [F] FREE-FLY Camera';
      this.camModeBtn.style.background = 'rgba(167, 139, 250, 0.25)';
      this.camModeBtn.style.color = '#A78BFA';
      this.camModeBtn.style.borderColor = '#A78BFA';
    } else {
      this.camModeBtn.textContent = '👤 [F] 3rd-Person Orbit';
      this.camModeBtn.style.background = '#161B22';
      this.camModeBtn.style.color = '#E6EDF3';
      this.camModeBtn.style.borderColor = '#36414F';
    }
  }
}
