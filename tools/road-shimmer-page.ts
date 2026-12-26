import * as THREE from 'three';
import { loadBuildingSun } from '../src/render/building-sun.ts';
import { FULL_QUALITY } from '../src/render/quality.ts';
import { createStage } from '../src/render/stage.ts';
import { loadTownTreeAssets } from '../src/world/open-world/town-trees.ts';
import { loadSantaMonica } from '../src/world/open-world/santa-monica.ts';
import { buildOpenWorldVenue } from '../src/world/open-world/venue.ts';
import { prepareSurfaceScans } from '../src/world/surfaces.ts';
import { venueInfo } from '../src/world/venue.ts';

const PROBE = {
  seconds: 6,
  fov: 62,
  warmupFrames: 90,
  loadDeadlineMs: 30000,
  frames: 96,
  smoothRadius: 2,
  erodePixels: 2,
  heatGain: 60,
  timedFrames: 60,
  roadMeshes: ['Malibu asphalt', 'Malibu white lines', 'Malibu yellow lines', 'Malibu crossing paint'],
  bands: ['far', 'mid', 'near'],
} as const;

interface Pose {
  readonly position: readonly [number, number, number];
  readonly yaw: number;
  readonly pitch: number;
}

const POSES: Readonly<Record<string, Pose>> = {
  road: { position: [1.8, 2.1, 226], yaw: 0.05, pitch: -0.09 },
  crossing: { position: [-3.5, 1.7, 160], yaw: -0.2, pitch: -0.06 },
  hills: { position: [-760, 3.5, 512], yaw: 0.35, pitch: 0.035 },
  ranges: { position: [60, 3, -652], yaw: 0.2, pitch: 0.05 },
  sun: { position: [-120, 2.1, 121.8], yaw: -1.62, pitch: -0.08 },
};

interface BandStats {
  pixels: number;
  temporalVariance: number;
  flicker: number;
}

interface ProbeResult {
  pose: string;
  pan: number;
  width: number;
  height: number;
  frames: number;
  total: BandStats;
  bands: Record<string, BandStats>;
  frameMs: number;
  drawMs: number;
  scale: number;
  heat: string;
}

interface ProbeWindow extends Window {
  probeResult?: ProbeResult | { error: string };
  probeStill?: () => string;
  probeReady?: boolean;
}

const probeWindow: ProbeWindow = window;
const params = new URLSearchParams(window.location.search);
const poseName = params.get('pose') ?? 'road';
const pan = Number(params.get('pan') ?? '0.0004');
const measure = params.get('measure') !== '0';

function element<T extends HTMLElement>(selector: string, type: new () => T): T {
  const found = document.querySelector(selector);
  if (!(found instanceof type)) throw new Error(`missing ${selector}`);
  return found;
}

async function run(): Promise<void> {
  const pose = POSES[poseName];
  if (!pose) throw new Error(`unknown pose ${poseName}`);
  const canvas = element('#game', HTMLCanvasElement);
  const manager = THREE.DefaultLoadingManager;
  let pending = true;
  let progressed = false;
  const previousProgress = manager.onProgress;
  manager.onProgress = (url, loaded, total) => {
    progressed = true;
    pending = loaded < total;
    previousProgress?.(url, loaded, total);
  };
  const stage = createStage(canvas);
  stage.renderer.toneMapping = THREE.AgXToneMapping;
  const [, townTrees, mountains] = await Promise.all([prepareSurfaceScans(stage.renderer), loadTownTreeAssets(), loadSantaMonica(), loadBuildingSun()]);
  const openWorld = buildOpenWorldVenue(venueInfo('world'), stage, true, townTrees, mountains);
  const venue = openWorld.venue;
  stage.scene.add(venue.group);
  stage.applyTier(FULL_QUALITY);
  venue.sky.setShadowMapSize(FULL_QUALITY.shadowMapSize);
  venue.road.tarSeal.value = Number(FULL_QUALITY.tarSeal);
  if (params.get('tar') === '0') venue.road.tarSeal.value = 0;
  if (params.get('normal') === '0') venue.road.material.normalScale.set(0, 0);
  const supersample = Number(params.get('ss') ?? '1');
  stage.applyTier({
    ...FULL_QUALITY,
    ambientOcclusion: params.get('ao') !== '0',
    morphologicalAA: params.get('smaa') !== '0',
    coastalAirSteps: params.get('air') === '0' ? 0 : FULL_QUALITY.coastalAirSteps,
    ...(supersample > 1 ? { pixelBudget: Number.MAX_SAFE_INTEGER, maxPixelRatio: supersample } : {}),
  });
  if (params.get('albedo') === '0') {
    venue.road.material.map = null;
    venue.road.material.needsUpdate = true;
  }
  if (params.get('mirror') === '0') stage.reflection.strength.value = 0;
  if (params.get('paint') === '0') venue.group.traverse((object) => { if (object.name.endsWith('lines')) object.visible = false; });
  const camera = stage.camera;
  camera.fov = PROBE.fov;
  camera.updateProjectionMatrix();
  const [px, py, pz] = pose.position;
  const place = (frame: number): void => {
    camera.position.set(px, py, pz);
    camera.rotation.set(pose.pitch, pose.yaw + frame * pan, 0, 'YXZ');
    camera.updateMatrixWorld();
  };
  const draw = (frame: number): void => {
    place(frame);
    openWorld.weather(PROBE.seconds, 0);
    venue.road.updateRain(0, 1);
    venue.sky.follow(px, pz);
    const drawn = stage.drawnSize();
    venue.update({ x: px, z: pz, yaw: pose.yaw, trackIndex: 0, viewportWidth: drawn.width, viewportHeight: drawn.height, treeDetailMetres: FULL_QUALITY.treeDetailMetres, hillOakMetres: FULL_QUALITY.hillOakMetres, townDetailMetres: FULL_QUALITY.townDetailMetres, grassDensity: FULL_QUALITY.grassDensity });
    stage.setCoastalSun(venue.sky.coastalSun);
    stage.setExposure(venue.sky.exposure);
    stage.setLens(0, false, 0, camera.matrixWorld, 0);
    venue.sky.update(camera, PROBE.seconds);
    stage.render(0);
  };
  await stage.compile(stage.scene);
  stage.primeNextFrame();
  const deadline = performance.now() + PROBE.loadDeadlineMs;
  for (let i = 0; i < PROBE.warmupFrames || (progressed && pending && performance.now() < deadline); i++) {
    draw(0);
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
  for (let i = 0; i < PROBE.warmupFrames; i++) {
    draw(0);
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
  probeWindow.probeStill = () => {
    draw(0);
    return canvas.toDataURL('image/png');
  };
  probeWindow.probeReady = true;
  if (!measure) return;
  const gl = stage.renderer.getContext();
  const drawn = stage.drawnSize();
  const scale = Math.max(1, Math.round(drawn.width / window.innerWidth));
  const width = Math.floor(drawn.width / scale), height = Math.floor(drawn.height / scale);
  const size = width * height;
  const mask = new Uint8Array(size).fill(1);
  for (let frame = 0; frame < PROBE.frames; frame++) {
    place(frame);
    const fullMask = roadMask(stage.renderer, stage.scene, camera, drawn.width, drawn.height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let all = 1;
        for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) all &= fullMask[(y * scale + dy) * drawn.width + x * scale + dx] ?? 0;
        mask[y * width + x] = (mask[y * width + x] ?? 0) & all;
      }
    }
  }
  let top = 0, bottom = height;
  for (let i = 0; i < size; i++) {
    if (!mask[i]) continue;
    const row = Math.floor(i / width);
    top = Math.max(top, row);
    bottom = Math.min(bottom, row);
  }
  const window5 = Array.from({ length: 2 * PROBE.smoothRadius + 1 }, () => new Float32Array(size));
  const varianceSum = new Float32Array(size), flickerSum = new Float32Array(size);
  const pixels = new Uint8Array(drawn.width * drawn.height * 4);
  const probe = new Uint8Array(4);
  const span = window5.length;
  let counted = 0;
  const timed = performance.now();
  for (let frame = 0; frame < PROBE.timedFrames; frame++) {
    draw(frame);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, probe);
  }
  const drawMs = (performance.now() - timed) / PROBE.timedFrames;
  const started = performance.now();
  const weight = 1 / (scale * scale);
  for (let frame = 0; frame < PROBE.frames; frame++) {
    draw(frame);
    gl.readPixels(0, 0, drawn.width, drawn.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    const latest = window5[frame % span];
    if (!latest) continue;
    latest.fill(0);
    for (let y = 0; y < height * scale; y++) {
      const row = Math.floor(y / scale) * width;
      for (let x = 0; x < width * scale; x++) {
        const o = (y * drawn.width + x) * 4;
        const i = row + Math.floor(x / scale);
        latest[i] = (latest[i] ?? 0) + weight * (0.2126 * (pixels[o] ?? 0) + 0.7152 * (pixels[o + 1] ?? 0) + 0.0722 * (pixels[o + 2] ?? 0));
      }
    }
    if (frame < span - 1) continue;
    const centre = window5[(frame - PROBE.smoothRadius) % span];
    const before = window5[(frame - PROBE.smoothRadius - 1) % span];
    const after = window5[(frame - PROBE.smoothRadius + 1) % span];
    if (!centre || !before || !after) continue;
    for (let i = 0; i < size; i++) {
      let sum = 0;
      for (const values of window5) sum += values[i] ?? 0;
      const c = centre[i] ?? 0;
      const residual = c - sum / span;
      varianceSum[i] = (varianceSum[i] ?? 0) + residual * residual;
      flickerSum[i] = (flickerSum[i] ?? 0) + Math.abs((before[i] ?? 0) - 2 * c + (after[i] ?? 0));
    }
    counted++;
  }
  const frameMs = (performance.now() - started) / PROBE.frames;
  const empty = (): BandStats => ({ pixels: 0, temporalVariance: 0, flicker: 0 });
  const total = empty();
  const bands: Record<string, BandStats> = Object.fromEntries(PROBE.bands.map((band) => [band, empty()]));
  const heat = document.createElement('canvas');
  heat.width = width;
  heat.height = height;
  const heatContext = heat.getContext('2d');
  const heatImage = heatContext?.createImageData(width, height);
  for (let i = 0; i < size; i++) {
    const variance = (varianceSum[i] ?? 0) / Math.max(1, counted);
    const flicker = (flickerSum[i] ?? 0) / Math.max(1, counted);
    const row = Math.floor(i / width);
    if (heatImage) {
      const o = ((height - 1 - row) * width + (i % width)) * 4;
      const glow = Math.min(255, flicker * PROBE.heatGain);
      heatImage.data[o] = glow;
      heatImage.data[o + 1] = mask[i] ? Math.min(255, glow * 0.5 + 40) : glow * 0.5;
      heatImage.data[o + 2] = mask[i] ? 60 : 0;
      heatImage.data[o + 3] = 255;
    }
    if (!mask[i]) continue;
    const share = (top - row) / Math.max(1, top - bottom);
    const band = bands[PROBE.bands[Math.min(2, Math.floor(share * 3))] ?? 'near'];
    for (const stats of [total, band]) {
      if (!stats) continue;
      stats.pixels++;
      stats.temporalVariance += variance;
      stats.flicker += flicker;
    }
  }
  for (const stats of [total, ...Object.values(bands)]) {
    stats.temporalVariance /= Math.max(1, stats.pixels);
    stats.flicker /= Math.max(1, stats.pixels);
  }
  if (heatImage) heatContext?.putImageData(heatImage, 0, 0);
  probeWindow.probeResult = { pose: poseName, pan, width, height, frames: PROBE.frames, scale, total, bands, frameMs, drawMs, heat: heat.toDataURL('image/png') };
}

function roadMask(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, width: number, height: number): Uint8Array {
  const white = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const black = new THREE.MeshBasicMaterial({ color: 0x000000 });
  const names = new Set<string>(PROBE.roadMeshes);
  const swapped: [THREE.Mesh, THREE.Material | THREE.Material[]][] = [];
  const hidden: THREE.Object3D[] = [];
  scene.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      swapped.push([object, object.material]);
      object.material = names.has(object.name) ? white : black;
    } else if ((object instanceof THREE.Points || object instanceof THREE.Line || object instanceof THREE.Sprite) && object.visible) {
      object.visible = false;
      hidden.push(object);
    }
  });
  const target = new THREE.WebGLRenderTarget(width, height);
  const fog = scene.fog, background = scene.background;
  scene.fog = null;
  scene.background = new THREE.Color(0x000000);
  renderer.setRenderTarget(target);
  renderer.clear();
  renderer.render(scene, camera);
  const pixels = new Uint8Array(width * height * 4);
  renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels);
  renderer.setRenderTarget(null);
  scene.fog = fog;
  scene.background = background;
  for (const [mesh, material] of swapped) mesh.material = material;
  for (const object of hidden) object.visible = true;
  target.dispose();
  const raw = new Uint8Array(width * height);
  for (let i = 0; i < raw.length; i++) raw[i] = (pixels[i * 4] ?? 0) > 127 ? 1 : 0;
  const eroded = new Uint8Array(raw.length);
  const e = PROBE.erodePixels;
  for (let y = e; y < height - e; y++) {
    for (let x = e; x < width - e; x++) {
      let keep = 1;
      for (let dy = -e; dy <= e && keep; dy++) for (let dx = -e; dx <= e && keep; dx++) keep = raw[(y + dy) * width + x + dx] ?? 0;
      eroded[y * width + x] = keep;
    }
  }
  return eroded;
}

run().catch((error: unknown) => {
  probeWindow.probeResult = { error: error instanceof Error ? `${error.message}\n${error.stack ?? ''}` : String(error) };
});
