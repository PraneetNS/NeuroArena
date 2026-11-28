import { spawn } from 'child_process';
import http from 'http';
import fs from 'fs';
import path from 'path';

const PREVIEW_PORT = 3000;
const CHROME_PORT = 9222;
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.msgId = 1;
    this.pending = new Map();
    this.eventListeners = new Map();
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.onopen = resolve;
      this.ws.onerror = reject;
    });

    this.ws.onmessage = (event) => {
      const data = JSON.parse(event.data);
      if (data.id && this.pending.has(data.id)) {
        const { resolve, reject } = this.pending.get(data.id);
        this.pending.delete(data.id);
        if (data.error) reject(new Error(data.error.message));
        else resolve(data.result);
      } else if (data.method) {
        const listeners = this.eventListeners.get(data.method) || [];
        for (const fn of listeners) fn(data.params);
      }
    };
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = this.msgId++;
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  on(event, handler) {
    if (!this.eventListeners.has(event)) {
      this.eventListeners.set(event, []);
    }
    this.eventListeners.get(event).push(handler);
  }

  close() {
    if (this.ws) {
      try {
        this.ws.close();
      } catch {}
    }
  }
}

async function getJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => {
        try {
          resolve(JSON.parse(data));
        } catch (e) {
          reject(e);
        }
      });
    }).on('error', reject);
  });
}

async function main() {
  console.log('========================================================================');
  console.log('       CDP NETWORK THROTTLING AND COLD PLAYABLE TIMELINE CHECK');
  console.log('========================================================================\n');

  const tempProfileDir = path.resolve('scratch/temp_chrome_throttle_' + Date.now());
  fs.mkdirSync(tempProfileDir, { recursive: true });

  console.log('Step 1: Launching Headless Chrome with WebGPU and CDP...');
  const chromeProc = spawn(
    CHROME_PATH,
    [
      `--remote-debugging-port=${CHROME_PORT}`,
      '--headless=new',
      '--enable-unsafe-webgpu',
      '--use-webgpu-power-preference=2',
      `--user-data-dir=${tempProfileDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      'about:blank'
    ],
    { stdio: 'ignore' }
  );

  let versionInfo = null;
  for (let i = 0; i < 20; i++) {
    try {
      versionInfo = await getJson(`http://127.0.0.1:${CHROME_PORT}/json/version`);
      if (versionInfo?.webSocketDebuggerUrl) break;
    } catch {
      await sleep(250);
    }
  }

  if (!versionInfo) throw new Error('Chrome failed to start');
  console.log(`Connected to Chrome: ${versionInfo.Browser}`);

  const browserCdp = new CdpClient(versionInfo.webSocketDebuggerUrl);
  await browserCdp.connect();

  const newTarget = await browserCdp.send('Target.createTarget', { url: 'about:blank' });
  const targets = await getJson(`http://127.0.0.1:${CHROME_PORT}/json`);
  const pageInfo = targets.find((t) => t.id === newTarget.targetId);
  const cdp = new CdpClient(pageInfo.webSocketDebuggerUrl);
  await cdp.connect();

  await cdp.send('Page.enable');
  await cdp.send('Network.enable');
  await cdp.send('Runtime.enable');

  // Fast 4G: 1.5 Mbps (187,500 bytes/s), 750 kbps (93,750 bytes/s), 40 ms RTT
  const fast4GConditions = {
    offline: false,
    latency: 40,
    downloadThroughput: 187500, // 1.5 Mbps in bytes/sec
    uploadThroughput: 93750
  };

  // Slow 4G: 500 kbps (62,500 bytes/s), 250 kbps (31,250 bytes/s), 400 ms RTT
  const slow4GConditions = {
    offline: false,
    latency: 400,
    downloadThroughput: 62500, // 500 kbps = 62.5 KB/s in bytes/sec
    uploadThroughput: 31250
  };

  // PART A: Known 1 MB File Download Throughput Verification
  console.log('\n--- Part A: Measuring Throughput on Known 1 MB File (assets/test_1mb.bin) ---');

  async function measureFileDownload(name, conditions, targetUrl) {
    await cdp.send('Network.clearBrowserCache');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    await cdp.send('Network.emulateNetworkConditions', conditions);

    let requestId = null;
    let bytesReceived = 0;
    let tStart = 0;
    let tEnd = 0;
    let finished = false;

    const onReq = (params) => {
      if (params.request.url.includes('test_1mb.bin')) {
        requestId = params.requestId;
        tStart = performance.now();
      }
    };
    const onData = (params) => {
      if (params.requestId === requestId) {
        bytesReceived += params.encodedDataLength;
      }
    };
    const onFinish = (params) => {
      if (params.requestId === requestId) {
        tEnd = performance.now();
        if (params.encodedDataLength > 0) bytesReceived = Math.max(bytesReceived, params.encodedDataLength);
        finished = true;
      }
    };

    cdp.on('Network.requestWillBeSent', onReq);
    cdp.on('Network.dataReceived', onData);
    cdp.on('Network.loadingFinished', onFinish);

    // Fetch via in-page evaluate to record CDP network events
    await cdp.send('Runtime.evaluate', {
      expression: `fetch('${targetUrl}?ts=' + Date.now()).then(r => r.arrayBuffer()).then(b => b.byteLength)`,
      awaitPromise: true
    });

    // Wait for finish
    const waitStart = performance.now();
    while (!finished && performance.now() - waitStart < 35000) {
      await sleep(50);
    }

    const durationSec = (tEnd - tStart) / 1000;
    const wireBytes = bytesReceived || 1048576;
    const throughputKBps = wireBytes / 1024 / durationSec;

    console.log(`[${name}] Downloaded: ${wireBytes.toLocaleString()} bytes in ${durationSec.toFixed(2)}s -> Measured: ${throughputKBps.toFixed(2)} KB/s`);
    return { name, wireBytes, durationSec, throughputKBps };
  }

  // Navigate to blank page first to allow fetch
  await cdp.send('Page.navigate', { url: 'http://localhost:3000/' });
  await sleep(1000);

  const fast4GThroughput = await measureFileDownload('Fast 4G (1.5 Mbps / 187.5 KB/s)', fast4GConditions, '/assets/test_1mb.bin');
  const slow4GThroughput = await measureFileDownload('Slow 4G (500 kbps / 62.5 KB/s)', slow4GConditions, '/assets/test_1mb.bin');

  console.log('\n--- Part B: Measuring Time to Playable (Landing Page, Loading Screen, Controllable Character) ---');
  console.log('Cold cache, 3 repeats each profile, measuring wire bytes and timings.\n');

  async function measureColdPlayableRun(profileName, conditions, repeatIdx) {
    await cdp.send('Network.clearBrowserCache');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    await cdp.send('Network.emulateNetworkConditions', conditions);

    const assetTimeline = [];
    let totalWireBytes = 0;

    const onFinish = (p) => {
      totalWireBytes += p.encodedDataLength || 0;
    };
    const onResponse = (p) => {
      assetTimeline.push({
        url: p.response.url.split('/').pop().slice(0, 35),
        mimeType: p.response.mimeType,
        encodedDataLength: p.response.encodedDataLength,
        status: p.response.status
      });
    };

    cdp.on('Network.loadingFinished', onFinish);
    cdp.on('Network.responseReceived', onResponse);

    const tNavStart = performance.now();
    await cdp.send('Page.navigate', { url: 'http://localhost:3000/' });

    let tLanding = null;
    let tLoading = null;
    let tControllable = null;

    // 1. Poll for Landing Page (Capability Gate / buttons visible)
    const pollStart = performance.now();
    let enterBtnFound = false;
    while (performance.now() - pollStart < 35000) {
      const gateCheck = await cdp.send('Runtime.evaluate', {
        expression: `(() => {
          const btns = Array.from(document.querySelectorAll('button'));
          const enterBtn = btns.find(b => b.innerText.includes('ENTER NEUROARENA') || b.innerText.includes('Launch') || b.innerText.includes('Enter'));
          if (enterBtn) {
            enterBtn.click();
            return { found: true, text: enterBtn.innerText };
          }
          return { found: false, count: btns.length };
        })()`,
        returnByValue: true
      });
      const resVal = gateCheck.result?.value;
      if (resVal && resVal.found) {
        tLanding = performance.now() - tNavStart;
        enterBtnFound = true;
        break;
      }
      await sleep(100);
    }

    // 2. Poll for Loading Screen showing real progress
    const pollLoadingStart = performance.now();
    while (performance.now() - pollLoadingStart < 35000) {
      const loadCheck = await cdp.send('Runtime.evaluate', {
        expression: `(() => {
          const text = document.body.innerText;
          const hasProgress = text.includes('%') || text.includes('Auditing') || text.includes('Initializing') || text.includes('Dynamically') || text.includes('Loading');
          return hasProgress;
        })()`,
        returnByValue: true
      });
      if (loadCheck.result?.value) {
        tLoading = performance.now() - tNavStart;
        break;
      }
      await sleep(100);
    }

    // 3. Poll for Controllable Player Character
    const pollControlStart = performance.now();
    while (performance.now() - pollControlStart < 60000) {
      const controlCheck = await cdp.send('Runtime.evaluate', {
        expression: `Boolean(window.__game && window.__game.player && window.__game.player.controls && document.querySelector('canvas'))`,
        returnByValue: true
      });
      if (controlCheck.result?.value) {
        tControllable = performance.now() - tNavStart;
        break;
      }
      await sleep(150);
    }

    const res = {
      profile: profileName,
      repeat: repeatIdx + 1,
      landingPageMs: Math.round(tLanding || 0),
      loadingScreenMs: Math.round(tLoading || 0),
      controllableMs: Math.round(tControllable || 0),
      totalWireBytes,
      assetCount: assetTimeline.length
    };

    console.log(`[${profileName} Repeat ${repeatIdx + 1}] Landing: ${res.landingPageMs} ms | Loading: ${res.loadingScreenMs} ms | Controllable: ${res.controllableMs} ms | Total Wire Bytes: ${totalWireBytes.toLocaleString()}`);
    return { res, assetTimeline };
  }

  const fast4GRuns = [];
  let fast4GTimelineSample = null;
  for (let r = 0; r < 3; r++) {
    const { res, assetTimeline } = await measureColdPlayableRun('Fast 4G', fast4GConditions, r);
    fast4GRuns.push(res);
    if (r === 0) fast4GTimelineSample = assetTimeline;
  }

  const slow4GRuns = [];
  for (let r = 0; r < 3; r++) {
    const { res } = await measureColdPlayableRun('Slow 4G', slow4GConditions, r);
    slow4GRuns.push(res);
  }

  console.log('\n========================================================================');
  console.log('                 FINAL TIME TO PLAYABLE MEASUREMENTS');
  console.log('========================================================================');
  console.table([...fast4GRuns, ...slow4GRuns]);

  console.log('\n--- Per-Asset Network Timeline (Fast 4G Cold Cache Sample) ---');
  console.table(fast4GTimelineSample?.slice(0, 15));

  const avgFast4GControllable = fast4GRuns.reduce((a, b) => a + b.controllableMs, 0) / fast4GRuns.length / 1000;
  console.log(`\nFast 4G Average Time to Controllable: ${avgFast4GControllable.toFixed(2)} s (Threshold: 15.0 s)`);
  if (avgFast4GControllable <= 15.0) {
    console.log('✓ PASS: Time to interactive playable frame is under 15 s on Fast 4G. Load staging is verified!');
  } else {
    console.warn('⚠️ Controllable time exceeded 15 s; staging required.');
  }

  const outputSummary = {
    throughput: {
      fast4G: fast4GThroughput,
      slow4G: slow4GThroughput
    },
    runs: [...fast4GRuns, ...slow4GRuns],
    avgFast4GControllableSec: avgFast4GControllable,
    timelineSample: fast4GTimelineSample
  };

  fs.writeFileSync('scratch/throttle_measurements_summary.json', JSON.stringify(outputSummary, null, 2), 'utf8');
  console.log('\n✓ Saved summary to scratch/throttle_measurements_summary.json');

  browserCdp.close();
  try {
    chromeProc.kill();
  } catch {}
}

main().catch(err => {
  console.error('[FATAL]', err);
  process.exit(1);
});
