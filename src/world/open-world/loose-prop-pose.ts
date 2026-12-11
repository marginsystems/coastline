import * as THREE from 'three';
import { looseBox, type Knockable, type LooseMotion } from '../../../sim/world/loose-props.ts';

const scratch = { rotation: new THREE.Quaternion(), position: new THREE.Vector3(), unit: new THREE.Vector3(1, 1, 1), lift: new THREE.Matrix4(), rest: new THREE.Matrix4() };

export function looseRestMatrix(prop: Knockable, target: THREE.Matrix4): THREE.Matrix4 {
  scratch.rotation.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, prop.yaw);
  return target.compose(scratch.position.set(prop.x, prop.y, prop.z), scratch.rotation, scratch.unit);
}

export function loosePoseMatrix(prop: Knockable, motion: LooseMotion | undefined, target: THREE.Matrix4): THREE.Matrix4 {
  if (!motion) return looseRestMatrix(prop, target);
  const { centre, rotation } = looseBox(prop, motion);
  scratch.rotation.set(rotation.x, rotation.y, rotation.z, rotation.w);
  target.compose(scratch.position.set(centre.x, centre.y, centre.z), scratch.rotation, scratch.unit);
  return target.multiply(scratch.lift.makeTranslation(0, -prop.height / 2, 0));
}

export function looseDelta(prop: Knockable, motion: LooseMotion | undefined, target: THREE.Matrix4): THREE.Matrix4 {
  loosePoseMatrix(prop, motion, target);
  return target.multiply(looseRestMatrix(prop, scratch.rest).invert());
}
