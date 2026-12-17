import * as THREE from 'three';

export interface DoorPanelBounds {
  readonly side: number;
  readonly sill: number;
  readonly roof: number;
  readonly rear: number;
  readonly front: number;
  readonly hingeX: number;
  readonly hingeZ: number;
}

export const FLEET_DOOR_PANEL: DoorPanelBounds = {
  side: 0.575, sill: 0.3, roof: 1.31, rear: -0.22, front: 0.89, hingeX: 0.842, hingeZ: 0.8,
} as const;

export function separateDoors(g: THREE.BufferGeometry, bounds: DoorPanelBounds = FLEET_DOOR_PANEL) {
  const index = g.index, attr = g.getAttribute('position');
  if (!attr) return [{ geometry: g, side: 0 }];
  const body: number[] = [], driver: number[] = [], passenger: number[] = [];
  for (let i = 0; i < (index?.count ?? attr.count); i += 3) {
    const a = index?.getX(i) ?? i, b = index?.getX(i + 1) ?? i + 1, c = index?.getX(i + 2) ?? i + 2;
    const x = (attr.getX(a) + attr.getX(b) + attr.getX(c)) / 3;
    const y = (attr.getY(a) + attr.getY(b) + attr.getY(c)) / 3;
    const z = (attr.getZ(a) + attr.getZ(b) + attr.getZ(c)) / 3;
    const panel = Math.abs(x) > bounds.side && y > bounds.sill && y < bounds.roof && z > bounds.rear && z < bounds.front;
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
  if (driver.length > 0 || passenger.length > 0) g.setIndex(body);
  return pieces;
}

export function doorTransform(bounds: DoorPanelBounds = FLEET_DOOR_PANEL) {
  const hinge = new THREE.Matrix4(), local = new THREE.Matrix4();
  return (matrix: THREE.Matrix4, side: number, angle: number) => {
    if (!side || !angle) return matrix;
    const x = bounds.hingeX * side, z = bounds.hingeZ;
    hinge.makeRotationY(angle);
    hinge.setPosition(x - x * Math.cos(angle) - z * Math.sin(angle), 0, z + x * Math.sin(angle) - z * Math.cos(angle));
    return local.multiplyMatrices(matrix, hinge);
  };
}
