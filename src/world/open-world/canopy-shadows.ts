import * as THREE from 'three';
import { TOWN_SUN } from '../../../sim/world/town-weather.ts';

const CANOPY = {
  horizontal: Math.hypot(TOWN_SUN[0], TOWN_SUN[2]),
  palmTravel: 0.69,
  crownTravel: 0.04,
} as const;

const travelByMesh = new WeakMap<THREE.InstancedMesh, number>();
export const canopyTravel = (mesh: THREE.InstancedMesh) => travelByMesh.get(mesh);

export function shadowDistance(x: number, y: number, z: number): number {
  const [sx, sy, sz] = TOWN_SUN;
  const side = (sz * x - sx * z) / CANOPY.horizontal;
  const up = CANOPY.horizontal * y - sy * (sx * x + sz * z) / CANOPY.horizontal;
  return Math.max(Math.abs(side), Math.abs(up));
}

export function limitCanopyShadows(mesh: THREE.InstancedMesh, kind: 'tree' | 'palm'): void {
  const matrix = new THREE.Matrix4();
  const light = new THREE.Frustum();
  const sphere = new THREE.Sphere();
  const travel = kind === 'palm' ? CANOPY.palmTravel : CANOPY.crownTravel;
  const geometry = mesh.geometry;
  geometry.computeBoundingSphere();
  const local = geometry.boundingSphere;
  if (!local) return;
  travelByMesh.set(mesh, travel);
  mesh.frustumCulled = false;
  let full = 0;
  mesh.onBeforeShadow = (_renderer, _object, _camera, camera) => {
    full = mesh.count;
    matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(mesh.matrixWorld);
    light.setFromProjectionMatrix(matrix, camera.coordinateSystem, camera.reversedDepth);
    while (mesh.count > 0) {
      mesh.getMatrixAt(mesh.count - 1, matrix);
      sphere.copy(local);
      sphere.radius += travel;
      if (light.intersectsSphere(sphere.applyMatrix4(matrix))) break;
      mesh.count--;
    }
  };
  mesh.onAfterShadow = () => { mesh.count = full; };
}
