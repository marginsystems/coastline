import * as THREE from 'three';

const frozenRoots = new WeakSet<THREE.Object3D>();

export function freezeStaticTransforms(root: THREE.Object3D): number {
  root.updateMatrixWorld(true);
  let frozen = 0;
  root.traverse((object: THREE.Object3D): void => {
    object.matrixAutoUpdate = false;
    frozen += 1;
  });
  if (!frozenRoots.has(root)) {
    frozenRoots.add(root);
    const original = root.updateMatrixWorld.bind(root);
    root.updateMatrixWorld = (force?: boolean): void => {
      if (!force) return;
      original(true);
    };
  }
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
