import * as THREE from 'three';
import { clamp, smoothstep } from '../../sim/math.ts';
import type { PlayerState, RagdollState } from '../../sim/player.ts';
import { legOf, type GroundProbe } from './foot-plant.ts';
import { parentWorldQuaternionInverse, twoBoneIK, type ArmsBySide, type LimbBones } from './ik.ts';

const FALL = {
  contact: 0.18, settle: 0.46, release: 0.77, handRadius: 0.067, bootRadius: 0.118,
  hipStart: 0.88, pelvis: 0.155, torsoLag: 0.33, wristSpring: 29, ankleSpring: 45,
  damping: 4.2, gravity: 12, toeOut: 0.17, reach: 0.97, frame: 1 / 90, bounce: 0.24,
} as const;

export function recoveryWeight(p: PlayerState, rd: RagdollState) {
  return p.alive && p.grounded && rd.elapsed > FALL.settle && Math.hypot(p.vx, p.vz) < 1.2
    ? 1 - smoothstep(0, FALL.release, rd.timer) : 0;
}

export function createFallPose(model: THREE.Object3D, arms: ArmsBySide | null) {
  const hips = model.getObjectByName('DEF-hips'), neck = model.getObjectByName('DEF-neck');
  const joint = (bones: LimbBones, side: number, arm: boolean) => ({
    bones, side, arm, target: new THREE.Vector3(), velocity: new THREE.Vector3(),
  });
  const links = [joint(legOf(model, 'L'), 1, false), joint(legOf(model, 'R'), -1, false)];
  if (arms) links.push(joint(arms.L, 1, true), joint(arms.R, -1, true));
  const centre = new THREE.Vector3(), spine = centre.clone(), along = centre.clone(), side = centre.clone();
  const base = centre.clone(), delta = centre.clone(), goal = centre.clone(), pole = centre.clone();
  const align = new THREE.Quaternion(), parent = align.clone(), start = align.clone();
  let previous: RagdollState | null = null;
  return (root: THREE.Object3D, p: PlayerState, ground: GroundProbe | null, dt: number) => {
    const rd = p.ragdoll;
    if (!rd || !hips || !neck) { previous = null; return; }
    const weight = 1 - recoveryWeight(p, rd);
    const first = previous !== rd;
    previous = rd;
    if (!weight) return;
    const yaw = p.yaw, age = rd.elapsed, height = ground?.(p.x, p.y, p.z) ?? p.y;
    const tilt = rd.ejected ? THREE.MathUtils.lerp(0.88, rd.pitch, smoothstep(0, 0.086, age)) : -Math.abs(rd.pitch);
    const curl = smoothstep(FALL.contact, FALL.settle, age);
    const flight = p.grounded ? 0 : Math.max(0.35, clamp((p.y - height) / FALL.torsoLag, 0, 1));
    const twist = Math.sin(rd.roll) * (0.16 + flight * 0.97);
    const pitch = THREE.MathUtils.lerp(tilt, Math.sign(tilt) * Math.PI / 2, curl * (1 - flight));
    const legLag = rd.ejected ? 1 : smoothstep(0, FALL.contact, age);
    const offset = rd.ejected ? FALL.pelvis * smoothstep(0, 0.075, age) : THREE.MathUtils.lerp(FALL.hipStart, FALL.pelvis, legLag);
    along.set(Math.sin(yaw) * Math.sin(pitch), Math.cos(pitch), Math.cos(yaw) * Math.sin(pitch));
    side.set(Math.cos(yaw), 0, -Math.sin(yaw)).applyAxisAngle(along, twist);
    hips.getWorldPosition(centre);
    neck.getWorldPosition(spine).sub(centre).normalize();
    hips.getWorldQuaternion(start);
    align.setFromUnitVectors(spine, along).multiply(start);
    align.premultiply(parent.setFromAxisAngle(along, twist));
    hips.quaternion.slerp(parentWorldQuaternionInverse(hips, parent).multiply(align), weight);
    root.position.addScaledVector(delta.set(p.x, p.y + offset, p.z).sub(centre), weight);
    root.updateMatrixWorld(true);
    const steps = Math.max(1, Math.ceil(dt / FALL.frame)), h = dt / steps;
    for (const { arm, bones, target, velocity, side: sign } of links) {
      bones.upper.getWorldPosition(base);
      bones.lower.getWorldPosition(pole);
      bones.end.getWorldPosition(goal);
      const length = (base.distanceTo(pole) + pole.distanceTo(goal)) * FALL.reach;
      const swing = Math.sin(rd.roll + sign * 1.45);
      goal.copy(base).addScaledVector(side, sign * (arm ? 0.39 + sign * 0.095 : FALL.toeOut + sign * 0.054));
      goal.addScaledVector(along, arm ? 0.34 * flight + 0.25 * sign - 0.1 : -0.71 + sign * 0.106);
      goal.y += (arm ? 0.28 : 0.23) * flight * swing;
      if (rd.ejected && age < FALL.contact) {
        delta.set(Math.sin(yaw), 0, Math.cos(yaw));
        pole.copy(base).addScaledVector(delta, arm ? 0.44 : 0.54);
        pole.y -= arm ? 0.09 : 0.27;
        goal.lerp(pole, 1 - smoothstep(0, FALL.contact, age));
      }
      goal.y -= flight * (arm ? 0.2 : 0.29);
      if (first) {
        target.copy(goal);
        velocity.set(p.vx, p.vy, p.vz).multiplyScalar(arm ? 1.06 : 0.61);
      }
      const floor = (ground?.(target.x, p.y, target.z) ?? height) + (arm ? FALL.handRadius : FALL.bootRadius);
      for (let i = 0; i < steps; i++) {
        velocity.addScaledVector(delta.copy(goal).sub(target), h * (arm ? FALL.wristSpring : FALL.ankleSpring));
        velocity.y -= FALL.gravity * h * (0.61 + flight * 0.39);
        velocity.multiplyScalar(Math.exp(-FALL.damping * h));
        target.addScaledVector(velocity, h);
        delta.copy(target).sub(base);
        if (delta.lengthSq() > length * length) target.copy(base).addScaledVector(delta.normalize(), length);
        if (target.y < floor) {
          target.y = floor;
          velocity.y = Math.abs(velocity.y) * FALL.bounce;
        }
      }
      pole.copy(base).addScaledVector(side, sign * (arm ? 0.55 : 0.19));
      pole.y += arm ? -0.23 + (1 - flight) * 0.46 : rd.ejected ? -0.13 : 0.44;
      if (!arm && rd.ejected) {
        pole.addScaledVector(side, sign * 0.49);
        pole.y = Math.max(pole.y, floor + 0.047);
      }
      twoBoneIK(bones, target, pole, weight);
    }
  };
}
