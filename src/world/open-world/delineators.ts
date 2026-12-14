import { sectors } from './visibility.ts';
import { propInstances } from './prop-instances.ts';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { freezeStaticTransforms } from '../../three-kit/freeze-static.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import type { World } from '../../../sim/world/world.ts';
import { DELINEATORS, type Delineator } from '../../../sim/world/delineators.ts';

export * from '../../../sim/world/delineators.ts';

export function planDelineators(world: World) {
  return world.scenery.sidewalk.delineators;
}

export function delineatorMatrix(post: Delineator, target: THREE.Matrix4 = new THREE.Matrix4()): THREE.Matrix4 {
  const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), post.yaw);
  const axis = new THREE.Vector3(post.leanZ, 0, -post.leanX).normalize();
  const tilt = new THREE.Quaternion().setFromAxisAngle(axis, post.lean);
  return target.compose(new THREE.Vector3(post.x, DELINEATORS.y, post.z), tilt.multiply(turn), new THREE.Vector3(1, 1, 1));
}

export function buildDelineators(world: World) {
  const posts = planDelineators(world);
  const moving = propInstances(world);
  const group = Object.assign(new THREE.Group(), { update: moving.update });
  group.name = 'Malibu delineator posts';
  if (!posts.length) return group;
  void new GLTFLoader().loadAsync(DELINEATORS.url).then(({ scene }) => {
    scene.updateMatrixWorld(true);
    const matrix = new THREE.Matrix4(), placed = new THREE.Matrix4();
    const cells = sectors(posts);
    scene.traverse((part) => {
      if (!(part instanceof THREE.Mesh)) return;
      for (const cell of cells) {
        const batch = new THREE.InstancedMesh(part.geometry, part.material, cell.length);
        cell.forEach((post, index) => batch.setMatrixAt(index, placed.multiplyMatrices(delineatorMatrix(post, matrix), part.matrixWorld)));
        batch.computeBoundingSphere();
        batch.castShadow = true;
        batch.receiveShadow = true;
        batch.layers.set(UNREFLECTED_LAYER);
        group.add(moving.batch(batch, cell));
        freezeStaticTransforms(batch);
      }
    });
  }).catch((error: unknown) => console.warn('Could not load delineator posts.', error));
  return group;
}
