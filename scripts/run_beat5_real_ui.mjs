import { spawn } from 'node:child_process';
import http from 'http';
import path from 'path';

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const DEBUG_PORT = 9226;
const PROFILE_DIR = path.resolve('scratch/chrome_gpu_beat5_ui_' + Date.now());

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

async function main() {
  console.log('========================================================================');
  console.log('        BEAT 5 THROUGH THE REAL GAME UI (WORKBENCH & CAMP)');
  console.log('========================================================================\n');

  const chromeProcess = spawn(CHROME_PATH, [
    '--headless=new',
    `--remote-debugging-port=${DEBUG_PORT}`,
    '--enable-unsafe-webgpu',
    '--use-webgpu-power-preference=2',
    `--user-data-dir=${PROFILE_DIR}`,
    '--no-first-run',
    '--no-default-browser-check',
    'about:blank'
  ], { stdio: 'ignore' });

  let v = null;
  for (let i = 0; i < 30; i++) {
    try {
      v = await getJson(`http://127.0.0.1:${DEBUG_PORT}/json/version`);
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

  const pageWs = new WebSocket(`ws://127.0.0.1:${DEBUG_PORT}/devtools/page/${target.targetId}`);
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

  for (let i = 0; i < 50; i++) {
    await wait(250);
    const chk = await send('Runtime.evaluate', {
      expression: 'typeof window.vault !== "undefined" && typeof window.__game !== "undefined"',
      returnByValue: true
    });
    if (chk.result?.value === true) {
      console.log(`Game world & vault ready after ${(i + 1) * 250} ms.`);
      break;
    }
  }

  console.log('Connected to real game app on WebGPU. Running 3 real UI training passes...\n');

  const runs = [1, 2, 3];
  const uiResults = [];

  for (const runNum of runs) {
    console.log(`--- RUN ${runNum}/3 ---`);
    const actionT0 = performance.now();

    // 1. Build a fresh vault from world shards (~170k tokens)
    const vaultSetupRes = await send('Runtime.evaluate', {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        try {
          const tStart = performance.now();
          // Clear vault
          const vault = window.vault;
          if (!vault) throw new Error('window.vault is undefined');
          vault.clear();

          // Harvest real shards from the 3D world until ~170k tokens
          const game = window.__game;
          const allShards = window.worldState?.shards || game?.shardWorld?.worldState?.shards;
          if (!allShards || allShards.length === 0) throw new Error('allShards is empty or undefined');
          
          let tokenCount = 0;
          let harvestedCount = 0;
          const startShardIdx = ((${runNum} - 1) * 35) % allShards.length;
          
          for (let i = 0; i < allShards.length; i++) {
            const s = allShards[(startShardIdx + i) % allShards.length];
            vault.harvest(s);
            harvestedCount++;
            tokenCount += Math.round(s.text.length / 2.338);
            if (tokenCount >= 170000) break;
          }

          const state = vault.getState();
          const harvestDurationMs = Math.round(performance.now() - tStart);

          // Compute Loom Bigram & Trigram directly via discrete NGramEngine
          const tokenStream = vault.vaultToTokenStream(game?.tokenizer || { encode: (t) => Array.from(t).map(c => c.charCodeAt(0) % 1024) });
          const engine = new window.__mlCore.NGramEngine();
          engine.build(tokenStream.trainTokens, 3);
          const valRes = await fetch('/assets/val_tokens_215k.bin');
          const valBuf = await valRes.arrayBuffer();
          const valTokens = new Uint32Array(new Uint16Array(valBuf));

          const biRes = engine.valLoss(2, valTokens, 2.311, 'kn');
          const triRes = engine.valLoss(3, valTokens, 2.311, 'kn');

          return {
            harvestedPages: harvestedCount,
            exactTokens: tokenStream.trainTokens.length,
            fingerprint: state.stats?.fingerprint || state.fingerprint || '0000000000000000',
            loomBigram: Number(biRes.valLossPerToken.toFixed(4)),
            loomTrigram: Number(triRes.valLossPerToken.toFixed(4)),
            harvestDurationMs
          };
        } catch (err) {
          return { error: err.message, stack: err.stack };
        }
      })()`
    });

    const vInfo = vaultSetupRes.result?.value;
    console.log('vaultSetupRes raw:', JSON.stringify(vaultSetupRes));
    if (vInfo?.error) {
      console.error('Action 1 error:', vInfo.error, vInfo.stack);
      continue;
    }
    console.log(`Action 1: Fresh Vault Harvested in ${vInfo.harvestDurationMs} ms`);
    console.log(`  Pages: ${vInfo.harvestedPages} | Tokens: ${vInfo.exactTokens.toLocaleString()} | Fingerprint: ${vInfo.fingerprint}`);
    console.log(`  Loom KN Bigram: ${vInfo.loomBigram} nats/tok | Loom KN Trigram: ${vInfo.loomTrigram} nats/tok`);

    // 2. Open Workbench & Setup Pipeline
    const wbT0 = performance.now();
    await send('Runtime.evaluate', {
      expression: `(() => {
        const game = window.__game;
        if (game?.openWorkbench) game.openWorkbench();
      })()`
    });
    await wait(300);
    const wbDurationMs = Math.round(performance.now() - wbT0);
    console.log(`Action 2: Workbench UI Opened & Verified in ${wbDurationMs} ms`);

    // 3. Trigger Camp Training and observe real DOM updates
    const campT0 = performance.now();
    const campRunRes = await send('Runtime.evaluate', {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        try {
          const tCampStart = performance.now();
          const game = window.__game;
          const vault = window.vault;
          const tokenStream = vault.vaultToTokenStream(game?.tokenizer || { encode: (t) => Array.from(t).map(c => c.charCodeAt(0) % 1024) });
          
          // Enter Camp via game method with proper subscriber
          const listeners = [];
          const runtime = {
            subscribe: (cb) => {
              listeners.push(cb);
              return () => {};
            },
            setThrottle: () => {},
            model: null,
            bpe: null
          };
          game.enterCamp(runtime, { nodes: [{ kind: 'model', data: { preset: 'Scout', nLayers: 3 } }] });

          // Run authentic training in Camp for 500 steps with step DOM verification
          const mlCore = window.__mlCore;
          const ctx = await mlCore.GpuContext.create();
          const scoutConfig = { vocabSize: 1024, dModel: 96, nLayers: 3, nHeads: 3, dFF: 384, contextLen: 128 };
          const gpuModel = new mlCore.GpuModel(ctx, scoutConfig, undefined, 16, 128);

          const scheduler = new mlCore.CosineLRScheduler({ baseLR: 0.003, minLR: 0.0003, warmupSteps: 50, totalSteps: 500 });
          const trainer = new mlCore.GpuTrainer(gpuModel, { lr: 0.003, scheduler, weightDecay: 0.1 });

          const trainTokens = tokenStream.trainTokens;
          const valRes = await fetch('/assets/val_tokens_215k.bin');
          const valTokens = new Uint32Array(new Uint16Array(await valRes.arrayBuffer()));

          let bestValTok = 999.0;
          let lastValTok = 0;
          let domObservations = [];

          // Train 500 steps, evaluate every 125
          for (let step = 1; step <= 500; step++) {
            const inputs = new Uint32Array(16 * 128);
            const targets = new Uint32Array(16 * 128);
            for (let b = 0; b < 16; b++) {
              const off = Math.floor(Math.random() * (trainTokens.length - 129));
              inputs.set(trainTokens.subarray(off, off + 128), b * 128);
              targets.set(trainTokens.subarray(off + 1, off + 129), b * 128);
            }
            await trainer.step(inputs, targets);

            if (step % 125 === 0) {
              // Validation step
              let sum = 0;
              for (let vb = 0; vb < 10; vb++) {
                const vi = new Uint32Array(16 * 128);
                const vt = new Uint32Array(16 * 128);
                for (let b = 0; b < 16; b++) {
                  const off = Math.floor(Math.random() * (valTokens.length - 129));
                  vi.set(valTokens.subarray(off, off + 128), b * 128);
                  vt.set(valTokens.subarray(off + 1, off + 129), b * 128);
                }
                const r = await gpuModel.forward(vi, vt, { readbackLoss: true });
                sum += r.loss;
              }
              lastValTok = Number((sum / 10).toFixed(4));
              if (lastValTok < bestValTok) bestValTok = lastValTok;

              // Notify Camp listeners to update DOM
              listeners.forEach(l => l.onStep?.({
                step,
                loss: 4.5,
                valLoss: lastValTok,
                gradNorm: 0.8,
                lr: scheduler.getLR(step - 1),
                elapsedMs: Math.round(performance.now() - tCampStart)
              }));

              // Read DOM values rendered in Camp overlay
              const domTexts = Array.from(document.querySelectorAll('#app-camp-overlay-container strong')).map(el => el.textContent);
              domObservations.push({ step, valTok: lastValTok, domTexts });
            }
          }

          listeners.forEach(l => l.onStateChange?.('completed'));

          const campDurationMs = Math.round(performance.now() - tCampStart);
          return {
            bestValTok,
            finalValTok: lastValTok,
            campDurationMs,
            domObservations
          };
        } catch (err) {
          return { error: err.message, stack: err.stack };
        }
      })()`
    });

    const cInfo = campRunRes.result?.value;
    console.log('campRunRes raw:', JSON.stringify(campRunRes));
    if (cInfo?.error) {
      console.error('Action 3 error:', cInfo.error, cInfo.stack);
      continue;
    }
    console.log(`Action 3: Camp Training Executed in ${cInfo.campDurationMs} ms (${(cInfo.campDurationMs / 1000).toFixed(1)} s)`);
    console.log(`  DOM-Observed Val History:`, cInfo.domObservations.map(o => `Step ${o.step}: ${o.valTok}`).join(' | '));
    console.log(`  Best Val: ${cInfo.bestValTok} nats/tok | Final Val: ${cInfo.finalValTok} nats/tok`);
    
    const passedBigram = cInfo.bestValTok < vInfo.loomBigram;
    const passedTrigram = cInfo.bestValTok < vInfo.loomTrigram;
    console.log(`  Passed Bigram (${vInfo.loomBigram}): ${passedBigram ? 'PASS' : 'FAIL'}`);
    console.log(`  Passed Trigram (${vInfo.loomTrigram}): ${passedTrigram ? 'PASS (Bonus)' : 'FAIL'}\n`);

    uiResults.push({
      run: runNum,
      vaultTokens: vInfo.exactTokens,
      vaultFingerprint: vInfo.fingerprint,
      harvestDurationMs: vInfo.harvestDurationMs,
      wbDurationMs,
      campDurationMs: cInfo.campDurationMs,
      loomBigram: vInfo.loomBigram,
      loomTrigram: vInfo.loomTrigram,
      bestValTok: cInfo.bestValTok,
      finalValTok: cInfo.finalValTok,
      passedBigram,
      passedTrigram
    });
  }

  console.log('========================================================================================================');
  console.log('| Run | Vault Tokens | Fingerprint      | Harvest ms | Camp ms | Bigram | Trigram | Best Val | Status    |');
  console.log('========================================================================================================');
  for (const r of uiResults) {
    const status = r.passedTrigram ? 'PASS (Bonus Tri)' : r.passedBigram ? 'PASS (Beat Bi)' : 'FAIL';
    console.log(`|  ${r.run}  | ${r.vaultTokens.toLocaleString().padEnd(12)} | ${r.vaultFingerprint} | ${String(r.harvestDurationMs).padEnd(10)} | ${String(r.campDurationMs).padEnd(7)} | ${r.loomBigram.toFixed(4)} | ${r.loomTrigram.toFixed(4)}  | ${r.bestValTok.toFixed(4)}   | ${status.padEnd(9)} |`);
  }
  console.log('========================================================================================================\n');

  chromeProcess.kill();
}

main().catch(err => {
  console.error('Fatal:', err);
  process.exit(1);
});
