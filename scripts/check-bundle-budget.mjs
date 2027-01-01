#!/usr/bin/env node
// Measure the production assets already compressed by scripts/precompress.mjs.
// Using their exact sizes avoids doing the expensive compression a second time.
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const limit = 1_200_000; // 1.2 MB (decimal)
const dist = path.resolve(process.argv[2] ?? fileURLToPath(new URL('../apps/game/dist/', import.meta.url)));

function assetStat(file) {
  const absolute = path.resolve(dist, file);
  if (!absolute.startsWith(dist + path.sep)) throw new Error(`Invalid asset path: ${file}`);
  const info = statSync(absolute);
  if (!info.isFile()) throw new Error(`Not a file: ${file}`);
  return info;
}

function initialJs(manifest) {
  if (!manifest['index.html']?.isEntry) throw new Error('Missing index.html entry in Vite manifest');
  const visited = new Set();
  const files = new Set();
  const pending = ['index.html'];

  while (pending.length > 0) {
    const key = pending.pop();
    if (visited.has(key)) continue;
    visited.add(key);
    const chunk = manifest[key];
    if (!chunk || typeof chunk.file !== 'string') throw new Error(`Missing or invalid manifest chunk: ${key}`);
    if (/\.(?:js|mjs)$/.test(chunk.file)) files.add(chunk.file);
    // Deliberately do not follow dynamicImports: these are loaded on demand.
    pending.push(...(chunk.imports ?? []));
  }

  if (files.size === 0) throw new Error('No initial JavaScript chunks found');
  return [...files].sort();
}

try {
  const manifest = JSON.parse(readFileSync(path.join(dist, '.vite/manifest.json'), 'utf8'));
  const chunks = initialJs(manifest).map(file => {
    const raw = assetStat(file);
    const gzip = assetStat(`${file}.gz`);
    const brotli = assetStat(`${file}.br`);
    if (gzip.mtimeMs < raw.mtimeMs || brotli.mtimeMs < raw.mtimeMs) {
      throw new Error(`Stale compressed sidecar for ${file}; rerun the production build`);
    }
    return { file, raw: raw.size, gzip: gzip.size, brotli: brotli.size };
  });
  let totalRaw = 0;
  let totalGzip = 0;
  let totalBrotli = 0;

  console.log('Initial JavaScript chunks (production sizes in bytes):');
  for (const { file, raw, gzip, brotli } of chunks) {
    console.log(`  ${file}: raw=${raw}, gzip=${gzip}, Brotli=${brotli}`);
    totalRaw += raw;
    totalGzip += gzip;
    totalBrotli += brotli;
  }
  console.log(`Combined initial JS: raw=${totalRaw}, gzip=${totalGzip}, Brotli=${totalBrotli} bytes`);
  console.log(`Combined gzip budget: ${limit} bytes (1.2 MB)`);

  if (totalGzip > limit) {
    console.error(`FAIL: initial gzip budget exceeded by ${totalGzip - limit} bytes. Contributing chunks (gzip bytes): ${chunks.map(({ file, gzip }) => `${file} (${gzip})`).join(', ')}`);
    process.exitCode = 1;
  } else {
    console.log(`PASS: ${limit - totalGzip} bytes remaining in initial gzip budget.`);
  }
} catch (error) {
  console.error(`FAIL: bundle budget check could not measure the production build: ${error.message}`);
  process.exitCode = 1;
}
