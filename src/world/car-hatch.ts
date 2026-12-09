import * as THREE from 'three';
import { damp } from '../../sim/math.ts';

export const HATCH_MOTION = {
  name: 'HatchPivot',
  openRadians: 1.04,
  openRate: 4.6,
  closeRate: 8.5,
  atRest: 0.001,
  strutRestAngle: 0.045,
  supportX: 0.554,
  fixedY: 0.889,
  fixedZ: -1.742,
  lidY: 1.071,
  lidZ: -1.191,
  cylinderRadius: 0.012,
  shaftRadius: 0.006,
  cylinderLength: 0.44,
  cylinderColour: 0x21242a,
  shaftColour: 0x9aa2a9,
  shaftMetalness: 0.58,
  hardwareRoughness: 0.38,
  strutSegments: 10,
  cargoLight: {
    position: [-0.44, 0.861, -1.62],
    colour: 0xffdfb5,
    intensity: 0.44,
    reach: 1.25,
    lensGlow: 0.61,
  },
} as const;

export function createHatchMotion(chassis: THREE.Object3D) {
  const pivot = chassis.getObjectByName(HATCH_MOTION.name);
  if (!pivot) return null;
  const rods = new THREE.Group();
  rods.name = 'HatchSupports';
  rods.visible = false;
  chassis.add(rods);
  const cylinderGeometry = new THREE.CylinderGeometry(HATCH_MOTION.cylinderRadius, HATCH_MOTION.cylinderRadius, 1, HATCH_MOTION.strutSegments);
  const shaftGeometry = new THREE.CylinderGeometry(HATCH_MOTION.shaftRadius, HATCH_MOTION.shaftRadius, 1, HATCH_MOTION.strutSegments);
  const cylinder = new THREE.MeshStandardMaterial({ color: HATCH_MOTION.cylinderColour, roughness: HATCH_MOTION.hardwareRoughness });
  const shaft = new THREE.MeshStandardMaterial({ color: HATCH_MOTION.shaftColour, metalness: HATCH_MOTION.shaftMetalness, roughness: HATCH_MOTION.hardwareRoughness });
  const supports = [-1, 1].map((side) => {
    const x = side * HATCH_MOTION.supportX;
    const foot = new THREE.Vector3(x, HATCH_MOTION.fixedY, HATCH_MOTION.fixedZ);
    const anchor = new THREE.Vector3(x, HATCH_MOTION.lidY, HATCH_MOTION.lidZ).sub(pivot.position);
    const housing = new THREE.Mesh(cylinderGeometry, cylinder);
    const piston = new THREE.Mesh(shaftGeometry, shaft);
    rods.add(housing, piston);
    return { foot, anchor, housing, piston };
  });
  const up = new THREE.Vector3(0, 1, 0);
  const direction = new THREE.Vector3();
  let target = 0;
  return {
    pivot,
    setOpen(open: boolean) { target = open ? HATCH_MOTION.openRadians : 0; },
    update(dt: number) {
      const previous = pivot.rotation.x;
      const angle = Math.abs(target - previous) <= HATCH_MOTION.atRest
        ? target : damp(previous, target, target > previous ? HATCH_MOTION.openRate : HATCH_MOTION.closeRate, dt);
      if (angle === previous) return;
      pivot.rotation.x = angle;
      rods.visible = angle > HATCH_MOTION.strutRestAngle;
      if (!rods.visible) return;
      pivot.updateMatrix();
      for (const { foot, anchor, housing, piston } of supports) {
        direction.copy(anchor).applyMatrix4(pivot.matrix).sub(foot);
        const length = direction.length();
        direction.normalize();
        const bodyLen = Math.min(length, HATCH_MOTION.cylinderLength);
        housing.position.copy(foot).addScaledVector(direction, bodyLen / 2);
        housing.quaternion.setFromUnitVectors(up, direction);
        housing.scale.y = bodyLen;
        piston.position.copy(foot).addScaledVector(direction, length / 2);
        piston.quaternion.copy(housing.quaternion);
        piston.scale.y = length;
      }
    },
  };
}
