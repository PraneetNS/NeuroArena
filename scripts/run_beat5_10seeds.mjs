/**
 * Authentic 10-Seed Beat 5 WebGPU Runner (174k Vault, 1,500 steps, val every 125).
 * Writes genuine worker JSONL logs live to docs/results/runs/logs/beat5_174k_1500_seed*.jsonl
 * with a rolling SHA-256 chain (prevHash + payload), worker commit, configHash, and sealing footer.
 *
 * Flags:
 *   --seeds 42,101    Run only the listed seeds
 *   --repro-only      Do not write log files; emit REPRO_RESULT_JSON lines for ledger verification
 */

import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const HTTP_PORT = 3096 + Math.floor(Math.random() * 400);
const DEBUG_PORT = 9229 + Math.floor(Math.random() * 400);
const PROFILE_DIR = path.resolve('scratch/chrome_gpu_beat5_auth_' + Date.now() + '_' + Math.floor(Math.random() * 10000));
const VAL_CPT = 2.3106568052842125;

function parseCliArgs() {
  const argv = process.argv.slice(2);
  let seeds = [42, 101, 202, 303, 404, 505, 606, 707, 808, 909];
  let reproOnly = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--seeds' && argv[i + 1]) {
      seeds = argv[++i].split(',').map(s => Number(s.trim())).filter(n => Number.isFinite(n));
    } else if (argv[i].startsWith('--seeds=')) {
      seeds = argv[i].slice('--seeds='.length).split(',').map(s => Number(s.trim())).filter(n => Number.isFinite(n));
    } else if (argv[i] === '--repro-only') {
      reproOnly = true;
    }
  }
  return { seeds, reproOnly };
}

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

function wait(ms) { return new Promise(r => setTimeout(r, ms)); }
function getJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => resolve(JSON.parse(data)));
    }).on('error', reject);
  });
}

async function main() {
  const { seeds, reproOnly } = parseCliArgs();
  const workerCommit = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim();
  console.log('========================================================================');
  console.log(`  AUTHENTIC BEAT 5 ON 174k VAULT (${seeds.length} SEEDS, 1500 STEPS, ROLLING SHA-256 CHAIN)`);
  console.log(`  Commit: ${workerCommit} | Mode: ${reproOnly ? 'REPRODUCE-ONLY' : 'WRITE-LOGS'}`);
  console.log('========================================================================\n');

  const vault174kBigram = 4.5195;
  const vault174kTrigram = 4.3125;
  const logsDir = path.resolve('docs/results/runs/logs');
  if (!reproOnly) fs.mkdirSync(logsDir, { recursive: true });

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
      try { v = await getJson(`http://127.0.0.1:${DEBUG_PORT}/json/version`); if (v?.webSocketDebuggerUrl) break; } catch {}
      await wait(200);
    }
    const ws = new WebSocket(v.webSocketDebuggerUrl);
    await new Promise(r => ws.onopen = r);
    const target = await new Promise(res => {
      ws.send(JSON.stringify({ id: 1, method: 'Target.createTarget', params: { url: `http://127.0.0.1:${HTTP_PORT}/?direct=1` } }));
      ws.onmessage = (e) => { const d = JSON.parse(e.data); if (d.id === 1) res(d.result); };
    });
    const pageWs = new WebSocket(`ws://127.0.0.1:${DEBUG_PORT}/devtools/page/${target.targetId}`);
    await new Promise(r => pageWs.onopen = r);

    let msgId = 10;
    const pending = new Map();
    pageWs.onmessage = (e) => {
      const d = JSON.parse(e.data);
      if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
      else if (d.method === 'Runtime.bindingCalled') {
        if (d.params.name === 'writeBeat5Log') {
          const { filename, content } = JSON.parse(d.params.payload);
          fs.writeFileSync(path.join(logsDir, filename), content, 'utf8');
        }
      }
    };
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const id = msgId++;
      pending.set(id, (res) => res.error ? reject(new Error(JSON.stringify(res.error))) : resolve(res.result));
      pageWs.send(JSON.stringify({ id, method, params }));
    });

    await send('Runtime.enable');
    await send('Runtime.addBinding', { name: 'writeBeat5Log' });

    for (let i = 0; i < 60; i++) {
      await wait(250);
      const chk = await send('Runtime.evaluate', { expression: 'typeof window.__mlCore !== "undefined"', returnByValue: true });
      if (chk.result?.value === true) break;
    }

    console.log('| Seed | Best Val | Best Step | Final Val | Wall ms | Bigram Gate | Status | Chain Seal |');
    console.log('--------------------------------------------------------------------------------------------');

    for (const seed of seeds) {
      const expr = `(async () => {
        const mlCore = window.__mlCore;
        const ctx = await mlCore.GpuContext.create();
        const [trainRes, valRes] = await Promise.all([
          fetch('/assets/train_tokens_174k.bin'),
          fetch('/assets/val_tokens_215k.bin')
        ]);
        const trainTokens = new Uint32Array(new Uint16Array(await trainRes.arrayBuffer()));
        const valTokens = new Uint32Array(new Uint16Array(await valRes.arrayBuffer()));

        const B = 16, T = 128, totalSteps = 1500, valInterval = 125, baseLR = 0.003;
        const seed = ${seed};
        const cfg = { vocabSize: 1024, dModel: 96, nLayers: 3, nHeads: 3, dFF: 384, contextLen: 128 };
        const configHash = mlCore.computeConfigHash({
          model: 'Scout',
          gptConfig: cfg,
          batchSize: B,
          contextLen: T,
          totalSteps,
          valInterval,
          valBatches: 20,
          lr: baseLR,
          minLR: baseLR * 0.1,
          warmupSteps: 100,
          weightDecay: 0.1,
          maxGradNorm: 1.0,
          seed,
          tokenizerVersion: 'bpe1024-v2',
          trainTokensLen: trainTokens.length,
          valTokensLen: valTokens.length
        });
        const chain = new mlCore.RollingLogChain(${JSON.stringify(workerCommit)}, configHash);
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
        const tStart = performance.now();
        const logLines = [];
        const trainer = new mlCore.GpuTrainer(gpuModel, {
          lr: baseLR,
          weightDecay: 0.1,
          maxGradNorm: 1.0,
          logInterval: 25,
          diagInterval: 1000000,
          scheduler,
          onLog: (m) => {
            logLines.push(JSON.stringify(chain.nextLine({
              type: 'train',
              step: m.step,
              trainLoss: Number(m.loss.toFixed(4)),
              lr: Number(m.lr.toFixed(6)),
              elapsedMs: Math.round(performance.now() - tStart),
              gradNorm: Number(m.globalNorm.toFixed(4))
            })));
          }
        });

        const dataLoader = mlCore.DataLoader.fromSplits(trainTokens, valTokens, seed);
        const valLoader = mlCore.DataLoader.fromSplits(trainTokens, valTokens, 999999);
        const fixedValBatches = [];
        for (let i = 0; i < 20; i++) fixedValBatches.push(valLoader.getBatch('val', B, T));

        let bestVal = Infinity, bestStep = 0, finalVal = 0;
        for (let step = 1; step <= totalSteps; step++) {
          const batch = dataLoader.getBatch('train', B, T);
          await trainer.step(batch.inputs, batch.targets);
          if (step % 25 === 0) await ctx.device.queue.onSubmittedWorkDone();
          if (step % valInterval === 0 || step === totalSteps) {
            await ctx.device.queue.onSubmittedWorkDone();
            let sum = 0;
            for (const vb of fixedValBatches) {
              const r = await gpuModel.forward(vb.inputs, vb.targets, { readbackLoss: true, readbackLogits: false });
              sum += r.loss;
            }
            const vTok = sum / fixedValBatches.length;
            const vChar = vTok / ${VAL_CPT};
            const ppl = Math.exp(vTok);
            finalVal = vTok;
            if (vTok < bestVal) { bestVal = vTok; bestStep = step; }
            logLines.push(JSON.stringify(chain.nextLine({
              type: 'val',
              step,
              valLossTok: Number(vTok.toFixed(4)),
              valLossChar: Number(vChar.toFixed(4)),
              perplexity: Number(ppl.toFixed(2)),
              elapsedMs: Math.round(performance.now() - tStart)
            })));
          }
        }
        await ctx.device.queue.onSubmittedWorkDone();
        const wallMs = Math.round(performance.now() - tStart);
        const footer = chain.sealFooter({
          seed,
          totalSteps,
          bestValTok: Number(bestVal.toFixed(4)),
          bestStep,
          finalValTok: Number(finalVal.toFixed(4)),
          finalValChar: Number((finalVal / ${VAL_CPT}).toFixed(4)),
          wallClockMs: wallMs
        });
        logLines.push(JSON.stringify(footer));
        if (${!reproOnly}) {
          window.writeBeat5Log(JSON.stringify({
            filename: 'beat5_174k_1500_seed' + seed + '.jsonl',
            content: logLines.join('\\n') + '\\n'
          }));
        }
        return { seed, bestVal, bestStep, finalVal, wallMs, configHash, chainSealHash: footer.lineHash };
      })()`;

      const res = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (res.exceptionDetails) throw new Error(JSON.stringify(res.exceptionDetails));
      const r = res.result.value;
      const status = r.bestVal < vault174kTrigram ? 'PASS (Tri)' : r.bestVal < vault174kBigram ? 'PASS (Bi)' : 'FAIL';
      console.log(`| ${String(r.seed).padStart(4)} |  ${r.bestVal.toFixed(4)}  |    ${String(r.bestStep).padStart(4)}   |   ${r.finalVal.toFixed(4)}  | ${String(r.wallMs).padStart(7)} |    ${vault174kBigram.toFixed(4)}   | ${status.padEnd(10)} | ${r.chainSealHash.slice(0, 10)} |`);
      if (reproOnly) {
        console.log('REPRO_RESULT_JSON:' + JSON.stringify(r));
      }
    }
  } finally {
    try { chrome.kill(); } catch {}
    try { server.close(); } catch {}
    try { fs.rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch {}
  }
}

main().catch(err => { console.error(err); process.exit(1); });
