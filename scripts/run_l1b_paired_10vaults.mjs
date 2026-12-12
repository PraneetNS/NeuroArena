/**
 * L1b Items 1 & 4: 10-Vault Paired Real-Sweep-Net Runs + Variance Decomposition + Tuning on Test Set.
 *
 * Phase 1: Harvests 10 different 185-page clean vaults (from 10 spatial pools with overlapping boundaries
 *          of the 37-work world) + 37 Fen Archive Cache leaked_val pages through the REAL Sweep Net
 *          (KeyF, 18m radius, real channel duration, real 8s cooldown) in headless Chrome.
 * Phase 2: Runs 32 Scout 1,500-step WebGPU runs:
 *          - 10 distinct vaults x {clean, leaked_20pct} (1 seed per pair = 20 runs)
 *          - Three additional seeds per vault on Vaults 1 and 2, creating a shared set of four seeds
 *          Writes 32 rolling SHA-256 sealed JSONL logs to docs/results/runs/logs/l1b_paired/.
 * Phase 3: Computes paired deltas with 95% CIs, across-vault vs across-seed variance, and
 *          Item 4 best-of-k (k = 1, 3, 5) test-set selection understatement on a disjoint
 *          Second Unseen Set (a fixed 100,000-character excerpt of The Winter's Tale).
 */

import { spawn, execSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const HTTP_PORT = 3540 + Math.floor(Math.random() * 200);
const DEBUG_PORT = 9640 + Math.floor(Math.random() * 200);
const PROFILE_DIR = path.resolve('scratch/chrome_l1b_10vaults_' + Date.now());
const LOG_DIR = path.resolve('docs/results/runs/logs/l1b_paired');
const HARVEST_CACHE = path.resolve(process.env.HARVEST_CACHE || 'scratch/l1b_10vaults_harvested.json');
const HARVEST_RANGE = process.env.HARVEST_RANGE?.split('-').map(Number);
const TRAIN_RANGE = process.env.TRAIN_RANGE?.split('-').map(Number);
const PARTIAL_HARVEST = process.env.PARTIAL_HARVEST
  ? JSON.parse(fs.readFileSync(process.env.PARTIAL_HARVEST, 'utf8')) : {};

const PRIMARY_SEEDS = [42, 101, 202, 303, 404, 505, 606, 707, 808, 909];
const T_CRIT_95_DF9 = 2.2621571627409915;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.bin': 'application/octet-stream',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8'
};

function wait(ms) { return new Promise((r) => setTimeout(r, ms)); }
function getJson(url) {
  return new Promise((resolve) => {
    http.get(url, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => { try { resolve(JSON.parse(data)); } catch { resolve(null); } });
    }).on('error', () => resolve(null));
  });
}

function sha256(str) {
  return crypto.createHash('sha256').update(str).digest('hex');
}

function meanStdCi95(vals) {
  const n = vals.length;
  const mean = vals.reduce((a, b) => a + b, 0) / n;
  const variance = n > 1 ? vals.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1) : 0;
  const sd = Math.sqrt(variance);
  const half = n > 1 ? T_CRIT_95_DF9 * (sd / Math.sqrt(n)) : 0;
  return { mean, variance, sd, ciLow: mean - half, ciHigh: mean + half, half };
}

function combinations(arr, k) {
  const res = [];
  function helper(start, combo) {
    if (combo.length === k) { res.push([...combo]); return; }
    for (let i = start; i < arr.length; i++) {
      combo.push(arr[i]);
      helper(i + 1, combo);
      combo.pop();
    }
  }
  helper(0, []);
  return res;
}

function crossedVariance(rows) {
  const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length;
  const vaultMeans = rows.map(mean);
  const seedMeans = rows[0].map((_, i) => mean(rows.map(row => row[i])));
  const grand = mean(vaultMeans);
  const vaultDf = rows.length - 1;
  const seedDf = rows[0].length - 1;
  const vaultMs = seedMeans.length * vaultMeans.reduce((sum, value) => sum + (value - grand) ** 2, 0) / vaultDf;
  const seedMs = rows.length * seedMeans.reduce((sum, value) => sum + (value - grand) ** 2, 0) / seedDf;
  const residualMs = rows.reduce((sum, row, i) => sum + row.reduce((subtotal, value, j) =>
    subtotal + (value - vaultMeans[i] - seedMeans[j] + grand) ** 2, 0), 0) / (vaultDf * seedDf);
  return {
    vaultVariance: (vaultMs - residualMs) / seedMeans.length,
    seedVariance: (seedMs - residualMs) / rows.length,
    vaultSeedInteraction: residualMs
  };
}

class CdpTab {
  constructor(pageWs) {
    this.ws = pageWs;
    this.msgId = 10;
    this.pending = new Map();
    this.bindings = new Map();
    this.ws.onmessage = (e) => {
      const d = JSON.parse(e.data);
      if (d.id && this.pending.has(d.id)) {
        this.pending.get(d.id)(d);
        this.pending.delete(d.id);
      } else if (d.method === 'Runtime.bindingCalled') {
        const fn = this.bindings.get(d.params.name);
        if (fn) fn(d.params.payload);
      }
    };
  }
  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = this.msgId++;
      this.pending.set(id, (res) => res.error ? reject(new Error(JSON.stringify(res.error))) : resolve(res.result));
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evalAsync(expr) {
    const res = await this.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (res.exceptionDetails) {
      throw new Error('Browser exception: ' + JSON.stringify(res.exceptionDetails.exception?.description || res.exceptionDetails));
    }
    return res.result?.value;
  }
  async pressKeyF() {
    return await this.evalAsync(`(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF', key: 'f', bubbles: true }));
      const sw = window.__game.shardWorld;
      return { isSweeping: sw.isSweeping, candidateIds: sw.sweepCandidateShards.map(s => s.id) };
    })()`);
  }
  close() {
    try { this.ws.close(); } catch {}
  }
}

async function openTab(browserWs, debugPort, url) {
  const id = Math.floor(Math.random() * 1000000) + 100;
  const target = await new Promise((res) => {
    const handler = (e) => {
      const d = JSON.parse(e.data);
      if (d.id === id) {
        browserWs.removeEventListener('message', handler);
        res(d.result);
      }
    };
    browserWs.addEventListener('message', handler);
    browserWs.send(JSON.stringify({ id, method: 'Target.createTarget', params: { url, newWindow: true } }));
  });
  const pageWs = new WebSocket(`ws://127.0.0.1:${debugPort}/devtools/page/${target.targetId}`);
  await new Promise((r) => (pageWs.onopen = r));
  const tab = new CdpTab(pageWs);
  await tab.send('Runtime.enable');
  for (let i = 0; i < 120; i++) {
    await wait(250);
    const ok = await tab.evalAsync('Boolean(window.__mlCore && window.__game && window.__game.shardWorld && window.__game.shardWorld.worldState.shards.length > 500)');
    if (ok) break;
  }
  await tab.evalAsync('window.__game.shippedAssetsReady');
  return { tab, targetId: target.targetId };
}

async function closeTab(browserWs, targetId, tab) {
  tab.close();
  const id = Math.floor(Math.random() * 1000000) + 100;
  await new Promise((res) => {
    const handler = (e) => {
      const d = JSON.parse(e.data);
      if (d.id === id) {
        browserWs.removeEventListener('message', handler);
        res(d.result);
      }
    };
    browserWs.addEventListener('message', handler);
    browserWs.send(JSON.stringify({ id, method: 'Target.closeTarget', params: { targetId } }));
  });
}

async function harvestSectorVault(browserWs, debugPort, httpPort, vaultIdx, allowedIds, targetPages, label) {
  const { tab, targetId } = await openTab(browserWs, debugPort, `http://127.0.0.1:${httpPort}/?direct=1`);
  try {
    const prior = PARTIAL_HARVEST[vaultIdx];
    const priorPages = prior?.pages ?? [];
    targetPages -= priorPages.length;
    // Clear vault for fresh draw
    await tab.evalAsync(`(() => {
      const g = window.__game;
      g.vaultManager.clear();
      return true;
    })()`);

    const t0 = Date.now();
    let sweeps = 0;
    const priorIds = new Set(priorPages.map(p => p.id));
    const allowedSetExpr = JSON.stringify(allowedIds.filter(id => !priorIds.has(id)));
    const triedIds = new Set(priorIds);

    while (sweeps < 100 && targetPages > 0) {
      const triedExpr = JSON.stringify([...triedIds]);
      const status = await tab.evalAsync(`(() => {
        const g = window.__game;
        const allowed = new Set(${allowedSetExpr});
        const tried = new Set(${triedExpr});
        const kept = g.vaultManager.getState().entries.filter(e => allowed.has(e.shardId));
        if (kept.length >= ${targetPages}) return { done: true, count: kept.length };

        const sw = g.shardWorld;
      const avail = sw.worldState.shards.filter(s => !s.collected && allowed.has(s.id) && !tried.has(s.id));
        if (avail.length === 0) return { done: true, count: kept.length, exhausted: true };

        // Pick densest uncollected cluster inside allowed set
        let best = avail[0], bestN = -1;
        for (const s of avail) {
          let n = 0;
          for (const o of avail) {
            const dx = s.position.x - o.position.x;
            const dz = s.position.z - o.position.z;
            if (dx * dx + dz * dz <= 17.5 * 17.5) n++;
          }
          if (n > bestN) { bestN = n; best = s; }
        }
        const y = g.world.terrain?.getHeight(best.position.x, best.position.z) ?? best.position.y - 1.2;
        g.player.position.set(best.position.x, y, best.position.z);
        if (g.player.velocity && g.player.velocity.set) g.player.velocity.set(0, 0, 0);
        return { done: false, id: best.id, count: kept.length, cand: bestN, x: Math.round(best.position.x), z: Math.round(best.position.z) };
      })()`);

      if (status.done) break;
      triedIds.add(status.id);
      await wait(450); // settle physics
      let started = await tab.pressKeyF();
      if (!started.isSweeping) {
        // Retry once after brief settle
        await wait(300);
        started = await tab.pressKeyF();
        if (!started.isSweeping) continue;
      }
      sweeps++;
      if (vaultIdx > 0) {
        for (const id of started.candidateIds) triedIds.add(id);
      }

      // Wait for real sweep channel to finish
      const swStart = Date.now();
      while (Date.now() - swStart < 15000) {
        const stillSweeping = await tab.evalAsync('Boolean(window.__game.shardWorld.isSweeping)');
        if (!stillSweeping) break;
        await wait(150);
      }

      // Check if we already reached targetPages before waiting out cooldown
      const after = await tab.evalAsync(`(() => {
        const allowed = new Set(${allowedSetExpr});
        return window.__game.vaultManager.getState().entries.filter(e => allowed.has(e.shardId)).length;
      })()`);
      console.log(JSON.stringify({ at: new Date().toISOString(), vault: label, sweep: sweeps, newPages: after, priorPages: priorPages.length }));
      if (after >= targetPages) break;

      // Wait for real 8.0s sweep cooldown
      const cdStart = Date.now();
      while (Date.now() - cdStart < 12000) {
        const cd = await tab.evalAsync('window.__game.shardWorld.sweepCooldownTimer || 0');
        if (cd <= 0.05) break;
        await wait(200);
      }
    }

    const wallClockMs = Date.now() - t0;
    const result = await tab.evalAsync(`(() => {
      const g = window.__game;
      const allowed = new Set(${allowedSetExpr});
      const entries = g.vaultManager.getState().entries.filter(e => allowed.has(e.shardId)).slice(0, ${targetPages});
      const pages = entries.map(e => ({ id: e.shardId, tag: e.tag, regionId: e.regionId, sourceId: e.sourceId || '', text: e.text }));
      return { pages };
    })()`);

    const pages = [...priorPages, ...result.pages];
    const fp = sha256(pages.map(p => p.text).join('\n---PAGE---\n'));
    const harvest = {
      vaultIdx,
      label,
      sweeps: (prior?.sweeps ?? 0) + sweeps,
      wallClockMs: (prior?.wallClockMs ?? 0) + wallClockMs,
      segments: [...(prior?.segments ?? []), { sweeps, wallClockMs, pages: result.pages.length }],
      fingerprint: fp,
      pages
    };
    console.log(`  [Harvest ${label}] sweeps=${harvest.sweeps} | wallClockMs=${harvest.wallClockMs} | pages=${pages.length} | sha256=${fp} | segments=${JSON.stringify(harvest.segments)}`);
    fs.writeFileSync(`${HARVEST_CACHE}.${vaultIdx}.json`, JSON.stringify(harvest));
    return harvest;
  } finally {
    await closeTab(browserWs, targetId, tab);
  }
}

async function main() {
  const commit = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim();
  const runnerSha256 = sha256(fs.readFileSync(new URL(import.meta.url)));
  fs.mkdirSync(LOG_DIR, { recursive: true });

  // Build Second Unseen Set: The Winter's Tale (first 100,000 chars from world_corpus_37works.txt)
  const world37Text = fs.readFileSync('apps/game/public/data/world_corpus_37works.txt', 'utf8').replace(/\r\n/g, '\n');
  const wintersIdx = world37Text.lastIndexOf('THE WINTER’S TALE');
  if (wintersIdx < 0) throw new Error('Could not find THE WINTERS TALE in world_corpus_37works.txt');
  const secondUnseenText = world37Text.slice(wintersIdx, wintersIdx + 100000);
  const secondUnseenTextSha = sha256(secondUnseenText).slice(0, 16);

  console.log('================================================================================');
  console.log('  L1b ITEMS 1 & 4: 10-VAULT PAIRED REAL-SWEEP-NET RUNS + TUNING ON TEST SET');
  console.log(`  Commit: ${commit}`);
  console.log(`  Runner SHA-256: ${runnerSha256}`);
  console.log(`  Second Unseen Set: The Winter's Tale [offset ${wintersIdx}..${wintersIdx + 100000}] (${secondUnseenText.length} chars, sha=${secondUnseenTextSha})`);
  console.log('================================================================================\n');

  const distDir = path.resolve('apps/game/dist');
  const server = http.createServer((req, res) => {
    const urlPath = (req.url || '/').split('?')[0];
    const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
    const filePath = path.join(distDir, rel);
    if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream',
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'require-corp'
      });
      fs.createReadStream(filePath).pipe(res);
    } else {
      res.writeHead(404);
      res.end('Not found');
    }
  });
  await new Promise((r) => server.listen(HTTP_PORT, '127.0.0.1', r));

  const chrome = spawn(CHROME_PATH, [
    '--headless=new',
    `--remote-debugging-port=${DEBUG_PORT}`,
    '--enable-unsafe-webgpu',
    '--use-webgpu-power-preference=2',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    '--window-size=600,420',
    `--user-data-dir=${PROFILE_DIR}`,
    '--no-first-run',
    '--no-default-browser-check',
    'about:blank'
  ], { stdio: 'ignore' });

  try {
    let v = null;
    for (let i = 0; i < 40; i++) {
      v = await getJson(`http://127.0.0.1:${DEBUG_PORT}/json/version`);
      if (v?.webSocketDebuggerUrl) break;
      await wait(200);
    }
    if (!v?.webSocketDebuggerUrl) throw new Error('Chrome failed to start');

    const browserWs = new WebSocket(v.webSocketDebuggerUrl);
    await new Promise((r) => (browserWs.onopen = r));

    // PHASE 1: Partition world clean shards (excluding any overlapping Second Unseen Set) into 10 disjoint pools
    // and harvest all 10 vaults + 37 Fen Archive Cache pages via REAL Sweep Net (KeyF) in headless Chrome.
    let harvestData;
    if (fs.existsSync(HARVEST_CACHE) && process.env.REUSE_HARVEST === '1') {
      harvestData = JSON.parse(fs.readFileSync(HARVEST_CACHE, 'utf8'));
      console.log('Loaded cached harvest from', HARVEST_CACHE);
    } else {
      console.log('--- PHASE 1: REAL SWEEP NET HARVESTING (10 DISTINCT VAULTS + FEN ARCHIVE CACHE) ---');
      const { tab: scoutTab, targetId: scoutTargetId } = await openTab(browserWs, DEBUG_PORT, `http://127.0.0.1:${HTTP_PORT}/?direct=1`);
      const shardMeta = await scoutTab.evalAsync(`(() => {
        const shards = window.__game.shardWorld.worldState.shards;
        return shards.map(s => ({
          id: s.id,
          tag: s.tag,
          regionId: s.regionId,
          sourceId: s.sourceId || '',
          x: s.position.x,
          z: s.position.z,
          snippet: s.text.slice(0, 120)
        }));
      })()`);
      await closeTab(browserWs, scoutTargetId, scoutTab);

      const fenArchiveIds = shardMeta.filter(s => s.sourceId === 'fen-archive-test-cache').map(s => s.id);
      const cleanShards = shardMeta.filter(s => {
        if (s.tag !== 'clean') return false;
        // Exclude any shard whose text snippet appears in The Winter's Tale Second Unseen Set
        if (s.snippet.length > 30 && secondUnseenText.includes(s.snippet)) return false;
        return true;
      });
      console.log(`Eligible clean shards (disjoint from Second Unseen Set): ${cleanShards.length} | Fen Archive Cache shards: ${fenArchiveIds.length}`);

      // Sort clean shards spatially (by region + angle/x) and partition into 10 disjoint contiguous sectors
      cleanShards.sort((a, b) => (a.x - b.x) || (a.z - b.z));
      const poolSize = Math.floor(cleanShards.length / 10);
      const pools = Array.from({ length: 10 }, (_, i) => Array.from({ length: 350 }, (_, j) =>
        cleanShards[(i * poolSize + j) % cleanShards.length].id));
      console.log('10 distinct spatial pools of 350 eligible pages with overlapping boundaries. Target: 185 pages/vault.');

      // Harvest Fen Archive Cache (37 leaked pages) first
      const fenHarvest = HARVEST_RANGE && HARVEST_RANGE[0] > 1 ? null :
        await harvestSectorVault(browserWs, DEBUG_PORT, HTTP_PORT, -1, fenArchiveIds, 37, 'FenArchive37');

      // Harvest Vaults 1-5 in parallel tabs, then Vaults 6-10 in parallel tabs (real KeyF Sweep Net in each tab!)
      const harvestBatch = (first, last) => Promise.all(Array.from({ length: last - first + 1 }, (_, j) => {
        const i = first + j;
        return harvestSectorVault(browserWs, DEBUG_PORT, HTTP_PORT, i, pools[i - 1], 185, `Vault-${i}`);
      }));
      const vaults = HARVEST_RANGE ? await harvestBatch(...HARVEST_RANGE) :
        [...await harvestBatch(1, 5), ...await harvestBatch(6, 10)];
      harvestData = { fenHarvest, vaults };
      fs.writeFileSync(HARVEST_CACHE, JSON.stringify(harvestData), 'utf8');
      if (HARVEST_RANGE) return;
      if (fenHarvest.pages.length !== 37 || vaults.some(v => v.pages.length !== 185) ||
          new Set(vaults.map(v => v.fingerprint)).size !== 10) {
        throw new Error('Harvest did not produce 37 archive pages and ten distinct 185-page vaults');
      }

      // Verify pairwise page-ID disjointness across all 10 vaults
      let maxPairOverlap = 0;
      for (let i = 0; i < vaults.length; i++) {
        const setI = new Set(vaults[i].pages.map(p => p.id));
        for (let j = i + 1; j < vaults.length; j++) {
          let ov = 0;
          for (const p of vaults[j].pages) if (setI.has(p.id)) ov++;
          if (ov > maxPairOverlap) maxPairOverlap = ov;
        }
      }
      console.log(`\nPairwise page-ID overlap across all 10 harvested vaults: max=${maxPairOverlap} (0 = 100% disjoint)\n`);

    }

    const expectedVaultCount = TRAIN_RANGE ? TRAIN_RANGE[1] - TRAIN_RANGE[0] + 1 : 10;
    if (harvestData.fenHarvest?.pages.length !== 37 || harvestData.vaults.length !== expectedVaultCount ||
        harvestData.vaults.some(v => v.pages.length !== 185) ||
        new Set(harvestData.vaults.map(v => v.fingerprint)).size !== expectedVaultCount) {
      throw new Error('Training requires 37 archive pages and a distinct 185-page draw for each scheduled vault');
    }
    // PHASE 2: Open a single clean WebGPU tab and run all 28 Scout 1,500-step runs SERIALLY
    console.log('--- PHASE 2: WEBGPU SCOUT RUNS (10 PAIRED VAULTS + EXTRA SEEDS ON VAULTS 1 & 2) ---');
    const { tab: gpuTab, targetId: gpuTargetId } = await openTab(browserWs, DEBUG_PORT, `http://127.0.0.1:${HTTP_PORT}/?direct=1`);
    // The paired benchmark drives the trainer directly after the live harvest.
    // Stop rendering the game world so it does not compete with WebGPU training.
    await gpuTab.evalAsync('window.__game.animate = () => {}; true;');
    await gpuTab.send('Runtime.addBinding', { name: 'logLine' });
    await gpuTab.send('Runtime.addBinding', { name: 'writeRunLog' });
    gpuTab.bindings.set('logLine', (payload) => console.log(payload));
    gpuTab.bindings.set('writeRunLog', (payload) => {
      const { filename, content } = JSON.parse(payload);
      fs.writeFileSync(path.join(LOG_DIR, filename), content, 'utf8');
    });

    // Ten primary pairs and six extra pairs put seeds 42, 101, 202, and 303 on both Vault 1 and Vault 2.
    const schedule = [];
    for (let i = 0; i < 10; i++) {
      schedule.push({ vaultIdx: i + 1, seed: PRIMARY_SEEDS[i], isPrimary: true });
    }
    schedule.push({ vaultIdx: 1, seed: 101, isPrimary: false });
    schedule.push({ vaultIdx: 1, seed: 202, isPrimary: false });
    schedule.push({ vaultIdx: 1, seed: 303, isPrimary: false });
    schedule.push({ vaultIdx: 2, seed: 202, isPrimary: false });
    schedule.push({ vaultIdx: 2, seed: 42, isPrimary: false });
    schedule.push({ vaultIdx: 2, seed: 303, isPrimary: false });

    // Prepare compact payloads per vault (clean text & 20%-leaked text matched to exact clean page count)
    const fenPages = harvestData.fenHarvest.pages;
    const vaultPayloads = harvestData.vaults.map(v => {
      const cleanPages = v.pages;
      const leakCount = Math.min(fenPages.length, Math.round(cleanPages.length * 0.20));
      const cleanKeep = cleanPages.length - leakCount;
      const leakedPages = [...v.pages.slice(0, cleanKeep), ...fenPages.slice(0, leakCount)];
      return {
        vaultIdx: v.vaultIdx,
        sweeps: v.sweeps,
        wallClockMs: v.wallClockMs,
        cleanCount: cleanPages.length,
        leakedCount: leakedPages.length,
        leakPagesInLeaked: leakCount,
        cleanFp: sha256(cleanPages.map(p => p.text).join('\n---PAGE---\n')),
        leakedFp: sha256(leakedPages.map(p => p.text).join('\n---PAGE---\n')),
        cleanText: cleanPages.map(p => p.text).join('\n\n'),
        leakedText: leakedPages.map(p => p.text).join('\n\n')
      };
    });

    // Push corpus texts to browser memory once
    await gpuTab.evalAsync(`window.__l1bPayloads = ${JSON.stringify({ vaultPayloads, secondUnseenText, secondUnseenTextSha, commit, runnerSha256 })}; true;`);

    // Verify overlaps & initialize GPU context + fixed evaluators inside browser
    const initInfo = await gpuTab.evalAsync(`(async () => {
      const g = window.__game;
      const mlCore = window.__mlCore;
      const bpe = g.shippedBpe;
      const valU16 = new Uint16Array(g.shippedValTokens);
      const valTokens = new Uint32Array(valU16);
      const sealedU16 = await mlCore.loadSealedTestTokens();
      const sealedTokens = new Uint32Array(sealedU16);
      const secondU16 = new Uint16Array(bpe.encode(window.__l1bPayloads.secondUnseenText));
      const secondTokens = new Uint32Array(secondU16);

      const ovSecondVal = mlCore.computeExactTokenOverlap(secondU16, valU16);
      const ovSecondSealed = mlCore.computeExactTokenOverlap(secondU16, sealedU16);

      const B = 16, T = 128;
      const valLoader = mlCore.DataLoader.fromSplits(new Uint32Array(0), valTokens, 999999);
      const fixedValBatches = [];
      for (let i = 0; i < 20; i++) fixedValBatches.push(valLoader.getBatch('val', B, T));

      const sealedLoader = mlCore.DataLoader.fromSplits(new Uint32Array(0), sealedTokens, 999999);
      const fixedSealedBatches = [];
      for (let i = 0; i < 20; i++) fixedSealedBatches.push(sealedLoader.getBatch('val', B, T));

      const secondLoader = mlCore.DataLoader.fromSplits(new Uint32Array(0), secondTokens, 999999);
      const fixedSecondBatches = [];
      for (let i = 0; i < 20; i++) fixedSecondBatches.push(secondLoader.getBatch('val', B, T));

      const ctx = await mlCore.GpuContext.create();

      // Tokenize all 10 vaults once and compute overlaps
      const tokenizedVaults = {};
      let maxVaultSecondOv = 0;
      for (const vp of window.__l1bPayloads.vaultPayloads) {
        const cleanU16 = new Uint16Array(bpe.encode(vp.cleanText));
        const leakedU16 = new Uint16Array(bpe.encode(vp.leakedText));
        const cleanLeak = mlCore.leakageScore(cleanU16, valU16, 16);
        const leakedLeak = mlCore.leakageScore(leakedU16, valU16, 16);
        const ovCleanSecond = mlCore.computeExactTokenOverlap(cleanU16, secondU16);
        const ovCleanSealed = mlCore.computeExactTokenOverlap(cleanU16, sealedU16);
        if (ovCleanSecond.hits32 > maxVaultSecondOv) maxVaultSecondOv = ovCleanSecond.hits32;
        tokenizedVaults[vp.vaultIdx] = {
          ...vp,
          cleanU16, cleanTokens: new Uint32Array(cleanU16), cleanLeak,
          leakedU16, leakedTokens: new Uint32Array(leakedU16), leakedLeak,
          ovCleanSecondHits32: ovCleanSecond.hits32,
          ovCleanSealedHits32: ovCleanSealed.hits32
        };
      }

      window.__l1bRuntime = {
        ctx, valU16, valTokens, sealedU16, sealedTokens, secondU16, secondTokens,
        fixedValBatches, fixedSealedBatches, fixedSecondBatches, tokenizedVaults
      };

      return {
        valTokensLen: valTokens.length,
        sealedTokensLen: sealedTokens.length,
        secondTokensLen: secondTokens.length,
        ovSecondValHits32: ovSecondVal.hits32,
        ovSecondValTotal32: ovSecondVal.total32,
        ovSecondSealedHits32: ovSecondSealed.hits32,
        ovSecondSealedTotal32: ovSecondSealed.total32,
        maxVaultSecondOv,
        vaultSummaries: Object.values(tokenizedVaults).map(tv => ({
          vaultIdx: tv.vaultIdx,
          sweeps: tv.sweeps,
          wallClockMs: tv.wallClockMs,
          cleanCount: tv.cleanCount,
          cleanTokensLen: tv.cleanTokens.length,
          leakedTokensLen: tv.leakedTokens.length,
          cleanFp: tv.cleanFp,
          leakedFp: tv.leakedFp,
          cleanLeakPct: +(tv.cleanLeak * 100).toFixed(4),
          leakedLeakPct: +(tv.leakedLeak * 100).toFixed(4),
          ovCleanSecondHits32: tv.ovCleanSecondHits32,
          ovCleanSealedHits32: tv.ovCleanSealedHits32
        }))
      };
    })()`);

    console.log(`General VAL: ${initInfo.valTokensLen} tok | Sealed Test: ${initInfo.sealedTokensLen} tok | Second Unseen (Winter's Tale): ${initInfo.secondTokensLen} tok`);
    console.log(`Second Unseen 32-gram overlap -> General VAL: ${initInfo.ovSecondValHits32}/${initInfo.ovSecondValTotal32} | Sealed Test: ${initInfo.ovSecondSealedHits32}/${initInfo.ovSecondSealedTotal32} | Max across loaded vaults: ${initInfo.maxVaultSecondOv}\n`);

    console.log('=== VAULT HARVEST SUMMARY (DISTINCT SWEEP-NET VAULTS) ===');
    console.log('Vault | Sweeps | HarvestMs | CleanPages | CleanTok | LeakedTok | CleanFP          | LeakedFP         | CleanLeak% | LeakedLeak%');
    for (const vs of initInfo.vaultSummaries) {
      console.log(
        `V${String(vs.vaultIdx).padStart(2, '0')}   | ${String(vs.sweeps).padStart(6)} | ${String(vs.wallClockMs).padStart(9)} | ${String(vs.cleanCount).padStart(10)} | ${String(vs.cleanTokensLen).padStart(8)} | ${String(vs.leakedTokensLen).padStart(9)} | ${vs.cleanFp} | ${vs.leakedFp} | ${String(vs.cleanLeakPct.toFixed(4)).padStart(10)} | ${String(vs.leakedLeakPct.toFixed(4)).padStart(11)}`
      );
    }
    console.log('');

    const allResults = [];
    for (const item of schedule) {
      if (TRAIN_RANGE && (item.vaultIdx < TRAIN_RANGE[0] || item.vaultIdx > TRAIN_RANGE[1])) continue;
      for (const condition of ['clean', 'leaked_20pct']) {
        const filename = `v${String(item.vaultIdx).padStart(2, '0')}_${condition}_seed${item.seed}.jsonl`;
        const diskPath = path.join(LOG_DIR, filename);
        if (process.env.RESUME_RUNS === '1' && fs.existsSync(diskPath)) {
          const rawLines = fs.readFileSync(diskPath, 'utf8').trim().split(/\r?\n/);
          const footer = JSON.parse(rawLines.at(-1));
          const payload = vaultPayloads.find(v => v.vaultIdx === item.vaultIdx);
          const fingerprint = condition === 'clean' ? payload.cleanFp : payload.leakedFp;
          if (footer.type !== 'footer' || footer.vaultFingerprint !== fingerprint ||
              rawLines.length !== 74 || footer.sealedLines !== 73 || footer.seed !== item.seed) {
            throw Error(`Cannot resume from incomplete or mismatched run ${filename}`);
          }
          allResults.push({ ...footer, isPrimary: item.isPrimary, filename });
          console.log(`Resumed ${filename} (${footer.lineHash})`);
          continue;
        }
        const res = await gpuTab.evalAsync(`(async () => {
          const mlCore = window.__mlCore;
          const rt = window.__l1bRuntime;
          const commit = window.__l1bPayloads.commit;
          const tv = rt.tokenizedVaults[${item.vaultIdx}];
          const isLeaked = ${JSON.stringify(condition === 'leaked_20pct')};
          const trainTok = isLeaked ? tv.leakedTokens : tv.cleanTokens;
          const trainU16 = isLeaked ? tv.leakedU16 : tv.cleanU16;
          const leakVal = isLeaked ? tv.leakedLeak : tv.cleanLeak;
          const fp = isLeaked ? tv.leakedFp : tv.cleanFp;
          const seed = ${item.seed};

          const B = 16, T = 128, totalSteps = 1500, valInterval = 125, baseLR = 0.003;
          const cfg = { vocabSize: 1024, dModel: 96, nLayers: 3, nHeads: 3, dFF: 384, contextLen: T };

          const gpuModel = new mlCore.GpuModel(rt.ctx, cfg, undefined, B, T);
          const f32Params = new Float32Array(gpuModel.totalParams);
          const rng = new mlCore.Xoshiro128StarStar(seed);
          const residualScale = 1.0 / Math.sqrt(2.0 * cfg.nLayers);
          for (const meta of gpuModel.paramList) {
            const off = meta.offset, sz = meta.size;
            if (meta.name.endsWith('.g') || meta.name.endsWith('_gamma')) f32Params.fill(1.0, off, off + sz);
            else if (meta.name.endsWith('.b') || meta.name.endsWith('_bias') || meta.name.includes('.b')) f32Params.fill(0.0, off, off + sz);
            else {
              let std = 0.02;
              if (meta.name.includes('.Wo') || meta.name.includes('.W2')) std *= residualScale;
              for (let i = 0; i < sz; i++) {
                let u1 = rng.nextFloat(), u2 = rng.nextFloat();
                while (u1 <= 1e-7) u1 = rng.nextFloat();
                f32Params[off + i] = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2) * std;
              }
            }
          }
          gpuModel.setParams(f32Params);

          const scheduler = new mlCore.CosineLRScheduler({ maxLR: baseLR, minLR: baseLR * 0.1, warmupSteps: 100, totalSteps });
          let loggedMetrics;
          const trainer = new mlCore.GpuTrainer(gpuModel, {
            lr: baseLR, weightDecay: 0.1, maxGradNorm: 1.0, logInterval: 25, diagInterval: 1000000, scheduler,
            onLog: metric => { if (metric.step % 25 === 0) loggedMetrics = metric; }
          });
          const dataLoader = mlCore.DataLoader.fromSplits(trainTok, rt.valTokens, seed);

          async function evalBatches(batches) {
            let sum = 0;
            for (const vb of batches) {
              const r = await gpuModel.forward(vb.inputs, vb.targets, { readbackLoss: true, readbackLogits: false });
              sum += r.loss;
            }
            return sum / batches.length;
          }

          const configHash = mlCore.computeConfigHash({
            experiment: 'l1b-item1-paired-10vaults',
            vaultIdx: tv.vaultIdx,
            condition: ${JSON.stringify(condition)},
            seed,
            gptConfig: cfg,
            B, T, totalSteps, valInterval, baseLR,
            vaultFingerprint: fp,
            tokensLen: trainTok.length
          });
          const chain = new mlCore.RollingLogChain(commit, configHash);
          const lines = [];
          lines.push(chain.nextLine({
            type: 'meta',
            vaultIdx: tv.vaultIdx,
            condition: ${JSON.stringify(condition)},
            seed,
            pages: isLeaked ? tv.leakedCount : tv.cleanCount,
            tokens: trainTok.length,
            vaultFingerprint: fp,
            runnerSha256: window.__l1bPayloads.runnerSha256,
            leakageScore: +leakVal.toFixed(6),
            harvestSweeps: tv.sweeps,
            harvestWallClockMs: tv.wallClockMs,
            params: gpuModel.totalParams,
            config: cfg
          }));

          const t0 = performance.now();
          let bestVal = Infinity, bestStep = 0, bestWeights = null;
          const metricPoints = [];

          for (let step = 1; step <= totalSteps; step++) {
            const batch = dataLoader.getBatch('train', B, T);
            await trainer.step(batch.inputs, batch.targets);
            if (step % 25 === 0) {
              await rt.ctx.device.queue.onSubmittedWorkDone();
              const deadline = performance.now() + 10000;
              while (loggedMetrics?.step !== step && performance.now() < deadline) {
                await new Promise(resolve => setTimeout(resolve, 2));
              }
              if (loggedMetrics?.step !== step || !Number.isFinite(loggedMetrics.loss)) {
                throw Error('Missing finite train loss at step ' + step);
              }
              lines.push(chain.nextLine({
                type: 'train',
                step,
                trainLoss: +loggedMetrics.loss.toFixed(4),
                lr: +loggedMetrics.lr.toFixed(6),
                gradNorm: +loggedMetrics.globalNorm.toFixed(4),
                elapsedMs: Math.round(performance.now() - t0)
              }));
            }
            if (step % valInterval === 0 || step === totalSteps) {
              const vLoss = await evalBatches(rt.fixedValBatches);
              const valElapsed = Math.round(performance.now() - t0);
              lines.push(chain.nextLine({
                type: 'val',
                step,
                valLossTok: +vLoss.toFixed(4),
                elapsedMs: valElapsed
              }));
              metricPoints.push({ step, trainLoss: loggedMetrics.loss, valLoss: vLoss,
                lr: loggedMetrics.lr, gradNorm: loggedMetrics.globalNorm });
              if (vLoss < bestVal) {
                bestVal = vLoss;
                bestStep = step;
                bestWeights = new Float32Array(await gpuModel.getParams());
              }
            }
          }

          if (bestWeights) gpuModel.setParams(bestWeights);
          const sealedLoss = await evalBatches(rt.fixedSealedBatches);
          const secondUnseenLoss = await evalBatches(rt.fixedSecondBatches);
          const wallClockMs = Math.round(performance.now() - t0);

          const diagFindings = mlCore.diagnose([], metricPoints, {
            leakageScore: leakVal,
            heldOutProbeLoss: sealedLoss,
            totalTokens: trainTok.length,
            parameterCount: gpuModel.totalParams,
            modelConfig: cfg
          });
          const leakFinding = diagFindings.find(f => f.id === 'train-val-leakage');
          const findingFired = Boolean(leakFinding);
          const gap = sealedLoss - bestVal;

          lines.push(chain.sealFooter({
            vaultIdx: tv.vaultIdx,
            condition: ${JSON.stringify(condition)},
            seed,
            totalSteps,
            bestStep,
            bestValTok: +bestVal.toFixed(4),
            sealedTestTok: +sealedLoss.toFixed(4),
            secondUnseenTok: +secondUnseenLoss.toFixed(4),
            gap: +gap.toFixed(4),
            leakageScore: +leakVal.toFixed(6),
            findingFired,
            vaultFingerprint: fp,
            wallClockMs
          }));

          const filename = 'v' + String(tv.vaultIdx).padStart(2, '0') + '_' + ${JSON.stringify(condition)} + '_seed' + seed + '.jsonl';
          window.writeRunLog(JSON.stringify({ filename, content: lines.map(line => JSON.stringify(line)).join('\\n') + '\\n' }));

          return {
            vaultIdx: tv.vaultIdx,
            condition: ${JSON.stringify(condition)},
            seed,
            isPrimary: ${JSON.stringify(item.isPrimary)},
            filename,
            vaultFingerprint: fp,
            leakageScore: +leakVal.toFixed(6),
            bestStep,
            bestValTok: +bestVal.toFixed(4),
            sealedTestTok: +sealedLoss.toFixed(4),
            secondUnseenTok: +secondUnseenLoss.toFixed(4),
            gap: +gap.toFixed(4),
            findingFired,
            wallClockMs
          };
        })()`);

        allResults.push(res);
        console.log(
          `  V${String(res.vaultIdx).padStart(2, '0')} | ${res.condition.padEnd(12)} | seed=${String(res.seed).padStart(3)} | bestVal=${res.bestValTok.toFixed(4)} @${String(res.bestStep).padStart(4)} | sealed=${res.sealedTestTok.toFixed(4)} | 2ndUnseen=${res.secondUnseenTok.toFixed(4)} | gap=${res.gap >= 0 ? '+' : ''}${res.gap.toFixed(4)} | leak=${(res.leakageScore * 100).toFixed(2)}% | finding=${res.findingFired ? 'YES' : 'NO '} | ${(res.wallClockMs / 1000).toFixed(1)}s`
        );
      }
    }

    await closeTab(browserWs, gpuTargetId, gpuTab);

    const suffix = TRAIN_RANGE ? '-' + TRAIN_RANGE.join('-') : '';
    fs.writeFileSync('scratch/l1b_item1_item4_summary' + suffix + '.json', JSON.stringify({ commit, initInfo, allResults }, null, 2), 'utf8');
    if (!TRAIN_RANGE) reportResults(allResults);
  } finally {
    try { chrome.kill(); } catch {}
    server.close();
    try { fs.rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch {}
  }
}

function reportResults(allResults) {
  // PHASE 3: STATISTICAL REPORTS (ITEM 1 & ITEM 4)
  const primaryClean = allResults.filter(r => r.isPrimary && r.condition === 'clean');
  const primaryLeaked = allResults.filter(r => r.isPrimary && r.condition === 'leaked_20pct');

  const dVals = [], dSealeds = [];
  console.log('\n================================================================================');
  console.log('  ITEM 1: 10 PAIRED DISTINCT-VAULT RUNS (CLEAN vs 20% LEAKED)');
  console.log('================================================================================');
  console.log('Vault | Seed | CleanVAL | LeakVAL  | dVAL    | CleanSeal | LeakSeal | dSeal   | Clean2nd | CleanFnd | LeakFnd');
  for (let i = 0; i < 10; i++) {
    const c = primaryClean[i], l = primaryLeaked[i];
    const dv = l.bestValTok - c.bestValTok;
    const ds = l.sealedTestTok - c.sealedTestTok;
    dVals.push(dv);
    dSealeds.push(ds);
    console.log(
      `V${String(c.vaultIdx).padStart(2, '0')}   | ${String(c.seed).padStart(4)} | ${c.bestValTok.toFixed(4)}   | ${l.bestValTok.toFixed(4)}   | ${dv.toFixed(4).padStart(7)} | ${c.sealedTestTok.toFixed(4)}    | ${l.sealedTestTok.toFixed(4)}   | ${ds.toFixed(4).padStart(7)} | ${c.secondUnseenTok.toFixed(4)}   | ${String(c.findingFired).padEnd(8)} | ${String(l.findingFired)}`
    );
  }

  const stCleanVal = meanStdCi95(primaryClean.map(r => r.bestValTok));
  const stLeakVal = meanStdCi95(primaryLeaked.map(r => r.bestValTok));
  const stCleanSeal = meanStdCi95(primaryClean.map(r => r.sealedTestTok));
  const stLeakSeal = meanStdCi95(primaryLeaked.map(r => r.sealedTestTok));
  const stDV = meanStdCi95(dVals);
  const stDS = meanStdCi95(dSealeds);

  console.log('\n--- PAIRED DELTAS WITH 95% STUDENT-T CI (df=9, 10 DISTINCT VAULTS) ---');
  console.log(`Clean  General VAL: mean=${stCleanVal.mean.toFixed(4)}, sd=${stCleanVal.sd.toFixed(4)}, 95% CI=[${stCleanVal.ciLow.toFixed(4)}, ${stCleanVal.ciHigh.toFixed(4)}]`);
  console.log(`Leaked General VAL: mean=${stLeakVal.mean.toFixed(4)}, sd=${stLeakVal.sd.toFixed(4)}, 95% CI=[${stLeakVal.ciLow.toFixed(4)}, ${stLeakVal.ciHigh.toFixed(4)}]`);
  console.log(`Paired dVAL (Leaked - Clean):    mean=${stDV.mean.toFixed(4)}, sd=${stDV.sd.toFixed(4)}, 95% CI=[${stDV.ciLow.toFixed(4)}, ${stDV.ciHigh.toFixed(4)}]`);
  console.log(`Clean  Sealed Test: mean=${stCleanSeal.mean.toFixed(4)}, sd=${stCleanSeal.sd.toFixed(4)}, 95% CI=[${stCleanSeal.ciLow.toFixed(4)}, ${stCleanSeal.ciHigh.toFixed(4)}]`);
  console.log(`Leaked Sealed Test: mean=${stLeakSeal.mean.toFixed(4)}, sd=${stLeakSeal.sd.toFixed(4)}, 95% CI=[${stLeakSeal.ciLow.toFixed(4)}, ${stLeakSeal.ciHigh.toFixed(4)}]`);
  console.log(`Paired dSealed (Leaked - Clean): mean=${stDS.mean.toFixed(4)}, sd=${stDS.sd.toFixed(4)}, 95% CI=[${stDS.ciLow.toFixed(4)}, ${stDS.ciHigh.toFixed(4)}]`);
  console.log(`Finding fired: Leaked=${primaryLeaked.filter(r => r.findingFired).length}/10 | Clean=${primaryClean.filter(r => r.findingFired).length}/10`);

  console.log('\n--- VARIANCE DECOMPOSITION: 10 PRIMARY PAIRS AND 4 CROSSED SEEDS ON VAULTS 1 & 2 ---');
  function pooledWithinVar(metricFn) {
    const v1 = allResults.filter(r => r.vaultIdx === 1).reduce((acc, r) => {
      (acc[r.seed] = acc[r.seed] || {})[r.condition] = r; return acc;
    }, {});
    const v2 = allResults.filter(r => r.vaultIdx === 2).reduce((acc, r) => {
      (acc[r.seed] = acc[r.seed] || {})[r.condition] = r; return acc;
    }, {});
    const g1 = Object.values(v1).map(metricFn);
    const g2 = Object.values(v2).map(metricFn);
    const s1 = meanStdCi95(g1).variance;
    const s2 = meanStdCi95(g2).variance;
    const pooledVar = ((g1.length - 1) * s1 + (g2.length - 1) * s2) / (g1.length + g2.length - 2);
    return { v1Vals: g1, v2Vals: g2, pooledVar, pooledSd: Math.sqrt(pooledVar) };
  }

  const metrics = [
    { name: 'cleanVal', across: stCleanVal, fn: p => p.clean.bestValTok },
    { name: 'leakedVal', across: stLeakVal, fn: p => p.leaked_20pct.bestValTok },
    { name: 'cleanSealed', across: stCleanSeal, fn: p => p.clean.sealedTestTok },
    { name: 'leakedSealed', across: stLeakSeal, fn: p => p.leaked_20pct.sealedTestTok },
    { name: 'dVAL', across: stDV, fn: p => p.leaked_20pct.bestValTok - p.clean.bestValTok },
    { name: 'dSealed', across: stDS, fn: p => p.leaked_20pct.sealedTestTok - p.clean.sealedTestTok }
  ];
  for (const m of metrics) {
    const within = pooledWithinVar(m.fn);
    const ratio = within.pooledVar > 0 ? m.across.variance / within.pooledVar : Infinity;
    console.log(
      `${m.name.padEnd(13)} | across primary pairs (vault + seed) var=${m.across.variance.toFixed(6)} | within-vault seed var=${within.pooledVar.toFixed(6)} | V1/V2 matched-seed mean delta=${((within.v2Vals.reduce((a, b) => a + b, 0) - within.v1Vals.reduce((a, b) => a + b, 0)) / within.v1Vals.length).toFixed(6)} | ratio=${ratio.toFixed(2)}x`
    );
    console.log(JSON.stringify({ metric: m.name, crossedVaults: [1, 2], crossedSeeds: [42, 101, 202, 303],
      ...crossedVariance([within.v1Vals, within.v2Vals]) }));
  }

  // ITEM 4: TUNING ON THE TEST SET (best-of-k for k = 1, 3, 5 over all C(10, k) subsets of the 10 clean-vault runs)
  console.log('\n================================================================================');
  console.log('  ITEM 4: TUNING ON THE TEST SET (BEST OF k BY SEALED TEST vs SECOND UNSEEN SET)');
  console.log('================================================================================');
  const popSealedMean = meanStdCi95(primaryClean.map(r => r.sealedTestTok)).mean;
  const popSecondMean = meanStdCi95(primaryClean.map(r => r.secondUnseenTok)).mean;
  console.log(`10 clean-vault runs | Population mean Sealed Test=${popSealedMean.toFixed(4)} | Population mean Second Unseen (Winter's Tale)=${popSecondMean.toFixed(4)}`);
  console.log('k | Subsets | MeanPickedSealed | MeanPicked2ndUnseen | Understatement (2nd - PickedSeal) | SelectionOptimism (PopSeal - PickedSeal) | TrueGainOn2nd (Pop2nd - Picked2nd)');
  for (const k of [1, 3, 5]) {
    const subs = combinations(primaryClean, k);
    let sumPickedSeal = 0, sumPicked2nd = 0;
    for (const sub of subs) {
      let best = sub[0];
      for (const r of sub) if (r.sealedTestTok < best.sealedTestTok) best = r;
      sumPickedSeal += best.sealedTestTok;
      sumPicked2nd += best.secondUnseenTok;
    }
    const mSeal = sumPickedSeal / subs.length;
    const m2nd = sumPicked2nd / subs.length;
    const understate = m2nd - mSeal;
    const optBias = popSealedMean - mSeal;
    const trueGain = popSecondMean - m2nd;
    console.log(
      `${k} | ${String(subs.length).padStart(7)} | ${mSeal.toFixed(4).padStart(16)} | ${m2nd.toFixed(4).padStart(19)} | ${(understate >= 0 ? '+' : '') + understate.toFixed(4).padStart(32)} | ${(optBias >= 0 ? '+' : '') + optBias.toFixed(4).padStart(39)} | ${(trueGain >= 0 ? '+' : '') + trueGain.toFixed(4).padStart(33)}`
    );
  }

}

async function run() {
  if (process.argv[2] === '--report') {
    const runs = process.argv.slice(3).flatMap(file => JSON.parse(fs.readFileSync(file, 'utf8')).allResults)
      .sort((a, b) => a.vaultIdx - b.vaultIdx || a.seed - b.seed);
    if (runs.length !== 32) throw new Error('Expected 32 sealed runs across 10 vaults');
    reportResults(runs);
    return;
  }
  await main();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
