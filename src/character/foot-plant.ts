import * as THREE from 'three';
import { ankleBone, ballBone, FOOT_SIDES, type FootSide } from './gait.ts';
import { twoBoneIK, type LimbBones } from './ik.ts';

export const FOOT_LOCKED_BELOW_LIFT_M = 0.032;
export const STEP_WHEN_LOCK_TRAILS_BY_M = 0.19;
export const STEP_SECONDS = 0.19;
export const LOCK_HELD_WITHIN_LEG_REACH = 0.985;
export const STEP_LIFT_M = 0.065;
export const SWING_CLEARANCE_M = 0.055;
const IK_SKIPPED_BELOW_M = 1e-4;
const PLANTING_BLEND_RATE = 14;
const RELEASED_CATCHUP_RATE = 22;
const GROUND_FOLLOW_RATE = 24;
const KNEE_POLE_REACH_M = 0.5;
const KNEE_POLE_FORWARD_M = 0.18;
const GROUND_PROBE_LIFT_M = 0.55;
const IDLE_POSE_RELEASE_SECONDS = 0.32;

export type GroundProbe = (x: number, y: number, z: number) => number | null;

interface FootStep {
  readonly from: THREE.Vector3;
  readonly to: THREE.Vector3;
  t: number;
}

interface IdleFootPose {
  readonly rotation: THREE.Quaternion;
  readonly ankleX: number;
  readonly ankleZ: number;
  release: number;
}

interface FootState {
  readonly side: FootSide;
  readonly leg: LimbBones;
  readonly ball: THREE.Object3D;
  readonly restLift: number;
  readonly reach: number;
  lock: THREE.Vector3 | null;
  step: FootStep | null;
  idlePose: IdleFootPose | null;
  offsetX: number;
  offsetZ: number;
  groundOffset: number;
  readonly anim: THREE.Vector3;
  readonly animBall: THREE.Vector3;
  readonly animQ: THREE.Quaternion;
  readonly target: THREE.Vector3;
}

export interface FootPlantInput {
  readonly active: boolean;
  readonly idle: boolean;
  readonly gaitDriven: boolean;
  readonly gaitContact: Readonly<Record<FootSide, boolean>>;
  readonly gaitSwing: Readonly<Record<FootSide, number>>;
  readonly groundY: number;
  readonly forward: THREE.Vector3Like;
  readonly ground: GroundProbe | null;
}

export interface FootPlanter {
  readonly weight: number;
  readonly landed: readonly FootSide[];
  readonly restLift: number;
  animatedBall(side: FootSide): THREE.Vector3;
  locked(side: FootSide): boolean;
  stepping(side: FootSide): boolean;
  capture(): void;
  replant(): void;
  update(dt: number, input: FootPlantInput): void;
}

const approach = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);
const easeInOut = (u: number): number => u * u * (3 - 2 * u);

function legOf(model: THREE.Object3D, side: FootSide): LimbBones {
  const find = (part: string): THREE.Bone => {
    const b = model.getObjectByName(`DEF-${part}.${side}`) ?? model.getObjectByName(`DEF-${part}${side}`);
    if (!(b instanceof THREE.Bone)) throw new Error(`rig has no DEF-${part}.${side}`);
    return b;
  };
  const foot = ankleBone(model, side);
  if (!(foot instanceof THREE.Bone)) throw new Error(`rig has no DEF-foot.${side}`);
  return { upper: find('thigh'), lower: find('shin'), end: foot };
}

export function createFootPlanter(model: THREE.Object3D): FootPlanter {
  const parent = model.parent;
  if (!parent) throw new Error('character model requires a parent standing on the ground');
  const root: THREE.Object3D = parent;
  root.updateMatrixWorld(true);
  const baseGroundY = root.getWorldPosition(new THREE.Vector3()).y;

  const feet: FootState[] = FOOT_SIDES.map((side) => {
    const leg = legOf(model, side);
    const ankle = leg.end.getWorldPosition(new THREE.Vector3());
    const kneeAt = leg.lower.getWorldPosition(new THREE.Vector3());
    const hipAt = leg.upper.getWorldPosition(new THREE.Vector3());
    return {
      side,
      leg,
      ball: ballBone(model, side),
      restLift: Math.max(0.06, ankle.y - baseGroundY),
      reach: (hipAt.distanceTo(kneeAt) + kneeAt.distanceTo(ankle)) * LOCK_HELD_WITHIN_LEG_REACH,
      lock: null,
      step: null,
      idlePose: null,
      offsetX: 0,
      offsetZ: 0,
      groundOffset: 0,
      anim: new THREE.Vector3(),
      animBall: new THREE.Vector3(),
      animQ: new THREE.Quaternion(),
      target: new THREE.Vector3(),
    };
  });

  let weight = 0;
  const landed: FootSide[] = [];
  const knee = new THREE.Vector3();
  const hip = new THREE.Vector3();
  const pole = new THREE.Vector3();
  const mid = new THREE.Vector3();
  const now = new THREE.Vector3();
  const goal = new THREE.Vector3();
  const footQ = new THREE.Quaternion();
  const parentQ = new THREE.Quaternion();
  const rootQ = new THREE.Quaternion();
  const ankleRel = new THREE.Vector3();

  function solve(f: FootState, w: number, forward: THREE.Vector3Like): void {
    f.leg.end.getWorldPosition(now);
    goal.lerpVectors(now, f.target, w);
    const target = f.idlePose
      ? root.getWorldQuaternion(rootQ).multiply(f.idlePose.rotation).slerp(f.animQ, easeInOut(f.idlePose.release))
      : f.animQ;
    f.leg.end.getWorldQuaternion(footQ).slerp(target, w);
    if (goal.distanceToSquared(now) >= IK_SKIPPED_BELOW_M * IK_SKIPPED_BELOW_M) {
      f.leg.lower.getWorldPosition(knee);
      f.leg.upper.getWorldPosition(hip);
      mid.copy(hip).add(now).multiplyScalar(0.5);
      pole.copy(knee).sub(mid);
      if (pole.lengthSq() > 1e-8) pole.normalize().multiplyScalar(KNEE_POLE_REACH_M);
      pole.add(knee);
      pole.x += forward.x * KNEE_POLE_FORWARD_M;
      pole.z += forward.z * KNEE_POLE_FORWARD_M;
      twoBoneIK(f.leg, goal, pole, 1);
    }
    const p = f.leg.end.parent;
    if (p) p.getWorldQuaternion(parentQ).invert();
    else parentQ.identity();
    f.leg.end.quaternion.copy(parentQ.multiply(footQ));
    f.leg.end.updateMatrixWorld(true);
  }

  function aimAt(f: FootState, ballX: number, ballZ: number, y: number): void {
    const animX = f.anim.x - f.animBall.x, animZ = f.anim.z - f.animBall.z;
    if (f.idlePose) {
      const rel = ankleRel.set(f.idlePose.ankleX, 0, f.idlePose.ankleZ).applyQuaternion(root.getWorldQuaternion(rootQ));
      const blend = easeInOut(f.idlePose.release);
      f.target.set(ballX + rel.x + (animX - rel.x) * blend, y, ballZ + rel.z + (animZ - rel.z) * blend);
    } else {
      f.target.set(ballX + animX, y, ballZ + animZ);
    }
  }

  return {
    get weight() { return weight; },
    get restLift() { return feet[0]?.restLift ?? 0.09; },
    landed,
    animatedBall(side) {
      const f = feet.find((x) => x.side === side);
      if (!f) throw new Error(`no foot ${side}`);
      return f.animBall;
    },
    stepping(side) {
      return (feet.find((x) => x.side === side)?.step ?? null) !== null;
    },
    locked(side) {
      return (feet.find((x) => x.side === side)?.lock ?? null) !== null;
    },
    capture() {
      for (const f of feet) {
        f.leg.end.getWorldPosition(f.anim);
        f.ball.getWorldPosition(f.animBall);
        f.leg.end.getWorldQuaternion(f.animQ);
      }
    },
    replant() {
      for (const f of feet) {
        f.lock = null;
        f.step = null;
        f.idlePose = null;
        f.offsetX = 0;
        f.offsetZ = 0;
        f.groundOffset = 0;
      }
    },
    update(dt, I) {
      landed.length = 0;
      weight += ((I.active ? 1 : 0) - weight) * approach(PLANTING_BLEND_RATE, dt);
      if (!I.active) {
        for (const f of feet) {
          f.lock = null;
          f.step = null;
          f.idlePose = null;
          f.offsetX = 0;
          f.offsetZ = 0;
        }
        if (weight < 1e-3) return;
        for (const f of feet) {
          f.target.copy(f.anim);
          solve(f, weight, I.forward);
        }
        return;
      }

      const catchUp = Math.exp(-RELEASED_CATCHUP_RATE * dt);
      const follow = approach(GROUND_FOLLOW_RATE, dt);

      for (const f of feet) {
        const contact = I.idle && f.lock ? f.lock : f.animBall;
        const probeY = I.ground ? I.ground(contact.x, f.anim.y + GROUND_PROBE_LIFT_M, contact.z) : null;
        const groundHere = probeY !== null && Math.abs(probeY - I.groundY) < 0.65 ? probeY : I.groundY;
        f.groundOffset += (groundHere - I.groundY - f.groundOffset) * follow;

        const floorY = I.groundY + f.restLift + f.groundOffset;
        const swing = I.gaitDriven ? I.gaitSwing[f.side] : -1;
        const swingLift = swing >= 0 ? floorY + FOOT_LOCKED_BELOW_LIFT_M + Math.sin(Math.PI * swing) * SWING_CLEARANCE_M : -Infinity;
        const animClampedY = Math.max(f.anim.y + f.groundOffset, floorY);
        const y = Math.max(animClampedY, swingLift);
        const other = feet.find((o) => o !== f);

        if (f.step) {
          f.step.t += dt;
          const u = Math.min(1, f.step.t / STEP_SECONDS);
          const e = easeInOut(u);
          f.step.to.set(f.animBall.x, floorY, f.animBall.z);
          const px = f.step.from.x + (f.step.to.x - f.step.from.x) * e;
          const pz = f.step.from.z + (f.step.to.z - f.step.from.z) * e;
          const py = floorY + Math.sin(Math.PI * u) * STEP_LIFT_M;
          aimAt(f, px, pz, u >= 1 ? floorY : py);
          if (u >= 1) {
            f.lock = new THREE.Vector3(f.step.to.x, floorY, f.step.to.z);
            f.step = null;
            landed.push(f.side);
          }
          f.offsetX = px - f.animBall.x;
          f.offsetZ = pz - f.animBall.z;
          solve(f, weight, I.forward);
          continue;
        }

        const heelDown = f.anim.y - I.groundY - f.restLift < FOOT_LOCKED_BELOW_LIFT_M;
        const planted = (I.idle && f.lock !== null) || (I.gaitDriven ? I.gaitContact[f.side] : heelDown);
        if (planted && !f.lock) {
          f.lock = new THREE.Vector3(f.animBall.x + f.offsetX, floorY, f.animBall.z + f.offsetZ);
          landed.push(f.side);
        }
        if (!planted) {
          f.lock = null;
        }

        const lock = f.lock;
        if (lock && !I.gaitDriven && other?.lock && !other.step) {
          const trail = Math.hypot(lock.x - f.animBall.x, lock.z - f.animBall.z);
          const overreached = !I.idle && f.leg.upper.getWorldPosition(hip).distanceTo(lock) > f.reach;
          if (overreached || trail > STEP_WHEN_LOCK_TRAILS_BY_M) {
            f.step = { from: lock.clone(), to: f.animBall.clone(), t: 0 };
            f.lock = null;
            f.idlePose = null;
            aimAt(f, lock.x, lock.z, floorY);
            solve(f, weight, I.forward);
            continue;
          }
        }

        const pose = f.idlePose;
        if (I.idle && f.lock && (!pose || pose.release > 0)) {
          const rootInv = root.getWorldQuaternion(rootQ).invert();
          const ankle = ankleRel.set(f.anim.x - f.animBall.x, 0, f.anim.z - f.animBall.z).applyQuaternion(rootInv);
          const rotation = f.animQ.clone().premultiply(rootInv);
          const blend = pose ? easeInOut(pose.release) : 1;
          f.idlePose = {
            rotation: pose ? pose.rotation.slerp(rotation, blend) : rotation,
            ankleX: pose ? pose.ankleX + (ankle.x - pose.ankleX) * blend : ankle.x,
            ankleZ: pose ? pose.ankleZ + (ankle.z - pose.ankleZ) * blend : ankle.z,
            release: 0,
          };
        } else if (!I.idle && pose) {
          pose.release += dt / IDLE_POSE_RELEASE_SECONDS;
          if (pose.release >= 1) f.idlePose = null;
        }

        if (f.lock) {
          f.offsetX = f.lock.x - f.animBall.x;
          f.offsetZ = f.lock.z - f.animBall.z;
          aimAt(f, f.lock.x, f.lock.z, floorY);
        } else {
          f.offsetX *= catchUp;
          f.offsetZ *= catchUp;
          aimAt(f, f.animBall.x + f.offsetX, f.animBall.z + f.offsetZ, y);
        }
        solve(f, weight, I.forward);
      }
    },
  };
}
