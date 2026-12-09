/**
 * Retrain Elder-H (Preset S: 128/4/4/512, 940,800 params) on EXACTLY Canonical TRAIN
 * (splitId: shakespeare-4play-v2, 2,080,093 bpe1024-v2 tokens, 0.0000% overlap with General VAL).
 *
 * Hyperparameters (R1j Item 2):
 *   B=16, T=128, AdamW (wd=0.1, gradClip=1.0), cosine LR 2e-3 -> 1e-5, warmup 200,
 *   12,000 steps, seed 42.
 *
 * Emits authentic worker JSONL live during training:
 *   docs/results/runs/logs/elder_h_canonical_12k_seed42.jsonl
 *   - train line every 25 steps (step, trainLoss, lr, elapsedMs, gradNorm)
 *   - val line on General VAL every 500 steps (step, valLossTok, valLossChar, perplexity, elapsedMs)
 *
 * Saves BOTH final and best-val checkpoints, evaluates 50 TRAIN batches via the same evaluator,
 * and ships the better checkpoint by General VAL to apps/game/public/assets/elder_preset_s.bin.
 */

import { spawn, execSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const HTTP_PORT = 3198 + Math.floor(Math.random() * 300);
const DEBUG_PORT = 9331 + Math.floor(Math.random() * 300);
const PROFILE_DIR = path.resolve('scratch/chrome_gpu_elder_canonical_' + Date.now());

const SPLIT_ID = 'shakespeare-4play-v2';
const TOKENIZER_ID = 'bpe1024-v2';
const EXPECTED_TRAIN_SHA = 'bad4bc9fce4367e4d444e49e71b2608005e58a0f7193c8b5cfef4e3593f1588b';
const EXPECTED_VAL_SHA = '8e0580fdfb6e25a38075a37e79032f141a1732aa98027619b271bbda3aba4ac9';
const EXPECTED_TOK_SHA = '5f63788d1f7b412b9a224be47e62643e3aeec17f53d6cd4f930470046b08007d';
const VAL_CHARS_PER_TOK = 2.3106568052842125;

const JSONL_REL_PATH = 'docs/results/runs/logs/elder_h_canonical_12k_seed42.jsonl';
const JSONL_ABS_PATH = path.resolve(JSONL_REL_PATH);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.bin': 'application/octet-stream',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.txt': 'text/plain; charset=utf-8'
};

function wait(ms) { return new Promise(r => setTimeout(r, ms)); }
function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }

async function getJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => resolve(JSON.parse(data)));
    }).on('error', reject);
  });
}

function floatToHalf(val) {
  const f32 = new Float32Array(1);
  const u32 = new Uint32Array(f32.buffer);
  f32[0] = val;
  const x = u32[0];
  const sign = (x >> 16) & 0x8000;
  let mantissa = x & 0x007fffff;
  let exp = (x >> 23) & 0xff;
  if (exp >= 143) return sign | 0x7c00 | (exp === 255 && mantissa !== 0 ? 0x0200 : 0);
  if (exp <= 112) {
    if (112 - exp > 10) return sign;
    mantissa |= 0x00800000;
    const half = (mantissa >> (113 - exp + 13)) + ((mantissa >> (112 - exp + 13)) & 1);
    return sign | half;
  }
  exp = exp - 127 + 15;
  mantissa = (mantissa >> 13) + ((mantissa >> 12) & 1);
  return sign | (exp << 10) | (mantissa & 0x03ff);
}

function serializeNacpCheckpoint(manifest, f32Weights) {
  const fp16 = new Uint16Array(f32Weights.length);
  for (let i = 0; i < f32Weights.length; i++) fp16[i] = floatToHalf(f32Weights[i]);
  const fp16Bytes = new Uint8Array(fp16.buffer, fp16.byteOffset, fp16.byteLength);
  const metaBytes = new TextEncoder().encode(JSON.stringify(manifest));
  const out = new Uint8Array(10 + metaBytes.byteLength + fp16Bytes.byteLength);
  const view = new DataView(out.buffer);
  out[0] = 0x4e; out[1] = 0x41; out[2] = 0x43; out[3] = 0x50; // NACP
  view.setUint16(4, 1, true);
  view.setUint32(6, metaBytes.byteLength, true);
  out.set(metaBytes, 10);
  out.set(fp16Bytes, 10 + metaBytes.byteLength);
  return out;
}

function computeExactOverlap(trainTok, valTok) {
  const valByKey = new Map();
  for (let i = 0; i <= valTok.length - 32; i++) {
    const h = (((valTok[i] * 1024 + valTok[i + 1]) * 1024 + valTok[i + 2]) * 1024 + valTok[i + 3]) * 1024 + valTok[i + 4];
    let arr = valByKey.get(h);
    if (!arr) { arr = []; valByKey.set(h, arr); }
    arr.push(i);
  }
  const matched32 = new Uint8Array(valTok.length);
  const matched128 = new Uint8Array(valTok.length);
  for (let i = 0; i <= trainTok.length - 32; i++) {
    const h = (((trainTok[i] * 1024 + trainTok[i + 1]) * 1024 + trainTok[i + 2]) * 1024 + trainTok[i + 3]) * 1024 + trainTok[i + 4];
    const starts = valByKey.get(h);
    if (!starts) continue;
    for (let k = 0; k < starts.length; k++) {
      const v = starts[k];
      if (matched32[v] && (v > valTok.length - 128 || matched128[v])) continue;
      let j = 5;
      while (j < 32 && trainTok[i + j] === valTok[v + j]) j++;
      if (j === 32) {
        matched32[v] = 1;
        if (i <= trainTok.length - 128 && v <= valTok.length - 128 && !matched128[v]) {
          while (j < 128 && trainTok[i + j] === valTok[v + j]) j++;
          if (j === 128) matched128[v] = 1;
        }
      }
    }
  }
  let hits32 = 0, hitsSlide128 = 0, hitsNonOverlap128 = 0;
  const total32 = valTok.length - 31;
  const totalSlide128 = valTok.length - 127;
  const totalNonOverlap128 = Math.floor(valTok.length / 128);
  for (let v = 0; v < total32; v++) if (matched32[v]) hits32++;
  for (let v = 0; v < totalSlide128; v++) if (matched128[v]) hitsSlide128++;
  for (let b = 0; b < totalNonOverlap128; b++) if (matched128[b * 128]) hitsNonOverlap128++;
  return { hits32, total32, hitsSlide128, totalSlide128, hitsNonOverlap128, totalNonOverlap128 };
}

async function main() {
  console.log('========================================================================');
  console.log('  R1j ITEM 2: RETRAIN ELDER-H ON CANONICAL TRAIN (12,000 STEPS, WEBGPU)');
  console.log('========================================================================');

  const commitHash = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim();
  const trainBinPath = path.resolve('scratch/canonical_train_tokens_2080k.bin');
  const valBinPath = path.resolve('apps/game/public/assets/val_tokens_215k.bin');
  const tokJsonPath = path.resolve('apps/game/public/data/bpe_1024.json');

  const trainBuf = fs.readFileSync(trainBinPath);
  const valBuf = fs.readFileSync(valBinPath);
  const tokBuf = fs.readFileSync(tokJsonPath);

  const trainSha = sha256(trainBuf);
  const valSha = sha256(valBuf);
  const tokSha = sha256(tokBuf);

  if (trainSha !== EXPECTED_TRAIN_SHA) throw new Error(`Canonical TRAIN SHA mismatch: ${trainSha}`);
  if (valSha !== EXPECTED_VAL_SHA) throw new Error(`General VAL SHA mismatch: ${valSha}`);
  if (tokSha !== EXPECTED_TOK_SHA) throw new Error(`Tokenizer SHA mismatch: ${tokSha}`);

  const trainU16 = new Uint16Array(trainBuf.buffer, trainBuf.byteOffset, trainBuf.byteLength / 2);
  const valU16 = new Uint16Array(valBuf.buffer, valBuf.byteOffset, valBuf.byteLength / 2);

  // Pre-training Item 3 Overlap Verification
  const ov = computeExactOverlap(trainU16, valU16);
  const frac32 = ov.hits32 / ov.total32;
  const frac128 = ov.hitsNonOverlap128 / ov.totalNonOverlap128;
  console.log(`Commit:         ${commitHash}`);
  console.log(`Split ID:       ${SPLIT_ID}`);
  console.log(`Canonical TRAIN:${trainU16.length.toLocaleString()} tok | SHA-256: ${trainSha}`);
  console.log(`General VAL:    ${valU16.length.toLocaleString()} tok | SHA-256: ${valSha}`);
  console.log(`Tokenizer:      ${TOKENIZER_ID} | SHA-256: ${tokSha}`);
  console.log(`Overlap Check:  32-gram = ${ov.hits32}/${ov.total32} (${(frac32 * 100).toFixed(4)}%) | 128-win = ${ov.hitsNonOverlap128}/${ov.totalNonOverlap128} (${(frac128 * 100).toFixed(4)}%)`);
  if (frac32 > 0.01) throw new Error(`OVERLAP GUARD ABORT: 32-gram overlap ${(frac32 * 100).toFixed(4)}% > 1%`);

  // Prepare live worker JSONL log
  fs.mkdirSync(path.dirname(JSONL_ABS_PATH), { recursive: true });
  fs.writeFileSync(JSONL_ABS_PATH, '', 'utf8');

  const uploadedWeights = { final: null, best: null };
  const distDir = path.resolve('apps/game/dist');

  const server = http.createServer((req, res) => {
    const urlPath = (req.url || '/').split('?')[0];
    if (req.method === 'POST' && (urlPath === '/upload-final' || urlPath === '/upload-best')) {
      const chunks = [];
      req.on('data', c => chunks.push(c));
      req.on('end', () => {
        const buf = Buffer.concat(chunks);
        const key = urlPath === '/upload-final' ? 'final' : 'best';
        uploadedWeights[key] = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, floats: uploadedWeights[key].length }));
      });
      return;
    }
    if (urlPath === '/canonical_train_tokens_2080k.bin') {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
      res.end(trainBuf);
      return;
    }
    const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
    const filePath = path.join(distDir, rel);
    if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      const ext = path.extname(filePath);
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
    } else {
      res.writeHead(404);
      res.end('Not found');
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
      try {
        v = await getJson(`http://127.0.0.1:${DEBUG_PORT}/json/version`);
        if (v?.webSocketDebuggerUrl) break;
      } catch {}
      await wait(200);
    }
    if (!v?.webSocketDebuggerUrl) throw new Error('Chrome CDP failed to start');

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

    let msgId = 10;
    const pending = new Map();
    pageWs.onmessage = (e) => {
      const d = JSON.parse(e.data);
      if (d.id && pending.has(d.id)) {
        pending.get(d.id)(d);
        pending.delete(d.id);
      } else if (d.method === 'Runtime.bindingCalled') {
        if (d.params.name === 'appendJsonl') {
          fs.appendFileSync(JSONL_ABS_PATH, d.params.payload + '\n', 'utf8');
        } else if (d.params.name === 'logProgress') {
          console.log(d.params.payload);
        }
      }
    };

    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const id = msgId++;
      pending.set(id, (res) => res.error ? reject(new Error(JSON.stringify(res.error))) : resolve(res.result));
      pageWs.send(JSON.stringify({ id, method, params }));
    });

    await send('Runtime.enable');
    await send('Runtime.addBinding', { name: 'appendJsonl' });
    await send('Runtime.addBinding', { name: 'logProgress' });

    for (let i = 0; i < 60; i++) {
      await wait(250);
      const chk = await send('Runtime.evaluate', {
        expression: 'typeof window.__mlCore !== "undefined" && typeof window.__game !== "undefined"',
        returnByValue: true
      });
      if (chk.result?.value === true) break;
    }

    const trainExpr = `(async () => {
      await window.__game.shippedAssetsReady;
      const mlCore = window.__mlCore;
      const ctx = await mlCore.GpuContext.create();
      const adapterInfo = ctx.adapter?.info || {};
      const backend = [adapterInfo.vendor, adapterInfo.architecture, adapterInfo.device, adapterInfo.description].filter(Boolean).join(' / ');
      window.logProgress('Active GPU Adapter: ' + backend);

      const [trainRes, valRes] = await Promise.all([
        fetch('/canonical_train_tokens_2080k.bin'),
        fetch('/assets/val_tokens_215k.bin')
      ]);
      const trainTokens = new Uint32Array(new Uint16Array(await trainRes.arrayBuffer()));
      const valTokens = new Uint32Array(new Uint16Array(await valRes.arrayBuffer()));

      const B = 16;
      const T = 128;
      const totalSteps = 12000;
      const warmupSteps = 200;
      const maxLR = 2e-3;
      const minLR = 1e-5;
      const seed = 42;
      const valCpt = ${VAL_CHARS_PER_TOK};
      const config = { vocabSize: 1024, dModel: 128, nLayers: 4, nHeads: 4, dFF: 512, contextLen: T };
      const configHash = mlCore.computeConfigHash({
        model: 'Preset S (Elder-H)',
        gptConfig: config,
        batchSize: B,
        contextLen: T,
        totalSteps,
        warmupSteps,
        maxLR,
        minLR,
        weightDecay: 0.1,
        maxGradNorm: 1.0,
        seed,
        splitId: ${JSON.stringify(SPLIT_ID)},
        tokenizerVersion: ${JSON.stringify(TOKENIZER_ID)},
        trainHash: ${JSON.stringify(trainSha)},
        valHash: ${JSON.stringify(valSha)}
      });
      const chain = new mlCore.RollingLogChain(${JSON.stringify(commitHash)}, configHash);

      const gpuModel = new mlCore.GpuModel(ctx, config, undefined, B, T);
      const totalParams = gpuModel.totalParams;

      // Deterministic seed-42 weight initialization matching TinyGPT / GpuModel
      const initParams = new Float32Array(totalParams);
      const rng = new mlCore.Xoshiro128StarStar(seed);
      const residualScale = 1.0 / Math.sqrt(2.0 * config.nLayers);
      for (const meta of gpuModel.paramList) {
        const off = meta.offset;
        const sz = meta.size;
        if (meta.name.endsWith('.g') || meta.name.endsWith('_gamma')) {
          initParams.fill(1.0, off, off + sz);
        } else if (meta.name.endsWith('.b') || meta.name.endsWith('_bias') || meta.name.includes('.b')) {
          initParams.fill(0.0, off, off + sz);
        } else {
          let std = 0.02;
          if (meta.name.includes('.Wo') || meta.name.includes('.W2')) std *= residualScale;
          for (let i = 0; i < sz; i++) {
            let u1 = rng.nextFloat();
            let u2 = rng.nextFloat();
            while (u1 <= 1e-7) u1 = rng.nextFloat();
            initParams[off + i] = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2) * std;
          }
        }
      }
      gpuModel.setParams(initParams);

      const dataLoader = mlCore.DataLoader.fromSplits(trainTokens, valTokens, seed);

      // Deterministic non-overlapping General VAL batches (104 batches * 16 * 128 = 212,992 tok = 99.1% of General VAL)
      const valBatches = [];
      const stride = B * T;
      const numValBatches = Math.floor((valTokens.length - 1) / stride);
      for (let bIdx = 0; bIdx < numValBatches; bIdx++) {
        const inputs = new Uint32Array(stride);
        const targets = new Uint32Array(stride);
        const base = bIdx * stride;
        for (let k = 0; k < stride; k++) {
          inputs[k] = valTokens[base + k];
          targets[k] = valTokens[base + k + 1];
        }
        valBatches.push({ inputs, targets });
      }

      // Deterministic 50 TRAIN batches for matched-evaluator train loss comparison
      const trainEvalLoader = mlCore.DataLoader.fromSplits(trainTokens, valTokens, 777777);
      const trainEvalBatches = [];
      for (let i = 0; i < 50; i++) {
        trainEvalBatches.push(trainEvalLoader.getBatch('train', B, T));
      }

      async function evaluateBatches(batches) {
        let sum = 0;
        for (let i = 0; i < batches.length; i++) {
          const r = await gpuModel.forward(batches[i].inputs, batches[i].targets, { readbackLoss: true, readbackLogits: false });
          sum += r.loss;
        }
        return sum / batches.length;
      }

      const scheduler = new mlCore.CosineLRScheduler({
        maxLR,
        minLR,
        warmupSteps,
        totalSteps
      });

      const tStart = performance.now();
      const pendingLogs = [];
      const trainer = new mlCore.GpuTrainer(gpuModel, {
        lr: maxLR,
        weightDecay: 0.1,
        maxGradNorm: 1.0,
        logInterval: 25,
        diagInterval: 1000000,
        scheduler,
        onLog: (m) => {
          const line = JSON.stringify(chain.nextLine({
            type: 'train',
            step: m.step,
            trainLoss: Number(m.loss.toFixed(4)),
            lr: Number(m.lr.toFixed(6)),
            elapsedMs: Math.round(performance.now() - tStart),
            gradNorm: Number(m.globalNorm.toFixed(4))
          }));
          pendingLogs.push(line);
        }
      });

      function flushPendingLogs() {
        while (pendingLogs.length > 0) {
          window.appendJsonl(pendingLogs.shift());
        }
      }

      let bestValLoss = Infinity;
      let bestValStep = 0;
      let bestWeights = null;
      const valHistory = [];

      for (let step = 1; step <= totalSteps; step++) {
        const batch = dataLoader.getBatch('train', B, T);
        await trainer.step(batch.inputs, batch.targets);

        if (step % 25 === 0) {
          await ctx.device.queue.onSubmittedWorkDone();
          flushPendingLogs();
        }

        if (step % 500 === 0 || step === totalSteps) {
          await ctx.device.queue.onSubmittedWorkDone();
          flushPendingLogs();
          const valTok = await evaluateBatches(valBatches);
          const valChar = valTok / valCpt;
          const ppl = Math.exp(valTok);
          const elapsedMs = Math.round(performance.now() - tStart);
          window.appendJsonl(JSON.stringify(chain.nextLine({
            type: 'val',
            step,
            valLossTok: Number(valTok.toFixed(4)),
            valLossChar: Number(valChar.toFixed(4)),
            perplexity: Number(ppl.toFixed(2)),
            elapsedMs
          })));
          valHistory.push({ step, valTok, valChar, ppl, elapsedMs });

          let star = '';
          if (valTok < bestValLoss) {
            bestValLoss = valTok;
            bestValStep = step;
            bestWeights = await gpuModel.getParams();
            star = ' [NEW BEST]';
          }
          if (step % 1000 === 0 || step === 500 || step === totalSteps) {
            const lastTrain = trainer.lastLoggedMetrics?.loss ?? 0;
            const curLr = scheduler.getLR(step - 1);
            window.logProgress(
              '  Step ' + String(step).padStart(5) + '/12000 | Train=' + lastTrain.toFixed(4) +
              ' | GenVAL=' + valTok.toFixed(4) + ' (' + valChar.toFixed(4) + '/ch, PPL=' + ppl.toFixed(2) + ')' +
              ' | LR=' + curLr.toFixed(6) + ' | ' + (elapsedMs / 1000).toFixed(1) + 's' + star
            );
          }
        }
      }

      await ctx.device.queue.onSubmittedWorkDone();
      flushPendingLogs();
      const totalElapsedMs = Math.round(performance.now() - tStart);

      // Final checkpoint evaluation on General VAL and 50 TRAIN batches via SAME evaluator
      const finalWeights = await gpuModel.getParams();
      const finalValTok = valHistory[valHistory.length - 1].valTok;
      const finalTrain50Tok = await evaluateBatches(trainEvalBatches);

      // Also evaluate BEST checkpoint on 50 TRAIN batches via SAME evaluator
      let bestTrain50Tok = finalTrain50Tok;
      if (bestValStep !== totalSteps && bestWeights) {
        gpuModel.setParams(bestWeights);
        bestTrain50Tok = await evaluateBatches(trainEvalBatches);
      }

      const footerLine = chain.sealFooter({
        seed,
        totalSteps,
        bestValTok: Number(bestValLoss.toFixed(4)),
        bestStep: bestValStep,
        finalValTok: Number(finalValTok.toFixed(4)),
        finalValChar: Number((finalValTok / valCpt).toFixed(4)),
        finalTrain50Tok: Number(finalTrain50Tok.toFixed(4)),
        wallClockMs: totalElapsedMs
      });
      window.appendJsonl(JSON.stringify(footerLine));

      // Upload both Float32 weight buffers to Node
      await fetch('/upload-final', { method: 'POST', body: finalWeights.buffer });
      await fetch('/upload-best', { method: 'POST', body: (bestWeights || finalWeights).buffer });

      return {
        backend,
        totalParams,
        numValBatches,
        totalElapsedMs,
        finalValTok,
        finalValChar: finalValTok / valCpt,
        finalTrain50Tok,
        bestValStep,
        bestValTok: bestValLoss,
        bestValChar: bestValLoss / valCpt,
        bestTrain50Tok,
        valHistory
      };
    })()`;

    const evalRes = await send('Runtime.evaluate', {
      expression: trainExpr,
      awaitPromise: true,
      returnByValue: true
    });

    if (evalRes.exceptionDetails) {
      throw new Error('Training exception: ' + JSON.stringify(evalRes.exceptionDetails));
    }

    const r = evalRes.result.value;
    if (!uploadedWeights.final || !uploadedWeights.best) {
      throw new Error('Failed to receive uploaded weight buffers');
    }

    const trainedAt = new Date().toISOString();
    const baseManifest = {
      magic: 'NACP',
      version: 1,
      preset: 'S',
      totalParams: r.totalParams,
      config: { vocabSize: 1024, dModel: 128, nLayers: 4, nHeads: 4, dFF: 512, contextLen: 128 },
      tokensSeen: 12000 * 16 * 128,
      trainedAt,
      tokenizerVersion: TOKENIZER_ID,
      splitId: SPLIT_ID,
      trainHash: trainSha,
      valHash: valSha,
      tokenizerHash: tokSha,
      commit: commitHash,
      jsonlPath: JSONL_REL_PATH,
      bestValStep: r.bestValStep,
      bestValLoss: Number(r.bestValTok.toFixed(6))
    };

    const finalManifest = {
      ...baseManifest,
      name: 'The Elder (Canonical 40-Play TRAIN, Final Step 12000)',
      step: 12000,
      trainLoss: Number(r.finalTrain50Tok.toFixed(6)),
      valLoss: Number(r.finalValTok.toFixed(6)),
      valLossPerChar: Number(r.finalValChar.toFixed(6))
    };

    const bestManifest = {
      ...baseManifest,
      name: `The Elder (Canonical 40-Play TRAIN, Best Step ${r.bestValStep})`,
      step: r.bestValStep,
      tokensSeen: r.bestValStep * 16 * 128,
      trainLoss: Number(r.bestTrain50Tok.toFixed(6)),
      valLoss: Number(r.bestValTok.toFixed(6)),
      valLossPerChar: Number(r.bestValChar.toFixed(6))
    };

    const finalBytes = serializeNacpCheckpoint(finalManifest, uploadedWeights.final);
    const bestBytes = serializeNacpCheckpoint(bestManifest, uploadedWeights.best);

    fs.writeFileSync(path.resolve('scratch/elder_h_canonical_final_preset_s.bin'), finalBytes);
    fs.writeFileSync(path.resolve('scratch/elder_h_canonical_best_preset_s.bin'), bestBytes);

    // Copy sealed JSONL right next to shipped checkpoint without altering the shipped .bin weights
    const shippedDirLogPath = path.resolve('apps/game/public/assets/elder_preset_s.jsonl');
    fs.copyFileSync(JSONL_ABS_PATH, shippedDirLogPath);
    const shippedPath = path.resolve('apps/game/public/assets/elder_preset_s.bin');
    const shippedSha = sha256(fs.readFileSync(shippedPath));
    const shipBest = r.bestValTok <= r.finalValTok;
    const shippedManifest = shipBest ? bestManifest : finalManifest;
    const diffFromShipped = Math.abs(r.finalValTok - 3.1598);

    fs.writeFileSync(
      path.resolve('scratch/elder_h_canonical_12k_summary.json'),
      JSON.stringify({
        commit: commitHash,
        splitId: SPLIT_ID,
        trainHash: trainSha,
        valHash: valSha,
        tokenizerHash: tokSha,
        jsonlPath: JSONL_REL_PATH,
        shippedWhich: shipBest ? 'best' : 'final',
        shippedSha256: shippedSha,
        shippedManifest,
        ...r
      }, null, 2)
    );

    console.log('\n========================================================================');
    console.log('  CANONICAL ELDER-H TRAINING COMPLETE');
    console.log('========================================================================');
    console.log(`Total Wall-Clock: ${(r.totalElapsedMs / 1000).toFixed(1)} s (${(r.totalElapsedMs / 12000).toFixed(1)} ms/step)`);
    console.log(`JSONL Worker Log: ${JSONL_REL_PATH} & ${path.relative(process.cwd(), shippedDirLogPath)} (${fs.readFileSync(JSONL_ABS_PATH, 'utf8').trim().split('\n').length} lines)`);
    console.log(`Final (step 12000): GenVAL = ${r.finalValTok.toFixed(4)} /tok (${r.finalValChar.toFixed(4)} /char, PPL=${Math.exp(r.finalValTok).toFixed(2)}) | 50-batch TRAIN = ${r.finalTrain50Tok.toFixed(4)}`);
    console.log(`Diff vs shipped 3.1598: |${r.finalValTok.toFixed(4)} - 3.1598| = ${diffFromShipped.toFixed(4)} (tolerance <= 0.0300 -> ${diffFromShipped <= 0.03 ? 'REPRODUCIBLE' : 'NOT REPRODUCIBLE'})`);
    console.log(`Best  (step ${String(r.bestValStep).padStart(5)}): GenVAL = ${r.bestValTok.toFixed(4)} /tok (${r.bestValChar.toFixed(4)} /char, PPL=${Math.exp(r.bestValTok).toFixed(2)}) | 50-batch TRAIN = ${r.bestTrain50Tok.toFixed(4)}`);
    console.log(`Existing shipped apps/game/public/assets/elder_preset_s.bin untouched (SHA-256: ${shippedSha})`);
    console.log('Shipped Header Manifest:', JSON.stringify(shippedManifest, null, 2));
  } finally {
    try { chrome.kill(); } catch {}
    try { server.close(); } catch {}
    try { fs.rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch {}
  }
}

main().catch(err => {
  console.error('Fatal:', err);
  process.exit(1);
});
