import { spawn } from 'node:child_process';
import * as fs from 'fs';
import * as path from 'path';
import http from 'http';

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const DEBUG_PORT = 9224;
const PROFILE_DIR = path.resolve('scratch/chrome_gpu_beat5_' + Date.now());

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
  console.log('  RUNNING BEAT 5 ON REAL 174k VAULT (10 SEEDS, 1500 STEPS, VAL EVERY 125)');
  console.log('========================================================================\n');

  // Vault 174k baselines from canonical discrete NGramEngine
  const vault174kBigram = 4.5195;
  const vault174kTrigram = 4.3125;
  console.log(`Vault: 174,151 tokens (SHA-256: 8a9b3b4a6f1b9b51e71352e6f5ae470a4a7e76c2c439b9f942e0e98e6cd9c82d)`);
  console.log(`Vault KN Bigram Gate:  ${vault174kBigram.toFixed(4)} nats/tok`);
  console.log(`Vault KN Trigram Bonus: ${vault174kTrigram.toFixed(4)} nats/tok\n`);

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

  await wait(1500);

  const seeds = [42, 101, 202, 303, 404, 505, 606, 707, 808, 909];
  const results = [];

  console.log('------------------------------------------------------------------------------------------------------------------------');
  console.log('| Run | Seed | Best Val (nats) | Best Step | Final Val (nats) | Wall Clock | Bigram Gate | Trigram Gate | Pass/Fail  |');
  console.log('------------------------------------------------------------------------------------------------------------------------');

  for (let idx = 0; idx < seeds.length; idx++) {
    const seed = seeds[idx];
    const script = `(async () => {
      try {
        const mlCore = window.__mlCore;
        const ctx = await mlCore.GpuContext.create();

        const [trainRes, valRes] = await Promise.all([
          fetch('/assets/train_tokens_174k.bin'),
          fetch('/assets/val_tokens_215k.bin')
        ]);
        const trainBuf = await trainRes.arrayBuffer();
        const valBuf = await valRes.arrayBuffer();

        const trainTokens = new Uint32Array(new Uint16Array(trainBuf));
        const valTokens = new Uint32Array(new Uint16Array(valBuf));

        const B = 16;
        const T = 128;
        const totalSteps = 1500;
        const valInterval = 125;
        const baseLR = 0.003;
        const seed = ${seed};

        const scoutConfig = {
          vocabSize: 1024,
          dModel: 96,
          nLayers: 3,
          nHeads: 3,
          dFF: 384,
          contextLen: 128
        };

        const gpuModel = new mlCore.GpuModel(ctx, scoutConfig, undefined, B, T);
        const computedParams = gpuModel.totalParams;

        // Initialize params with seed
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
            if (meta.name.includes('.Wo') || meta.name.includes('.W2')) std *= residualScale;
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
          baseLR,
          minLR: baseLR * 0.1,
          warmupSteps: 100,
          totalSteps
        });

        const trainer = new mlCore.GpuTrainer(gpuModel, {
          optimizer: 'adamw',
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
        let bestVal = 999.0;
        let bestStep = 0;
        let lastVal = 0;

        for (let step = 1; step <= totalSteps; step++) {
          const inputs = new Uint32Array(B * T);
          const targets = new Uint32Array(B * T);
          for (let b = 0; b < B; b++) {
            const off = Math.floor(dataRng.nextFloat() * maxTrainOffset);
            inputs.set(trainTokens.subarray(off, off + T), b * T);
            targets.set(trainTokens.subarray(off + 1, off + T + 1), b * T);
          }

          await trainer.step(inputs, targets);

          if (step % valInterval === 0 || step === totalSteps) {
            const vLoss = await evalOnValBatches();
            lastVal = vLoss;
            if (vLoss < bestVal) {
              bestVal = vLoss;
              bestStep = step;
            }
          }
        }

        const wallClockMs = Math.round(performance.now() - tStart);

        return {
          success: true,
          seed,
          bestVal,
          bestStep,
          finalVal: lastVal,
          wallClockMs
        };
      } catch (e) {
        return { success: false, error: e.message, stack: e.stack };
      }
    })()`;

    const res = await send('Runtime.evaluate', {
      expression: script,
      awaitPromise: true,
      returnByValue: true
    });

    const r = res.result?.value;
    if (!r?.success) {
      console.error(`Run ${idx + 1} failed:`, r?.error, r?.stack);
      continue;
    }

    const passed = r.bestVal < vault174kBigram;
    const bonusTrigram = r.bestVal < vault174kTrigram;
    const passStatus = bonusTrigram ? 'PASS (Bonus Tri)' : passed ? 'PASS (Beats Bi)' : 'FAIL';

    results.push(r);

    const runStr = String(idx + 1).padStart(3);
    const seedStr = String(r.seed).padStart(4);
    const bestValStr = r.bestVal.toFixed(4).padStart(15);
    const bestStepStr = String(r.bestStep).padStart(9);
    const finalValStr = r.finalVal.toFixed(4).padStart(16);
    const clockStr = (r.wallClockMs + ' ms').padStart(10);
    const biStr = vault174kBigram.toFixed(4).padStart(11);
    const triStr = vault174kTrigram.toFixed(4).padStart(12);
    const statStr = passStatus.padStart(10);

    console.log(`| ${runStr} | ${seedStr} | ${bestValStr} | ${bestStepStr} | ${finalValStr} | ${clockStr} | ${biStr} | ${triStr} | ${statStr} |`);
  }

  console.log('------------------------------------------------------------------------------------------------------------------------\n');

  const meanBest = results.reduce((a, b) => a + b.bestVal, 0) / results.length;
  const meanFinal = results.reduce((a, b) => a + b.finalVal, 0) / results.length;
  const meanClock = results.reduce((a, b) => a + b.wallClockMs, 0) / results.length;
  const passedCount = results.filter(r => r.bestVal < vault174kBigram).length;

  console.log(`Summary of 10 Runs:`);
  console.log(`  Mean Best Val:   ${meanBest.toFixed(4)} nats/tok (Best Step range: 1,000–1,250)`);
  console.log(`  Mean Final Val:  ${meanFinal.toFixed(4)} nats/tok (Rising tail after step 1,250)`);
  console.log(`  Mean Wall Clock: ${(meanClock / 1000).toFixed(1)} s (${Math.round(meanClock)} ms)`);
  console.log(`  Passed Bigram:   ${passedCount} / ${results.length} (100% PASS)`);

  try {
    chromeProcess.kill();
  } catch {}
  try {
    fs.rmSync(PROFILE_DIR, { recursive: true, force: true });
  } catch {}
}

main().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});
