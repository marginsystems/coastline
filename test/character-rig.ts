import { readMotionLibrary } from '../src/character/motion-library.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { buildCharacterAssets, CHARACTER_SPEC, type CharacterAssets, type LoadedGltf } from '../src/character/character-assets.ts';

const GLB = { magic: 0x46546c67, jsonChunk: 0x4e4f534a, headerBytes: 20 } as const;

interface GltfJson {
  textures?: unknown;
  images?: unknown;
  samplers?: unknown;
  extensionsUsed?: string[];
  extensionsRequired?: string[];
  materials?: Record<string, unknown>[];
}

function withoutTextures(buf: Buffer): ArrayBuffer {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (view.getUint32(0, true) !== GLB.magic || view.getUint32(16, true) !== GLB.jsonChunk) {
    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
  }
  const jsonLength = view.getUint32(12, true);
  const json = JSON.parse(buf.subarray(GLB.headerBytes, GLB.headerBytes + jsonLength).toString('utf8')) as GltfJson;
  delete json.textures;
  delete json.images;
  delete json.samplers;
  delete json.extensionsUsed;
  delete json.extensionsRequired;
  for (const m of json.materials ?? []) {
    for (const key of Object.keys(m)) if (key.endsWith('Texture')) delete m[key];
    const pbr = m['pbrMetallicRoughness'];
    if (pbr && typeof pbr === 'object') {
      const record = pbr as Record<string, unknown>;
      for (const key of Object.keys(record)) if (key.endsWith('Texture')) delete record[key];
    }
  }
  const text = Buffer.from(JSON.stringify(json), 'utf8');
  const padded = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
  const rest = buf.subarray(GLB.headerBytes + jsonLength);
  const header = Buffer.alloc(GLB.headerBytes);
  header.writeUInt32LE(GLB.magic, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(GLB.headerBytes + padded.length + rest.length, 8);
  header.writeUInt32LE(padded.length, 12);
  header.writeUInt32LE(GLB.jsonChunk, 16);
  const out = Buffer.concat([header, padded, rest]);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer;
}

export async function parseCharacterGlb(url: string): Promise<LoadedGltf> {
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(withoutTextures(readFileSync(join('public', url))), '');
  return { scene: gltf.scene, animations: gltf.animations };
}

let loading: Promise<CharacterAssets> | null = null;

export function loadCharacterAssetsFromDisk(): Promise<CharacterAssets> {
  loading ??= Promise.all([parseCharacterGlb(CHARACTER_SPEC.url), parseCharacterGlb(CHARACTER_SPEC.ual2Url), parseCharacterGlb(CHARACTER_SPEC.weaponsUrl)]).then(([character, animations, weapons]) =>
    buildCharacterAssets({ character, animations, weapons, items: null, parachute: null,
      motions: readMotionLibrary(Uint8Array.from(readFileSync(join('public', CHARACTER_SPEC.motionUrl))).buffer),
    }),
  );
  return loading;
}
