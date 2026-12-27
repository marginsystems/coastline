import * as THREE from 'three';
import { BOARDING, boardProgress, eased } from '../../sim/boarding.ts';
import { clamp, lerp } from '../../sim/math.ts';
import type { PlayerMode } from '../../sim/player.ts';
import { vehicleSeatLayout, type VehicleSeatLayout } from '../../sim/vehicle-catalog.ts';
import { VEHICLE_SIM } from '../../sim/vehicles.ts';
import type { VehicleKind } from '../../sim/world/vehicle-contact.ts';
import { doorHandle, doorTarget, type DoorCarPose } from '../world/car-door.ts';
import { legOf, soleSurface, type GroundProbe } from './foot-plant.ts';
import { POSE } from './stride-pose.ts';
import { FOOT_SIDES } from './gait.ts';
import { parentWorldQuaternionInverse, rotateBoneWorld, twoBoneIK, type ArmsBySide } from './ik.ts';

export interface CabinVehicle {
  readonly id: number;
  readonly kind?: VehicleKind;
  readonly car: DoorCarPose;
  readonly air: { readonly y: number; readonly pitch?: number; readonly roll?: number };
}

export const CABIN = {
  entryStep: { R: [0.04, 0.48], L: [0.22, 0.7] },
  exitStep: { R: [0.22, 0.68], L: [0.34, 0.78] },
  ankle: 0.092, sillLift: 0.065, exitStepLift: 0.055, minSillY: 0.28, footSpread: 0.12,
  sillFootX: 0.94, entrySillZ: -0.28, exitSillZ: -0.44, entryCloseIn: 0.24,
  outsideFootX: 1.4, outsideFootZ: -0.36, stagger: 0.14,
  poleSpread: 0.14,
  poleForward: 0.34, poleLift: 0.06, entryPoleLift: 0.05, swingOutTurn: 0.3, swingReach: 0.86,
  hipApproachBack: 0.13, entryHipStart: 0.18, hipLock: 0.8, exitHipFrom: 0.08, exitHipSpan: 0.44, exitTurn: 0.48, stepClearance: 0.068,
  reachBend: 0.26, reachEnd: 0.25, release: 0.34, elbowOut: 0.52, elbowHeight: 0.64,
  wheelRadius: 0.155, wheelGripFrom: 0.76, wristOut: 0.02, wristBack: 0.035,
  lapHeight: 0.142, lapForward: 0.28, lapSpread: 0.13,
  doorPullFrom: 0.62, doorPullEnd: 0.84, exitDoorPushEnd: 0.26,
  steerGain: 1.15, elbowSpread: 0.34,
  kneeBlend: 0.19, exitBlend: 0.14, bodyScale: 0.86,
  entryRoofDuck: 0.12, entryRoofLean: 0.08, exitRoofDuck: 0.09,
} as const;

const seatOffsetScratch = new THREE.Vector3();
const seatQuatScratch = new THREE.Quaternion();

export function cabinHandTarget(target: THREE.Vector3, seat: VehicleSeatLayout, passenger: boolean, sign: number, steer: number): THREE.Vector3 {
  if (passenger) return target.set(-seat.seatX + sign * CABIN.lapSpread, seat.hipHeight + CABIN.lapHeight, seat.hipZ + CABIN.lapForward);
  const radius = seat.wheelRadius ?? CABIN.wheelRadius;
  const rake = seat.wheelRake ?? 0;
  const angle = steer * CABIN.steerGain;
  const rise = sign * radius * Math.sin(angle);
  const rim = seat.wheelRadius !== undefined;
  return target.set(
    seat.wheelX + sign * (radius * Math.cos(angle) + (rim ? CABIN.wristOut : 0)),
    seat.wheelY + rise * Math.cos(rake),
    seat.wheelZ + rise * Math.sin(rake) - (rim ? CABIN.wristBack : 0),
  );
}

export function seatPoseOnVehicle(
  vehicle: CabinVehicle,
  passenger: boolean,
  outPos: THREE.Vector3,
  outEuler: THREE.Euler,
): void {
  const layout = vehicleSeatLayout(vehicle.kind);
  const side = passenger ? -1 : 1;
  outEuler.set(vehicle.air.pitch ?? 0, vehicle.car.yaw, vehicle.air.roll ?? 0, 'YXZ');
  seatQuatScratch.setFromEuler(outEuler);
  seatOffsetScratch.set(layout.centered ? layout.seatX : side * layout.seatX, layout.seatY, layout.hipZ).applyQuaternion(seatQuatScratch);
  outPos.set(vehicle.car.x + seatOffsetScratch.x, vehicle.air.y + seatOffsetScratch.y, vehicle.car.z + seatOffsetScratch.z);
}

export function createCabinPose(model: THREE.Object3D) {
  const waist = model.getObjectByName('DEF-spine001') ?? model.getObjectByName('DEF-spine.001');
  const spines = [
    waist,
    model.getObjectByName('DEF-spine002') ?? model.getObjectByName('DEF-spine.002'),
    model.getObjectByName('DEF-spine003') ?? model.getObjectByName('DEF-spine.003'),
  ].filter((b): b is THREE.Bone => b instanceof THREE.Bone);
  const head = model.getObjectByName('DEF-head');
  const headBone = head instanceof THREE.Bone ? head : null;
  const legs = { L: legOf(model, 'L'), R: legOf(model, 'R') };
  const legRestReach = { L: 0.82, R: 0.82 };
  const rest = {
    L: legs.L.end.getWorldQuaternion(new THREE.Quaternion()),
    R: legs.R.end.getWorldQuaternion(new THREE.Quaternion()),
  };
  for (const side of FOOT_SIDES) {
    const leg = legs[side];
    const h = leg.upper.getWorldPosition(new THREE.Vector3());
    const k = leg.lower.getWorldPosition(new THREE.Vector3());
    const a = leg.end.getWorldPosition(new THREE.Vector3());
    legRestReach[side] = Math.max(0.5, h.distanceTo(k) + k.distanceTo(a));
  }
  const target = new THREE.Vector3(), pole = new THREE.Vector3(), hip = new THREE.Vector3();
  const pedal = new THREE.Vector3(), via = new THREE.Vector3(), toFoot = new THREE.Vector3();
  const axis = new THREE.Vector3(0, 1, 0), yaw = new THREE.Quaternion(), forward = new THREE.Vector3();
  const carEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  const rotation = new THREE.Quaternion(), original = new THREE.Quaternion(), parent = new THREE.Quaternion();
  const origin = new THREE.Vector3(), carFwd = new THREE.Vector3();

  return (mode: PlayerMode, vehicle: CabinVehicle | undefined, hips: THREE.Bone | null, arms: ArmsBySide | null, steer: number, ground: GroundProbe | null, passenger = false) => {
    if (!vehicle || !hips || !('vehicleId' in mode) || vehicle.id !== mode.vehicleId) return;
    const car = vehicle.car;
    const seatLayout = vehicleSeatLayout(vehicle.kind);
    const seat = seatLayout.centered ? 0 : passenger ? -1 : 1;
    const exiting = mode.kind === 'exiting-vehicle';
    const entering = mode.kind === 'entering-vehicle';
    const doorSide = entering ? mode.side : passenger ? -1 : 1;
    const crossed = entering && !seatLayout.centered && doorSide !== seat ? eased(mode.cross) : 1;
    const seatNow = lerp(doorSide, seat, crossed);
    if (entering && mode.phase === 'approach') return;
    if (exiting && !passenger && ((mode.exitX - car.x) * Math.cos(car.yaw) - (mode.exitZ - car.z) * Math.sin(car.yaw) < BOARDING.exitDriverSideMinLateral
      || Math.abs(mode.exitY - vehicle.air.y) > BOARDING.exitRoofHeightDelta)) return;
    const ejecting = entering && mode.phase === 'eject';
    const board = entering ? (ejecting ? mode.progress * BOARDING.boardSlideStart : boardProgress(mode)) : 1;
    const t = ejecting ? 0 : clamp(exiting ? (1 - mode.progress) / (1 - BOARDING.exitSlideStart)
      : (board - BOARDING.boardSlideStart) / (BOARDING.seatedAt - BOARDING.boardSlideStart), 0, 1);
    origin.set(car.x, vehicle.air.y, car.z);
    if (mode.kind === 'driving') {
      carEuler.set(vehicle.air.pitch ?? 0, car.yaw, vehicle.air.roll ?? 0, 'YXZ');
      yaw.setFromEuler(carEuler);
    } else {
      yaw.setFromAxisAngle(axis, car.yaw);
    }
    carFwd.set(0, 0, 1).applyQuaternion(yaw);
    if (entering && arms && (!mode.open || ejecting) && board < CABIN.release) {
      const offset = doorHandle(doorTarget(mode, car, doorSide), vehicle.kind);
      target.set(doorSide * offset.x, offset.y, offset.z).applyQuaternion(yaw).add(origin);
      pole.set(doorSide * VEHICLE_SIM.doorLocalX, CABIN.elbowHeight, VEHICLE_SIM.doorLocalZ + CABIN.elbowOut).applyQuaternion(yaw).add(origin);
      const grip = eased(board / BOARDING.openFrom) * eased((CABIN.release - board) / (CABIN.release - CABIN.reachEnd));
      if (waist instanceof THREE.Bone) {
        const bend = eased(board / BOARDING.openFrom) * eased((CABIN.reachEnd - board) / (CABIN.reachEnd - BOARDING.openFrom));
        rotateBoneWorld(waist, carFwd, doorSide * CABIN.reachBend * bend);
        waist.updateMatrixWorld(true);
      }
      twoBoneIK(doorSide < 0 ? arms.R : arms.L, target, pole, grip);
    }
    if (t <= 0) return;

    const blend = exiting
      ? eased((t - CABIN.exitHipFrom) / CABIN.exitHipSpan)
      : eased((t - CABIN.entryHipStart) / (CABIN.hipLock - CABIN.entryHipStart));
    hips.getWorldPosition(hip);
    target.copy(hip).sub(origin).applyQuaternion(parent.copy(yaw).invert());
    if (seatLayout.centered) target.x = lerp(target.x, seatLayout.seatX, blend);
    else if (mode.kind === 'driving') target.x = lerp(target.x, doorSide * seatLayout.seatX, blend);
    target.z = lerp(target.z, seatLayout.hipZ - CABIN.hipApproachBack * (1 - t), blend);
    target.y = lerp(target.y, seatLayout.hipHeight, blend);
    target.applyQuaternion(yaw).add(origin);
    if (hips.parent) hips.position.copy(hips.parent.worldToLocal(target));
    hips.updateMatrixWorld(true);

    if (spines.length > 0 && (entering || exiting)) {
      const bodyQ = model.parent ? model.parent.quaternion : yaw;
      const rightAxis = toFoot.set(-1, 0, 0).applyQuaternion(bodyQ);
      rightAxis.y = 0;
      if (rightAxis.lengthSq() > 1e-4) {
        rightAxis.normalize();
        const sillPass = Math.sin(clamp((t - 0.18) / 0.64, 0, 1) * Math.PI);
        const share = 1 / spines.length;
        if (entering) {
          const duckPitch = -sillPass * CABIN.entryRoofDuck;
          const inwardRoll = doorSide * sillPass * CABIN.entryRoofLean;
          for (const bone of spines) {
            if (Math.abs(duckPitch) > 1e-4) rotateBoneWorld(bone, rightAxis, duckPitch * share);
            if (Math.abs(inwardRoll) > 1e-4) rotateBoneWorld(bone, carFwd, inwardRoll * share);
            bone.updateMatrixWorld(true);
          }
          if (headBone && sillPass > 1e-3) {
            rotateBoneWorld(headBone, rightAxis, -sillPass * 0.06);
            headBone.updateMatrixWorld(true);
          }
        } else {
          const duckPitch = -sillPass * CABIN.exitRoofDuck;
          for (const bone of spines) {
            if (Math.abs(duckPitch) > 1e-4) rotateBoneWorld(bone, rightAxis, duckPitch * share);
            bone.updateMatrixWorld(true);
          }
        }
      }
    }

    const rigScale = model.parent ? model.parent.scale.y : 1;
    const stepMap = exiting ? CABIN.exitStep : CABIN.entryStep;
    for (const side of FOOT_SIDES) {
      const sign = side === 'L' ? 1 : -1;
      const leg = legs[side];
      const [from, end] = stepMap[doorSide < 0 ? side === 'L' ? 'R' : 'L' : side];
      const step = eased((t - from) / (end - from));
      const weight = exiting ? 1 : eased(t / CABIN.kneeBlend);
      const swingArc = Math.sin(step * Math.PI);
      const outTurn = doorSide * CABIN.swingOutTurn * swingArc;
      rotation.copy(yaw);
      target.set(doorSide * CABIN.outsideFootX, CABIN.ankle, CABIN.outsideFootZ + sign * CABIN.stagger).applyQuaternion(yaw).add(origin);
      if (exiting) {
        const toeOut = sign * POSE.footTurn * (1 - eased(step / CABIN.exitTurn)) + outTurn * 0.5;
        rotation.multiply(parent.setFromAxisAngle(axis, toeOut));
        target.set(sign * POSE.stance, 0, sign * POSE.stagger - POSE.ankleBehind).applyQuaternion(yaw);
        target.x += mode.exitX;
        target.z += mode.exitZ;
        const floor = ground ? soleSurface(ground, mode.exitY, target.x, target.z, rotation) : mode.exitY;
        target.y = floor + CABIN.ankle;
      } else if (entering) {
        rotation.multiply(parent.setFromAxisAngle(axis, -doorSide * Math.PI * 0.5 * (1 - step) + outTurn * 0.45));
        const closeIn = doorSide * CABIN.entryCloseIn * eased(t / 0.28);
        target.set(-doorSide * POSE.ankleBehind - closeIn, 0, sign * POSE.stance).applyQuaternion(yaw);
        target.x += mode.doorX;
        target.z += mode.doorZ;
        const floor = ground ? soleSurface(ground, mode.doorY, target.x, target.z, rotation) : mode.doorY;
        target.y = floor + CABIN.ankle;
      }
      pedal.set(seatNow * seatLayout.pedalX + sign * CABIN.footSpread, seatLayout.pedalY, seatLayout.pedalZ).applyQuaternion(yaw).add(origin);
      const sillZ = (exiting ? CABIN.exitSillZ : CABIN.entrySillZ) + sign * 0.05;
      const sillY = Math.max(CABIN.minSillY, target.y - origin.y + (exiting ? CABIN.exitStepLift : CABIN.sillLift));
      via.set(doorSide * CABIN.sillFootX + sign * 0.06, sillY, sillZ).applyQuaternion(yaw).add(origin);
      const inv = 1 - step;
      target.set(
        inv * inv * target.x + 2 * inv * step * via.x + step * step * pedal.x,
        inv * inv * target.y + 2 * inv * step * via.y + step * step * pedal.y,
        inv * inv * target.z + 2 * inv * step * via.z + step * step * pedal.z,
      );
      if ((exiting || entering) && ground && step > 0.02 && step < 0.95) {
        const refY = exiting ? mode.exitY : mode.doorY;
        const minY = soleSurface(ground, refY, target.x, target.z, rotation) + CABIN.ankle;
        if (target.y < minY) target.y = minY;
      }
      leg.upper.getWorldPosition(hip);
      if (step > 0.02 && step < 0.98) {
        const maxReach = legRestReach[side] * rigScale * CABIN.swingReach;
        toFoot.copy(target).sub(hip);
        const dist = toFoot.length();
        if (dist > maxReach) {
          const minY = target.y;
          target.copy(hip).addScaledVector(toFoot, maxReach / dist);
          if ((exiting || entering) && ground) {
            const refY = exiting ? mode.exitY : mode.doorY;
            const floorY = soleSurface(ground, refY, target.x, target.z, rotation) + CABIN.ankle;
            if (target.y < floorY) target.y = Math.max(floorY, minY);
          }
        }
      }
      const kneeYaw = car.yaw + outTurn;
      forward.set(Math.sin(kneeYaw), 0, Math.cos(kneeYaw));
      pole.copy(hip).addScaledVector(forward, CABIN.poleForward);
      pole.x += Math.cos(kneeYaw) * sign * CABIN.poleSpread;
      pole.z -= Math.sin(kneeYaw) * sign * CABIN.poleSpread;
      pole.y = hip.y + (entering ? CABIN.entryPoleLift : CABIN.poleLift) * Math.max(step, blend * 0.85);
      if (exiting && t < CABIN.exitBlend) {
        via.copy(hip).add(forward.set(sign * CABIN.poleSpread, 0, CABIN.poleForward).applyQuaternion(yaw));
        pole.lerp(via, 1 - eased(t / CABIN.exitBlend));
      }
      leg.end.getWorldQuaternion(original);
      twoBoneIK(leg, target, pole, weight);
      rotation.multiply(rest[side]);
      leg.end.quaternion.copy(parentWorldQuaternionInverse(leg.end, parent).multiply(original.slerp(rotation, weight)));
      leg.end.updateMatrixWorld(true);

      if (arms) {
        const outerSide = doorSide < 0 ? 'R' : 'L';
        const isDoorArm = !seatLayout.centered && side === outerSide;
        const wheelStart = entering && isDoorArm ? CABIN.doorPullEnd : CABIN.wheelGripFrom;
        if (exiting && isDoorArm) {
          if (mode.progress < CABIN.exitDoorPushEnd) {
            const pushW = Math.sin(clamp(mode.progress / CABIN.exitDoorPushEnd, 0, 1) * Math.PI);
            const doorPt = doorHandle(doorTarget(mode, car, doorSide), vehicle.kind);
            target.set(doorSide * (doorPt.x - 0.16), doorPt.y + 0.04, doorPt.z + 0.06).applyQuaternion(yaw).add(origin);
            pole.set(seat * seatLayout.wheelX + doorSide * 0.22, seatLayout.wheelY - 0.18, seatLayout.wheelZ - 0.34).applyQuaternion(yaw).add(origin);
            twoBoneIK(arms[side], target, pole, pushW * 0.55);
          }
        } else if (entering && isDoorArm && t > CABIN.doorPullFrom && t < CABIN.doorPullEnd) {
          const pullW = Math.sin(clamp((t - CABIN.doorPullFrom) / (CABIN.doorPullEnd - CABIN.doorPullFrom), 0, 1) * Math.PI);
          const doorPt = doorHandle(doorTarget(mode, car, doorSide), vehicle.kind);
          target.set(doorSide * (doorPt.x - 0.1), doorPt.y - 0.06, doorPt.z + 0.05).applyQuaternion(yaw).add(origin);
          pole.set(seat * seatLayout.wheelX + doorSide * 0.25, seatLayout.wheelY - 0.22, seatLayout.wheelZ - 0.37).applyQuaternion(yaw).add(origin);
          twoBoneIK(arms[side], target, pole, pullW * 0.78);
        } else if (t > wheelStart && crossed > 0) {
          cabinHandTarget(target, seatLayout, passenger, sign, steer).applyQuaternion(yaw).add(origin);
          pole.set(seat * seatLayout.wheelX + sign * CABIN.elbowSpread, seatLayout.wheelY - 0.22, seatLayout.wheelZ - 0.37).applyQuaternion(yaw).add(origin);
          twoBoneIK(arms[side], target, pole, crossed * eased((t - wheelStart) / (1 - wheelStart)));
        }
      }
    }
  };
}
