import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Document, type Material, type Primitive, type TypedArray } from '@gltf-transform/core';
import { KHRMaterialsClearcoat, KHRTextureTransform } from '@gltf-transform/extensions';
import { modelIO } from './encode-models.ts';
import { coordinatesRead, dropUnread, geometryBytes, isPacked, PACK, packModel, widenIndices } from './pack-geometry.ts';

const firstPrimitive = (document: Document): Primitive => {
  const primitive = document.getRoot().listMeshes()[0]?.listPrimitives()[0];
  assert.ok(primitive);
  return primitive;
};

function sheet(side: number): Document {
  const document = new Document(), buffer = document.createBuffer(), places: number[] = [], spots: number[] = [], order: number[] = [];
  for (let row = 0; row <= side; row++) for (let column = 0; column <= side; column++) {
    places.push(column / 7, Math.sin(row * 1.3 + column) / 3, row / 11);
    spots.push(column / side, row / side);
    if (row === side || column === side) continue;
    const at = row * (side + 1) + column;
    order.push(at, at + 1, at + side + 1, at + 1, at + side + 2, at + side + 1);
  }
  const values = (type: 'VEC2' | 'VEC3' | 'SCALAR', array: TypedArray) => document.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  const primitive = document.createPrimitive().setIndices(values('SCALAR', side < 15 ? new Uint8Array(order) : new Uint16Array(order)))
    .setAttribute('POSITION', values('VEC3', new Float32Array(places)))
    .setAttribute('TEXCOORD_0', values('VEC2', new Float32Array(spots)))
    .setAttribute('TEXCOORD_1', values('VEC2', new Float32Array(spots)))
    .setMaterial(document.createMaterial('Paint'));
  document.createScene().addChild(document.createNode('Sheet').setMesh(document.createMesh('Sheet').addPrimitive(primitive)));
  return document;
}

const turned = (order: ArrayLike<number>): string[] => Array.from({ length: order.length / 3 }, (_, i) => {
  const corners = [order[i * 3] ?? -1, order[i * 3 + 1] ?? -1, order[i * 3 + 2] ?? -1], first = corners.indexOf(Math.min(...corners));
  return [0, 1, 2].map((step) => corners[(first + step) % 3]).join();
});

test('a packed model is smaller and keeps every number and triangle it draws', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'pack-geometry-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const io = await modelIO(), input = join(folder, 'in.glb'), output = join(folder, 'out.glb'), whole = sheet(120);
  await io.write(input, whole);
  assert.equal(await packModel(input, output), true);
  const packed = await io.read(output), before = firstPrimitive(whole), after = firstPrimitive(packed);
  assert.ok(isPacked(packed));
  assert.deepEqual(after.listSemantics(), ['POSITION', 'TEXCOORD_0']);
  for (const semantic of after.listSemantics()) assert.deepEqual(after.getAttribute(semantic)?.getArray(), before.getAttribute(semantic)?.getArray(), semantic);
  assert.deepEqual(turned(after.getIndices()?.getArray() ?? []), turned(before.getIndices()?.getArray() ?? []));
  const sizes = await Promise.all([input, output].map(async (file) => (await io.readAsJSON(file)).json.buffers?.[0]?.byteLength ?? 0));
  assert.ok((sizes[1] ?? 0) < (sizes[0] ?? 0) * 0.7, sizes.join());
  assert.equal(await packModel(output, output), false);
});

test('small models stay as they are', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'pack-geometry-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const io = await modelIO(), input = join(folder, 'in.glb'), output = join(folder, 'out.glb');
  await io.write(input, sheet(10));
  assert.equal(await packModel(input, output), false);
  assert.deepEqual(await readdir(folder), ['in.glb']);
});

test('one-byte triangle lists become two-byte ones with the same values', () => {
  const document = sheet(10), before = [...firstPrimitive(document).getIndices()?.getArray() ?? []];
  widenIndices(document);
  const after = firstPrimitive(document).getIndices()?.getArray();
  assert.ok(after instanceof Uint16Array);
  assert.deepEqual([...after], before);
});

test('coordinate sets that any material reads are kept, also by coat textures and texture transforms', () => {
  const kept = (use: (document: Document, material: Material) => void): string[] => {
    const document = sheet(10), material = document.getRoot().listMaterials()[0];
    assert.ok(material);
    const spots = firstPrimitive(document).getAttribute('TEXCOORD_1');
    firstPrimitive(document).setAttribute('TEXCOORD_2', spots);
    use(document, material);
    dropUnread(document);
    return firstPrimitive(document).listSemantics();
  };
  assert.deepEqual(kept(() => {}), ['POSITION', 'TEXCOORD_0']);
  assert.deepEqual(kept((document, material) => {
    material.setBaseColorTexture(document.createTexture('decal')).getBaseColorTextureInfo()?.setTexCoord(1);
  }), ['POSITION', 'TEXCOORD_0', 'TEXCOORD_1']);
  assert.deepEqual(kept((document, material) => {
    const coat = document.createExtension(KHRMaterialsClearcoat).createClearcoat().setClearcoatTexture(document.createTexture('coat'));
    coat.getClearcoatTextureInfo()?.setTexCoord(2);
    material.setExtension('KHR_materials_clearcoat', coat);
  }), ['POSITION', 'TEXCOORD_0', 'TEXCOORD_2']);
  assert.deepEqual(kept((document, material) => {
    const moved = document.createExtension(KHRTextureTransform).createTransform().setTexCoord(1);
    material.setBaseColorTexture(document.createTexture('decal')).getBaseColorTextureInfo()?.setExtension('KHR_texture_transform', moved);
  }), ['POSITION', 'TEXCOORD_0', 'TEXCOORD_1']);
});

test('every large shipped model is packed and carries no data that nothing draws', async () => {
  const io = await modelIO(), files = (await readdir('public/models', { recursive: true })).filter((name) => name.endsWith('.glb'));
  let packed = 0;
  for (const file of files) {
    const document = await io.read(join('public/models', file));
    if (geometryBytes(document) < PACK.leastBytes) continue;
    packed++;
    assert.ok(isPacked(document), `run node tools/pack-geometry.ts public/models/${file}`);
    const read = [...coordinatesRead(document)].map((set) => `TEXCOORD_${set}`);
    for (const mesh of document.getRoot().listMeshes()) for (const primitive of mesh.listPrimitives()) {
      assert.deepEqual(primitive.listSemantics().filter((semantic) => PACK.spare.test(semantic) && !read.includes(semantic)), [], file);
    }
  }
  assert.ok(packed >= 14, String(packed));
});
