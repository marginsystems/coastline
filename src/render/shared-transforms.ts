import type * as THREE from 'three';

export function withSharedTransforms(scene: THREE.Scene, draw: () => void): void {
  const automatic = scene.matrixWorldAutoUpdate;
  if (automatic) scene.updateMatrixWorld();
  scene.matrixWorldAutoUpdate = false;
  try {
    draw();
  } finally {
    scene.matrixWorldAutoUpdate = automatic;
  }
}
