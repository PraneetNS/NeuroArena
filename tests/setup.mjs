// Vite inlines `*.wgsl?raw` as text; do the same for Node so ml-core can be imported in tests.
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

globalThis.self ??= globalThis; // three.js expects a browser global

registerHooks({
  load(url, context, nextLoad) {
    const [path, query] = url.split('?');
    if (!path.endsWith('.wgsl') && query !== 'raw') return nextLoad(url, context);
    return { format: 'module', shortCircuit: true, source: `export default ${JSON.stringify(readFileSync(fileURLToPath(path), 'utf8'))};` };
  }
});
