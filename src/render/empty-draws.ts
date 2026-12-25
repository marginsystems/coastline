import * as THREE from 'three';

export const EMPTY_DRAWS = { preparedEvery: 60 } as const;

type Draws = Pick<THREE.WebGLRenderer, 'renderBufferDirect'>;

interface Prepared {
  version: number;
  rest: number;
}

export function isEmptyDraw(geometry: THREE.BufferGeometry, object: THREE.Object3D): boolean {
  if (object instanceof THREE.InstancedMesh) return object.count === 0;
  return geometry instanceof THREE.InstancedBufferGeometry && geometry.instanceCount === 0;
}

export function skipEmptyDraws(renderer: Draws): void {
  const draw = renderer.renderBufferDirect;
  const cameras = new WeakMap<THREE.Camera, WeakMap<THREE.Object3D, WeakMap<THREE.Material, Prepared>>>();
  let turn = 0;
  const canWait = (camera: THREE.Camera, material: THREE.Material, object: THREE.Object3D): boolean => {
    const objects = cameras.get(camera) ?? new WeakMap<THREE.Object3D, WeakMap<THREE.Material, Prepared>>();
    const materials = objects.get(object) ?? new WeakMap<THREE.Material, Prepared>();
    const last = materials.get(material);
    if (last && last.version === material.version && last.rest > 0) {
      last.rest--;
      return true;
    }
    turn = (turn + 1) % EMPTY_DRAWS.preparedEvery;
    materials.set(material, { version: material.version, rest: last ? EMPTY_DRAWS.preparedEvery - 1 : turn });
    cameras.set(camera, objects.set(object, materials));
    return false;
  };
  renderer.renderBufferDirect = function (camera, scene, geometry, material, object, group) {
    if (isEmptyDraw(geometry, object) && canWait(camera, material, object)) return;
    draw.call(this, camera, scene, geometry, material, object, group);
  };
}
