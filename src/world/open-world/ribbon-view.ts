import * as THREE from 'three';
import { contourGeometry } from '../../render/contour.ts';
import { viewKey } from './instance-views.ts';

const RIBBON = { triangles: 112, pad: 0.45, slackMetres: 12 } as const;

interface RibbonPack {
  readonly index: THREE.BufferAttribute;
  readonly shown: Uint8Array;
  count: number;
}

export function ribbonView(mesh: THREE.Mesh) {
  if (!(mesh instanceof THREE.InstancedMesh)) contourGeometry(mesh.geometry);
  const { geometry } = mesh, { index, drawRange } = geometry;
  if (mesh.castShadow || mesh instanceof THREE.InstancedMesh || Array.isArray(mesh.material) ||
      geometry.groups.length || !index || drawRange.start !== 0 || drawRange.count !== Infinity) return;
  const source = index.array, stride = RIBBON.triangles * 3;
  if (!(source instanceof Uint16Array || source instanceof Uint32Array) || source.length <= stride) return;
  const positions = geometry.getAttribute('position');
  const point = new THREE.Vector3();
  const ranges: { box: THREE.Box3; values: Uint16Array | Uint32Array }[] = [];
  for (let start = 0; start < source.length; start += stride) {
    const values = source.subarray(start, start + stride);
    const box = new THREE.Box3();
    for (const vertex of values) box.expandByPoint(point.fromBufferAttribute(positions, vertex));
    ranges.push({ values, box: box.expandByScalar(RIBBON.pad) });
  }
  const packs = new WeakMap<THREE.Object3D, RibbonPack>();
  const packFor = (camera: THREE.Camera): RibbonPack => {
    const key = viewKey(camera);
    const known = packs.get(key);
    if (known) return known;
    const fresh = { index: new THREE.BufferAttribute(source.slice(), 1), shown: new Uint8Array(ranges.length), count: 0 };
    fresh.index.setUsage(THREE.DynamicDrawUsage);
    packs.set(key, fresh);
    return fresh;
  };
  const clip = new THREE.Matrix4(), eye = new THREE.Frustum(), slack = new THREE.Box3();
  const repack = (pack: RibbonPack): void => {
    let count = 0, changedFrom = -1;
    for (const [i, { box, values }] of ranges.entries()) {
      const shown = eye.intersectsBox(slack.copy(box).expandByScalar(RIBBON.slackMetres)) ? 1 : 0;
      if (changedFrom < 0 && pack.shown[i] !== shown) changedFrom = count;
      pack.shown[i] = shown;
      if (!shown) continue;
      if (changedFrom >= 0) pack.index.array.set(values, count);
      count += values.length;
    }
    pack.count = count;
    if (changedFrom < 0 || count <= changedFrom) return;
    pack.index.addUpdateRange(changedFrom, count - changedFrom);
    pack.index.needsUpdate = true;
  };
  const before = mesh.onBeforeRender, after = mesh.onAfterRender;
  let active: THREE.BufferAttribute | null = null;
  function restore() {
    if (!active) return;
    if (geometry.index === active) geometry.setIndex(index);
    active = null;
    geometry.setDrawRange(0, Infinity);
  }
  mesh.onBeforeRender = function (...args) {
    restore();
    before.apply(this, args);
    const camera = args[2];
    if (this.castShadow || camera instanceof THREE.ArrayCamera || args[3] !== geometry ||
        geometry.index !== index || drawRange.count !== Infinity || drawRange.start !== 0) return;
    clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(this.matrixWorld);
    eye.setFromProjectionMatrix(clip, camera.coordinateSystem, camera.reversedDepth);
    const pack = packFor(camera);
    let seen = false, missing = false;
    for (const [i, { box }] of ranges.entries()) {
      if (!eye.intersectsBox(box)) continue;
      seen = true;
      if (pack.shown[i] === 1) continue;
      missing = true;
      break;
    }
    if (missing) repack(pack);
    const count = seen ? pack.count : 0;
    if (count === source.length) return;
    active = pack.index;
    geometry.setIndex(pack.index);
    geometry.setDrawRange(0, count);
  };
  mesh.onAfterRender = function (...args) {
    restore();
    after.apply(this, args);
  };
  return restore;
}
