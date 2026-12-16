import * as THREE from 'three';
import { reliefAt } from '../../../sim/world/relief.ts';
import { reliefSlack, reliefState } from '../../render/relief.ts';
import { canopyTravel } from './canopy-shadows.ts';

export function viewKey(camera: THREE.Camera): THREE.Object3D {
  return camera.parent instanceof THREE.CubeCamera ? camera.parent : camera;
}

const fixtures = new WeakSet<THREE.InstancedMesh>();

export function rigidFixture(mesh: THREE.InstancedMesh) {
  if (mesh.morphTexture || Object.values(mesh.geometry.attributes).some(a =>
    a instanceof THREE.InstancedBufferAttribute ||
    (a instanceof THREE.InterleavedBufferAttribute && a.data instanceof THREE.InstancedInterleavedBuffer)
  )) return mesh;
  if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
  mesh.frustumCulled = false;
  fixtures.add(mesh);
  return mesh;
}

interface Batch {
  readonly mesh: THREE.InstancedMesh;
  readonly matrices: THREE.InstancedBufferAttribute;
  readonly colours: THREE.InstancedBufferAttribute | null;
  readonly count: number;
}

interface Pack {
  readonly matrices: THREE.InstancedBufferAttribute;
  readonly colours: THREE.InstancedBufferAttribute | null;
  readonly slots: Int32Array;
  readonly lastEye: THREE.Matrix4;
  readonly lastLight: THREE.Matrix4;
  readonly lastWorld: THREE.Matrix4;
  matrixVersion: number;
  colourVersion: number;
  sourceCount: number;
  keep: number;
  hasLight: boolean;
  caster: boolean;
  reliefSign: number;
  reliefEye: number;
  valid: boolean;
}

interface Bounds {
  readonly spheres: Float64Array;
  readonly placed: THREE.Matrix4;
  version: number;
  count: number;
}

function dynamicCopy(source: THREE.InstancedBufferAttribute): THREE.InstancedBufferAttribute {
  const copy = new THREE.InstancedBufferAttribute(source.array.slice(), source.itemSize, source.normalized);
  copy.setUsage(THREE.DynamicDrawUsage);
  return copy;
}

function createPack(mesh: THREE.InstancedMesh): Pack {
  return {
    matrices: dynamicCopy(mesh.instanceMatrix),
    colours: mesh.instanceColor ? dynamicCopy(mesh.instanceColor) : null,
    slots: new Int32Array(mesh.instanceMatrix.count).fill(-1),
    lastEye: new THREE.Matrix4(),
    lastLight: new THREE.Matrix4(),
    lastWorld: new THREE.Matrix4(),
    matrixVersion: -1,
    colourVersion: -1,
    sourceCount: -1,
    keep: 0,
    hasLight: false,
    caster: false,
    reliefSign: 0,
    reliefEye: 0,
    valid: false,
  };
}

function copySlots(from: THREE.InstancedBufferAttribute, to: THREE.InstancedBufferAttribute, slots: Int32Array, start: number, end: number): void {
  if (end <= start) return;
  const size = from.itemSize;
  for (let at = start; at < end; at++) {
    const source = (slots[at] ?? 0) * size;
    for (let k = 0; k < size; k++) to.array[at * size + k] = from.array[source + k] ?? 0;
  }
  to.addUpdateRange(start * size, (end - start) * size);
  to.needsUpdate = true;
}

function planesHitSphere(planes: readonly THREE.Plane[], x: number, y: number, z: number, negRadius: number): boolean {
  for (let i = 0; i < 6; i++) {
    const p = planes[i];
    if (!p) continue;
    const n = p.normal;
    if (n.x * x + n.y * y + n.z * z + p.constant < negRadius) return false;
  }
  return true;
}

export function instanceViews(scene: THREE.Scene, roots: readonly THREE.Group[], sun?: THREE.DirectionalLight) {
  const eye = new THREE.Frustum(), matrix = new THREE.Matrix4(), eyeMatrix = new THREE.Matrix4(), lightMatrix = new THREE.Matrix4(), ball = new THREE.Sphere();
  const bounds = new WeakMap<THREE.InstancedMesh, Bounds>();
  const packs = new WeakMap<THREE.Object3D, WeakMap<THREE.InstancedMesh, Pack>>();
  const packed: Batch[] = [];
  const before = scene.onBeforeRender, after = scene.onAfterRender;
  let light: THREE.Frustum | null = null;
  let layers = scene.layers;
  let views = new WeakMap<THREE.InstancedMesh, Pack>();
  const boundsOf = (mesh: THREE.InstancedMesh, local: THREE.Sphere, travel: number): Float64Array => {
    const { instanceMatrix, count, matrixWorld } = mesh;
    let entry = bounds.get(mesh);
    if (!entry) {
      entry = { spheres: new Float64Array(instanceMatrix.count * 6), placed: new THREE.Matrix4(), version: -1, count: 0 };
      bounds.set(mesh, entry);
    }
    const { spheres } = entry;
    if (entry.version === instanceMatrix.version && entry.count === count && entry.placed.equals(matrixWorld)) return spheres;
    for (let i = 0; i < count; i++) {
      mesh.getMatrixAt(i, matrix);
      ball.copy(local);
      ball.radius += travel;
      ball.applyMatrix4(matrix).applyMatrix4(matrixWorld);
      const o = i * 6;
      spheres[o] = ball.center.x;
      spheres[o + 1] = ball.center.y;
      spheres[o + 2] = ball.center.z;
      spheres[o + 3] = ball.radius;
      spheres[o + 4] = reliefAt(ball.center.x, ball.center.z);
      spheres[o + 5] = ball.radius + reliefSlack(ball.radius);
    }
    entry.version = instanceMatrix.version;
    entry.count = count;
    entry.placed.copy(matrixWorld);
    return spheres;
  };
  const visit = (object: THREE.Object3D) => {
    if (!(object instanceof THREE.InstancedMesh) || !object.layers.test(layers) || object.count === 0) return;
    const local = object.geometry.boundingSphere;
    const fixture = fixtures.has(object);
    const travel = fixture ? 0 : canopyTravel(object);
    if (travel === undefined || !local) return;
    const { instanceMatrix, instanceColor, count, matrixWorld } = object;
    let pack = views.get(object);
    if (!pack || (instanceColor !== null) !== (pack.colours !== null)) {
      pack = createPack(object);
      views.set(object, pack);
    }
    const caster = !fixture || object.castShadow;
    const hasLight = caster && light !== null;
    const sign = reliefState.sign;
    const eyeRelief = reliefState.eye;
    const colourVersion = instanceColor ? instanceColor.version : -1;
    if (
      pack.valid
      && pack.matrixVersion === instanceMatrix.version
      && pack.colourVersion === colourVersion
      && pack.sourceCount === count
      && pack.hasLight === hasLight
      && pack.caster === caster
      && pack.reliefSign === sign
      && pack.reliefEye === eyeRelief
      && pack.lastEye.equals(eyeMatrix)
      && (!hasLight || pack.lastLight.equals(lightMatrix))
      && pack.lastWorld.equals(matrixWorld)
    ) {
      packed.push({ mesh: object, matrices: instanceMatrix, colours: instanceColor, count });
      object.instanceMatrix = pack.matrices;
      object.instanceColor = pack.colours;
      object.count = pack.keep;
      return;
    }
    const spheres = boundsOf(object, local, travel);
    const { slots } = pack;
    const eyePlanes = eye.planes;
    const lightPlanes = hasLight && light ? light.planes : null;
    let keep = 0, changedFrom = -1;
    for (let i = 0; i < count; i++) {
      const o = i * 6;
      const sx = spheres[o] ?? 0;
      const sy = sign !== 0 ? (spheres[o + 1] ?? 0) + sign * ((spheres[o + 4] ?? 0) - eyeRelief) : (spheres[o + 1] ?? 0);
      const sz = spheres[o + 2] ?? 0;
      const negR = -(sign !== 0 ? (spheres[o + 5] ?? 0) : (spheres[o + 3] ?? 0));
      if (!planesHitSphere(eyePlanes, sx, sy, sz, negR) && !(lightPlanes !== null && planesHitSphere(lightPlanes, sx, sy, sz, negR))) continue;
      if (slots[keep] !== i) {
        if (changedFrom < 0) changedFrom = keep;
        slots[keep] = i;
      }
      keep++;
    }
    const first = changedFrom < 0 ? keep : changedFrom;
    const rewritten = pack.matrixVersion !== instanceMatrix.version || (instanceColor !== null && pack.colourVersion !== instanceColor.version);
    if (rewritten) slots.fill(-1, keep);
    copySlots(instanceMatrix, pack.matrices, slots, pack.matrixVersion === instanceMatrix.version ? first : 0, keep);
    pack.matrixVersion = instanceMatrix.version;
    if (instanceColor && pack.colours) {
      copySlots(instanceColor, pack.colours, slots, pack.colourVersion === instanceColor.version ? first : 0, keep);
      pack.colourVersion = instanceColor.version;
    } else {
      pack.colourVersion = -1;
    }
    pack.sourceCount = count;
    pack.keep = keep;
    pack.hasLight = hasLight;
    pack.caster = caster;
    pack.reliefSign = sign;
    pack.reliefEye = eyeRelief;
    pack.lastEye.copy(eyeMatrix);
    if (hasLight) pack.lastLight.copy(lightMatrix);
    pack.lastWorld.copy(matrixWorld);
    pack.valid = true;
    packed.push({ mesh: object, matrices: instanceMatrix, colours: instanceColor, count });
    object.instanceMatrix = pack.matrices;
    object.instanceColor = pack.colours;
    object.count = keep;
  };
  const restore = () => {
    for (const { mesh, matrices, colours, count } of packed) {
      mesh.instanceMatrix = matrices;
      mesh.instanceColor = colours;
      mesh.count = count;
    }
    packed.length = 0;
  };
  const begin: THREE.Scene['onBeforeRender'] = function (this: THREE.Scene, ...args) {
    restore();
    before.apply(this, args);
    const [renderer, , camera] = args;
    const shadows = renderer.shadowMap;
    light = null;
    if (sun?.castShadow && shadows.enabled && (shadows.autoUpdate || shadows.needsUpdate)) {
      sun.shadow.updateMatrices(sun);
      light = sun.shadow.getFrustum();
      lightMatrix.multiplyMatrices(sun.shadow.camera.projectionMatrix, sun.shadow.camera.matrixWorldInverse);
    }
    layers = camera.layers;
    const key = viewKey(camera);
    views = packs.get(key) ?? new WeakMap<THREE.InstancedMesh, Pack>();
    packs.set(key, views);
    eyeMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    eye.setFromProjectionMatrix(eyeMatrix, camera.coordinateSystem, camera.reversedDepth);
    for (const root of roots) root.traverseVisible(visit);
  };
  const end: THREE.Scene['onAfterRender'] = function (this: THREE.Scene, ...args) {
    restore();
    after.apply(this, args);
  };
  scene.onBeforeRender = begin;
  scene.onAfterRender = end;
  return {
    restore,
    dispose() {
      restore();
      if (scene.onBeforeRender === begin) scene.onBeforeRender = before;
      if (scene.onAfterRender === end) scene.onAfterRender = after;
    },
  };
}
