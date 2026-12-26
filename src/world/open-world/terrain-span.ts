import * as THREE from 'three';
import { contourGeometry } from '../../render/contour.ts';

const TERRAIN = { margin: 0.25, rangeLift: 40, rangeBatch: 24 * 16 * 6, sections: 64, townZ: 190 } as const;

interface Section {
  readonly start: number;
  readonly end: number;
  readonly bounds: THREE.Box3;
}

function intervals(geometry: THREE.BufferGeometry, lengths: readonly number[]): Section[] {
  const index = geometry.getIndex(), p = geometry.getAttribute('position');
  if (!index) throw new Error('Terrain culling requires indexed geometry');
  const sections: Section[] = [];
  const point = new THREE.Vector3();
  let start = 0;
  for (const length of lengths) {
    const end = start + length;
    if (length <= 0 || length % 3 !== 0 || end > index.count) throw new Error('Invalid terrain section');
    const bounds = new THREE.Box3();
    for (let i = start; i < end; i++) bounds.expandByPoint(point.fromBufferAttribute(p, index.getX(i)));
    bounds.expandByScalar(TERRAIN.margin);
    sections.push({ start, end, bounds });
    start = end;
  }
  if (start !== index.count) throw new Error('Incomplete terrain sections');
  return sections;
}

function grownLengths(lengths: readonly number[], spans: readonly number[]): number[] {
  let triangle = 0;
  return lengths.map((length) => {
    const until = triangle + length / 3;
    let total = 0;
    for (; triangle < until; triangle++) total += spans[triangle] ?? 0;
    return total;
  });
}

export function terrainSpan(mesh: THREE.Mesh, sectionLengths?: readonly number[]) {
  const spans = contourGeometry(mesh.geometry);
  const lengths = sectionLengths && spans ? grownLengths(sectionLengths, spans) : sectionLengths;
  return attachSpan(mesh, lengths, 'ground');
}

export function rangeSpan(mesh: THREE.Mesh, sectionLengths: readonly number[]) {
  const batches: number[] = [];
  for (const length of sectionLengths) {
    for (let offset = 0; offset < length; offset += TERRAIN.rangeBatch) {
      batches.push(Math.min(length - offset, TERRAIN.rangeBatch));
    }
  }
  return attachSpan(mesh, batches, 'range');
}

function intersectsViewCone(frustum: THREE.Frustum, { min, max }: THREE.Box3): boolean {
  for (let i = 0; i < 4; i++) {
    const plane = frustum.planes[i];
    if (!plane) continue;
    const n = plane.normal;
    const x = n.x > 0 ? max.x : min.x;
    const y = n.y > 0 ? max.y + TERRAIN.rangeLift : min.y - TERRAIN.rangeLift;
    const z = n.z > 0 ? max.z : min.z;
    if (x * n.x + y * n.y + z * n.z + plane.constant < 0) return false;
  }
  return true;
}

function attachSpan(mesh: THREE.Mesh, lengths: readonly number[] | undefined, mode: 'ground' | 'range') {
  const geometry = mesh.geometry;
  const total = geometry.index?.count ?? 0;
  if (!total) throw new Error('Empty terrain');
  const batch = 3 * Math.ceil(total / (3 * TERRAIN.sections));
  const chunks = lengths ?? Array.from({ length: Math.ceil(total / batch) }, (_, i) => Math.min(batch, total - i * batch));
  const sections = intervals(geometry, chunks);
  const projection = new THREE.Matrix4();
  const frustum = new THREE.Frustum();
  function select(camera: THREE.Camera) {
    if (camera instanceof THREE.ArrayCamera || (mode === 'range' && !(camera instanceof THREE.PerspectiveCamera))) {
      restore();
      return;
    }
    projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(mesh.matrixWorld);
    frustum.setFromProjectionMatrix(projection, camera.coordinateSystem, camera.reversedDepth);
    let start = total, end = 0;
    for (const section of sections) {
      const visible = mode === 'range' ? intersectsViewCone(frustum, section.bounds) : frustum.intersectsBox(section.bounds);
      if (!visible) continue;
      if (start === total) start = section.start;
      end = section.end;
    }
    geometry.setDrawRange(start, Math.max(0, end - start));
  }
  function restore() {
    geometry.setDrawRange(0, Infinity);
  }
  mesh.onBeforeRender = (_renderer, _scene, camera) => select(camera);
  mesh.onBeforeShadow = (_renderer, _object, _camera, shadow) => select(shadow);
  mesh.onAfterRender = restore;
  mesh.onAfterShadow = restore;
  return { select, restore };
}

export function aroundTown(a: THREE.BufferGeometry, b: THREE.BufferGeometry) {
  const bearing = (g: THREE.BufferGeometry) => {
    const p = g.getAttribute('position');
    return Math.atan2(p.getX(0), TERRAIN.townZ - p.getZ(0));
  };
  return bearing(a) - bearing(b);
}
