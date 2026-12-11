import * as THREE from 'three';

let poseTick = 0;
const posedOnce = new WeakSet<THREE.Skeleton>();

export function nextPoseTick(): void {
  poseTick += 1;
}

export function poseOncePerTick(root: THREE.Object3D): number {
  let held = 0;
  root.traverse((object: THREE.Object3D): void => {
    if (!(object instanceof THREE.SkinnedMesh) || posedOnce.has(object.skeleton)) return;
    const skeleton = object.skeleton;
    const pose = skeleton.update.bind(skeleton);
    let posedAt = poseTick - 1;
    skeleton.update = (): void => {
      if (posedAt === poseTick) return;
      posedAt = poseTick;
      pose();
    };
    posedOnce.add(skeleton);
    held += 1;
  });
  return held;
}
