import * as THREE from 'three';
import { reliefAt } from '../../../sim/world/relief.ts';
import { reliefSlack, reliefState } from '../../render/relief.ts';
import { canopyTravel, canopyVersion } from './canopy-shadows.ts';

const CLUSTERS = { minimum: 128, size: 16 } as const;
const SLOT_DATA: ReadonlySet<string> = new Set(['shrubType']);

export function viewKey(camera: THREE.Camera): THREE.Object3D {
  return camera.parent instanceof THREE.CubeCamera ? camera.parent : camera;
}

interface Fixture {
  readonly attribute?: { name: string; source: THREE.InstancedBufferAttribute };
  readonly grouped: boolean;
}

const fixtures = new WeakMap<THREE.InstancedMesh, Fixture>();
let fixtureVersion = 0;

export function rigidFixture(mesh: THREE.InstancedMesh, slotName?: 'aWallPage' | 'aSheets', grouped = false) {
  if (mesh.morphTexture) return mesh;
  let attribute: Fixture['attribute'];
  for (const [name, value] of Object.entries(mesh.geometry.attributes)) {
    if (value instanceof THREE.InterleavedBufferAttribute && value.data instanceof THREE.InstancedInterleavedBuffer) return mesh;
    if (!(value instanceof THREE.InstancedBufferAttribute)) continue;
    if ((name !== slotName && !SLOT_DATA.has(name)) || value.meshPerAttribute !== 1 || value.count !== mesh.instanceMatrix.count) return mesh;
    attribute = { name, source: value };
  }
  if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
  mesh.frustumCulled = false;
  fixtures.set(mesh, attribute ? { attribute, grouped } : { grouped });
  fixtureVersion += 1;
  return mesh;
}

export function furnishedFixture(mesh: THREE.InstancedMesh): THREE.InstancedMesh {
  return rigidFixture(mesh, undefined, true);
}

interface Batch {
  readonly mesh: THREE.InstancedMesh;
  readonly matrices: THREE.InstancedBufferAttribute;
  readonly colours: THREE.InstancedBufferAttribute | null;
  readonly count: number;
  readonly attribute: Fixture['attribute'];
}

interface Pack {
  readonly matrices: THREE.InstancedBufferAttribute;
  readonly colours: THREE.InstancedBufferAttribute | null;
  readonly extra: THREE.InstancedBufferAttribute | null;
  readonly slots: Int32Array;
  readonly lastEye: THREE.Matrix4;
  readonly lastLight: THREE.Matrix4;
  readonly lastWorld: THREE.Matrix4;
  extraVersion: number;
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
  readonly clusters: THREE.Sphere[] | null;
  readonly placed: THREE.Matrix4;
  version: number;
  count: number;
}

function dynamicCopy(source: THREE.InstancedBufferAttribute): THREE.InstancedBufferAttribute {
  const copy = new THREE.InstancedBufferAttribute(source.array.slice(), source.itemSize, source.normalized);
  copy.setUsage(THREE.DynamicDrawUsage);
  return copy;
}

function createPack(mesh: THREE.InstancedMesh, attribute: Fixture['attribute']): Pack {
  return {
    extra: attribute ? dynamicCopy(attribute.source) : null,
    extraVersion: -1,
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

interface IndexedMesh {
  readonly mesh: THREE.InstancedMesh;
  readonly ancestors: readonly THREE.Object3D[];
  readonly fixture: Fixture | undefined;
  readonly travel: number;
}

export function instanceViews(scene: THREE.Scene, roots: readonly THREE.Group[], sun?: THREE.DirectionalLight) {
  const eye = new THREE.Frustum(), matrix = new THREE.Matrix4(), eyeMatrix = new THREE.Matrix4(), lightMatrix = new THREE.Matrix4(), ball = new THREE.Sphere();
  const bounds = new WeakMap<THREE.InstancedMesh, Bounds>();
  const packs = new WeakMap<THREE.Object3D, WeakMap<THREE.InstancedMesh, Pack>>();
  const packed: Batch[] = [];
  const before = scene.onBeforeRender, after = scene.onAfterRender;
  const watched = new Set<THREE.Object3D>();
  let indexed: IndexedMesh[] = [];
  let structureDirty = true;
  let indexedFixtureVersion = -1;
  let indexedCanopyVersion = -1;
  let light: THREE.Frustum | null = null;
  let layers = scene.layers;
  let views = new WeakMap<THREE.InstancedMesh, Pack>();
  const markDirty = (): void => { structureDirty = true; };
  const rebuildIndex = (): void => {
    const nextWatched = new Set<THREE.Object3D>();
    const seenMeshes = new Set<THREE.InstancedMesh>();
    const nextIndexed: IndexedMesh[] = [];
    const chain: THREE.Object3D[] = [];
    const walk = (node: THREE.Object3D): void => {
      nextWatched.add(node);
      if (!watched.has(node)) {
        watched.add(node);
        node.addEventListener('childadded', markDirty);
        node.addEventListener('childremoved', markDirty);
      }
      if (node instanceof THREE.InstancedMesh && !seenMeshes.has(node)) {
        const fixture = fixtures.get(node);
        const travel = canopyTravel(node) ?? (fixture ? 0 : undefined);
        if (travel !== undefined) {
          seenMeshes.add(node);
          nextIndexed.push({ mesh: node, ancestors: chain.slice(), fixture, travel });
        }
      }
      chain.push(node);
      for (let i = 0; i < node.children.length; i++) {
        const child = node.children[i];
        if (child) walk(child);
      }
      chain.pop();
    };
    for (const root of roots) walk(root);
    for (const node of watched) {
      if (nextWatched.has(node)) continue;
      node.removeEventListener('childadded', markDirty);
      node.removeEventListener('childremoved', markDirty);
      watched.delete(node);
    }
    indexed = nextIndexed;
    structureDirty = false;
    indexedFixtureVersion = fixtureVersion;
    indexedCanopyVersion = canopyVersion();
  };
  rebuildIndex();
  const boundsOf = (mesh: THREE.InstancedMesh, local: THREE.Sphere, travel: number): Bounds => {
    const { instanceMatrix, count, matrixWorld } = mesh;
    let entry = bounds.get(mesh);
    if (!entry) {
      const grouped = instanceMatrix.usage === THREE.StaticDrawUsage || fixtures.get(mesh)?.grouped;
      const clusters = grouped && instanceMatrix.count >= CLUSTERS.minimum
        ? Array.from({ length: Math.ceil(instanceMatrix.count / CLUSTERS.size) }, () => new THREE.Sphere())
        : null;
      entry = { clusters, spheres: new Float64Array(instanceMatrix.count * 6), placed: new THREE.Matrix4(), version: -1, count: 0 };
      bounds.set(mesh, entry);
    }
    const { spheres } = entry;
    if (entry.version === instanceMatrix.version && entry.count === count && entry.placed.equals(matrixWorld)) return entry;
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
      const cluster = entry.clusters?.[Math.floor(i / CLUSTERS.size)];
      if (cluster) {
        ball.radius = (spheres[o + 5] ?? 0) + Math.abs(spheres[o + 4] ?? 0);
        if (i % CLUSTERS.size === 0) cluster.copy(ball);
        else cluster.union(ball);
      }
    }
    entry.version = instanceMatrix.version;
    entry.count = count;
    entry.placed.copy(matrixWorld);
    return entry;
  };
  const visit = ({ mesh: object, fixture, travel }: IndexedMesh) => {
    const local = object.geometry.boundingSphere;
    if (!local) return;
    const attribute = fixture?.attribute;
    const { instanceMatrix, instanceColor, count, matrixWorld } = object;
    let pack = views.get(object);
    if (!pack || (instanceColor !== null) !== (pack.colours !== null)) {
      pack = createPack(object, attribute);
      views.set(object, pack);
    }
    const caster = !fixture || object.castShadow;
    const hasLight = caster && light !== null;
    const sign = reliefState.sign;
    const eyeRelief = reliefState.eye;
    const colourVersion = instanceColor ? instanceColor.version : -1;
    const extraVersion = attribute?.source.version ?? -1;
    if (
      pack.valid
      && pack.extraVersion === extraVersion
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
      apply(object, pack, attribute);
      return;
    }
    const { spheres, clusters } = boundsOf(object, local, travel);
    const { slots } = pack;
    const eyePlanes = eye.planes;
    const lightPlanes = hasLight && light ? light.planes : null;
    let keep = 0, changedFrom = -1;
    for (let i = 0; i < count; i++) {
      if (clusters && i % CLUSTERS.size === 0) {
        const cluster = clusters[i / CLUSTERS.size];
        if (cluster) {
          const { x, y, z } = cluster.center;
          const height = y - sign * eyeRelief;
          if (!planesHitSphere(eyePlanes, x, height, z, -cluster.radius)
            && !(lightPlanes && planesHitSphere(lightPlanes, x, height, z, -cluster.radius))) {
            i += CLUSTERS.size - 1;
            continue;
          }
        }
      }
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
    const rewritten = pack.extraVersion !== extraVersion || pack.matrixVersion !== instanceMatrix.version || (instanceColor !== null && pack.colourVersion !== instanceColor.version);
    if (rewritten) slots.fill(-1, keep);
    copySlots(instanceMatrix, pack.matrices, slots, pack.matrixVersion === instanceMatrix.version ? first : 0, keep);
    pack.matrixVersion = instanceMatrix.version;
    if (instanceColor && pack.colours) {
      copySlots(instanceColor, pack.colours, slots, pack.colourVersion === instanceColor.version ? first : 0, keep);
      pack.colourVersion = instanceColor.version;
    } else {
      pack.colourVersion = -1;
    }
    if (attribute && pack.extra) {
      copySlots(attribute.source, pack.extra, slots, pack.extraVersion === extraVersion ? first : 0, keep);
      pack.extraVersion = extraVersion;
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
    apply(object, pack, attribute);
  };
  function apply(mesh: THREE.InstancedMesh, pack: Pack, attribute: Fixture['attribute']): void {
    packed.push({ mesh, matrices: mesh.instanceMatrix, colours: mesh.instanceColor, count: mesh.count, attribute });
    mesh.instanceMatrix = pack.matrices;
    mesh.instanceColor = pack.colours;
    mesh.count = pack.keep;
    if (pack.keep === 0 && mesh.children.length === 0) mesh.visible = false;
    if (attribute && pack.extra) mesh.geometry.setAttribute(attribute.name, pack.extra);
  }
  const restore = () => {
    for (const { mesh, matrices, colours, count, attribute } of packed) {
      mesh.instanceMatrix = matrices;
      mesh.instanceColor = colours;
      mesh.count = count;
      mesh.visible = true;
      if (attribute) mesh.geometry.setAttribute(attribute.name, attribute.source);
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
    if (structureDirty || indexedFixtureVersion !== fixtureVersion || indexedCanopyVersion !== canopyVersion()) {
      rebuildIndex();
    }
    for (let i = 0; i < indexed.length; i++) {
      const entry = indexed[i];
      if (!entry) continue;
      const { mesh, ancestors } = entry;
      if (!mesh.visible || mesh.count === 0 || !mesh.layers.test(layers)) continue;
      let visible = true;
      for (let j = 0; j < ancestors.length; j++) {
        const ancestor = ancestors[j];
        if (ancestor && !ancestor.visible) {
          visible = false;
          break;
        }
      }
      if (!visible) continue;
      visit(entry);
    }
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
      for (const node of watched) {
        node.removeEventListener('childadded', markDirty);
        node.removeEventListener('childremoved', markDirty);
      }
      watched.clear();
      indexed = [];
      if (scene.onBeforeRender === begin) scene.onBeforeRender = before;
      if (scene.onAfterRender === end) scene.onAfterRender = after;
    },
  };
}
