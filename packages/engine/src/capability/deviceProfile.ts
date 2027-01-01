/**
 * Hardware Capability Layer (DeviceProfile):
 * Single source of truth for what the player's browser and GPU can do.
 * Runs at startup before heavy 3D/ML asset loads, executes a ~1.5s GPU micro-benchmark
 * (cached in IndexedDB keyed by renderer string + version), and exposes TrainingBackend.
 */

import { QualityTier, selectQualityTier } from './qualityTiers.js';

export type TrainingBackend = 'webgpu' | 'cpu-wasm' | 'none';

export interface WebGPUAdapterLimits {
  maxBufferSize: number;
  maxStorageBufferBindingSize: number;
  maxComputeWorkgroupStorageSize: number;
}

export interface DeviceProfile {
  profileVersion: string;
  rendererKey: string;

  // WebGPU
  webgpuAvailable: boolean;
  webgpuIsFallback: boolean;
  webgpuAdapterInfo: {
    vendor: string;
    architecture: string;
    device: string;
    description: string;
  };
  webgpuLimits: WebGPUAdapterLimits | null;

  // WebGL2
  webgl2Available: boolean;
  webgl2MaxTextureSize: number;
  webgl2Renderer: string;
  webgl2Vendor: string;
  softwareRendering: boolean;

  // Classification & Platform Hints
  isLikelyIntegratedGpu: boolean;
  hardwareConcurrency: number;
  deviceMemoryGB: number | null;
  screenWidth: number;
  screenHeight: number;
  devicePixelRatio: number;
  hasTouch: boolean;
  prefersReducedMotion: boolean;
  batterySaverHint: boolean;

  // GPU Micro-Benchmark (cached in IndexedDB)
  benchmarkScore: number; // normalized 0..1000
  benchmarkBackend: 'webgpu' | 'webgl2' | 'cpu-fallback';
  benchmarkCached: boolean;
  benchmarkDurationMs: number;

  // ML Training Capability Flag
  trainingBackend: TrainingBackend;

  // Recommended startup tier
  recommendedTier: QualityTier;
  tierReason: string;

  // Active URL query overrides (?tier=, ?renderer=, ?trainer=)
  forcedOverrides?: {
    tier: QualityTier | null;
    renderer: 'auto' | 'webgpu' | 'webgl' | null;
    trainer: 'auto' | 'webgpu' | 'cpu' | null;
  };
}

const PROFILE_VERSION = 'na-profile-v1';
const IDB_NAME = 'NeuroArenaDeviceProfileDB';
const IDB_STORE = 'gpuBenchmarks';

interface CachedBenchRecord {
  key: string;
  score: number;
  backend: 'webgpu' | 'webgl2' | 'cpu-fallback';
  durationMs: number;
  timestamp: number;
}

const INTEGRATED_GPU_RE =
  /intel|uhd|iris|hd graphics|radeon\(tm\)\s*graphics|vega|680m|780m|610m|apple m[1-4]|mali|adreno|swiftshader|llvmpipe|microsoft basic|warp/i;
const DISCRETE_GPU_RE =
  /nvidia|geforce|rtx|gtx|quadro|radeon rx|radeon pro|rx \d{3,4}|arc a\d{3}/i;
export const isSoftwareRenderer = (name: string): boolean =>
  /swiftshader|llvmpipe|softpipe|swrast|microsoft basic render|software|\bwarp\b/i.test(name);

function classifyIntegratedGpu(rendererStr: string, vendor: string, description: string): boolean {
  const combined = `${rendererStr} ${vendor} ${description}`.trim();
  if (!combined) return true;
  if (DISCRETE_GPU_RE.test(combined)) return false;
  if (INTEGRATED_GPU_RE.test(combined)) return true;
  return false;
}

function openBenchDB(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readCachedBench(cacheKey: string): Promise<CachedBenchRecord | null> {
  const db = await openBenchDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(cacheKey);
      req.onsuccess = () => {
        db.close();
        resolve((req.result as CachedBenchRecord) || null);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

async function writeCachedBench(record: CachedBenchRecord): Promise<void> {
  const db = await openBenchDB();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(record);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

/**
 * Runs a ~1.2–1.5 s WebGPU compute micro-benchmark (fixed FMA workload).
 * Returns a normalized 0..1000 score.
 */
async function runWebGPUMicroBench(device: GPUDevice): Promise<{ score: number; durationMs: number }> {
  const N = 262144; // 256k floats (1 MB)
  const wgsl = `
    @group(0) @binding(0) var<storage, read_write> data: array<f32>;
    @compute @workgroup_size(64)
    fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
      let i = gid.x;
      if (i >= ${N}u) { return; }
      var x = data[i];
      for (var k: u32 = 0u; k < 64u; k = k + 1u) {
        x = fma(x, 1.0001, 0.0003) - 0.0002 * x;
      }
      data[i] = x;
    }
  `;

  const buf = device.createBuffer({
    size: N * 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
  });
  const init = new Float32Array(N);
  for (let i = 0; i < N; i++) init[i] = (i % 100) * 0.01;
  device.queue.writeBuffer(buf, 0, init);

  const module = device.createShaderModule({ code: wgsl });
  const pipeline = device.createComputePipeline({
    layout: 'auto',
    compute: { module, entryPoint: 'main' }
  });
  const bindGroup = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [{ binding: 0, resource: { buffer: buf } }]
  });

  const dispatchBatch = (passes: number) => {
    const enc = device.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bindGroup);
    for (let p = 0; p < passes; p++) {
      pass.dispatchWorkgroups(N / 64);
    }
    pass.end();
    device.queue.submit([enc.finish()]);
  };

  // Warm-up
  dispatchBatch(4);
  await device.queue.onSubmittedWorkDone();

  const targetMs = 1200;
  const maxMs = 1500;
  let totalDispatches = 0;
  const t0 = performance.now();
  while (performance.now() - t0 < targetMs && performance.now() - t0 < maxMs) {
    dispatchBatch(16);
    await device.queue.onSubmittedWorkDone();
    totalDispatches += 16;
  }
  const durationMs = Math.max(1, performance.now() - t0);
  buf.destroy();

  // Calibrated so ~100 dispatches/s ≈ 150, ~400 dispatches/s ≈ 480, ~900+ dispatches/s ≈ 850–1000
  const dispatchesPerSec = (totalDispatches / durationMs) * 1000;
  const score = Math.max(20, Math.min(1000, Math.round(dispatchesPerSec * 1.05)));
  return { score, durationMs: Math.round(durationMs) };
}

/**
 * Runs a ~1.2–1.5 s WebGL2 fragment micro-benchmark (fixed procedural FBM workload on 512x512).
 * Returns a normalized 0..1000 score.
 */
async function runWebGL2MicroBench(powerPreference: GPUPowerPreference): Promise<{ score: number; durationMs: number }> {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const gl = canvas.getContext('webgl2', { antialias: false, powerPreference });
  if (!gl) return { score: 60, durationMs: 0 };

  const vsSrc = `#version 300 es
    in vec2 pos;
    out vec2 vUv;
    void main() { vUv = pos * 0.5 + 0.5; gl_Position = vec4(pos, 0.0, 1.0); }
  `;
  const fsSrc = `#version 300 es
    precision highp float;
    in vec2 vUv;
    uniform float uSeed;
    out vec4 fragColor;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
    void main() {
      vec2 p = vUv * 8.0 + uSeed;
      float acc = 0.0;
      for (int i = 0; i < 24; i++) {
        acc += hash(p + float(i) * 0.13) * 0.04;
        p = mat2(0.8, -0.6, 0.6, 0.8) * p * 1.07;
      }
      fragColor = vec4(acc, acc * 0.8, acc * 0.6, 1.0);
    }
  `;

  const compile = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return s;
  };
  const prog = gl.createProgram()!;
  gl.attachShader(prog, compile(gl.VERTEX_SHADER, vsSrc));
  gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fsSrc));
  gl.linkProgram(prog);
  gl.useProgram(prog);

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'pos');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const uSeed = gl.getUniformLocation(prog, 'uSeed');

  // Warm-up
  gl.uniform1f(uSeed, 0.1);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  gl.finish();

  const targetMs = 1200;
  let frames = 0;
  let activeMs = 0;
  while (activeMs < targetMs) {
    const start = performance.now();
    for (let k = 0; k < 4; k++) {
      gl.uniform1f(uSeed, frames * 0.01);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      frames++;
    }
    gl.finish();
    activeMs += performance.now() - start;
    await new Promise<void>(resolve => setTimeout(resolve, 0));
  }
  const durationMs = Math.max(1, activeMs);
  gl.deleteBuffer(buf);
  gl.deleteProgram(prog);

  const fps = (frames / durationMs) * 1000;
  // Calibrated: ~40 fps -> 140 (ultra-low), ~120 fps -> 360 (low), ~250 fps -> 620 (medium), ~400+ -> 850+ (high)
  const score = Math.max(20, Math.min(1000, Math.round(fps * 2.5)));
  return { score, durationMs: Math.round(durationMs) };
}

/**
 * Probes WebGPU, WebGL2, platform hints, and runs (or loads cached) GPU micro-benchmark.
 * Safe to run at startup before any heavy engine/ML assets load.
 */
export async function detectDeviceProfile(options?: {
  skipBenchmark?: boolean;
  forceRerunBenchmark?: boolean;
  powerPreference?: GPUPowerPreference;
}): Promise<DeviceProfile> {
  const nav = typeof navigator !== 'undefined' ? (navigator as any) : null;
  const win = typeof window !== 'undefined' ? window : null;
  const powerPreference = options?.powerPreference ?? 'high-performance';
  const forceWebGL = win ? new URLSearchParams(win.location.search).get('renderer') === 'webgl' : false;

  // 1. WebGPU probe
  let webgpuAvailable = false;
  let webgpuIsFallback = false;
  let webgpuLimits: WebGPUAdapterLimits | null = null;
  const webgpuAdapterInfo = { vendor: '', architecture: '', device: '', description: '' };
  let probeDevice: GPUDevice | null = null;

  if (nav?.gpu?.requestAdapter) {
    try {
      const adapter: GPUAdapter | null = await nav.gpu.requestAdapter({ powerPreference });
      if (adapter) {
        const info: any = (adapter as any).info || (await (adapter as any).requestAdapterInfo?.()) || {};
        webgpuAdapterInfo.vendor = info.vendor || '';
        webgpuAdapterInfo.architecture = info.architecture || '';
        webgpuAdapterInfo.device = info.device || '';
        webgpuAdapterInfo.description = info.description || '';
        webgpuIsFallback =
          Boolean((adapter as any).isFallbackAdapter) ||
          isSoftwareRenderer(`${webgpuAdapterInfo.description} ${webgpuAdapterInfo.device}`);
        try {
          probeDevice = await adapter.requestDevice();
          webgpuAvailable = true;
          webgpuLimits = {
            maxBufferSize: probeDevice.limits.maxBufferSize,
            maxStorageBufferBindingSize: probeDevice.limits.maxStorageBufferBindingSize,
            maxComputeWorkgroupStorageSize: probeDevice.limits.maxComputeWorkgroupStorageSize
          };
        } catch {
          webgpuAvailable = false;
        }
      }
    } catch {
      webgpuAvailable = false;
    }
  }

  // 2. WebGL2 probe
  let webgl2Available = false;
  let webgl2MaxTextureSize = 0;
  let webgl2Renderer = '';
  let webgl2Vendor = '';
  if (typeof document !== 'undefined') {
    try {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2', { powerPreference }) as WebGL2RenderingContext | null;
      if (gl) {
        webgl2Available = true;
        webgl2MaxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 0;
        const dbg = gl.getExtension('WEBGL_debug_renderer_info');
        webgl2Renderer = dbg
          ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '')
          : String(gl.getParameter(gl.RENDERER) || '');
        webgl2Vendor = dbg
          ? String(gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) || '')
          : String(gl.getParameter(gl.VENDOR) || '');
      }
    } catch {
      webgl2Available = false;
    }
  }

  // 3. Hardware & OS hints
  const hardwareConcurrency = typeof nav?.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : 4;
  const deviceMemoryGB = typeof nav?.deviceMemory === 'number' ? nav.deviceMemory : null;
  const screenWidth = win?.screen?.width ?? 1280;
  const screenHeight = win?.screen?.height ?? 720;
  const devicePixelRatio = win?.devicePixelRatio ?? 1;
  const hasTouch = Boolean(
    (win && 'ontouchstart' in win) || (typeof nav?.maxTouchPoints === 'number' && nav.maxTouchPoints > 0)
  );
  const prefersReducedMotion = Boolean(
    win?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
  );

  let batterySaverHint = false;
  if (typeof nav?.getBattery === 'function') {
    try {
      const batt = await nav.getBattery();
      if (batt && batt.charging === false && typeof batt.level === 'number' && batt.level <= 0.25) {
        batterySaverHint = true;
      }
    } catch {
      batterySaverHint = false;
    }
  }

  const isLikelyIntegratedGpu = classifyIntegratedGpu(
    webgl2Renderer,
    webgpuAdapterInfo.vendor || webgl2Vendor,
    webgpuAdapterInfo.description || webgpuAdapterInfo.device
  );

  const rendererId =
    (forceWebGL ? webgl2Renderer : webgpuAdapterInfo.description) ||
    webgl2Renderer ||
    `${webgpuAdapterInfo.vendor}-${webgpuAdapterInfo.device}` ||
    'unknown-gpu';
  const rendererKey = `${rendererId}${forceWebGL ? '::webgl2' : ''}::${PROFILE_VERSION}`;

  // 4. GPU Micro-Benchmark with IndexedDB cache
  let benchmarkScore = 0;
  let benchmarkBackend: 'webgpu' | 'webgl2' | 'cpu-fallback' = 'cpu-fallback';
  let benchmarkCached = false;
  let benchmarkDurationMs = 0;

  {
    const cached = options?.forceRerunBenchmark ? null : await readCachedBench(rendererKey);
    if (cached && typeof cached.score === 'number') {
      benchmarkScore = cached.score;
      benchmarkBackend = cached.backend;
      benchmarkCached = true;
      benchmarkDurationMs = cached.durationMs;
    } else if (!options?.skipBenchmark && !forceWebGL && webgpuAvailable && probeDevice && !webgpuIsFallback) {
      try {
        const res = await runWebGPUMicroBench(probeDevice);
        benchmarkScore = res.score;
        benchmarkBackend = 'webgpu';
        benchmarkDurationMs = res.durationMs;
      } catch {
        if (webgl2Available) {
          const res = await runWebGL2MicroBench(powerPreference);
          benchmarkScore = res.score;
          benchmarkBackend = 'webgl2';
          benchmarkDurationMs = res.durationMs;
        }
      }
      await writeCachedBench({
        key: rendererKey,
        score: benchmarkScore,
        backend: benchmarkBackend,
        durationMs: benchmarkDurationMs,
        timestamp: Date.now()
      });
    } else if (!options?.skipBenchmark && webgl2Available) {
      const res = await runWebGL2MicroBench(powerPreference);
      benchmarkScore = res.score;
      benchmarkBackend = 'webgl2';
      benchmarkDurationMs = res.durationMs;
      await writeCachedBench({
        key: rendererKey,
        score: benchmarkScore,
        backend: benchmarkBackend,
        durationMs: benchmarkDurationMs,
        timestamp: Date.now()
      });
    } else {
      benchmarkScore = 50;
      benchmarkBackend = 'cpu-fallback';
    }
  }

  if (probeDevice) {
    try {
      probeDevice.destroy();
    } catch {}
  }

  // 5. TrainingBackend capability flag + URL query overrides (?tier=, ?renderer=, ?trainer=)
  let forcedTier: QualityTier | null = null;
  let forcedRenderer: 'auto' | 'webgpu' | 'webgl' | null = null;
  let forcedTrainer: 'auto' | 'webgpu' | 'cpu' | null = null;
  if (typeof window !== 'undefined' && window.location?.search) {
    try {
      const qs = new URLSearchParams(window.location.search);
      const t = qs.get('tier');
      if (t === 'ultra-low' || t === 'low' || t === 'medium' || t === 'high') forcedTier = t;
      const r = qs.get('renderer');
      if (r === 'auto' || r === 'webgpu' || r === 'webgl') forcedRenderer = r;
      const tr = qs.get('trainer');
      if (tr === 'auto' || tr === 'webgpu' || tr === 'cpu') forcedTrainer = tr;
    } catch {}
  }

  const hasMinStorage = Boolean(
    webgpuLimits &&
      webgpuLimits.maxBufferSize >= 64 * 1024 * 1024 &&
      webgpuLimits.maxStorageBufferBindingSize >= 32 * 1024 * 1024
  );
  let trainingBackend: TrainingBackend;
  if (forcedTrainer === 'cpu') {
    trainingBackend = typeof WebAssembly !== 'undefined' ? 'cpu-wasm' : 'none';
  } else if (forcedTrainer === 'webgpu' && webgpuAvailable) {
    trainingBackend = 'webgpu';
  } else if (webgpuAvailable && !webgpuIsFallback && hasMinStorage) {
    trainingBackend = 'webgpu';
  } else if (typeof WebAssembly !== 'undefined') {
    trainingBackend = 'cpu-wasm';
  } else {
    trainingBackend = 'none';
  }

  const softwareRendering = forceWebGL || !webgpuAvailable
    ? isSoftwareRenderer(webgl2Renderer)
    : webgpuIsFallback;

  // 6. Deterministic startup QualityTier (honoring ?tier= override)
  const selection = forcedTier
    ? { tier: forcedTier, reason: `Forced via ?tier=${forcedTier}` }
    : selectQualityTier({
        softwareRendering,
        webgpuAvailable: forcedRenderer === 'webgl' ? false : webgpuAvailable,
        webgpuIsFallback,
        webgl2Available,
        webgl2MaxTextureSize,
        isLikelyIntegratedGpu,
        hardwareConcurrency,
        deviceMemoryGB,
        batterySaverHint,
        benchmarkScore
      });

  return {
    profileVersion: PROFILE_VERSION,
    rendererKey,
    webgpuAvailable,
    webgpuIsFallback,
    webgpuAdapterInfo,
    webgpuLimits,
    webgl2Available,
    webgl2MaxTextureSize,
    webgl2Renderer,
    webgl2Vendor,
    softwareRendering,
    isLikelyIntegratedGpu,
    hardwareConcurrency,
    deviceMemoryGB,
    screenWidth,
    screenHeight,
    devicePixelRatio,
    hasTouch,
    prefersReducedMotion,
    batterySaverHint,
    benchmarkScore,
    benchmarkBackend,
    benchmarkCached,
    benchmarkDurationMs,
    trainingBackend,
    recommendedTier: selection.tier,
    tierReason: selection.reason,
    forcedOverrides: {
      tier: forcedTier,
      renderer: forcedRenderer,
      trainer: forcedTrainer
    }
  };
}

/**
 * Formats a compact one-line startup log for debugging.
 */
export function formatDeviceProfileOneLine(profile: DeviceProfile, activeTier: QualityTier): string {
  const gpu = profile.webgpuAdapterInfo.description || profile.webgl2Renderer || 'unknown-gpu';
  const mem = profile.deviceMemoryGB !== null ? `${profile.deviceMemoryGB}GB` : 'mem?';
  const bench = `${profile.benchmarkScore}(${profile.benchmarkBackend}${profile.benchmarkCached ? ',cached' : `,${profile.benchmarkDurationMs}ms`})`;
  return `[NeuroArena:Profile] tier=${activeTier} (rec=${profile.recommendedTier}: ${profile.tierReason}) | gpu="${gpu}" (${profile.isLikelyIntegratedGpu ? 'iGPU' : 'dGPU'}) | webgpu=${profile.webgpuAvailable} webgl2=${profile.webgl2Available} train=${profile.trainingBackend} | cpu=${profile.hardwareConcurrency}c ${mem} dpr=${profile.devicePixelRatio} | bench=${bench}`;
}
