import * as THREE from 'three';
import { decodePanorama, PANORAMA_RGBE } from './panorama-rgbe.ts';
import { runBootWorker } from '../boot-worker.ts';
import { releaseAfterUpload } from './texture-release.ts';

export const PANORAMA = {
  path: 'hdr/' + PANORAMA_RGBE.original,
  packed: 'hdr/' + PANORAMA_RGBE.packed,
  width: PANORAMA_RGBE.width,
  height: PANORAMA_RGBE.height,
  sunU: 0.5952,
  sunElevation: 48,
  minimumSlope: 0.18,
  maximumSlope: 4.0,
  horizonScale: 1.45,
  sunkBelow: [0.02, 0.24],
  anisotropy: 16,
} as const;

const sourceSlope = Math.tan(THREE.MathUtils.degToRad(PANORAMA.sunElevation));

export function skyProjection(sun: THREE.Vector3, projection: THREE.Vector3): THREE.Vector3 {
  const reach = Math.hypot(sun.x, sun.z);
  const slope = THREE.MathUtils.clamp(sun.y / Math.max(reach, 0.0001), PANORAMA.minimumSlope, PANORAMA.maximumSlope);
  const sunk = THREE.MathUtils.smoothstep(-sun.y, ...PANORAMA.sunkBelow);
  return projection.set(reach > 0 ? sun.x / reach : 1, reach > 0 ? sun.z / reach : 0, THREE.MathUtils.lerp(sourceSlope / slope, PANORAMA.horizonScale, sunk));
}

export function createSkyRotation(captured: THREE.Vector3): (sun: THREE.Vector3, rotation: THREE.Euler) => void {
  const vertical = new THREE.Vector3(0, 1, 0);
  const yaw = new THREE.Quaternion();
  const pitch = new THREE.Quaternion();
  const turned = new THREE.Vector3();
  const azimuth = Math.atan2(captured.z, captured.x);
  return (sun, rotation) => {
    yaw.setFromAxisAngle(vertical, azimuth - Math.atan2(sun.z, sun.x));
    turned.copy(captured).applyQuaternion(yaw);
    pitch.setFromUnitVectors(turned, sun);
    rotation.setFromQuaternion(pitch.multiply(yaw));
  };
}

interface PanoramaPixels {
  readonly width: number;
  readonly height: number;
  readonly data: Uint16Array<ArrayBuffer>;
}

export function panoramaTexture({ width, height, data }: PanoramaPixels): THREE.DataTexture {
  if (data.length !== width * height * 4) throw new Error('Incomplete panorama');
  const photo = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.HalfFloatType);
  photo.colorSpace = THREE.LinearSRGBColorSpace;
  photo.magFilter = THREE.LinearFilter;
  photo.flipY = true;
  return releaseAfterUpload(photo);
}

async function readPanorama(): Promise<THREE.DataTexture> {
  const packed = typeof import.meta.env === 'object' && import.meta.env.PACKED_PANORAMA === true;
  const source = await new THREE.FileLoader().setResponseType('blob').loadAsync(packed ? PANORAMA.packed : PANORAMA.path);
  if (!(source instanceof Blob)) throw new Error('Invalid panorama data');
  if (typeof Worker !== 'undefined') {
    try {
      const worker = new Worker(new URL('./panorama-worker.ts', import.meta.url), { type: 'module' });
      const pixels = await runBootWorker<PanoramaPixels | null>(worker, { source, packed });
      if (pixels) return panoramaTexture(pixels);
    } catch (error: unknown) {
      console.warn('Decoding the Malibu panorama on the main thread.', error);
    }
  }
  return panoramaTexture(await decodePanorama({ source, packed }));
}

let pending: Promise<THREE.DataTexture> | undefined;

export function preloadSkyPanorama(): void {
  pending ??= preparePanorama();
  void pending.catch(() => undefined);
}

export function loadSkyPanorama(): Promise<THREE.DataTexture> {
  const photo = pending ?? preparePanorama();
  pending = undefined;
  return photo;
}

async function preparePanorama(): Promise<THREE.DataTexture> {
  const photo = await readPanorama();
  if (photo.image.width !== PANORAMA.width || photo.image.height !== PANORAMA.height) {
    photo.dispose();
    throw new Error('Expected a 4096 × 2048 Malibu sky panorama');
  }
  photo.wrapS = THREE.RepeatWrapping;
  photo.wrapT = THREE.ClampToEdgeWrapping;
  photo.generateMipmaps = true;
  photo.minFilter = THREE.LinearMipmapLinearFilter;
  photo.anisotropy = PANORAMA.anisotropy;
  photo.needsUpdate = true;
  return photo;
}

export const PANORAMA_UV_GLSL = `uniform vec3 uSkyProjection;
vec2 panoramaUv(vec3 dir) {
  vec2 toward = uSkyProjection.xy;
  float reach = length(dir.xz);
  vec2 bearing = reach > 0.00001 ? dir.xz / reach : toward;
  float forward = dot(toward, bearing);
  float side = dot(vec2(-toward.y, toward.x), bearing);
  float scale = mix(${PANORAMA.horizonScale}, uSkyProjection.z, smoothstep(0.30, 1.0, forward));
  float elevation = atan(max(dir.y, 0.0) * scale, max(reach, 0.00001));
  return vec2(atan(side, forward) / 6.2831853 + ${PANORAMA.sunU}, elevation / 3.14159265 + 0.5);
}`;

export const SKY_PANORAMA_GLSL = `${PANORAMA_UV_GLSL}
vec3 readPanorama(vec3 dir) {
  vec2 uv = panoramaUv(dir);
  vec2 dx = dFdx(uv), dy = dFdy(uv);
  dx.x -= floor(dx.x + 0.5);
  dy.x -= floor(dy.x + 0.5);
  return textureGrad(uDaySky, uv, dx, dy).rgb;
}`;
