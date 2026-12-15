import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { NodeIO, PropertyType, type Document, type Texture } from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRTextureBasisu } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

export const MODEL_ENCODE = {
  quality: 210,
  shared: ['-ktx2', '-mipmap'],
  ktx2Mime: 'image/ktx2',
  colourSlots: ['baseColorTexture', 'emissiveTexture', 'specularColorTexture', 'sheenColorTexture', 'diffuseTexture', 'specularGlossinessTexture'],
  normalSlots: ['normalTexture', 'clearcoatNormalTexture'],
  sourceExtensions: { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp' },
} as const;

export type TextureRole = 'colour' | 'normal' | 'data';

function slotRole(slot: string): TextureRole {
  if ((MODEL_ENCODE.colourSlots as readonly string[]).includes(slot)) return 'colour';
  if ((MODEL_ENCODE.normalSlots as readonly string[]).includes(slot)) return 'normal';
  return 'data';
}

export function textureRole(slots: readonly string[]): TextureRole {
  const roles = new Set(slots.map(slotRole));
  const [role, ...others] = [...roles];
  if (!role) throw new Error('texture is not used by any material slot');
  if (others.length > 0) throw new Error(`texture is used as ${[...roles].join(' and ')} (${slots.join(', ')})`);
  return role;
}

export function roleArgs(role: TextureRole): string[] {
  if (role === 'normal') return ['-linear', '-normal_map', '-mip_renorm'];
  if (role === 'data') return ['-linear'];
  return [];
}

export function encodeArgs(role: TextureRole, source: string, output: string): string[] {
  return [...MODEL_ENCODE.shared, '-q', String(MODEL_ENCODE.quality), ...roleArgs(role), '-file', source, '-output_file', output];
}

function sourceExtension(mime: string): string {
  const entry = Object.entries(MODEL_ENCODE.sourceExtensions).find(([type]) => type === mime);
  if (!entry) throw new Error(`cannot encode a ${mime} image`);
  return entry[1];
}

function run(command: string, args: readonly string[]): Promise<void> {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(command, args, { stdio: ['ignore', 'ignore', 'inherit'] });
    child.on('error', rejectRun);
    child.on('exit', code => code === 0 ? resolveRun() : rejectRun(new Error(`${command} exited with ${code} for ${args.join(' ')}`)));
  });
}

interface Tools {
  readonly basisu: string;
  readonly dwebp: string;
}

function textureSlots(document: Document, texture: Texture): string[] {
  return document.getGraph().listParentEdges(texture).filter(edge => edge.getParent().propertyType !== PropertyType.ROOT).map(edge => edge.getName());
}

async function encodeTexture(document: Document, texture: Texture, index: number, tools: Tools, work: string, overrideDir: string | null): Promise<void> {
  const role = textureRole(textureSlots(document, texture));
  const name = texture.getName();
  const override = overrideDir && name ? join(overrideDir, `${name}.png`) : null;
  let source: string;
  if (override && existsSync(override)) {
    source = override;
  } else {
    const image = texture.getImage();
    if (!image) throw new Error(`texture ${index} has no image`);
    const raw = join(work, `${index}${sourceExtension(texture.getMimeType())}`);
    await writeFile(raw, image);
    source = raw;
    if (texture.getMimeType() === 'image/webp') {
      source = join(work, `${index}.png`);
      await run(tools.dwebp, ['-quiet', raw, '-o', source]);
    }
  }
  const output = join(work, `${index}.ktx2`);
  await run(tools.basisu, encodeArgs(role, source, output));
  texture.setImage(new Uint8Array(await readFile(output))).setMimeType(MODEL_ENCODE.ktx2Mime).setURI('');
}

export async function modelIO(): Promise<NodeIO> {
  await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
  return new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
}

export async function encodeModel(input: string, output: string, tools: Tools, overrideDir: string | null): Promise<void> {
  const io = await modelIO();
  const document = await io.read(input);
  const textures = document.getRoot().listTextures().filter(texture => texture.getMimeType() !== MODEL_ENCODE.ktx2Mime);
  const work = await mkdtemp(join(tmpdir(), 'encode-models-'));
  try {
    for (const [index, texture] of textures.entries()) await encodeTexture(document, texture, index, tools, work, overrideDir);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
  if (document.getRoot().listTextures().length > 0) document.createExtension(KHRTextureBasisu).setRequired(true);
  for (const extension of document.getRoot().listExtensionsUsed()) {
    if (extension.extensionName === 'EXT_texture_webp') extension.dispose();
  }
  await io.write(output, document);
}

async function main(): Promise<void> {
  const [basisu, dwebp, overrideRoot, ...models] = process.argv.slice(2);
  if (!basisu || !dwebp || !overrideRoot || models.length === 0) throw new Error('Usage: node tools/encode-models.ts BASISU DWEBP OVERRIDE_ROOT MODEL.glb...');
  for (const model of models) {
    const overrideDir = join(resolve(overrideRoot), basename(model, '.glb'));
    await encodeModel(model, model, { basisu, dwebp }, existsSync(overrideDir) ? overrideDir : null);
    process.stdout.write(`${model}\n`);
  }
}

if (process.argv[1] === import.meta.filename) await main();
