import * as THREE from 'three';

const PANEL = {
  side: 0.575, sill: 0.3, roof: 1.31, rear: -0.22, front: 0.89, hingeX: 0.842, hingeZ: 0.8,
} as const;

export function separateDoors(g: THREE.BufferGeometry) {
  const index = g.index, attr = g.getAttribute('position');
  const body: number[] = [], driver: number[] = [], passenger: number[] = [];
  for (let i = 0; i < (index?.count ?? attr.count); i += 3) {
    const a = index?.getX(i) ?? i, b = index?.getX(i + 1) ?? i + 1, c = index?.getX(i + 2) ?? i + 2;
    const x = (attr.getX(a) + attr.getX(b) + attr.getX(c)) / 3;
    const y = (attr.getY(a) + attr.getY(b) + attr.getY(c)) / 3;
    const z = (attr.getZ(a) + attr.getZ(b) + attr.getZ(c)) / 3;
    const panel = Math.abs(x) > PANEL.side && y > PANEL.sill && y < PANEL.roof && z > PANEL.rear && z < PANEL.front;
    const list = panel ? x > 0 ? driver : passenger : body;
    list.push(a, b, c);
  }
  const pieces = [{ geometry: g, side: 0 }];
  for (const [side, faces] of [[1, driver], [-1, passenger]] as const) {
    if (!faces.length) continue;
    const geometry = g.clone();
    geometry.setIndex(faces);
    pieces.push({ geometry, side });
  }
  g.setIndex(body);
  return pieces;
}

export function doorTransform() {
  const hinge = new THREE.Matrix4(), local = new THREE.Matrix4();
  return (matrix: THREE.Matrix4, side: number, angle: number) => {
    if (!side || !angle) return matrix;
    const x = PANEL.hingeX * side, z = PANEL.hingeZ;
    hinge.makeRotationY(angle);
    hinge.setPosition(x - x * Math.cos(angle) - z * Math.sin(angle), 0, z + x * Math.sin(angle) - z * Math.cos(angle));
    return local.multiplyMatrices(matrix, hinge);
  };
}
