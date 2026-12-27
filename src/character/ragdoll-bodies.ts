import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import type {
  Collider as RapierCollider,
  ImpulseJoint as RapierImpulseJoint,
  RevoluteImpulseJoint,
  RigidBody as RapierRigidBody,
  World as RapierWorld,
} from '@dimforge/rapier3d-deterministic-compat';
import * as THREE from 'three';
import { DT } from '../../sim/clock.ts';
import { clamp } from '../../sim/math.ts';
import { COLLISION_MASKS, DYNAMIC_SUBSTEP_DT, PHYSICS_GROUPS, type Physics, type Rapier } from '../../sim/physics.ts';
import { clearingWindshield, MOVE, ragdollTravel, type PlayerState, type RagdollState } from '../../sim/player.ts';
import type { GroundProbe } from './foot-plant.ts';
import type { ArmsBySide, LimbBones } from './ik.ts';

export const RAGDOLL = {
  substep: DYNAMIC_SUBSTEP_DT,
  maxSubsteps: 8,
  gravityScale: MOVE.gravity / 9.81,
  linearDampingAir: 0.14,
  linearDampingGround: 0.82,
  angularDampingAir: 0.48,
  angularDampingGround: 2.35,
  friction: 0.85,
  restitution: 0.08,
  crashRestitution: 0.24,
  solverIterations: 6,
  pelvisFollowAir: 1.8,
  pelvisFollowGround: 2.5,
  maxPelvisDrift: 0.42,
  pullFrequency: 9,
  pullLimit: 85,
  impactShare: 0.7,
  impactDetectDelta: 2.5,
  minKneeFlex: 0.06,
  maxKneeFlex: 2.02,
  minElbowFlex: 0.06,
  maxElbowFlex: 2.18,
  kneeMotorDamping: 0.36,
  elbowMotorDamping: 0.36,
  maxSpineBend: 0.62,
  maxSpineTwist: 0.56,
  maxNeckBend: 0.58,
  maxNeckTwist: 0.68,
  maxHipCone: 1.16,
  maxHipTwist: 0.34,
  maxShoulderCone: 1.44,
  maxShoulderTwist: 0.74,
  spineStiffness: 25,
  spineDamping: 3,
  neckStiffness: 26,
  neckDamping: 3.5,
  hipStiffness: 20,
  hipDampingAir: 2.1,
  hipDampingGround: 3,
  shoulderStiffness: 17,
  shoulderDampingAir: 2.4,
  shoulderDampingGround: 3.8,
  crashYawRate: 0.08,
  crashYawMin: 0.6,
  crashYawMax: 1.6,
  crashThigh: [-0.37, -0.08],
  crashKnee: [1.63, 1.31],
  limitReturnRate: 7.5,
  maxAngularImpulse: 0.32,
  floorProbeLift: 0.55,
  maxFloorStep: 0.72,
  pelvisRadius: 0.115,
  chestRadius: 0.14,
  headRadius: 0.115,
  upperArmRadius: 0.056,
  forearmRadius: 0.048,
  thighRadius: 0.076,
  shinRadius: 0.066,
  seatedThighFlex: -1.75,
  seatedKneeFlex: 2,
  seatedArmFlex: -0.95,
  seatedElbowFlex: 0.7,
  seatedTumbleRate: 0.1,
  seatedTumbleMin: 0.6,
  seatedTumbleMax: 2.2,
  seatedClearSeconds: 0.45,
} as const;

export interface SeatedStart {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface RestMetrics {
  readonly pelvisToChest: number;
  readonly chestToHead: number;
  readonly shoulderHalf: number;
  readonly shoulderDrop: number;
  readonly hipHalf: number;
  readonly hipDrop: number;
  readonly upperArm: number;
  readonly forearm: number;
  readonly thigh: number;
  readonly shin: number;
}

export interface RapierRagdollBodies {
  readonly world: RapierWorld;
  readonly ownedWorld: boolean;
  readonly physics: Physics | null;
  readonly pelvis: RapierRigidBody;
  readonly chest: RapierRigidBody;
  readonly head: RapierRigidBody;
  readonly upperArmL: RapierRigidBody;
  readonly upperArmR: RapierRigidBody;
  readonly forearmL: RapierRigidBody;
  readonly forearmR: RapierRigidBody;
  readonly thighL: RapierRigidBody;
  readonly thighR: RapierRigidBody;
  readonly shinL: RapierRigidBody;
  readonly shinR: RapierRigidBody;
  readonly all: readonly RapierRigidBody[];
  readonly joints: readonly RapierImpulseJoint[];
  readonly floorCollider: RapierCollider | null;
  readonly wallColliders: readonly RapierCollider[];
  readonly unregisterHook: (() => void) | null;
}

export function measureRestMetrics(
  hips: THREE.Bone,
  chest: THREE.Bone,
  head: THREE.Bone,
  arms: ArmsBySide | null,
  legs: { readonly L: LimbBones; readonly R: LimbBones },
): RestMetrics {
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  hips.getWorldPosition(a);
  chest.getWorldPosition(b);
  head.getWorldPosition(c);
  const pelvisToChest = Math.max(0.28, a.distanceTo(b));
  const chestToHead = Math.max(0.16, b.distanceTo(c));

  const hl = legs.L.upper.getWorldPosition(new THREE.Vector3());
  const hr = legs.R.upper.getWorldPosition(new THREE.Vector3());
  const kl = legs.L.lower.getWorldPosition(new THREE.Vector3());
  const fl = legs.L.end.getWorldPosition(new THREE.Vector3());
  const hipHalf = Math.max(0.08, hl.distanceTo(hr) * 0.5);
  const hipDrop = Math.max(0.02, a.y - (hl.y + hr.y) * 0.5);
  const thigh = Math.max(0.32, hl.distanceTo(kl));
  const shin = Math.max(0.32, kl.distanceTo(fl));

  let shoulderHalf = 0.17, shoulderDrop = 0.03, upperArm = 0.28, forearm = 0.26;
  if (arms) {
    const sl = arms.L.upper.getWorldPosition(new THREE.Vector3());
    const sr = arms.R.upper.getWorldPosition(new THREE.Vector3());
    const el = arms.L.lower.getWorldPosition(new THREE.Vector3());
    const hnd = arms.L.end.getWorldPosition(new THREE.Vector3());
    shoulderHalf = Math.max(0.12, sl.distanceTo(sr) * 0.5);
    shoulderDrop = clamp(b.y - (sl.y + sr.y) * 0.5, -0.08, 0.1);
    upperArm = Math.max(0.22, sl.distanceTo(el));
    forearm = Math.max(0.2, el.distanceTo(hnd));
  }
  return { pelvisToChest, chestToHead, shoulderHalf, shoulderDrop, hipHalf, hipDrop, upperArm, forearm, thigh, shin };
}

export function probeRagdollGround(ground: GroundProbe | null, x: number, refY: number, z: number, fallback: number): number {
  if (!ground) return fallback;
  const h = ground(x, refY + RAGDOLL.floorProbeLift, z);
  if (h === null || h > refY + RAGDOLL.maxFloorStep) return fallback;
  return h;
}

const coneParentQ = new THREE.Quaternion();
const coneChildQ = new THREE.Quaternion();
const conePAxis = new THREE.Vector3();
const coneCAxis = new THREE.Vector3();
const coneCross = new THREE.Vector3();
const conePSide = new THREE.Vector3();
const coneCSide = new THREE.Vector3();
const coneTwistCross = new THREE.Vector3();
const localLeft = new THREE.Vector3(1, 0, 0);
const swing = new THREE.Quaternion();
const relativeSpin = new THREE.Vector3();
const angularChange = new THREE.Vector3();
const parentInertia = new RAPIER.SdpMatrix3(new Float32Array(6));
const childInertia = new RAPIER.SdpMatrix3(new Float32Array(6));
const jointInertia = new THREE.Matrix3();

export function enforceSphericalCone(
  parent: RapierRigidBody,
  child: RapierRigidBody,
  parentAxisLocal: THREE.Vector3,
  childAxisLocal: THREE.Vector3,
  maxCone: number,
  maxTwist: number,
  stiffness: number,
  damping: number,
  subDt: number,
): void {
  const pr = parent.rotation();
  const cr = child.rotation();
  coneParentQ.set(pr.x, pr.y, pr.z, pr.w);
  coneChildQ.set(cr.x, cr.y, cr.z, cr.w);

  conePAxis.copy(parentAxisLocal).applyQuaternion(coneParentQ).normalize();
  coneCAxis.copy(childAxisLocal).applyQuaternion(coneChildQ).normalize();
  const pav = parent.angvel();
  const cav = child.angvel();
  relativeSpin.set(cav.x - pav.x, cav.y - pav.y, cav.z - pav.z);
  angularChange.copy(relativeSpin).multiplyScalar(-Math.min(1, damping * subDt));

  const angle = Math.acos(clamp(conePAxis.dot(coneCAxis), -1, 1));
  coneCross.crossVectors(coneCAxis, conePAxis);
  if (coneCross.lengthSq() > 1e-8) {
    coneCross.normalize();
    stopAtLimit(coneCross, angle - maxCone, stiffness, subDt);
  }

  swing.setFromUnitVectors(conePAxis, coneCAxis);
  conePSide.copy(localLeft).applyQuaternion(coneParentQ).applyQuaternion(swing);
  conePSide.addScaledVector(coneCAxis, -conePSide.dot(coneCAxis)).normalize();
  coneCSide.copy(localLeft).applyQuaternion(coneChildQ);
  coneTwistCross.crossVectors(coneCSide, conePSide);
  const twist = Math.atan2(coneTwistCross.dot(coneCAxis), clamp(conePSide.dot(coneCSide), -1, 1));
  if (twist < 0) coneCAxis.negate();
  stopAtLimit(coneCAxis, Math.abs(twist) - maxTwist, stiffness, subDt);
  if (angularChange.lengthSq() < 1e-9) return;

  const a = parent.effectiveWorldInvInertia(parentInertia);
  const b = child.effectiveWorldInvInertia(childInertia);
  jointInertia.set(
    a.m11 + b.m11, a.m12 + b.m12, a.m13 + b.m13,
    a.m12 + b.m12, a.m22 + b.m22, a.m23 + b.m23,
    a.m13 + b.m13, a.m23 + b.m23, a.m33 + b.m33,
  ).invert();
  const impulse = angularChange.applyMatrix3(jointInertia).clampLength(0, child.mass() * RAGDOLL.maxAngularImpulse);
  child.applyTorqueImpulse(impulse, true);
  parent.applyTorqueImpulse(impulse.negate(), true);
}

function stopAtLimit(axis: THREE.Vector3, excess: number, stiffness: number, dt: number) {
  const target = excess < 0 ? excess / dt : Math.min(RAGDOLL.limitReturnRate, excess * stiffness);
  const predicted = relativeSpin.dot(axis) + angularChange.dot(axis);
  if (predicted < target) angularChange.addScaledVector(axis, target - predicted);
}

export function spawnRapierRagdoll(
  rest: RestMetrics,
  p: PlayerState,
  rd: RagdollState,
  ground: GroundProbe | null,
  physics: Physics | null,
  onPreStep: (subDt: number, substepIndex: number) => void,
  seated: SeatedStart | null = null,
): RapierRagdollBodies {
  const useShared = Boolean(physics && !physics.disposed);
  const R: Rapier = useShared && physics ? physics.RAPIER : RAPIER;
  const world = useShared && physics ? physics.world : new R.World({ x: 0, y: -9.81, z: 0 });
  if (!useShared) world.integrationParameters.dt = RAGDOLL.substep;

  const yaw = p.yaw;
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  const lx = Math.cos(yaw), lz = -Math.sin(yaw);
  const speed = Math.hypot(p.vx, p.vz);
  const baseFloor = clearingWindshield(rd) ? p.y : probeRagdollGround(ground, p.x, p.y, p.z, p.y);
  const settledInit = !seated && p.grounded && rd.elapsed > 0.25 && speed < 1.5;

  const asym = rd.spin >= 0 ? 1 : -1;
  const upAxis = new THREE.Vector3();
  const sideAxis = new THREE.Vector3();
  const fwdAxis = new THREE.Vector3();
  if (settledInit) {
    const dirSign = rd.pitch >= 0 ? 1 : -1;
    upAxis.set(fx * dirSign, 0.06, fz * dirSign).normalize();
    sideAxis.set(lx * Math.cos(rd.roll), Math.sin(rd.roll) * 0.22, lz * Math.cos(rd.roll));
    sideAxis.addScaledVector(upAxis, -sideAxis.dot(upAxis)).normalize();
    fwdAxis.crossVectors(sideAxis, upAxis).normalize();
  } else if (rd.ejected) {
    const hDirX = speed > 0.5 ? p.vx / speed : fx;
    const hDirZ = speed > 0.5 ? p.vz / speed : fz;
    upAxis.set(hDirX * 0.68, 0.72, hDirZ * 0.68).normalize();
    sideAxis.set(lx, asym * 0.18, lz);
    sideAxis.addScaledVector(upAxis, -sideAxis.dot(upAxis)).normalize();
    fwdAxis.crossVectors(sideAxis, upAxis).normalize();
  } else {
    upAxis.set(0, 1, 0);
    sideAxis.set(lx, 0, lz).normalize();
    fwdAxis.crossVectors(sideAxis, upAxis).normalize();
  }
  const qTorso = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(sideAxis, upAxis, fwdAxis));

  const py = settledInit
    ? Math.max(p.y + RAGDOLL.pelvisRadius + 0.01, baseFloor + RAGDOLL.pelvisRadius + 0.01)
    : rd.ejected
      ? Math.max(p.y + 0.22, baseFloor + 0.26)
      : Math.max(p.y + 0.88, baseFloor + 0.88);
  const p0 = seated ? new THREE.Vector3(seated.x, seated.y, seated.z) : new THREE.Vector3(p.x, py, p.z);

  const impactSweep = !seated && !settledInit && !rd.ejected && speed > 2;
  const hDirX = speed > 0.5 ? p.vx / speed : fx;
  const hDirZ = speed > 0.5 ? p.vz / speed : fz;
  const sweepAxisX = hDirZ;
  const sweepAxisZ = -hDirX;
  const tumblePitch = seated ? clamp(speed * RAGDOLL.seatedTumbleRate, RAGDOLL.seatedTumbleMin, RAGDOLL.seatedTumbleMax) : settledInit ? 0 : rd.ejected ? clamp(speed * 0.22, 2.0, 4.2) : -clamp(speed * 0.26, 2.2, 4.2);
  const spinYaw = settledInit ? 0 : rd.ejected
    ? asym * clamp(speed * RAGDOLL.crashYawRate, RAGDOLL.crashYawMin, RAGDOLL.crashYawMax)
    : clamp(rd.spin * 0.45, -3.2, 3.2);
  const rollSpin = settledInit ? 0 : asym * clamp(speed * 0.12, 0.8, 2.2);
  const initWx = (impactSweep ? sweepAxisX : sideAxis.x) * tumblePitch + upAxis.x * spinYaw + fwdAxis.x * rollSpin;
  const initWy = (impactSweep ? 0 : sideAxis.y) * tumblePitch + upAxis.y * spinYaw + fwdAxis.y * rollSpin;
  const initWz = (impactSweep ? sweepAxisZ : sideAxis.z) * tumblePitch + upAxis.z * spinYaw + fwdAxis.z * rollSpin;
  const travel = rd.ejected ? ragdollTravel(p, Math.max(DT, rd.elapsed)) : p;
  const v0x = settledInit ? 0 : travel.vx;
  const v0y = settledInit ? 0 : p.vy;
  const v0z = settledInit ? 0 : travel.vz;

  const makeBody = (
    pos: THREE.Vector3,
    rot: THREE.Quaternion,
    mass: number,
    colDesc: ReturnType<Rapier['ColliderDesc']['capsule']>,
  ): RapierRigidBody => {
    const rx = pos.x - p0.x;
    const ry = pos.y - p0.y;
    const rz = pos.z - p0.z;
    const bodyVx = v0x + (initWy * rz - initWz * ry);
    const bodyVy = v0y + (initWz * rx - initWx * rz);
    const bodyVz = v0z + (initWx * ry - initWy * rx);
    const rbDesc = R.RigidBodyDesc.dynamic()
      .setTranslation(pos.x, pos.y, pos.z)
      .setRotation({ x: rot.x, y: rot.y, z: rot.z, w: rot.w })
      .setLinvel(bodyVx, bodyVy, bodyVz)
      .setAngvel({ x: initWx, y: initWy, z: initWz })
      .setGravityScale(RAGDOLL.gravityScale)
      .setLinearDamping(settledInit ? RAGDOLL.linearDampingGround : RAGDOLL.linearDampingAir)
      .setAngularDamping(settledInit ? RAGDOLL.angularDampingGround : RAGDOLL.angularDampingAir)
      .setCcdEnabled(true)
      .setAdditionalSolverIterations(RAGDOLL.solverIterations);
    const body = world.createRigidBody(rbDesc);
    world.createCollider(
      colDesc
        .setMass(mass)
        .setFriction(RAGDOLL.friction)
        .setRestitution(rd.ejected ? RAGDOLL.crashRestitution : RAGDOLL.restitution)
        .setRestitutionCombineRule(rd.ejected ? R.CoefficientCombineRule.Max : R.CoefficientCombineRule.Average)
        .setCollisionGroups(rd.ejected ? COLLISION_MASKS.RAGDOLL | PHYSICS_GROUPS.RAGDOLL : COLLISION_MASKS.RAGDOLL),
      body,
    );
    if (useShared && physics) physics.registerDynamicBody(body);
    return body;
  };

  const pelvis = makeBody(p0, qTorso, 18, R.ColliderDesc.cuboid(rest.hipHalf + 0.05, 0.095, 0.115));
  const cPos = p0.clone().addScaledVector(upAxis, rest.pelvisToChest);
  const chestBody = makeBody(cPos, qTorso, 22, R.ColliderDesc.capsule(Math.max(0.04, rest.pelvisToChest * 0.32), RAGDOLL.chestRadius));
  const hPos = cPos.clone().addScaledVector(upAxis, rest.chestToHead);
  const headBody = makeBody(hPos, qTorso, 5.2, R.ColliderDesc.ball(RAGDOLL.headRadius));

  const buildLimb = (
    parentBody: RapierRigidBody,
    parentAnchorLocal: { x: number; y: number; z: number },
    upperLen: number,
    lowerLen: number,
    upperRad: number,
    lowerRad: number,
    upperMass: number,
    lowerMass: number,
    upperFlex: number,
    lowerFlex: number,
    hingeAxisLocal: { x: number; y: number; z: number },
    minLimit: number,
    maxLimit: number,
    motorDamp: number,
    sideSign: number,
    isArm: boolean,
  ) => {
    const parentPos = parentBody.translation();
    const parentRot = parentBody.rotation();
    const qP = new THREE.Quaternion(parentRot.x, parentRot.y, parentRot.z, parentRot.w);
    const anchorWorld = new THREE.Vector3(parentAnchorLocal.x, parentAnchorLocal.y, parentAnchorLocal.z)
      .applyQuaternion(qP)
      .add(new THREE.Vector3(parentPos.x, parentPos.y, parentPos.z));

    const splay = isArm ? sideSign * 0.52 : sideSign * 0.2;
    const qUpper = qP.clone().multiply(
      new THREE.Quaternion().setFromEuler(new THREE.Euler(upperFlex, 0, splay, 'XYZ')),
    );
    const upperDownWorld = new THREE.Vector3(0, -1, 0).applyQuaternion(qUpper);
    const upperCom = anchorWorld.clone().addScaledVector(upperDownWorld, upperLen * 0.5);
    const jointMidWorld = anchorWorld.clone().addScaledVector(upperDownWorld, upperLen);
    const upper = makeBody(upperCom, qUpper, upperMass, R.ColliderDesc.capsule(Math.max(0.03, upperLen * 0.5 - upperRad), upperRad));

    const hingeVec = new THREE.Vector3(hingeAxisLocal.x, hingeAxisLocal.y, hingeAxisLocal.z).normalize();
    const qLower = qUpper.clone().multiply(new THREE.Quaternion().setFromAxisAngle(hingeVec, lowerFlex));
    const lowerDownWorld = new THREE.Vector3(0, -1, 0).applyQuaternion(qLower);
    const lowerCom = jointMidWorld.clone().addScaledVector(lowerDownWorld, lowerLen * 0.5);
    const lower = makeBody(lowerCom, qLower, lowerMass, R.ColliderDesc.capsule(Math.max(0.03, lowerLen * 0.5 - lowerRad), lowerRad));

    const topJoint = world.createImpulseJoint(R.JointData.spherical(parentAnchorLocal, { x: 0, y: upperLen * 0.5, z: 0 }), parentBody, upper, true);
    topJoint.setContactsEnabled(false);

    const revData = R.JointData.revolute(
      { x: 0, y: -upperLen * 0.5, z: 0 },
      { x: 0, y: lowerLen * 0.5, z: 0 },
      { x: hingeVec.x, y: hingeVec.y, z: hingeVec.z },
    );
    const midJoint = world.createImpulseJoint(revData, upper, lower, true) as RevoluteImpulseJoint;
    midJoint.setLimits(minLimit, maxLimit);
    midJoint.setContactsEnabled(false);
    midJoint.configureMotorVelocity(0, motorDamp);

    return { upper, lower, topJoint, midJoint };
  };

  const spineJoint = world.createImpulseJoint(
    R.JointData.spherical({ x: 0, y: rest.pelvisToChest * 0.45, z: 0 }, { x: 0, y: -rest.pelvisToChest * 0.55, z: 0 }),
    pelvis, chestBody, true,
  );
  spineJoint.setContactsEnabled(false);
  const neckJoint = world.createImpulseJoint(
    R.JointData.spherical({ x: 0, y: rest.chestToHead * 0.45, z: 0 }, { x: 0, y: -rest.chestToHead * 0.55, z: 0 }),
    chestBody, headBody, true,
  );
  neckJoint.setContactsEnabled(false);

  const armUpperFlexL = seated ? RAGDOLL.seatedArmFlex : rd.ejected ? (asym > 0 ? -1.15 : -0.18) : (asym > 0 ? -0.58 : -0.12);
  const armUpperFlexR = seated ? RAGDOLL.seatedArmFlex : rd.ejected ? (asym > 0 ? -0.18 : -1.15) : (asym > 0 ? -0.12 : -0.58);
  const armLowerFlexL = seated ? RAGDOLL.seatedElbowFlex : rd.ejected ? (asym > 0 ? 0.85 : 0.38) : 0.45;
  const armLowerFlexR = seated ? RAGDOLL.seatedElbowFlex : rd.ejected ? (asym > 0 ? 0.38 : 0.85) : 0.65;
  const legUpperFlexL = seated ? RAGDOLL.seatedThighFlex : rd.ejected ? RAGDOLL.crashThigh[asym > 0 ? 0 : 1] : (asym > 0 ? -0.35 : 0.06);
  const legUpperFlexR = seated ? RAGDOLL.seatedThighFlex : rd.ejected ? RAGDOLL.crashThigh[asym > 0 ? 1 : 0] : (asym > 0 ? 0.06 : -0.35);
  const legLowerFlexL = seated ? RAGDOLL.seatedKneeFlex : rd.ejected ? RAGDOLL.crashKnee[asym > 0 ? 0 : 1] : 0.48;
  const legLowerFlexR = seated ? RAGDOLL.seatedKneeFlex : rd.ejected ? RAGDOLL.crashKnee[asym > 0 ? 1 : 0] : 0.26;

  const armL = buildLimb(
    chestBody, { x: rest.shoulderHalf, y: -rest.shoulderDrop, z: 0 },
    rest.upperArm, rest.forearm, RAGDOLL.upperArmRadius, RAGDOLL.forearmRadius, 2.6, 1.8,
    armUpperFlexL, armLowerFlexL, { x: -0.92, y: 0, z: -0.39 },
    RAGDOLL.minElbowFlex, RAGDOLL.maxElbowFlex, RAGDOLL.elbowMotorDamping, 1, true,
  );
  const armR = buildLimb(
    chestBody, { x: -rest.shoulderHalf, y: -rest.shoulderDrop, z: 0 },
    rest.upperArm, rest.forearm, RAGDOLL.upperArmRadius, RAGDOLL.forearmRadius, 2.6, 1.8,
    armUpperFlexR, armLowerFlexR, { x: -0.92, y: 0, z: 0.39 },
    RAGDOLL.minElbowFlex, RAGDOLL.maxElbowFlex, RAGDOLL.elbowMotorDamping, -1, true,
  );
  const legL = buildLimb(
    pelvis, { x: rest.hipHalf, y: -rest.hipDrop, z: 0 },
    rest.thigh, rest.shin, RAGDOLL.thighRadius, RAGDOLL.shinRadius, 9.0, 4.5,
    legUpperFlexL, legLowerFlexL, { x: 1, y: 0, z: 0 },
    RAGDOLL.minKneeFlex, RAGDOLL.maxKneeFlex, RAGDOLL.kneeMotorDamping, 1, false,
  );
  const legR = buildLimb(
    pelvis, { x: -rest.hipHalf, y: -rest.hipDrop, z: 0 },
    rest.thigh, rest.shin, RAGDOLL.thighRadius, RAGDOLL.shinRadius, 9.0, 4.5,
    legUpperFlexR, legLowerFlexR, { x: 1, y: 0, z: 0 },
    RAGDOLL.minKneeFlex, RAGDOLL.maxKneeFlex, RAGDOLL.kneeMotorDamping, -1, false,
  );

  if (impactSweep) {
    chestBody.setLinvel({ x: v0x * 0.55, y: v0y * 0.62, z: v0z * 0.55 }, true);
    headBody.setLinvel({ x: v0x * 0.42, y: v0y * 0.48, z: v0z * 0.42 }, true);
    armL.upper.setLinvel({ x: v0x * 0.5 + sideAxis.x * 1.8, y: v0y * 0.65 + 1.0, z: v0z * 0.5 + sideAxis.z * 1.8 }, true);
    armR.upper.setLinvel({ x: v0x * 0.5 - sideAxis.x * 1.8, y: v0y * 0.65 + 0.4, z: v0z * 0.5 - sideAxis.z * 1.8 }, true);
    legL.upper.setLinvel({ x: v0x * 1.24, y: v0y + 1.5, z: v0z * 1.24 }, true);
    legR.upper.setLinvel({ x: v0x * 1.18, y: v0y + 0.9, z: v0z * 1.18 }, true);
    legL.lower.setLinvel({ x: v0x * 1.32, y: v0y + 2.0, z: v0z * 1.32 }, true);
    legR.lower.setLinvel({ x: v0x * 1.24, y: v0y + 1.3, z: v0z * 1.24 }, true);
  }

  let floorCollider: RapierCollider | null = null;
  const wallColliders: RapierCollider[] = [];
  if (!useShared) {
    floorCollider = world.createCollider(
      R.ColliderDesc.cuboid(250, 0.5, 250)
        .setTranslation(p.x, baseFloor - 0.5, p.z)
        .setFriction(RAGDOLL.friction)
        .setRestitution(RAGDOLL.restitution)
        .setCollisionGroups(COLLISION_MASKS.WORLD),
    );
    for (let i = 0; i < 4; i++) {
      const wc = world.createCollider(
        R.ColliderDesc.cuboid(25, 3, 0.5)
          .setTranslation(0, -100, 0)
          .setFriction(RAGDOLL.friction)
          .setRestitution(RAGDOLL.restitution)
          .setCollisionGroups(COLLISION_MASKS.WORLD),
      );
      wc.setEnabled(false);
      wallColliders.push(wc);
    }
  }

  return {
    world,
    ownedWorld: !useShared,
    physics: useShared ? physics : null,
    pelvis,
    chest: chestBody,
    head: headBody,
    upperArmL: armL.upper,
    upperArmR: armR.upper,
    forearmL: armL.lower,
    forearmR: armR.lower,
    thighL: legL.upper,
    thighR: legR.upper,
    shinL: legL.lower,
    shinR: legR.lower,
    all: [
      pelvis, chestBody, headBody,
      armL.upper, armR.upper, armL.lower, armR.lower,
      legL.upper, legR.upper, legL.lower, legR.lower,
    ],
    joints: [
      spineJoint, neckJoint,
      armL.topJoint, armL.midJoint, armR.topJoint, armR.midJoint,
      legL.topJoint, legL.midJoint, legR.topJoint, legR.midJoint,
    ],
    floorCollider,
    wallColliders,
    unregisterHook: useShared && physics ? physics.addPreStepHook(onPreStep) : null,
  };
}
