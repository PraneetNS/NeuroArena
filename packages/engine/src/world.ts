/**
 * 3D Open-World NeuroArena Scene, Environment, Camera, and Lighting.
 * Uses Three.js WebGPURenderer with automatic WebGL2 fallback.
 * Renders:
 * - 2 km x 2 km chunked streamed terrain plus a whole-world distant vista
 * - TSL Atmospheric Scattering Sky, Day/Night cycle, Sun & Moon disc, Starfield, and Drifting Clouds
 * - Exponential Height Fog & Volumetric Light Shafts
 * - Streamed GPU-instanced grass and wildflowers with wind & player interaction
 * - Low-poly trees, rocks and biome landmarks with spatial CPU collision queries
 * - Painterly Water Plane with shore foam, depth absorption & wave reflections
 * - Post-Processing Pipeline (Bloom, colour grade, vignette, FXAA)
 */

import './render/instancingFix.js';
import * as THREE from 'three/webgpu';
import { Player } from './player.js';
import { TerrainManager, QualityTier } from './terrain/terrainManager.js';
import { blueprintGrid } from './terrain/terrainMaterial.js';
import { QUALITY_TIER_TABLE } from './capability/qualityTiers.js';
import { isSoftwareRenderer } from './capability/deviceProfile.js';
import { ART_STYLES, ArtStyleId, getSavedArtStyle } from './art/artStyles.js';
import { cameraBoomLimit } from './kinematicMotion.js';
import { FreeFlyCamera } from './camera/freeFlyCamera.js';
import { EnvironmentManager, EnvironmentStats } from './environment/environmentManager.js';
import { OracleStone } from './entities/oracleStone.js';
import { LoomStructure } from './entities/loomStructure.js';

export interface WorldOptions {
  powerPreference?: GPUPowerPreference | string;
  initialTier?: QualityTier;
}

export interface GpuDeviceInfo {
  name: string;
  vendor: string;
  architecture: string;
  device: string;
  description: string;
  powerPreference: string;
  isFallback: boolean;
  backend: 'WebGPU' | 'WebGL2';
}

export type RendererBackendPreference = 'auto' | 'webgpu' | 'webgl';

export const RENDERER_BACKEND_STORAGE_KEY = 'na_renderer_backend_v1';

export function getSavedRendererBackend(): RendererBackendPreference {
  if (typeof window !== 'undefined') {
    const q = new URLSearchParams(window.location.search).get('renderer');
    if (q === 'auto' || q === 'webgpu' || q === 'webgl') return q;
  }
  if (typeof localStorage !== 'undefined') {
    const saved = localStorage.getItem(RENDERER_BACKEND_STORAGE_KEY);
    if (saved === 'auto' || saved === 'webgpu' || saved === 'webgl') return saved;
  }
  return 'auto';
}

const PULSE_SECONDS = 1.5;

export class World {
  public scene: THREE.Scene;
  public camera: THREE.PerspectiveCamera;
  public renderer: THREE.WebGPURenderer;
  public container: HTMLElement;
  public targetPowerPreference: GPUPowerPreference;
  public gpuInfo: GpuDeviceInfo = {
    name: 'Initializing GPU...',
    vendor: 'Unknown',
    architecture: 'Unknown',
    device: 'Unknown',
    description: '3D Graphics Device',
    powerPreference: 'high-performance',
    isFallback: false,
    backend: 'WebGPU'
  };

  public terrain: TerrainManager | null = null;
  public environment!: EnvironmentManager;
  public freeFlyCamera: FreeFlyCamera;
  public isFreeFly = false;
  public oracleStone: OracleStone | null = null;
  public loomStructure: LoomStructure | null = null;

  // Camera Orbit parameters for Third-Person
  public cameraAngleY = 0;
  public cameraPitch = 0.35;
  public targetCameraAngleY = 0;
  public targetCameraPitch = 0.35;
  public cameraDistance = 12.0;
  private isMouseDown = false;
  private prevMouseX = 0;
  private prevMouseY = 0;

  // Dynamic Lighting
  public sunLight!: THREE.DirectionalLight;
  public hemiLight!: THREE.HemisphereLight;

  // Frame timing and statistics
  private frameCount = 0;
  private currentFPS = 60;
  private fpsUpdateTime = performance.now();
  private clock = new THREE.Clock();
  private readonly scratchCamTarget = new THREE.Vector3();
  private boomLength = Infinity;
  private readonly cameraGround = (x: number, z: number) => this.terrain?.getHeight(x, z) ?? 0;

  public rendererBackendPref: RendererBackendPreference = 'auto';
  public activeBackendName: string = 'WebGPU';
  public webgpuDiagnostics: {
    uncapturedErrors: string[];
    probeMeanLum: number | null;
    probeStd: number | null;
    fallbackTriggered: boolean;
    fallbackReason: string | null;
  } = {
      uncapturedErrors: [],
      probeMeanLum: null,
      probeStd: null,
      fallbackTriggered: false,
      fallbackReason: null
    };

  constructor(container: HTMLElement, options?: WorldOptions) {
    this.container = container;
    this.rendererBackendPref = getSavedRendererBackend();
    const targetPowerPreference = (options?.powerPreference as GPUPowerPreference) || 'high-performance';
    this.targetPowerPreference = targetPowerPreference;

    // 1. Scene
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0e1116);

    // 2. Camera
    this.camera = new THREE.PerspectiveCamera(
      60,
      container.clientWidth / container.clientHeight,
      0.2,
      2500
    );
    this.camera.position.set(0, 35, 60);

    // 3. WebGPURenderer with Automatic WebGL2 Fallback
    // Ensure WebGL fallback also receives powerPreference: 'high-performance'
    const canvas = document.createElement('canvas');
    const world = this;
    const origGetContext = canvas.getContext.bind(canvas);
    (canvas as any).getContext = function (contextId: string, contextAttributes?: any) {
      if (contextId === 'webgpu') {
        const ctx = origGetContext('webgpu', contextAttributes);
        if (ctx && (ctx as any).configure) {
          const origConfigure = (ctx as any).configure.bind(ctx);
          (ctx as any).configure = function (config: any) {
            config.alphaMode = 'opaque';
            const copySrc = typeof GPUTextureUsage !== 'undefined' ? GPUTextureUsage.COPY_SRC : 1;
            const renderAtt = typeof GPUTextureUsage !== 'undefined' ? GPUTextureUsage.RENDER_ATTACHMENT : 16;
            config.usage = (config.usage || renderAtt) | copySrc;
            return origConfigure(config);
          };
        }
        return ctx;
      }
      if (contextId === 'webgl2' || contextId === 'webgl' || contextId === 'experimental-webgl') {
        contextAttributes = Object.assign(
          { powerPreference: targetPowerPreference, antialias: !world.gpuInfo.isFallback, alpha: false },
          contextAttributes
        );
      }
      return origGetContext(contextId, contextAttributes);
    };

    const hasNavigatorGpu = typeof navigator !== 'undefined' && Boolean((navigator as any).gpu);
    this.renderer = new THREE.WebGPURenderer({
      canvas,
      antialias: true,
      alpha: false,
      forceWebGL: this.rendererBackendPref === 'webgl' || !hasNavigatorGpu,
      powerPreference: targetPowerPreference
    });
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.NeutralToneMapping; // keeps the painted palette's hues; ACES washed them out
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setClearColor(new THREE.Color(0x0e1116), 1.0);

    container.appendChild(this.renderer.domElement);

    // 4. Free-Fly Camera Controller
    this.freeFlyCamera = new FreeFlyCamera(this.camera, this.renderer.domElement);

    // 5. Stylized Painterly Lighting & Celestial Setup
    this.setupLighting();

    // 6. Master Environment Manager (Sky, Fog, Grass, Foliage, Water, Post-Processing)
    this.environment = new EnvironmentManager(
      this.scene,
      this.camera,
      this.renderer,
      this.sunLight,
      this.hemiLight,
      options?.initialTier ?? 'high'
    );
    this.setQualityTier(options?.initialTier ?? 'high');

    // 7. Camera Interaction Listeners (Orbit Mode)
    this.setupCameraControls();

    // 8. Window resize handling
    window.addEventListener('resize', this.onWindowResize);
  }

  public async init(softwareHint = false): Promise<void> {
    this.gpuInfo.isFallback = softwareHint;
    if (softwareHint) this.renderer.samples = 0;
    await this.renderer.init();
    const backend: any = (this.renderer as any).backend;
    const isRealWebGPU = Boolean(backend?.isWebGPUBackend);
    this.activeBackendName = isRealWebGPU ? 'WebGPU' : 'WebGL2';

    if (isRealWebGPU && backend?.device) {
      const dev: GPUDevice = backend.device;
      dev.addEventListener('uncapturederror', (ev: any) => {
        const msg = ev?.error?.message || String(ev?.error || ev);
        this.webgpuDiagnostics.uncapturedErrors.push(msg);
      });

      // Probe WebGPU output for blank frames or validation errors; auto-fallback to WebGL2 in 'auto' mode
      if (this.rendererBackendPref === 'auto') {
        const probe = await this.probeWebGpuOutput(dev);
        this.webgpuDiagnostics.probeMeanLum = probe.meanLum;
        this.webgpuDiagnostics.probeStd = probe.std;
        if (probe.blank || this.webgpuDiagnostics.uncapturedErrors.length > 0) {
          this.webgpuDiagnostics.fallbackTriggered = true;
          this.webgpuDiagnostics.fallbackReason =
            this.webgpuDiagnostics.uncapturedErrors.length > 0
              ? `WebGPU validation error: ${this.webgpuDiagnostics.uncapturedErrors[0]}`
              : `Blank WebGPU frame detected (meanLum=${probe.meanLum.toFixed(1)}, std=${probe.std.toFixed(2)})`;
          console.warn(`[World] ${this.webgpuDiagnostics.fallbackReason} — falling back automatically to WebGL2.`);
          await this.reinitAsWebGL2();
        }
      }
    }

    await this.detectGpuDeviceInfo();
    if (this.gpuInfo.isFallback) this.environment.enableSoftwareRendering();
    this.renderer.samples = this.gpuInfo.isFallback ? 0 : 4;
    this.setArtStyle(getSavedArtStyle());
  }

  private async probeWebGpuOutput(dev: GPUDevice): Promise<{ meanLum: number; std: number; blank: boolean }> {
    try {
      const pw = 64, ph = 64;
      this.environment.update(0.016, 0.1, this.camera.position);
      // First pass compiles pipelines; its frame may still be incomplete.
      await this.renderer.renderAsync(this.scene, this.camera);
      await dev.queue.onSubmittedWorkDone();

      const probeCanvas = document.createElement('canvas');
      probeCanvas.width = pw;
      probeCanvas.height = ph;
      const pctx = probeCanvas.getContext('2d', { willReadFrequently: true });
      if (!pctx) return { meanLum: 0, std: 0, blank: true };
      // A WebGPU canvas is cleared once the task that drew it ends, so draw and copy without awaiting.
      this.renderer.render(this.scene, this.camera);
      pctx.drawImage(this.renderer.domElement, 0, 0, pw, ph);
      const data = pctx.getImageData(0, 0, pw, ph).data;

      let sum = 0, sumSq = 0;
      const n = pw * ph;
      for (let i = 0; i < n; i++) {
        const lum = 0.2126 * data[i * 4] + 0.7152 * data[i * 4 + 1] + 0.0722 * data[i * 4 + 2];
        sum += lum;
        sumSq += lum * lum;
      }

      const meanLum = sum / n;
      const std = Math.sqrt(Math.max(0, sumSq / n - meanLum * meanLum));
      // Only treat as blank if the frame is solid black / unrendered (meanLum < 1 and std < 0.5).
      return { meanLum, std, blank: meanLum < 1.0 && std < 0.5 };
    } catch {
      return { meanLum: 0, std: 0, blank: true };
    }
  }

  private async reinitAsWebGL2(): Promise<void> {
    const oldCanvas = this.renderer.domElement;
    this.freeFlyCamera.dispose();
    try { this.renderer.dispose(); } catch { }
    if (oldCanvas.parentElement) oldCanvas.parentElement.removeChild(oldCanvas);

    const newCanvas = document.createElement('canvas');
    newCanvas.style.display = 'block';
    this.renderer = new THREE.WebGPURenderer({
      canvas: newCanvas,
      antialias: true,
      alpha: false,
      forceWebGL: true,
      powerPreference: this.targetPowerPreference
    });
    this.renderer.setSize(this.container.clientWidth, this.container.clientHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.NeutralToneMapping; // keeps the painted palette's hues; ACES washed them out
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setClearColor(new THREE.Color(0x0e1116), 1.0);
    this.container.appendChild(this.renderer.domElement);
    await this.renderer.init();

    this.freeFlyCamera = new FreeFlyCamera(this.camera, this.renderer.domElement);
    // Retain the existing environment and mesh resources when switching render backends.
    // Recreating it would add a second sky, grass, foliage and water to the same scene.
    this.environment.renderer = this.renderer;
    this.environment.postProcessing.renderer = this.renderer;
    this.environment.postProcessing.initPipeline();
    this.setupCameraControls();
    this.activeBackendName = 'WebGL2 (Auto)';
  }

  private async detectGpuDeviceInfo(): Promise<void> {
    const isWebGPU = Boolean((this.renderer as any).backend?.isWebGPUBackend);
    const nav = typeof navigator !== 'undefined' ? (navigator as any) : null;

    if (isWebGPU && nav?.gpu?.requestAdapter) {
      try {
        const adapter = await nav.gpu.requestAdapter({ powerPreference: this.targetPowerPreference });
        if (adapter) {
          const info = adapter.info || (await adapter.requestAdapterInfo?.()) || {};
          const gpuName =
            info.description ||
            info.device ||
            (info.vendor && info.architecture ? `${info.vendor} ${info.architecture}` : '') ||
            'WebGPU Hardware Device';
          const isFallback = Boolean(adapter.isFallbackAdapter || info.isFallbackAdapter || isSoftwareRenderer(gpuName));

          this.gpuInfo = {
            name: gpuName,
            vendor: info.vendor || 'Unknown GPU Vendor',
            architecture: info.architecture || 'WebGPU Hardware',
            device: info.device || 'Direct3D12 / Vulkan Hardware',
            description: info.description || 'Hardware WebGPU Accelerator',
            powerPreference: this.targetPowerPreference,
            isFallback,
            backend: 'WebGPU'
          };
          return;
        }
      } catch (err) {
        console.warn('WebGPU device info query fallback:', err);
      }
    }

    // WebGL fallback detection
    try {
      const gl = (this.renderer.domElement.getContext('webgl2') ||
        this.renderer.domElement.getContext('webgl')) as WebGL2RenderingContext | null;
      if (gl) {
        const dbg = gl.getExtension('WEBGL_debug_renderer_info');
        const unmaskedRenderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
        const unmaskedVendor = dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR);
        const gpuName = unmaskedRenderer || 'WebGL2 Graphics Device';

        this.gpuInfo = {
          name: gpuName,
          vendor: unmaskedVendor || 'Unknown WebGL Vendor',
          architecture: 'OpenGL ES / WebGL2',
          device: unmaskedRenderer || 'WebGL2 Device',
          description: `WebGL2 Fallback (${unmaskedRenderer})`,
          powerPreference: this.targetPowerPreference,
          isFallback: isSoftwareRenderer(gpuName) || (!dbg && this.gpuInfo.isFallback),
          backend: 'WebGL2'
        };
        return;
      }
    } catch (err) {
      console.warn('WebGL device info query fallback:', err);
    }

    this.gpuInfo = {
      name: 'Active 3D Graphics Device',
      vendor: 'Unknown',
      architecture: 'Unknown',
      device: 'Default Renderer',
      description: 'Active 3D Hardware',
      powerPreference: this.targetPowerPreference,
      isFallback: false,
      backend: isWebGPU ? 'WebGPU' : 'WebGL2'
    };
  }

  /** Creates the streamed 2 km x 2 km terrain. The ground around the player is ready within a few frames. */
  public async loadTerrain(qualityTier: QualityTier = 'high'): Promise<void> {
    this.terrain = new TerrainManager(qualityTier, this.gpuInfo.isFallback);
    this.terrain.onDepthMap = (depth) => this.environment.water.setDepthMap(depth);
    this.scene.add(this.terrain.group);
    this.setQualityTier(qualityTier);
  }

  private setupLighting(): void {
    // 1. Hemisphere Ambient Light (Warm Sky / Cool Ground Bounce)
    this.hemiLight = new THREE.HemisphereLight(0xffedd5, 0x1e293b, 1.25);
    this.scene.add(this.hemiLight);

    // 2. Directional Sun with Cascaded Shadows
    this.sunLight = new THREE.DirectionalLight(0xfff3db, 2.6);
    this.sunLight.position.set(350, 500, 280);
    this.sunLight.castShadow = true;

    // Configure shadow map bounds for high-clarity terrain shadows
    this.sunLight.shadow.mapSize.width = 2048;
    this.sunLight.shadow.mapSize.height = 2048;
    this.sunLight.shadow.camera.near = 20;
    this.sunLight.shadow.camera.far = 520;
    this.sunLight.shadow.camera.left = -90;
    this.sunLight.shadow.camera.right = 90;
    this.sunLight.shadow.camera.top = 90;
    this.sunLight.shadow.camera.bottom = -90;
    this.sunLight.shadow.bias = -0.0006;
    this.sunLight.shadow.normalBias = 0.5;

    this.scene.add(this.sunLight.target);
    this.scene.add(this.sunLight);
  }

  public setupOracleStone(position = new THREE.Vector3(12, 1.0, 18)): OracleStone {
    if (this.oracleStone) {
      this.scene.remove(this.oracleStone.group);
    }
    this.oracleStone = new OracleStone(position, 0x4fb3a9);
    this.scene.add(this.oracleStone.group);
    return this.oracleStone;
  }

  public setupLoomStructure(position = new THREE.Vector3(-180, 14.5, -120)): LoomStructure {
    if (this.loomStructure) {
      this.scene.remove(this.loomStructure.group);
    }
    this.loomStructure = new LoomStructure(position);
    this.scene.add(this.loomStructure.group);
    return this.loomStructure;
  }

  private tier: QualityTier = 'high';
  private resolutionScale = 1;
  public artStyle: ArtStyleId = 'diorama' /* until init() applies the saved one */;

  /** Same world, drawn differently. */
  public setArtStyle(style: ArtStyleId): void {
    this.artStyle = style;
    this.environment.postProcessing.setStyle(style);
    const blueprint = style === 'blueprint';
    blueprintGrid.on.value = blueprint ? 1 : 0;
    this.environment.grass.setSparse(blueprint);
    this.applyResolution();
  }

  private pulseAge = Infinity;
  private pulseStrength = 0;

  /** Sends one bright ring outward along the ground grid from the player. Only the blueprint style has a grid. */
  public pulseGrid(strength = 1): void {
    this.pulseAge = 0;
    this.pulseStrength = strength;
  }

  private updatePulse(dt: number, from: THREE.Vector3): void {
    const pulse = blueprintGrid.pulse.value;
    if (this.pulseAge === 0) pulse.set(from.x, from.z, 0, 0);
    if (this.pulseAge >= PULSE_SECONDS) {
      pulse.w = 0;
      return;
    }
    this.pulseAge += dt;
    const t = Math.min(1, this.pulseAge / PULSE_SECONDS);
    pulse.z = 70 * t;
    pulse.w = this.pulseStrength * (1 - t) ** 1.5;
  }

  /** Below 1 when even the lowest tier is too slow. The last step also gives up the grass. */
  public setResolutionScale(scale: number): void {
    this.resolutionScale = scale;
    this.environment.setFeature('grass', scale > 0.5);
    this.applyResolution();
  }

  private applyResolution(): void {
    const spec = QUALITY_TIER_TABLE[this.tier];
    const native = typeof window !== 'undefined' ? window.devicePixelRatio : 1;
    let dpr = Math.max(spec.dprMin, Math.min(native * spec.renderScale, spec.dprCap));
    if (this.gpuInfo.isFallback) dpr = Math.min(dpr, 0.5, 240 / Math.max(1, this.container.clientHeight));
    dpr *= this.resolutionScale;
    const lines = ART_STYLES.find((s) => s.id === this.artStyle)?.pixelLines;
    if (lines) dpr = Math.min(dpr, lines / Math.max(1, this.container.clientHeight));
    this.renderer.domElement.style.imageRendering = lines ? 'pixelated' : '';
    this.renderer.setPixelRatio(dpr);
    this.onResize();
  }

  public setDpr(dpr: number): void {
    this.renderer.setPixelRatio(dpr);
    this.onResize();
  }

  public setQualityTier(tier: QualityTier): void {
    const spec = QUALITY_TIER_TABLE[tier];
    this.tier = tier;
    if (typeof document !== 'undefined') {
      // CSS drops its backdrop blur, which is costly over a moving 3D view.
      if (tier === 'ultra-low' || tier === 'low') document.documentElement.dataset.glass = 'off';
      else delete document.documentElement.dataset.glass;
    }
    this.applyResolution();

    this.sunLight.castShadow = !this.gpuInfo.isFallback && spec.shadowQuality === 'cascaded';
    // renderer.shadowMap stays enabled: toggling both switches left three with a half-built shadow node.
    if (this.terrain) {
      this.terrain.setQualityTier(tier);
      const config = this.terrain.getQualityConfig();

      if (spec.shadowQuality === 'cascaded' && config.shadowResolution > 0) {
        this.sunLight.shadow.mapSize.width = config.shadowResolution;
        this.sunLight.shadow.mapSize.height = config.shadowResolution;
      }
    }

    if (this.environment) {
      this.environment.setQualityTier(tier);
    }
  }

  public toggleFreeFly(enable?: boolean): boolean {
    const targetState = enable !== undefined ? enable : !this.isFreeFly;
    this.isFreeFly = targetState;

    if (this.isFreeFly) {
      this.freeFlyCamera.enable();
    } else {
      this.freeFlyCamera.disable();
    }
    return this.isFreeFly;
  }

  private cameraControlCleanup: AbortController | null = null;

  private setupCameraControls(): void {
    this.cameraControlCleanup?.abort();
    this.cameraControlCleanup = new AbortController();
    const signal = this.cameraControlCleanup.signal;
    const el = this.renderer.domElement;

    el.addEventListener('mousedown', (e: MouseEvent) => {
      if (this.isFreeFly) return;
      if (e.button === 0 || e.button === 2) {
        this.isMouseDown = true;
        this.prevMouseX = e.clientX;
        this.prevMouseY = e.clientY;
      }
    }, { signal });

    window.addEventListener('mouseup', () => {
      this.isMouseDown = false;
    }, { signal });

    window.addEventListener('mousemove', (e: MouseEvent) => {
      if (this.isFreeFly || !this.isMouseDown) return;
      const dx = e.clientX - this.prevMouseX;
      const dy = e.clientY - this.prevMouseY;
      this.prevMouseX = e.clientX;
      this.prevMouseY = e.clientY;

      this.targetCameraAngleY -= dx * 0.005;
      this.targetCameraPitch = THREE.MathUtils.clamp(this.targetCameraPitch + dy * 0.004, 0.08, 1.35);
    }, { signal });

    el.addEventListener(
      'wheel',
      (e: WheelEvent) => {
        if (this.isFreeFly) return;
        this.cameraDistance = THREE.MathUtils.clamp(
          this.cameraDistance + e.deltaY * 0.02,
          5.0,
          60.0
        );
      },
      { passive: true, signal }
    );
  }

  public updateCamera(player: Player, dt = 1 / 60): void {
    if (this.isFreeFly) return;

    // Smooth camera orbit interpolation
    const tracking = 1 - Math.exp(-dt * 12);
    this.cameraAngleY = THREE.MathUtils.lerp(this.cameraAngleY, this.targetCameraAngleY, tracking);
    this.cameraPitch = THREE.MathUtils.lerp(this.cameraPitch, this.targetCameraPitch, tracking);

    // 1. Subtle camera lead in player movement direction (zero per-frame allocation)
    const target = this.scratchCamTarget.set(
      player.position.x + player.velocity.x * 0.12,
      player.position.y + 1.8,
      player.position.z + player.velocity.z * 0.12
    );

    const horizontalDist = this.cameraDistance * Math.cos(this.cameraPitch);
    const verticalDist = this.cameraDistance * Math.sin(this.cameraPitch);

    this.camera.position.set(
      target.x + Math.sin(this.cameraAngleY) * horizontalDist,
      target.y + verticalDist,
      target.z + Math.cos(this.cameraAngleY) * horizontalDist
    );

    // Retract immediately on contact and ease back out after the obstruction clears.
    if (this.terrain) {
      const end = this.camera.position;
      const obstacles = this.environment.queryFoliage((target.x + end.x) * 0.5, (target.z + end.z) * 0.5, horizontalDist * 0.5 + 5);
      const limit = this.cameraDistance * Math.max(0.025, cameraBoomLimit(target, end, this.cameraGround, obstacles));
      this.boomLength = this.boomLength >= limit ? limit : THREE.MathUtils.lerp(this.boomLength, limit, 1 - Math.exp(-dt * 7));
      end.lerpVectors(target, end, this.boomLength / this.cameraDistance);
    }

    this.camera.lookAt(target);

    // 3. Dynamic Field-of-View widening on sprint with smooth easing
    const isSprinting = player.state === 'run';
    const targetFov = isSprinting ? 68 : 60;
    const fovDiff = targetFov - this.camera.fov;
    if (Math.abs(fovDiff) > 0.02) {
      this.camera.fov += fovDiff * (1 - Math.exp(-dt * (isSprinting ? 6 : 4)));
      this.camera.updateProjectionMatrix();
    }
  }

  public update(dt: number, playerPos?: THREE.Vector3): void {
    // 1. Update Free-Fly camera if active
    if (this.isFreeFly) {
      this.freeFlyCamera.update(dt);
    }

    const pos = playerPos || this.camera.position;
    const elapsed = this.clock.getElapsedTime();
    this.updatePulse(dt, pos);

    // 2. Update Streamed Terrain Chunks (Drifting cloud shadows & player worn paths)
    if (this.terrain) {
      this.terrain.update(this.camera.position, elapsed, pos);
    }

    // 3. Update Environment (Sky, Time of day, Grass, Foliage, Water, Fog)
    if (this.environment) {
      this.environment.update(dt, elapsed, pos);
      const water = this.environment.water;
      water.usePlanarReflection(this.artStyle === 'diorama' && this.terrain?.getQualityTier() === 'high'
        && this.camera.position.y > water.waterLevel + 0.15
        && pos.y < water.waterLevel + 8);
      this.terrain?.updateLighting(
        this.environment.timeOfDay.getState(),
        this.environment.features.sun,
        this.environment.water.waterLevel,
        this.environment.features.water && this.artStyle === 'diorama'
      );
    }

    // 4. Update Oracle Stone (distance-culled against active drawDistance)
    const drawDist = this.terrain?.getQualityConfig().drawDistance ?? 820;
    const landmarkMaxDistSq = (drawDist * 1.15) * (drawDist * 1.15);
    if (this.oracleStone) {
      const oDistSq = this.oracleStone.group.position.distanceToSquared(this.camera.position);
      const oVis = oDistSq <= landmarkMaxDistSq || this.oracleStone.group.position.distanceToSquared(pos) < 16 * 16;
      this.oracleStone.group.visible = oVis;
      if (oVis) {
        this.oracleStone.update(dt, pos);
      }
    }

    // 5. Update Loom Structure (Region 1: The Fen, distance-culled + far-LOD detail toggle)
    if (this.loomStructure) {
      const lDistSq = this.loomStructure.group.position.distanceToSquared(this.camera.position);
      const lVis = lDistSq <= landmarkMaxDistSq || this.loomStructure.group.position.distanceToSquared(pos) < 18 * 18;
      this.loomStructure.group.visible = lVis;
      if (lVis) {
        this.loomStructure.setLodDetail(lDistSq <= 115 * 115);
        this.loomStructure.update(dt);
        if (pos) {
          this.loomStructure.checkProximity(pos);
        }
      }
    }

    // 4. Update FPS
    this.frameCount++;
    const now = performance.now();
    if (now - this.fpsUpdateTime >= 1000) {
      this.currentFPS = Math.round((this.frameCount * 1000) / (now - this.fpsUpdateTime));
      this.frameCount = 0;
      this.fpsUpdateTime = now;
    }
  }

  public render(): void {
    if (this.environment) {
      this.environment.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  public getFullStats(): EnvironmentStats & {
    isFreeFly: boolean;
    activeChunks: number;
    visibleChunks: number;
    backendName: string;
    gpuName: string;
    gpuPowerPreference: string;
  } {
    const infoRender = (this.renderer as any).info?.render;
    const realRendererCalls = infoRender?.drawCalls ?? infoRender?.calls ?? (this.renderer as any).info?.calls ?? 0;
    const realRendererTris = infoRender?.triangles ?? 0;

    const terrainStats = this.terrain
      ? this.terrain.getStats(this.camera)
      : {
        activeChunks: 0,
        visibleChunks: 0,
        totalTriangles: 0,
        estimatedMemoryMB: 0,
        drawCalls: 0,
        qualityTier: 'high' as QualityTier
      };

    const envStats = this.environment
      ? this.environment.getStats(
        terrainStats.totalTriangles,
        terrainStats.drawCalls,
        this.currentFPS
      )
      : {
        fps: this.currentFPS,
        qualityTier: 'high' as QualityTier,
        drawCalls: terrainStats.drawCalls,
        totalTriangles: terrainStats.totalTriangles,
        gpuMemoryMB: terrainStats.estimatedMemoryMB,
        timeOfDayHours: 12.0,
        isGoldenHour: false,
        terrainTris: terrainStats.totalTriangles,
        terrainDrawCalls: terrainStats.drawCalls,
        grassBlades: 0,
        grassTris: 0,
        grassDrawCalls: 0,
        foliageInstances: 0,
        foliageTris: 0,
        foliageDrawCalls: 0,
        waterTris: 0,
        waterDrawCalls: 0,
        activePostPasses: 0
      };

    const effectiveDrawCalls =
      realRendererCalls > 0
        ? realRendererCalls
        : terrainStats.drawCalls +
        envStats.grassDrawCalls +
        envStats.foliageDrawCalls +
        envStats.waterDrawCalls +
        1;

    return {
      ...envStats,
      drawCalls: effectiveDrawCalls,
      totalTriangles: realRendererTris > 0 ? realRendererTris : envStats.totalTriangles,
      isFreeFly: this.isFreeFly,
      activeChunks: terrainStats.activeChunks,
      visibleChunks: terrainStats.visibleChunks,
      terrainDrawCalls: terrainStats.drawCalls,
      backendName: this.activeBackendName,
      gpuName: this.gpuInfo.name,
      gpuPowerPreference: this.gpuInfo.powerPreference
    };
  }

  public onResize = (): void => {
    if (!this.container) return;
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  };

  private onWindowResize = (): void => {
    if (this.gpuInfo.isFallback) this.applyResolution();
    else this.onResize();
  };

  public destroy(): void {
    window.removeEventListener('resize', this.onWindowResize);
    this.cameraControlCleanup?.abort();
    this.freeFlyCamera.dispose();
    if (this.terrain) {
      this.terrain.dispose();
    }
    this.renderer.dispose();
  }
}
