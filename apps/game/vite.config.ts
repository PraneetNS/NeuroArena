import { defineConfig } from 'vite';
import path from 'path';
import fs from 'fs';
import react from '@vitejs/plugin-react';
import { createRequire } from 'module';

/** The runtime files of exactly the ONNX Runtime that Transformers.js was built with. */
const ortRuntime = path.dirname(createRequire(fs.realpathSync(path.resolve(__dirname, 'node_modules/@huggingface/transformers/package.json'))).resolve('onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm'));

function strictStatic404Plugin() {
  return {
    name: 'strict-static-404',
    configureServer(server: any) {
      server.middlewares.use((req: any, res: any, next: any) => {
        const rawUrl = (req.url || '').split('?')[0];
        const match = rawUrl.match(/\.([a-zA-Z0-9_-]+)$/);
        if (match) {
          const ext = match[1].toLowerCase();
          if (ext !== 'html' && ext !== 'htm' && !rawUrl.startsWith('/@') && !rawUrl.startsWith('/node_modules')) {
            const publicPath = path.resolve(__dirname, 'public', '.' + rawUrl);
            const rootPath = path.resolve(__dirname, '.' + rawUrl);
            if (!fs.existsSync(publicPath) && !fs.existsSync(rootPath)) {
              res.statusCode = 404;
              res.setHeader('Content-Type', 'text/plain');
              res.end(`404 Not Found: Static asset ${rawUrl} does not exist`);
              return;
            }
          }
        }
        next();
      });
    },
    configurePreviewServer(server: any) {
      server.middlewares.use((req: any, res: any, next: any) => {
        const rawUrl = (req.url || '').split('?')[0];
        if (rawUrl.startsWith('/assets/')) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        }
        const match = rawUrl.match(/\.([a-zA-Z0-9_-]+)$/);
        if (match) {
          const ext = match[1].toLowerCase();
          if (ext !== 'html' && ext !== 'htm') {
            const distPath = path.resolve(__dirname, 'dist', '.' + rawUrl);
            if (!fs.existsSync(distPath)) {
              res.statusCode = 404;
              res.setHeader('Content-Type', 'text/plain');
              res.end(`404 Not Found: Static asset ${rawUrl} does not exist`);
              return;
            }
            if (ext === 'bin') res.setHeader('Content-Type', 'application/octet-stream');
            else if (ext === 'wasm') res.setHeader('Content-Type', 'application/wasm');
            else if (ext === 'ktx2') res.setHeader('Content-Type', 'image/ktx2');
            else if (ext === 'glb') res.setHeader('Content-Type', 'model/gltf-binary');
            else if (ext === 'json') res.setHeader('Content-Type', 'application/json');
            else if (ext === 'gz') res.setHeader('Content-Type', 'application/gzip');
            else if (ext === 'br') res.setHeader('Content-Type', 'application/octet-stream');
          }
        }
        next();
      });
    }
  };
}

function browserCorpusStubPlugin() {
  const shakStub = path.resolve(__dirname, '../../packages/game-core/src/data/shakespeareCorpus.browser.ts');
  const ppStub = path.resolve(__dirname, '../../packages/game-core/src/data/prideAndPrejudiceCorpus.browser.ts');
  return {
    name: 'browser-corpus-stub',
    enforce: 'pre' as const,
    resolveId(source: string, importer?: string) {
      if (!importer) return null;
      const normImp = importer.replace(/\\/g, '/').toLowerCase();
      if (normImp.includes('/packages/game-core/src/data/')) {
        if (source === './shakespeareCorpus.js' || source === './shakespeareCorpus.ts') return shakStub;
        if (source === './prideAndPrejudiceCorpus.js' || source === './prideAndPrejudiceCorpus.ts') return ppStub;
      }
      return null;
    }
  };
}

export default defineConfig({
  plugins: [browserCorpusStubPlugin(), react(), strictStatic404Plugin()],

  server: {
    port: 3000,
    open: false,
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp'
    }
  },
  preview: {
    port: 3000,
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp'
    }
  },
  // Reached only through a dynamic import: pre-bundle so the first load never dies on a mid-boot re-optimise.
  optimizeDeps: {
    include: [
      'three/webgpu',
      'three/tsl',
      'three/examples/jsm/loaders/GLTFLoader.js',
      'three/examples/jsm/tsl/display/BloomNode.js',
      'three/examples/jsm/tsl/display/FXAANode.js'
    ]
  },
  resolve: {
    dedupe: ['three'],
    alias: [
      // three's add-ons import the classic build; everything must share the one WebGPU build.
      { find: /^three$/, replacement: 'three/webgpu' },
      { find: '@na/ml-core', replacement: path.resolve(__dirname, '../../packages/ml-core/src') },
      { find: '@nа/ml-core', replacement: path.resolve(__dirname, '../../packages/ml-core/src') },
      { find: '@na/engine', replacement: path.resolve(__dirname, '../../packages/engine/src') },
      { find: '@ort-runtime', replacement: ortRuntime },
      { find: '@na/ui/styles', replacement: path.resolve(__dirname, '../../packages/ui/src/styles/theme.css') },
      { find: '@na/ui', replacement: path.resolve(__dirname, '../../packages/ui/src') }
    ]
  },
  worker: { format: 'es' },
  build: {
    target: 'esnext',
    manifest: true
  }
});
