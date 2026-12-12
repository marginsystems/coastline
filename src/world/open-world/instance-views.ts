import * as THREE from 'three';
import { canopyTravel } from './canopy-shadows.ts';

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
  mesh: THREE.InstancedMesh;
  positions: Float32Array;
  colours: Float32Array;
  travel: number;
  count: number;
}

function prepare(mesh: THREE.InstancedMesh, travel: number): Batch {
  return {
    mesh, travel, count: 0,
    positions: new Float32Array(mesh.instanceMatrix.array.length),
    colours: new Float32Array(mesh.instanceMatrix.count * 3),
  };
}

const exchange = (b: Batch, count: number) => {
  const { instanceMatrix, instanceColor } = b.mesh;
  if (instanceMatrix.array instanceof Float32Array) {
    const previous = instanceMatrix.array;
    instanceMatrix.array = b.positions;
    b.positions = previous;
    instanceMatrix.needsUpdate = true;
  }
  if (instanceColor?.array instanceof Float32Array) {
    const previous = instanceColor.array;
    instanceColor.array = b.colours;
    b.colours = previous;
    instanceColor.needsUpdate = true;
  }
  b.mesh.count = count;
};

export function instanceViews(scene: THREE.Scene, roots: readonly THREE.Group[], sun?: THREE.DirectionalLight) {
  const eye = new THREE.Frustum(), matrix = new THREE.Matrix4(), ball = new THREE.Sphere();
  const cache = new WeakMap<THREE.InstancedMesh, Batch>();
  const packed: Batch[] = [];
  const before = scene.onBeforeRender, after = scene.onAfterRender;
  let light: THREE.Frustum | null = null;
  let layers = scene.layers;
  const visit = (object: THREE.Object3D) => {
    if (!(object instanceof THREE.InstancedMesh) || !object.layers.test(layers) || object.count === 0) return;
    const local = object.geometry.boundingSphere;
    const fixture = fixtures.has(object);
    const travel = fixture ? 0 : canopyTravel(object);
    if (travel === undefined || !local || !(object.instanceMatrix.array instanceof Float32Array)) return;
    if (object.instanceColor && !(object.instanceColor.array instanceof Float32Array)) return;
    let batch = cache.get(object);
    if (!batch) {
      batch = prepare(object, travel);
      cache.set(object, batch);
    }
    const caster = !fixture || object.castShadow;
    const colour = object.instanceColor?.array;
    let keep = 0;
    for (let i = 0; i < object.count; i++) {
      object.getMatrixAt(i, matrix);
      ball.copy(local);
      ball.radius += batch.travel;
      ball.applyMatrix4(matrix).applyMatrix4(object.matrixWorld);
      if (!eye.intersectsSphere(ball) && !(caster && light?.intersectsSphere(ball))) continue;
      matrix.toArray(batch.positions, keep * 16);
      if (colour) {
        for (let k = 0; k < 3; k++) batch.colours[keep * 3 + k] = colour[i * 3 + k] ?? 1;
      }
      keep++;
    }
    if (keep === object.count) return;
    batch.count = object.count;
    packed.push(batch);
    exchange(batch, keep);
  };
  const restore = () => {
    for (const batch of packed) exchange(batch, batch.count);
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
    }
    layers = camera.layers;
    matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    eye.setFromProjectionMatrix(matrix, camera.coordinateSystem, camera.reversedDepth);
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
