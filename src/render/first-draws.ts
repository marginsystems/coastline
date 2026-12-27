import * as THREE from 'three';
import { shapeKey } from './stage-compile.ts';

export const FIRST_DRAWS = {
  vertices: 3,
  largestBatch: 64,
  startupBatches: 2,
  submitMs: 8,
  slowMs: 110,
  quickMs: 45,
  pollMs: 3,
  mostPolls: 2000,
} as const;

type AnyAttribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;

function blankAttribute(source: AnyAttribute, buffers: Map<THREE.InterleavedBuffer, THREE.InterleavedBuffer>): AnyAttribute {
  const { vertices } = FIRST_DRAWS;
  if (source instanceof THREE.InterleavedBufferAttribute) {
    let data = buffers.get(source.data);
    if (!data) {
      const { array, stride } = source.data;
      const blank = array.slice(0, stride * vertices).fill(0);
      data = source.data instanceof THREE.InstancedInterleavedBuffer
        ? new THREE.InstancedInterleavedBuffer(blank, stride, source.data.meshPerAttribute)
        : new THREE.InterleavedBuffer(blank, stride);
      buffers.set(source.data, data);
    }
    return new THREE.InterleavedBufferAttribute(data, source.itemSize, source.offset, source.normalized);
  }
  const blank = source.array.slice(0, source.itemSize * vertices).fill(0);
  const attribute = source instanceof THREE.InstancedBufferAttribute
    ? new THREE.InstancedBufferAttribute(blank, source.itemSize, source.normalized, source.meshPerAttribute)
    : new THREE.BufferAttribute(blank, source.itemSize, source.normalized);
  attribute.gpuType = source.gpuType;
  return attribute;
}

function blankGeometry(source: THREE.BufferGeometry): THREE.BufferGeometry {
  const buffers = new Map<THREE.InterleavedBuffer, THREE.InterleavedBuffer>();
  const geometry = source instanceof THREE.InstancedBufferGeometry ? new THREE.InstancedBufferGeometry() : new THREE.BufferGeometry();
  if (geometry instanceof THREE.InstancedBufferGeometry) geometry.instanceCount = 1;
  for (const [name, attribute] of Object.entries(source.attributes)) geometry.setAttribute(name, blankAttribute(attribute, buffers));
  for (const name of ['position', 'normal', 'color'] as const) {
    const morphs = source.morphAttributes[name];
    if (morphs) geometry.morphAttributes[name] = morphs.map((morph) => blankAttribute(morph, buffers));
  }
  geometry.morphTargetsRelative = source.morphTargetsRelative;
  return geometry;
}

export function standIn(mesh: THREE.Mesh, material: THREE.Material): THREE.Mesh {
  const geometry = blankGeometry(mesh.geometry);
  let stand: THREE.Mesh;
  if (mesh instanceof THREE.InstancedMesh) {
    const batch = new THREE.InstancedMesh(geometry, material, 1);
    if (mesh.instanceColor) batch.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(mesh.instanceColor.itemSize), mesh.instanceColor.itemSize);
    stand = batch;
  } else if (mesh instanceof THREE.SkinnedMesh) {
    const skinned = new THREE.SkinnedMesh(geometry, material);
    skinned.bind(mesh.skeleton, mesh.bindMatrix);
    stand = skinned;
  } else stand = new THREE.Mesh(geometry, material);
  stand.receiveShadow = mesh.receiveShadow;
  stand.frustumCulled = false;
  return stand;
}

function layoutKey(geometry: THREE.BufferGeometry): string {
  return Object.entries(geometry.attributes).map(([name, attribute]) => {
    const { array } = attribute;
    const stride = attribute instanceof THREE.InterleavedBufferAttribute ? `${attribute.data.stride}@${attribute.offset}` : '';
    return `${name}${attribute.itemSize}${array.constructor.name}${attribute.normalized ? 'n' : ''}${stride}`;
  }).sort().join();
}

export function collectFirstDraws(meshes: readonly THREE.Mesh[], programsOf: (material: THREE.Material) => string): THREE.Mesh[] {
  const seen = new Set<string>(), draws: THREE.Mesh[] = [];
  for (const mesh of meshes) {
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      const programs = programsOf(material);
      if (!programs || !material.visible) continue;
      const blend = [material.transparent, material.blending, material.premultipliedAlpha, material.alphaToCoverage, material.colorWrite].join();
      const key = `${programs}:${shapeKey(mesh)}:${blend}:${layoutKey(mesh.geometry)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      draws.push(standIn(mesh, material));
    }
  }
  return draws;
}

export function sceneBuffer(samples: number, depthTexture: THREE.DepthTexture): THREE.WebGLRenderTarget {
  return new THREE.WebGLRenderTarget(depthTexture.image.width, depthTexture.image.height, {
    depthTexture, resolveDepthBuffer: true, resolveStencilBuffer: false, type: THREE.HalfFloatType,
    samples, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
  });
}

export function warmupScene(scene: THREE.Scene, camera: THREE.Camera): THREE.Scene {
  const stage = new THREE.Scene();
  stage.matrixWorldAutoUpdate = false;
  stage.fog = scene.fog;
  stage.environment = scene.environment;
  stage.environmentIntensity = scene.environmentIntensity;
  stage.environmentRotation.copy(scene.environmentRotation);
  scene.traverseVisible((object) => {
    if (object instanceof THREE.Light && object.layers.test(camera.layers)) stage.children.push(object);
  });
  return stage;
}

export interface FirstDrawDeps {
  readonly startup?: boolean;
  readonly draw: (stage: THREE.Scene) => void;
  readonly settled: () => Promise<void>;
  readonly now: () => number;
  readonly unseen: () => boolean;
}

export async function drawInBatches(draws: readonly THREE.Mesh[], scene: THREE.Scene, camera: THREE.Camera, deps: FirstDrawDeps, onBatch?: (done: number) => void): Promise<void> {
  const pending: { started: number; end: number; size: number; ready: Promise<void> }[] = [];
  const lighting = deps.startup ? warmupScene(scene, camera) : null;
  const limit = deps.startup ? FIRST_DRAWS.startupBatches : 1;
  let size = 1, at = 0;
  try {
    while (at < draws.length) {
      const started = deps.now();
      if (deps.unseen()) size = FIRST_DRAWS.largestBatch;
      const stage = lighting ?? warmupScene(scene, camera);
      stage.environment = scene.environment;
      stage.environmentIntensity = scene.environmentIntensity;
      stage.environmentRotation.copy(scene.environmentRotation);
      const lights = stage.children.length;
      stage.children.push(...draws.slice(at, at + size));
      deps.draw(stage);
      stage.children.length = lights;
      at = Math.min(draws.length, at + size);
      const ready = deps.settled();
      void ready.catch(() => undefined);
      pending.push({ started, end: at, size, ready });
      const drain = at === draws.length || deps.now() - started >= FIRST_DRAWS.submitMs;
      while (pending.length >= (drain ? 1 : limit)) {
        const batch = pending.shift();
        if (!batch) break;
        await batch.ready;
        onBatch?.(batch.end);
        const spent = deps.now() - batch.started;
        if (spent > FIRST_DRAWS.slowMs) size = Math.max(1, batch.size >> 1);
        else if (spent < FIRST_DRAWS.quickMs) size = Math.min(FIRST_DRAWS.largestBatch, batch.size * 2);
      }
    }
  } finally {
    if (pending.length) await Promise.allSettled(pending.map(batch => batch.ready));
    for (const mesh of draws) {
      mesh.geometry.dispose();
      if (mesh instanceof THREE.InstancedMesh) mesh.dispose();
    }
  }
}

export async function drawsSettled(gl: WebGLRenderingContext | WebGL2RenderingContext): Promise<void> {
  if (!('fenceSync' in gl)) return;
  const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  gl.flush();
  try {
    for (let poll = 0; fence && poll < FIRST_DRAWS.mostPolls; poll++) {
      await new Promise<void>((resolve) => setTimeout(resolve, FIRST_DRAWS.pollMs));
      if (gl.getSyncParameter(fence, gl.SYNC_STATUS) === gl.SIGNALED) break;
    }
  } finally {
    gl.deleteSync(fence);
  }
}

export function programsHeld(renderer: Pick<THREE.WebGLRenderer, 'properties'>, material: THREE.Material): string {
  const held: unknown = renderer.properties.get(material);
  const programs: unknown = held && typeof held === 'object' && 'programs' in held ? held.programs : null;
  return programs instanceof Map ? [...programs.keys()].sort().join('&') : '';
}

export function drawForFirstTime(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget, camera: THREE.Camera, stage: THREE.Scene): void {
  const previous = renderer.getRenderTarget(), { autoClear } = renderer, { needsUpdate } = renderer.shadowMap;
  renderer.shadowMap.needsUpdate = stage.children.some((child) => child instanceof THREE.DirectionalLight && child.castShadow && !child.shadow.map);
  renderer.autoClear = false;
  try {
    renderer.setRenderTarget(target);
    renderer.render(stage, camera);
  } finally {
    renderer.setRenderTarget(previous);
    renderer.autoClear = autoClear;
    renderer.shadowMap.needsUpdate = needsUpdate;
  }
}
