import type * as THREE from 'three';

export type PrepareScenery = (object: THREE.Object3D) => Promise<void>;

export async function showWhenPrepared(group: THREE.Group, loaded: THREE.Group, prepare?: PrepareScenery): Promise<void> {
  await prepare?.(loaded).catch((error: unknown) => console.error(error));
  for (const child of [...loaded.children]) group.add(child);
}
