import * as THREE from 'three';

export function freezeStaticTransforms(root: THREE.Object3D): number {
  root.updateMatrixWorld(true);
  let frozen = 0;
  root.traverse((object: THREE.Object3D): void => {
    object.matrixAutoUpdate = false;
    object.matrixWorldAutoUpdate = false;
    frozen += 1;
  });
  return frozen;
}

export function createRestingGroup(name = ''): THREE.Group {
  const group = new THREE.Group();
  group.name = name;
  const original = group.updateMatrixWorld.bind(group);
  group.updateMatrixWorld = (force?: boolean): void => {
    if (!group.visible && !force) return;
    original(force);
  };
  return group;
}
