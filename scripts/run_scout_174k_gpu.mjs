import { spawn, execSync } from 'node:child_process';
import * as fs from 'fs';
import * as path from 'path';
import http from 'http';

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const HTTP_PORT = 3096 + Math.floor(Math.random() * 400);
const DEBUG_PORT = 9229 + Math.floor(Math.random() * 400);
const PROFILE_DIR = path.resolve('scratch/chrome_gpu_scout_' + Date.now());
const VAL_CPT = 2.3106568052842125;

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

function wait(ms) {
  return new Promise(res => setTimeout(res, ms));
}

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
  console.log('  RUNNING AUTHENTIC SCOUT 174k RUNS ON NVIDIA RTX 3050 LAPTOP GPU');
  console.log('========================================================================\n');

  // Load bpe1024-v2 JSON
  const bpeJson = fs.readFileSync('packages/ml-core/data/bpe_1024.json', 'utf-8');

  // Read exact git HEAD commit
  const commitHash = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim();

  const distDir = path.resolve('apps/game/dist');
  const server = http.createServer((req, res) => {
    const urlPath = (req.url || '/').split('?')[0];
    const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
    const filePath = path.join(distDir, rel);
    if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
    } else {
      res.writeHead(404); res.end('Not found');
    }
  });
  await new Promise(r => server.listen(HTTP_PORT, '127.0.0.1', r));

  console.log(`Commit: ${commitHash}`);
  console.log(`Serving apps/game/dist on http://127.0.0.1:${HTTP_PORT}`);
  console.log('Starting Headless Chrome with WebGPU on port', DEBUG_PORT);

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
  console.log(`Connected to Chrome: ${v.Browser}`);

  const ws = new WebSocket(v.webSocketDebuggerUrl);
  await new Promise(r => ws.onopen = r);

  const target = await new Promise(res => {
    ws.send(JSON.stringify({ id: 1, method: 'Target.createTarget', params: { url: `http://127.0.0.1:${HTTP_PORT}/?direct=1` } }));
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

  // Forward all browser console logs to terminal
  pageWs.addEventListener('message', (e) => {
    try {
      const d = JSON.parse(e.data);
      if (d.method === 'Runtime.consoleAPICalled') {
        const text = d.params.args.map(a => a.value || a.description || '').join(' ');
        console.log(`[Browser Console] ${text}`);
      }
    } catch (_) {}
  });

  // Wait for window.__mlCore to be ready
  for (let i = 0; i < 40; i++) {
    await wait(250);
    const chk = await send('Runtime.evaluate', {
      expression: 'typeof window.__mlCore !== "undefined"',
      returnByValue: true
    });
    if (chk.result?.value === true) break;
  }

  console.log('WebGPU & __mlCore ready in page. Verifying GPU adapter...');
  const adapterInfo = await send('Runtime.evaluate', {
    expression: `(async () => {
      const a = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
      return { vendor: a.info?.vendor, architecture: a.info?.architecture, device: a.info?.device };
    })()`,
    awaitPromise: true,
    returnByValue: true
  });
  console.log('Active GPU Adapter:', adapterInfo.result?.value);

  // Expose binding to report step progress and finished run
  await send('Runtime.addBinding', { name: 'onTrainingProgress' });
  await send('Runtime.addBinding', { name: 'onRunFinished' });

  let activeRunResolve = null;
  pageWs.addEventListener('message', (e) => {
    try {
      const d = JSON.parse(e.data);
      if (d.method === 'Runtime.bindingCalled') {
        if (d.params.name === 'onTrainingProgress') {
          const payload = JSON.parse(d.params.payload);
          console.log(`  [Seed ${payload.seed}] Step ${payload.step}/3000 | Train: ${payload.trainLoss.toFixed(4)} | LR: ${payload.lr.toFixed(6)} | Val: ${payload.valLoss ? payload.valLoss.toFixed(4) : '--'} | Elapsed: ${(payload.elapsedMs / 1000).toFixed(1)}s`);
        } else if (d.params.name === 'onRunFinished') {
          const runFile = JSON.parse(d.params.payload);
          console.log(`\n✓ Seed ${runFile.seed} finished! Final Val: ${runFile.finalValTok} nats/tok (${runFile.finalValChar} nats/char) | Min Val: ${runFile.minValTok} | Wall Clock: ${runFile.wallClockMs} ms`);
          if (activeRunResolve) activeRunResolve(runFile);
        }
      }
    } catch (_) {}
  });

  // Seeds to train
  const seeds = [42, 101, 202, 303, 404, 505, 606, 707, 808, 909];
  const runsDir = path.resolve('docs/results/runs');
  fs.mkdirSync(runsDir, { recursive: true });

  // 1. First, measure KN baseline on 174k vault
  console.log('\n--- Measuring Kneser-Ney Baseline on 174k Vault ---');
  const knBaselineRes = await send('Runtime.evaluate', {
    awaitPromise: true,
    returnByValue: true,
    expression: `(async () => {
      const mlCore = window.__mlCore;
      const [trainRes, valRes] = await Promise.all([
        fetch('/assets/train_tokens_174k.bin?v=' + Date.now()),
        fetch('/assets/val_tokens_215k.bin?v=' + Date.now())
      ]);
      const trainBuf = await trainRes.arrayBuffer();
      const valBuf = await valRes.arrayBuffer();
      const trainTokens = new Uint32Array(new Uint16Array(trainBuf));
      const valTokens = new Uint32Array(new Uint16Array(valBuf));

      const engine = new mlCore.NGramEngine();
      const t0 = performance.now();
      engine.build(trainTokens, 5);
      const buildTimeMs = performance.now() - t0;

      const kn1 = engine.valLoss(1, valTokens, 2.311, 'kn');
      const kn2 = engine.valLoss(2, valTokens, 2.311, 'kn');
      const kn3 = engine.valLoss(3, valTokens, 2.311, 'kn');
      const kn4 = engine.valLoss(4, valTokens, 2.311, 'kn');
      const kn5 = engine.valLoss(5, valTokens, 2.311, 'kn');

      return {
        trainLen: trainTokens.length,
        valLen: valTokens.length,
        buildTimeMs: Math.round(buildTimeMs),
        unigram: kn1,
        bigram: kn2,
        trigram: kn3,
        fourgram: kn4,
        fivegram: kn5
      };
    })()`
  });

  const kn = knBaselineRes.result?.value;
  console.log('174k Vault KN Baseline:');
  console.log(`  Tokens: ${kn.trainLen} | Build Time: ${kn.buildTimeMs} ms`);
  console.log(`  KN Unigram:  ${kn.unigram.valLossPerToken} nats/tok (${kn.unigram.valLossPerChar} nats/char)`);
  console.log(`  KN Bigram:   ${kn.bigram.valLossPerToken} nats/tok (${kn.bigram.valLossPerChar} nats/char)`);
  console.log(`  KN Trigram:  ${kn.trigram.valLossPerToken} nats/tok (${kn.trigram.valLossPerChar} nats/char)`);
  console.log(`  KN 4-gram:   ${kn.fourgram.valLossPerToken} nats/tok (${kn.fourgram.valLossPerChar} nats/char)`);
  console.log(`  KN 5-gram:   ${kn.fivegram.valLossPerToken} nats/tok (${kn.fivegram.valLossPerChar} nats/char)`);

  const completedRuns = [];

  for (let idx = 0; idx < seeds.length; idx++) {
    const seed = seeds[idx];
    console.log(`\n--- Starting Authentic GPU Run ${idx + 1}/${seeds.length} (Seed ${seed}) ---`);

    const runPromise = new Promise(res => { activeRunResolve = res; });

    const trainScript = `(async () => {
      try {
        const mlCore = window.__mlCore;
        const bpe = mlCore.ByteBPE.fromJSON(${JSON.stringify(bpeJson)});
        const ctx = await mlCore.GpuContext.create();

        // Load pre-encoded 174k vault tokens & General VAL tokens
        const [trainRes, valRes] = await Promise.all([
          fetch('/assets/train_tokens_174k.bin?v=' + Date.now()),
          fetch('/assets/val_tokens_215k.bin?v=' + Date.now())
        ]);
        
        const trainBuf = await trainRes.arrayBuffer();
        const valBuf = await valRes.arrayBuffer();

        const trainTokens = new Uint32Array(new Uint16Array(trainBuf));
        const valTokens = new Uint32Array(new Uint16Array(valBuf));

        const B = 16;
        const T = 128;
        const totalSteps = 3000;
        const baseLR = 0.003;
        const seed = ${seed};

        // Scout config (96 / 3 / 3 / 384 / 128)
        const scoutConfig = {
          vocabSize: 1024,
          dModel: 96,
          nLayers: 3,
          nHeads: 3,
          dFF: 384,
          contextLen: 128
        };

        const configHash = mlCore.computeConfigHash({
          model: 'Scout',
          gptConfig: scoutConfig,
          batchSize: B,
          contextLen: T,
          totalSteps,
          lr: baseLR,
          minLR: baseLR * 0.1,
          warmupSteps: 100,
          weightDecay: 0.1,
          seed,
          tokenizerVersion: 'bpe1024-v2',
          trainTokensLen: trainTokens.length,
          valTokensLen: valTokens.length
        });
        const chain = new mlCore.RollingLogChain(${JSON.stringify(commitHash)}, configHash);

        const gpuModel = new mlCore.GpuModel(ctx, scoutConfig, undefined, B, T);
        const computedParams = gpuModel.totalParams; // 446304

        // Initialize weights with seed
        const f32Params = new Float32Array(computedParams);
        const rng = new mlCore.Xoshiro128StarStar(seed);
        const residualScale = 1.0 / Math.sqrt(2.0 * scoutConfig.nLayers);

        for (const meta of gpuModel.paramList) {
          const offset = meta.offset;
          const size = meta.size;
          if (meta.name.endsWith('.g') || meta.name.endsWith('_gamma')) {
            f32Params.fill(1.0, offset, offset + size);
          } else if (meta.name.endsWith('.b') || meta.name.endsWith('_bias') || meta.name.includes('.b')) {
            f32Params.fill(0.0, offset, offset + size);
          } else {
            let std = 0.02;
            if (meta.name.includes('.Wo') || meta.name.includes('.W2')) {
              std *= residualScale;
            }
            for (let i = 0; i < size; i++) {
              let u1 = rng.nextFloat();
              let u2 = rng.nextFloat();
              while (u1 <= 1e-7) u1 = rng.nextFloat();
              f32Params[offset + i] = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2) * std;
            }
          }
        }
        gpuModel.setParams(f32Params);

        const scheduler = new mlCore.CosineLRScheduler({
          maxLR: baseLR,
          minLR: baseLR * 0.1,
          warmupSteps: 100,
          totalSteps
        });

        const trainer = new mlCore.GpuTrainer(gpuModel, {
          lr: baseLR,
          scheduler,
          weightDecay: 0.1,
          logInterval: 25
        });

        const dataRng = new mlCore.Xoshiro128StarStar(seed * 1000 + 7);
        const maxTrainOffset = trainTokens.length - T - 1;
        const maxValOffset = valTokens.length - T - 1;

        const valRng = new mlCore.Xoshiro128StarStar(999);
        async function evalOnValBatches() {
          let sum = 0;
          for (let vb = 0; vb < 25; vb++) {
            const vInputs = new Uint32Array(B * T);
            const vTargets = new Uint32Array(B * T);
            for (let b = 0; b < B; b++) {
              const off = Math.floor(valRng.nextFloat() * maxValOffset);
              vInputs.set(valTokens.subarray(off, off + T), b * T);
              vTargets.set(valTokens.subarray(off + 1, off + T + 1), b * T);
            }
            const res = await gpuModel.forward(vInputs, vTargets, { readbackLoss: true, readbackLogits: false });
            sum += res.loss;
          }
          return sum / 25;
        }

        const tStart = performance.now();
        const runLog = [];
        let minValTok = 999.0;
        let minValStep = 0;
        let lastValTok = 0;

        for (let step = 1; step <= totalSteps; step++) {
          const inputs = new Uint32Array(B * T);
          const targets = new Uint32Array(B * T);
          for (let b = 0; b < B; b++) {
            const off = Math.floor(dataRng.nextFloat() * maxTrainOffset);
            inputs.set(trainTokens.subarray(off, off + T), b * T);
            targets.set(trainTokens.subarray(off + 1, off + T + 1), b * T);
          }

          await trainer.step(inputs, targets);
          const elapsedMs = Math.round(performance.now() - tStart);

          // Log train loss every 25 steps via direct GPU readback
          if (step % 25 === 0) {
            await ctx.device.queue.onSubmittedWorkDone();
            const lossArr = await ctx.readBufferFloat32(gpuModel.meanLossBuffer, 1);
            const trainLoss = lossArr[0];
            const normArr = await ctx.readBufferFloat32(gpuModel.normClipBuffer, 2);
            const gradNorm = normArr[0];
            const curLR = scheduler.getLR(step - 1);

            runLog.push(chain.nextLine({
              type: 'train',
              step,
              trainLoss: Number(trainLoss.toFixed(4)),
              lr: Number(curLR.toFixed(6)),
              elapsedMs,
              gradNorm: Number(gradNorm.toFixed(4))
            }));

            window.onTrainingProgress(JSON.stringify({
              seed,
              step,
              trainLoss,
              lr: curLR,
              valLoss: step % 250 === 0 ? lastValTok : null,
              elapsedMs
            }));
          }

          // Evaluate val loss every 250 steps
          if (step % 250 === 0 || step === totalSteps) {
            const valLoss = await evalOnValBatches();
            lastValTok = Number(valLoss.toFixed(4));
            if (lastValTok < minValTok) {
              minValTok = lastValTok;
              minValStep = step;
            }
            runLog.push(chain.nextLine({
              type: 'val',
              step,
              valLossTok: lastValTok,
              valLossChar: Number((lastValTok / ${VAL_CPT}).toFixed(4)),
              perplexity: Number(Math.exp(lastValTok).toFixed(2)),
              elapsedMs: Math.round(performance.now() - tStart)
            }));
          }
        }

        const wallClockMs = Math.round(performance.now() - tStart);
        const finalTrainLoss = runLog.filter(x => x.type === 'train').pop()?.trainLoss ?? 0;
        const footerLine = chain.sealFooter({
          seed,
          totalSteps,
          bestValTok: minValTok,
          bestStep: minValStep,
          finalValTok: lastValTok,
          finalValChar: Number((lastValTok / ${VAL_CPT}).toFixed(4)),
          wallClockMs
        });
        runLog.push(footerLine);

        const runResult = {
          model: 'Scout',
          params: computedParams,
          config: scoutConfig,
          configHash,
          chainSealHash: footerLine.lineHash,
          budget: '174k',
          tokens: 174151,
          steps: totalSteps,
          seed,
          lr: baseLR,
          commit: ${JSON.stringify(commitHash)},
          tokenizerVersion: 'bpe1024-v2',
          evalSet: 'General VAL (4 Held-Out Plays)',
          evalSetHash: '8e0580fdfb6e25a38075a37e79032f141a1732aa98027619b271bbda3aba4ac9',
          charsPerToken: ${VAL_CPT},
          finalValTok: lastValTok,
          finalValChar: Number((lastValTok / ${VAL_CPT}).toFixed(4)),
          minValTok,
          minValChar: Number((minValTok / ${VAL_CPT}).toFixed(4)),
          minValStep,
          finalTrainLoss,
          wallClockMs,
          wallClockSec: Number((wallClockMs / 1000).toFixed(1)),
          log: runLog
        };

        window.onRunFinished(JSON.stringify(runResult));
      } catch (err) {
        console.error('Error in training:', err);
      }
    })()`;

    await send('Runtime.evaluate', { expression: trainScript, awaitPromise: true });
    const runFile = await runPromise;
    completedRuns.push(runFile);

    // Save run file to docs/results/runs/ and chained JSONL to docs/results/runs/logs/
    const filePath = path.join(runsDir, `scout_174k_3000_seed${seed}.json`);
    fs.writeFileSync(filePath, JSON.stringify(runFile, null, 2), 'utf8');
    const jsonlDir = path.join(runsDir, 'logs');
    fs.mkdirSync(jsonlDir, { recursive: true });
    const jsonlPath = path.join(jsonlDir, `scout_174k_3000_seed${seed}.jsonl`);
    fs.writeFileSync(jsonlPath, runFile.log.map(entry => JSON.stringify(entry)).join('\n') + '\n', 'utf8');
    console.log(`Saved run file to: ${filePath} & sealed JSONL to: ${jsonlPath}`);
  }

  console.log('\n========================================================================');
  console.log('  ALL 10 AUTHENTIC SCOUT RUNS COMPLETED ON NVIDIA RTX 3050');
  console.log('========================================================================\n');

  // Summary statistics
  const finalValsTok = completedRuns.map(r => r.finalValTok);
  const finalValsChar = completedRuns.map(r => r.finalValChar);
  const minValsTok = completedRuns.map(r => r.minValTok);
  const minValsChar = completedRuns.map(r => r.minValChar);

  const mean = arr => arr.reduce((a, b) => a + b, 0) / arr.length;
  const std = (arr, m) => Math.sqrt(arr.reduce((a, b) => a + (b - m) ** 2, 0) / arr.length);

  const meanFinalTok = mean(finalValsTok);
  const stdFinalTok = std(finalValsTok, meanFinalTok);
  const meanFinalChar = mean(finalValsChar);
  const stdFinalChar = std(finalValsChar, meanFinalChar);

  const bigramThreshold = kn.bigram.valLossPerToken - 0.05;
  const trigramThreshold = kn.trigram.valLossPerToken - 0.05;

  let beatBigramCount = 0;
  let beatTrigramCount = 0;

  console.log('--- 10-Seed Summary Statistics (Scout, 174k Vault, 3000 Steps) ---');
  for (const r of completedRuns) {
    const beatBigram = r.finalValTok <= bigramThreshold;
    const beatTrigram = r.finalValTok <= trigramThreshold;
    if (beatBigram) beatBigramCount++;
    if (beatTrigram) beatTrigramCount++;
    console.log(`  Seed ${r.seed}: Final Val = ${r.finalValTok.toFixed(4)} tok (${r.finalValChar.toFixed(4)} char) | Min Val = ${r.minValTok.toFixed(4)} tok | Beat Bigram (<= ${bigramThreshold.toFixed(4)}): ${beatBigram ? 'YES' : 'NO'} | Beat Trigram (<= ${trigramThreshold.toFixed(4)}): ${beatTrigram ? 'YES' : 'NO'} | Wall: ${r.wallClockSec}s`);
  }

  console.log(`\nFinal Val per Token: ${meanFinalTok.toFixed(4)} ± ${stdFinalTok.toFixed(4)} nats`);
  console.log(`Final Val per Char:  ${meanFinalChar.toFixed(4)} ± ${stdFinalChar.toFixed(4)} nats`);
  console.log(`Seeds beating KN Bigram (${kn.bigram.valLossPerToken.toFixed(4)}) by >= 0.05: ${beatBigramCount}/${completedRuns.length}`);
  console.log(`Seeds beating KN Trigram (${kn.trigram.valLossPerToken.toFixed(4)}) by >= 0.05: ${beatTrigramCount}/${completedRuns.length}`);

  pageWs.close();
  ws.close();
  chromeProcess.kill();
  server.close();
  try { fs.rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch {}
}

main().catch(console.error);
