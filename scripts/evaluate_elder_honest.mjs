import { spawn } from 'node:child_process';
import * as fs from 'fs';
import * as path from 'path';
import http from 'http';

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const DEBUG_PORT = 9223;
const PROFILE_DIR = path.resolve('scratch/chrome_gpu_elder_' + Date.now());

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
  console.log('  EVALUATING SHIPPED ELDER-H ON GENERAL VAL AND 50 TRAIN BATCHES');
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

  const evalScript = `(async () => {
    try {
      const mlCore = window.__mlCore;
      const ctx = await mlCore.GpuContext.create();

      // 1. Load Elder Checkpoint
      const elder = await mlCore.loadElderCheckpoint('/assets/elder_preset_s.bin');
      const manifest = elder.manifest;
      const weights = elder.weights;

      // 2. Load Tokens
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

      const elderConfig = {
        vocabSize: 1024,
        dModel: 128,
        nLayers: 4,
        nHeads: 4,
        dFF: 512,
        contextLen: 128
      };

      const gpuModel = new mlCore.GpuModel(ctx, elderConfig, undefined, B, T);
      gpuModel.setParams(weights);

      // --- Eval 1: General VAL (all 214,980 tokens with stride 128) ---
      // Number of complete stride-128 blocks
      const numBlocks = Math.floor((valTokens.length - 1) / T); // 214980 - 1 / 128 = 1679 blocks
      let totalLoss = 0;
      let evaluatedBlocks = 0;

      for (let i = 0; i < numBlocks; i += B) {
        const batchBlocks = Math.min(B, numBlocks - i);
        const inputs = new Uint32Array(B * T);
        const targets = new Uint32Array(B * T);

        for (let b = 0; b < batchBlocks; b++) {
          const off = (i + b) * T;
          inputs.set(valTokens.subarray(off, off + T), b * T);
          targets.set(valTokens.subarray(off + 1, off + T + 1), b * T);
        }

        const res = await gpuModel.forward(inputs, targets, { readbackLoss: true, readbackLogits: false });
        totalLoss += res.loss * batchBlocks;
        evaluatedBlocks += batchBlocks;
      }

      const generalValLoss = totalLoss / evaluatedBlocks;

      // --- Eval 2: 50 TRAIN batches (B=16, T=128) using exact SAME forward function ---
      const trainRng = new mlCore.Xoshiro128StarStar(999);
      const maxTrainOffset = trainTokens.length - T - 1;
      let train50LossSum = 0;

      for (let tb = 0; tb < 50; tb++) {
        const inputs = new Uint32Array(B * T);
        const targets = new Uint32Array(B * T);
        for (let b = 0; b < B; b++) {
          const off = Math.floor(trainRng.nextFloat() * maxTrainOffset);
          inputs.set(trainTokens.subarray(off, off + T), b * T);
          targets.set(trainTokens.subarray(off + 1, off + T + 1), b * T);
        }

        const res = await gpuModel.forward(inputs, targets, { readbackLoss: true, readbackLogits: false });
        train50LossSum += res.loss;
      }

      const train50Loss = train50LossSum / 50;

      return {
        success: true,
        manifestValLoss: manifest.valLoss,
        manifestTrainLoss: manifest.trainLoss,
        totalParams: gpuModel.totalParams,
        valTokensCount: valTokens.length,
        evaluatedBlocks,
        evaluatedTokens: evaluatedBlocks * T,
        stride: T,
        T,
        B,
        measuredGeneralValLoss: generalValLoss,
        measured50TrainLoss: train50Loss
      };
    } catch (e) {
      return { success: false, error: e.message, stack: e.stack };
    }
  })()`;

  console.log('Executing evaluation in WebGPU browser context...');
  const res = await send('Runtime.evaluate', {
    expression: evalScript,
    awaitPromise: true,
    returnByValue: true
  });

  console.log('Result:', JSON.stringify(res.result?.value, null, 2));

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
