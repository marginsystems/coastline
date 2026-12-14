import * as THREE from 'three';
import { contourGeometry } from '../../render/contour.ts';

const RIBBON = { triangles: 112, pad: 0.45 } as const;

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
  const selected = source.slice();
  const clip = new THREE.Matrix4(), eye = new THREE.Frustum();
  const before = mesh.onBeforeRender, after = mesh.onAfterRender;
  let active = false;
  index.setUsage(THREE.DynamicDrawUsage);
  function restore() {
    if (!active || !index) return;
    active = false;
    index.array = source;
    index.clearUpdateRanges();
    index.needsUpdate = true;
    geometry.setDrawRange(0, Infinity);
  }
  mesh.onBeforeRender = function (...args) {
    restore();
    before.apply(this, args);
    const camera = args[2];
    if (this.castShadow || camera instanceof THREE.ArrayCamera || args[3] !== geometry ||
        geometry.index !== index || index.array !== source || drawRange.count !== Infinity || drawRange.start !== 0) return;
    clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(this.matrixWorld);
    eye.setFromProjectionMatrix(clip, camera.coordinateSystem, camera.reversedDepth);
    let count = 0;
    for (const { box, values } of ranges) {
      if (!eye.intersectsBox(box)) continue;
      selected.set(values, count);
      count += values.length;
    }
    if (count === source.length) return;
    active = true;
    geometry.setDrawRange(0, count);
    if (count) {
      index.array = selected;
      index.clearUpdateRanges();
      index.addUpdateRange(0, count);
      index.needsUpdate = true;
    }
  };
  mesh.onAfterRender = function (...args) {
    restore();
    after.apply(this, args);
  };
  return restore;
}
