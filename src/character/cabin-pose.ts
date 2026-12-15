import * as THREE from 'three';
import { BOARDING, boardProgress, eased } from '../../sim/boarding.ts';
import { clamp, lerp } from '../../sim/math.ts';
import type { PlayerMode } from '../../sim/player.ts';
import { vehicleSeatLayout } from '../../sim/vehicle-catalog.ts';
import { VEHICLE_SIM } from '../../sim/vehicles.ts';
import type { VehicleKind } from '../../sim/world/vehicle-contact.ts';
import { doorHandle, driverDoorTarget, type DoorCarPose } from '../world/car-door.ts';
import { legOf, soleSurface, type GroundProbe } from './foot-plant.ts';
import { POSE } from './stride-pose.ts';
import { FOOT_SIDES } from './gait.ts';
import { parentWorldQuaternionInverse, rotateBoneWorld, twoBoneIK, type ArmsBySide } from './ik.ts';

export interface CabinVehicle {
  readonly id: number;
  readonly kind?: VehicleKind;
  readonly car: DoorCarPose;
  readonly air: { readonly y: number };
}

export const CABIN = {
  stepOver: { R: [0.06, 0.56], L: [0.30, 0.78] },
  ankle: 0.092, sillLift: 0.14, exitStepLift: 0.095, pedalHeight: 0.345,
  pedalX: 0.37, pedalZ: 0.385, footSpread: 0.12,
  sillFootX: 0.82, sillFootZ: -0.02,
  outsideFootX: 1.4, outsideFootZ: -0.36, stagger: 0.16,
  kneeHeight: 0.65, kneeZ: 0.72, exitKneeZ: 0.28, poleSpread: 0.18,
  poleForward: 0.36, poleLift: 0.28, swingOutTurn: 0.90, swingReach: 0.88,
  hipZ: -0.22, hipHeight: 0.438, hipApproachZ: -0.33, hipLock: 0.68, exitHipFrom: 0.10, exitHipSpan: 0.62, exitTurn: 0.48, stepClearance: 0.068,
  reachBend: 0.55, reachEnd: 0.23, release: 0.31, elbowOut: 0.52, elbowHeight: 0.64,
  wheelX: 0.365, wheelY: 0.745, wheelZ: 0.175, wheelRadius: 0.155, wheelGripFrom: 0.74,
  steerGain: 1.15, elbowSpread: 0.34, elbowZ: -0.2, elbowY: 0.52,
  kneeBlend: 0.19, exitBlend: 0.14, bodyScale: 0.86, exitUpright: 0.34,
} as const;

export function createCabinPose(model: THREE.Object3D) {
  const waist = model.getObjectByName('DEF-spine001') ?? model.getObjectByName('DEF-spine.001');
  const spines = [
    waist,
    model.getObjectByName('DEF-spine002') ?? model.getObjectByName('DEF-spine.002'),
    model.getObjectByName('DEF-spine003') ?? model.getObjectByName('DEF-spine.003'),
  ].filter((b): b is THREE.Bone => b instanceof THREE.Bone);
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
  const rotation = new THREE.Quaternion(), original = new THREE.Quaternion(), parent = new THREE.Quaternion();
  const origin = new THREE.Vector3();

  return (mode: PlayerMode, vehicle: CabinVehicle | undefined, hips: THREE.Bone | null, arms: ArmsBySide | null, steer: number, ground: GroundProbe | null, passenger = false) => {
    if (!vehicle || !hips || !('vehicleId' in mode) || vehicle.id !== mode.vehicleId) return;
    const car = vehicle.car;
    const seatLayout = vehicleSeatLayout(vehicle.kind);
    const seat = seatLayout.centered ? 0 : passenger ? -1 : 1;
    const doorSide = passenger ? -1 : 1;
    const exiting = mode.kind === 'exiting-vehicle';
    const entering = mode.kind === 'entering-vehicle';
    if (entering && mode.phase !== 'board') return;
    if (exiting && !passenger && ((mode.exitX - car.x) * Math.cos(car.yaw) - (mode.exitZ - car.z) * Math.sin(car.yaw) < BOARDING.exitDriverSideMinLateral
      || Math.abs(mode.exitY - vehicle.air.y) > BOARDING.exitRoofHeightDelta)) return;
    const board = entering ? boardProgress(mode) : 1;
    const t = clamp(exiting ? (1 - mode.progress) / (1 - BOARDING.exitSlideStart)
      : (board - BOARDING.boardSlideStart) / (BOARDING.seatedAt - BOARDING.boardSlideStart), 0, 1);
    origin.set(car.x, vehicle.air.y, car.z);
    yaw.setFromAxisAngle(axis, car.yaw);
    if (entering && arms && !mode.open && board < CABIN.release) {
      const offset = doorHandle(driverDoorTarget(mode, car));
      target.set(doorSide * offset.x, offset.y, offset.z).applyQuaternion(yaw).add(origin);
      pole.set(doorSide * VEHICLE_SIM.doorLocalX, CABIN.elbowHeight, VEHICLE_SIM.doorLocalZ + CABIN.elbowOut).applyQuaternion(yaw).add(origin);
      const grip = eased(board / BOARDING.openFrom) * eased((CABIN.release - board) / (CABIN.release - CABIN.reachEnd));
      if (waist instanceof THREE.Bone) {
        const bend = eased(board / BOARDING.openFrom) * eased((CABIN.reachEnd - board) / (CABIN.reachEnd - BOARDING.openFrom));
        rotateBoneWorld(waist, hip.set(0, 0, 1).applyQuaternion(yaw), doorSide * CABIN.reachBend * bend);
        waist.updateMatrixWorld(true);
      }
      twoBoneIK(passenger ? arms.R : arms.L, target, pole, grip);
    }
    if (t <= 0) return;
    const blend = exiting ? eased((t - CABIN.exitHipFrom) / CABIN.exitHipSpan) : eased(t / CABIN.hipLock);
    hips.getWorldPosition(hip);
    target.copy(hip).sub(origin).applyAxisAngle(axis, -car.yaw);
    if (seatLayout.centered) target.x = lerp(target.x, seatLayout.seatX, blend);
    target.z = lerp(target.z, lerp(CABIN.hipApproachZ, seatLayout.hipZ, t), blend);
    target.y = lerp(target.y, seatLayout.hipHeight, blend);
    target.applyQuaternion(yaw).add(origin);
    if (hips.parent) hips.position.copy(hips.parent.worldToLocal(target));
    hips.updateMatrixWorld(true);
    if (exiting && spines.length > 0) {
      const lift = Math.sin(clamp(t, 0, 1) * Math.PI) * CABIN.exitUpright;
      if (lift > 1e-4) {
        const rightAxis = toFoot.set(-1, 0, 0).applyQuaternion(model.parent ? model.parent.quaternion : yaw);
        rightAxis.y = 0;
        if (rightAxis.lengthSq() > 1e-4) {
          rightAxis.normalize();
          const share = lift / spines.length;
          for (const bone of spines) {
            rotateBoneWorld(bone, rightAxis, share);
            bone.updateMatrixWorld(true);
          }
        }
      }
    }

    const rigScale = model.parent ? model.parent.scale.y : 1;
    for (const side of FOOT_SIDES) {
      const sign = side === 'L' ? 1 : -1;
      const leg = legs[side];
      const [from, end] = CABIN.stepOver[passenger ? side === 'L' ? 'R' : 'L' : side];
      const step = eased((t - from) / (end - from));
      const weight = exiting ? 1 : eased(t / CABIN.kneeBlend);
      const swingArc = Math.sin(step * Math.PI);
      const outTurn = doorSide * CABIN.swingOutTurn * swingArc;
      rotation.copy(yaw);
      target.set(doorSide * CABIN.outsideFootX, CABIN.ankle, CABIN.outsideFootZ + sign * CABIN.stagger).applyQuaternion(yaw).add(origin);
      if (exiting) {
        const toeOut = sign * POSE.footTurn * (1 - eased(step / CABIN.exitTurn)) + outTurn * 0.65;
        rotation.multiply(parent.setFromAxisAngle(axis, toeOut));
        target.set(sign * POSE.stance, 0, sign * POSE.stagger - POSE.ankleBehind).applyQuaternion(yaw);
        target.x += mode.exitX;
        target.z += mode.exitZ;
        const floor = ground ? soleSurface(ground, mode.exitY, target.x, target.z, rotation) : mode.exitY;
        target.y = floor + CABIN.ankle;
      } else if (entering) {
        rotation.multiply(parent.setFromAxisAngle(axis, outTurn * 0.65));
        target.y = mode.doorY + CABIN.ankle;
      }
      pedal.set(seat * seatLayout.pedalX + sign * CABIN.footSpread, seatLayout.pedalY, seatLayout.pedalZ).applyQuaternion(yaw).add(origin);
      via.set(doorSide * CABIN.sillFootX + sign * 0.08, Math.max(target.y, pedal.y) - origin.y + (exiting ? CABIN.exitStepLift : CABIN.sillLift), CABIN.sillFootZ + sign * 0.06).applyQuaternion(yaw).add(origin);
      const inv = 1 - step;
      target.set(
        inv * inv * target.x + 2 * inv * step * via.x + step * step * pedal.x,
        inv * inv * target.y + 2 * inv * step * via.y + step * step * pedal.y,
        inv * inv * target.z + 2 * inv * step * via.z + step * step * pedal.z,
      );
      if (exiting && ground && step > 0.02 && step < 0.95) {
        const minY = soleSurface(ground, mode.exitY, target.x, target.z, rotation) + CABIN.ankle;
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
          if (exiting && ground) {
            const floorY = soleSurface(ground, mode.exitY, target.x, target.z, rotation) + CABIN.ankle;
            if (target.y < floorY) target.y = Math.max(floorY, minY);
          }
        }
      }
      const kneeYaw = car.yaw + outTurn;
      forward.set(Math.sin(kneeYaw), 0, Math.cos(kneeYaw));
      pole.copy(hip).addScaledVector(forward, CABIN.poleForward);
      pole.x += Math.cos(kneeYaw) * sign * CABIN.poleSpread;
      pole.z -= Math.sin(kneeYaw) * sign * CABIN.poleSpread;
      pole.y = hip.y + CABIN.poleLift * Math.max(step, blend * 0.85);
      if (exiting && t < CABIN.exitBlend) {
        via.copy(hip).add(forward.set(sign * CABIN.poleSpread, 0, CABIN.poleForward).applyQuaternion(yaw));
        pole.lerp(via, 1 - eased(t / CABIN.exitBlend));
      }
      leg.end.getWorldQuaternion(original);
      twoBoneIK(leg, target, pole, weight);
      rotation.multiply(rest[side]);
      leg.end.quaternion.copy(parentWorldQuaternionInverse(leg.end, parent).multiply(original.slerp(rotation, weight)));
      leg.end.updateMatrixWorld(true);

      if (arms && t > CABIN.wheelGripFrom) {
        const angle = steer * CABIN.steerGain;
        target.set(seat * seatLayout.wheelX + sign * CABIN.wheelRadius * Math.cos(angle),
          passenger ? 0.58 : seatLayout.wheelY + sign * CABIN.wheelRadius * Math.sin(angle), passenger ? 0.06 : seatLayout.wheelZ).applyQuaternion(yaw).add(origin);
        pole.set(seat * seatLayout.wheelX + sign * CABIN.elbowSpread, seatLayout.wheelY - 0.22, seatLayout.wheelZ - 0.37).applyQuaternion(yaw).add(origin);
        twoBoneIK(arms[side], target, pole, eased((t - CABIN.wheelGripFrom) / (1 - CABIN.wheelGripFrom)));
      }
    }
  };
}
