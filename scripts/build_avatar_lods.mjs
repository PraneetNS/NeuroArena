// Usage: node scripts/build_avatar_lods.mjs MODEL_DIR ENCODER_NPM_DIR
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';

const [models, tools] = process.argv.slice(2).map(path => resolve(path));
const require = createRequire(join(tools, 'package.json'));
const { NodeIO } = require('@gltf-transform/core');
const { KHRDracoMeshCompression, KHRTextureBasisu } = require('@gltf-transform/extensions');
const { simplify, prune } = require('@gltf-transform/functions');
const { MeshoptSimplifier } = require('meshoptimizer');
const sharp = require('sharp');
const draco = require('draco3dgltf');

const io = new NodeIO().registerExtensions([KHRDracoMeshCompression, KHRTextureBasisu])
  .registerDependencies({ 'draco3d.decoder': await draco.createDecoderModule() });
const basisPath = resolve('apps/game/public/basis/basis_transcoder.js');
const basisModule = { exports: {} };
const bootstrap = new Function('module', 'exports', 'require', '__dirname', await readFile(basisPath, 'utf8'));
bootstrap(basisModule, basisModule.exports, require, dirname(basisPath));
const basis = await basisModule.exports({ wasmBinary: await readFile(join(dirname(basisPath), 'basis_transcoder.wasm')) });
basis.initializeBasis();
await MeshoptSimplifier.ready;

const atlasSize = 512;
const tiles = [[256,0],[384,0],[256,128],[384,128],[0,256],[128,256],[256,256],[384,256],[0,384],[128,384],[256,384],[384,384]];
const linear = color => color <= 0.04045 ? color / 12.92 : ((color + 0.055) / 1.055) ** 2.4;
const srgb = color => color <= 0.0031308 ? color * 12.92 : 1.055 * color ** (1 / 2.4) - 0.055;

async function albedo(material, size) {
  const factor = material.getBaseColorFactor();
  const texture = material.getBaseColorTexture();
  let data;
  if (texture) {
    const file = new basis.KTX2File(texture.getImage());
    try {
      if (!file.isValid() || !file.startTranscoding()) throw new Error('Could not open ' + texture.getName());
      const mip = Math.max(0, Math.min(file.getLevels() - 1, Math.floor(Math.log2(Math.max(file.getWidth(), file.getHeight()) / size))));
      const level = file.getImageLevelInfo(mip, 0, 0);
      // RGBA32 is Basis Universal transcoder format 13.
      const raw = new Uint8Array(file.getImageTranscodedSizeInBytes(mip, 0, 0, 13));
      if (!file.transcodeImage(raw, mip, 0, 0, 13, 0, -1, -1)) throw new Error('Could not transcode ' + texture.getName());
      data = await sharp(raw, { raw: { width: level.origWidth, height: level.origHeight, channels: 4 } })
        .resize(size, size).raw().toBuffer();
    } finally {
      file.close();
      file.delete();
    }
  } else {
    data = Buffer.alloc(size * size * 4, 255);
  }
  for (let i = 0; i < data.length; i += 4) {
    for (let c = 0; c < 3; c++) data[i + c] = Math.round(srgb(linear(data[i + c] / 255) * factor[c]) * 255);
    data[i + 3] = Math.round(data[i + 3] * factor[3]);
  }
  return data;
}

for (const name of ['aren', 'mira']) {
  const doc = await io.read(join(models, name + '.glb'));
  const root = doc.getRoot();
  const nodes = root.listNodes().filter(node => node.getSkin() && node.getMesh());
  for (const node of nodes) {
    node.setWeights([]);
    node.getMesh().setWeights([]);
    for (const primitive of node.getMesh().listPrimitives()) {
      for (const target of primitive.listTargets()) target.dispose();
    }
  }
  await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: .13, error: .015 }));
  const primitives = nodes.flatMap(node => node.getMesh().listPrimitives());
  const sourceMaterials = [...new Set(primitives.map(primitive => primitive.getMaterial()))];
  if (sourceMaterials.length > 13) throw new Error(name + ': too many materials for the 512px atlas');
  const atlas = Buffer.alloc(atlasSize * atlasSize * 4);
  const slots = new Map();
  const padding = 4;
  let tile = 0;
  for (const material of sourceMaterials) {
    if (material.getName() === 'NeuralAccents') continue;
    const main = material.getName() === 'Main';
    const [left, top] = main ? [0, 0] : tiles[tile++];
    const cell = main ? 256 : 128;
    const size = cell - 2 * padding;
    const pixels = await albedo(material, size);
    for (let y = 0; y < cell; y++) {
      for (let x = 0; x < cell; x++) {
        const sourceX = Math.max(0, Math.min(size - 1, x - padding));
        const sourceY = Math.max(0, Math.min(size - 1, y - padding));
        const offset = (sourceY * size + sourceX) * 4;
        pixels.copy(atlas, ((top + y) * atlasSize + left + x) * 4, offset, offset + 4);
      }
    }
    slots.set(material, { left: left + padding, top: top + padding, size });
  }

  const texture = doc.createTexture(name + ' gameplay albedo').setMimeType('image/png').setImage(
    await sharp(atlas, { raw: { width: atlasSize, height: atlasSize, channels: 4 } })
      .png({ palette: true, colours: 256, dither: 0 }).toBuffer()
  );
  const groups = Object.fromEntries(['Main', 'Details', 'Cutout', 'NeuralAccents'].map(group => [group, []]));
  for (const primitive of primitives) {
    const source = primitive.getMaterial();
    const label = source.getName();
    groups[label === 'Main' || label === 'NeuralAccents' ? label : source.getAlphaMode() === 'MASK' ? 'Cutout' : 'Details'].push(primitive);
  }
  const mesh = doc.createMesh(name + ' gameplay');
  const buffer = root.listBuffers()[0];
  for (const [group, parts] of Object.entries(groups)) {
    if (!parts.length) continue;
    const material = doc.createMaterial(group).setMetallicFactor(0).setRoughnessFactor(1);
    if (group === 'NeuralAccents') {
      const source = parts[0].getMaterial();
      material.setBaseColorFactor(source.getBaseColorFactor()).setEmissiveFactor(source.getEmissiveFactor());
    } else {
      material.setBaseColorTexture(texture);
      if (group === 'Cutout') material.setAlphaMode('MASK').setAlphaCutoff(.38).setDoubleSided(true);
    }
    const positions = [], normals = [], uvs = [], joints = [], weights = [], colors = [], indices = [];
    for (const part of parts) {
      const start = positions.length / 3;
      const position = part.getAttribute('POSITION');
      const uv = part.getAttribute('TEXCOORD_0').getArray();
      const color = part.getAttribute('COLOR_0');
      const slot = slots.get(part.getMaterial());
      const values = [1, 1, 1];
      for (let i = 0; i < position.getCount(); i++) {
        if (slot) {
          const u = Math.max(0, Math.min(1, uv[i * 2]));
          const v = Math.max(0, Math.min(1, uv[i * 2 + 1]));
          uvs.push((slot.left + .5 + u * (slot.size - 1)) / atlasSize, (slot.top + .5 + v * (slot.size - 1)) / atlasSize);
        }
        if (color) color.getElement(i, values);
        colors.push(...values.slice(0, 3).map(v => Math.round(v * 255)));
      }
      positions.push(...position.getArray());
      normals.push(...part.getAttribute('NORMAL').getArray());
      joints.push(...part.getAttribute('JOINTS_0').getArray());
      weights.push(...part.getAttribute('WEIGHTS_0').getArray());
      for (const i of part.getIndices().getArray()) indices.push(i + start);
    }
    const attr = (array, type, normalized = false) =>
      doc.createAccessor().setType(type).setArray(array).setBuffer(buffer).setNormalized(normalized);
    const primitive = doc.createPrimitive()
      .setAttribute('POSITION', attr(new Float32Array(positions), 'VEC3'))
      .setAttribute('NORMAL', attr(new Float32Array(normals), 'VEC3'))
      .setAttribute('COLOR_0', attr(new Uint8Array(colors), 'VEC3', true))
      .setAttribute('JOINTS_0', attr(new Uint8Array(joints), 'VEC4'))
      .setAttribute('WEIGHTS_0', attr(new Float32Array(weights), 'VEC4'))
      .setIndices(attr(new Uint16Array(indices), 'SCALAR'))
      .setMaterial(material);
    if (uvs.length) primitive.setAttribute('TEXCOORD_0', attr(new Float32Array(uvs), 'VEC2'));
    mesh.addPrimitive(primitive);
  }
  nodes[0].setMesh(mesh);
  for (const node of nodes.slice(1)) node.dispose();
  for (const scene of root.listScenes()) scene.setExtras({ ...scene.getExtras(), neuroArenaLite: true });
  await doc.transform(prune());
  for (const extension of root.listExtensionsUsed()) extension.dispose();
  await io.write(join(models, name + '-lite.glb'), doc);
  console.log(name + ': ' + mesh.listPrimitives().reduce((n, p) => n + p.getIndices().getCount() / 3, 0) + ' triangles');
}
