import * as THREE from 'three';
import { splitQuadrant } from './open-world/fleet-wheels.ts';

export interface CarWheelRig {
  readonly pivot: THREE.Object3D;
  readonly spin: THREE.Object3D;
  readonly front: boolean;
  readonly restY: number;
}

const QUADRANTS: readonly (readonly [-1 | 1, -1 | 1, string])[] = [
  [-1, 1, 'WheelFL'],
  [1, 1, 'WheelFR'],
  [-1, -1, 'WheelRL'],
  [1, -1, 'WheelRR'],
];

function isBakedWheelMesh(mesh: THREE.Mesh): boolean {
  if (Array.isArray(mesh.material)) return false;
  if (mesh.name.startsWith('Wheel')) return true;
  const matName = mesh.material.name;
  return matName === 'Tyre' || matName === 'Tire' || matName === 'Wheel';
}

export function extractCarWheels(
  scene: THREE.Object3D,
  root: THREE.Group,
  chassis: THREE.Group,
): CarWheelRig[] {
  const wheels: CarWheelRig[] = [];
  for (const node of [...scene.children]) {
    if (node.name.startsWith('Wheel') && node.position.y > 0.1) {
      const spin = node.children.find((child) => child.name.endsWith('_Spin')) ?? node;
      wheels.push({ pivot: node, spin, front: node.position.z > 0, restY: node.position.y });
      root.add(node);
    } else {
      chassis.add(node);
    }
  }
  if (wheels.length > 0) return wheels;

  chassis.updateMatrixWorld(true);
  const chassisInv = new THREE.Matrix4().copy(chassis.matrixWorld).invert();
  const toLocal = new THREE.Matrix4();
  const wheelMeshes: THREE.Mesh[] = [];
  chassis.traverse((child) => {
    if (child instanceof THREE.Mesh && isBakedWheelMesh(child)) wheelMeshes.push(child);
  });
  if (wheelMeshes.length === 0) return wheels;

  const baked: { readonly geometry: THREE.BufferGeometry; readonly material: THREE.Material }[] = [];
  for (const mesh of wheelMeshes) {
    if (Array.isArray(mesh.material)) continue;
    toLocal.multiplyMatrices(chassisInv, mesh.matrixWorld);
    const cloned = mesh.geometry.clone().applyMatrix4(toLocal);
    baked.push({ geometry: cloned, material: mesh.material });
    mesh.removeFromParent();
  }

  for (const [sx, sz, label] of QUADRANTS) {
    const pieces: { readonly geometry: THREE.BufferGeometry; readonly material: THREE.Material }[] = [];
    const bounds = new THREE.Box3();
    for (const src of baked) {
      const qGeo = splitQuadrant(src.geometry, sx, sz);
      if (!qGeo || !qGeo.boundingBox) continue;
      bounds.union(qGeo.boundingBox);
      pieces.push({ geometry: qGeo, material: src.material });
    }
    if (pieces.length === 0 || bounds.isEmpty()) continue;
    const cx = (bounds.min.x + bounds.max.x) * 0.5;
    const cy = (bounds.min.y + bounds.max.y) * 0.5;
    const cz = (bounds.min.z + bounds.max.z) * 0.5;
    const pivot = new THREE.Group();
    pivot.name = label;
    pivot.position.set(cx, cy, cz);
    const spin = new THREE.Group();
    spin.name = `${label}_Spin`;
    pivot.add(spin);
    for (const piece of pieces) {
      piece.geometry.translate(-cx, -cy, -cz);
      const wheelMesh = new THREE.Mesh(piece.geometry, piece.material);
      wheelMesh.castShadow = true;
      wheelMesh.receiveShadow = true;
      spin.add(wheelMesh);
    }
    root.add(pivot);
    wheels.push({ pivot, spin, front: sz > 0, restY: cy });
  }
  for (const src of baked) src.geometry.dispose();
  return wheels;
}
