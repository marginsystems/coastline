import * as THREE from 'three';
import { whenSceneryMayLoad } from '../boot-gate.ts';
import { joinKtx2 } from './ktx2-parts.ts';
import { bindTextureTranscoder } from './model-loader.ts';

export const SURFACES = {
  anisotropy: 16,
  directory: 'textures',
  loadAttempts: 3,
  retryDelayMs: 1500,
  sharpDirectory: 'textures/sharp',
  sharpAtOnce: 2,
  sharpFirst: ['asphalt', 'sidewalk', 'kerb', 'concrete', 'grass', 'stucco', 'brick', 'facade'],
} as const;

export const SURFACE_NAMES = ['asphalt', 'beach_sand', 'concrete', 'gravel', 'grass', 'bark', 'tiles', 'rock', 'guardrail', 'facade', 'stucco', 'brick', 'sidewalk', 'kerb', 'hill_grass', 'hill_rock', 'road_shoulder', 'trampled_sand'] as const;

export type SurfaceName = typeof SURFACE_NAMES[number];

export interface SurfaceMaps {
  readonly map: THREE.Texture;
  readonly normalMap: THREE.Texture;
  readonly roughnessMap: THREE.Texture;
}

export const UNROUGH_SURFACES = ['grass', 'bark', 'hill_rock', 'trampled_sand'] as const satisfies readonly SurfaceName[];

export type RoughSurface = Exclude<SurfaceName, typeof UNROUGH_SURFACES[number]>;

export function surfaceUrl(name: SurfaceName, kind: 'diff' | 'nor_gl'): string;
export function surfaceUrl(name: RoughSurface, kind: 'diff' | 'nor_gl' | 'rough'): string;
export function surfaceUrl(name: SurfaceName, kind: 'diff' | 'nor_gl' | 'rough'): string {
  return `${SURFACES.directory}/${name}_${kind}.ktx2`;
}

const unroughSurfaces = new Set<SurfaceName>(UNROUGH_SURFACES);

function isRough(name: SurfaceName): name is RoughSurface {
  return !unroughSurfaces.has(name);
}

export function surfaceFiles(): readonly string[] {
  return SURFACE_NAMES.flatMap(name => isRough(name)
    ? [surfaceUrl(name, 'diff'), surfaceUrl(name, 'nor_gl'), surfaceUrl(name, 'rough')]
    : [surfaceUrl(name, 'diff'), surfaceUrl(name, 'nor_gl')]);
}

export function sharpUrl(url: string): string {
  return url.replace(SURFACES.directory, SURFACES.sharpDirectory).replace(/\.ktx2$/, '.bin');
}

export function sharpenOrder(): readonly string[] {
  const rank = (url: string): number => {
    const at = SURFACES.sharpFirst.findIndex((name) => url.startsWith(`${SURFACES.directory}/${name}_`));
    return at < 0 ? SURFACES.sharpFirst.length : at;
  };
  return [...surfaceFiles()].sort((a, b) => rank(a) - rank(b));
}

const loader = new THREE.TextureLoader();
const compressedScans = new Map<string, THREE.CompressedTexture>();
const decodedTextures = new Set<THREE.Texture>();
let scanPreparation: Promise<void> | undefined;

export async function withRetries<T>(load: () => Promise<T>, attempts: number, delayMs: number, wait: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms))): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await load();
    } catch (error: unknown) {
      if (attempt >= attempts) throw error;
      await wait(delayMs * attempt);
    }
  }
}

const smallFiles = new Map<string, Uint8Array>();
const handedOut = new Map<string, THREE.CompressedTexture[]>();

async function bytesOf(url: string): Promise<Uint8Array> {
  const reply = await fetch(url);
  if (!reply.ok) throw new Error(`${url} answered ${reply.status}`);
  return new Uint8Array(await reply.arrayBuffer());
}

const patiently = (url: string): Promise<Uint8Array> => withRetries(() => bytesOf(url), SURFACES.loadAttempts, SURFACES.retryDelayMs);

type Transcode = (bytes: Uint8Array) => Promise<THREE.CompressedTexture>;

function transcodeWith(renderer: THREE.WebGLRenderer): Transcode {
  const ktx = bindTextureTranscoder(renderer);
  return (bytes) => new Promise((resolve, reject) => { ktx.parse(bytes.slice().buffer, resolve, reject); });
}

export function replaceImage(texture: THREE.CompressedTexture, { source, mipmaps }: THREE.CompressedTexture): void {
  texture.source = source;
  texture.mipmaps = mipmaps;
  texture.needsUpdate = true;
}

async function sharpenScan(url: string, transcode: Transcode): Promise<void> {
  const [small, sharp] = await Promise.all([smallFiles.get(url) ?? patiently(url), patiently(sharpUrl(url))]);
  const whole = await transcode(joinKtx2(small, sharp)), held = compressedScans.get(url);
  if (!held) return;
  const stale = [held, ...handedOut.get(url) ?? []];
  for (const texture of stale) texture.dispose();
  for (const texture of stale) replaceImage(texture, whole);
}

async function sharpenScans(transcode: Transcode): Promise<void> {
  const waiting = [...sharpenOrder()];
  await Promise.all(Array.from({ length: SURFACES.sharpAtOnce }, async () => {
    for (let url = waiting.shift(); url; url = waiting.shift()) {
      await sharpenScan(url, transcode).catch((error: unknown) => console.warn(`Surface map ${url} stays at its small size.`, error));
      smallFiles.delete(url);
    }
  }));
}

async function transcodeScans(renderer: THREE.WebGLRenderer): Promise<void> {
  const transcode = transcodeWith(renderer);
  await Promise.all(surfaceFiles().map(async url => {
    try {
      const small = await patiently(url);
      smallFiles.set(url, small);
      compressedScans.set(url, await transcode(small));
    } catch (error: unknown) {
      console.error(`Surface map ${url} failed after ${SURFACES.loadAttempts} attempts; that surface renders without it.`, error);
    }
  }));
  void whenSceneryMayLoad().then(() => sharpenScans(transcode));
}

export function prepareSurfaceScans(renderer: THREE.WebGLRenderer): Promise<void> {
  if (typeof Worker === 'undefined' || typeof WebAssembly === 'undefined') return Promise.resolve();
  scanPreparation ??= transcodeScans(renderer);
  return scanPreparation;
}

const tiledCache = new Map<string, THREE.Texture>();

export function loadedDecodedTextures(): readonly THREE.Texture[] {
  return [...decodedTextures];
}

export function loadDecodedTexture(url: string, onLoad?: (texture: THREE.Texture) => void, onError?: () => void): THREE.Texture {
  if (typeof Image === 'undefined') return loader.load(url, onLoad, undefined, onError);
  const texture = new THREE.Texture();
  const image = new Image();
  image.decoding = 'async';
  image.crossOrigin = 'anonymous';
  const commit = (): void => {
    texture.image = image;
    texture.needsUpdate = true;
    decodedTextures.add(texture);
    onLoad?.(texture);
  };
  texture.addEventListener('dispose', () => { decodedTextures.delete(texture); });
  image.onload = () => {
    if (typeof image.decode === 'function') {
      void image.decode().then(commit, commit);
    } else {
      commit();
    }
  };
  image.onerror = () => { onError?.(); };
  image.src = url;
  return texture;
}

export function tiledTexture(url: string, colour: boolean, repeatU: number, repeatV: number): THREE.Texture {
  const compressed = compressedScans.get(url);
  const key = `${compressed ? 'k' : 'm'}|${url}|${colour ? 1 : 0}|${repeatU}|${repeatV}`;
  const cached = tiledCache.get(key);
  if (cached) return cached;
  const copy = compressed?.clone(), texture = copy ?? new THREE.Texture();
  if (copy) handedOut.set(url, [...handedOut.get(url) ?? [], copy]);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeatU, repeatV);
  texture.anisotropy = SURFACES.anisotropy;
  if (colour) texture.colorSpace = THREE.SRGBColorSpace;
  tiledCache.set(key, texture);
  return texture;
}

export function surfaceMaps(name: RoughSurface, repeatU: number = 1, repeatV: number = repeatU): SurfaceMaps {
  return {
    map: tiledTexture(surfaceUrl(name, 'diff'), true, repeatU, repeatV),
    normalMap: tiledTexture(surfaceUrl(name, 'nor_gl'), false, repeatU, repeatV),
    roughnessMap: tiledTexture(surfaceUrl(name, 'rough'), false, repeatU, repeatV),
  };
}
