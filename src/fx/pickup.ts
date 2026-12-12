import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

const CASE = {
  width: 0.36, height: 0.21, depth: 0.24, enamel: 0x535a41, lid: 0x65674e, hardware: 0x282a25,
  stripe: 0xcead58, clearance: 0.004, yaw: 2.399963,
} as const;

export function createFieldCase() {
  const parts: THREE.BufferGeometry[] = [];
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, colour: number) => {
    const g = new RoundedBoxGeometry(w, h, d, 1, 0.008).translate(x, y, z);
    const tint = new THREE.Color(colour);
    const colors = new Float32Array(g.getAttribute('position').count * 3);
    for (let i = 0; i < colors.length; i += 3) tint.toArray(colors, i);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    parts.push(g);
  };
  box(CASE.width, CASE.height, CASE.depth, 0, 0, 0, CASE.enamel);
  box(0.371, 0.04, 0.251, 0, 0.105, 0, CASE.lid);
  box(0.125, 0.019, 0.026, 0, 0.14, 0, CASE.hardware);
  for (const side of [-1, 1]) {
    box(0.024, 0.069, 0.013, side * 0.116, 0.075, 0.124, CASE.hardware);
    box(0.14, 0.014, 0.004, 0, -0.027, side * 0.12, CASE.stripe);
    box(0.023, 0.031, 0.026, side * 0.053, 0.13, 0, CASE.hardware);
  }
  const mesh = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.59, metalness: 0.32 }));
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

export function setOnGround(mesh: THREE.Object3D, id: number) {
  mesh.rotation.y = id * CASE.yaw;
  const box = new THREE.Box3().setFromObject(mesh, true);
  if (!box.isEmpty()) mesh.position.y = CASE.clearance - box.min.y;
}
