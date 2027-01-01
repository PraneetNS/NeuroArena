import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, truncateSync, utimesSync } from 'node:fs';
import { gzipSync, brotliCompressSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../scripts/check-bundle-budget.mjs', import.meta.url));

function fixture(t: TestContext) {
  const dist = mkdtempSync(join(tmpdir(), 'neuroarena-budget-'));
  t.after(() => rmSync(dist, { recursive: true, force: true }));
  mkdirSync(join(dist, '.vite'));
  mkdirSync(join(dist, 'assets'));
  function asset(name: string, gzipBytes: number) {
    const file = join(dist, 'assets', name);
    // Size-only fixture: the checker reads sizes of production sidecars.
    for (const [suffix, size] of [['', 30], ['.gz', gzipBytes], ['.br', 20]] as const) {
      writeFileSync(file + suffix, '');
      truncateSync(file + suffix, size);
    }
  }
  function manifest(value: object) {
    writeFileSync(join(dist, '.vite', 'manifest.json'), JSON.stringify(value));
  }
  function run() {
    const result = spawnSync(process.execPath, [script, dist], { encoding: 'utf8' });
    return { status: result.status, output: result.stdout + result.stderr };
  }
  return { dist, asset, manifest, run };
}

test('follows static imports recursively, deduplicates shared assets and ignores dynamic imports', t => {
  const { asset, manifest, run } = fixture(t);
  asset('entry.js', 100);
  asset('a.js', 200);
  asset('b.js', 300);
  asset('shared.js', 400);
  manifest({
    'index.html': { file: 'assets/entry.js', isEntry: true, imports: ['a', 'b'], dynamicImports: ['lazy'] },
    a: { file: 'assets/a.js', imports: ['shared'] },
    b: { file: 'assets/b.js', imports: ['shared', 'alias'] },
    shared: { file: 'assets/shared.js', imports: ['a'] },
    alias: { file: 'assets/shared.js' },
    // The lazy chunk has no files on disk; following it would fail.
    lazy: { file: 'assets/lazy.js' },
  });
  const result = run();
  assert.equal(result.status, 0);
  assert.match(result.output, /Combined initial JS: raw=120, gzip=1000, Brotli=80 bytes/);
  assert.equal(result.output.match(/assets\/shared\.js/g)?.length, 1);
  assert.doesNotMatch(result.output, /lazy\.js/);
});

test('passes exactly at the limit and reports exact overage and contributing names above it', t => {
  const { asset, manifest, run } = fixture(t);
  manifest({
    'index.html': { file: 'assets/entry.js', isEntry: true, imports: ['shared'] },
    shared: { file: 'assets/shared.js' },
  });
  asset('entry.js', 600_000);
  asset('shared.js', 600_000);
  const atLimit = run();
  assert.equal(atLimit.status, 0);
  assert.match(atLimit.output, /PASS: 0 bytes remaining/);
  asset('shared.js', 600_017);
  const over = run();
  assert.equal(over.status, 1);
  assert.match(over.output, /exceeded by 17 bytes/);
  assert.match(over.output, /assets\/entry\.js \(600000\)/);
  assert.match(over.output, /assets\/shared\.js \(600017\)/);
});

test('fails clearly for missing manifest, entry, import, file and sidecar', t => {
  const { dist, asset, manifest, run } = fixture(t);
  assert.match(run().output, /FAIL:.*manifest\.json/);
  assert.equal(run().status, 1);
  manifest({});
  assert.equal(run().status, 1);
  assert.match(run().output, /Missing index\.html entry/);
  manifest({ 'index.html': { file: 'assets/entry.js', isEntry: true, imports: ['missing'] } });
  assert.equal(run().status, 1);
  assert.match(run().output, /Missing or invalid manifest chunk: missing/);
  manifest({ 'index.html': { file: 'assets/entry.js', isEntry: true } });
  assert.equal(run().status, 1);
  assert.match(run().output, /entry\.js/);
  asset('entry.js', 100);
  rmSync(join(dist, 'assets/entry.js.gz'));
  assert.equal(run().status, 1);
  assert.match(run().output, /entry\.js\.gz/);
});

test('reports real production compression sizes and rejects an older sidecar', t => {
  const { dist, manifest, run } = fixture(t);
  const file = join(dist, 'assets', 'entry.js');
  const raw = Buffer.from('console.log("hello NeuroArena");'.repeat(200));
  const gzip = gzipSync(raw, { level: 9 });
  const brotli = brotliCompressSync(raw);
  writeFileSync(file, raw);
  writeFileSync(file + '.gz', gzip);
  writeFileSync(file + '.br', brotli);
  manifest({ 'index.html': { file: 'assets/entry.js', isEntry: true } });
  const result = run();
  assert.equal(result.status, 0);
  assert.ok(result.output.includes(`raw=${raw.length}, gzip=${gzip.length}, Brotli=${brotli.length}`));
  utimesSync(file + '.br', new Date(0), new Date(0));
  const stale = run();
  assert.equal(stale.status, 1);
  assert.match(stale.output, /Stale compressed sidecar for assets\/entry\.js/);
});
