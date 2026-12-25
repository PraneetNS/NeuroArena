/**
 * Plays the production build from an empty profile to talking with a self-trained model, using
 * real mouse and keyboard input (never element.click(), which ignores pointer-events and overlap).
 *
 *   pnpm build && pnpm test:e2e            WebGPU training
 *   pnpm test:e2e --cpu                    CPU/WASM training
 *   pnpm test:e2e --perf                   uncapped frame rate per quality tier, no gameplay
 *
 * Needs Google Chrome; set CHROME to its path if it is not in the usual place.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const cpu = process.argv.includes('--cpu');
const perf = process.argv.includes('--perf');
const PORT = cpu ? 4174 : perf ? 4175 : 4173;
const SHOTS = join('test-results', cpu ? 'e2e-cpu' : perf ? 'perf' : 'e2e');
const CHROME = process.env.CHROME ?? [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome'
].find(existsSync);
if (!CHROME) throw new Error('Google Chrome not found. Set CHROME to its path.');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = mkdtempSync(join(tmpdir(), 'neuroarena-e2e-'));
mkdirSync(SHOTS, { recursive: true });

const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', 'apps/game', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
const chrome = spawn(CHROME, [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1366,768',
  '--enable-unsafe-webgpu', '--mute-audio', ...(perf ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : []), 'about:blank'
], { stdio: ['ignore', 'ignore', 'pipe'] });

// Never leave a browser or server behind, however the run ends.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => process.exit(1));
process.on('exit', () => { chrome.kill(); server.kill(); });

let failures = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failures++;
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${name}${detail !== '' ? `  (${detail})` : ''}`);
};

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
  socket.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) {
      const { resolve, reject } = waiting.get(m.id);
      waiting.delete(m.id);
      if (m.error) reject(new Error(m.error.message));
      else resolve(m.result);
    } else if (m.method === 'Runtime.exceptionThrown') {
      errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    waiting.set(next, { resolve, reject });
    socket.send(JSON.stringify({ id: next++, method, params }));
  });
  await Promise.all([send('Page.enable'), send('Runtime.enable')]);
  return { send, errors };
}

try {
  const { send, errors } = await connect();
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const until = async (expression, seconds, what) => {
    const end = Date.now() + seconds * 1000;
    while (Date.now() < end) {
      if (await evaluate(expression).catch(() => false)) return true;
      await sleep(150);
    }
    check(what, false, `not within ${seconds} s`);
    return false;
  };
  const shot = async (name) => {
    const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 82 });
    writeFileSync(join(SHOTS, `${name}.jpg`), Buffer.from(data, 'base64'));
  };
  const keyInfo = (key) => ({
    key, code: /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : key, windowsVirtualKeyCode: key === 'Escape' ? 27 : key.toUpperCase().charCodeAt(0)
  });
  const down = (key) => send('Input.dispatchKeyEvent', { type: 'keyDown', ...keyInfo(key) });
  const up = (key) => send('Input.dispatchKeyEvent', { type: 'keyUp', ...keyInfo(key) });
  const press = async (key, ms = 60) => { await down(key); await sleep(ms); await up(key); };
  /** Clicks where the element is; fails if something else is on top of it. */
  const click = async (selector, text) => {
    const at = await evaluate(`(() => {
      const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => (${text ? `new RegExp(${JSON.stringify(text)}).test(e.textContent)` : 'true'}) && e.getClientRects().length);
      if (!el) return null;
      el.scrollIntoView({ block: 'nearest' });
      const r = el.getBoundingClientRect();
      const [x, y] = [r.x + r.width / 2, r.y + r.height / 2];
      const hit = document.elementFromPoint(x, y);
      return { x, y, covered: !(hit && (el.contains(hit) || hit.contains(el))) && (hit ? hit.tagName + '.' + hit.className + ' "' + hit.textContent.slice(0, 40) + '"' : 'outside the window') };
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
  const step = () => evaluate('__game.director.getState().currentStep.id');
  const kept = () => evaluate('__game.vaultManager.getState().stats.keptCount');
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

  for (let i = 0; i < 60 && !(await fetch(`http://localhost:${PORT}/`).catch(() => null)); i++) await sleep(250);
  await send('Page.navigate', { url: `http://localhost:${PORT}/${cpu ? '?trainer=cpu' : perf ? '?direct=1' : ''}` });

  if (perf) {
    await until('window.__game?.renderedFrames > 200', 60, 'the world loads');
    const gpu = await evaluate('__game.world.gpuInfo.name + " / " + __game.world.activeBackendName');
    console.log(`GPU: ${gpu}`);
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
    await evaluate(`document.getElementById('app-ui-container').style.display = ''`);
    for (const tier of ['ultra-low', 'low', 'medium', 'high']) {
      const r = await evaluate(`(async () => {
        const g = __game, out = [];
        g.adaptiveQuality.setMode('${tier}');
        g.world.environment.timeOfDay.isPaused = true;
        for (const [x, z, h] of [[0, 10, 9], [-400, -350, 12], [420, -380, 17], [-168, -108, 1]]) {
          g.player.position.set(x, g.world.terrain.getHeight(x, z), z);
          g.world.environment.timeOfDay.setTime(h);
          await new Promise((r) => setTimeout(r, 1500));
          const f = g.renderedFrames, t = performance.now();
          await new Promise((r) => setTimeout(r, 1200));
          const s = g.world.getFullStats();
          out.push({ fps: (g.renderedFrames - f) / ((performance.now() - t) / 1000), dc: s.drawCalls, tris: s.totalTriangles });
        }
        return out;
      })()`);
      check(`${tier} keeps rendering`, r.every((v) => v.fps > 5));
      const range = (k, d = 0) => `${Math.min(...r.map((v) => v[k])).toFixed(d)}-${Math.max(...r.map((v) => v[k])).toFixed(d)}`;
      console.log(`${tier.padEnd(10)} fps ${range('fps').padEnd(9)} draw calls ${range('dc').padEnd(8)} triangles ${range('tris')}`);
    }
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
    await press('v');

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
    await until('__game.isTrainingCompleted && __game.latestSample', cpu ? 240 : 150, 'training finishes');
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

    await send('Page.reload');
    await until('window.__game?.controllable || [...document.querySelectorAll("button")].some((b) => /Enter|Continue/i.test(b.textContent))', 40, 'the page reloads');
    await click('button', 'Enter|ENTER|Continue');
    await until('window.__game?.playerModels.length > 0', 60, 'the model is still there after a reload');
    check('pages, model and guide survive a reload', (await kept()) === before - 1 && (await step()) === 'reward_unlocked' && (await evaluate('__game.playerModels[0].name')) === 'Brave Verse');
    await press('o');
    await until(`/Brave Verse \\(yours\\)/.test(document.body.innerText)`, 15, 'the Observatory shows the player\'s model');
    await sleep(1800);
    check('attention arcs are visible', await evaluate(`(() => {
      const svg = document.querySelector('[data-testid="attention-arcs"]'), box = svg.getBoundingClientRect();
      return [...svg.querySelectorAll('path')].filter((p) => { const b = p.getBoundingClientRect(); return b.bottom <= box.bottom + 4 && b.top >= box.top - 4 && b.left < box.right; }).length > 20;
    })()`));
    await shot('09-observatory');
  }
  check('no uncaught errors', errors.length === 0, errors[0]?.slice(0, 300) ?? '');
} finally {
  chrome.kill();
  server.kill();
  await sleep(500);
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } catch { /* Chrome may still hold a lock */ }
}
console.log(failures === 0 ? '\nAll good.' : `\n${failures} failed.`);
process.exit(failures === 0 ? 0 : 1);
