import assert from 'node:assert/strict';
import * as THREE from 'three';
import { instanceViews } from '../src/world/open-world/instance-views.ts';

export interface CameraView {
  readonly name: string;
  readonly eye: readonly [number, number, number];
  readonly look: readonly [number, number, number];
}

export const TOWN_VIEWS = {
  downtown: { name: 'downtown', eye: [3, 2.2, 100], look: [0, 4, -60] },
  houseStreet: { name: 'house street', eye: [600, 2.2, 8], look: [700, 2, -8] },
  pier: { name: 'pier', eye: [688, 3, 600], look: [705, 2, 700] },
} as const satisfies Record<string, CameraView>;

const slotOf = (mesh: THREE.InstancedMesh, i: number, extra?: string): string => {
  const pose = Array.from(mesh.instanceMatrix.array.slice(i * 16, i * 16 + 16)).join();
  return extra ? `${pose} ${mesh.geometry.getAttribute(extra).getX(i)}` : pose;
};
const triangles = (mesh: THREE.InstancedMesh, count: number): number => count * (mesh.geometry.index?.count ?? mesh.geometry.getAttribute('position').count) / 3;

export function sentFrom({ name, eye: at, look }: CameraView, root: THREE.Group, travel: number, extra?: string): { before: number; after: number } {
  const scene = new THREE.Scene(), pose = new THREE.Matrix4(), ball = new THREE.Sphere();
  scene.add(root);
  scene.updateMatrixWorld();
  const views = instanceViews(scene, [root]);
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.3, 1600);
  camera.position.set(...at);
  camera.lookAt(...look);
  camera.layers.enableAll();
  camera.updateMatrixWorld();
  const eye = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  const shown: THREE.InstancedMesh[] = [];
  root.traverseVisible((object) => { if (object instanceof THREE.InstancedMesh && object.count > 0) shown.push(object); });
  const wanted = shown.map((mesh) => {
    mesh.geometry.computeBoundingSphere();
    const local = mesh.geometry.boundingSphere ?? new THREE.Sphere();
    return Array.from({ length: mesh.count }, (_, i) => i).filter((i) => {
      mesh.getMatrixAt(i, pose);
      ball.copy(local);
      ball.radius += travel;
      return eye.intersectsSphere(ball.applyMatrix4(pose).applyMatrix4(mesh.matrixWorld));
    }).map((i) => slotOf(mesh, i, extra));
  });
  const before = shown.reduce((sum, mesh) => sum + triangles(mesh, mesh.count), 0);
  Reflect.apply(scene.onBeforeRender, scene, [{ shadowMap: { enabled: true, needsUpdate: false, autoUpdate: false } }, scene, camera]);
  const after = shown.reduce((sum, mesh) => sum + (mesh.visible ? triangles(mesh, mesh.count) : 0), 0);
  shown.forEach((mesh, at) => {
    const sent = mesh.visible ? Array.from({ length: mesh.count }, (_, i) => slotOf(mesh, i, extra)) : [];
    assert.deepEqual(sent, wanted[at], `${name}: ${mesh.name} must send exactly the pieces in view`);
  });
  views.dispose();
  scene.remove(root);
  return { before, after };
}
