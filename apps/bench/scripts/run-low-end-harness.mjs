#!/usr/bin/env node
/**
 * NeuroArena Low-End Emulation Harness (Part C.2–C.5).
 *
 * Launches headed Chrome at 1366x768, DPR 1 against `apps/game` (`vite preview`),
 * using CDP `Emulation.setCPUThrottlingRate` (1x, 4x, 6x):
 *   - Profile P0: RTX 3050 baseline (auto renderer, 1x CPU) -> ultra-low, low, medium
 *   - Profile P1: WebGL2 + 4x CPU throttle (?renderer=webgl&trainer=cpu) -> ultra-low, low
 *   - Profile P2: WebGL2 + 6x CPU throttle (?renderer=webgl&trainer=cpu) -> ultra-low, low
 *
 * Measures:
 *   1. 5 canonical photo spots (5s warm-up, 3 cold-start repeats):
 *      FPS mean/std, p95 frame ms, draw calls, triangles, JS heap MB, budget PASS/FAIL.
 *   2. Concurrent CPU training (default Pebble) + 3D world render at P1 & P2:
 *      training ms/step, game FPS, FPS-floor auto-pause triggered, est. wall time.
 *   3. Cold start on ultra-low at P1:
 *      time to controllable character, wire bytes, peak JS heap, time to first harvestable shard.
 *
 * Note: CDP CPU throttling throttles JS/main-thread/worker CPU, NOT the GPU hardware.
 */

import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

const PORT = 4181;
let nextCdpPort = 9260;
const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const REPEATS = Number(process.env.HARNESS_REPEATS || 3);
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
  'ultra-low': { dc: 80, tris: 90000, fps: 30 },
  low: { dc: 120, tris: 150000, fps: 30 },
  medium: { dc: 250, tris: 400000, fps: 45 },
  high: { dc: 500, tris: 900000, fps: 60 }
};

const PROFILES = [
  { id: 'P0', label: 'RTX 3050 baseline (1x CPU)', renderer: 'auto', trainer: 'auto', throttle: 1, tiers: ['ultra-low', 'low', 'medium'], emulated: false },
  { id: 'P1', label: 'WebGL2 + 4x CPU throttle', renderer: 'webgl', trainer: 'cpu', throttle: 4, tiers: ['ultra-low', 'low'], emulated: true },
  { id: 'P2', label: 'WebGL2 + 6x CPU throttle', renderer: 'webgl', trainer: 'cpu', throttle: 6, tiers: ['ultra-low', 'low'], emulated: true }
];

function startPreview() {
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

async function launchFreshSession(url, throttleRate) {
  const cdpPort = nextCdpPort++;
  const profileDir = path.join(os.tmpdir(), `na_harness_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
  const chrome = spawn(CHROME_PATH, [
    `--remote-debugging-port=${cdpPort}`,
    `--user-data-dir=${profileDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--enable-unsafe-webgpu',
    '--disable-gpu-sandbox',
    '--enable-precise-memory-info',
    '--window-size=1366,768',
    'about:blank'
  ], { stdio: 'ignore' });

  await waitForUrl(`http://127.0.0.1:${cdpPort}/json/version`);
  const targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json();
  const pageTarget = targets.find(t => t.type === 'page');
  console.error(`[DBG] Connected CDP port=${cdpPort} target=${pageTarget?.url}`);
  const cdp = await connectCdp(pageTarget.webSocketDebuggerUrl);

  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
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
        if (window.__game && window.__game.world && window.__game.shardWorld) return 'ready';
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
}

async function measureSpotStats(cdp, spotIds, warmupMs, sampleMs) {
  const expr = `
    (async () => {
      const game = window.__game;
      // 5s cold-start warm-up
      await new Promise(r => setTimeout(r, ${warmupMs}));
      const out = [];
      for (const spotId of ${JSON.stringify(spotIds)}) {
        if (typeof game.teleportToPhotoSpot === 'function') {
          game.teleportToPhotoSpot(spotId);
        }
        await new Promise(r => setTimeout(r, 800));
        const dts = [];
        let last = performance.now();
        const tEnd = last + ${sampleMs};
        await new Promise(resolve => {
          function tick(now) {
            const dt = now - last;
            last = now;
            if (dt > 0 && dt < 1000) dts.push(dt);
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
          fps: +fps.toFixed(1),
          p95Ms: +p95Ms.toFixed(1),
          drawCalls: stats.drawCalls,
          triangles: stats.totalTriangles,
          heapMB: +heapMB.toFixed(1),
          backend: stats.backendName,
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

async function runConcurrentTest(profile) {
  // Let AdaptiveQuality choose tier (no ?tier= override), force ?renderer=webgl&trainer=cpu
  const url = `http://localhost:${PORT}/?renderer=${profile.renderer}&trainer=${profile.trainer}`;
  const sess = await launchFreshSession(url, profile.throttle);
  try {
    await waitForControllableGame(sess.cdp);
    const expr = `
      (async () => {
        const game = window.__game;
        const mlCore = window.__mlCore;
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
          totalSteps: budget.defaultSteps,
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
        const N = 30;
        for (let i = 0; i < N; i++) {
          await trainer.step(batch);
        }
        const elapsedMs = performance.now() - t0;
        running = false;
        trainer.dispose();

        const msPerStep = elapsedMs / N;
        const meanFrameDt = frameDts.reduce((a, b) => a + b, 0) / Math.max(1, frameDts.length);
        const gameFps = 1000 / Math.max(1, meanFrameDt);
        const estWallSec = (msPerStep * budget.defaultSteps) / 1000;

        return {
          chosenTier,
          threads: budget.maxCpuThreads,
          budgetSteps: budget.defaultSteps,
          trainMsPerStep: +msPerStep.toFixed(2),
          gameFps: +gameFps.toFixed(1),
          fpsFloorTriggered,
          estDefaultRunWallSec: +estWallSec.toFixed(1)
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

async function runColdStartP1() {
  const url = `http://localhost:${PORT}/?tier=ultra-low&renderer=webgl&trainer=cpu`;
  const sess = await launchFreshSession(url, 4);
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
          if (shards.length > 0) {
            firstShardMs = performance.now() - t0;
            break;
          }
          await new Promise(r => setTimeout(r, 100));
        }
        const heapMB = performance.memory ? performance.memory.usedJSHeapSize / 1048576 : 0;
        return {
          firstShardExtraSec: +(firstShardMs / 1000).toFixed(2),
          shardCount: game.shardWorld?.worldState?.shards?.length || 0,
          peakHeapMB: +heapMB.toFixed(1)
        };
      })()
    `;
    const r = await sess.cdp.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    const val = r.result.value;
    return {
      controllableSec: +controllableSec.toFixed(2),
      firstHarvestableShardSec: +(controllableSec + val.firstShardExtraSec).toFixed(2),
      wireMB: +(wireBytesAtControllable / 1048576).toFixed(2),
      wireBytes: wireBytesAtControllable,
      peakHeapMB: val.peakHeapMB,
      shardCount: val.shardCount
    };
  } finally {
    sess.cleanup();
  }
}

const server = startPreview();
try {
  await waitForUrl(`http://localhost:${PORT}/`);
  const spotTable = [];

  for (const prof of PROFILES) {
    for (const tier of prof.tiers) {
      console.error(`[Harness] Running ${prof.id} (${prof.throttle}x CPU, ${prof.renderer}) @ ${tier} (${REPEATS} cold-start repeats)...`);
      const allSamples = [];
      for (let rep = 0; rep < REPEATS; rep++) {
        const url = `http://localhost:${PORT}/?tier=${tier}&renderer=${prof.renderer}&trainer=${prof.trainer}`;
        const sess = await launchFreshSession(url, prof.throttle);
        try {
          await waitForControllableGame(sess.cdp);
          const spots = await measureSpotStats(sess.cdp, SPOT_IDS, WARMUP_MS, SAMPLE_MS);
          allSamples.push(...spots);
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
      const maxHeap = Math.max(...allSamples.map(s => s.heapMB));
      const b = TIER_BUDGETS[tier];
      const pass = meanFps >= b.fps && maxDc <= b.dc && maxTris <= b.tris;

      spotTable.push({
        profile: prof.id,
        emulatedCpu: prof.emulated,
        throttle: `${prof.throttle}x`,
        tier,
        backend: allSamples[0]?.backend || 'unknown',
        fpsMean: +meanFps.toFixed(1),
        fpsStd: +stdFps.toFixed(1),
        p95FrameMs: +p95Ms.toFixed(1),
        maxDrawCalls: maxDc,
        maxTriangles: maxTris,
        jsHeapMB: +maxHeap.toFixed(1),
        budgetPass: pass,
        budgetDetail: `dc<=${b.dc}(${maxDc <= b.dc ? 'OK' : 'FAIL'}), tris<=${b.tris}(${maxTris <= b.tris ? 'OK' : 'FAIL'}), fps>=${b.fps}(${meanFps >= b.fps ? 'OK' : 'FAIL'})`
      });
    }
  }

  const concurrentP1 = await runConcurrentTest(PROFILES[1]);
  const concurrentP2 = await runConcurrentTest(PROFILES[2]);
  const coldStartP1 = await runColdStartP1();

  console.log(JSON.stringify({
    host: { cpu: os.cpus()[0].model, cores: os.cpus().length },
    viewport: '1366x768 DPR 1',
    warmupMs: WARMUP_MS,
    repeats: REPEATS,
    spotTable,
    concurrent: { P1: concurrentP1, P2: concurrentP2 },
    coldStartUltraLowP1: coldStartP1
  }, null, 2));
} catch (err) {
  console.error('Harness error:', err);
  process.exit(1);
} finally {
  server.kill();
  process.exit(0);
}
