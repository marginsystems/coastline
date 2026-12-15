import * as THREE from 'three';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';

export const SURFACES = {
  anisotropy: 16,
  directory: 'textures',
  workerLimit: 4,
  loadAttempts: 3,
  retryDelayMs: 1500,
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

async function transcodeScans(renderer: THREE.WebGLRenderer): Promise<void> {
  const ktx = new KTX2Loader().detectSupport(renderer).setWorkerLimit(SURFACES.workerLimit);
  await Promise.all(surfaceFiles().map(async url => {
    try {
      compressedScans.set(url, await withRetries(() => ktx.loadAsync(url), SURFACES.loadAttempts, SURFACES.retryDelayMs));
    } catch (error: unknown) {
      console.error(`Surface map ${url} failed after ${SURFACES.loadAttempts} attempts; that surface renders without it.`, error);
    }
  }));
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
  const texture = compressed?.clone() ?? new THREE.Texture();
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
