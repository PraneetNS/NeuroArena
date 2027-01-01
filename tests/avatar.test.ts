import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { AVATARS, gameplayAvatarModel } from '../apps/game/src/avatarPreference.js';

type Glb = {
  extensionsRequired: string[];
  accessors: { count: number }[];
  bufferViews: { byteOffset?: number }[];
  images: { name: string; bufferView: number; mimeType: string }[];
  scenes: { extras: { neuroArenaAvatar: boolean; neuroArenaLite?: boolean } }[];
  meshes: { extras?: { targetNames: string[] }; primitives: { indices: number; targets?: unknown[] }[] }[];
  nodes: { name: string; children?: number[] }[];
  skins: { joints: number[] }[];
  animations: { name: string }[];
};

function readModel(name: string) {
  const bytes = readFileSync(new URL('../apps/game/public/models/' + name + '.glb', import.meta.url));
  assert.equal(bytes.toString('ascii', 0, 4), 'glTF');
  assert.equal(bytes.readUInt32LE(8), bytes.length);
  const doc: Glb = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)));
  return { bytes, doc };
}

test('both explorers ship within the character geometry and download budgets', () => {
  for (const name of ['aren', 'mira']) {
    const { bytes, doc } = readModel(name);
    assert.ok(bytes.length < 4_400_000, name + ' is ' + bytes.length + ' bytes');
    assert.ok(doc.scenes[0].extras.neuroArenaAvatar);
    assert.ok(doc.extensionsRequired.includes('KHR_draco_mesh_compression'));
    assert.ok(doc.extensionsRequired.includes('KHR_texture_basisu'));
    const binaryStart = 28 + bytes.readUInt32LE(12);
    for (const [label, pixels] of [['Skin albedo', 2048], ['Main albedo', 2048], ['Main normal', 2048], ['HairCards alpha', 1024]] as const) {
      const image = doc.images.find(candidate => candidate.name === label);
      assert.ok(image, label);
      const header = binaryStart + (doc.bufferViews[image.bufferView].byteOffset ?? 0);
      assert.equal(bytes.readUInt32LE(header + 20), pixels, label);
      assert.equal(bytes.readUInt32LE(header + 24), pixels, label);
      assert.ok(bytes.readUInt32LE(header + 40) > 1, label + ' has mipmaps');
    }
    const triangles = doc.meshes.flatMap(mesh => mesh.primitives)
      .reduce((sum, primitive) => sum + doc.accessors[primitive.indices].count / 3, 0);
    assert.ok(triangles >= 25_000 && triangles <= 40_000, name + ' has ' + triangles + ' triangles');
    const face = doc.meshes.find(mesh => mesh.extras?.targetNames.includes('Blink'));
    assert.deepEqual(face?.extras?.targetNames, ['Blink', 'FocusSmile']);
    assert.ok(face?.primitives.every(primitive => primitive.targets?.length === 2));
  }
});

test('Aren and Mira have the same named skin hierarchy and animation set', () => {
  const describe = (doc: Glb) => doc.skins[0].joints.map(joint => ({
    name: doc.nodes[joint].name,
    children: doc.nodes[joint].children?.map(id => doc.nodes[id].name) ?? []
  }));
  const { doc: aren } = readModel('aren');
  const { doc: mira } = readModel('mira');
  assert.deepEqual(describe(aren), describe(mira));
  assert.deepEqual(mira.animations.map(clip => clip.name), aren.animations.map(clip => clip.name));
  for (const action of ['Idle', 'Walk', 'Run', 'Jump', 'Jump_Land', 'Punch', 'Celebrate']) {
    assert.ok(aren.animations.some(clip => clip.name === action));
  }
});

test('gameplay chooses the lightweight asset on software and low quality tiers', () => {
  for (const choice of ['male', 'female'] as const) {
    const avatar = AVATARS[choice];
    assert.equal(gameplayAvatarModel(choice, 'high', true), avatar.gameplay);
    assert.equal(gameplayAvatarModel(choice, 'ultra-low', false), avatar.gameplay);
    assert.equal(gameplayAvatarModel(choice, 'low', false), avatar.gameplay);
    assert.equal(gameplayAvatarModel(choice, 'medium', false), avatar.model);
    assert.equal(gameplayAvatarModel(choice, 'high', false), avatar.model);
  }
});

test('gameplay LODs preserve the animation rig with four draws and one 512px texture', () => {
  for (const name of ['aren', 'mira']) {
    const { doc: studio } = readModel(name);
    const { bytes, doc } = readModel(name + '-lite');
    assert.ok(bytes.length < 400_000);
    assert.ok(doc.scenes[0].extras.neuroArenaAvatar && doc.scenes[0].extras.neuroArenaLite);
    assert.deepEqual(doc.animations.map(clip => clip.name), studio.animations.map(clip => clip.name));
    const rig = (model: Glb) => model.skins[0].joints.map(id => model.nodes[id].name);
    assert.deepEqual(rig(doc), rig(studio));
    const primitives = doc.meshes.flatMap(mesh => mesh.primitives);
    assert.ok(primitives.length <= 4);
    assert.ok(primitives.every(primitive => !primitive.targets?.length));
    const triangles = primitives.reduce((sum, primitive) => sum + doc.accessors[primitive.indices].count / 3, 0);
    assert.ok(triangles > 3000 && triangles < 5000, name + ' has ' + triangles + ' triangles');
    assert.equal(doc.images.length, 1);
    assert.equal(doc.images[0].mimeType, 'image/png');
    const png = 28 + bytes.readUInt32LE(12) + (doc.bufferViews[doc.images[0].bufferView].byteOffset ?? 0);
    assert.equal(bytes.readUInt32BE(png + 16), 512);
    assert.equal(bytes.readUInt32BE(png + 20), 512);
  }
});
