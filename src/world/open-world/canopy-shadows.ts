import * as THREE from 'three';
import { TOWN_SUN } from '../../../sim/world/town-weather.ts';

const CANOPY = {
  horizontal: Math.hypot(TOWN_SUN[0], TOWN_SUN[2]),
  palmTravel: 0.69,
  crownTravel: 0.04,
} as const;

export const SHADOW_TAIL = { prop: 0.5, pickup: 1.5 } as const;

const travelByMesh = new WeakMap<THREE.InstancedMesh, number>();
let travelVersion = 0;
export const canopyTravel = (mesh: THREE.InstancedMesh) => travelByMesh.get(mesh);
export const canopyVersion = (): number => travelVersion;

export function shadowDistance(x: number, y: number, z: number): number {
  const [sx, sy, sz] = TOWN_SUN;
  const side = (sz * x - sx * z) / CANOPY.horizontal;
  const up = CANOPY.horizontal * y - sy * (sx * x + sz * z) / CANOPY.horizontal;
  return Math.max(Math.abs(side), Math.abs(up));
}

export function limitShadowTail(mesh: THREE.InstancedMesh, pad = 0): void {
  const matrix = new THREE.Matrix4();
  const light = new THREE.Frustum();
  const sphere = new THREE.Sphere();
  const geometry = mesh.geometry;
  geometry.computeBoundingSphere();
  const local = geometry.boundingSphere;
  if (!local) return;
  mesh.frustumCulled = false;
  let full = 0;
  mesh.onBeforeShadow = (_renderer, _object, _camera, camera) => {
    full = mesh.count;
    matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(mesh.matrixWorld);
    light.setFromProjectionMatrix(matrix, camera.coordinateSystem, camera.reversedDepth);
    while (mesh.count > 0) {
      mesh.getMatrixAt(mesh.count - 1, matrix);
      sphere.copy(local);
      sphere.radius += pad;
      if (light.intersectsSphere(sphere.applyMatrix4(matrix))) break;
      mesh.count--;
    }
  };
  mesh.onAfterShadow = () => { mesh.count = full; };
}

export function swaysWithin(mesh: THREE.InstancedMesh, travel: number): THREE.InstancedMesh {
  travelByMesh.set(mesh, travel);
  travelVersion += 1;
  return mesh;
}

export function limitCanopyShadows(mesh: THREE.InstancedMesh, kind: 'tree' | 'palm'): void {
  const travel = kind === 'palm' ? CANOPY.palmTravel : CANOPY.crownTravel;
  limitShadowTail(swaysWithin(mesh, travel), travel);
}
