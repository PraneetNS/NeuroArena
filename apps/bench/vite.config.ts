import { defineConfig } from 'vite';
import path from 'path';
import fs from 'fs';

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
    }
  };
}

export default defineConfig({
  plugins: [
    strictStatic404Plugin(),
    {
      name: 'wgsl-raw-loader',
      transform(code, id) {
        if (id.endsWith('.wgsl')) {
          return {
            code: `export default ${JSON.stringify(code)};`,
            map: { mappings: '' }
          };
        }
      }
    }
  ],
  server: {
    port: 3001,
    open: false,
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp'
    }
  },
  preview: {
    port: 3001,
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
      { find: '@na/engine', replacement: path.resolve(__dirname, '../../packages/engine/src') },
      { find: '@na/ml-core', replacement: path.resolve(__dirname, '../../packages/ml-core/src') },
      { find: '@nа/ml-core', replacement: path.resolve(__dirname, '../../packages/ml-core/src') },
      { find: '@na/ui/styles', replacement: path.resolve(__dirname, '../../packages/ui/src/styles/theme.css') },
      { find: '@na/ui', replacement: path.resolve(__dirname, '../../packages/ui/src') }
    ]
  },
  build: {
    target: 'esnext',
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, 'index.html'),
        characters: path.resolve(__dirname, 'characters.html')
      }
    }
  }
});
