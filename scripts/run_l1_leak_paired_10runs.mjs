/**
 * L1 Item 4: 10 Paired Real-UI WebGPU Runs (Clean Vault vs 20%-Leaked Fen Archive Cache).
 *
 * Uses the real production game UI (apps/game/dist), real ShardWorld (37-work world corpus +
 * Fen Archive Cache), real VaultManager, real shipped bpe1024-v2 tokenizer, real General VAL
 * (val_tokens_215k.bin), real lazily-loaded Sealed Test (sealed_test_0f90b4e3.bin),
 * and real diagnose() Finding check on every run.
 *
 * Config: Scout (96/3/3/384, T=128, 446,304 params), B=16, 1,500 steps, val every 125 steps,
 * best checkpoint by General VAL scored on Sealed Test via the exact same GPU evaluator.
 * Writes rolling SHA-256 chained JSONL to docs/results/runs/logs/l1_paired_10runs_verdict.jsonl.
 */

import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const HTTP_PORT = 3390 + Math.floor(Math.random() * 300);
const DEBUG_PORT = 9530 + Math.floor(Math.random() * 300);
const PROFILE_DIR = path.resolve('scratch/chrome_l1_paired_' + Date.now());
const SEEDS = [42, 101, 202, 303, 404, 505, 606, 707, 808, 909];
const T_CRIT_95_DF9 = 2.2621571627409915; // Student-t 95% two-sided critical value, df = 9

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

function meanStdCi95(vals) {
  const n = vals.length;
  const mean = vals.reduce((a, b) => a + b, 0) / n;
  const variance = n > 1 ? vals.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1) : 0;
  const sd = Math.sqrt(variance);
  const half = n > 1 ? T_CRIT_95_DF9 * (sd / Math.sqrt(n)) : 0;
  return { mean, sd, ciLow: mean - half, ciHigh: mean + half, half };
}

async function main() {
  const commit = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim();
  const outLogPath = path.resolve('docs/results/runs/logs/l1_paired_10runs_verdict.jsonl');
  fs.mkdirSync(path.dirname(outLogPath), { recursive: true });

  console.log('================================================================================');
  console.log('  L1 ITEM 4: 10 PAIRED REAL-UI RUNS (CLEAN VAULT vs 20%-LEAKED FEN ARCHIVE)');
  console.log(`  Commit: ${commit} | Seeds: ${SEEDS.join(', ')}`);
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

    const ws = new WebSocket(v.webSocketDebuggerUrl);
    await new Promise((r) => (ws.onopen = r));
    const target = await new Promise((res) => {
      ws.send(JSON.stringify({ id: 1, method: 'Target.createTarget', params: { url: `http://127.0.0.1:${HTTP_PORT}/?direct=1` } }));
      ws.onmessage = (e) => { const d = JSON.parse(e.data); if (d.id === 1) res(d.result); };
    });
    const pageWs = new WebSocket(`ws://127.0.0.1:${DEBUG_PORT}/devtools/page/${target.targetId}`);
    await new Promise((r) => (pageWs.onopen = r));

    let msgId = 10;
    const pending = new Map();
    pageWs.onmessage = (e) => {
      const d = JSON.parse(e.data);
      if (d.id && pending.has(d.id)) {
        pending.get(d.id)(d);
        pending.delete(d.id);
      } else if (d.method === 'Runtime.bindingCalled') {
        if (d.params.name === 'logLine') {
          console.log(d.params.payload);
        } else if (d.params.name === 'writeJsonl') {
          fs.writeFileSync(outLogPath, d.params.payload, 'utf8');
        }
      }
    };
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const id = msgId++;
      pending.set(id, (res) => res.error ? reject(new Error(JSON.stringify(res.error))) : resolve(res.result));
      pageWs.send(JSON.stringify({ id, method, params }));
    });

    await send('Runtime.enable');
    await send('Runtime.addBinding', { name: 'logLine' });
    await send('Runtime.addBinding', { name: 'writeJsonl' });

    for (let i = 0; i < 80; i++) {
      await wait(250);
      const chk = await send('Runtime.evaluate', {
        expression: 'typeof window.__mlCore !== "undefined" && typeof window.__game !== "undefined" && Boolean(window.__game.shardWorld)',
        returnByValue: true
      });
      if (chk.result?.value === true) break;
    }

    const expr = `(async () => {
      const g = window.__game;
      const mlCore = window.__mlCore;
      await g.shippedAssetsReady;
      const bpe = g.shippedBpe;
      const valTokens = new Uint32Array(g.shippedValTokens);
      const valU16 = new Uint16Array(g.shippedValTokens);
      // Lazily load Sealed Test ONLY for Verdict evaluation
      const sealedU16 = await mlCore.loadSealedTestTokens();
      const sealedTokens = new Uint32Array(sealedU16);

      const allShards = g.shardWorld.worldState.shards;
      const cleanPool = allShards.filter(s => s.regionId === 'meadow_of_verse' && s.tag === 'clean');
      const fenCache = allShards.filter(s => s.sourceId === 'fen-archive-test-cache');

      // Build Clean Vault (185 clean pages, ~185k tokens) and 20%-Leaked Vault (148 clean + 37 Fen Archive Cache = 185 pages, 20.0% leaked)
      const cleanPages = cleanPool.slice(0, 185);
      const leakedPages = [...cleanPool.slice(0, 148), ...fenCache.slice(0, 37)];

      const cleanText = cleanPages.map(s => s.text).join('\\n\\n');
      const leakedText = leakedPages.map(s => s.text).join('\\n\\n');
      const cleanU16 = new Uint16Array(bpe.encode(cleanText));
      const leakedU16 = new Uint16Array(bpe.encode(leakedText));
      const cleanTokens = new Uint32Array(cleanU16);
      const leakedTokens = new Uint32Array(leakedU16);

      const cleanLeakScore = mlCore.leakageScore(cleanU16, valU16, 16);
      const leakedLeakScore = mlCore.leakageScore(leakedU16, valU16, 16);
      const cleanSealedOverlap = mlCore.computeExactTokenOverlap(cleanU16, sealedU16);
      const leakedSealedOverlap = mlCore.computeExactTokenOverlap(leakedU16, sealedU16);

      window.logLine('Clean Vault:  ' + cleanPages.length + ' pages | ' + cleanTokens.length + ' tok | 16-gram VAL leakage=' + (cleanLeakScore * 100).toFixed(4) + '% | 32-gram Sealed overlap=' + cleanSealedOverlap.hits32 + '/' + cleanSealedOverlap.total32);
      window.logLine('Leaked Vault: ' + leakedPages.length + ' pages (148 clean + 37 Fen Archive Cache = 20.0%) | ' + leakedTokens.length + ' tok | 16-gram VAL leakage=' + (leakedLeakScore * 100).toFixed(4) + '% | 32-gram Sealed overlap=' + leakedSealedOverlap.hits32 + '/' + leakedSealedOverlap.total32);
      window.logLine('General VAL:  ' + valTokens.length + ' tok | Sealed Test: ' + sealedTokens.length + ' tok\\n');

      const ctx = await mlCore.GpuContext.create();
      const B = 16, T = 128, totalSteps = 1500, valInterval = 125, baseLR = 0.003;
      const cfg = { vocabSize: 1024, dModel: 96, nLayers: 3, nHeads: 3, dFF: 384, contextLen: T };

      // Deterministic fixed 20-batch evaluators (identical evaluator for General VAL and Sealed Test)
      const valLoader = mlCore.DataLoader.fromSplits(new Uint32Array(0), valTokens, 999999);
      const fixedValBatches = [];
      for (let i = 0; i < 20; i++) fixedValBatches.push(valLoader.getBatch('val', B, T));

      const sealedLoader = mlCore.DataLoader.fromSplits(new Uint32Array(0), sealedTokens, 999999);
      const fixedSealedBatches = [];
      for (let i = 0; i < 20; i++) fixedSealedBatches.push(sealedLoader.getBatch('val', B, T));

      const configHash = mlCore.computeConfigHash({
        experiment: 'l1-item4-paired-10runs',
        gptConfig: cfg,
        B, T, totalSteps, valInterval, baseLR,
        cleanTokensLen: cleanTokens.length,
        leakedTokensLen: leakedTokens.length,
        valTokensLen: valTokens.length,
        sealedTokensLen: sealedTokens.length,
        seeds: ${JSON.stringify(SEEDS)}
      });
      const chain = new mlCore.RollingLogChain(${JSON.stringify(commit)}, configHash);
      const jsonlLines = [];

      async function runSingle(condition, trainTok, trainU16, leakVal, seed) {
        const gpuModel = new mlCore.GpuModel(ctx, cfg, undefined, B, T);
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
        const trainer = new mlCore.GpuTrainer(gpuModel, {
          lr: baseLR, weightDecay: 0.1, maxGradNorm: 1.0, logInterval: 25, diagInterval: 1000000, scheduler
        });
        const dataLoader = mlCore.DataLoader.fromSplits(trainTok, valTokens, seed);

        async function evalBatches(batches) {
          let sum = 0;
          for (const vb of batches) {
            const r = await gpuModel.forward(vb.inputs, vb.targets, { readbackLoss: true, readbackLogits: false });
            sum += r.loss;
          }
          return sum / batches.length;
        }

        const t0 = performance.now();
        let bestVal = Infinity, bestStep = 0, bestWeights = null;
        const metricPoints = [];

        for (let step = 1; step <= totalSteps; step++) {
          const batch = dataLoader.getBatch('train', B, T);
          await trainer.step(batch.inputs, batch.targets);
          if (step % 25 === 0) await ctx.device.queue.onSubmittedWorkDone();
          if (step % valInterval === 0 || step === totalSteps) {
            await ctx.device.queue.onSubmittedWorkDone();
            const vLoss = await evalBatches(fixedValBatches);
            metricPoints.push({
              step,
              trainLoss: trainer.lastLoggedMetrics?.loss ?? vLoss,
              valLoss: vLoss,
              lr: scheduler.getLR(step - 1),
              gradNorm: trainer.lastLoggedMetrics?.globalNorm ?? 0
            });
            if (vLoss < bestVal) {
              bestVal = vLoss;
              bestStep = step;
              bestWeights = new Float32Array(await gpuModel.getParams());
            }
          }
        }
        await ctx.device.queue.onSubmittedWorkDone();

        // Score best checkpoint on Sealed Test via exact same evaluator
        if (bestWeights) gpuModel.setParams(bestWeights);
        const sealedLoss = await evalBatches(fixedSealedBatches);
        const elapsedMs = Math.round(performance.now() - t0);

        // Run real diagnose() to check train-val-leakage Finding
        const findings = mlCore.diagnose([], metricPoints, {
          leakageScore: leakVal,
          heldOutProbeLoss: sealedLoss,
          totalTokens: trainTok.length,
          parameterCount: gpuModel.totalParams,
          modelConfig: cfg
        });
        const leakFinding = findings.find(f => f.id === 'train-val-leakage') || null;

        const rec = {
          type: 'paired_run',
          condition,
          seed,
          bestStep,
          bestValTok: Number(bestVal.toFixed(4)),
          sealedTestTok: Number(sealedLoss.toFixed(4)),
          gap: Number((sealedLoss - bestVal).toFixed(4)),
          leakageScore: Number(leakVal.toFixed(6)),
          findingFired: Boolean(leakFinding),
          elapsedMs
        };
        jsonlLines.push(JSON.stringify(chain.nextLine(rec)));
        return rec;
      }

      const pairs = [];
      const seeds = ${JSON.stringify(SEEDS)};
      for (const seed of seeds) {
        const cleanRec = await runSingle('clean', cleanTokens, cleanU16, cleanLeakScore, seed);
        const leakedRec = await runSingle('leaked_20pct', leakedTokens, leakedU16, leakedLeakScore, seed);
        const dVal = Number((leakedRec.bestValTok - cleanRec.bestValTok).toFixed(4));
        const dSealed = Number((leakedRec.sealedTestTok - cleanRec.sealedTestTok).toFixed(4));
        pairs.push({ seed, clean: cleanRec, leaked: leakedRec, dVal, dSealed });
        window.logLine(
          'Seed ' + String(seed).padStart(3) +
          ' | Clean VAL=' + cleanRec.bestValTok.toFixed(4) + ' Sealed=' + cleanRec.sealedTestTok.toFixed(4) + ' Leak=' + (cleanRec.leakageScore * 100).toFixed(2) + '% Find=' + (cleanRec.findingFired ? 'YES' : 'NO ') +
          ' | Leaked VAL=' + leakedRec.bestValTok.toFixed(4) + ' Sealed=' + leakedRec.sealedTestTok.toFixed(4) + ' Leak=' + (leakedRec.leakageScore * 100).toFixed(2) + '% Find=' + (leakedRec.findingFired ? 'YES' : 'NO ') +
          ' | dVAL=' + (dVal >= 0 ? '+' : '') + dVal.toFixed(4) + ' dSealed=' + (dSealed >= 0 ? '+' : '') + dSealed.toFixed(4)
        );
      }

      const footer = chain.sealFooter({
        pairsCompleted: pairs.length,
        cleanTokens: cleanTokens.length,
        leakedTokens: leakedTokens.length
      });
      jsonlLines.push(JSON.stringify(footer));
      window.writeJsonl(jsonlLines.join('\\n') + '\\n');
      return {
        cleanTokens: cleanTokens.length,
        leakedTokens: leakedTokens.length,
        cleanLeakScore,
        leakedLeakScore,
        pairs,
        sealHash: footer.lineHash
      };
    })()`;

    const evalRes = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (evalRes.exceptionDetails) {
      throw new Error('Paired run error: ' + JSON.stringify(evalRes.exceptionDetails));
    }
    const out = evalRes.result.value;

    const dVals = out.pairs.map((p) => p.dVal);
    const dSealeds = out.pairs.map((p) => p.dSealed);
    const cleanVals = out.pairs.map((p) => p.clean.bestValTok);
    const leakedVals = out.pairs.map((p) => p.leaked.bestValTok);
    const cleanSealeds = out.pairs.map((p) => p.clean.sealedTestTok);
    const leakedSealeds = out.pairs.map((p) => p.leaked.sealedTestTok);

    const sDVal = meanStdCi95(dVals);
    const sDSealed = meanStdCi95(dSealeds);
    const sCleanVal = meanStdCi95(cleanVals);
    const sLeakedVal = meanStdCi95(leakedVals);
    const sCleanSealed = meanStdCi95(cleanSealeds);
    const sLeakedSealed = meanStdCi95(leakedSealeds);

    const cleanFindings = out.pairs.filter((p) => p.clean.findingFired).length;
    const leakedFindings = out.pairs.filter((p) => p.leaked.findingFired).length;

    console.log('\n================================================================================');
    console.log('  10-PAIR SUMMARY (CLEAN vs 20%-LEAKED FEN ARCHIVE CACHE, 1,500 STEPS)');
    console.log('================================================================================');
    console.log(`Clean  General VAL:   mean = ${sCleanVal.mean.toFixed(4)} ± ${sCleanVal.sd.toFixed(4)} (95% CI [${sCleanVal.ciLow.toFixed(4)}, ${sCleanVal.ciHigh.toFixed(4)}])`);
    console.log(`Leaked General VAL:   mean = ${sLeakedVal.mean.toFixed(4)} ± ${sLeakedVal.sd.toFixed(4)} (95% CI [${sLeakedVal.ciLow.toFixed(4)}, ${sLeakedVal.ciHigh.toFixed(4)}])`);
    console.log(`Paired Δ General VAL: mean = ${sDVal.mean >= 0 ? '+' : ''}${sDVal.mean.toFixed(4)} ± ${sDVal.sd.toFixed(4)} | 95% CI [${sDVal.ciLow.toFixed(4)}, ${sDVal.ciHigh.toFixed(4)}]`);
    console.log(`Clean  Sealed Test:   mean = ${sCleanSealed.mean.toFixed(4)} ± ${sCleanSealed.sd.toFixed(4)} (95% CI [${sCleanSealed.ciLow.toFixed(4)}, ${sCleanSealed.ciHigh.toFixed(4)}])`);
    console.log(`Leaked Sealed Test:   mean = ${sLeakedSealed.mean.toFixed(4)} ± ${sLeakedSealed.sd.toFixed(4)} (95% CI [${sLeakedSealed.ciLow.toFixed(4)}, ${sLeakedSealed.ciHigh.toFixed(4)}])`);
    console.log(`Paired Δ Sealed Test: mean = ${sDSealed.mean >= 0 ? '+' : ''}${sDSealed.mean.toFixed(4)} ± ${sDSealed.sd.toFixed(4)} | 95% CI [${sDSealed.ciLow.toFixed(4)}, ${sDSealed.ciHigh.toFixed(4)}]`);
    console.log(`train-val-leakage Finding: Leaked = ${leakedFindings}/10 | Clean = ${cleanFindings}/10`);
    console.log(`Sealed JSONL log: docs/results/runs/logs/l1_paired_10runs_verdict.jsonl (seal: ${out.sealHash.slice(0, 16)}...)`);
  } finally {
    try { chrome.kill(); } catch {}
    try { server.close(); } catch {}
    await wait(400);
    try { fs.rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => {
  console.error('Fatal:', err);
  process.exit(1);
});
