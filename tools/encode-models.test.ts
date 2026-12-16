import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { encodeArgs, textureRole } from './encode-models.ts';

const KTX2_MAGIC = [0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a];

interface GlbImage {
  readonly mimeType?: string;
  readonly bufferView?: number;
}

interface GlbJson {
  readonly images?: readonly GlbImage[];
  readonly bufferViews?: readonly { readonly byteOffset?: number; readonly byteLength: number }[];
  readonly extensionsUsed?: readonly string[];
  readonly extensionsRequired?: readonly string[];
}

function glbFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? glbFiles(join(dir, entry.name)) : entry.name.endsWith('.glb') ? [join(dir, entry.name)] : []);
}

function readGlb(file: string): { json: GlbJson; bin: Buffer } {
  const data = readFileSync(file);
  const jsonLength = data.readUInt32LE(12);
  const json = JSON.parse(data.subarray(20, 20 + jsonLength).toString('utf8')) as GlbJson;
  return { json, bin: data.subarray(20 + jsonLength + 8) };
}

test('material slots choose sRGB colour, normal or linear data encoding', () => {
  assert.equal(textureRole(['baseColorTexture']), 'colour');
  assert.equal(textureRole(['emissiveTexture', 'baseColorTexture']), 'colour');
  assert.equal(textureRole(['normalTexture']), 'normal');
  assert.equal(textureRole(['clearcoatNormalTexture']), 'normal');
  assert.equal(textureRole(['metallicRoughnessTexture', 'occlusionTexture']), 'data');
  assert.throws(() => textureRole(['baseColorTexture', 'occlusionTexture']));
  assert.throws(() => textureRole([]));
});

test('model textures keep the glTF top-left origin and a full mip chain', () => {
  for (const role of ['colour', 'normal', 'data'] as const) {
    const args = encodeArgs(role, 'in.png', 'out.ktx2');
    assert.ok(args.includes('-ktx2') && args.includes('-mipmap'));
    assert.ok(!args.includes('-y_flip'));
    assert.equal(args.includes('-linear'), role !== 'colour');
    assert.equal(args.includes('-normal_map'), role === 'normal');
  }
});

test('every shipped model texture is a mipmapped KTX2 image that loaders must support', () => {
  const textured = glbFiles('public/models').filter(file => (readGlb(file).json.images ?? []).length > 0);
  assert.ok(textured.length >= 19);
  for (const file of textured) {
    const { json, bin } = readGlb(file);
    assert.ok(json.extensionsRequired?.includes('KHR_texture_basisu'), file);
    assert.ok(!json.extensionsUsed?.includes('EXT_texture_webp'), file);
    for (const image of json.images ?? []) {
      assert.equal(image.mimeType, 'image/ktx2', file);
      const view = json.bufferViews?.[image.bufferView ?? -1];
      assert.ok(view, file);
      const bytes = bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength);
      assert.deepEqual([...bytes.subarray(0, 12)], KTX2_MAGIC, file);
      const width = bytes.readUInt32LE(20);
      const height = bytes.readUInt32LE(24);
      assert.equal(bytes.readUInt32LE(40), Math.floor(Math.log2(Math.max(width, height))) + 1, file);
    }
  }
});
