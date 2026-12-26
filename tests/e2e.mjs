/**
 * Plays the production build from an empty profile to talking with a self-trained model, using
 * real mouse and keyboard input (never element.click(), which ignores pointer-events and overlap).
 *
 *   pnpm build && pnpm test:e2e            WebGPU training
 *   pnpm test:e2e --cpu                    CPU/WASM training
 *   pnpm test:e2e --perf                   uncapped frame rate per quality tier, no gameplay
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
const lowend = process.argv.includes('--lowend');
const igpu = process.argv.includes('--igpu');
const software = process.argv.includes('--software');
const PORT = (cpu ? 4174 : perf ? 4175 : 4173) + (lowend ? 10 : 0) + (igpu ? 20 : 0) + (software ? 40 : 0);
const SHOTS = join('test-results', (cpu ? 'e2e-cpu' : perf ? 'perf' : 'e2e') + (lowend ? '-lowend' : '') + (igpu ? '-igpu' : '') + (software ? '-software' : ''));
const CHROME = process.env.CHROME ?? [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome'
].find(existsSync);
if (!CHROME) throw new Error('Google Chrome not found. Set CHROME to its path.');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = mkdtempSync(join(tmpdir(), 'neuroarena-e2e-'));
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

const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', 'apps/game', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
const chrome = spawn(CHROME, [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1366,768',
  '--enable-unsafe-webgpu', '--mute-audio', ...(perf ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : []), ...(igpu ? integratedGpuFlags() : []), ...(software ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-compositing'] : []), 'about:blank'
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
  const logged = []; // console.error, which is where shader compilers complain
  socket.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) {
      const { resolve, reject } = waiting.get(m.id);
      waiting.delete(m.id);
      if (m.error) reject(new Error(m.error.message));
      else resolve(m.result);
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
  return { send, errors, logged };
}

try {
  const { send, errors, logged } = await connect();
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
  const shot = async (name) => {
    const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 82 });
    writeFileSync(join(SHOTS, `${name}.jpg`), Buffer.from(data, 'base64'));
    return data.length;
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
  /** Picks a file in a file field, as the browser's dialog would. */
  const chooseFile = async (selector, name, content) => {
    const file = join(process.cwd(), SHOTS, name);
    writeFileSync(file, content);
    const { result } = await send('Runtime.evaluate', { expression: `document.querySelector(${JSON.stringify(selector)})` });
    await send('DOM.setFileInputFiles', { files: [file], objectId: result.objectId });
    await sleep(500);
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
  if (software) await send('Page.addScriptToEvaluateOnNewDocument', { source: 'delete Navigator.prototype.gpu;' });
  if (lowend) {
    await send('Page.addScriptToEvaluateOnNewDocument', { source: 'delete Navigator.prototype.gpu;' });
    await send('Emulation.setCPUThrottlingRate', { rate: 4 });
  }
  await send('Page.navigate', { url: `http://localhost:${PORT}/${cpu ? '?trainer=cpu' : perf ? '?direct=1' : ''}` });

  if (perf) {
    await until('window.__game?.renderedFrames > 200', 60, 'the world loads');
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
    for (const style of ['storybook', 'comic', 'sketch', 'pixel', 'synapse']) {
      await evaluate(`(async () => { __game.world.setArtStyle('${style}'); await new Promise((r) => setTimeout(r, 1300)); })()`);
      if ((await shot(`style-${style}`)) < 60_000) blank.push(style); // an empty frame compresses to almost nothing
    }
    check('every art style draws a picture', blank.length === 0, blank.join(', '));
    check('every art style renders without GPU errors', (await evaluate('__game.world.webgpuDiagnostics.uncapturedErrors.length')) === 0, await evaluate('__game.world.webgpuDiagnostics.uncapturedErrors[0]?.slice(0, 600) ?? ""'));
    await evaluate(`__game.world.setArtStyle('diorama')`);
    await evaluate(`document.getElementById('app-ui-container').style.display = ''`);
    for (const tier of (process.env.TIERS ?? 'ultra-low,low,medium,high').split(',')) {
      const r = await evaluate(`(async () => {
        const g = __game, out = [];
        g.adaptiveQuality.setMode('${tier}');
        if ('${tier}' === 'auto') await new Promise((r) => setTimeout(r, 25000)); // let it settle
        g.world.environment.timeOfDay.isPaused = true;
        for (const [x, z, h] of [[0, 10, 9], [-400, -350, 12], [420, -380, 17], [-168, -108, 1]]) {
          g.player.position.set(x, g.world.terrain.getHeight(x, z), z);
          g.world.environment.timeOfDay.setTime(h);
          await new Promise((r) => setTimeout(r, 1500));
          const done = () => g.world.renderer.backend.device?.queue.onSubmittedWorkDone(); // count drawn frames, not queued ones
          await done();
          const f = g.renderedFrames, t = performance.now();
          await new Promise((r) => setTimeout(r, 1200));
          const drawn = g.renderedFrames - f;
          await done();
          const s = g.world.getFullStats();
          out.push({ fps: drawn / ((performance.now() - t) / 1000), dc: s.drawCalls, tris: s.totalTriangles });
        }
        return out;
      })()`);
      check(`${tier} keeps rendering`, r.every((v) => v.fps > 5));
      const range = (k, d = 0) => `${Math.min(...r.map((v) => v[k])).toFixed(d)}-${Math.max(...r.map((v) => v[k])).toFixed(d)}`;
      if (tier === 'auto') console.log(`automatic settled at ${await evaluate('__game.adaptiveQuality.getState().currentTier + ", " + __game.adaptiveQuality.getState().lastReason')}`);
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
  await sleep(500);
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } catch { /* Chrome may still hold a lock */ }
}
console.log(failures === 0 ? '\nAll good.' : `\n${failures} failed.`);
process.exit(failures === 0 ? 0 : 1);
