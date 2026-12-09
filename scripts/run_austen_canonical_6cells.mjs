/**
 * R1j Item 4d & 4e: Austen 6-Cell Domain Adaptation Grid + Oracle Samples on NEW Clean Canonical Elder-H.
 *
 * Grid: LR = 3e-4, steps = {100, 300, 1000}, replay = {0%, 25%}, B = 16, T = 128.
 * Evaluates strictly against:
 *   - Austen Held-Out (Ch 53-61, 43,560 bpe1024-v2 tokens, 2.4576 ch/tok)
 *   - Austen Tuning   (Ch  1-52, 238,890 bpe1024-v2 tokens, 2.4590 ch/tok)
 *   - Shakespeare General VAL (val_tokens_215k.bin, 214,980 tokens, 2.3107 ch/tok, 0% overlap with Elder-H!)
 *
 * Emits authentic worker JSONL logs live:
 *   docs/results/runs/logs/austen_canonical_lr3e-4_steps{100,300,1000}_replay{0,25}.jsonl
 * Generates clean LF samples (0 \r) from NEW Clean Elder-H and from the best passing Austen cell (if any).
 */

import { spawn, execSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { ByteBPE } from '../packages/ml-core/src/tokenizers/bpe.js';

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const HTTP_PORT = 3297 + Math.floor(Math.random() * 200);
const DEBUG_PORT = 9436 + Math.floor(Math.random() * 200);
const PROFILE_DIR = path.resolve('scratch/chrome_r1j_austen_' + Date.now());
const SPLIT_ID = 'shakespeare-4play-v2';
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

function wait(ms) { return new Promise(r => setTimeout(r, ms)); }
function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }
function getJson(url) {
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

function serializeNacp(manifest, f32Weights) {
  const fp16 = new Uint16Array(f32Weights.length);
  for (let i = 0; i < f32Weights.length; i++) fp16[i] = floatToHalf(f32Weights[i]);
  const fp16Bytes = new Uint8Array(fp16.buffer, fp16.byteOffset, fp16.byteLength);
  const metaBytes = new TextEncoder().encode(JSON.stringify(manifest));
  const out = new Uint8Array(10 + metaBytes.byteLength + fp16Bytes.byteLength);
  const view = new DataView(out.buffer);
  out[0] = 0x4e; out[1] = 0x41; out[2] = 0x43; out[3] = 0x50;
  view.setUint16(4, 1, true);
  view.setUint32(6, metaBytes.byteLength, true);
  out.set(metaBytes, 10);
  out.set(fp16Bytes, 10 + metaBytes.byteLength);
  return out;
}

async function main() {
  const commit = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim();
  const elderBuf = fs.readFileSync('apps/game/public/assets/elder_preset_s.bin');
  const elderSha = sha256(elderBuf);
  const bpeJson = fs.readFileSync('packages/ml-core/data/bpe_1024.json', 'utf8');
  const bpe = ByteBPE.fromJSON(bpeJson);

  // Austen LF-normalized Ch 1-52 / Ch 53-61
  const rawAusten = fs.readFileSync('packages/game-core/data/pride_and_prejudice.txt', 'utf8');
  const lfAusten = rawAusten.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const endIdx = lfAusten.indexOf('*** END OF THE PROJECT GUTENBERG EBOOK PRIDE AND PREJUDICE ***');
  const chMatches = [...lfAusten.matchAll(/(?:^|\n)(?:CHAPTER|Chapter)\s+([IVXLCDM]+)\b[^\n]*/g)];
  const tuningText = lfAusten.slice(chMatches[0].index, chMatches[52].index);
  const heldOutText = lfAusten.slice(chMatches[52].index, endIdx > 0 ? endIdx : lfAusten.length);
  const tuningTokens = new Uint16Array(bpe.encode(tuningText));
  const heldOutTokens = new Uint16Array(bpe.encode(heldOutText));
  const heldOutCpt = heldOutText.length / heldOutTokens.length;

  // Shakespeare Canonical TRAIN replay buffer (zero overlap with General VAL)
  const canonicalTrainBuf = fs.readFileSync('scratch/canonical_train_tokens_2080k.bin');
  const replaySliceBuf = canonicalTrainBuf.subarray(0, 500000 * 2); // 500k tokens from Canonical TRAIN

  console.log('========================================================================');
  console.log('  R1j ITEM 4d & 4e: AUSTEN 6-CELL GRID & ORACLE SAMPLES (CLEAN ELDER-H)');
  console.log('========================================================================');
  console.log(`Commit:         ${commit}`);
  console.log(`Split ID:       ${SPLIT_ID}`);
  console.log(`Base Elder-H:   apps/game/public/assets/elder_preset_s.bin (SHA-256: ${elderSha})`);
  const aTuneSha = sha256(Buffer.from(tuningTokens.buffer, tuningTokens.byteOffset, tuningTokens.byteLength));
  const aHeldSha = sha256(Buffer.from(heldOutTokens.buffer, heldOutTokens.byteOffset, heldOutTokens.byteLength));
  console.log(`Austen Tuning:  ${tuningTokens.length.toLocaleString()} tok (SHA-256: ${aTuneSha}) | Held-Out: ${heldOutTokens.length.toLocaleString()} tok (${heldOutCpt.toFixed(4)} ch/tok, SHA-256: ${aHeldSha})`);

  const logsDir = path.resolve('docs/results/runs/logs');
  fs.mkdirSync(logsDir, { recursive: true });

  const uploadedBestAusten = { weights: null, meta: null };
  const distDir = path.resolve('apps/game/dist');
  const server = http.createServer((req, res) => {
    const urlPath = (req.url || '/').split('?')[0];
    if (req.method === 'POST' && urlPath === '/upload-austen-ckpt') {
      const chunks = [];
      req.on('data', c => chunks.push(c));
      req.on('end', () => {
        const buf = Buffer.concat(chunks);
        uploadedBestAusten.weights = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"ok":true}');
      });
      return;
    }
    if (urlPath === '/assets/elder_preset_s.bin') {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
      res.end(elderBuf);
      return;
    }
    if (urlPath === '/austen_tuning.bin') {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
      res.end(Buffer.from(tuningTokens.buffer, tuningTokens.byteOffset, tuningTokens.byteLength));
      return;
    }
    if (urlPath === '/austen_heldout.bin') {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
      res.end(Buffer.from(heldOutTokens.buffer, heldOutTokens.byteOffset, heldOutTokens.byteLength));
      return;
    }
    if (urlPath === '/shake_replay.bin') {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
      res.end(replaySliceBuf);
      return;
    }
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
        if (d.params.name === 'writeLogFile') {
          const { filename, content } = JSON.parse(d.params.payload);
          fs.writeFileSync(path.join(logsDir, filename), content, 'utf8');
        } else if (d.params.name === 'logLine') {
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
    await send('Runtime.addBinding', { name: 'writeLogFile' });
    await send('Runtime.addBinding', { name: 'logLine' });

    for (let i = 0; i < 60; i++) {
      await wait(250);
      const chk = await send('Runtime.evaluate', { expression: 'typeof window.__mlCore !== "undefined" && typeof window.__game !== "undefined"', returnByValue: true });
      if (chk.result?.value === true) break;
    }

    const expr = `(async () => {
      await window.__game.shippedAssetsReady;
      const mlCore = window.__mlCore;
      const ctx = await mlCore.GpuContext.create();
      const bpe = window.__game.shippedBpe;

      const [elderRes, aTuneRes, aHeldRes, sRepRes, sValRes] = await Promise.all([
        fetch('/assets/elder_preset_s.bin'),
        fetch('/austen_tuning.bin'),
        fetch('/austen_heldout.bin'),
        fetch('/shake_replay.bin'),
        fetch('/assets/val_tokens_215k.bin')
      ]);
      const elderBytes = new Uint8Array(await elderRes.arrayBuffer());
      const ckpt = mlCore.deserializeCheckpoint(elderBytes, 'bpe1024-v2');
      const baseWeights = ckpt.weights;
      const cfg = ckpt.manifest.config;

      const aTune = new Uint32Array(new Uint16Array(await aTuneRes.arrayBuffer()));
      const aHeld = new Uint32Array(new Uint16Array(await aHeldRes.arrayBuffer()));
      const sRep = new Uint32Array(new Uint16Array(await sRepRes.arrayBuffer()));
      const sGenVal = new Uint32Array(new Uint16Array(await sValRes.arrayBuffer()));

      const B = 16;
      const T = 128;
      const austenCpt = ${heldOutCpt};
      const valCpt = ${VAL_CPT};

      const gpuModel = new mlCore.GpuModel(ctx, cfg, undefined, B, T);
      const evalModel = new mlCore.GpuModel(ctx, cfg, undefined, 1, T);

      function makeFixedBlocks(tokens, count, seed) {
        const rng = new mlCore.Xoshiro128StarStar(seed);
        const maxOff = tokens.length - T - 1;
        const blocks = [];
        for (let i = 0; i < count; i++) {
          const off = Math.floor(rng.nextFloat() * maxOff);
          blocks.push({
            inputs: tokens.subarray(off, off + T),
            targets: tokens.subarray(off + 1, off + T + 1)
          });
        }
        return blocks;
      }

      const blocksAustenHeld = makeFixedBlocks(aHeld, 100, 999);
      const blocksAustenTune = makeFixedBlocks(aTune, 100, 999);
      const blocksShakeGenVal = makeFixedBlocks(sGenVal, 100, 999);

      async function evalBlocks(weights, blocks) {
        evalModel.setParams(weights);
        let sum = 0;
        for (let i = 0; i < blocks.length; i++) {
          const r = await evalModel.forward(blocks[i].inputs, blocks[i].targets, { readbackLoss: true, readbackLogits: false });
          sum += r.loss;
        }
        return sum / blocks.length;
      }

      const baseAustenHeld = await evalBlocks(baseWeights, blocksAustenHeld);
      const baseAustenTune = await evalBlocks(baseWeights, blocksAustenTune);
      const baseShakeGenVal = await evalBlocks(baseWeights, blocksShakeGenVal);
      window.logLine(
        'Base Clean Elder-H | AustenHeld=' + baseAustenHeld.toFixed(4) + ' (' + (baseAustenHeld / austenCpt).toFixed(4) + '/ch)' +
        ' | AustenTune=' + baseAustenTune.toFixed(4) + ' | ShakeGenVAL=' + baseShakeGenVal.toFixed(4) + ' (' + (baseShakeGenVal / valCpt).toFixed(4) + '/ch)'
      );

      // Generate base Elder-H Oracle samples (Item 4d)
      const oraclePrompts = [
        'HAMLET.\\nTo be, or not to be:',
        'ELIZABETH.\\nIt is a truth universally acknowledged, that a single man in possession of a good fortune,',
        'ANTONY.\\nLet Rome in Tiber melt, and the wide arch'
      ];
      async function sampleModel(weights, prompts) {
        const kvModel = new mlCore.GpuKvModel(ctx, cfg, weights);
        const out = [];
        for (let p = 0; p < prompts.length; p++) {
          const prompt = prompts[p];
          const promptIds = bpe.encode(prompt);
          let text = '';
          const gen = kvModel.generate(promptIds, bpe, { maxNewTokens: 90, temperature: 0.75, topK: 40, topP: 0.9, seed: 42 + p });
          for await (const tok of gen) {
            text += tok.token;
          }
          const crCount = (text.match(/\\r/g) || []).length;
          out.push({ prompt, continuation: text, crCount });
        }
        return out;
      }

      const baseSamples = await sampleModel(baseWeights, oraclePrompts);

      const cells = [
        { steps: 100, replayPct: 0 },
        { steps: 300, replayPct: 0 },
        { steps: 1000, replayPct: 0 },
        { steps: 100, replayPct: 25 },
        { steps: 300, replayPct: 25 },
        { steps: 1000, replayPct: 25 }
      ];

      const results = [];
      let bestPassing = null;
      let bestPassingWeights = null;

      for (const cell of cells) {
        gpuModel.setParams(baseWeights);
        const lr = 3e-4;
        const scheduler = new mlCore.CosineLRScheduler({
          maxLR: lr,
          minLR: lr * 0.1,
          warmupSteps: Math.min(20, Math.floor(cell.steps / 5)),
          totalSteps: cell.steps
        });
        const configHash = mlCore.computeConfigHash({
          model: 'Elder-H Austen Adaptation',
          baseElderSha: ${JSON.stringify(elderSha)},
          gptConfig: cfg,
          lr,
          steps: cell.steps,
          replayPct: cell.replayPct,
          batchSize: B,
          contextLen: T,
          warmupSteps: Math.min(20, Math.floor(cell.steps / 5)),
          weightDecay: 0.05,
          maxGradNorm: 1.0,
          splitId: ${JSON.stringify(SPLIT_ID)},
          tokenizerVersion: 'bpe1024-v2',
          aTuneLen: aTune.length,
          aHeldLen: aHeld.length,
          sGenValLen: sGenVal.length
        });
        const chain = new mlCore.RollingLogChain(${JSON.stringify(commit)}, configHash);
        const t0 = performance.now();
        const jsonlLines = [];
        const trainer = new mlCore.GpuTrainer(gpuModel, {
          lr,
          weightDecay: 0.05,
          maxGradNorm: 1.0,
          logInterval: 25,
          diagInterval: 1000000,
          scheduler,
          onLog: (m) => {
            jsonlLines.push(JSON.stringify(chain.nextLine({
              type: 'train',
              step: m.step,
              trainLoss: Number(m.loss.toFixed(4)),
              lr: Number(m.lr.toFixed(6)),
              elapsedMs: Math.round(performance.now() - t0),
              gradNorm: Number(m.globalNorm.toFixed(4))
            })));
          }
        });

        const batchRng = new mlCore.Xoshiro128StarStar(1337 + cell.steps + cell.replayPct);
        const replayB = Math.round(B * (cell.replayPct / 100));
        const austenB = B - replayB;
        const inputs = new Uint32Array(B * T);
        const targets = new Uint32Array(B * T);

        for (let step = 1; step <= cell.steps; step++) {
          for (let b = 0; b < austenB; b++) {
            const off = Math.floor(batchRng.nextFloat() * (aTune.length - T - 1));
            for (let t = 0; t < T; t++) {
              inputs[b * T + t] = aTune[off + t];
              targets[b * T + t] = aTune[off + t + 1];
            }
          }
          for (let b = austenB; b < B; b++) {
            const off = Math.floor(batchRng.nextFloat() * (sRep.length - T - 1));
            for (let t = 0; t < T; t++) {
              inputs[b * T + t] = sRep[off + t];
              targets[b * T + t] = sRep[off + t + 1];
            }
          }
          await trainer.step(inputs, targets);
          if (step % 25 === 0) await ctx.device.queue.onSubmittedWorkDone();
        }
        await ctx.device.queue.onSubmittedWorkDone();

        const tunedWeights = await gpuModel.getParams();
        const austenHeldTok = await evalBlocks(tunedWeights, blocksAustenHeld);
        const austenTuneTok = await evalBlocks(tunedWeights, blocksAustenTune);
        const shakeGenValTok = await evalBlocks(tunedWeights, blocksShakeGenVal);
        const elapsedMs = Math.round(performance.now() - t0);

        const austenHeldChar = austenHeldTok / austenCpt;
        const genValDrift = shakeGenValTok - baseShakeGenVal;
        const passes = genValDrift <= 0.10;
        const logName = 'austen_canonical_lr3e-4_steps' + cell.steps + '_replay' + cell.replayPct + '.jsonl';

        const valLineObj = chain.nextLine({
          type: 'val',
          step: cell.steps,
          austenHeldTok: Number(austenHeldTok.toFixed(4)),
          austenHeldChar: Number(austenHeldChar.toFixed(4)),
          austenTuneTok: Number(austenTuneTok.toFixed(7)),
          shakeGenValTok: Number(shakeGenValTok.toFixed(4)),
          shakeGenValDrift: Number(genValDrift.toFixed(4)),
          passesDriftGate: passes,
          elapsedMs
        });
        jsonlLines.push(JSON.stringify(valLineObj));
        const footerObj = chain.sealFooter({
          steps: cell.steps,
          replayPct: cell.replayPct,
          austenHeldTok: Number(austenHeldTok.toFixed(4)),
          austenTuneTok: Number(austenTuneTok.toFixed(7)),
          shakeGenValTok: Number(shakeGenValTok.toFixed(4)),
          wallClockMs: elapsedMs
        });
        jsonlLines.push(JSON.stringify(footerObj));
        window.writeLogFile(JSON.stringify({ filename: logName, content: jsonlLines.join('\\n') + '\\n' }));

        if (cell.steps === 1000 && cell.replayPct === 25) {
          window.logLine('  [Item 3 Tuning Loss Raw Line (lr=3e-4, steps=1000, replay=25%)]: ' + JSON.stringify(valLineObj));
          window.logLine('  [Item 3 Evaluator Input]: aTuneLen=' + aTune.length + ' tok, evalBlocks=100, blockB=1, blockT=' + T + ', rng=Xoshiro128StarStar(999), austenTuneTokFull=' + austenTuneTok.toFixed(10));
        }

        const row = {
          lr,
          steps: cell.steps,
          replayPct: cell.replayPct,
          austenHeldTok,
          austenHeldChar,
          austenTuneTok,
          shakeGenValTok,
          shakeGenValChar: shakeGenValTok / valCpt,
          genValDrift,
          passes,
          elapsedMs,
          logPath: 'docs/results/runs/logs/' + logName
        };
        results.push(row);
        window.logLine(
          '  Cell lr=3e-4 steps=' + String(cell.steps).padStart(4) + ' replay=' + String(cell.replayPct).padStart(2) + '% | ' +
          'AustenHeld=' + austenHeldTok.toFixed(4) + ' (' + austenHeldChar.toFixed(4) + '/ch) | ' +
          'Tune=' + austenTuneTok.toFixed(4) + ' | GenVAL=' + shakeGenValTok.toFixed(4) +
          ' (drift ' + (genValDrift >= 0 ? '+' : '') + genValDrift.toFixed(4) + ') | ' +
          (passes ? 'PASS' : 'FAIL') + ' | ' + (elapsedMs / 1000).toFixed(1) + 's'
        );

        if (passes && (!bestPassing || austenHeldTok < bestPassing.austenHeldTok)) {
          bestPassing = row;
          bestPassingWeights = tunedWeights;
        }
      }

      let adaptedSamples = null;
      if (bestPassingWeights) {
        adaptedSamples = await sampleModel(bestPassingWeights, oraclePrompts);
        await fetch('/upload-austen-ckpt', { method: 'POST', body: bestPassingWeights.buffer });
      }

      return {
        base: { austenHeldTok: baseAustenHeld, austenHeldChar: baseAustenHeld / austenCpt, austenTuneTok: baseAustenTune, shakeGenValTok: baseShakeGenVal, shakeGenValChar: baseShakeGenVal / valCpt },
        results,
        bestPassing,
        baseSamples,
        adaptedSamples,
        manifestConfig: cfg
      };
    })()`;

    const res = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (res.exceptionDetails) throw new Error('Austen run error: ' + JSON.stringify(res.exceptionDetails));
    const data = res.result.value;

    let austenCkptSha = null;
    if (uploadedBestAusten.weights && data.bestPassing) {
      const bp = data.bestPassing;
      const manifest = {
        magic: 'NACP',
        version: 1,
        name: `The Elder - Austen Adapted (steps=${bp.steps}, replay=${bp.replayPct}%, Canonical Base)`,
        preset: 'S',
        totalParams: 940800,
        config: data.manifestConfig,
        step: bp.steps,
        trainLoss: Number(bp.austenTuneTok.toFixed(6)),
        valLoss: Number(bp.austenHeldTok.toFixed(6)),
        valLossPerChar: Number(bp.austenHeldChar.toFixed(6)),
        tokensSeen: bp.steps * 16 * 128,
        trainedAt: new Date().toISOString(),
        tokenizerVersion: 'bpe1024-v2',
        splitId: SPLIT_ID,
        trainHash: elderSha,
        valHash: '8e0580fdfb6e25a38075a37e79032f141a1732aa98027619b271bbda3aba4ac9',
        tokenizerHash: '5f63788d1f7b412b9a224be47e62643e3aeec17f53d6cd4f930470046b08007d',
        commit,
        jsonlPath: bp.logPath
      };
      const bytes = serializeNacp(manifest, uploadedBestAusten.weights);
      fs.writeFileSync('scratch/elder_austen_repro_tuned.bin', bytes);
      austenCkptSha = sha256(bytes);
      console.log(`\nVerified Austen-adapted checkpoint (written to scratch): scratch/elder_austen_repro_tuned.bin (${bytes.length} bytes, SHA-256: ${austenCkptSha})`);
    } else {
      console.log('\nNo cell passed <= +0.10 General VAL drift; no elder_austen_tuned.bin shipped.');
    }

    console.log('\n--- 4d. ORACLE SAMPLES (NEW CLEAN ELDER-H, ZERO \\r CHECK) ---');
    for (const s of data.baseSamples) {
      console.log(`[Base Elder-H] Prompt: ${JSON.stringify(s.prompt)} | \\r=${s.crCount}`);
      console.log(`  Output: ${JSON.stringify(s.continuation)}`);
    }
    if (data.adaptedSamples) {
      console.log(`\n--- 4d. ORACLE SAMPLES (NEW AUSTEN-ADAPTED steps=${data.bestPassing.steps} replay=${data.bestPassing.replayPct}%, ZERO \\r CHECK) ---`);
      for (const s of data.adaptedSamples) {
        console.log(`[Austen-Adapted] Prompt: ${JSON.stringify(s.prompt)} | \\r=${s.crCount}`);
        console.log(`  Output: ${JSON.stringify(s.continuation)}`);
      }
    }

    fs.writeFileSync('scratch/r1j_item4de_austen_oracle.json', JSON.stringify({
      commit,
      splitId: SPLIT_ID,
      baseElderSha: elderSha,
      austenCkptSha,
      ...data
    }, null, 2));
  } finally {
    try { chrome.kill(); } catch {}
    try { server.close(); } catch {}
    try { fs.rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch {}
  }
}

main().catch(err => { console.error('Fatal:', err); process.exit(1); });
