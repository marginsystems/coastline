export const LOCAL_ASSETS = {
  directory: 'local',
  manifest: 'local/manifest.json',
  remoteOrigin: 'https://coastline-assets.basedpeepo137.workers.dev',
} as const;

export interface LocalManifest {
  readonly sounds: readonly string[];
  readonly cast: readonly string[];
  readonly motion: string | null;
  readonly character: string | null;
}

export const NO_LOCAL_ASSETS: LocalManifest = { sounds: [], cast: [], motion: null, character: null };

const SAFE_NAME = /^[a-z0-9][a-z0-9-]*$/;

function names(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === 'string' && SAFE_NAME.test(entry));
}

function singleName(value: unknown): string | null {
  return typeof value === 'string' && SAFE_NAME.test(value) ? value : null;
}

export function parseLocalManifest(value: unknown): LocalManifest {
  if (typeof value !== 'object' || value === null) return NO_LOCAL_ASSETS;
  return {
    sounds: names(Reflect.get(value, 'sounds')),
    cast: names(Reflect.get(value, 'cast')),
    motion: singleName(Reflect.get(value, 'motion')),
    character: singleName(Reflect.get(value, 'character')),
  };
}

let assetBase: string = LOCAL_ASSETS.directory;

export const localSoundUrl = (name: string): string => `${assetBase}/audio/${name}.ogg`;
export const localCastUrl = (file: string): string => `${assetBase}/models/cast/${file}.glb`;
export const localMotionUrl = (file: string): string => `${assetBase}/models/${file}.bin`;
export const localCharacterUrl = (file: string): string => `${assetBase}/models/${file}.glb`;

let pending: Promise<LocalManifest> | null = null;

async function fetchJsonManifest(url: string): Promise<LocalManifest | null> {
  try {
    const response = await fetch(url);
    if (!response.ok || !(response.headers.get('content-type') ?? '').includes('json')) return null;
    return parseLocalManifest(await response.json());
  } catch {
    return null;
  }
}

async function fetchManifest(): Promise<LocalManifest> {
  const local = await fetchJsonManifest(LOCAL_ASSETS.manifest);
  if (local) {
    assetBase = LOCAL_ASSETS.directory;
    return local;
  }
  if (typeof location !== 'undefined' && location.hostname.endsWith('.openwebarcade.com')) {
    const remote = await fetchJsonManifest(`${LOCAL_ASSETS.remoteOrigin}/manifest.json`);
    if (remote) {
      assetBase = LOCAL_ASSETS.remoteOrigin;
      return remote;
    }
  }
  return NO_LOCAL_ASSETS;
}

export function localAssets(): Promise<LocalManifest> {
  pending ??= fetchManifest();
  return pending;
}
