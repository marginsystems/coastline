import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { rotateBoneWorld, twoBoneIK, type ArmsBySide } from './ik.ts';

const PHONE = {
  width: 0.078, height: 0.154, depth: 0.012, radius: 0.008, edge: 0.006,
  wrist: [-0.145, -0.06, 0.335], elbow: [-0.47, -0.62, 0.09],
  offset: [0.032, 0.082, 0.04], tilt: 0.46, nod: 0.32, duration: 0.24,
} as const;

export function createPhonePose(root: THREE.Object3D) {
  const prop = new THREE.Group();
  prop.name = 'Handset';
  const back = new THREE.Mesh(new RoundedBoxGeometry(PHONE.width, PHONE.height, PHONE.depth, 2, PHONE.radius),
    new THREE.MeshStandardMaterial({ color: 0x12384b, roughness: 0.32, metalness: 0.45 }));
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(PHONE.width - PHONE.edge, PHONE.height - PHONE.edge),
    new THREE.MeshBasicMaterial({ color: 0x96f5ed }));
  screen.position.z = -PHONE.depth * 0.51;
  screen.rotation.y = Math.PI;
  prop.add(back, screen);
  root.add(prop);
  const goal = new THREE.Vector3(), pole = goal.clone(), right = goal.clone(), centre = goal.clone();
  let phase = 0;
  return {
    update(active: boolean, dt: number, arms: ArmsBySide | null, chest: THREE.Bone | null, head: THREE.Bone | null, release: boolean) {
      prop.visible = active && !!arms && !!chest;
      if ((!active && !release) || !arms || !chest) { phase = 0; return; }
      phase = THREE.MathUtils.clamp(phase + (active ? dt : -dt) / PHONE.duration, 0, 1);
      if (!phase) return;
      const weight = THREE.MathUtils.smoothstep(phase, 0, 1);
      chest.getWorldPosition(centre);
      goal.set(...PHONE.wrist).applyQuaternion(root.quaternion).add(centre);
      pole.set(...PHONE.elbow).applyQuaternion(root.quaternion).add(centre);
      twoBoneIK(arms.R, goal, pole, weight);
      if (head) rotateBoneWorld(head, right.set(1, 0, 0).applyQuaternion(root.quaternion), weight * PHONE.nod);
      root.worldToLocal(arms.R.end.getWorldPosition(prop.position)).add(goal.set(...PHONE.offset));
      prop.rotation.x = PHONE.tilt;
      prop.updateMatrixWorld(true);
    },
    dispose() {
      prop.removeFromParent();
      for (const mesh of [back, screen]) { mesh.geometry.dispose(); mesh.material.dispose(); }
    },
  };
}
