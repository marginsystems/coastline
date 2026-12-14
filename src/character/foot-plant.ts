import * as THREE from 'three';
import { ankleBone, ballBone, FOOT_SIDES, type FootSide } from './gait.ts';
import type { StridePose } from './stride-pose.ts';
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

export const SOLE = {
  heel: -0.072, toe: 0.213, halfWidth: 0.062, clearance: 0.0035, reachMargin: 0.003,
  toeRelease: 0.018, swingReach: 0.733, pushOff: 0.505, toeLift: 0.058,
  sidePush: 0.52, sideStart: 0.79, sideEnd: 0.98, narrow: 0.161, wide: 0.652, stagger: 0.284, brakeSpeed: 2.65,
  freeFrom: 0.1, passing: 0.3, drift: 0.11, momentum: 0.14, naturalGap: 0.14, stepSpeed: 2.1, quickStep: 4.3, clearHeight: 0.14,
  gatherBuffer: 0.083, raisePelvis: 1.46, absorb: 0.075, descend: 3.7, anticipate: 0.055,
  maxDrop: 0.24, maxStep: 0.58, kneeOut: 0.15, settleDistance: 0.085, pivotWidth: 0.085, stopWindow: 0.32, turnLimit: 0.73, swingClearance: 0.022,
} as const;

export type GroundProbe = (x: number, y: number, z: number) => number | null;

function groundHeight(ground: GroundProbe, base: number, x: number, z: number): number {
  const y = ground(x, base + GROUND_PROBE_LIFT_M, z);
  return y !== null && Math.abs(y - base) < SOLE.maxStep ? y : base;
}

const soleForward = new THREE.Vector3();
const soleSide = new THREE.Vector3();

export function soleSurface(ground: GroundProbe, base: number, x: number, z: number, rotation: THREE.Quaternion): number {
  soleForward.set(0, 0, 1).applyQuaternion(rotation);
  soleSide.set(SOLE.halfWidth, 0, 0).applyQuaternion(rotation);
  const edge = (along: number): number => {
    const px = x + soleForward.x * along, pz = z + soleForward.z * along;
    return Math.max(groundHeight(ground, base, px - soleSide.x, pz - soleSide.z), groundHeight(ground, base, px + soleSide.x, pz + soleSide.z));
  };
  return Math.max(edge(SOLE.heel), edge(SOLE.toe), edge(0));
}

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
  readonly restQ: THREE.Quaternion;
  readonly toeQ: THREE.Quaternion;
  readonly toBall: THREE.Vector3;
  readonly restLift: number;
  readonly reach: number;
  lock: THREE.Vector3 | null;
  pivotLift: number;
  pushOff: boolean;
  step: FootStep | null;
  idlePose: IdleFootPose | null;
  offsetX: number;
  offsetZ: number;
  groundOffset: number;
  floor: number;
  readonly last: THREE.Vector3;
  passing: boolean;
  readonly anim: THREE.Vector3;
  readonly animBall: THREE.Vector3;
  readonly animQ: THREE.Quaternion;
  readonly target: THREE.Vector3;
}

export interface FootPlantInput {
  readonly active: boolean;
  readonly idle: boolean;
  readonly gaitDriven: boolean;
  readonly lateral?: number;
  readonly travelYaw?: number;
  readonly speed?: number;
  readonly aimYaw?: number;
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
  floor(side: FootSide): number;
  animatedBall(side: FootSide): THREE.Vector3;
  locked(side: FootSide): boolean;
  stepping(side: FootSide): boolean;
  capture(pose?: StridePose): void;
  carry(dx: number, dz: number): void;
  replant(): void;
  update(dt: number, input: FootPlantInput): void;
}

const approach = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);
const easeInOut = (u: number): number => u * u * (3 - 2 * u);

export function legOf(model: THREE.Object3D, side: FootSide): LimbBones {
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
    const ball = ballBone(model, side);
    const restQ = leg.end.getWorldQuaternion(new THREE.Quaternion());
    return {
      restQ,
      toeQ: ball.quaternion.clone(),
      toBall: ball.getWorldPosition(new THREE.Vector3()).sub(ankle).applyQuaternion(restQ.clone().invert()),
      side,
      leg,
      ball,
      restLift: Math.max(0.06, ankle.y - baseGroundY),
      reach: (hipAt.distanceTo(kneeAt) + kneeAt.distanceTo(ankle)) * LOCK_HELD_WITHIN_LEG_REACH,
      lock: null, pivotLift: 0, pushOff: false,
      step: null,
      idlePose: null,
      offsetX: 0,
      offsetZ: 0,
      groundOffset: 0, floor: 0,
      last: new THREE.Vector3(), passing: false,
      anim: new THREE.Vector3(),
      animBall: new THREE.Vector3(),
      animQ: new THREE.Quaternion(),
      target: new THREE.Vector3(),
    };
  });

  let weight = 0;
  let directional = false, stopping = 0;
  const lastForward = new THREE.Vector3();
  const hips = model.getObjectByName('DEF-hips');
  const toeOffset = new THREE.Vector3();
  const soleQ = new THREE.Quaternion();
  const hipPosition = new THREE.Vector3();

  function surface(f: FootState, I: FootPlantInput, ballX: number, ballZ: number): number {
    if (!I.ground) return I.groundY;
    if (!directional) return groundHeight(I.ground, I.groundY, ballX, ballZ);
    const x = ballX + f.anim.x - f.animBall.x, z = ballZ + f.anim.z - f.animBall.z;
    soleQ.copy(f.restQ).invert().premultiply(f.animQ);
    return soleSurface(I.ground, I.groundY, x, z, soleQ);
  }

  function pivot(f: FootState, forward: THREE.Vector3Like): void {
    const side = f.side === 'L' ? 1 : -1;
    const dx = f.target.x - root.position.x, dz = f.target.z - root.position.z;
    const width = (dx * forward.z - dz * forward.x) * side;
    if (width >= SOLE.pivotWidth) return;
    const shift = (SOLE.pivotWidth - width) * side;
    f.target.x += forward.z * shift;
    f.target.z -= forward.x * shift;
    if (f.lock) {
      f.lock.x += forward.z * shift;
      f.lock.z -= forward.x * shift;
    }
  }

  function gather(I: FootPlantInput, release = false): void {
    const blend = THREE.MathUtils.smoothstep(Math.abs(I.lateral ?? 0), SOLE.sideStart, SOLE.sideEnd);
    const [left, right] = feet;
    if (!blend || !left || !right || (left.lock && right.lock)) return;
    const yaw = I.aimYaw ?? 0, x = Math.cos(yaw), z = -Math.sin(yaw);
    const width = (left.target.x - right.target.x) * x + (left.target.z - right.target.z) * z;
    const away = release ? 0 : SOLE.gatherBuffer;
    const shift = blend * (THREE.MathUtils.clamp(width, SOLE.narrow + away, SOLE.wide - away) - width);
    const stagger = (left.target.z - right.target.z) * x - (left.target.x - right.target.x) * z;
    const align = blend * (THREE.MathUtils.clamp(stagger, -SOLE.stagger, SOLE.stagger) - stagger);
    if (!shift && !align) return;
    const leftSwing = I.gaitSwing.L, rightSwing = I.gaitSwing.R;
    const movingLeft = release && left.passing && Math.min(leftSwing, 1 - leftSwing) >= SOLE.passing;
    const movingRight = release && right.passing && Math.min(rightSwing, 1 - rightSwing) >= SOLE.passing;
    const supporting = movingLeft ? right : movingRight ? left : undefined;
    if (supporting?.lock && shift) {
      supporting.lock = null;
      supporting.pushOff = true;
      supporting.target.y = Math.max(supporting.target.y, I.groundY + supporting.restLift + SOLE.toeLift);
    }
    const share = left.lock || movingLeft ? 0 : right.lock || movingRight ? 1 : 0.5;
    if (supporting?.lock) return;
    const dx = shift * x - align * z, dz = shift * z + align * x;
    left.target.x += dx * share;
    left.target.z += dz * share;
    right.target.x -= dx * (1 - share);
    right.target.z -= dz * (1 - share);
  }

  const prior = new THREE.Vector3();
  function stabilizeStride(f: FootState, I: FootPlantInput, dt: number): void {
    const swing = I.gaitSwing[f.side];
    const passing = I.gaitDriven && swing >= 0 && !f.lock && I.travelYaw !== undefined;
    if (passing && f.passing) {
      const yaw = I.travelYaw ?? 0;
      const amount = THREE.MathUtils.smoothstep(Math.min(swing, 1 - swing), SOLE.freeFrom, SOLE.passing);
      const x = Math.sin(yaw), z = Math.cos(yaw);
      root.localToWorld(prior.copy(f.last));
      const dx = f.target.x - prior.x, dz = f.target.z - prior.z;
      const advance = dx * x + dz * z, drift = dx * z - dz * x;
      const relative = SOLE.momentum * dt * (I.speed ?? 0);
      const retain = Math.max(0, relative - advance) * amount;
      const span = SOLE.drift * Math.max(0, advance + retain);
      const shift = (THREE.MathUtils.clamp(drift, -span, span) - drift) * amount;
      f.target.x += shift * z + retain * x;
      f.target.z += retain * z - shift * x;
      const lateral = THREE.MathUtils.smoothstep(Math.abs(I.lateral ?? 0), SOLE.sideStart, SOLE.sideEnd);
      const reach = (f.target.x - root.position.x) * z - (f.target.z - root.position.z) * x;
      const depth = Math.cos(yaw - (I.aimYaw ?? 0));
      const min = SOLE.naturalGap * (1 - lateral) * 0.5;
      const sign = (f.side === 'L' ? 1 : -1) * Math.sign(depth);
      const correction = Math.max(0, min - reach * sign) * sign * (1 - lateral);
      f.target.x += correction * z;
      f.target.z -= correction * x;
      const clearance = lateral * THREE.MathUtils.smoothstep(I.speed ?? 0, SOLE.stepSpeed, SOLE.quickStep);
      f.target.y = Math.max(f.target.y, I.groundY + f.restLift + f.pivotLift + clearance * amount * SOLE.clearHeight);
    }
    f.passing = passing;
  }

  let lastSettled: number | undefined;
  function settleHips(dt: number): void {
    if (!directional || !hips?.parent) return;
    let drop = 0;
    for (const f of feet) {
      f.leg.upper.getWorldPosition(hipPosition);
      const dx = hipPosition.x - f.target.x, dz = hipPosition.z - f.target.z;
      const reach = f.reach / LOCK_HELD_WITHIN_LEG_REACH * root.scale.y - SOLE.reachMargin;
      const dy = Math.sqrt(Math.max(0, reach * reach - dx * dx - dz * dz));
      drop = Math.max(drop, hipPosition.y - f.target.y - dy);
    }
    hips.getWorldPosition(hipPosition);
    if (lastSettled !== undefined && dt > 0) {
      const recover = lastSettled + SOLE.raisePelvis * dt;
      drop = Math.max(drop, Math.min(SOLE.maxDrop, hipPosition.y - recover));
    }
    lastSettled = hipPosition.y - Math.min(drop, SOLE.maxDrop);
    if (drop <= 0) return;
    hipPosition.y = lastSettled;
    hips.position.copy(hips.parent.worldToLocal(hipPosition));
    hips.updateMatrixWorld(true);
  }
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
      if (directional) {
        const out = f.side === 'L' ? SOLE.kneeOut : -SOLE.kneeOut;
        pole.set(hip.x + forward.x + forward.z * out, hip.y, hip.z + forward.z - forward.x * out);
      }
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
    floor(side) { return feet.find((f) => f.side === side)?.floor ?? 0; },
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
    capture(pose) {
      directional = pose !== undefined;
      for (const f of feet) {
        if (pose) {
          f.leg.end.getWorldPosition(f.anim);
          f.leg.end.getWorldQuaternion(f.animQ);
          f.pivotLift = pose.placeFoot(f.side, root, f.anim, f.animQ, f.restQ, f.restLift + SOLE.clearance);
          f.ball.quaternion.copy(f.toeQ);
          f.animBall.copy(f.anim).add(toeOffset.copy(f.toBall).multiplyScalar(root.scale.y).applyQuaternion(f.animQ));
          continue;
        }
        f.leg.end.getWorldPosition(f.anim);
        f.pivotLift = 0;
        f.ball.getWorldPosition(f.animBall);
        f.leg.end.getWorldQuaternion(f.animQ);
      }
    },
    carry(dx, dz) {
      for (const f of feet) {
        const anchor = f.lock ?? f.step?.from;
        if (anchor) { anchor.x += dx; anchor.z += dz; }
      }
    },
    replant() {
      stopping = 0;
      lastSettled = undefined;
      for (const f of feet) {
        f.passing = false;
        f.floor = root.position.y;
        f.lock = null;
        f.step = null;
        f.idlePose = null;
        f.offsetX = 0;
        f.offsetZ = 0;
        f.groundOffset = 0;
        f.pushOff = false;
      }
    },
    update(dt, I) {
      landed.length = 0;
      weight += ((I.active ? 1 : 0) - weight) * approach(PLANTING_BLEND_RATE, dt);
      if (!directional || !I.active) lastSettled = undefined;
      if (!I.active) {
        stopping = 0;
        for (const f of feet) {
          f.pushOff = false;
          f.passing = false;
          f.floor = I.groundY;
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

      if (directional) weight = 1;
      if (I.gaitDriven) {
        stopping = SOLE.stopWindow;
        lastForward.copy(I.forward);
      } else {
        stopping = Math.max(0, stopping - dt);
      }
      const catchUp = Math.exp(-RELEASED_CATCHUP_RATE * dt);
      const follow = approach(GROUND_FOLLOW_RATE, dt);

      for (const f of feet) {
        if (directional && I.gaitDriven && f.step) {
          if (!f.step.t && I.gaitContact[f.side]) f.lock = f.step.from;
          f.step = null;
        }
        const contact = f.lock ?? f.animBall;
        const groundHere = directional ? I.groundY : surface(f, I, contact.x, contact.z);
        f.groundOffset += (groundHere - I.groundY - f.groundOffset) * follow;
        if (directional) f.groundOffset = 0;
        const ankleHeight = directional ? root.scale.y * (f.restLift + SOLE.clearance) : f.restLift;
        const floorY = I.groundY + ankleHeight + f.groundOffset;
        const swing = I.gaitDriven ? I.gaitSwing[f.side] : -1;
        const clearance = directional ? SOLE.swingClearance : SWING_CLEARANCE_M;
        const release = directional ? easeInOut(Math.min(1, Math.max(0, Math.min(swing, 1 - swing) / SOLE.toeRelease))) : 1;
        const swingLift = swing >= 0 ? floorY + f.pivotLift + release * FOOT_LOCKED_BELOW_LIFT_M + Math.sin(Math.PI * swing) * clearance : -Infinity;
        const animClampedY = Math.max(f.anim.y + f.groundOffset, floorY);
        const settling = directional && !I.gaitDriven && stopping > 0 && !f.lock;
        const floorLimit = settling ? f.target.y - f.floor + I.groundY - SOLE.brakeSpeed * dt : floorY;
        const y = Math.max(animClampedY, swingLift, floorLimit);
        const other = feet.find((o) => o !== f);

        if (f.step) {
          f.step.t += dt;
          const u = Math.min(1, f.step.t / STEP_SECONDS);
          const e = easeInOut(u);
          f.step.to.set(f.animBall.x, floorY, f.animBall.z);
          const px = f.step.from.x + (f.step.to.x - f.step.from.x) * e;
          const pz = f.step.from.z + (f.step.to.z - f.step.from.z) * e;
          const height = directional ? (STEP_LIFT_M + SOLE.swingClearance) * root.scale.y : STEP_LIFT_M;
          const py = floorY + Math.sin(Math.PI * u) * height;
          aimAt(f, px, pz, (u >= 1 ? floorY : py) + f.pivotLift);
          if (u >= 1) {
            f.lock = new THREE.Vector3(f.step.to.x, floorY, f.step.to.z);
            f.step = null;
            landed.push(f.side);
          }
          f.offsetX = px - f.animBall.x;
          f.offsetZ = pz - f.animBall.z;
          continue;
        }

        const heelDown = y - floorY < FOOT_LOCKED_BELOW_LIFT_M && (!settling || floorLimit <= floorY);
        const rolling = directional && swing >= 0 && y - floorY - f.pivotLift <= FOOT_LOCKED_BELOW_LIFT_M;
        const planted = rolling || (I.idle && f.lock !== null) || (I.gaitDriven ? I.gaitContact[f.side] : heelDown);
        if (!planted || !I.gaitDriven) f.pushOff = false;
        if (planted && !f.lock && !f.pushOff) {
          if (settling) {
            f.offsetX = f.target.x - f.anim.x;
            f.offsetZ = f.target.z - f.anim.z;
          }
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
          const otherTrail = Math.hypot(other.lock.x - other.animBall.x, other.lock.z - other.animBall.z);
          const first = !directional || !stopping || trail >= otherTrail;
          if (first && (overreached || trail > (directional ? SOLE.settleDistance : STEP_WHEN_LOCK_TRAILS_BY_M))) {
            f.step = { from: lock.clone(), to: f.animBall.clone(), t: 0 };
            f.lock = null;
            f.idlePose = null;
            aimAt(f, lock.x, lock.z, floorY + f.pivotLift);
            continue;
          }
        }

        const pose = f.idlePose;
        if (directional) f.idlePose = null;
        else if (I.idle && f.lock && (!pose || pose.release > 0)) {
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
          aimAt(f, f.lock.x, f.lock.z, rolling ? y : floorY + f.pivotLift);
        } else {
          f.offsetX *= catchUp;
          f.offsetZ *= catchUp;
          aimAt(f, f.animBall.x + f.offsetX, f.animBall.z + f.offsetZ, y);
        }
      }
      if (directional) {
        for (const f of feet) {
          if (!I.gaitDriven && (!stopping || lastForward.dot(I.forward) < Math.cos(SOLE.turnLimit))) pivot(f, I.forward);
          if (I.gaitDriven && f.lock) {
            f.leg.upper.getWorldPosition(hip);
            const reach = Math.hypot(f.target.x - hip.x, f.target.z - hip.z);
            const lateral = Math.abs(I.lateral ?? 0);
            const limit = THREE.MathUtils.lerp(SOLE.pushOff, SOLE.sidePush, THREE.MathUtils.smoothstep(lateral, SOLE.sideStart, SOLE.sideEnd));
            if (reach > limit * root.scale.y) {
              f.lock = null;
              f.pushOff = true;
            }
          }
          if (I.gaitDriven && !f.lock) {
            if (f.pushOff) f.target.y = Math.max(f.target.y, I.groundY + f.restLift + SOLE.toeLift);
            f.leg.upper.getWorldPosition(hip);
            const dx = f.target.x - hip.x, dz = f.target.z - hip.z;
            const radius = Math.hypot(dx, dz);
            const reach = SOLE.swingReach * root.scale.y;
            if (radius > reach) {
              f.target.x = hip.x + dx * reach / radius;
              f.target.z = hip.z + dz * reach / radius;
            }
          }
        }
        if (I.gaitDriven || (stopping > 0 && !feet.some(f => f.step))) gather(I);
        for (const f of feet) {
          stabilizeStride(f, I, dt);
        }
        if (I.gaitDriven) gather(I, true);
        for (const f of feet) {
          root.worldToLocal(f.last.copy(f.target));
          const x = f.target.x + f.animBall.x - f.anim.x, z = f.target.z + f.animBall.z - f.anim.z;
          const height = surface(f, I, x, z);
          if (I.gaitDriven && f.passing && I.travelYaw !== undefined) {
            const ahead = (I.speed ?? 0) * SOLE.anticipate;
            const next = surface(f, I, x + ahead * Math.sin(I.travelYaw), z + ahead * Math.cos(I.travelYaw));
            const lift = Math.min(SOLE.absorb, Math.max(0, next - height));
            f.floor = Math.max(height + lift, Math.min(I.groundY + SOLE.maxStep, f.floor - SOLE.descend * dt));
          } else f.floor = height;
          f.target.y += f.floor - I.groundY;
        }
        settleHips(dt);
      }
      for (const f of feet) solve(f, weight, I.forward);
    },
  };
}
