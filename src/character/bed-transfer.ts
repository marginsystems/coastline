import * as THREE from 'three';
import { lerp, smoothstep } from '../../sim/math.ts';
import { WARD } from '../../sim/world/hospital.ts';
import { legOf, SOLE } from './foot-plant.ts';
import { ballBone, FOOT_SIDES } from './gait.ts';
import { parentWorldQuaternionInverse, twoBoneIK, type ArmsBySide } from './ik.ts';
import { POSE } from './stride-pose.ts';

export const RECOVERY = {
  sitUp: 0.045, raised: 0.45, wakeFrame: 0.34, turn: 0.22, seated: 0.55,
  stand: 0.595, end: 1, settle: 0.835, lean: 0.63, rise: 0.695, upright: 0.964,
  restLift: 0.167, seatLift: 0.062, compression: 0.023, edgeInset: 0.104, hipShift: 0.047,
  ankle: 0.151, arc: 0.112, extension: 0.827, spread: 0.135, lead: 0.053,
  swing: 0.16, across: 0.497, lower: 0.349, plant: 0.551,
  wristLift: 0.039, wristRoll: 0.037, earlyRelease: 0.14, palmArc: 0.075, palmTravel: 0.122, elbowOut: 0.44, palmX: -0.317, palmZ: 0.276,
  brace: 0.18, release: 0.362, free: 0.512, elbowLift: 0.19,
  kneeTravel: 0.41, poleHeight: 0.76, poleForward: 0.81, kneeOut: 0.148,
} as const;

export function createBedTransfer(model: THREE.Object3D) {
  const legs = FOOT_SIDES.map(side => {
    const leg = legOf(model, side), toe = ballBone(model, side);
    const sign = side === 'L' ? 1 : -1;
    const rest = leg.end.getWorldQuaternion(new THREE.Quaternion());
    const standing = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), sign * POSE.footTurn).multiply(rest);
    return { leg, toe, sign, standing, toeRest: toe.quaternion.clone() };
  });
  const target = new THREE.Vector3(), pole = target.clone(), hip = target.clone();
  const rotation = new THREE.Quaternion(), parent = rotation.clone();
  const wrist = target.clone(), elbow = target.clone();
  const r = RECOVERY;
  return (t: number, origin: THREE.Vector3Like, hips: THREE.Bone | null, arms: ArmsBySide | null, ankle: number) => {
    if (!hips?.parent) return;
    const centre = WARD.bedZ - WARD.standZ;
    const seat = centre + WARD.bedDepth / 2 - r.edgeInset;
    const sit = smoothstep(r.sitUp, r.raised, t);
    const turn = smoothstep(r.turn, r.seated, t);
    const shift = smoothstep(r.lean, r.upright, t);
    const rise = smoothstep(r.rise, r.upright, t);
    const height = WARD.mattress + lerp(r.restLift, r.seatLift, sit);
    hip.set(
      -r.hipShift * Math.sin(Math.PI * turn),
      lerp(height + r.compression * smoothstep(r.stand, r.rise, t), POSE.stand, rise),
      lerp(lerp(centre, seat, turn), -POSE.ankleBehind, shift),
    ).add(origin);
    hips.position.copy(hips.parent.worldToLocal(target.copy(hip)));
    hips.updateMatrixWorld(true);
    if (arms && t < r.free) {
      for (const side of FOOT_SIDES) {
        const arm = arms[side], sign = side === 'L' ? -1 : 1;
        const release = smoothstep(r.release - (side === 'L' ? r.earlyRelease : 0), r.free, t);
        const brace = smoothstep(r.sitUp, r.brace, t);
        arm.end.getWorldPosition(wrist);
        arm.lower.getWorldPosition(elbow);
        target.x = lerp(wrist.x, origin.x + r.palmX, brace) + release * r.palmTravel;
        target.y = origin.y + WARD.mattress + r.wristLift + brace * r.wristRoll;
        target.z = origin.z + centre + sign * r.palmZ;
        pole.set(r.palmX, WARD.mattress + r.elbowLift, centre + sign * r.elbowOut).add(origin);
        arm.end.getWorldQuaternion(rotation);
        target.lerp(wrist, release).y += Math.sin(release * Math.PI) * r.palmArc;
        twoBoneIK(arm, target, pole.lerp(elbow, release), 1);
        arm.end.quaternion.copy(parentWorldQuaternionInverse(arm.end, parent).multiply(rotation));
        arm.end.updateMatrixWorld(true);
      }
    }
    for (const { leg, toe, sign, standing, toeRest } of legs) {
      const phase = t - (sign > 0 ? r.lead : 0);
      const swing = smoothstep(r.swing, r.across, phase);
      const down = smoothstep(r.lower, r.plant, phase);
      const level = smoothstep(r.turn, r.across, phase);
      const forward = smoothstep(r.swing, r.across - r.lead, phase);
      const arc = Math.sin(Math.PI * swing) * r.arc;
      target.set(
        lerp(r.extension, sign * POSE.stance, swing),
        lerp(WARD.mattress + r.ankle + arc, ankle + SOLE.clearance, down),
        lerp(centre - sign * r.spread, -POSE.ankleBehind + sign * POSE.stagger, forward),
      ).add(origin);
      pole.set(sign * r.kneeOut + r.kneeTravel * Math.sin(Math.PI * level), r.poleHeight * (1 - level), r.poleForward * level).add(hip);
      leg.end.getWorldQuaternion(rotation).slerp(standing, level);
      twoBoneIK(leg, target, pole, 1);
      leg.end.quaternion.copy(parentWorldQuaternionInverse(leg.end, parent).multiply(rotation));
      toe.quaternion.slerp(toeRest, level);
      leg.end.updateMatrixWorld(true);
    }
  };
}
