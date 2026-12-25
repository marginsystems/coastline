import { TextureInfo, type Document, type Primitive } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRTextureTransform, type Transform } from '@gltf-transform/extensions';
import { modelIO } from './encode-models.ts';

export const PACK = {
  leastBytes: 310_000,
  spare: /^(TEXCOORD|COLOR)_[1-9]$/,
} as const;

function primitives(document: Document): Primitive[] {
  return document.getRoot().listMeshes().flatMap((mesh) => mesh.listPrimitives());
}

export function geometryBytes(document: Document): number {
  const accessors = new Set(primitives(document).flatMap((primitive) => [primitive.getIndices(), ...primitive.listAttributes()]));
  return [...accessors].reduce((sum, accessor) => sum + (accessor?.getArray()?.byteLength ?? 0), 0);
}

export function coordinatesRead(document: Document): ReadonlySet<number> {
  const infos = new Set(document.getGraph().listEdges().map((edge) => edge.getChild()).filter((child) => child instanceof TextureInfo));
  return new Set([...infos].map((info) => info.getExtension<Transform>(KHRTextureTransform.EXTENSION_NAME)?.getTexCoord() ?? info.getTexCoord()));
}

export function dropUnread(document: Document): void {
  const read = new Set([...coordinatesRead(document)].map((set) => `TEXCOORD_${set}`));
  for (const primitive of primitives(document)) {
    for (const semantic of primitive.listSemantics()) if (PACK.spare.test(semantic) && !read.has(semantic)) primitive.setAttribute(semantic, null);
  }
  const root = document.getRoot();
  for (const accessor of root.listAccessors()) if (accessor.listParents().every((parent) => parent === root)) accessor.dispose();
}

export function widenIndices(document: Document): void {
  for (const primitive of primitives(document)) {
    const indices = primitive.getIndices(), values = indices?.getArray();
    if (values instanceof Uint8Array) indices?.setArray(Uint16Array.from(values));
  }
}

export function isPacked(document: Document): boolean {
  return document.getRoot().listExtensionsRequired().some((extension) => extension.extensionName === EXTMeshoptCompression.EXTENSION_NAME);
}

export async function packModel(input: string, output: string): Promise<boolean> {
  const io = await modelIO(), document = await io.read(input);
  if (isPacked(document) || geometryBytes(document) < PACK.leastBytes) return false;
  dropUnread(document);
  widenIndices(document);
  document.createExtension(EXTMeshoptCompression).setRequired(true);
  await io.write(output, document);
  return true;
}

if (process.argv[1] === import.meta.filename) {
  const models = process.argv.slice(2);
  if (models.length === 0) throw new Error('Usage: node tools/pack-geometry.ts MODEL.glb...');
  for (const model of models) process.stdout.write(`${await packModel(model, model) ? 'packed' : 'left'} ${model}\n`);
}
