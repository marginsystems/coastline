import * as THREE from 'three';
import { skyShares } from './sky-bridge.ts';
import { PROBE_FORMAT, type decodeStreetProbes } from './street-probe-data.ts';
import { releaseAfterUpload } from './texture-release.ts';

export const STREET_PROBES = {
  file: 'models/scenery/malibu-street.bin',
  weight: 0.78,
  lift: 0.04,
  offset: 0.68,
  ceiling: 16,
  border: 16,
  sunGain: 1,
  minConfidence: 0.12,
  fullConfidence: 0.55,
  ambientFloor: 0.015,
  maxWaitMs: 60000,
  arrivalMs: 900,
} as const;

export const streetProbeUniforms = {
  uStreetProbes: { value: null as THREE.DataArrayTexture | null },
  uStreetProbeBlend: { value: 0 },
  uProbeGrid: { value: new THREE.Vector4() },
  uProbeHeights: { value: new THREE.Vector4() },
  uProbeRanges: { value: [new THREE.Vector3(), new THREE.Vector3()] },
  uOpenSkyMoment: { value: new THREE.Vector4() },
  uSkyMomentDelta: { value: new THREE.Vector3() },
  uOpenSkyEnergy: { value: new THREE.Vector3() },
  uProbeSunTint: { value: new THREE.Color() },
};

let loadedAt = Number.POSITIVE_INFINITY;

export function streetProbeBlend(now: number, ready = loadedAt): number {
  return STREET_PROBES.weight * THREE.MathUtils.smoothstep(now - ready, 0, STREET_PROBES.arrivalMs);
}

export function skyMomentDelta(baked: THREE.Vector4, rotation: THREE.Euler, daylight: number, delta: THREE.Vector3): void {
  delta.set(baked.x, baked.y, baked.z).applyEuler(rotation);
  delta.set(delta.x - baked.x, delta.y - baked.y, delta.z - baked.z).multiplyScalar(skyShares(daylight).day);
}

type Volume = ReturnType<typeof decodeStreetProbes>;

async function expand(buffer: ArrayBuffer, signal: AbortSignal): Promise<Volume> {
  const { default: ProbeWorker } = await import('./street-probe-worker.ts?worker&inline');
  signal.throwIfAborted();
  const worker = new ProbeWorker();
  try {
    return await new Promise<Volume>((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      worker.onerror = (event) => reject(new Error(event.message || 'Street probe worker failed'));
      worker.onmessageerror = () => reject(new Error('Street probe transfer failed'));
      worker.onmessage = (event: MessageEvent<Volume>) => resolve(event.data);
      worker.postMessage(buffer, [buffer]);
    });
  } finally {
    worker.terminate();
  }
}

export function streetProbeTexture({ grid, data }: Volume): THREE.DataArrayTexture {
  const layers = PROBE_FORMAT.levels * PROBE_FORMAT.layersPerLevel;
  if (grid.heights[3] >= STREET_PROBES.ceiling || data.length !== grid.width * grid.depth * layers * PROBE_FORMAT.channels) throw new Error('Invalid probe texture dimensions');
  const texture = new THREE.DataArrayTexture(data, grid.width, grid.depth, layers);
  texture.name = 'Malibu Cycles skylight and indirect sun';
  texture.colorSpace = THREE.NoColorSpace;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = false;
  texture.flipY = false;
  texture.needsUpdate = true;
  return releaseAfterUpload(texture);
}

async function readVolume(signal: AbortSignal): Promise<void> {
  const response = await fetch(STREET_PROBES.file, { signal });
  if (!response.ok || !response.body) throw new Error(`Street probe bake HTTP ${response.status}`);
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
  const volume = await expand(await new Response(stream).arrayBuffer(), signal);
  signal.throwIfAborted();
  const { grid } = volume;
  const uniforms = streetProbeUniforms;
  uniforms.uStreetProbes.value = streetProbeTexture(volume);
  uniforms.uProbeGrid.value.set(...grid.origin, grid.spacing, grid.floorRange);
  uniforms.uProbeHeights.value.set(...grid.heights);
  uniforms.uProbeRanges.value = grid.ranges.map(rgb => new THREE.Vector3(...rgb));
  uniforms.uOpenSkyMoment.value.fromArray(grid.openSky);
  uniforms.uOpenSkyEnergy.value.fromArray(grid.openSky, 4);
  loadedAt = performance.now();
}

let loading: Promise<void> | undefined;

async function prepareProbes(): Promise<void> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), STREET_PROBES.maxWaitMs);
  try {
    const expired = new Promise<never>((_, reject) => {
      controller.signal.addEventListener('abort', () => reject(new Error('Street probe loading timed out')), { once: true });
    });
    await Promise.race([readVolume(controller.signal), expired]);
  } finally {
    clearTimeout(timeout);
  }
}

export function loadStreetProbes(): Promise<void> {
  loading ??= prepareProbes().catch((error: unknown) => {
    loading = undefined;
    console.warn('Using the street sky estimate. Could not load the Cycles probes.', error);
  });
  return loading;
}
