// Usage: node scripts/compress_avatars.mjs RAW_DIR OUTPUT_DIR ENCODER_NPM_DIR BASISU_EXE
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const [raw, out, tools, basisu] = process.argv.slice(2).map(arg => resolve(arg));
const require = createRequire(join(tools, 'package.json'));
const { NodeIO } = require('@gltf-transform/core');
const { KHRDracoMeshCompression, KHRTextureBasisu } = require('@gltf-transform/extensions');
const { draco } = require('@gltf-transform/functions');
const codecs = require('draco3dgltf');
const io = new NodeIO().registerExtensions([KHRDracoMeshCompression, KHRTextureBasisu]).registerDependencies({
  'draco3d.encoder': await codecs.createEncoderModule(),
});
await mkdir(out, { recursive: true });
const staging = await mkdtemp(join(tmpdir(), 'na-avatar-encode-'));
try {
  for (const name of ['aren', 'mira']) {
    const doc = await io.read(join(raw, name + '.glb'));
    doc.createExtension(KHRTextureBasisu).setRequired(true);
    for (const [index, texture] of doc.getRoot().listTextures().entries()) {
      const image = join(staging, name + '-' + index + '.png');
      const encoded = join(staging, name + '-' + index + '.ktx2');
      const label = texture.getName();
      const linear = /normal|roughness/i.test(label);
      await writeFile(image, texture.getImage());
      const args = ['-ktx2', '-file', image, '-output_file', encoded, '-mipmap', '-max_threads', '6'];
      if (linear || label === 'Eyebrows alpha') {
        args.push('-uastc', '-uastc_level', '1', '-uastc_rdo_l', label === 'Main normal' ? '4' : '1.65');
      } else {
        args.push('-q', /skin|hair/i.test(label) ? '224' : '185');
      }
      if (linear) args.push('-linear');
      if (/normal/i.test(label)) args.push('-normal_map');
      const run = spawnSync(basisu, args, { encoding: 'utf8', windowsHide: true });
      if (run.status !== 0) throw new Error(run.error?.message ?? (run.stdout + run.stderr));
      texture.setImage(await readFile(encoded)).setMimeType('image/ktx2');
    }
    await doc.transform(draco({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12 }));
    await io.write(join(out, name + '.glb'), doc);
  }
} finally {
  await rm(staging, { recursive: true, force: true });
}
