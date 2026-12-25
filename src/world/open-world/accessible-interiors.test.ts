import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { buildAccessibleInteriors } from './accessible-interiors.ts';
import { instanceViews } from './instance-views.ts';

const VIEWS = [
  { name: 'downtown', eye: [3, 2.2, 100], look: [0, 4, -60], share: 0.55 },
  { name: 'house street', eye: [600, 2.2, 8], look: [700, 2, -8], share: 0.6 },
  { name: 'pier', eye: [688, 3, 600], look: [705, 2, 700], share: 0.6 },
] as const;

const world = buildWorld(MALIBU);
const interiors = buildAccessibleInteriors(world);
const scene = new THREE.Scene();
scene.add(interiors.group);
const views = instanceViews(scene, [interiors.group]);
const batches: THREE.InstancedMesh[] = [];
interiors.group.traverse((object) => { if (object instanceof THREE.InstancedMesh) batches.push(object); });

const poses = (mesh: THREE.InstancedMesh): string[] => Array.from({ length: mesh.count }, (_, i) => Array.from(mesh.instanceMatrix.array.slice(i * 16, i * 16 + 16)).join());
const triangles = (mesh: THREE.InstancedMesh, count: number): number => count * (mesh.geometry.index?.count ?? mesh.geometry.getAttribute('position').count) / 3;

test('rooms send every piece inside the view and leave out most of the rest', () => {
  const pose = new THREE.Matrix4(), ball = new THREE.Sphere();
  for (const { name, eye: [ex, ey, ez], look: [lx, ly, lz], share } of VIEWS) {
    interiors.update(ex, ez, ey, 1);
    const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.3, 1600);
    camera.position.set(ex, ey, ez);
    camera.lookAt(lx, ly, lz);
    camera.layers.enableAll();
    camera.updateMatrixWorld();
    const eye = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const shown = batches.filter((mesh) => mesh.visible && mesh.count > 0);
    const wanted = shown.map((mesh) => {
      const local = mesh.geometry.boundingSphere ?? new THREE.Sphere();
      return poses(mesh).filter((_, i) => { mesh.getMatrixAt(i, pose); return eye.intersectsSphere(ball.copy(local).applyMatrix4(pose).applyMatrix4(mesh.matrixWorld)); });
    });
    const before = shown.reduce((sum, mesh) => sum + triangles(mesh, mesh.count), 0);
    Reflect.apply(scene.onBeforeRender, scene, [{ shadowMap: { enabled: true, needsUpdate: false, autoUpdate: false } }, scene, camera]);
    const after = shown.reduce((sum, mesh) => sum + (mesh.visible ? triangles(mesh, mesh.count) : 0), 0);
    shown.forEach((mesh, i) => {
      const sent = new Set(mesh.visible ? poses(mesh) : []);
      assert.deepEqual((wanted[i] ?? []).filter((at) => !sent.has(at)), [], `${name}: ${mesh.name} lost a piece that is in view`);
    });
    Reflect.apply(scene.onAfterRender, scene, []);
    assert.ok(before > 100_000 && after < before * share, `${name}: ${before} triangles became ${after}`);
  }
});
