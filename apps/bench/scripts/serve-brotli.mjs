#!/usr/bin/env node
/**
 * Local Brotli-serving static HTTP server for NeuroArena cold-start/delivery benchmarks.
 *
 * Emulates production CDN edge delivery (e.g. Vercel/Cloudflare):
 *  - Serves precompressed `.br` sibling files when present, otherwise Brotli-compresses
 *    text/JS/CSS/WASM/JSON/TXT responses (quality 6, cached in memory) when the client
 *    sends `Accept-Encoding: br`.
 *  - Sets COOP/COEP headers (`same-origin` / `require-corp`) required for SharedArrayBuffer.
 *  - Sets `Cache-Control: public, max-age=31536000, immutable` for hashed `/assets/`,
 *    `.wasm`, `.ktx2`, `.glb`, and worker files; `no-cache` for `index.html` and `sw.js`.
 */

import http from 'http';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

const PORT = Number(process.argv[2] || process.env.PORT || 4181);
const DIST_DIR = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../../game/dist');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.bin': 'application/octet-stream',
  '.ktx2': 'image/ktx2',
  '.glb': 'model/gltf-binary',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.jsonl': 'application/x-ndjson; charset=utf-8',
  '.woff2': 'font/woff2'
};

const COMPRESSIBLE_EXTS = new Set(['.html', '.js', '.mjs', '.css', '.json', '.txt', '.wasm', '.svg', '.jsonl']);
const IMMUTABLE_EXTS = new Set(['.wasm', '.ktx2', '.glb', '.bin', '.woff2', '.png', '.jpg', '.jpeg']);

const brCache = new Map();

function getCacheControl(urlPath, ext) {
  if (urlPath === '/' || urlPath === '/index.html' || urlPath === '/sw.js') {
    return 'no-cache';
  }
  if (urlPath.startsWith('/assets/') || urlPath.startsWith('/basis/') || IMMUTABLE_EXTS.has(ext)) {
    return 'public, max-age=31536000, immutable';
  }
  if (urlPath.startsWith('/data/')) {
    return 'public, max-age=86400, stale-while-revalidate=604800';
  }
  return 'public, max-age=3600';
}

const server = http.createServer((req, res) => {
  const reqUrl = (req.url || '/').split('?')[0];
  let relPath = reqUrl === '/' ? 'index.html' : decodeURIComponent(reqUrl).replace(/^\/+/, '');
  let filePath = path.join(DIST_DIR, relPath);

  if (!filePath.startsWith(DIST_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    const ext = path.extname(relPath);
    if (!ext) {
      filePath = path.join(DIST_DIR, 'index.html');
      relPath = 'index.html';
    } else {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end(`404 Not Found: ${reqUrl}`);
      return;
    }
  }

  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  const acceptEnc = String(req.headers['accept-encoding'] || '');
  const acceptsBr = /\bbr\b/i.test(acceptEnc);

  res.setHeader('Content-Type', mime);
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Cache-Control', getCacheControl('/' + relPath.replace(/\\/g, '/'), ext));
  res.setHeader('Vary', 'Accept-Encoding');

  if (acceptsBr && COMPRESSIBLE_EXTS.has(ext)) {
    const precompressedPath = filePath + '.br';
    if (fs.existsSync(precompressedPath)) {
      const buf = fs.readFileSync(precompressedPath);
      res.setHeader('Content-Encoding', 'br');
      res.setHeader('Content-Length', buf.length);
      res.writeHead(200);
      res.end(buf);
      return;
    }
    const stat = fs.statSync(filePath);
    const cacheKey = `${filePath}:${stat.mtimeMs}:${stat.size}`;
    let buf = brCache.get(cacheKey);
    if (!buf) {
      const raw = fs.readFileSync(filePath);
      buf = zlib.brotliCompressSync(raw, {
        params: {
          [zlib.constants.BROTLI_PARAM_QUALITY]: 6,
          [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length
        }
      });
      brCache.set(cacheKey, buf);
    }
    res.setHeader('Content-Encoding', 'br');
    res.setHeader('Content-Length', buf.length);
    res.writeHead(200);
    res.end(buf);
    return;
  }

  const raw = fs.readFileSync(filePath);
  res.setHeader('Content-Length', raw.length);
  res.writeHead(200);
  res.end(raw);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[serve-brotli] Serving ${DIST_DIR} at http://localhost:${PORT}/ (Brotli + COOP/COEP + immutable cache)`);
});
