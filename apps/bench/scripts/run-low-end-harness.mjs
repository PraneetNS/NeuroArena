#!/usr/bin/env node
/**
 * NeuroArena Low-End Emulation Harness (Part C.2–C.5).
 *
 * Launches headed Chrome at 1366x768, DPR 1 against `apps/game` (`vite preview`),
 * using CDP `Emulation.setCPUThrottlingRate` (1x, 4x, 6x):
 *   - Profile P0: active GPU baseline (auto renderer, 1x CPU) -> ultra-low, low, medium
 *   - Profile P1: WebGL2 + 4x CPU throttle (?renderer=webgl&trainer=cpu) -> ultra-low, low
 *   - Profile P2: WebGL2 + 6x CPU throttle (?renderer=webgl&trainer=cpu) -> ultra-low, low
 *
 * Measures:
 *   1. 5 canonical photo spots (5s warm-up, 3 cold-start repeats with a 3-loop memory sequence):
 *      FPS mean/std, p95 frame ms, draw calls, triangles, JS heap MB, budget PASS/FAIL.
 *   2. Concurrent CPU training (default Pebble) + 3D world render at P1 & P2:
 *      training ms/step, game FPS, FPS-floor auto-pause triggered, est. wall time.
 *   3. Cold start on ultra-low at P1:
 *      time to controllable character, wire bytes, peak JS heap, time to first harvestable shard.
 *
 * Note: CDP CPU throttling throttles JS/main-thread/worker CPU, NOT the GPU hardware.
 */

import { spawn, execSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

const argv = process.argv.slice(2);
const argValue = (prefix) => {
  const hit = argv.find((a) => a.startsWith(prefix + '='));
  return hit ? hit.slice(prefix.length + 1) : undefined;
};
const GPU_TARGET = (argValue('--gpu') || process.env.HARNESS_GPU || '').toLowerCase(); // '' | 'integrated' | 'discrete'
if (GPU_TARGET && GPU_TARGET !== 'integrated' && GPU_TARGET !== 'discrete') {
  throw new Error(`Invalid --gpu=${GPU_TARGET}. Expected 'integrated' or 'discrete'.`);
}
const UNCAPPED = argv.includes('--uncapped') || process.env.HARNESS_UNCAPPED === '1';
const USE_BROTLI_SERVER = argv.includes('--brotli') || process.env.HARNESS_SERVER === 'brotli';
const CHECK_GPU_ONLY = argv.includes('--check-gpu-only');

const DISCRETE_GPU_RE = /\bnvidia\b|\bgeforce\b|\brtx\b|\bgtx\b|\bradeon\s*(?:rx|pro)\b/i;
const INTEGRATED_GPU_RE = /\bradeon(?:\(tm\))?\s*(?:\d{3}m|graphics|vega\s*\d+)\b|\bintel.*(?:uhd|iris|arc\s*graphics|hd\s*graphics)\b/i;

function classifyGpu(gpuStr) {
  const s = String(gpuStr || '');
  if (DISCRETE_GPU_RE.test(s)) return 'discrete';
  if (INTEGRATED_GPU_RE.test(s)) return 'integrated';
  return 'unknown';
}

function assertGpuMatches(gpuStr, contextLabel) {
  const actualClass = classifyGpu(gpuStr);
  if (!GPU_TARGET) return actualClass;
  if (actualClass !== GPU_TARGET) {
    throw new Error(
      `GPU MISMATCH ABORT (${contextLabel}): requested --gpu=${GPU_TARGET}, ` +
      `but Chrome actually initialized "${gpuStr || 'UNKNOWN'}" (classified as ${actualClass}). ` +
      `No silent fallback allowed. On Windows, switch Chrome's Graphics Preference ` +
      `(Settings -> System -> Display -> Graphics -> chrome.exe -> ` +
      `${GPU_TARGET === 'integrated' ? 'Power saving' : 'High performance'}).`
    );
  }
  return actualClass;
}

const PORT = Number(process.env.HARNESS_PORT || 4181);
let nextCdpPort = Number(process.env.HARNESS_CDP_PORT || 9260);
const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const REPEATS = Number(process.env.REPEATS || process.env.HARNESS_REPEATS || 3);
const LOOPS = Number(process.env.HARNESS_LOOPS || 3);
const NETWORKS = {
  local: null,
  'fast-4g': { latency: 60, downloadThroughput: 4_000_000 / 8, uploadThroughput: 3_000_000 / 8 },
  'slow-4g': { latency: 150, downloadThroughput: 1_600_000 / 8, uploadThroughput: 750_000 / 8 }
};
const WARMUP_MS = Number(process.env.HARNESS_WARMUP_MS || 5000);
const SAMPLE_MS = Number(process.env.HARNESS_SAMPLE_MS || 2000);

const SPOT_IDS = [
  'ridge_sunrise',
  'meadow_golden_hour',
  'river_midday',
  'camp_dusk',
  'border_blue_hour'
];

const TIER_BUDGETS = {
  'ultra-low': { dc: 70, tris: 90000, fps: 30 },
  low: { dc: 120, tris: 150000, fps: 30 },
  medium: { dc: 250, tris: 400000, fps: 45 },
  high: { dc: 500, tris: 900000, fps: 60 }
};

const PROFILES = [
  { id: 'P0', label: 'Active GPU baseline (1x CPU)', renderer: 'auto', trainer: 'auto', throttle: 1, tiers: ['ultra-low', 'low', 'medium'], emulated: false },
  { id: 'P1', label: 'WebGL2 + 4x CPU throttle', renderer: 'webgl', trainer: 'cpu', throttle: 4, tiers: ['ultra-low', 'low'], emulated: true },
  { id: 'P2', label: 'WebGL2 + 6x CPU throttle', renderer: 'webgl', trainer: 'cpu', throttle: 6, tiers: ['ultra-low', 'low'], emulated: true }
];

function startPreview() {
  if (USE_BROTLI_SERVER) {
    return spawn(process.execPath, [path.resolve(process.cwd(), 'scripts/serve-brotli.mjs'), String(PORT)], {
      cwd: path.resolve(process.cwd(), '../..'),
      stdio: 'pipe'
    });
  }
  return spawn('pnpm', ['--filter', '@na/game', 'preview', '--port', String(PORT), '--strictPort'], {
    cwd: path.resolve(process.cwd(), '../..'),
    shell: true,
    stdio: 'pipe'
  });
}

async function waitForUrl(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return res;
    } catch {}
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error(`Timeout waiting for ${url}`);
}

function connectCdp(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let nextId = 1;
    const pending = new Map();
    const listeners = new Map();
    ws.addEventListener('open', () => {
      resolve({
        send(method, params = {}) {
          return new Promise((res, rej) => {
            const id = nextId++;
            pending.set(id, { res, rej });
            ws.send(JSON.stringify({ id, method, params }));
          });
        },
        on(event, fn) {
          if (!listeners.has(event)) listeners.set(event, []);
          listeners.get(event).push(fn);
        },
        close() { ws.close(); }
      });
    });
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(JSON.stringify(msg.error)));
        else res(msg.result);
      } else if (msg.method && listeners.has(msg.method)) {
        for (const fn of listeners.get(msg.method)) fn(msg.params);
      }
    });
    ws.addEventListener('error', reject);
  });
}

async function launchFreshSession(url, throttleRate, network = 'local') {
  const cdpPort = nextCdpPort++;
  const profileDir = path.join(os.tmpdir(), `na_harness_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
  const chromeArgs = [
    `--remote-debugging-port=${cdpPort}`,
    `--user-data-dir=${profileDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--enable-unsafe-webgpu',
    '--disable-gpu-sandbox',
    '--enable-precise-memory-info',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    '--disable-features=CalculateNativeWinOcclusion',
    '--window-size=1366,768',
  ];
  if (UNCAPPED) {
    chromeArgs.push('--disable-gpu-vsync', '--disable-frame-rate-limit');
  }
  chromeArgs.push('about:blank');
  const chrome = spawn(CHROME_PATH, chromeArgs, { stdio: 'ignore' });

  await waitForUrl(`http://127.0.0.1:${cdpPort}/json/version`);
  const version = await (await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).json();
  const targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json();
  const pageTarget = targets.find(t => t.type === 'page');
  console.error(`[DBG] Connected CDP port=${cdpPort} target=${pageTarget?.url}`);
  const cdp = await connectCdp(pageTarget.webSocketDebuggerUrl);

  await cdp.send('Page.enable');
  await cdp.send('Page.bringToFront');
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.__benchSpawnHeapPeak = 0;
    const sampleSpawnHeap = () => {
      if (performance.memory) window.__benchSpawnHeapPeak = Math.max(window.__benchSpawnHeapPeak, performance.memory.usedJSHeapSize);
      if (!window.__game?.controllable) setTimeout(sampleSpawnHeap, 100);
    };
    sampleSpawnHeap();
  ` });
  await cdp.send('Runtime.enable');
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  if (NETWORKS[network]) await cdp.send('Network.emulateNetworkConditions', { offline: false, ...NETWORKS[network] });
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 1366,
    height: 768,
    deviceScaleFactor: 1,
    mobile: false
  });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttleRate });

  let wireBytes = 0;
  cdp.on('Network.loadingFinished', (p) => {
    wireBytes += p.encodedDataLength || 0;
  });

  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  const navT0 = Date.now();
  console.error(`[DBG] Navigating to ${url}`);
  await cdp.send('Page.navigate', { url });
  // Wait until window.location.href actually matches our target port (not about:blank)
  for (let w = 0; w < 60; w++) {
    await new Promise(r => setTimeout(r, 200));
    try {
      const check = await cdp.send('Runtime.evaluate', { expression: 'location.href', returnByValue: true });
      if (check?.result?.value && String(check.result.value).includes(`localhost:${PORT}`)) break;
    } catch {}
  }
  console.error(`[DBG] Navigated! Waiting for controllable game...`);
  await new Promise(r => setTimeout(r, 600));

  return {
    cdp,
    chromeVersion: version.Browser,
    getWireBytes: () => wireBytes,
    navT0,
    cleanup() {
      try { cdp.close(); } catch {}
      try { chrome.kill(); } catch {}
      if (process.platform === 'win32' && chrome.pid) {
        try { spawn('taskkill', ['/PID', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {}
      }
      try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch {}
    }
  };
}

async function waitForControllableGame(cdp) {
  const expr = `
    (async () => {
      for (let i = 0; i < 240; i++) {
        if (window.__game?.controllable === true || (window.__game && window.__game.controllable === undefined && window.__game.world?.terrain?.getStats(window.__game.world.camera).visibleChunks > 0)) return 'ready';
        if (window.__game) { await new Promise(r => setTimeout(r, 250)); continue; }
        const btns = Array.from(document.querySelectorAll('button'));
        const enterBtn = btns.find(b => /enter|start|play|continue|launch|explore|begin|world/i.test(b.textContent || '')) || btns[0];
        if (enterBtn && !enterBtn.disabled) enterBtn.click();
        await new Promise(r => setTimeout(r, 250));
      }
      const btnTexts = Array.from(document.querySelectorAll('button')).map(b => b.textContent?.trim());
      throw new Error('Game did not reach controllable state; url=' + location.href + ' hasGame=' + Boolean(window.__game) + ' btns=' + JSON.stringify(btnTexts));
    })()
  `;
  const r = await cdp.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
  const gpuRes = await cdp.send('Runtime.evaluate', {
    expression: `(() => {
      const g = window.__game;
      const stats = g?.world?.getFullStats?.();
      return {
        gpu: stats?.gpuName || g?.deviceProfile?.webgl2Renderer || 'unknown',
        backend: stats?.backendName || 'unknown',
        screenW: screen.width,
        screenH: screen.height,
        dpr: window.devicePixelRatio
      };
    })()`,
    returnByValue: true
  });
  const info = gpuRes.result?.value || { gpu: 'unknown', backend: 'unknown' };
  const gpuClass = assertGpuMatches(info.gpu, `${info.backend}`);
  return { ...info, gpuClass };
}

async function probeDisplayRefreshHz(cdp) {
  // Sample post-warmup steady-state rAF cadence so cold-start shader compilation
  // does not drag median dt down (previously caused 43.3 Hz during an uncapped 293 FPS run).
  const r = await cdp.send('Runtime.evaluate', {
    expression: `new Promise(resolve => {
      const dts = [];
      let last = performance.now();
      const end = last + 1000;
      function tick(now) {
        const dt = now - last; last = now;
        if (dt > 0.5 && dt < 50) dts.push(dt);
        if (now >= end) {
          dts.sort((a, b) => a - b);
          const med = dts.length ? dts[Math.floor(dts.length / 2)] : 16.67;
          const p10 = dts.length ? dts[Math.floor(dts.length * 0.1)] : med;
          const p90 = dts.length ? dts[Math.floor(dts.length * 0.9)] : med;
          const estHz = +(1000 / med).toFixed(1);
          const spreadRatio = (p90 - p10) / Math.max(0.1, med);
          const commonHz = [60, 75, 90, 120, 144, 165, 240];
          const nearRefresh = commonHz.some(h => Math.abs(estHz - h) / h < 0.03);
          resolve({ medianFrameMs: +med.toFixed(2), estHz, spreadRatio: +spreadRatio.toFixed(3), likelyVsyncLocked: nearRefresh && spreadRatio < 0.08, samples: dts.length });
        } else requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    })`,
    awaitPromise: true,
    returnByValue: true
  });
  return r.result?.value || { medianFrameMs: 0, estHz: 0, spreadRatio: 0, likelyVsyncLocked: false, samples: 0 };
}

async function measureSpotStats(cdp, spotIds, warmupMs, sampleMs, loops = 1) {
  const expr = `
    (async () => {
      const game = window.__game;
      // 5s cold-start warm-up
      await new Promise(r => setTimeout(r, ${warmupMs}));
      const out = [];
      for (let loop = 0; loop < ${loops}; loop++) for (const spotId of ${JSON.stringify(spotIds)}) {
        if (typeof game.setPhotoSpot === 'function') {
          game.setPhotoSpot(spotId);
        }
        await new Promise(r => setTimeout(r, 800));
        const dts = [];
        let peakHeap = 0;
        let last = performance.now();
        const tEnd = last + ${sampleMs};
        await new Promise(resolve => {
          function tick(now) {
            const dt = now - last;
            last = now;
            if (dt > 0 && dt < 1000) dts.push(dt);
            if (performance.memory) peakHeap = Math.max(peakHeap, performance.memory.usedJSHeapSize);
            if (now >= tEnd) resolve();
            else requestAnimationFrame(tick);
          }
          requestAnimationFrame(tick);
        });
        dts.sort((a, b) => a - b);
        const meanDt = dts.reduce((a, b) => a + b, 0) / Math.max(1, dts.length);
        const fps = 1000 / Math.max(1, meanDt);
        const p95Ms = dts[Math.min(dts.length - 1, Math.floor(dts.length * 0.95))] || meanDt;
        const stats = game.world.getFullStats();
        const heapMB = performance.memory ? performance.memory.usedJSHeapSize / 1048576 : 0;
        out.push({
          spotId,
          loop: loop + 1,
          fps: +fps.toFixed(1),
          camera: game.world.camera.position.toArray(),
          p95Ms: +p95Ms.toFixed(1),
          drawCalls: stats.drawCalls,
          triangles: stats.totalTriangles,
          heapMB: +heapMB.toFixed(1),
          sampledPeakHeapMB: +(peakHeap / 1048576).toFixed(1),
          backend: stats.backendName,
          gpu: stats.gpuName || game.deviceProfile?.webgl2Renderer,
          geometries: game.world.renderer.info?.memory?.geometries,
          textures: game.world.renderer.info?.memory?.textures,
          gpuMemoryEstimateMB: stats.gpuMemoryMB,
          tier: stats.qualityTier
        });
      }
      return out;
    })()
  `;
  const r = await cdp.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
  return r.result.value;
}

async function captureContactSheet(cdp, profile, tier) {
  const images = [];
  const wasVisible = await cdp.send('Runtime.evaluate', { expression: 'window.__game.statsOverlay.isVisible()', returnByValue: true });
  await cdp.send('Runtime.evaluate', { expression: 'window.__game.statsOverlay.setVisible(false)', returnByValue: true });
  try {
  for (const spotId of SPOT_IDS) {
    const r = await cdp.send('Runtime.evaluate', { expression: `window.__game.setPhotoSpot(${JSON.stringify(spotId)});`, returnByValue: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
    await new Promise(resolve => setTimeout(resolve, 1500));
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    images.push({ spotId, data: shot.data });
  }
  const composed = await cdp.send('Runtime.evaluate', { expression: `(async () => {
    const images = ${JSON.stringify(images)};
    const canvas = document.createElement('canvas');
    const w = 683, h = 384, header = 30;
    canvas.width = w * 2; canvas.height = (h + header) * Math.ceil(images.length / 2);
    const ctx = canvas.getContext('2d'); ctx.fillStyle = '#080d17'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < images.length; i++) {
      const img = new Image(); img.src = 'data:image/png;base64,' + images[i].data; await img.decode();
      const x = i % 2 * w, y = Math.floor(i / 2) * (h + header);
      ctx.drawImage(img, x, y + header, w, h);
      ctx.font = '16px sans-serif'; ctx.fillStyle = '#e8e4da'; ctx.fillText(images[i].spotId, x + 12, y + 21);
    }
    return canvas.toDataURL('image/png').split(',')[1];
  })()`, awaitPromise: true, returnByValue: true });
  if (composed.exceptionDetails) throw new Error(JSON.stringify(composed.exceptionDetails));
  const file = path.resolve('../../docs/screenshots', `low-end-${profile.id}-${tier}.png`);
  fs.writeFileSync(file, Buffer.from(composed.result.value, 'base64'));
  return file;
  } finally {
    if (wasVisible.result.value) await cdp.send('Runtime.evaluate', { expression: 'window.__game.statsOverlay.setVisible(true)', returnByValue: true });
  }
}

async function traceMainThread(cdp) {
  const events = [];
  cdp.on('Tracing.dataCollected', ({ value }) => events.push(...value));
  const finished = new Promise(resolve => cdp.on('Tracing.tracingComplete', resolve));
  await cdp.send('Tracing.start', { categories: 'devtools.timeline,blink.user_timing,v8,disabled-by-default-devtools.timeline', transferMode: 'ReportEvents' });
  const sample = await cdp.send('Runtime.evaluate', { expression: `(async () => {
    const game = window.__game;
    game.setPhotoSpot('camp_dusk');
    await new Promise(resolve => setTimeout(resolve, 1000));
    const totals = {};
    const originals = [];
    let nestedTime = 0;
    for (const [group, object, method] of [
      ['player', game.player, 'update'], ['camera', game.world, 'updateCamera'],
      ['shards', game.shardWorld, 'update'], ['terrain', game.world.terrain, 'update'],
      ['environment', game.world.environment, 'update'], ['world', game.world, 'update'],
      ['render submission', game.world, 'render'], ['HUD', game, 'updateHUD'],
      ['ShardHUD', game, 'renderShardHUD'], ['stats', game.statsOverlay, 'update']
    ]) {
      if (!object || typeof object[method] !== 'function') continue;
      const original = object[method];
      originals.push([object, method, original]);
      object[method] = function (...args) {
        const initialNested = nestedTime;
        const start = performance.now();
        try { return original.apply(this, args); }
        finally {
          const elapsed = performance.now() - start;
          totals[group] = (totals[group] || 0) + Math.max(0, elapsed - (nestedTime - initialNested));
          nestedTime = initialNested + elapsed;
        }
      };
    }
    let frames = 0;
    const start = performance.now();
    try {
      await new Promise(resolve => { const tick = now => { frames++; if (now - start >= 3000) resolve(); else requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
      return { frames, gpu: game.world.getFullStats().gpuName, measuredDurationMs: performance.now() - start, functionGroupMsPerFrame: Object.fromEntries(Object.entries(totals).map(([name, ms]) => [name, +(ms / frames).toFixed(3)])) };
    } finally {
      for (const [object, method, original] of originals) object[method] = original;
    }
  })()`, awaitPromise: true, returnByValue: true });
  await cdp.send('Tracing.end');
  await finished;
  const main = events.find(e => e.name === 'thread_name' && e.args?.name === 'CrRendererMain' && events.some(f => f.pid === e.pid && f.tid === e.tid && f.name === 'FireAnimationFrame'));
  if (!main) return { ...sample.result.value, error: 'Renderer main thread missing from trace' };
  const totals = {};
  const groups = { Layout: 'style/layout', UpdateLayoutTree: 'style/layout', RecalculateStyles: 'style/layout', Paint: 'render', PrePaint: 'render', CompositeLayers: 'render', RasterTask: 'render', MinorGC: 'GC', MajorGC: 'GC', V8GCScavenger: 'GC', V8GCIncrementalMarking: 'GC', FunctionCall: 'scripting', EvaluateScript: 'scripting', RunMicrotasks: 'scripting' };
  // Exclusive time: use the deepest classified complete event for each interval.
  const spans = events.filter(e => e.pid === main.pid && e.tid === main.tid && e.ph === 'X' && e.dur > 0 && groups[e.name]);
  const points = spans.flatMap(e => [{ time: e.ts, event: e, start: true }, { time: e.ts + e.dur, event: e, start: false }]).sort((a,b) => a.time-b.time);
  const active = new Set();
  let last = points[0]?.time || 0;
  for (const point of points) {
    const deepest = [...active].sort((a,b) => b.ts-a.ts || a.dur-b.dur)[0];
    if (deepest) {
      const name = deepest.name === 'FunctionCall' && deepest.args?.data?.functionName ? `scripting: ${deepest.args.data.functionName}` : groups[deepest.name];
      totals[name] = (totals[name] || 0) + point.time - last;
    }
    if (point.start) active.add(point.event); else active.delete(point.event);
    last = point.time;
  }
  return { ...sample.result.value, eventCount: events.length, exclusiveMilliseconds: Object.fromEntries(Object.entries(totals).map(([key,value]) => [key, +(value/1000).toFixed(2)])) };
}

async function runConcurrentTest(profile, focus = false) {
  // Let AdaptiveQuality choose tier (no ?tier= override), force ?renderer=webgl&trainer=cpu
  const url = `http://localhost:${PORT}/?direct=1&renderer=${profile.renderer}&trainer=${profile.trainer}`;
  const sess = await launchFreshSession(url, profile.throttle);
  try {
    await waitForControllableGame(sess.cdp);
    const expr = `
      (async () => {
        const game = window.__game;
        const mlCore = window.__mlCore || await window.__loadMLCore();
        // Let AdaptiveQuality settle for 5s
        await new Promise(r => setTimeout(r, 5000));
        const aqBefore = game.adaptiveQuality?.getState();
        const chosenTier = aqBefore?.currentTier || game.activeTier;

        // Launch default Pebble CPU training concurrently with 3D world rendering
        const cfg = mlCore.MODEL_PRESETS.Pebble.config;
        const budget = mlCore.getTrainingBudget('cpu-wasm', chosenTier, game.deviceProfile?.batterySaverHint || false);
        const trainer = new mlCore.CpuWasmTrainer({ maxThreads: budget.maxCpuThreads });
        await trainer.init(cfg, { vocabSize: 1024, version: 'bpe1024-v2' }, {
          batchSize: budget.batchSize,
          contextLen: budget.seqLen,
          lr: 4e-3,
          warmupSteps: 20,
          totalSteps: 1500,
          seed: 42,
          threads: budget.maxCpuThreads
        });

        const B = budget.batchSize, T = budget.seqLen;
        const inputs = new Uint32Array(B * T);
        const targets = new Uint32Array(B * T);
        for (let i = 0; i < B * T; i++) { inputs[i] = (i * 17) % 1024; targets[i] = ((i + 1) * 17) % 1024; }
        const batch = { inputs, targets, batchSize: B, seqLen: T };

        // Measure game FPS & training ms/step simultaneously over 30 steps
        const frameDts = [];
        let running = true;
        let fpsFloorTriggered = false;
        let paused = false;
        let dutyDelay = 0;
        game.activeRuntime = { isRunning: () => running && !paused, setRenderDutyCycle: ms => { dutyDelay = ms; }, setThrottle: () => {}, pause: () => { paused = true; }, resume: () => { paused = false; } };
        if (${focus}) game.setFocusTraining(true);
        const tierHistory = [{ step: 0, tier: game.world.getFullStats().qualityTier }];
        const fpsFloor = (chosenTier === 'ultra-low' || chosenTier === 'low' ? 30 : 45) * 0.75;
        let lastF = performance.now();
        function fLoop(now) {
          const dt = now - lastF;
          lastF = now;
          if (dt > 0 && dt < 1000) frameDts.push(dt);
          if (frameDts.length >= 15) {
            const recent = frameDts.slice(-15);
            const avgFps = 1000 / (recent.reduce((a, b) => a + b, 0) / recent.length);
            if (avgFps < fpsFloor) fpsFloorTriggered = true;
          }
          if (running) requestAnimationFrame(fLoop);
        }
        requestAnimationFrame(fLoop);

        await trainer.step(batch); // warmup
        const t0 = performance.now();
        const initialFrames = game.renderedFrames;
        const N = 1500;
        let completed = 0;
        for (let i = 0; i < N && !paused; i++) {
          if (dutyDelay) await new Promise(resolve => setTimeout(resolve, dutyDelay));
          await trainer.step(batch);
          completed++;
          const tier = game.world.getFullStats().qualityTier;
          if (tier !== tierHistory.at(-1).tier) tierHistory.push({ step: completed, tier });
        }
        const elapsedMs = performance.now() - t0;
        running = false;
        trainer.dispose();

        const msPerStep = elapsedMs / Math.max(1, completed);
        const meanFrameDt = frameDts.reduce((a, b) => a + b, 0) / Math.max(1, frameDts.length);
        const gameFps = typeof initialFrames === "number" ? (game.renderedFrames - initialFrames) * 1000 / elapsedMs : 1000 / Math.max(1, meanFrameDt);
        const estWallSec = elapsedMs / 1000;
        game.setFocusTraining(false);
        game.activeRuntime = null;

        return {
          chosenTier,
          focus: ${focus},
          tierHistory,
          completedSteps: completed,
          paused,
          gpu: game.world.getFullStats().gpuName,
          threads: budget.maxCpuThreads,
          budgetSteps: N,
          trainMsPerStep: +msPerStep.toFixed(2),
          gameFps: +gameFps.toFixed(1),
          fpsFloorTriggered,
          actualWallSec: +estWallSec.toFixed(1)
        };
      })()
    `;
    const r = await sess.cdp.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
    return r.result.value;
  } finally {
    sess.cleanup();
  }
}

async function runPebbleSeeds() {
  const sess = await launchFreshSession(`http://localhost:${PORT}/?direct=1&tier=ultra-low&renderer=webgl&trainer=cpu`, 1);
  const results = [];
  try {
    await waitForControllableGame(sess.cdp);
    for (const seed of [42, 101, 202, 303, 404]) {
      const r = await sess.cdp.send('Runtime.evaluate', { expression: `(async () => {
        const core = window.__mlCore || await window.__loadMLCore();
        const [train, val] = await Promise.all(['/assets/train_tokens_174k.bin','/assets/val_tokens_215k.bin'].map(async url => new Uint32Array(new Uint16Array(await (await fetch(url)).arrayBuffer()))));
        const B = 8, T = 64, totalSteps = 1500, seed = ${seed}, config = core.MODEL_PRESETS.Pebble.config;
        const trainer = new core.CpuWasmTrainer({ maxThreads: 1 });
        await trainer.init(config, { vocabSize: 1024, version: 'bpe1024-v2' }, { batchSize: B, contextLen: T, lr: 0.004, minLR: 0.0004, warmupSteps: 50, totalSteps, weightDecay: 0.1, maxGradNorm: 1, seed, threads: 1 });
        try {
          const loader = core.DataLoader.fromSplits(train, val, seed);
          const validation = core.DataLoader.fromSplits(train, val, 999999);
          const batches = Array.from({ length: 8 }, () => { const b = validation.getBatch('val', B, T); return { inputs: b.inputs, targets: b.targets, batchSize: B, seqLen: T }; });
          let best = Infinity, final = Infinity;
          const start = performance.now();
          for (let step = 1; step <= totalSteps; step++) {
            const b = loader.getBatch('train', B, T);
            await trainer.step({ inputs: b.inputs, targets: b.targets, batchSize: B, seqLen: T });
            if (step % 250 === 0) { final = await trainer.evalLoss(batches); best = Math.min(best, final); }
          }
          return { seed, bestValNats: best, finalValNats: final, threshold: 4.6695, margin: 4.6695 - best, wallSec: (performance.now()-start)/1000, gpu: window.__game.world.getFullStats().gpuName, trainTokens: train.length, valTokens: val.length };
        } finally { trainer.dispose(); }
      })()`, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
      results.push(r.result.value);
      console.error(`[Pebble result] ${JSON.stringify(results.at(-1))}`);
    }
    return results;
  } finally { sess.cleanup(); }
}

async function runColdStart(profile, network) {
  const url = `http://localhost:${PORT}/?direct=1&tier=ultra-low&renderer=${profile.renderer}&trainer=${profile.trainer}`;
  const sess = await launchFreshSession(url, profile.throttle, network);
  try {
    await waitForControllableGame(sess.cdp);
    const controllableSec = (Date.now() - sess.navT0) / 1000;
    const wireBytesAtControllable = sess.getWireBytes();

    const expr = `
      (async () => {
        const game = window.__game;
        let firstShardMs = 0;
        const t0 = performance.now();
        while (performance.now() - t0 < 15000) {
          const shards = game.shardWorld?.worldState?.shards || [];
          if (shards.some(s => game.shardWorld.isShardHarvestable(s))) {
            firstShardMs = performance.now() - t0;
            break;
          }
          await new Promise(r => setTimeout(r, 100));
        }
        const heapMB = performance.memory ? performance.memory.usedJSHeapSize / 1048576 : 0;
        return {
          controllableMark: performance.getEntriesByName('na-controllable')[0]?.startTime,
          firstShardMark: performance.getEntriesByName('na-first-harvestable')[0]?.startTime,
          firstShardExtraSec: +(firstShardMs / 1000).toFixed(2),
          shardCount: game.shardWorld.worldState.shards.filter(s => game.shardWorld.isShardHarvestable(s)).length,
          gpu: game.world.getFullStats().gpuName,
          peakHeapMB: +(Math.max(window.__benchSpawnHeapPeak || 0, heapMB * 1048576) / 1048576).toFixed(1)
        };
      })()
    `;
    const r = await sess.cdp.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    const val = r.result.value;
    return {
      profile: profile.id,
      network,
      controllableSec: +((val.controllableMark ?? controllableSec * 1000) / 1000).toFixed(2),
      firstHarvestableShardSec: +((val.firstShardMark ?? (controllableSec + val.firstShardExtraSec) * 1000) / 1000).toFixed(2),
      wireMB: +(wireBytesAtControllable / 1048576).toFixed(2),
      wireBytes: wireBytesAtControllable,
      peakHeapMB: val.peakHeapMB,
      shardCount: val.shardCount,
      gpu: val.gpu,
      chrome: sess.chromeVersion
    };
  } finally {
    sess.cleanup();
  }
}

const server = startPreview();
try {
  await waitForUrl(`http://localhost:${PORT}/`);
  if (CHECK_GPU_ONLY) {
    const resolvedChrome = fs.existsSync(CHROME_PATH) ? fs.realpathSync(CHROME_PATH) : path.resolve(CHROME_PATH);
    let regOutput = '';
    if (process.platform === 'win32') {
      try { regOutput = execSync('reg query "HKCU\\Software\\Microsoft\\DirectX\\UserGpuPreferences"', { encoding: 'utf8' }); }
      catch (e) { regOutput = String(e.message || e); }
    }
    console.error(`[check-gpu-only] resolvedChromePath=${resolvedChrome}`);
    console.error(`[check-gpu-only] regQuery:\n${regOutput.trim()}`);
    const sess = await launchFreshSession(`http://localhost:${PORT}/?direct=1&tier=ultra-low&renderer=webgl&trainer=cpu`, 1);
    try {
      const gpuInfo = await waitForControllableGame(sess.cdp);
      const refresh = await probeDisplayRefreshHz(sess.cdp);
      console.log(JSON.stringify({ resolvedChromePath: resolvedChrome, regQuery: regOutput.trim(), gpuInfo, requestedGpu: GPU_TARGET || 'any', uncapped: UNCAPPED, vsyncCapped: !UNCAPPED, refreshProbe: refresh, chrome: sess.chromeVersion }, null, 2));
    } finally {
      sess.cleanup();
    }
    process.exit(0);
  }
  const spotTable = [];
  const traceSummaries = [];
  let displayRefreshInfo = null;
  console.error(`[Harness] Config: gpuTarget=${GPU_TARGET || 'any'} uncapped=${UNCAPPED} (vsyncCapped=${!UNCAPPED}) server=${USE_BROTLI_SERVER ? 'brotli' : 'vite-preview'} repeats=${REPEATS} loops=${LOOPS}`);

  for (const prof of (process.env.HARNESS_COLD_ONLY || process.env.HARNESS_SEEDS_ONLY || process.env.HARNESS_CONCURRENT_ONLY ? [] : [...PROFILES].reverse()).filter(p => !process.env.HARNESS_PROFILE || p.id === process.env.HARNESS_PROFILE)) {
    for (const tier of prof.tiers.filter(t => !process.env.HARNESS_TIER || t === process.env.HARNESS_TIER)) {
      console.error(`[Harness] Running ${prof.id} (${prof.throttle}x CPU, ${prof.renderer}) @ ${tier} (${REPEATS} cold-start repeats)...`);
      const allSamples = [];
      for (let rep = 0; rep < REPEATS; rep++) {
        const url = `http://localhost:${PORT}/?direct=1&tier=${tier}&renderer=${prof.renderer}&trainer=${prof.trainer}`;
        const sess = await launchFreshSession(url, prof.throttle);
        try {
          const gpuInfo = await waitForControllableGame(sess.cdp);
          if (process.env.HARNESS_TRACE && rep === 0 && prof.id === 'P2' && tier === 'ultra-low') {
            traceSummaries.push(await traceMainThread(sess.cdp));
            console.error(`[Trace result] ${JSON.stringify(traceSummaries.at(-1))}`);
          }
          const spots = await measureSpotStats(sess.cdp, SPOT_IDS, WARMUP_MS, SAMPLE_MS, rep === 0 && tier !== 'medium' ? LOOPS : 1);
          if (!displayRefreshInfo) {
            displayRefreshInfo = await probeDisplayRefreshHz(sess.cdp);
            console.error(`[Harness] Post-warmup rAF probe: ${displayRefreshInfo.estHz} Hz (median ${displayRefreshInfo.medianFrameMs} ms, spread=${displayRefreshInfo.spreadRatio}, likelyVsyncLocked=${displayRefreshInfo.likelyVsyncLocked}, vsyncCapped=${!UNCAPPED}) | GPU: ${gpuInfo.gpu} [${gpuInfo.gpuClass}]`);
          }
          const beforeGc = await sess.cdp.send('Runtime.getHeapUsage');
          await sess.cdp.send('HeapProfiler.collectGarbage');
          const afterGc = await sess.cdp.send('Runtime.getHeapUsage');
          const heapAfterLoop = { beforeGcMB: +(beforeGc.usedSize / 1048576).toFixed(1), afterGcMB: +(afterGc.usedSize / 1048576).toFixed(1) };
          console.error(`[Heap after loop] ${JSON.stringify({ profile: prof.id, tier, repeat: rep + 1, gpu: spots[0]?.gpu, ...heapAfterLoop })}`);
          allSamples.push(...spots.map(spot => ({ ...spot, repeat: rep + 1, chrome: sess.chromeVersion, heapAfterLoop })));
          if (process.env.HARNESS_SCREENSHOTS && prof.id === 'P2' && rep === 0 && tier !== 'medium') {
            console.error(`[Contact sheet] ${await captureContactSheet(sess.cdp, prof, tier)}`);
          }
          console.error(`[Harness]   ${prof.id} @ ${tier} repeat ${rep + 1}/${REPEATS} done (avg fps ${(spots.reduce((a, b) => a + b.fps, 0) / spots.length).toFixed(1)})`);
        } finally {
          sess.cleanup();
        }
      }
      const fpsVals = allSamples.map(s => s.fps);
      const meanFps = fpsVals.reduce((a, b) => a + b, 0) / fpsVals.length;
      const stdFps = Math.sqrt(fpsVals.reduce((a, b) => a + (b - meanFps) ** 2, 0) / fpsVals.length);
      const p95Ms = Math.max(...allSamples.map(s => s.p95Ms));
      const maxDc = Math.max(...allSamples.map(s => s.drawCalls));
      const maxTris = Math.max(...allSamples.map(s => s.triangles));
      const maxHeap = Math.max(...allSamples.map(s => s.sampledPeakHeapMB ?? s.heapMB));
      const b = TIER_BUDGETS[tier];
      const minimumFps = prof.id === 'P1' && tier === 'low' ? 45 : b.fps;
      const pass = allSamples.every(s => s.fps >= minimumFps && s.drawCalls <= b.dc && s.triangles <= b.tris && (prof.id !== 'P2' || tier !== 'ultra-low' || s.p95Ms <= 45));

      spotTable.push({
        profile: prof.id,
        emulatedCpu: prof.emulated,
        throttle: `${prof.throttle}x`,
        tier,
        backend: allSamples[0]?.backend || 'unknown',
        gpu: allSamples[0]?.gpu || 'unknown',
        gpuClass: classifyGpu(allSamples[0]?.gpu),
        vsyncCapped: !UNCAPPED,
        rafProbeHz: displayRefreshInfo?.estHz ?? null,
        chrome: allSamples[0]?.chrome,
        samples: allSamples,
        fpsMean: +meanFps.toFixed(1),
        fpsStd: +stdFps.toFixed(1),
        p95FrameMs: +p95Ms.toFixed(1),
        maxDrawCalls: maxDc,
        maxTriangles: maxTris,
        jsHeapMB: +maxHeap.toFixed(1),
        budgetPass: pass,
        budgetDetail: `dc<=${b.dc}(${maxDc <= b.dc ? 'OK' : 'FAIL'}), tris<=${b.tris}(${maxTris <= b.tris ? 'OK' : 'FAIL'}), fps>=${minimumFps}(${allSamples.every(s => s.fps >= minimumFps) ? 'OK' : 'FAIL'})`
      });
      console.error(`[Spot result] ${JSON.stringify(spotTable.at(-1))}`);
    }
  }

  const concurrentP1 = (process.env.HARNESS_SPOTS_ONLY || process.env.HARNESS_COLD_ONLY || process.env.HARNESS_SEEDS_ONLY) ? null : await runConcurrentTest(PROFILES[1]);
  if (concurrentP1) console.error(`[Concurrent result] ${JSON.stringify({ profile: 'P1', ...concurrentP1 })}`);
  const concurrentP2 = (process.env.HARNESS_SPOTS_ONLY || process.env.HARNESS_COLD_ONLY || process.env.HARNESS_SEEDS_ONLY) ? null : await runConcurrentTest(PROFILES[2]);
  if (concurrentP2) console.error(`[Concurrent result] ${JSON.stringify({ profile: 'P2', ...concurrentP2 })}`);
  const focusP1 = (process.env.HARNESS_SPOTS_ONLY || process.env.HARNESS_COLD_ONLY || process.env.HARNESS_SEEDS_ONLY) ? null : await runConcurrentTest(PROFILES[1], true);
  if (focusP1) console.error(`[Concurrent result] ${JSON.stringify({ profile: 'P1', ...focusP1 })}`);
  const focusP2 = (process.env.HARNESS_SPOTS_ONLY || process.env.HARNESS_COLD_ONLY || process.env.HARNESS_SEEDS_ONLY) ? null : await runConcurrentTest(PROFILES[2], true);
  if (focusP2) console.error(`[Concurrent result] ${JSON.stringify({ profile: 'P2', ...focusP2 })}`);
  const coldStarts = [];
  if (!process.env.HARNESS_SPOTS_ONLY && !process.env.HARNESS_SEEDS_ONLY && !process.env.HARNESS_CONCURRENT_ONLY) {
    for (const prof of PROFILES.filter(p => !process.env.HARNESS_PROFILE || p.id === process.env.HARNESS_PROFILE)) {
      for (const network of Object.keys(NETWORKS).filter(n => !process.env.HARNESS_NETWORK || n === process.env.HARNESS_NETWORK)) {
        for (let repeat = 0; repeat < REPEATS; repeat++) {
          coldStarts.push(await runColdStart(prof, network));
          console.error(`[Cold result] ${JSON.stringify(coldStarts.at(-1))}`);
        }
      }
    }
  }

  const pebbleSeeds = process.env.HARNESS_SPOTS_ONLY || process.env.HARNESS_COLD_ONLY || process.env.HARNESS_CONCURRENT_ONLY ? [] : await runPebbleSeeds();
  console.log(JSON.stringify({
    host: { cpu: os.cpus()[0].model, cores: os.cpus().length },
    viewport: '1366x768 DPR 1',
    requestedGpu: GPU_TARGET || 'any',
    uncapped: UNCAPPED,
    vsyncCapped: !UNCAPPED,
    displayRefreshProbe: displayRefreshInfo,
    serverMode: USE_BROTLI_SERVER ? 'brotli-static' : 'vite-preview',
    warmupMs: WARMUP_MS,
    repeats: REPEATS,
    spotTable,
    traceSummaries,
    concurrent: { P1: concurrentP1, P2: concurrentP2, focusP1, focusP2 },
    coldStarts,
    pebbleSeeds
  }, null, 2));
} catch (err) {
  console.error('Harness error:', err);
  process.exitCode = 1;
} finally {
  if (process.platform === 'win32' && server.pid) {
    const killer = spawn('taskkill', ['/PID', String(server.pid), '/T', '/F'], { stdio: 'ignore' });
    await new Promise(resolve => { killer.once('exit', resolve); killer.once('error', resolve); });
  } else server.kill();
  process.exit(process.exitCode || 0);
}
