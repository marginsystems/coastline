import * as THREE from 'three';
import { wrapAngle } from '../../sim/math.ts';
import { ankleBone, ballBone, FOOT_SIDES, type FootSide } from './gait.ts';
import type { StridePose } from './stride-pose.ts';
import { twoBoneIK, type LimbBones } from './ik.ts';

export const FOOT_LOCKED_BELOW_LIFT_M = 0.032;
export const STEP_WHEN_LOCK_TRAILS_BY_M = 0.19;
export const STEP_SECONDS = 0.19;
export const LOCK_HELD_WITHIN_LEG_REACH = 0.985;
export const STEP_LIFT_M = 0.065;
export const SWING_CLEARANCE_M = 0.055;
const IK_SKIPPED_BELOW_M = 2e-4;
const PLANTING_BLEND_RATE = 14;
const GROUND_FOLLOW_RATE = 24;
const PELVIS_FOLLOW_RATE = 20;
const GROUND_PROBE_LIFT_M = 0.55;
const KNEE_POLE_REACH_M = 0.5;
const KNEE_POLE_TIEBREAKER_M = 0.06;
const IDLE_TURN_RELEASE_RAD = 0.55;
const IDLE_DRIFT_RELEASE_M = 0.24;
const IDLE_HIP_REACH_XZ_M = 0.56;
const HANDOFF_MAX_DIST_M = 0.28;
const TOE_TIP_REACH_M = 0.088;
const HEEL_BACK_REACH_M = 0.068;

export const SOLE = {
  heel: -0.072,
  toe: 0.213,
  halfWidth: 0.062,
  clearance: 0.002,
  maxDrop: 0.28,
  maxStep: 0.55,
  reachMargin: 0.006,
  groundContactBand: 0.035,
  terrainBlendHeight: 0.22,
} as const;

export interface GroundProbe {
  (x: number, y: number, z: number): number | null;
  supportLimit?(x: number, z: number, radius: number, maxHeight: number): number;
}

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

interface FootState {
  readonly side: FootSide;
  readonly leg: LimbBones;
  readonly ball: THREE.Object3D;
  readonly restQ: THREE.Quaternion;
  readonly restLift: number;
  readonly ballRestLift: number;
  readonly toeLocalFwd: THREE.Vector3;
  readonly heelLocalBack: THREE.Vector3;
  readonly reach: number;
  floor: number;
  groundOffset: number;
  grounded: boolean;
  anchored: boolean;
  anchorBodyYaw: number;
  anchorLift: number;
  hadPose: boolean;
  lastLift: number;
  readonly anchorPos: THREE.Vector3;
  readonly anchorQ: THREE.Quaternion;
  readonly anchorBallQ: THREE.Quaternion;
  readonly lastAnkle: THREE.Vector3;
  readonly lastAnkleQ: THREE.Quaternion;
  readonly lastBallQ: THREE.Quaternion;
  readonly anim: THREE.Vector3;
  readonly animBall: THREE.Vector3;
  readonly animQ: THREE.Quaternion;
  readonly ballQ: THREE.Quaternion;
  readonly target: THREE.Vector3;
  readonly targetQ: THREE.Quaternion;
  useTargetQ: boolean;
}

export interface FootPlantInput {
  readonly active: boolean;
  readonly idle: boolean;
  readonly gaitDriven: boolean;
  readonly lateral?: number;
  readonly travelYaw?: number;
  readonly speed?: number;
  readonly aimYaw?: number;
  readonly bodyYaw?: number;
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
  snapshot(): void;
  carry(dx: number, dz: number): void;
  replant(): void;
  update(dt: number, input: FootPlantInput): void;
}

const approach = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);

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
    const ballPos = ball.getWorldPosition(new THREE.Vector3());
    const restQ = leg.end.getWorldQuaternion(new THREE.Quaternion());
    const ballRestQ = ball.getWorldQuaternion(new THREE.Quaternion());
    const toeLocalFwd = new THREE.Vector3(0, 0, 1).applyQuaternion(ballRestQ.clone().invert());
    const heelLocalBack = new THREE.Vector3(0, 0, -1).applyQuaternion(restQ.clone().invert());
    const restLift = Math.max(0.06, ankle.y - baseGroundY);
    return {
      side,
      leg,
      ball,
      restQ,
      restLift,
      ballRestLift: Math.max(0.015, ballPos.y - baseGroundY),
      toeLocalFwd,
      heelLocalBack,
      reach: (hipAt.distanceTo(kneeAt) + kneeAt.distanceTo(ankle)) * LOCK_HELD_WITHIN_LEG_REACH,
      floor: baseGroundY,
      groundOffset: 0,
      grounded: true,
      anchored: false,
      anchorBodyYaw: 0,
      anchorLift: restLift,
      hadPose: false,
      lastLift: restLift,
      anchorPos: new THREE.Vector3(),
      anchorQ: new THREE.Quaternion(),
      anchorBallQ: new THREE.Quaternion(),
      lastAnkle: new THREE.Vector3(),
      lastAnkleQ: new THREE.Quaternion(),
      lastBallQ: new THREE.Quaternion(),
      anim: new THREE.Vector3(),
      animBall: new THREE.Vector3(),
      animQ: new THREE.Quaternion(),
      ballQ: new THREE.Quaternion(),
      target: new THREE.Vector3(),
      targetQ: new THREE.Quaternion(),
      useTargetQ: false,
    };
  });

  let weight = 0;
  let pelvisOffset = 0;
  let primed = false;
  let fromAir = false;
  let lastGroundY = baseGroundY;
  const hips = model.getObjectByName('DEF-hips');
  const landed: FootSide[] = [];
  const knee = new THREE.Vector3();
  const hip = new THREE.Vector3();
  const pole = new THREE.Vector3();
  const mid = new THREE.Vector3();
  const now = new THREE.Vector3();
  const goal = new THREE.Vector3();
  const hipWorld = new THREE.Vector3();
  const dirVec = new THREE.Vector3();
  const snapBall = new THREE.Vector3();
  const snapBallQ = new THREE.Quaternion();
  const footQ = new THREE.Quaternion();
  const parentQ = new THREE.Quaternion();
  const soleQ = new THREE.Quaternion();

  function surfaceAt(f: FootState, I: FootPlantInput, x: number, z: number, q: THREE.Quaternion): number {
    if (!I.ground) return I.groundY;
    soleQ.copy(f.restQ).invert().premultiply(q);
    return soleSurface(I.ground, I.groundY, x, z, soleQ);
  }

  function liftFor(
    f: FootState,
    ankleY: number,
    ankleQ: THREE.Quaternion,
    ballY: number,
    ballQ: THREE.Quaternion,
    scale: number,
  ): number {
    const restAnkle = f.restLift * scale;
    const ballLift = ankleY - (ballY - f.ballRestLift * scale);
    dirVec.copy(f.toeLocalFwd).applyQuaternion(ballQ);
    const tipY = ballY + dirVec.y * TOE_TIP_REACH_M * scale;
    const tipLift = ankleY - (tipY - f.ballRestLift * scale);
    dirVec.copy(f.heelLocalBack).applyQuaternion(ankleQ);
    const heelDrop = Math.max(0, -dirVec.y * HEEL_BACK_REACH_M * scale);
    return Math.max(restAnkle + heelDrop, ballLift, tipLift);
  }

  function solveFoot(f: FootState, w: number, forward: THREE.Vector3Like): void {
    f.leg.end.getWorldPosition(now);
    goal.lerpVectors(now, f.target, w);
    const needPos = goal.distanceToSquared(now) >= IK_SKIPPED_BELOW_M * IK_SKIPPED_BELOW_M;
    f.leg.end.getWorldQuaternion(footQ);
    const desiredQ = f.useTargetQ ? f.targetQ : footQ;
    if (needPos) {
      f.leg.lower.getWorldPosition(knee);
      f.leg.upper.getWorldPosition(hip);
      mid.copy(hip).add(now).multiplyScalar(0.5);
      pole.copy(knee).sub(mid);
      if (pole.lengthSq() > 1e-6) {
        pole.normalize().multiplyScalar(KNEE_POLE_REACH_M).add(knee);
      } else {
        pole.copy(knee);
        pole.x += forward.x * KNEE_POLE_REACH_M;
        pole.z += forward.z * KNEE_POLE_REACH_M;
      }
      pole.x += forward.x * KNEE_POLE_TIEBREAKER_M;
      pole.z += forward.z * KNEE_POLE_TIEBREAKER_M;
      twoBoneIK(f.leg, goal, pole, 1);
    }
    if (needPos || f.useTargetQ) {
      const p = f.leg.end.parent;
      if (p) p.getWorldQuaternion(parentQ).invert();
      else parentQ.identity();
      f.leg.end.quaternion.copy(parentQ.multiply(desiredQ));
      if (f.useTargetQ) f.ball.quaternion.copy(f.anchorBallQ);
      f.leg.end.updateMatrixWorld(true);
    }
  }

  return {
    get weight() { return weight; },
    get restLift() { return feet[0]?.restLift ?? 0.086; },
    landed,
    floor(side) { return feet.find((f) => f.side === side)?.floor ?? 0; },
    animatedBall(side) {
      const f = feet.find((x) => x.side === side);
      if (!f) throw new Error(`no foot ${side}`);
      return f.animBall;
    },
    stepping(_side) { return false; },
    locked(side) { return feet.find((f) => f.side === side)?.grounded ?? false; },
    capture(pose) {
      for (const f of feet) {
        f.leg.end.getWorldPosition(f.anim);
        f.leg.end.getWorldQuaternion(f.animQ);
        pose?.placeFoot(f.side, root, f.anim, f.animQ, f.restQ, f.restLift * root.scale.y + SOLE.clearance);
        f.ball.getWorldPosition(f.animBall);
        f.ball.getWorldQuaternion(f.ballQ);
      }
    },
    snapshot() {
      const scale = Math.max(0.1, root.scale.y);
      for (const f of feet) {
        f.leg.end.getWorldPosition(f.lastAnkle);
        f.leg.end.getWorldQuaternion(f.lastAnkleQ);
        f.ball.getWorldPosition(snapBall);
        f.ball.getWorldQuaternion(snapBallQ);
        f.lastBallQ.copy(f.ball.quaternion);
        f.lastLift = liftFor(f, f.lastAnkle.y, f.lastAnkleQ, snapBall.y, snapBallQ, scale) / scale;
        f.hadPose = true;
      }
    },
    carry(dx, dz) {
      for (const f of feet) {
        f.anchorPos.x += dx;
        f.anchorPos.z += dz;
        f.lastAnkle.x += dx;
        f.lastAnkle.z += dz;
      }
    },
    replant() {
      primed = false;
      fromAir = false;
      pelvisOffset = 0;
      for (const f of feet) {
        f.floor = root.position.y;
        f.groundOffset = 0;
        f.grounded = true;
        f.anchored = false;
        f.hadPose = false;
      }
    },
    update(dt, I) {
      landed.length = 0;
      if (!I.active) {
        weight += (0 - weight) * approach(PLANTING_BLEND_RATE, dt);
        pelvisOffset += (0 - pelvisOffset) * approach(PELVIS_FOLLOW_RATE, dt);
        primed = false;
        fromAir = true;
        lastGroundY = I.groundY;
        for (const f of feet) {
          f.floor = I.groundY;
          f.groundOffset = 0;
          f.grounded = false;
          f.anchored = false;
          f.useTargetQ = false;
        }
        return;
      }

      const firstFrame = !primed;
      weight = firstFrame ? 1 : weight + (1 - weight) * approach(PLANTING_BLEND_RATE, dt);
      const groundShift = I.groundY - lastGroundY;
      lastGroundY = I.groundY;
      const follow = approach(GROUND_FOLLOW_RATE, dt);
      const scale = root.scale.y;
      const safeScale = Math.max(0.1, scale);
      const bodyYaw = I.bodyYaw ?? 0;
      let minDelta = Infinity;

      for (const f of feet) {
        f.useTargetQ = false;
        if (!firstFrame && Math.abs(groundShift) > 1e-4) f.groundOffset -= groundShift;
        if (I.idle && !I.gaitDriven) {
          if (f.anchored) {
            f.leg.upper.getWorldPosition(hip);
            const turned = Math.abs(wrapAngle(bodyYaw - f.anchorBodyYaw)) > IDLE_TURN_RELEASE_RAD;
            const drifted = Math.hypot(f.anim.x - f.anchorPos.x, f.anim.z - f.anchorPos.z) > IDLE_DRIFT_RELEASE_M;
            const hipSpread = Math.hypot(hip.x - f.anchorPos.x, hip.z - f.anchorPos.z) > IDLE_HIP_REACH_XZ_M * scale;
            if (turned || drifted || hipSpread) f.anchored = false;
          }
          if (!f.anchored) {
            if (f.hadPose && Math.hypot(f.lastAnkle.x - f.anim.x, f.lastAnkle.z - f.anim.z) < HANDOFF_MAX_DIST_M) {
              f.anchorPos.copy(f.lastAnkle);
              f.anchorQ.copy(f.lastAnkleQ);
              f.anchorBallQ.copy(f.lastBallQ);
              f.anchorLift = f.lastLift;
              f.anchorBodyYaw = bodyYaw;
              f.anchored = true;
            } else if ((firstFrame && !fromAir) || (
              (f.anim.y - (I.groundY + f.restLift * scale + SOLE.clearance)) < 0.022
              && (liftFor(f, f.anim.y, f.animQ, f.animBall.y, f.ballQ, scale) - f.restLift * scale) < 0.022
            )) {
              f.anchorPos.copy(f.anim);
              f.anchorQ.copy(f.animQ);
              f.anchorBallQ.copy(f.ball.quaternion);
              f.anchorLift = liftFor(f, f.anim.y, f.animQ, f.animBall.y, f.ballQ, scale) / safeScale;
              f.anchorBodyYaw = bodyYaw;
              f.anchored = true;
              fromAir = false;
            }
          }
          f.hadPose = false;
        } else {
          f.anchored = false;
          f.hadPose = false;
        }

        const sampleX = f.anchored ? f.anchorPos.x : f.anim.x;
        const sampleZ = f.anchored ? f.anchorPos.z : f.anim.z;
        const sampleQ = f.anchored ? f.anchorQ : f.animQ;
        const terrainY = surfaceAt(f, I, sampleX, sampleZ, sampleQ);
        f.floor = terrainY;
        const delta = terrainY - I.groundY;
        if (firstFrame || I.idle || delta > f.groundOffset) {
          f.groundOffset = delta;
        } else {
          f.groundOffset += (delta - f.groundOffset) * follow;
        }

        const bottomLift = f.anchored
          ? f.anchorLift * scale
          : liftFor(f, f.anim.y, f.animQ, f.animBall.y, f.ballQ, scale);
        const minY = I.groundY + f.groundOffset + bottomLift + SOLE.clearance;
        if (f.anchored) {
          f.anchorPos.y = minY;
          f.target.copy(f.anchorPos);
          f.targetQ.copy(f.anchorQ);
          f.useTargetQ = true;
        } else {
          const restAnkle = f.restLift * scale + SOLE.clearance;
          const liftAboveBase = Math.max(0, f.anim.y - (I.groundY + restAnkle));
          const contactWeight = 1 - THREE.MathUtils.smoothstep(liftAboveBase, 0, SOLE.terrainBlendHeight);
          const shiftedY = f.anim.y + f.groundOffset * contactWeight;
          const swingProgress = I.gaitDriven ? I.gaitSwing[f.side] : -1;
          const swingFloor = swingProgress >= 0 ? minY + Math.sin(Math.PI * swingProgress) * SWING_CLEARANCE_M : minY;
          const targetY = Math.max(shiftedY, swingFloor);
          f.target.set(f.anim.x, targetY, f.anim.z);
        }

        const wasGrounded = f.grounded;
        f.grounded = I.gaitDriven
          ? I.gaitContact[f.side]
          : f.anchored || (f.anim.y - (I.groundY + f.restLift * scale + SOLE.clearance)) < SOLE.groundContactBand;
        if (f.grounded && !wasGrounded) landed.push(f.side);
        if (f.groundOffset < minDelta) minDelta = f.groundOffset;
      }

      const baseOffset = Number.isFinite(minDelta) ? minDelta : 0;
      let targetPelvisDrop = baseOffset > 0
        ? Math.min(SOLE.maxStep, baseOffset)
        : Math.max(-SOLE.maxDrop, baseOffset);
      if (hips?.parent) {
        for (const f of feet) {
          f.leg.upper.getWorldPosition(hip);
          const dx = hip.x - f.target.x;
          const dz = hip.z - f.target.z;
          const maxReach = (f.reach / LOCK_HELD_WITHIN_LEG_REACH) * scale - SOLE.reachMargin;
          const maxDy = Math.sqrt(Math.max(0, maxReach * maxReach - dx * dx - dz * dz));
          const neededDrop = -(hip.y - f.target.y - maxDy);
          if (neededDrop < targetPelvisDrop) targetPelvisDrop = Math.max(-SOLE.maxDrop, neededDrop);
        }
        if (firstFrame || I.idle || targetPelvisDrop < pelvisOffset) {
          pelvisOffset = targetPelvisDrop;
        } else {
          pelvisOffset += (targetPelvisDrop - pelvisOffset) * approach(PELVIS_FOLLOW_RATE, dt);
        }
        if (Math.abs(pelvisOffset) > 1e-4) {
          hips.getWorldPosition(hipWorld);
          hipWorld.y += pelvisOffset;
          hips.position.copy(hips.parent.worldToLocal(hipWorld));
          hips.updateMatrixWorld(true);
        }
      }

      for (const f of feet) {
        solveFoot(f, weight, I.forward);
      }
      primed = true;
    },
  };
}
