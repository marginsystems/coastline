import * as THREE from 'three';
import { rangeSpan } from './terrain-span.ts';
import { mountainMaterial } from './mountain-material.ts';
import type { MountainSurface } from './santa-monica-data.ts';

export const SANTA_MONICA = {
  file: 'models/scenery/santa-monica.bin',
  timeoutMs: 15000,
  order: 40,
} as const;

async function unpack(bytes: ArrayBuffer, signal: AbortSignal): Promise<MountainSurface> {
  const { default: MountainWorker } = await import('./santa-monica-worker.ts?worker&inline');
  signal.throwIfAborted();
  const worker = new MountainWorker();
  try {
    return await new Promise<MountainSurface>((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      worker.onerror = (event) => {
        event.preventDefault();
        reject(new Error(event.message || 'Could not prepare terrain'));
      };
      worker.onmessageerror = () => reject(new Error('Terrain transfer failed'));
      worker.onmessage = (event: MessageEvent<MountainSurface>) => resolve(event.data);
      worker.postMessage(bytes, [bytes]);
    });
  } finally {
    worker.terminate();
  }
}

async function fetchRanges(signal: AbortSignal): Promise<MountainSurface> {
  const response = await fetch(SANTA_MONICA.file, { signal });
  if (!response.ok || !response.body) throw new Error(`Terrain HTTP ${response.status}`);
  const inflated = response.body.pipeThrough(new DecompressionStream('gzip'));
  return unpack(await new Response(inflated).arrayBuffer(), signal);
}

let preparation: Promise<MountainSurface | null> | undefined;

export function loadSantaMonica(): Promise<MountainSurface | null> {
  if (typeof Worker === 'undefined') return Promise.resolve(null);
  if (preparation) return preparation;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), SANTA_MONICA.timeoutMs);
  const timeout = new Promise<never>((_, reject) => {
    abort.signal.onabort = () => reject(abort.signal.reason);
  });
  preparation = Promise.race([fetchRanges(abort.signal), timeout]).catch((error: unknown) => {
    preparation = undefined;
    console.warn('Using the alternate Malibu skyline. Could not load the mountain bake.', error);
    return null;
  }).finally(() => clearTimeout(timer));
  return preparation;
}

export function buildSantaMonica(surface: MountainSurface, sky: THREE.ShaderMaterial) {
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(new THREE.BufferAttribute(surface.indices, 1));
  geometry.setAttribute('position', new THREE.BufferAttribute(surface.positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(surface.uv, 2));
  const material = mountainMaterial(surface, sky);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Santa Monica Mountains';
  mesh.frustumCulled = false;
  mesh.renderOrder = SANTA_MONICA.order;
  rangeSpan(mesh, surface.strips);
  const group = new THREE.Group();
  group.name = 'Malibu distant ranges';
  group.add(mesh);
  return {
    group,
    dispose() {
      material.dispose();
      geometry.dispose();
    },
  };
}
