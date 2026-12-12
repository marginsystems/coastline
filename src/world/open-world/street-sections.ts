import * as THREE from 'three';

const SECTIONS = {
  span: 510, minimumTriangles: 4800, boundsSlack: 0.025,
} as const;

interface Patch {
  bounds: THREE.Box3;
  indices: number[];
}

export function streetSections(mesh: THREE.Mesh, span: number = SECTIONS.span, minimumTriangles: number = SECTIONS.minimumTriangles): THREE.Mesh[] {
  const source = mesh.geometry;
  const vertices = source.getAttribute('position');
  if (!vertices || source.groups.length || source.drawRange.start !== 0 || Number.isFinite(source.drawRange.count)) return [mesh];
  const count = source.index?.count ?? vertices.count;
  if (count < minimumTriangles * 3) return [mesh];
  const patches = new Map<number, Map<number, Patch>>();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const divisor = 3 * span;
  const vertex = (i: number) => source.index ? source.index.getX(i) : i;
  for (let i = 0; i < count; i += 3) {
    const ia = vertex(i), ib = vertex(i + 1), ic = vertex(i + 2);
    a.fromBufferAttribute(vertices, ia);
    b.fromBufferAttribute(vertices, ib);
    c.fromBufferAttribute(vertices, ic);
    const x = Math.floor((a.x + b.x + c.x) / divisor + 0.5);
    const z = Math.floor((a.z + b.z + c.z) / divisor + 0.5);
    let row = patches.get(x);
    if (!row) {
      row = new Map();
      patches.set(x, row);
    }
    let patch = row.get(z);
    if (!patch) {
      patch = { bounds: new THREE.Box3(), indices: [] };
      row.set(z, patch);
    }
    patch.bounds.expandByPoint(a).expandByPoint(b).expandByPoint(c);
    patch.indices.push(ia, ib, ic);
  }
  const pieces: THREE.Mesh[] = [];
  for (const row of patches.values()) {
    for (const { bounds, indices } of row.values()) {
      const geometry = new THREE.BufferGeometry();
      for (const [name, attribute] of Object.entries(source.attributes)) geometry.setAttribute(name, attribute);
      geometry.setIndex(indices);
      geometry.boundingBox = bounds.expandByScalar(SECTIONS.boundsSlack);
      geometry.boundingSphere = bounds.getBoundingSphere(new THREE.Sphere());
      const piece = mesh.clone(false);
      piece.geometry = geometry;
      pieces.push(piece);
    }
  }
  return pieces;
}
