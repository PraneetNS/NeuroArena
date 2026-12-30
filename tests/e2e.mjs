/**
 * Plays the production build from an empty profile to talking with a self-trained model, using
 * real mouse and keyboard input (never element.click(), which ignores pointer-events and overlap).
 *
 *   pnpm build && pnpm test:e2e            WebGPU training
 *   pnpm test:e2e --cpu                    CPU/WASM training
 *   pnpm test:e2e --perf                   uncapped frame rate per quality tier, no gameplay
 *   pnpm test:e2e --ux                     Hub, command palette, settings and first training
 *   pnpm test:e2e --ux-route               time the five-action route from a fresh title screen
 *   add --ux-trace                         include a DevTools transition trace on each tier
 *   add --ux-audit                         capture each screenshot at the three audit viewports
 *   add --ux-metrics to --perf             include rAF p95, JS heap and cold start
 *   pnpm test:e2e --sprint                 times a Sprint and plays the rig-cooling game
 *   pnpm test:e2e --mines                  walks into each Data Mine, breaks crystals and cleans them at the Refinery
 *   pnpm test:e2e --online                 account, online save on two computers and rankings (development build and service)
 *   pnpm test:e2e --teach                  teaches the Elder with an adapter on both routes, and checks that habits and lessons stay
 *   pnpm test:e2e --mind                   downloads the companions' language model (about 300 MB) and talks to Bit; add --cpu for the processor
 *   pnpm test:e2e --brokengpu              WebGPU is announced but does not work: training must move to WebAssembly
 *   pnpm test:e2e --duel                   challenge links and model battles between two players
 *   pnpm test:e2e --ux-tour                captures every panel at three sizes into UX_SHOTS (default test-results/ux-audit)
 *   add --ux-audit to another mode         captures its key moments at the same three sizes
 *   add --lowend                           no WebGPU, processor slowed 4x
 *   add --igpu                             integrated graphics on a two-GPU laptop
 *   add --software                         no usable GPU at all (software rendering)
 *
 * Needs Google Chrome; set CHROME to its path if it is not in the usual place.
 */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const cpu = process.argv.includes('--cpu');
const perf = process.argv.includes('--perf');
const duel = process.argv.includes('--duel');
const mines = process.argv.includes('--mines');
const online = process.argv.includes('--online');
const teach = process.argv.includes('--teach');
const mind = process.argv.includes('--mind');
const brokengpu = process.argv.includes('--brokengpu');
const sprint = process.argv.includes('--sprint');
const lowend = process.argv.includes('--lowend');
const igpu = process.argv.includes('--igpu');
const software = process.argv.includes('--software');
const uxRoute = process.argv.includes('--ux-route');
const ux = process.argv.includes('--ux') || uxRoute;
const traceUi = process.argv.includes('--ux-trace');
const tour = process.argv.includes('--ux-tour');
const auditUi = process.argv.includes('--ux-audit') || tour;
const metrics = process.argv.includes('--ux-metrics');
const PORT = (cpu && !mind ? 4174 : perf ? 4175 : duel ? 4176 : mines ? 4177 : sprint ? 4178 : online ? 4179 : brokengpu ? 4180 : teach ? 4181 : mind ? 4182 : tour ? 4184 : ux ? 4183 : 4173) + (lowend ? 10 : 0) + (igpu ? 20 : 0) + (software ? 40 : 0);
const SHOTS = join('test-results', (mind ? (cpu ? 'mind-cpu' : 'mind') : cpu ? 'e2e-cpu' : perf ? 'perf' : duel ? 'duel' : mines ? 'mines' : sprint ? 'sprint' : online ? 'online' : brokengpu ? 'brokengpu' : teach ? 'teach' : 'e2e') + (lowend ? '-lowend' : '') + (igpu ? '-igpu' : '') + (software ? '-software' : ''));
const auditRoot = process.env.UX_SHOTS ?? join('test-results', 'ux-audit');
const CHROME = process.env.CHROME ?? [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome'
].find(existsSync);
if (!CHROME) throw new Error('Google Chrome not found. Set CHROME to its path.');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// The language model is large: E2E_PROFILE names a browser profile to keep, so it is downloaded only once.
const keep = mind && process.env.E2E_PROFILE;
const profile = keep || mkdtempSync(join(tmpdir(), 'neuroarena-e2e-'));
mkdirSync(SHOTS, { recursive: true });

/** Headless Chrome always picks the discrete GPU, so name the other one by its Windows adapter id. */
function integratedGpuFlags() {
  const list = execFileSync('powershell', ['-NoProfile', '-Command',
    "Get-ChildItem 'HKLM:/SOFTWARE/Microsoft/DirectX' | Get-ItemProperty | Where-Object Description | Sort-Object LastSeen | ForEach-Object { $_.AdapterLuid.ToString() + ' ' + $_.Description }"
  ], { encoding: 'utf8' }).trim().split(/\r?\n/);
  const found = list.filter((l) => /AMD Radeon\(TM\)|Intel/i.test(l)).at(-1);
  if (!found) throw new Error('No integrated GPU found on this computer.');
  const luid = BigInt(found.split(' ')[0]);
  return [`--use-adapter-luid=${luid >> 32n},${luid & 0xffffffffn}`];
}

// A production build has online features only when it was built with VITE_ONLINE_URL, so --online uses the development server.
const SERVICE = PORT + 1000;
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', ...(online ? [] : ['preview']), 'apps/game', '--port', String(PORT), '--strictPort'], { stdio: 'ignore', env: { ...process.env, VITE_ONLINE_URL: `http://localhost:${SERVICE}` } });
const service = online && spawn(process.execPath, ['--import', 'tsx', 'apps/server/src/index.ts'], {
  stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, DATABASE_URL: '', PORT: String(SERVICE), PGLITE_DIR: join(profile, 'service'), ALLOWED_ORIGINS: `http://localhost:${PORT}` }
});
const chrome = spawn(CHROME, [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1366,768',
  '--enable-unsafe-webgpu', '--mute-audio', ...(perf ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : []), ...(igpu ? integratedGpuFlags() : []), ...(software ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-compositing'] : []), 'about:blank'
], { stdio: ['ignore', 'ignore', 'pipe'] });

// Never leave a browser or server behind, however the run ends.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => process.exit(1));
process.on('exit', () => { chrome.kill(); server.kill(); service && service.kill(); });

// If the computer sleeps, Chrome may never answer again. Give up instead of waiting for ever.
setTimeout(() => {
  console.log(' FAIL  the run took more than 8 minutes and was stopped');
  process.exit(1);
}, 8 * 60_000).unref();

let failures = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failures++;
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${name}${detail !== '' ? `  (${detail})` : ''}`);
};

function measureUiFrames(trace) {
  const events = trace.filter(event => event.name === 'na:ui-animation');
  const samples = [];
  const open = new Map();
  const frameTotals = new Map();
  for (const event of events) {
    const lane = `${event.pid}:${event.tid}`;
    if (event.ph === 'b') open.set(lane, event.ts);
    if (event.ph === 'e' && open.has(lane)) {
      samples.push({ start: open.get(lane), duration: event.ts - open.get(lane), lane });
      open.delete(lane);
    }
    if (event.ph === 'X') samples.push({ start: event.ts, duration: event.dur, lane });
  }
  const frames = trace.filter(event => event.name === 'FireAnimationFrame').sort((a, b) => a.ts - b.ts);
  for (const sample of samples) {
    const previous = frames.findLast(event => event.ts <= sample.start && `${event.pid}:${event.tid}` === sample.lane);
    const frame = previous?.ts ?? sample.start;
    frameTotals.set(frame, (frameTotals.get(frame) ?? 0) + sample.duration);
  }
  return {
    transitions: samples.length,
    maxSchedulingMs: Math.max(0, ...samples.map(sample => sample.duration)) / 1000,
    maxFrameSchedulingMs: Math.max(0, ...frameTotals.values()) / 1000,
    totalSchedulingMs: samples.reduce((total, sample) => total + sample.duration, 0) / 1000
  };
}

async function connect() {
  const endpoint = await new Promise((resolve, reject) => {
    let log = '';
    chrome.stderr.on('data', (d) => {
      log += d;
      const found = log.match(/ws:\/\/[^\s]+/);
      if (found) resolve(found[0]);
    });
    setTimeout(() => reject(new Error('Chrome did not start')), 15000);
  });
  const origin = `http://${new URL(endpoint).host}`;
  const target = await (await fetch(`${origin}/json/new?about:blank`, { method: 'PUT' })).json();
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => { socket.onopen = r; });
  let next = 1;
  const waiting = new Map();
  const errors = [];
  const logged = []; // console.error, which is where shader compilers complain
  const traces = [];
  let whenTraceComplete = () => {};
  socket.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) {
      const { resolve, reject } = waiting.get(m.id);
      waiting.delete(m.id);
      if (m.error) reject(new Error(m.error.message));
      else resolve(m.result);
    } else if (m.method === 'Tracing.dataCollected') {
      for (const entry of m.params.value) traces.push(entry);
    } else if (m.method === 'Tracing.tracingComplete') {
      whenTraceComplete();
    } else if (m.method === 'Runtime.exceptionThrown') {
      errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      logged.push(m.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    waiting.set(next, { resolve, reject });
    socket.send(JSON.stringify({ id: next++, method, params }));
  });
  await Promise.all([send('Page.enable'), send('Runtime.enable')]);
  async function finishTrace() {
    const finished = new Promise(resolve => { whenTraceComplete = resolve; });
    await send('Tracing.end');
    await finished;
    return traces.splice(0);
  }
  return { send, errors, logged, finishTrace };
}

try {
  const { send, errors, logged, finishTrace } = await connect();
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const until = async (expression, seconds, what) => {
    const end = Date.now() + seconds * 1000;
    while (Date.now() < end) {
      if (await evaluate(`Boolean(${expression})`).catch(() => false)) return true;
      await sleep(150);
    }
    check(what, false, `not within ${seconds} s`);
    return false;
  };
  const observedButtons = new Set();
  const shot = async (name) => {
    const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 82 });
    writeFileSync(join(SHOTS, `${name}.jpg`), Buffer.from(data, 'base64'));
    if (auditUi) {
      const signatures = await evaluate(`[...document.querySelectorAll('button,[role="button"]')]
        .filter(e => e.getClientRects().length && getComputedStyle(e).visibility === 'visible')
        .map(e => {
          const c = getComputedStyle(e);
          return [c.fontFamily,c.fontSize,c.fontWeight,c.color,c.backgroundColor,c.borderTopColor,c.borderTopStyle,c.borderRadius,c.boxShadow].join('|');
        })`);
      signatures.forEach(signature => observedButtons.add(signature));
      console.log('observed button styles', name, observedButtons.size);
      const prefix = tour ? '' : ux ? 'ux' : duel ? 'duel' : mines ? 'mines' : online ? 'online' : sprint ? 'sprint' : 'core';
      for (const [width, height] of [[1366, 768], [1920, 1080], [390, 844]]) {
        const folder = join(auditRoot, `${width}x${height}`);
        mkdirSync(folder, { recursive: true });
        await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width === 390 });
        await sleep(240);
        const frame = await send('Page.captureScreenshot', { format: 'jpeg', quality: 78 });
        writeFileSync(join(folder, `${prefix && `${prefix}-`}${name}.jpg`), Buffer.from(frame.data, 'base64'));
      }
      await send('Emulation.clearDeviceMetricsOverride');
    }
    return data.length;
  };
  const keyInfo = (key) => ({
    key, code: key === ' ' ? 'Space' : /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : key, windowsVirtualKeyCode: key === 'Escape' ? 27 : key === 'Tab' ? 9 : key.toUpperCase().charCodeAt(0)
  });
  const down = (key) => send('Input.dispatchKeyEvent', { type: 'keyDown', ...keyInfo(key) });
  const up = (key) => send('Input.dispatchKeyEvent', { type: 'keyUp', ...keyInfo(key) });
  const press = async (key, ms = 60) => { await down(key); await sleep(ms); await up(key); };
  /** Clicks where the element is; fails if something else is on top of it. */
  const click = async (selector, text) => {
    const at = await evaluate(`(async () => {
      const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => (${text ? `new RegExp(${JSON.stringify(text)}).test(e.textContent)` : 'true'}) && e.getClientRects().length);
      if (!el) return null;
      el.scrollIntoView({ block: 'nearest' });
      // Panels spring in. People wait for a button to stop moving before they press it.
      let r = el.getBoundingClientRect();
      for (let i = 0, still = 0; i < 40 && still < 2; i++) {
        await new Promise((done) => setTimeout(done, 40));
        const now = el.getBoundingClientRect();
        still = Math.abs(now.x - r.x) + Math.abs(now.y - r.y) + Math.abs(now.width - r.width) < 0.5 ? still + 1 : 0;
        r = now;
      }
      const [x, y] = [r.x + r.width / 2, r.y + r.height / 2];
      const hit = document.elementFromPoint(x, y);
      return { x, y, covered: !(hit && el.contains(hit)) && (hit ? hit.tagName + '.' + hit.className + ' "' + hit.textContent.slice(0, 40) + '"' : 'outside the window') };
    })()`);
    if (!at || at.covered) {
      check(`click ${text ?? selector}`, false, at ? `covered by ${at.covered}` : 'not on screen');
      return;
    }
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
      await send('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', clickCount: type === 'mouseMoved' ? 0 : 1 });
    }
    await sleep(250);
  };
  /** Picks a file in a file field, as the browser's dialog would. */
  const chooseFile = async (selector, name, content) => {
    const file = join(process.cwd(), SHOTS, name);
    writeFileSync(file, content);
    const { result } = await send('Runtime.evaluate', { expression: `document.querySelector(${JSON.stringify(selector)})` });
    await send('DOM.setFileInputFiles', { files: [file], objectId: result.objectId });
    await sleep(500);
  };
  /** Clicks a text field and types into it. */
  const type = async (selector, text) => {
    await click(selector);
    await send('Input.insertText', { text });
    await sleep(150);
  };
  const step = () => evaluate('__game.director.getState().currentStep.id');
  const kept = () => evaluate('__game.vaultManager.getState().stats.keptCount');
  const idleInterface = async () => {
    await send('Performance.enable');
    const read = async () => Object.fromEntries((await send('Performance.getMetrics')).metrics.map(metric => [metric.name, metric.value]));
    const start = await read();
    await sleep(3000);
    const end = await read();
    const dom = await evaluate(`(() => {
      const props = ['font-size','border-radius','box-shadow','color','background-color','border-color'];
      const sets = props.map(() => new Set());
      const readRules = rules => {
        for (const rule of rules) {
          if (rule.style) props.forEach((prop, i) => {
            const value = rule.style.getPropertyValue(prop).trim();
            if (value) sets[i].add(value);
          });
          if (rule.cssRules) readRules(rule.cssRules);
        }
      };
      for (const sheet of document.styleSheets) readRules(sheet.cssRules);
      const hud = [...document.querySelectorAll('#neuroarena-hud,#app-shard-hud-container')].map(root => root.querySelectorAll('*').length);
      return { hud, styles: Object.fromEntries(props.map((prop, index) => [prop, sets[index].size])) };
    })()`);
    console.log('idle UI', JSON.stringify({
      ...dom,
      styleRecalcs: end.RecalcStyleCount - start.RecalcStyleCount,
      styleMs: (end.RecalcStyleDuration - start.RecalcStyleDuration) * 1000
    }));
  };
  const walkTo = async (x, z, stop = 1.4) => {
    await down('w');
    const end = Date.now() + 25000;
    while (Date.now() < end) {
      const far = await evaluate(`(() => { const g = __game, p = g.player.position, dx = ${x} - p.x, dz = ${z} - p.z;
        g.world.targetCameraAngleY = g.world.cameraAngleY = Math.atan2(-dx, -dz); return Math.hypot(dx, dz); })()`);
      if (far < stop) break;
      await sleep(25);
    }
    await up('w');
    await sleep(450);
  };

  /** Plays an Attention Reactor fight on foot: query, then (once on purpose) a wrong key, then the key, then the ghost. */
  const solveFight = async (label, tryWrong) => {
    let wrongTried = !tryWrong;
    let hits = 0;
    for (let guard = 0; guard < 40; guard++) {
      const r = await evaluate('__reactor()');
      if (!r.fighting) return { won: true, hits, wrongTried };
      const target = r.phase === 'query' ? r.pylons[r.puzzle.query]
        : r.phase === 'key' ? r.pylons[!wrongTried ? r.puzzle.words.findIndex((_, i) => i !== r.puzzle.key && i !== r.puzzle.query) : r.puzzle.key]
        : r.center;
      if (r.phase === 'key' && !wrongTried) wrongTried = true;
      await walkTo(target.x, target.z, r.phase === 'value' ? 2.2 : 1.6);
      const before = await evaluate('__reactor().phase');
      await press('e');
      await sleep(250);
      if ((await evaluate('__reactor().phase')) === before && before !== 'idle') hits++;
    }
    check(`${label} can be won`, false, 'took too long');
    return { won: false, hits, wrongTried };
  };

  for (let i = 0; i < 60 && !(await fetch(`http://localhost:${PORT}/`).catch(() => null)); i++) await sleep(250);
  for (let i = 0; online && i < 80 && !(await fetch(`http://localhost:${SERVICE}/health`).catch(() => null)); i++) await sleep(250);
  if (software) await send('Page.addScriptToEvaluateOnNewDocument', { source: 'delete Navigator.prototype.gpu;' });
  if (lowend) {
    await send('Page.addScriptToEvaluateOnNewDocument', { source: 'delete Navigator.prototype.gpu;' });
    await send('Emulation.setCPUThrottlingRate', { rate: 4 });
  }
  if (brokengpu) {
    // The page sees a graphics card; the training worker finds none, as on computers whose driver is blocked.
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `{
      const Real = Worker;
      window.Worker = class extends Real {
        constructor(url, options) {
          if (!/trainer\\.worker/.test(String(url))) return super(url, options);
          super(URL.createObjectURL(new Blob(['const early = []; self.onmessage = (e) => early.push(e); GPU.prototype.requestAdapter = async () => null; import(' + JSON.stringify(String(new URL(url, location.href))) + ').then(() => early.forEach((e) => self.onmessage(e)));'], { type: 'text/javascript' })), options);
          window.__brokenWorkers = (window.__brokenWorkers ?? 0) + 1;
        }
      };
    }` });
  }
  const query = [cpu && 'trainer=cpu', (perf || duel || mines || sprint || brokengpu || teach || mind) && 'direct=1'].filter(Boolean).join('&');
  await send('Page.navigate', { url: `http://localhost:${PORT}/${query ? `?${query}` : ''}` });

  if (perf) {
    await until('window.__game?.renderedFrames > 200', 60, 'the world loads');
    if (metrics) console.log('cold-start ms', await evaluate("Math.round(performance.getEntriesByName('na-controllable')[0]?.startTime || 0)"));
    const gpu = await evaluate('__game.world.gpuInfo.name + " / " + __game.world.activeBackendName');
    console.log(`GPU: ${gpu}`);
    const fallback = await evaluate('__game.world.webgpuDiagnostics.fallbackReason');
    if (fallback) console.log(`WebGPU not used: ${fallback}`);
    // Title-screen art: the clearing in late afternoon, without the HUD.
    await evaluate(`(async () => {
      const g = __game, ui = document.getElementById('app-ui-container');
      ui.style.display = 'none';
      g.adaptiveQuality.setMode('high');
      g.world.environment.timeOfDay.isPaused = true;
      g.world.environment.timeOfDay.setTime(16.6);
      g.world.targetCameraAngleY = g.world.cameraAngleY = 0.35;
      g.world.targetCameraPitch = g.world.cameraPitch = 0.16;
      await new Promise((r) => setTimeout(r, 5000));
    })()`);
    await shot('hero');
    const blank = [];
    for (const style of ['blueprint', 'storybook', 'comic', 'sketch', 'pixel', 'synapse']) {
      await evaluate(`(async () => { __game.world.setArtStyle('${style}'); await new Promise((r) => setTimeout(r, 1300)); })()`);
      if ((await shot(`style-${style}`)) < 60_000) blank.push(style); // an empty frame compresses to almost nothing
    }
    check('every art style draws a picture', blank.length === 0, blank.join(', '));
    check('every art style renders without GPU errors', (await evaluate('__game.world.webgpuDiagnostics.uncapturedErrors.length')) === 0, await evaluate('__game.world.webgpuDiagnostics.uncapturedErrors[0]?.slice(0, 600) ?? ""'));
    await evaluate(`__game.world.setArtStyle('blueprint')`);
    await evaluate(`document.getElementById('app-ui-container').style.display = ''`);
    for (const tier of (process.env.TIERS ?? 'ultra-low,low,medium,high').split(',')) {
      const r = await evaluate(`(async () => {
        const g = __game, out = [];
        g.adaptiveQuality.setMode('${tier}');
        if ("${tier}" === "auto") await new Promise((r) => setTimeout(r, 45000)); // let it settle
        g.world.environment.timeOfDay.isPaused = true;
        for (const [x, z, h] of [[0, 10, 9], [-400, -350, 12], [420, -380, 17], [-168, -108, 1]]) {
          g.player.position.set(x, g.world.terrain.getHeight(x, z), z);
          g.world.environment.timeOfDay.setTime(h);
          await new Promise((r) => setTimeout(r, 1500));
          const done = () => g.world.renderer.backend.device?.queue.onSubmittedWorkDone(); // count drawn frames, not queued ones
          await done();
          const f = g.renderedFrames, t = performance.now();
          const frameDelta = [];
          if (${metrics}) {
            await new Promise((resolve) => {
              let previous;
              const tick = (stamp) => {
                if (previous !== undefined) frameDelta.push(stamp - previous);
                previous = stamp;
                if (performance.now() - t < 1200) requestAnimationFrame(tick);
                else resolve();
              };
              requestAnimationFrame(tick);
            });
            frameDelta.sort((a, b) => a - b);
          } else await new Promise((r) => setTimeout(r, 1200));
          const drawn = g.renderedFrames - f;
          await done();
          const s = g.world.getFullStats();
          out.push({ fps: drawn / ((performance.now() - t) / 1000), dc: s.drawCalls, tris: s.totalTriangles,
            ...(${metrics} ? { p95: frameDelta[Math.floor(frameDelta.length * .95)], heap: performance.memory?.usedJSHeapSize / 1024 ** 2 } : {}) });
        }
        return out;
      })()`);
      check(`${tier} keeps rendering`, r.every((v) => v.fps > 5));
      if (metrics) console.log('phase metrics', tier, JSON.stringify(r));
      const range = (k, d = 0) => `${Math.min(...r.map((v) => v[k])).toFixed(d)}-${Math.max(...r.map((v) => v[k])).toFixed(d)}`;
      if (tier === 'auto') console.log(`automatic settled at ${await evaluate("__game.deviceProfile.recommendedTier + \" is the most this computer is offered; now \"")}${await evaluate('__game.adaptiveQuality.getState().currentTier + ", " + __game.adaptiveQuality.getState().lastReason')}`);
      console.log(`${tier.padEnd(10)} fps ${range('fps').padEnd(9)} draw calls ${range('dc').padEnd(8)} triangles ${range('tris')}`);
    }
  } else if (tour) {
    // Every screen a new player can open, at three sizes. The other modes with --ux-audit add the states that need play.
    await until("document.querySelector('.na-title .enter')", 20, 'title');
    await sleep(1800);
    await shot('title');
    for (const [name, label] of [['title-settings', 'Settings'], ['title-save', 'Your save'], ['title-technical', 'Technical details']]) {
      await click('.na-title summary', `^${label}$`);
      await shot(name);
    }
    await click('button', 'Enter the world');
    await until('window.__game?.controllable && __game.renderedFrames > 10 && !document.querySelector(".na-loading")', 65, 'the world loads');
    await shot('arrival');
    const panels = [['v', 'vault-empty', '.na-vault-modal'], ['b', 'workbench-empty', '.na-graph-node'], ['r', 'oracle-empty', '[role=dialog]'], ['l', 'loom', '[role=dialog]'],
      ['o', 'observatory-starter', '[role=dialog]'], ['j', 'codex', '[data-panel=codex]'], ['c', 'refinery-empty', '[role=dialog]'], ['u', 'chat-bit', '[role=dialog]'], ['h', 'help', '.na-hud-help:not([hidden])']];
    for (const [key, name, ready] of panels) {
      await press(key);
      if (await until(`document.querySelector('${ready}')`, 25, `${name} opens`)) {
        await sleep(500);
        await shot(name);
      }
      await press('Escape');
      await until("![...document.querySelectorAll('.na-modal-backdrop:not([inert]), .na-graph-node, .na-hud-help')].some((e) => e.getClientRects().length)", 8, `${name} closes with Escape`);
    }
    for (const [name, group, tool] of [['forge-empty', 'Build', 'Forge']]) {
      await press('Tab');
      await click('.na-navigation .na-segments button', `^${group}$`);
      await click('.na-navigation-entry', tool);
      await sleep(700);
      await shot(name);
      await press('Escape');
    }
    await press('Tab');
    for (const group of ['Build', 'Run', 'Learn', 'Social']) {
      await click('.na-navigation .na-segments button', `^${group}$`);
      await shot(`hub-${group.toLowerCase()}`);
    }
    await press('Escape');
    await press('n');
    await sleep(400);
    await shot('map');
    await press('n');
    for (const [key, name] of [['x', 'goggles-locked'], ['i', 'rankings-offline']]) {
      await press(key);
      await sleep(500);
      await shot(name);
      await press('Escape');
    }
    await press('k');
    await until("document.querySelector('.na-lab')", 20, 'the Lab opens');
    const stations = await evaluate("[...document.querySelectorAll('.na-lab nav button')].map((b) => b.textContent.replace(/^[0-9✓ ]+/, '').trim())");
    for (let i = 0; i < stations.length; i++) {
      await click('.na-lab nav button', stations[i]);
      await sleep(400);
      await shot(`lab-${i + 1}-${stations[i].toLowerCase().replace(/[^a-z]+/g, '-').replace(/-$/, '')}`);
    }
    await press('Escape');
    await sleep(400);
    await shot('panel-closed');
  } else if (ux) {
    const palette = async () => {
      const props = { ...keyInfo('k'), modifiers: 2 };
      await send('Input.dispatchKeyEvent', { type: 'keyDown', ...props });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...props });
    };
    await until("document.querySelector('.na-title .enter')", 20, 'title');
    const trainFromClearing = async (started, fromTitle) => {
      await walkTo(-2, -36, 2.2);
      await press('f');
      await until('__game.shardWorld.lastSweepSummary?.collected > 0', 20, 'sweep collects pages');
      await until("[...document.querySelectorAll('.na-sweep-actions button')].some(button => button.getClientRects().length && /Open Workbench/.test(button.textContent))", 8, 'the sweep report offers the Workbench');
      await click('.na-sweep-actions button', 'Open Workbench');
      await until("document.querySelector('.na-graph-node')", 15, 'sweep leads to Workbench');
      await click('button', '^Start training$');
      const entered = await until('__game.isCampActive', 45, 'training starts');
      const elapsed = (Date.now() - started) / 1000;
      console.log(fromTitle ? 'Title to training via sweep CTA' : 'Controllable to training via sweep CTA', elapsed, 's (real inputs, scripted camera)');
      if (fromTitle) check('five-input title route reaches active training within 90 s', entered && elapsed <= 90);
      await until('__game.latestStepStats?.step > 0', 30, 'training reports progress');
    };
    if (uxRoute) {
      const started = Date.now();
      await click('button', 'Enter the world');
      if (!await until('window.__game?.controllable && !document.querySelector(".na-loading")', 65, 'world loads')) throw new Error('World unavailable');
      await trainFromClearing(started, true);
      await shot('first-run');
    } else {
      await shot('title');
      await click('.na-title summary', '^Settings$');
      check('settings can open on the title', await evaluate("Boolean(document.querySelector('.na-title input[data-setting=contrast]')?.getClientRects().length)"));
      // The world may already be loading behind the title. A save that is replaced now must not meet the old one in memory.
      if (await until("window.__game?.vaultManager", 25, 'the live title loads the world')) {
        await click('.na-title summary', '^Your save$');
        await click('.na-title button', '^Delete everything$');
        await type('.na-dialog-back input', 'RESET');
        await click('.na-dialog-back button', '^Delete everything$');
        await until("/Everything was deleted/.test(document.body.innerText)", 10, 'everything is deleted');
        await evaluate('window.__beforeEntering = true');
        await click('button', 'Enter the world');
        await until("window.__beforeEntering === undefined && window.__game", 65, 'entering after the save was replaced starts the world afresh');
      } else await click('button', 'Enter the world');
      if (await evaluate("Boolean(document.querySelector('.na-loading'))")) await shot('loading');
      if (!await until('window.__game?.controllable && __game.renderedFrames > 10 && !document.querySelector(".na-loading")', 65, 'world loads')) throw new Error('World unavailable');
      await shot('arrival');
      if (auditUi) await idleInterface();
      await press('Tab');
      await until("document.querySelector('[aria-label=Hub][role=dialog]')", 8, 'Tab opens the Hub');
      await shot('hub');
      await click('.na-navigation-entry', 'Vault');
      await until("document.querySelector('.na-vault-modal')", 10, 'Hub opens the Vault');
      await palette();
      await until("document.querySelector('.na-command-search') === document.activeElement", 8, 'command search is focused over a tool');
      await shot('commands');
      await press('Escape');
      await until("document.querySelector('.na-vault-modal') && !document.querySelector('.na-navigation .na-command-search')", 6, 'Escape goes back to the previous tool');
      await press('Escape');
      await press('Tab', 480);
      await until("document.querySelector('.na-hub-wheel')", 8, 'holding Tab opens radial Hub');
      await shot('radial');
      await click('.na-navigation-footer button', '^Settings$');
      await until("document.querySelector('.na-navigation [data-setting=contrast]')", 8, 'Hub settings open');
      await click('[data-setting=contrast]');
      check('high contrast applies to the root', await evaluate('document.documentElement.dataset.uiContrast === "true"'));
      await shot('settings');
      await press('Escape');
      await press('Escape');
      await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
      await send('Emulation.setTouchEmulationEnabled', { enabled: true });
      await sleep(250);
      const hubCenter = await evaluate(`(() => {
        const r = document.querySelector('.na-hud-hub').getBoundingClientRect();
        return {x:r.left+r.width/2,y:r.top+r.height/2};
      })()`);
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [hubCenter] });
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await until("document.querySelector('.na-hub-wheel')", 8, 'touch opens radial Hub');
      await press('Escape');
      await send('Emulation.setTouchEmulationEnabled', { enabled: false });
      await send('Emulation.clearDeviceMetricsOverride');
      await evaluate(`(() => {
        const pad = { index: 0, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({length: 17}, () => ({pressed: false})) };
        Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad] });
        const connect = new Event('gamepadconnected');
        Object.defineProperty(connect, 'gamepad', { value: pad });
        window.dispatchEvent(connect);
        window.auditPad = pad;
      })()`);
      const padButton = async (index) => {
        await evaluate(`auditPad.buttons[${index}].pressed = true`);
        await sleep(140);
        await evaluate(`auditPad.buttons[${index}].pressed = false`);
        await sleep(140);
      };
      await padButton(3);
      await until("document.querySelector('.na-navigation .na-hub-wheel')", 5, 'gamepad Y opens radial Hub');
      await padButton(15);
      check('gamepad right moves around the ring', await evaluate("document.activeElement.closest('.na-hub-wheel') && document.activeElement.textContent === 'Build'"));
      await padButton(13);
      check('gamepad down moves on around the ring', await evaluate("document.activeElement.closest('.na-hub-wheel') && document.activeElement.textContent === 'Run'"));
      await padButton(1);
      await until("!document.querySelector('.na-navigation .na-hub-wheel')", 5, 'gamepad B closes the Hub');
      await evaluate(`(() => {
        const disconnect = new Event('gamepaddisconnected');
        Object.defineProperty(disconnect, 'gamepad', { value: auditPad });
        window.dispatchEvent(disconnect);
        delete navigator.getGamepads;
        delete window.auditPad;
        delete document.documentElement.dataset.uiInput;
      })()`);
      if (traceUi) {
        await evaluate("document.documentElement.dataset.traceInterface = 'true'");
        for (const tier of ['ultra-low', 'low', 'medium', 'high']) {
          await evaluate(`__game.adaptiveQuality.setMode('${tier}')`);
          await sleep(600);
          await send('Tracing.start', { categories: 'devtools.timeline,blink.user_timing', transferMode: 'ReportEvents' });
          let peakAnimatedElements = 0;
          for (let cycle = 0; cycle < 4; cycle++) {
            await palette();
            await sleep(55);
            const animated = await evaluate(`[...new Set(document.getAnimations()
              .filter(animation => animation.playState === 'running')
              .map(animation => animation.effect?.target).filter(Boolean))]
              .map(element => element.getAttribute('class') ?? element.tagName)`);
            peakAnimatedElements = Math.max(peakAnimatedElements, animated.length);
            if (animated.length > 12) console.log('animated elements', tier, JSON.stringify(animated));
            await sleep(215);
            await press('Escape');
            await sleep(190);
          }
          const trace = await finishTrace();
          writeFileSync(join(SHOTS, `ui-trace-${tier}.json`), JSON.stringify({ traceEvents: trace }));
          const timing = measureUiFrames(trace);
          console.log('ui trace', tier, JSON.stringify({ ...timing, peakAnimatedElements }));
          check(`${tier} records shared UI animation scheduling`, timing.transitions > 0);
          check(`${tier} samples no more than 12 simultaneously animated elements`, peakAnimatedElements <= 12);
          if (tier === 'ultra-low' && !lowend) check('ultra-low shared scheduling stays within 1 ms per frame', timing.maxFrameSchedulingMs <= 1);
        }
        await evaluate("delete document.documentElement.dataset.traceInterface; __game.adaptiveQuality.setMode('auto')");
      }
      await trainFromClearing(Date.now(), false);
      await shot('training');
      await click('.na-camp-controls button', '^Pause$');
      await until("document.querySelector('.na-camp-meter')?.textContent.includes('Paused')", 8, 'training pauses');
      await click('.na-camp-controls button', '^Resume$');
      await until('__game.activeRuntime.isRunning()', 8, 'training resumes');
      await click('.na-camp-controls button', '^Stop$');
      await click('.na-camp-controls button', '^Stop this run$');
      await until('!__game.isCampActive && !__game.activeRuntime.isRunning()', 8, 'Stop returns to the world');
    }
  } else if (sprint) {
    await until('window.__game?.controllable', 60, 'the world loads');
    await evaluate(`__game.vaultManager.fillRandomShards(60, __game.shardWorld.worldState.shards.filter((s) => s.tag === 'clean'))`);
    await press('b');
    await until(`Boolean(document.querySelector('.na-graph-node'))`, 15, 'the Workbench opens');
    await sleep(1500);
    await click('button', '^Sprint');
    const started = Date.now();
    await until('__game.isCampActive', 40, 'the Sprint starts');
    await until(`document.querySelector('[data-testid="rig"]') && __game.latestStepStats?.step > 0`, 30, 'the rig appears once training runs');
    // Play the rig for a few seconds: clear every spark and vent when it gets hot.
    await until(`document.querySelector('.na-rig-vent[data-spark="true"]')`, 15, 'a spark appears in the rig');
    for (let i = 0; i < 7; i++) {
      for (const at of await evaluate(`[...document.querySelectorAll('.na-rig-vent[data-spark="true"]')].map((b) => { const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })`)) {
        for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: at[0], y: at[1], button: 'left', clickCount: type === 'mouseMoved' ? 0 : 1 });
      }
      if ((await evaluate(`parseInt(document.querySelector('[data-testid="rig-temp"]').textContent)`)) > 75) await press(' ');
      await sleep(400);
    }
    check('a player who tends the rig keeps it cool', !(await evaluate('__game.activeRuntime.isOverheated')));
    await shot('rig');
    // Then walk away from it, as a real player might, and see it overheat and slow down.
    const fast = await evaluate('__game.latestStepStats.tokensPerSec');
    await until('__game.activeRuntime.isOverheated || __game.isTrainingCompleted', 25, 'an untended rig overheats');
    if (await evaluate('__game.activeRuntime.isOverheated')) {
      await sleep(4000); // speed is measured over three seconds: let them all be overheated ones
      await shot('rig-hot');
      check('an overheated rig trains more slowly', (await evaluate('__game.latestStepStats.tokensPerSec')) < fast, `${fast} -> ${await evaluate('__game.latestStepStats.tokensPerSec')}`);
    }
    await until('__game.isTrainingCompleted', 120, 'the Sprint finishes');
    check('the rig never leaves training slowed down', !(await evaluate('__game.activeRuntime.isOverheated')));
    const counted = await evaluate(`['sprint_run', 'rig_cool'].filter((id) => __game.director.getState().progress.completedStepIds.includes(id))`);
    check('the guide counts the Sprint and the rig', counted.length === 2, counted.join() || 'neither');
    await sleep(1000);
    await shot('rig-done');

    // The Sentence Door: the new model reads a line while the goggles show its attention.
    await press('Escape');
    await sleep(800);
    await evaluate(`(() => { const g = __game; g.player.position.set(18, g.world.terrain.getHeight(18, 22), 22); })()`);
    await sleep(1500);
    await walkTo(27, 27.5, 1.2);
    check('the door asks for the goggles', await evaluate(`/X-Ray Goggles/.test(document.querySelector('.na-hud-prompt').textContent)`));
    const tries = [];
    for (let lock = 0; lock < 3; lock++) {
      await press('x');
      await until(`document.querySelector('[data-testid="xray"]')`, 15, 'the goggles go on');
      if (lock === 0) {
        await sleep(1000);
        await shot('xray-reading');
      }
      await until(`document.querySelector('.na-xray-verdict')`, 20, 'the model finishes the line');
      const opened = await evaluate(`document.querySelector('.na-xray-verdict').dataset.open === 'true'`);
      tries.push(`${lock + 1}: ${opened ? 'open' : 'shut'} (${await evaluate(`[...document.querySelectorAll('.na-xray-verdict li b')].map((b) => b.textContent).join(' ')`)})`);
      if (lock === 0) await shot('xray-verdict');
      await press('Escape');
      await sleep(400);
      if (!opened) break;
    }
    console.log(`       door: ${tries.join('; ')}`);
    check('a model trained in a Sprint opens the first lock', (await evaluate('__gate().open')).includes(0), tries[0]);
    check('the guide counts the goggles', await evaluate(`__game.director.getState().progress.completedStepIds.includes('door_xray')`));
    check('the goggles come off', await evaluate(`!document.querySelector('[data-testid="xray"]') && !__game.isPanelOpen()`));
    await sleep(2500);
    await shot('door');
    const seconds = (Date.now() - started) / 1000;
    const m = await evaluate(`(({ weights, tokenizerJson, ...m }) => m)(__game.playerModels[0])`);
    console.log(`       Sprint: ${m.params} weights, ${m.config.nLayers} layers, ${m.steps} steps in ${seconds.toFixed(1)} s on ${m.backend}, loss ${m.bestValLoss.toFixed(3)}`);
    check('a Sprint is a small real transformer', m.params >= 50_000 && m.params <= 200_000 && m.config.nLayers >= 2 && m.config.nLayers <= 4, m.params);
    check('it learns', m.bestValLoss < Math.log(1024) - 1.2, m.bestValLoss.toFixed(3));
    console.log(`       (this run included a deliberate overheat, which adds time)`);
  } else if (brokengpu) {
    await until('window.__game?.controllable', 60, 'the world loads');
    await evaluate(`__game.vaultManager.fillRandomShards(60, __game.shardWorld.worldState.shards.filter((s) => s.tag === 'clean'))`);
    await press('b');
    await until(`Boolean(document.querySelector('.na-graph-node'))`, 15, 'the Workbench opens');
    await sleep(1500);
    await click('button', '^Spark');
    await until('__game.latestStepStats?.step > 20', 60, 'training runs although the graphics card fails');
    check('the test really broke the graphics card', (await evaluate('window.__brokenWorkers')) === 1);
    check('the player is told', await evaluate(`/Training moved to the processor/.test(document.body.innerText)`));
    await shot('fallback');
    await until('__game.isTrainingCompleted', 180, 'the run finishes on the processor');
    const m = await evaluate(`(({ weights, tokenizerJson, ...m }) => m)(__game.playerModels[0])`);
    check('the finished model was trained with WebAssembly', m.backend === 'cpu-wasm' && m.params === 60288 && m.bestValLoss < Math.log(1024) - 1, `${m.params} weights, loss ${m.bestValLoss.toFixed(3)}`);
  } else if (teach) {
    await until('window.__game?.controllable && __game.shippedValTokens && window.__mlCore', 90, 'the world loads');
    // Both routes start from the same numbers and must agree before and after the lesson.
    const both = await evaluate(`(async () => {
      const ml = __mlCore, g = __game;
      const { manifest, weights } = await ml.loadElderPebbleCheckpoint();
      const text = g.shardWorld.worldState.shards.filter((s) => s.tag === 'off_domain').slice(0, 24).map((s) => s.text);
      const cut = (t) => g.shippedBpe.encode(t.join('\\n\\n'));
      const job = { config: manifest.config, base: weights, train: cut(text.slice(0, 20)), held: cut(text.slice(20)), plays: g.shippedValTokens.slice(175000, 178000), rank: 8, alpha: 16, steps: 30, lr: 3e-3 };
      const out = [];
      for (const cpu of [false, true]) { const { data, ...r } = await ml.trainAdapter({ ...job, cpu }, () => {}); out.push({ ...r, norm: Math.hypot(...Array.from(data).slice(0, 5000)) }); }
      return out;
    })()`);
    const [gpu, wasm] = both;
    console.log(`       graphics card ${gpu.before.toFixed(4)} -> ${gpu.after.toFixed(4)}, processor ${wasm.before.toFixed(4)} -> ${wasm.after.toFixed(4)}`);
    check('one lesson really ran on the graphics card and one on the processor', gpu.backend === 'webgpu' && wasm.backend === 'cpu-wasm');
    check('both routes learn the same', Math.abs(gpu.before - wasm.before) < 1e-3 && Math.abs(gpu.after - wasm.after) < 0.02 && gpu.after < gpu.before - 0.1);

    await evaluate(`__game.vaultManager.fillRandomShards(24, __game.shardWorld.worldState.shards.filter((s) => s.tag === 'off_domain'))`);
    await press('r');
    await until(`document.querySelector('.na-oracle, [data-panel="oracle"], .na-oracle-modal') || /The Oracle Stone/.test(document.body.innerText)`, 20, 'the Oracle opens');
    await click('button', '^Teaching the Elder');
    await until(`document.querySelector('.na-teach button')`, 15, 'the teaching panel opens');
    await shot('panel');
    await click('.na-teach button', '^Teach it 24 pages');
    await evaluate(`(() => { window.__gap = 0; let last = performance.now(); setInterval(() => { const t = performance.now(); window.__gap = Math.max(window.__gap, t - last); last = t; }, 5); })()`);
    const from = Date.now();
    await until(`/fell by/.test(document.querySelector('.na-teach').textContent)`, 120, 'the lesson works');
    const lesson = await evaluate(`(({ data, ...a }) => ({ ...a, numbers: data.length }))(__game.companions.adapters[0])`);
    console.log(`       lesson: ${((Date.now() - from) / 1000).toFixed(1)} s on ${lesson.backend}, ${lesson.numbers} numbers, own pages ${lesson.before.toFixed(3)} -> ${lesson.after.toFixed(3)}, plays ${lesson.playsBefore.toFixed(3)} -> ${lesson.playsAfter.toFixed(3)}, longest pause ${(await evaluate('window.__gap')).toFixed(0)} ms`);
    check('the game keeps moving during the lesson', (await evaluate('window.__gap')) < 400, `${(await evaluate('window.__gap')).toFixed(0)} ms`);
    await shot('lesson');
    await click('.na-teach button', '^Talk to it');
    await click('button', '^Speak$');
    await click('button', '^Continue this text');
    await until(`/tokens, \\d+ per second/.test(document.body.innerText)`, 60, 'the taught Elder speaks');
    await shot('speaks');
    await press('Escape');
    await sleep(300);
    if (await evaluate(`Boolean(document.querySelector('.na-frame:not([inert]) [data-panel="oracle"]'))`)) await press('Escape');
    await until(`!document.querySelector('.na-frame:not([inert]) [data-panel="oracle"]')`, 5, 'the Oracle closes');

    // Habits: play the same round over and over, faster than anyone could, and see Bit learn it.
    const habit = await evaluate(`(() => { const c = __game.companions; for (let i = 0; i < 25; i++) for (const a of ['collect', 'mine', 'refine', 'train', 'talk']) c.did(a); return c.habits.score; })()`);
    check('Bit learns the player\'s habits', habit.right / habit.tried > 0.6 && habit.right > habit.naive, `${habit.right} of ${habit.tried} right, ${habit.naive} by always naming the commonest`);
    await evaluate(`__game.companions.think()`);
    check('and suggests what usually comes next', await evaluate(`/collect some pages now/.test(__game.feel.mascot.getSnapshot().line ?? '')`), await evaluate(`__game.feel.mascot.getSnapshot().line`));
    await sleep(500);
    await send('Page.reload');
    await sleep(1000);
    await until('window.__game?.controllable && __game.companions.adapters.length === 1', 60, 'the lesson survives a reload');
    check('the habits survive a reload', (await evaluate('__game.companions.habits.score.tried')) === habit.tried);
    check('memories were made', (await evaluate('__game.companions.mind.getSnapshot().memories.length')) >= 1);
  } else if (mind) {
    await until('window.__game?.controllable', 90, 'the world loads');
    await evaluate(`['The player trained the model Brave Verse on 60 pages. Its loss on unseen plays was 4.21.', 'The player discovered The Python Swamp.'].forEach((t) => __game.companions.mind.remember(t))`);
    await press('u');
    await until(`document.querySelector('.na-chat')`, 20, 'the chat opens');
    await sleep(800);
    await shot('gate');
    const before = Date.now();
    if (await evaluate(`__game.companions.mind.getSnapshot().status === 'off'`)) await click('.na-chat button', '^(Download|Wake)');
    await until(`__game.companions.mind.getSnapshot().status === 'ready' || __game.companions.mind.getSnapshot().status === 'failed'`, 400, 'the model arrives');
    const state = await evaluate(`(({ status, problem, model }) => ({ status, problem, model }))(__game.companions.mind.getSnapshot())`);
    check('the model is ready', state.status === 'ready' && state.model.device === (cpu ? 'wasm' : 'webgpu'), state.problem || `${state.model.name} ${state.model.dtype} on ${state.model.device}, ${((Date.now() - before) / 1000).toFixed(0)} s`);
    await evaluate(`(() => { window.__gap = 0; let last = performance.now(); setInterval(() => { const t = performance.now(); window.__gap = Math.max(window.__gap, t - last); last = t; }, 5); })()`);
    for (const q of ['What are faulty crystals?', 'Why does my loss jump around?', 'Which model did I train?']) {
      await type('.na-chat input', q);
      await click('.na-chat button', '^Say it$');
      const t = Date.now();
      await until(`[...document.querySelectorAll('.na-chat-turn')].at(-1)?.querySelector('details')`, 90, 'an answer comes');
      console.log(`       "${q}" (${((Date.now() - t) / 1000).toFixed(1)} s): ${await evaluate(`[...document.querySelectorAll('.na-chat-turn')].at(-1).querySelector('p').textContent`)}`);
      const told = await evaluate(`[...document.querySelectorAll('.na-chat-turn')].at(-1).querySelector('ul').textContent`);
      check('it was given what it needed', (q.includes('crystals') ? /faulty/ : q.includes('jump') ? /learning rate/ : /Brave Verse/).test(told), told.slice(0, 120));
    }
    check('talking never stops the game', (await evaluate('window.__gap')) < 200, `longest pause ${(await evaluate('window.__gap')).toFixed(0)} ms`);
    await shot('talk');
    await click('.na-chat button', '^What Bit knows');
    await sleep(500);
    await shot('memory');
  } else if (online) {
    await until(`document.querySelector('.na-title')`, 60, 'the title screen loads');
    await click('.na-title summary', '^Online save');
    await type('.na-title input[aria-label="Your name in the rankings"]', 'Ada');
    await click('.na-title button', '^Create account');
    await until(`document.querySelector('[data-testid="recovery-code"]')`, 15, 'an account shows its recovery code');
    const code = await evaluate(`document.querySelector('[data-testid="recovery-code"]').textContent`);
    await shot('account');
    await click('.na-title .enter');
    await until('window.__game?.controllable', 120, 'the world loads');
    await evaluate(`__game.vaultManager.fillRandomShards(60, __game.shardWorld.worldState.shards.filter((s) => s.tag === 'clean'))`);
    await press('b');
    await until(`Boolean(document.querySelector('.na-graph-node'))`, 30, 'the Workbench opens');
    await sleep(1500);
    // The longest gap between two frames of the page while a model trains and is measured.
    await evaluate(`(() => { window.__gap = 0; let last = performance.now(); setInterval(() => { const t = performance.now(); window.__gap = Math.max(window.__gap, t - last); last = t; }, 5); })()`);
    await click('button', '^Spark');
    await until('__game.latestStepStats?.step > 0', 60, 'Spark starts training');
    await evaluate('window.__gap = 0');
    const from = Date.now();
    for (let i = 0; i < 300 && !(await evaluate('__game.isTrainingCompleted')); i++) {
      // Keep the rig cool, as a player would, so the time is that of an ordinary run.
      for (const at of await evaluate(`[...document.querySelectorAll('.na-rig-vent[data-spark="true"]')].map((b) => { const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })`)) {
        for (const kind of ['mouseMoved', 'mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type: kind, x: at[0], y: at[1], button: 'left', clickCount: kind === 'mouseMoved' ? 0 : 1 });
      }
      if ((await evaluate(`parseInt(document.querySelector('[data-testid="rig-temp"]')?.textContent ?? '0')`)) > 75) await press(' ');
      await sleep(200);
    }
    const seconds = (Date.now() - from) / 1000;
    const m = await evaluate(`(({ weights, tokenizerJson, ...m }) => m)(__game.playerModels[0])`);
    check('Spark trains from scratch in under 30 seconds', seconds <= 30 && m.params === 60288, `${m.params} weights, ${m.steps} steps, ${seconds.toFixed(1)} s on ${m.backend}, loss ${m.bestValLoss.toFixed(3)}`);
    await until('__reactor().hauntings.length === 3', 30, 'the new model is measured in the background');
    const gap = await evaluate('window.__gap');
    check('the game never stops while a model trains', gap < 500, `longest pause ${gap.toFixed(0)} ms`);

    await press('Escape');
    await sleep(1000);
    await press('i');
    await until(`document.querySelector('.na-rankings')`, 20, 'the rankings open');
    await click('.na-rankings button', '^Measure and enter$');
    await until(`/Ada/.test(document.querySelector('[data-testid="rankings"]')?.textContent)`, 30, 'the model enters the rankings');
    await click('.na-rankings .na-chip', '^Up to 100k');
    await until(`/Ada.*60,288/.test(document.querySelector('[data-testid="rankings"]')?.textContent)`, 10, 'a 60k model is in the smallest class');
    await shot('rankings');
    await click('.na-rankings button', '^Save online now$');
    await until(`/Saved online\\./.test(document.querySelector('.na-rankings').textContent)`, 30, 'the game is saved online');

    // The shared world: another player joins from outside, walks, and wants a duel.
    const inRankings = (text) => `new RegExp(${JSON.stringify(text)}).test(document.querySelector('.na-rankings')?.textContent)`;
    await click('.na-rankings button', '^Join$');
    await until(inRankings('You are here as Ada'), 15, 'the player joins the shared world under the account name');
    const heard = [];
    const friend = new WebSocket(`ws://localhost:${SERVICE}/v1/live`, { headers: { Origin: `http://localhost:${PORT}` } });
    friend.onmessage = ({ data }) => heard.push(JSON.parse(data));
    await new Promise((r) => { friend.onopen = r; });
    friend.send('{}');
    await until(inRankings('one other player'), 10, 'someone else is noticed');
    const me = await evaluate('({ x: __game.player.position.x, z: __game.player.position.z })');
    friend.send(JSON.stringify({ t: 'at', x: me.x + 2.5, z: me.z - 4, r: 0, m: false }));
    await click('.na-rankings button', '^Find an opponent$');
    await until(`/Waiting for someone/.test(document.body.innerText)`, 15, 'the player waits for an opponent');
    friend.send('{"t":"seek"}');
    await until(`document.querySelector('[data-testid="lab-guess-options"]')`, 30, 'both get the same eight lines');
    check('the opponent was dealt the lines', heard.some((m) => m.t === 'deal' && m.rounds.length === 8));
    for (let i = 0; i < 8; i++) {
      await click('[data-testid="lab-guess-options"] button');
      if (i < 7) await click('button', '^Next line$');
    }
    for (let i = 0; i < 8; i++) friend.send(JSON.stringify({ t: 'hit', ok: false }));
    await until(`/You win|A draw/.test(document.body.innerText)`, 10, 'the duel ends when both are done');
    check('the opponent saw every answer', heard.filter((m) => m.t === 'rival').length === 8);
    await shot('live-duel');
    await press('Escape');
    await sleep(1500);
    await shot('other-player');
    check('the other player stands in the world', await evaluate('__game.otherPlayers.figures.size === 1'));
    friend.close();
    await until('__game.otherPlayers.figures.size === 0', 10, 'and disappears when they leave');
    // Small things sync by themselves.
    await evaluate(`(async () => { const c = __game.companions; for (const a of ['collect', 'mine', 'train']) c.did(a); await c.syncNow(); })()`);
    check('habits reach the online account', await evaluate(`fetch('http://localhost:${SERVICE}/v1/weights', { headers: { Authorization: 'Bearer ' + JSON.parse(localStorage.na_online_account).token } }).then((r) => r.json()).then((r) => r.rows.some((w) => w.kind === 'habits'))`));

    // Another computer: nothing in this browser but the recovery code.
    await send('Page.navigate', { url: 'about:blank' });
    await send('Storage.clearDataForOrigin', { origin: `http://localhost:${PORT}`, storageTypes: 'all' });
    await send('Page.navigate', { url: `http://localhost:${PORT}/` });
    await until(`document.querySelector('.na-title')`, 60, 'the title screen loads on another computer');
    check('the other computer starts empty', await evaluate(`localStorage.getItem('na_online_account') === null && document.querySelector('.na-title .enter').textContent === 'Enter the world'`));
    await click('.na-title summary', '^Online save');
    await type('.na-title input[aria-label="Recovery code"]', code);
    await click('.na-title button', '^Open account');
    await until(`/Signed in as Ada/.test(document.body.innerText) && /made on another computer/.test(document.body.innerText)`, 15, 'the recovery code opens the account');
    await click('.na-title button', '^Load online save');
    await click('.na-title button', '^Load it$');
    await until(`/Loaded\\. Everything/.test(document.body.innerText)`, 30, 'the online save loads');
    await shot('second-computer');
    await click('.na-title .enter');
    await until('window.__game?.controllable', 120, 'the world loads again');
    await until('__game.playerModels.length === 1', 20, 'the model came along');
    check('the pages came along', (await kept()) === 60, await kept());
    check('the model is still the player\'s own', await evaluate(`__game.playerModels[0].id === ${JSON.stringify(m.id)} && !__game.playerModels[0].imported`));
  } else if (mines) {
    await until('window.__game?.controllable', 60, 'the world loads');
    const mineList = await evaluate(`__mines()`);
    const kept = await evaluate('__game.vaultManager.getState().stats.keptCount');
    for (const [i, m] of mineList.entries()) {
      // Travel close, then walk the last stretch with real keys.
      await evaluate(`(() => { const g = __game; g.player.position.set(${m.x}, g.world.terrain.getHeight(${m.x}, ${m.z + 40}), ${m.z + 40}); })()`);
      await sleep(1500);
      await walkTo(m.x, m.z + 20, 2);
      check(`arriving at ${m.name} is announced`, await evaluate(`document.body.innerText.includes(${JSON.stringify(m.name)})`));
      if (i === 0) {
        await sleep(400);
        await shot(`arrive-${m.id}`);
      }
      const c = await evaluate(`__mineCrystal('${m.id}')`);
      await walkTo(c.x, c.z, 1.6);
      check(`a crystal in ${m.name} offers to break`, await evaluate(`/Break the crystal/.test(document.querySelector('.na-hud-prompt').textContent)`));
      for (let k = 0; k < 3; k++) { await press('e'); await sleep(350); }
      check(`breaking it puts ${m.id} text in the Vault`, (await evaluate('__game.vaultManager.getState().stats.keptCount')) === kept + i + 1);
      await sleep(600);
      await shot(`mine-${m.id}`);
    }
    // The Refinery: break crystals until one is noisy and one is poisoned, then write filters that clean them.
    const ruins = mineList.at(-1);
    for (let n = 0; n < 4; n++) {
      const c = await evaluate(`(() => { __game.mines.stamina = 100; return __mineCrystal('${ruins.id}'); })()`);
      await walkTo(c.x, c.z, 1.6);
      for (let k = 0; k < 3; k++) { await press('e'); await sleep(350); }
    }
    check('a faulty crystal is pointed out', await evaluate(`__game.faultPointedOut === true`));
    const rawTexts = await evaluate(`__game.vaultManager.getState().entries.filter((e) => e.sourceId === 'mine-ruins').map((e) => e.text)`);
    check('the Ruins gave noise and poison', rawTexts.length === 5 && rawTexts.some((t) => /\\x[0-9a-f]{2}/.test(t)) && rawTexts.some((t) => /inject/.test(t)), rawTexts.length);
    const ingotsRaw = (await evaluate('__forge()')).ingots;
    await press('c');
    await until(`document.querySelector('.na-refinery')`, 15, 'the Refinery opens');
    check('the assay finds the faulty crystals', await evaluate(`/2 still carrying/.test(document.querySelector('.na-refinery-assay').textContent)`), await evaluate(`document.querySelector('.na-refinery-assay')?.textContent`));
    await click('.na-refinery button', '^Add a filter');
    await type('.na-refinery-pattern', '(\\\\x[0-9a-f]{2})+');
    await click('.na-refinery button', '^Add a filter');
    await evaluate(`[...document.querySelectorAll('.na-refinery-pattern')].at(-1).id = 'second-pattern'`);
    await type('#second-pattern', '\\{\\{inject.*?\\}\\}');
    await click('.na-refinery .na-chip', '^Show one that is not clean$');
    await until(`document.querySelectorAll('.na-refinery-text mark').length > 3`, 5, 'junk is highlighted before anything is cut');
    await shot('refinery');
    await click('.na-refinery button', '^Refine 7 pages');
    await until(`document.querySelector('[data-testid="refinery-report"]')`, 10, 'the Refinery reports');
    check('good filters make every crystal sound', await evaluate(`/0 still carrying.* 0 with good text lost/.test(document.querySelector('.na-refinery-assay').textContent)`), await evaluate(`document.querySelector('.na-refinery-assay').textContent`));
    check('purified crystals give ingots', (await evaluate('__forge()')).ingots === ingotsRaw + 2);
    check('a filter that never ends is stopped, and the game goes on', await (async () => {
      await evaluate(`(() => { const p = document.querySelector('#second-pattern'); p.focus(); p.select(); })()`);
      await send('Input.insertText', { text: '(([a-zA-Z ]+)+)+@' });
      const frames = await evaluate('__game.renderedFrames');
      await until(`/takes too long/.test(document.querySelector('.na-refinery').textContent)`, 15, 'a runaway pattern is explained');
      return (await evaluate('__game.renderedFrames')) > frames;
    })());
    await evaluate(`(() => { const p = document.querySelector('#second-pattern'); p.focus(); p.select(); })()`);
    await send('Input.insertText', { text: 'inject' });
    await press('Escape');
    await sleep(400);
    check('the guide counts the Refinery', await evaluate(`__game.director.getState().progress.completedStepIds.includes('refine_crystals')`));
    const texts = await evaluate(`__game.vaultManager.getState().entries.filter((e) => e.sourceId.startsWith('mine-')).map((e) => e.text.slice(0, 40))`);
    check('each mine gives its own kind of text', /def |class /.test(texts[1]) && /==/.test(texts[2]) && !/def |==/.test(texts[0]), JSON.stringify(texts));
    await press('v');
    await sleep(600);
    check('the Vault names the mines', await evaluate(`/Python Swamp/.test(document.body.innerText)`));
    await shot('vault');
    await press('v');
    // Practice at the Attention Reactor: no model needed.
    await evaluate(`(() => { const g = __game; g.player.position.set(-34, g.world.terrain.getHeight(-34, -4), -4); })()`);
    await sleep(1200);
    await walkTo(-34, -15.5, 1.2);
    check('the Reactor offers practice', await evaluate(`/Attention Reactor/.test(document.querySelector('.na-hud-prompt').textContent)`));
    const ingotsBefore = (await evaluate('__forge()')).ingots;
    await press('e');
    await sleep(500);
    check('a practice fight starts with a sentence and a question', await evaluate(`__reactor().fighting && /Sentence 1 of 3/.test(document.body.innerText)`));
    await sleep(1200);
    await shot('reactor');
    const practice = await solveFight('practice', true);
    check('the guide counts mining and practice', await evaluate(`['mine_arrival', 'mine_crystal', 'reactor_practice'].every((id) => __game.director.getState().progress.completedStepIds.includes(id))`));
    check('practice gives ingots', (await evaluate('__forge()')).ingots === ingotsBefore + 2);
    console.log(`       practice: knocked back ${practice.hits} times`);

    await evaluate('__game.mines.progress.ingots = 5');
    // The Tokenizer Forge: forge a big tokenizer, use it, and train a model with it.
    await evaluate(`__game.vaultManager.fillRandomShards(40, __game.shardWorld.worldState.shards.filter((s) => s.tag === 'clean'))`);
    const swampBefore = await evaluate(`__game.strikeCostIn('swamp')`);
    const speedBefore = (await evaluate('__forge()')).speed;
    await evaluate(`(() => { const g = __game; g.player.position.set(16, g.world.terrain.getHeight(16, 14), 14); })()`);
    await sleep(1200);
    await walkTo(16, -1, 1.2);
    check('the Forge offers to open', await evaluate(`/Tokenizer Forge/.test(document.querySelector('.na-hud-prompt').textContent)`));
    await press('e');
    await until(`document.querySelector('.na-forge')`, 15, 'the Forge opens');
    check('a bigger Anvil needs ingots', await evaluate(`[...document.querySelectorAll('.na-forge button')].find((b) => /Upgrade/.test(b.textContent)).disabled`));
    await click('.na-forge .na-chip', '^512$');
    await click('.na-forge button', '^Forge from');
    await until(`document.querySelector('.na-forge-table')`, 20, 'forging finishes');
    await press('Escape');
    await evaluate(`(() => { const p = __game.mines.progress; p.ingots += 28; })()`);
    await walkTo(16, -1, 1.2);
    await press('e');
    await until(`document.querySelector('.na-forge')`, 15, 'the Forge opens again');
    check('forging counts for the guide', await evaluate(`__game.director.getState().progress.completedStepIds.includes('forge_tokenizer')`));
    await click('.na-forge button', '^Upgrade to 1,024');
    await click('.na-forge button', '^Upgrade to 1,536');
    check('ingots upgrade the Anvil', (await evaluate('__forge()')).anvilLevel === 2);
    await click('.na-forge .na-chip', '^1,536$');
    await click('.na-forge button', '^Forge from');
    await until(`/Your new tokenizer, 1,5/.test(document.querySelector('.na-forge').textContent)`, 20, 'the bigger tokenizer is forged');
    await shot('forge');
    await click('.na-forge button', '^Use it for mining');
    const after = await evaluate('__forge()');
    check('a bigger vocabulary is a heavier pack', after.forged > 1400 && after.speed < speedBefore, `${speedBefore} -> ${after.speed}`);
    check('your own tokenizer changes what a strike costs', (await evaluate(`__game.strikeCostIn('swamp')`)) !== swampBefore, `${swampBefore} -> ${await evaluate(`__game.strikeCostIn('swamp')`)}`);
    await press('Escape');
    await press('b');
    await until(`Boolean(document.querySelector('.na-graph-node'))`, 15, 'the Workbench opens');
    await sleep(1500);
    check('the Workbench trains with the forged tokenizer', await evaluate(`/forged tokenizer/.test(document.body.innerText)`));
    await click('button', '^Start training$');
    await until('__game.isCampActive', 40, 'training starts');
    await until('__game.isTrainingCompleted', 240, 'training with the forged tokenizer finishes');
    const trained = await evaluate(`(({ weights, tokenizerJson, ...m }) => m)(__game.playerModels.find((m) => !m.imported))`);
    check('the model uses its own vocabulary', trained.config.vocabSize === after.forged && /^custom-bpe/.test(trained.tokenizerId), `${trained.config.vocabSize} ${trained.tokenizerId}`);
    check('it learned', trained.bestValLoss < Math.log(trained.config.vocabSize) - 1, `loss ${trained.bestValLoss} against random ${Math.log(trained.config.vocabSize).toFixed(2)}`);
    await until('__game.latestSample', 60, 'the new model speaks');
    check('it writes text', (await evaluate('__game.latestSample.output.trim().length')) > 20, await evaluate('__game.latestSample.output.slice(0, 80)'));
    await shot('forged-model');

    // That model barely knows Python, so a ghost haunts the Swamp.
    await press('Escape');
    await sleep(500);
    await until('__reactor().hauntings.length === 3', 30, 'the new model is measured in the background');
    const haunt = await evaluate(`__reactor().hauntings`);
    console.log(`       bits per letter: ${haunt.map((h) => `${h.mine} ${h.bits.toFixed(2)}${h.haunted ? ' (haunted)' : ''}`).join(', ')}`);
    // Whether a ghost appears is measured, not scripted: models near the line go either way.
    const target = haunt.find((h) => h.haunted) ?? { mine: 'swamp', forced: true };
    check('ghosts appear exactly where the model finds text too hard', haunt.every((h) => h.haunted === (h.bits > 3.7)));
    if (target.forced) {
      check('a model no ghost haunts finishes the hunt', await evaluate(`__game.director.getState().progress.completedStepIds.includes('ghost_hunt')`));
      console.log('       no mine is haunted for this model; fighting the Swamp ghost directly to test the fight');
    }
    {
      const m = (await evaluate('__mines()')).find((x) => x.id === target.mine);
      const arena = await evaluate(`(${JSON.stringify(target.mine)} && ({ forest: { x: 30, z: -288 }, swamp: { x: 272, z: 10 }, ruins: { x: -70, z: 272 } })[${JSON.stringify(target.mine)}])`);
      await evaluate(`(() => { const g = __game; g.player.position.set(${arena.x}, g.world.terrain.getHeight(${arena.x}, ${arena.z + 18}), ${arena.z + 18}); })()`);
      await sleep(1500);
      await walkTo(arena.x, arena.z + 3, 1.5);
      const before = (await evaluate('__forge()')).ingots;
      if (target.forced) await evaluate(`__game.startFight(${JSON.stringify(m)} && (${JSON.stringify(target.mine)}, __game_mine(${JSON.stringify(target.mine)})))`);
      else {
        check('the ghost waits to be faced', await evaluate(`/Face the hallucination ghost/.test(document.querySelector('.na-hud-prompt').textContent)`));
        await press('e');
        await until(`/The ghost speaks with your model/.test(document.body.innerText)`, 30, 'the ghost speaks with the player\'s model');
      }
      await shot('ghost');
      await solveFight(`the ghost of ${m.name}`, false);
      check('banishing a ghost counts for the guide', await evaluate(`__game.director.getState().progress.completedStepIds.includes('ghost_hunt')`));
      check('banishing the ghost gives ingots', (await evaluate('__forge()')).ingots === before + 8);
      check('the banished ghost stays away from this model', !(await evaluate(`__reactor().hauntings`)).find((h) => h.mine === target.mine).haunted);
    }
    await send('Page.reload');
    await until('window.__game?.controllable', 60, 'the world reloads');
    check('mining progress survives a reload', (await evaluate(`__game.mines.progress.mined.swamp`)) === 1);
    check('the forged tokenizer survives a reload', (await evaluate('__forge()')).forged > 1400);
    await evaluate(`localStorage.setItem('na_mines_v1', '{"mined":{"swamp":"x"}}')`);
    await send('Page.reload');
    await until('window.__game?.controllable', 60, 'the world loads with damaged mine progress');
  } else if (duel) {
    const site = `http://localhost:${PORT}/`;
    const optionTexts = () => evaluate(`[...document.querySelectorAll('[data-testid="lab-guess-options"] button')].map((b) => b.firstChild.textContent.trim())`);
    const answerShown = () => evaluate(`document.querySelector('[data-testid="lab-guess-options"] [data-state="right"]').firstChild.textContent.trim()`);
    const open = async (url) => { await send('Page.navigate', { url: 'about:blank' }); await sleep(200); await send('Page.navigate', { url }); };

    // The sender plays eight lines in the Lab and makes a link.
    await until('window.__game?.controllable && __game.shippedValTokens', 60, 'the world loads');
    await press('k');
    await until(`document.querySelector('.na-lab')`, 20, 'the Lab opens');
    await click('.na-lab nav button', 'Guess the next word');
    const sent = [];
    for (let i = 0; i < 8; i++) {
      await until(`document.querySelector('[data-testid="lab-guess-options"] button[aria-disabled="false"]')`, 20, `line ${i + 1} is dealt`);
      const options = await optionTexts();
      await click('[data-testid="lab-guess-options"] button');
      sent.push({ options, answer: await answerShown(), hit: options[0] === (await answerShown()) });
      if (i === 0) check('keyboard focus stays on the chosen word', await evaluate(`document.activeElement.className === 'na-lab-option'`));
      if (i < 7) await click('.na-lab main button', '^Next line$');
      if (i === 0) {
        await sleep(100);
        check('keyboard focus moves to the next choices', await evaluate(`document.activeElement === document.querySelector('[data-testid="lab-guess-options"] button')`));
      }
    }
    const score = sent.filter((l) => l.hit).length;
    await click('.na-duel-share input');
    await send('Input.insertText', { text: 'Priya' });
    const link = await evaluate(`document.querySelector('[data-testid="duel-link"]').value`);
    check('a finished game becomes a short link', link.startsWith(`${site}#duel=`) && link.length < 220, `${link.length} characters`);
    check('a link from a local copy warns that only this computer can open it', await evaluate(`/only on this computer/.test(document.querySelector('.na-duel-share').textContent)`));
    await click('.na-duel-share button', '^Copy challenge$');
    check('the copy button answers', await evaluate(`/Copied|press Ctrl/.test(document.querySelector('.na-duel-share').textContent)`));
    await shot('1-share');

    // The friend has never opened the game.
    await evaluate(`(async () => { localStorage.clear(); for (const d of await indexedDB.databases()) indexedDB.deleteDatabase(d.name); })()`);
    await open(link);
    await until(`/Priya challenges you/.test(document.body.innerText)`, 30, 'the title screen shows the challenge');
    check('the challenge names the score to beat', await evaluate(`document.body.innerText.includes('Priya got ${score} of 8')`));
    await shot('2-invitation');
    await click('button', '^Accept the challenge$');
    const same = [];
    for (let i = 0; i < 8; i++) {
      await until(`document.querySelector('[data-testid="lab-guess-options"] button[aria-disabled="false"]')`, 30, `the friend gets line ${i + 1}`);
      same.push(JSON.stringify(await optionTexts()) === JSON.stringify(sent[i].options));
      await click('[data-testid="lab-guess-options"] button', `^${sent[i].answer}$`);
      if (i < 7) await click('main button', '^Next line$');
    }
    check('the friend sees the same words in the same order', same.every(Boolean), same.join());
    check('the result is right', await evaluate(`document.body.innerText.includes(${JSON.stringify(score < 8 ? `You win, 8 to ${score}.` : 'A draw')})`));
    check('a duel does not load the 3D engine', await evaluate(`!performance.getEntriesByType('resource').some((e) => /gameWorldBootstrap/.test(e.name))`));
    check('the friend can send a score back', await evaluate(`/Send your score back to Priya/.test(document.body.innerText)`));
    await shot('3-result');
    await click('button', '^Enter the world');
    await until('window.__game?.controllable', 60, 'the friend enters the world');
    check('the challenge does not come back after a reload', (await evaluate('location.hash')) === '');

    // Links that do not work.
    await open(`${site}#duel=${'A'.repeat(130)}`);
    await until(`/Enter the world/.test(document.body.innerText)`, 30, 'a broken link still opens the game');
    check('a broken link shows no challenge', await evaluate(`!/challenges you/.test(document.body.innerText)`));
    const bytes = Buffer.from(link.split('#duel=')[1], 'base64url');
    bytes[1] ^= 0xff; // another version's text
    await open(`${site}#duel=${bytes.toString('base64url')}`);
    await until(`/Accept the challenge/.test(document.body.innerText)`, 30, 'the title screen is back');
    await click('button', '^Accept the challenge$');
    await until(`/different version of the game/.test(document.body.innerText)`, 30, 'a link from another version explains itself');

    // Two models, one of them from a friend's file.
    await open(`${site}?direct=1`);
    await until('window.__game?.controllable && __game.shippedBpe', 60, 'the world loads again');
    const file = await evaluate(`(async () => {
      const ml = await __loadMLCore();
      const { manifest, weights } = await ml.loadElderPebbleCheckpoint();
      const make = (id, name, loss) => ({ id, name, config: manifest.config, tokenizerJson: __game.shippedBpe.toJSON(), tokenizerId: ml.SHIPPED_TOKENIZER_ID, params: weights.length,
        bestValLoss: loss, bestStep: 9, steps: 10, trainTokens: 1000, pages: 5, backend: 'webgpu', trainedAt: Date.now(), weights: new Float32Array(weights) });
      const mine = make('run-1', 'Ada', 4.9);
      await ml.savePlayerModel(mine);
      __game.adoptModels([mine], true);
      let text = '';
      const friend = make('run-2', 'Bo <b>bold</b>', 4.6);
      for (let i = 0; i < friend.weights.length; i += 3) friend.weights[i] *= 0.8; // a different model
      for (const b of ml.encodePlayerModel(friend)) text += String.fromCharCode(b);
      return btoa(text);
    })()`);
    await press('k');
    await until(`document.querySelector('.na-lab nav')`, 20, 'the Lab opens again');
    await click('.na-lab nav button', '^Battle a friend');
    await chooseFile('[data-testid="friend-model"]', 'bad.napm', 'nonsense');
    check('a bad model file is explained', await evaluate(`/could not be loaded/.test(document.querySelector('.na-lab [role=alert]')?.textContent)`));
    await chooseFile('[data-testid="friend-model"]', 'bo.napm', Buffer.from(file, 'base64'));
    await until(`document.querySelectorAll('.na-lab select')[1].selectedOptions[0].textContent.startsWith('Bo <b>')`, 15, "the friend's model is chosen, its name shown as plain text");
    check("a friend's file at the Oracle is marked as theirs, the player's own backup is not", await evaluate(`(async () => {
      const ml = await __loadMLCore();
      const load = async (id, owner) => {
        const bytes = ml.encodePlayerModel({ ...__game.playerModels.find((m) => m.id === 'run-1'), id, owner });
        await __game.loadModelFile(new File([bytes], 'm.napm'));
        const { imported } = __game.playerModels.find((m) => m.id === id);
        await ml.deletePlayerModel(id);
        __game.adoptModels(__game.playerModels.filter((m) => m.id !== id), false);
        return imported;
      };
      return (await load('t1', 'someone')) === true && (await load('t2', ml.getPlayerId())) === false && (await load('t3', undefined)) === true;
    })()`));
    await click('.na-lab button', '^Start the battle$');
    for (let i = 0; i < 5; i++) {
      await until(`document.querySelectorAll('.na-battle:not(.na-battle--past) blockquote').length === 2`, 40, `battle round ${i + 1}`);
      if (i === 0) {
        const texts = await evaluate(`[...document.querySelectorAll('.na-battle blockquote')].map((q) => q.textContent)`);
        check('both models wrote something of their own', texts.every((t) => t.length > 25) && texts[0] !== texts[1], texts.map((t) => t.length).join());
        check('names stay hidden while voting', await evaluate(`!/Ada|Bo </.test(document.querySelector('.na-lab main').innerText)`));
        await shot('4-battle');
      }
      await click('.na-battle button', i % 2 ? 'left' : 'right');
    }
    await until(`/lower loss/.test(document.querySelector('.na-lab-takeaway')?.textContent)`, 10, 'the battle ends with a verdict');
    await shot('5-verdict');
    check("a friend's model does not count towards goals", await evaluate(`__game.ownModels.length === 1 && __game.ownModels[0].name === 'Ada'`));
    await open(`${site}?direct=1`);
    await until('window.__game?.playerModels.length === 2', 60, 'both models are kept');
    check("the friend's model is still marked after a reload", await evaluate(`__game.playerModels.find((m) => m.id === 'run-2').imported === true`));
  } else {
    await until(`[...document.querySelectorAll('button')].some((b) => /Enter/i.test(b.textContent) && !b.disabled)`, 30, 'the landing page is ready');
    await shot('01-landing');
    await click('button', 'Enter|ENTER');
    await until('window.__game?.controllable && __game.renderedFrames > 60', 60, 'the world loads');
    console.log(`       ${await evaluate('__game.world.activeBackendName + ", " + __game.world.gpuInfo.name + ", " + __game.activeTier')}`);
    check('no WebGPU validation errors', (await evaluate('__game.world.webgpuDiagnostics.uncapturedErrors.length')) === 0);
    await sleep(2500);
    await shot('02-arrival');

    for (const [x, z] of [[7, 1], [-8, -4], [3, -13]]) {
      await walkTo(x, z);
      await press('e', 900);
    }
    check('three pages collected by hand', (await kept()) === 3, await kept());
    await press('q');
    await sleep(300);
    await press('q');
    await walkTo(-2, -36, 2.2);
    await press('f');
    await sleep(1200);
    await shot('03-sweep');
    await until('__game.shardWorld.lastSweepSummary', 15, 'the sweep finishes');
    check('the sweep fills the vault and leaves junk behind', (await kept()) > 40 && (await evaluate('__game.shardWorld.lastSweepSummary?.skipped')) > 0, await kept());

    await press('v');
    await sleep(700);
    const before = await kept();
    await click('.na-vault-modal button', '^Discard$');
    check('a page can be discarded with the mouse', (await kept()) === before - 1);
    await shot('04-vault');
    await press('h');
    await sleep(300);
    await press('h');
    await sleep(300);
    check('help never gets stuck behind another panel', await evaluate(`!__game.isPanelOpen() && !document.getElementById('neuroarena-hud').hidden`));

    await press('b');
    await until(`Boolean(document.querySelector('.na-graph-node'))`, 15, 'the Workbench opens');
    await sleep(900);
    await click('.na-graph-node-header', 'Tokenizer');
    check('the Workbench reacts to the mouse', (await step()) === 'first_run', await step());
    await shot('05-workbench');
    await click('button', '^Start training$');
    await until('__game.isCampActive', 40, 'training starts and the Camp opens');
    await until('__game.latestStepStats?.valLoss > 0', 60, 'validation is measured');
    await sleep(1500);
    check('the sweep report steps aside for the Camp', await evaluate(`getComputedStyle(document.getElementById('app-shard-hud-container')).display === 'none'`));
    await shot('06-camp');
    await click('button', '^While you wait');
    await until(`document.querySelector('[data-testid="lab-guess-options"] button')`, 20, 'the guessing game opens while the model trains');
    await click('[data-testid="lab-guess-options"] button');
    check('the model shows what it would have guessed', await evaluate(`/its pick/.test(document.querySelector('[data-testid="lab-guess-options"]').textContent)`));
    await shot('06b-guess');
    await press('Escape');
    check('Escape leaves the Lab and stays in the Camp', await evaluate(`!document.querySelector('.na-lab') && __game.isCampActive`));
    await press('k');
    await click('.na-lab nav button', 'Your models and goals');
    await until('__game.isTrainingCompleted && __game.latestSample', cpu ? 240 : 150, 'training finishes');
    check('an open Lab shows the model as soon as it is trained', await evaluate(`/Scout 1/.test(document.querySelector('.na-lab main')?.textContent)`));
    await press('Escape');
    const model = await evaluate(`(({ weights, tokenizerJson, ...m }) => ({ ...m, ok: weights.length === m.params }))(__game.playerModels[0])`);
    check('the model has all its weights', model.ok, `${model.params} on ${model.backend}`);
    check('it learned (random is 6.93)', model.bestValLoss < 5.6, `loss ${model.bestValLoss}, counting ${model.bigramLoss?.toFixed(3)}, best step ${model.bestStep} of ${model.steps}`);
    await sleep(500);
    await shot('07-finished');

    await click('[data-testid="camp-model-name"]');
    await evaluate(`document.querySelector('[data-testid="camp-model-name"]').select()`);
    await send('Input.insertText', { text: 'Brave Verse' }); // letters that are also hotkeys
    await click('button', '^Talk to it$');
    await sleep(700);
    check('the player can name the model', (await evaluate('__game.playerModels[0].name')) === 'Brave Verse');
    check('the Oracle speaks with it', (await evaluate(`document.querySelector('[data-testid="oracle-model-select"]')?.selectedOptions[0].textContent`)) === 'Brave Verse (yours)');
    await click('button', '^Continue this text$');
    await until(`[...document.querySelectorAll('span')].some((s) => /^[0-9]+ tokens/.test(s.textContent)) && !document.body.innerText.includes('Speaking…')`, 30, 'the Oracle generates text');
    await shot('08-oracle');
    check('the guide moved on', (await step()) === 'reward_unlocked', await step());

    await chooseFile('input[accept=".napm"]', 'broken.napm', 'not a model');
    check('a bad model file is explained at the Oracle', await evaluate(`/could not be loaded: This is not a NeuroArena model/.test(document.body.innerText)`));
    await evaluate(`__game.enterCamp(__game.activeRuntime, null); __game.activeRuntime.emitState('error', 'Test failure.')`);
    await sleep(400);
    check('a failed run leads back out of the Camp and says why', await evaluate(`!__game.isCampActive && /Test failure/.test(document.querySelector('.na-hud-speech').innerText)`));

    await send('Page.reload');
    await until('window.__game?.controllable || [...document.querySelectorAll("button")].some((b) => /Enter|Continue/i.test(b.textContent))', 40, 'the page reloads');
    const saveFile = (vault) => evaluate(`JSON.stringify({ version: 2, app: 'NeuroArena', worldVersion: localStorage.getItem('na_world_version') ?? undefined, data: { na_world_version: localStorage.getItem('na_world_version') ?? '' }, vault: ${JSON.stringify(vault)} })`);
    await chooseFile('input[accept=".json"]', 'broken-save.json', await saveFile([{ text: 'a page without an id' }]));
    check('a damaged save file is refused', await evaluate(`/could not be loaded/.test(document.querySelector('.na-title [role=status]').textContent)`), await evaluate(`document.querySelector('.na-title [role=status]').textContent`));
    await click('button', 'Enter|ENTER|Continue');
    await until('window.__game?.controllable && __game.playerModels.length > 0 && !document.querySelector(".na-loading")', 60, 'the model and controls return after a reload');
    check('pages, model and guide survive a reload', (await kept()) === before - 1 && (await step()) === 'reward_unlocked' && (await evaluate('__game.playerModels[0].name')) === 'Brave Verse');
    await press('o');
    await until(`/Brave Verse \\(yours\\)/.test(document.body.innerText)`, 15, 'the Observatory shows the player\'s model');
    await sleep(1800);
    check('attention arcs are visible', await evaluate(`(() => {
      const svg = document.querySelector('[data-testid="attention-arcs"]');
      if (!svg) return false;
      const box = svg.getBoundingClientRect();
      return [...svg.querySelectorAll('path')].filter((p) => { const b = p.getBoundingClientRect(); return b.bottom <= box.bottom + 4 && b.top >= box.top - 4 && b.left < box.right; }).length > 20;
    })()`));
    await shot('09-observatory');
    await press('o');

    // The Lab, with the player's own model.
    await press('k');
    await until(`document.querySelector('.na-lab')`, 15, 'the Lab opens');
    const station = async (name, ready) => { await click('.na-lab nav button', name); await until(ready, 20, `station ready: ${name}`); };
    const progress = () => evaluate(`JSON.parse(localStorage.getItem('na_lab_progress_v1') ?? '[]').join()`);
    await station('Choose the pages', `document.querySelector('.na-lab-page')`);
    for (let i = 0; i < 6; i++) await click('.na-lab main button', '^Keep it$');
    await station('See what junk does', `document.querySelector('.na-lab input[type=range]')`);
    for (const turn of [0, 1]) {
      if (turn > 0) { await evaluate(`document.querySelector('.na-lab input[type=range]').focus()`); await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 }); await up('ArrowRight'); }
      await click('.na-lab main button', '^Train and test$');
    }
    await click('.na-lab main .na-chip', '^Wrong subject$');
    await click('.na-lab main button', '^Train and test$');
    check('junk makes the quick model worse', await evaluate(`/the loss rose from/.test(document.querySelector('.na-lab').textContent)`));
    await shot('10-lab-junk');
    await station('Cut text into tokens', `document.querySelector('.na-lab-tokens')`);
    await click('.na-lab main button', '^Show me one$');
    await station('Learn from mistakes', `document.querySelector('.na-lab-curve')`);
    for (let i = 0; i < 7; i++) await click('.na-lab main button', '^Learn ten steps$');
    await shot('11-lab-learn');
    await station('Turn words into numbers', `document.querySelector('.na-lab-columns')`);
    for (const word of ['my', 'death', 'shall']) await click('.na-lab main .na-chip', `^${word}$`);
    await shot('12-lab-vectors');
    await station('Look back', `document.querySelector('.na-lab-tokens--big')`);
    for (const word of ['king', 'come', 'see']) await click('.na-lab-tokens--big button', word);
    await shot('13-lab-attention');
    await station('Say something', `document.querySelector('.na-lab input[type=range]')`);
    for (const [key, code] of [['Home', 36], ['End', 35]]) {
      await evaluate(`document.querySelector('.na-lab input[type=range]').focus()`);
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: code });
      await click('.na-lab main button', '^Draw twelve$');
    }
    check('seven stations can be finished by doing them', (await progress()) === 'pages,junk,tokens,learn,vectors,attention,speak', await progress());
    await click('.na-lab nav button', 'Your models and goals');
    check('the Lab lists the player\'s model', await evaluate(`/Brave Verse/.test(document.querySelector('.na-lab main').textContent)`));
    await shot('14-lab-models');
    await press('Escape');

    const before2 = await evaluate('__game.world.artStyle');
    await press('t');
    await sleep(1500);
    check('T changes the art style', (await evaluate('__game.world.artStyle')) !== before2);
    await shot('15-art-style');
  }
  if (process.argv.includes('--verbose')) console.log(logged.slice(0, 6).map((l) => l.slice(0, 3000)).join('\n---\n'));
  check('no uncaught errors', errors.length === 0, errors[0]?.slice(0, 300) ?? '');
} finally {
  chrome.kill();
  server.kill();
  service && service.kill();
  await sleep(500);
  if (!keep) try { rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } catch { /* Chrome may still hold a lock */ }
}
console.log(failures === 0 ? '\nAll good.' : `\n${failures} failed.`);
process.exit(failures === 0 ? 0 : 1);
