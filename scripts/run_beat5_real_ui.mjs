import { spawn } from 'node:child_process';
import http from 'http';
import path from 'path';
import fs from 'fs';

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const DEBUG_PORT = 9226;
const PROFILE_DIR = path.resolve('scratch/chrome_gpu_beat5_ui_' + Date.now());
const LN_1024 = Math.log(1024);

function wait(ms) { return new Promise(r => setTimeout(r, ms)); }

async function getJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => resolve(JSON.parse(data)));
    }).on('error', reject);
  });
}

async function runSingleRealUiRun(runNum) {
  const profile = `${PROFILE_DIR}_run${runNum}`;
  const port = DEBUG_PORT + runNum;
  const chromeProcess = spawn(CHROME_PATH, [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    '--enable-unsafe-webgpu',
    '--use-webgpu-power-preference=2',
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    'about:blank'
  ], { stdio: 'ignore' });

  try {
    let v = null;
    for (let i = 0; i < 40; i++) {
      try {
        v = await getJson(`http://127.0.0.1:${port}/json/version`);
        if (v?.webSocketDebuggerUrl) break;
      } catch {}
      await wait(200);
    }
    if (!v?.webSocketDebuggerUrl) throw new Error('Chrome failed to start');

    const ws = new WebSocket(v.webSocketDebuggerUrl);
    await new Promise(r => ws.onopen = r);

    const target = await new Promise(res => {
      ws.send(JSON.stringify({ id: 1, method: 'Target.createTarget', params: { url: 'http://localhost:3000/?direct=1' } }));
      ws.onmessage = (e) => {
        const d = JSON.parse(e.data);
        if (d.id === 1) res(d.result);
      };
    });

    const pageWs = new WebSocket(`ws://127.0.0.1:${port}/devtools/page/${target.targetId}`);
    await new Promise(r => pageWs.onopen = r);

    let msgId = 100;
    const pending = new Map();
    pageWs.onmessage = (e) => {
      const d = JSON.parse(e.data);
      if (d.id && pending.has(d.id)) {
        pending.get(d.id)(d);
        pending.delete(d.id);
      }
    };

    function send(method, params = {}) {
      return new Promise((resolve, reject) => {
        const curId = msgId++;
        pending.set(curId, (res) => {
          if (res.error) reject(new Error(JSON.stringify(res.error)));
          else resolve(res.result);
        });
        pageWs.send(JSON.stringify({ id: curId, method, params }));
      });
    }

    await send('Runtime.enable');
    await send('Page.enable');

    for (let i = 0; i < 60; i++) {
      await wait(250);
      const chk = await send('Runtime.evaluate', {
        expression: 'typeof window.vault !== "undefined" && typeof window.__game !== "undefined"',
        returnByValue: true
      });
      if (chk.result?.value === true) break;
    }

    await send('Runtime.evaluate', {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => { await window.__game.shippedAssetsReady; window.vault.clear(); window.__attemptedShardIds = new Set(); return true; })()`
    });

    console.log(`\n==================== RUN ${runNum}/3 ====================`);

    // 1. REAL SWEEP NET HARVEST (NO vault.harvest injection — real KeyF trigger, real channel time, real 8s cooldown)
    const harvestStartWall = performance.now();
    const sweepLog = [];
    let sweepNum = 0;
    let exactBpeTokens = 0;
    let keptPages = 0;
    let vaultFingerprint = '0000000000000000';

    while (exactBpeTokens < 170000 && sweepNum < 65) {
      // Position player at next uncollected dense 18m cluster in clean regions (different traversal order per run)
      const moveRes = await send('Runtime.evaluate', {
        returnByValue: true,
        expression: `(() => {
          const game = window.__game;
          const vault = window.vault;
          const sw = game.shardWorld;
          const attempted = window.__attemptedShardIds;
          const cleanRegions = ${runNum === 1 ? "['meadow_of_verse', 'the_fen']" : runNum === 2 ? "['the_fen', 'meadow_of_verse']" : "['meadow_of_verse', 'weathered_archive', 'the_fen']"};
          const pool = sw.worldState.shards.filter(s =>
            cleanRegions.includes(s.regionId) && !vault.hasShard(s.id) && !attempted.has(s.id)
          );
          if (pool.length === 0) return { done: true };

          // Different spatial/region bias per run so all 3 runs produce distinct vaults
          const runNum = ${runNum};
          const primaryRegion = cleanRegions[0];
          const primaryPool = pool.filter(s => s.regionId === primaryRegion);
          const regionPool = primaryPool.length >= 6 ? primaryPool : pool;
          const filtered = regionPool.filter(s => {
            if (runNum === 1) return s.position.x < -340;
            if (runNum === 2) return true;
            return s.position.z > -380;
          });
          const activePool = filtered.length >= 6 ? filtered : regionPool;

          let bestCenter = null;
          let bestCount = -1;
          for (const c of activePool) {
            let cnt = 0;
            for (const o of pool) {
              const dx = o.position.x - c.position.x;
              const dz = o.position.z - c.position.z;
              if (dx * dx + dz * dz <= 18.0 * 18.0) cnt++;
            }
            if (cnt > bestCount) { bestCount = cnt; bestCenter = c; }
          }
          if (!bestCenter) return { done: true };

          const y = game.world?.terrain ? game.world.terrain.getHeight(bestCenter.position.x, bestCenter.position.z) : bestCenter.position.y;
          game.player.position.set(bestCenter.position.x, y, bestCenter.position.z);
          if (game.player.velocity?.set) game.player.velocity.set(0, 0, 0);
          return { done: false, x: bestCenter.position.x, z: bestCenter.position.z, expectedCandidates: bestCount };
        })()`
      });
      if (moveRes.result?.value?.done) break;
      await wait(250);

      sweepNum++;
      const sweepWallT0 = performance.now();

      // Trigger real Sweep Net via KeyF keydown event
      const trigRes = await send('Runtime.evaluate', {
        returnByValue: true,
        expression: `(() => {
          const sw = window.__game.shardWorld;
          window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF', bubbles: true }));
          if (sw.isSweeping) {
            for (const s of sw.sweepCandidateShards) {
              window.__attemptedShardIds.add(s.id);
            }
          }
          return {
            isSweeping: sw.isSweeping,
            sweepDuration: sw.sweepDuration,
            sweepCooldownConfig: sw.SWEEP_COOLDOWN,
            candidates: sw.sweepCandidateShards.length
          };
        })()`
      });
      const trig = trigRes.result?.value;
      if (!trig?.isSweeping) {
        await wait(250);
        sweepNum--;
        continue;
      }

      // Wait for REAL channel completion in the game loop
      const chanT0 = performance.now();
      let summary = null;
      while (true) {
        await wait(100);
        const stRes = await send('Runtime.evaluate', {
          returnByValue: true,
          expression: `(() => {
            const game = window.__game;
            const sw = game.shardWorld;
            if (sw.isSweeping) return { done: false };
            const kept = window.vault.getState().entries.filter(e => e.status === 'keep');
            const rawText = kept.map(e => e.text).join('\\n\\n');
            const exactTokens = rawText.length > 0 ? game.shippedBpe.encode(rawText).length : 0;
            return {
              done: true,
              summary: sw.lastSweepSummary,
              cooldownRemaining: sw.sweepCooldownTimer,
              keptPages: kept.length,
              exactTokens,
              fingerprint: window.vault.getState().stats.fingerprint
            };
          })()`
        });
        if (stRes.result?.value?.done) {
          summary = stRes.result.value;
          break;
        }
      }
      const chanWallMs = Math.round(performance.now() - chanT0);
      exactBpeTokens = summary.exactTokens;
      keptPages = summary.keptPages;
      vaultFingerprint = summary.fingerprint;

      // Wait for REAL 8.0s Sweep Net cooldown (unless we already reached >= 170k tokens on this sweep)
      let cdWallMs = 0;
      if (exactBpeTokens < 170000) {
        const cdT0 = performance.now();
        while (true) {
          await wait(150);
          const cdRes = await send('Runtime.evaluate', {
            returnByValue: true,
            expression: 'window.__game.shardWorld.sweepCooldownTimer'
          });
          if ((cdRes.result?.value ?? 0) <= 0) break;
        }
        cdWallMs = Math.round(performance.now() - cdT0);
      }

      const sweepTotalWallMs = Math.round(performance.now() - sweepWallT0);
      const entry = {
        sweep: sweepNum,
        candidates: trig.candidates,
        collected: summary.summary?.collected ?? 0,
        skipped: summary.summary?.skipped ?? 0,
        channelSec: Number(trig.sweepDuration.toFixed(2)),
        channelWallMs: chanWallMs,
        cooldownSec: exactBpeTokens < 170000 ? trig.sweepCooldownConfig : 0,
        cooldownWallMs: cdWallMs,
        sweepWallMs: sweepTotalWallMs,
        cumPages: keptPages,
        cumBpeTokens: exactBpeTokens
      };
      sweepLog.push(entry);
      console.log(
        `  Sweep #${String(entry.sweep).padStart(2)}: cand=${String(entry.candidates).padStart(2)}, +${String(entry.collected).padStart(2)} pages (skip=${entry.skipped}) | ` +
        `chan=${entry.channelSec.toFixed(2)}s (wall=${entry.channelWallMs}ms) | cd=${entry.cooldownSec.toFixed(1)}s (wall=${entry.cooldownWallMs}ms) | ` +
        `sweepWall=${entry.sweepWallMs}ms | cumTok=${entry.cumBpeTokens.toLocaleString()}`
      );
    }

    const harvestTotalWallMs = Math.round(performance.now() - harvestStartWall);
    console.log(`Harvest Complete: ${sweepLog.length} real sweeps | ${keptPages} pages | ${exactBpeTokens.toLocaleString()} bpe1024-v2 tokens | fingerprint=${vaultFingerprint} | harvestWall=${harvestTotalWallMs} ms (${(harvestTotalWallMs / 1000).toFixed(1)} s)`);

    // 2. OPEN REAL LOOM UI & READ BIGRAM / TRIGRAM DIRECTLY FROM THE DOM
    await send('Runtime.evaluate', { expression: 'window.toggleLoom(true);' });
    await wait(600);
    const loomDomRes = await send('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const biEl = document.querySelector('[data-testid="loom-bigram-loss"]');
        const triEl = document.querySelector('[data-testid="loom-trigram-loss"]');
        const valEl = document.querySelector('[data-testid="loom-val-loss"]');
        const entEl = document.querySelector('[data-testid="loom-entries"]');
        const seenEl = document.querySelector('[data-testid="loom-seen"]');
        return {
          bigramText: biEl?.textContent?.trim() || null,
          trigramText: triEl?.textContent?.trim() || null,
          activeValText: valEl?.textContent?.trim() || null,
          entriesText: entEl?.textContent?.trim() || null,
          seenText: seenEl?.textContent?.trim() || null
        };
      })()`
    });
    const loomDom = loomDomRes.result?.value;
    const loomBigram = parseFloat(loomDom?.bigramText ?? 'NaN');
    const loomTrigram = parseFloat(loomDom?.trigramText ?? 'NaN');
    console.log(`Loom DOM Read: Bigram=${loomDom?.bigramText} | Trigram=${loomDom?.trigramText} | Entries=${loomDom?.entriesText} | Seen=${loomDom?.seenText}`);
    await send('Runtime.evaluate', { expression: 'window.toggleLoom(false);' });

    // 3. OPEN REAL WORKBENCH UI, VERIFY LOCKED TOKENIZER, CLICK REAL "RUN GRAPH" BUTTON (1500 steps, val every 125)
    await send('Runtime.evaluate', { expression: 'window.__game.openWorkbench();' });
    await wait(500);
    const wbStartT0 = performance.now();
    const launchRes = await send('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const tokBadge = document.querySelector('[data-testid="tokenizer-id"]')?.textContent?.trim() || null;
        const buttons = Array.from(document.querySelectorAll('#app-workbench-modal-container button'));
        const runBtn = buttons.find(b => /^start run$/i.test((b.textContent || '').trim()) || /run graph/i.test(b.textContent || ''));
        if (!runBtn) return { clicked: false, tokBadge, btnTexts: buttons.map(b => b.textContent?.trim()).slice(0, 15) };
        runBtn.click();
        return { clicked: true, tokBadge };
      })()`
    });
    console.log(`Workbench Launch: ${JSON.stringify(launchRes.result?.value)}`);
    if (!launchRes.result?.value?.clicked) {
      throw new Error('Could not find Run Graph button in Workbench DOM');
    }

    // 4. POLL LIVE WORKBENCH EVALUATOR DOM UNTIL STEP 1500 COMPLETES
    let valHistoryDom = '';
    let bestValDom = '';
    let finalValDom = '';
    let isCompleted = false;
    let runtimeError = null;
    for (let poll = 0; poll < 600; poll++) {
      await wait(500);
      const pollRes = await send('Runtime.evaluate', {
        returnByValue: true,
        expression: `(() => {
          const histEl = document.querySelector('[data-testid="workbench-val-history"]');
          const bestEl = document.querySelector('[data-testid="workbench-best-val"]');
          const valEl = document.querySelector('[data-testid="workbench-val-loss"]');
          const game = window.__game;
          const rt = game?.activeRuntime;
          return {
            valHistoryDom: histEl?.textContent?.trim() || '',
            bestValDom: bestEl?.textContent?.trim() || '',
            finalValDom: valEl?.textContent?.trim() || '',
            isCompleted: Boolean(game?.isTrainingCompleted),
            currentStep: rt?.history?.[rt.history.length - 1]?.step ?? 0,
            trainTokensLen: rt?.trainTokens?.length ?? 0,
            tokenizerId: rt?.tokenizerId ?? null,
            valCount: rt?.valHistory?.length ?? 0
          };
        })()`
      });
      const st = pollRes.result?.value;
      valHistoryDom = st?.valHistoryDom || '';
      bestValDom = st?.bestValDom || '';
      finalValDom = st?.finalValDom || '';
      if (st?.isCompleted || (st?.valCount >= 12 && valHistoryDom.includes('1500:'))) {
        isCompleted = true;
        console.log(`  Training completed: trainTokens=${st.trainTokensLen}, tokenizerId=${st.tokenizerId}, valPoints=${st.valCount}`);
        break;
      }
    }
    const trainWallMs = Math.round(performance.now() - wbStartT0);

    // Parse per-125-step values from Workbench DOM string ("125:4.8501 | 250:4.6123 | ...")
    const parsedPoints = valHistoryDom
      .split('|')
      .map(s => s.trim())
      .filter(Boolean)
      .map(pair => {
        const [stStr, vStr] = pair.split(':');
        return { step: parseInt(stStr, 10), valLoss: parseFloat(vStr) };
      })
      .filter(p => Number.isFinite(p.step) && Number.isFinite(p.valLoss));

    const bestPoint = parsedPoints.reduce((acc, cur) => (cur.valLoss < acc.valLoss ? cur : acc), { step: 0, valLoss: Infinity });
    const impossible =
      !Number.isFinite(loomBigram) ||
      !Number.isFinite(bestPoint.valLoss) ||
      loomBigram > LN_1024 ||
      loomTrigram > LN_1024 ||
      parsedPoints.some(p => p.valLoss > LN_1024);

    const passedBigram = !impossible && isCompleted && bestPoint.valLoss < loomBigram;
    const passedTrigramBonus = !impossible && isCompleted && bestPoint.valLoss < loomTrigram;

    console.log(`Workbench DOM Val (every 125 steps): ${valHistoryDom}`);
    console.log(`Workbench DOM Best Val:              ${bestValDom} (parsed: ${bestPoint.valLoss.toFixed(4)} @ step ${bestPoint.step})`);
    console.log(`Training Wall-Clock:                 ${trainWallMs} ms (${(trainWallMs / 1000).toFixed(1)} s)`);
    console.log(`Vault Fingerprint:                   ${vaultFingerprint}`);
    console.log(`Impossibility Check (> ln 1024):     ${impossible ? 'IMPOSSIBLE -> FAIL' : 'OK (all <= 6.9315)'}`);
    console.log(`Beat Vault KN Bigram (${loomBigram.toFixed(4)}):      ${passedBigram ? 'PASS' : 'FAIL'} (Bonus Trigram ${loomTrigram.toFixed(4)}: ${passedTrigramBonus ? 'PASS' : 'NO'})`);

    return {
      run: runNum,
      sweeps: sweepLog.length,
      sweepLog,
      harvestWallMs: harvestTotalWallMs,
      trainWallMs,
      totalWallMs: harvestTotalWallMs + trainWallMs,
      keptPages,
      exactBpeTokens,
      vaultFingerprint,
      loomBigram,
      loomTrigram,
      valHistoryDom,
      parsedPoints,
      bestVal: bestPoint.valLoss,
      bestStep: bestPoint.step,
      finalVal: parsedPoints[parsedPoints.length - 1]?.valLoss ?? NaN,
      impossible,
      passedBigram,
      passedTrigramBonus
    };
  } finally {
    try { chromeProcess.kill(); } catch {}
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
  }
}

async function main() {
  console.log('========================================================================');
  console.log('   ITEM 4: REAL UI BEAT 5 — 3 RUNS (REAL SWEEP NET + LOOM + WORKBENCH)');
  console.log('========================================================================');

  const requestedRuns = process.argv.slice(2).map(s => parseInt(s, 10)).filter(n => n >= 1 && n <= 3);
  const runsToExecute = requestedRuns.length > 0 ? requestedRuns : [1, 2, 3];

  const allRuns = [];
  for (const r of runsToExecute) {
    const res = await runSingleRealUiRun(r);
    allRuns.push(res);
    fs.mkdirSync('scratch', { recursive: true });
    fs.writeFileSync(`scratch/beat5_real_ui_run${r}.json`, JSON.stringify(res, null, 2));
  }

  console.log('\n===============================================================================================================');
  console.log('| Run | Sweeps | Harvest s | Pages | BPE Tokens | Fingerprint      | Loom Bi | Loom Tri | Best Val (@step) | Train s | Gate  |');
  console.log('===============================================================================================================');
  for (const r of allRuns) {
    console.log(
      `|  ${r.run}  |   ${String(r.sweeps).padStart(2)}   |   ${(r.harvestWallMs / 1000).toFixed(1).padStart(6)}  |  ${String(r.keptPages).padStart(3)}  |   ${r.exactBpeTokens.toLocaleString().padStart(7)}  | ${r.vaultFingerprint} | ${r.loomBigram.toFixed(4)}  |  ${r.loomTrigram.toFixed(4)}  | ${r.bestVal.toFixed(4)} (@${String(r.bestStep).padStart(4)})  |  ${(r.trainWallMs / 1000).toFixed(1).padStart(5)}  | ${r.passedBigram ? 'PASS ' : 'FAIL '} |`
    );
  }
  console.log('===============================================================================================================\n');
}

main().catch(err => {
  console.error('Fatal:', err);
  process.exit(1);
});
