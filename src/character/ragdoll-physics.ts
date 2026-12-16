import * as THREE from 'three';
import { clamp } from '../../sim/math.ts';
import type { PlayerState, RagdollState } from '../../sim/player.ts';
import { legOf, type GroundProbe } from './foot-plant.ts';
import { parentWorldQuaternionInverse, twoBoneIK, type ArmsBySide, type LimbBones } from './ik.ts';

export interface ObstaclePushResult {
  readonly x: number;
  readonly z: number;
  readonly nx: number;
  readonly nz: number;
}

export type ObstacleProbe = (x: number, y: number, z: number, radius: number, ignoreVehicleId?: number) => ObstaclePushResult | null;

const PHYS = {
  substep: 1 / 180,
  maxSubsteps: 10,
  iterations: 10,
  gravity: 21,
  airDrag: 0.42,
  groundBounce: 0.2,
  groundBounceMinV: 1.8,
  groundFriction: 0.68,
  wallBounce: 0.22,
  wallFriction: 0.56,
  spinDragAir: 0.55,
  spinDragGround: 5.8,
  pelvisFollow: 34,
  pelvisFollowGround: 46,
  maxPelvisDrift: 0.34,
  impactDetectDelta: 2.5,
  braceDuration: 0.32,
  braceForce: 7.2,
  muscleToneAir: 3.4,
  muscleToneGround: 1.2,
  limbRelDampAir: 5.5,
  limbRelDampGround: 11.0,
  minKneeFlex: 0.08,
  maxKneeFlex: 2.22,
  minElbowFlex: 0.08,
  maxElbowFlex: 2.38,
  minKneeSep: 0.17,
  minFootSep: 0.14,
  minChestElbowSep: 0.2,
  minChestHandSep: 0.22,
  minHeadHandSep: 0.18,
  minPelvisHandSep: 0.2,
  maxSpineBend: 0.44,
  maxNeckBend: 0.46,
  minTorsoSpanRatio: 0.88,
  floorProbeLift: 0.55,
  maxFloorStep: 0.72,
} as const;

interface Node {
  readonly pos: THREE.Vector3;
  readonly prev: THREE.Vector3;
  readonly radius: number;
  readonly invMass: number;
  contact: boolean;
}

interface RestMetrics {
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

function makeNode(radius: number, mass: number): Node {
  return { pos: new THREE.Vector3(), prev: new THREE.Vector3(), radius, invMass: 1 / mass, contact: false };
}

function measureRest(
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

export interface ArticulatedRagdoll {
  step(
    root: THREE.Object3D,
    p: PlayerState,
    rd: RagdollState,
    weight: number,
    ground: GroundProbe | null,
    obstacle: ObstacleProbe | null,
    dt: number,
  ): void;
  reset(): void;
}

export function createRagdollPhysics(model: THREE.Object3D, arms: ArmsBySide | null): ArticulatedRagdoll {
  const hips = model.getObjectByName('DEF-hips');
  const spine1 = model.getObjectByName('DEF-spine.001') ?? model.getObjectByName('DEF-spine001');
  const spine2 = model.getObjectByName('DEF-spine.002') ?? model.getObjectByName('DEF-spine002');
  const chest = model.getObjectByName('DEF-spine.003') ?? model.getObjectByName('DEF-spine003');
  const neck = model.getObjectByName('DEF-neck');
  const head = model.getObjectByName('DEF-head');
  const legs = { L: legOf(model, 'L'), R: legOf(model, 'R') };

  const hipsBone = hips instanceof THREE.Bone ? hips : null;
  const chestBone = chest instanceof THREE.Bone ? chest : null;
  const headBone = head instanceof THREE.Bone ? head : null;
  const neckBone = neck instanceof THREE.Bone ? neck : null;
  const spines = [spine1, spine2, chest].filter((b): b is THREE.Bone => b instanceof THREE.Bone);
  const toes = {
    L: model.getObjectByName('DEF-toe.L') ?? model.getObjectByName('DEF-toeL'),
    R: model.getObjectByName('DEF-toe.R') ?? model.getObjectByName('DEF-toeR'),
  };

  model.updateMatrixWorld(true);
  const rootRestInv = new THREE.Quaternion();
  if (model.parent) model.parent.getWorldQuaternion(rootRestInv).invert();
  const hipsRestQ = hipsBone ? hipsBone.getWorldQuaternion(new THREE.Quaternion()).premultiply(rootRestInv) : new THREE.Quaternion();
  const neckRestQ = neckBone ? neckBone.getWorldQuaternion(new THREE.Quaternion()).premultiply(rootRestInv) : new THREE.Quaternion();
  const headRestQ = headBone ? headBone.getWorldQuaternion(new THREE.Quaternion()).premultiply(rootRestInv) : new THREE.Quaternion();

  const rest: RestMetrics = hipsBone && chestBone && headBone
    ? measureRest(hipsBone, chestBone, headBone, arms, legs)
    : { pelvisToChest: 0.42, chestToHead: 0.24, shoulderHalf: 0.17, shoulderDrop: 0.02, hipHalf: 0.1, hipDrop: 0.05, upperArm: 0.28, forearm: 0.26, thigh: 0.42, shin: 0.41 };

  const pelvis = makeNode(0.145, 22);
  const chestN = makeNode(0.155, 20);
  const headN = makeNode(0.115, 5);
  const elbowL = makeNode(0.068, 2.5);
  const elbowR = makeNode(0.068, 2.5);
  const handL = makeNode(0.058, 1.5);
  const handR = makeNode(0.058, 1.5);
  const kneeL = makeNode(0.088, 6.5);
  const kneeR = makeNode(0.088, 6.5);
  const footL = makeNode(0.095, 3.0);
  const footR = makeNode(0.095, 3.0);
  const nodes: readonly Node[] = [pelvis, chestN, headN, elbowL, elbowR, handL, handR, kneeL, kneeR, footL, footR];

  const chestSide = new THREE.Vector3(1, 0, 0);
  const pelvisSide = new THREE.Vector3(1, 0, 0);
  let torsoSpin = 0;
  let activeRd: RagdollState | null = null;
  let lastVx = 0, lastVy = 0, lastVz = 0;

  const upAxis = new THREE.Vector3();
  const fwdAxis = new THREE.Vector3();
  const sideAxis = new THREE.Vector3();
  const shoulderL = new THREE.Vector3(), shoulderR = new THREE.Vector3();
  const hipL = new THREE.Vector3(), hipR = new THREE.Vector3();
  const delta = new THREE.Vector3(), tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
  const tmp3 = new THREE.Vector3(), tmp4 = new THREE.Vector3(), poleScratch = new THREE.Vector3();
  const mat = new THREE.Matrix4();
  const qTarget = new THREE.Quaternion(), qCurr = new THREE.Quaternion(), qInv = new THREE.Quaternion();
  const qSpin = new THREE.Quaternion();
  const vHeadDir = new THREE.Vector3(), vBendAxis = new THREE.Vector3();

  function computeTorsoFrame(): void {
    upAxis.copy(chestN.pos).sub(pelvis.pos);
    const len = upAxis.length();
    if (len > 1e-4) upAxis.multiplyScalar(1 / len);
    else upAxis.set(0, 1, 0);
    sideAxis.copy(chestSide).addScaledVector(upAxis, -chestSide.dot(upAxis));
    if (sideAxis.lengthSq() < 1e-4) {
      sideAxis.set(0, 1, 0).cross(upAxis);
      if (sideAxis.lengthSq() < 1e-4) sideAxis.set(1, 0, 0).cross(upAxis);
    }
    sideAxis.normalize();
    chestSide.copy(sideAxis);
    fwdAxis.crossVectors(sideAxis, upAxis).normalize();
    pelvisSide.copy(sideAxis);
  }

  function updateAnchors(): void {
    shoulderL.copy(chestN.pos).addScaledVector(sideAxis, rest.shoulderHalf).addScaledVector(upAxis, -rest.shoulderDrop);
    shoulderR.copy(chestN.pos).addScaledVector(sideAxis, -rest.shoulderHalf).addScaledVector(upAxis, -rest.shoulderDrop);
    hipL.copy(pelvis.pos).addScaledVector(pelvisSide, rest.hipHalf).addScaledVector(upAxis, -rest.hipDrop);
    hipR.copy(pelvis.pos).addScaledVector(pelvisSide, -rest.hipHalf).addScaledVector(upAxis, -rest.hipDrop);
  }

  function solveLink(a: Node, b: Node, targetLen: number, stiffness = 1): void {
    delta.copy(b.pos).sub(a.pos);
    const d = delta.length();
    if (d < 1e-6) return;
    const w = a.invMass + b.invMass;
    if (w < 1e-8) return;
    const corr = ((d - targetLen) / d) * stiffness / w;
    a.pos.addScaledVector(delta, corr * a.invMass);
    b.pos.addScaledVector(delta, -corr * b.invMass);
  }

  function solveAnchorLink(anchor: THREE.Vector3, b: Node, targetLen: number, stiffness = 1): void {
    delta.copy(b.pos).sub(anchor);
    const d = delta.length();
    if (d < 1e-6) return;
    const corr = (d - targetLen) * stiffness / d;
    b.pos.addScaledVector(delta, -corr);
  }

  function separate(a: Node, b: Node, minDist: number): void {
    delta.copy(b.pos).sub(a.pos);
    const d = delta.length();
    if (d >= minDist || d < 1e-5) return;
    const w = a.invMass + b.invMass;
    if (w < 1e-8) return;
    const push = (minDist - d) / (d * w);
    a.pos.addScaledVector(delta, -push * a.invMass);
    b.pos.addScaledVector(delta, push * b.invMass);
  }

  function clampCone(origin: THREE.Vector3, child: Node, axis: THREE.Vector3, minCos: number): void {
    delta.copy(child.pos).sub(origin);
    const len = delta.length();
    if (len < 1e-5) return;
    const dirDot = delta.dot(axis) / len;
    if (dirDot >= minCos) return;
    tmp.copy(delta).addScaledVector(axis, -delta.dot(axis));
    const perpLen = tmp.length();
    const sinLim = Math.sqrt(Math.max(0, 1 - minCos * minCos));
    if (perpLen > 1e-5) {
      tmp.multiplyScalar(sinLim / perpLen);
      child.pos.copy(origin).addScaledVector(axis, minCos * len).addScaledVector(tmp, len);
    } else {
      child.pos.copy(origin).addScaledVector(axis, len);
    }
  }

  function kneeForwardAxis(hip: THREE.Vector3, kneePos: THREE.Vector3, out: THREE.Vector3): boolean {
    tmp.copy(kneePos).sub(hip);
    if (tmp.lengthSq() < 1e-6) return false;
    tmp.normalize();
    tmp3.copy(pelvisSide).addScaledVector(tmp, -pelvisSide.dot(tmp));
    if (tmp3.lengthSq() < 1e-5) {
      tmp3.copy(fwdAxis).cross(tmp);
      if (tmp3.lengthSq() < 1e-5) return false;
    }
    tmp3.normalize();
    out.crossVectors(tmp, tmp3);
    if (out.lengthSq() < 1e-5) return false;
    out.normalize();
    return true;
  }

  function elbowFlexAxis(shoulder: THREE.Vector3, elbowPos: THREE.Vector3, sideSign: number, out: THREE.Vector3): boolean {
    tmp.copy(elbowPos).sub(shoulder);
    if (tmp.lengthSq() < 1e-6) return false;
    tmp.normalize();
    tmp3.copy(fwdAxis).multiplyScalar(0.78).addScaledVector(sideAxis, -sideSign * 0.52).addScaledVector(upAxis, 0.28).normalize();
    out.copy(tmp3).addScaledVector(tmp, -tmp3.dot(tmp));
    if (out.lengthSq() < 1e-5) {
      out.crossVectors(tmp, sideAxis);
      if (out.lengthSq() < 1e-5) return false;
    }
    out.normalize();
    return true;
  }

  function solveKneeHinge(hip: THREE.Vector3, knee: Node, foot: Node): void {
    if (!kneeForwardAxis(hip, knee.pos, delta)) return;
    tmp2.copy(foot.pos).sub(knee.pos);
    const shinLen = tmp2.length();
    if (shinLen < 1e-5) return;
    const along = tmp2.dot(tmp);
    const back = -tmp2.dot(delta);
    const lat = clamp(tmp2.dot(tmp3) * 0.06, -shinLen * 0.05, shinLen * 0.05);
    const flexAngle = clamp(Math.atan2(back, along), PHYS.minKneeFlex, PHYS.maxKneeFlex);
    tmp4.copy(tmp).multiplyScalar(Math.cos(flexAngle) * shinLen)
      .addScaledVector(delta, -Math.sin(flexAngle) * shinLen)
      .addScaledVector(tmp3, lat);
    const targetLen = tmp4.length();
    if (targetLen > 1e-5) tmp4.multiplyScalar(shinLen / targetLen);
    tmp4.sub(tmp2);
    foot.pos.addScaledVector(tmp4, 0.8);
    knee.pos.addScaledVector(tmp4, -0.2);
  }

  function solveElbowHinge(shoulder: THREE.Vector3, elbow: Node, hand: Node, sideSign: number): void {
    if (!elbowFlexAxis(shoulder, elbow.pos, sideSign, delta)) return;
    tmp2.copy(hand.pos).sub(elbow.pos);
    const foreLen = tmp2.length();
    if (foreLen < 1e-5) return;
    tmp3.crossVectors(tmp, delta).normalize();
    const along = tmp2.dot(tmp);
    const bend = tmp2.dot(delta);
    const twist = clamp(tmp2.dot(tmp3) * 0.24, -foreLen * 0.22, foreLen * 0.22);
    const flexAngle = clamp(Math.atan2(bend, along), PHYS.minElbowFlex, PHYS.maxElbowFlex);
    tmp4.copy(tmp).multiplyScalar(Math.cos(flexAngle) * foreLen)
      .addScaledVector(delta, Math.sin(flexAngle) * foreLen)
      .addScaledVector(tmp3, twist);
    const targetLen = tmp4.length();
    if (targetLen > 1e-5) tmp4.multiplyScalar(foreLen / targetLen);
    tmp4.sub(tmp2);
    hand.pos.addScaledVector(tmp4, 0.78);
    elbow.pos.addScaledVector(tmp4, -0.22);
  }

  function groundAt(ground: GroundProbe | null, x: number, refY: number, z: number, fallback: number): number {
    if (!ground) return fallback;
    const h = ground(x, refY + PHYS.floorProbeLift, z);
    if (h === null) return fallback;
    if (h > refY + PHYS.maxFloorStep) return fallback;
    return h;
  }

  function initParticles(p: PlayerState, rd: RagdollState, ground: GroundProbe | null): void {
    const yaw = p.yaw;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const lx = Math.cos(yaw), lz = -Math.sin(yaw);
    const speed = Math.hypot(p.vx, p.vz);
    const hDirX = speed > 0.5 ? p.vx / speed : fx;
    const hDirZ = speed > 0.5 ? p.vz / speed : fz;
    const baseFloor = groundAt(ground, p.x, p.y, p.z, p.y);
    const settledInit = p.grounded && rd.elapsed > 0.25 && speed < 1.5;

    if (settledInit) {
      const dirSign = rd.pitch >= 0 ? 1 : -1;
      const py = Math.max(p.y + pelvis.radius, baseFloor + pelvis.radius);
      pelvis.pos.set(p.x, py, p.z);
      chestN.pos.set(p.x + fx * dirSign * rest.pelvisToChest, py + 0.02, p.z + fz * dirSign * rest.pelvisToChest);
      headN.pos.set(chestN.pos.x + fx * dirSign * rest.chestToHead, py + 0.01, chestN.pos.z + fz * dirSign * rest.chestToHead);
      chestSide.set(lx * Math.cos(rd.roll), Math.sin(rd.roll) * 0.35, lz * Math.cos(rd.roll)).normalize();
      computeTorsoFrame();
      updateAnchors();
      elbowL.pos.copy(shoulderL).addScaledVector(sideAxis, rest.upperArm * 0.72).addScaledVector(upAxis, rest.upperArm * 0.35);
      elbowR.pos.copy(shoulderR).addScaledVector(sideAxis, -rest.upperArm * 0.72).addScaledVector(upAxis, rest.upperArm * 0.2);
      handL.pos.copy(elbowL.pos).addScaledVector(sideAxis, rest.forearm * 0.55).addScaledVector(upAxis, rest.forearm * 0.55);
      handR.pos.copy(elbowR.pos).addScaledVector(sideAxis, -rest.forearm * 0.45).addScaledVector(upAxis, rest.forearm * 0.55);
      kneeL.pos.copy(hipL).addScaledVector(upAxis, -rest.thigh * 0.94).addScaledVector(sideAxis, 0.06);
      kneeR.pos.copy(hipR).addScaledVector(upAxis, -rest.thigh * 0.94).addScaledVector(sideAxis, -0.06);
      footL.pos.copy(kneeL.pos).addScaledVector(upAxis, -rest.shin * 0.95);
      footR.pos.copy(kneeR.pos).addScaledVector(upAxis, -rest.shin * 0.95);
      for (const n of nodes) {
        const fy = groundAt(ground, n.pos.x, py, n.pos.z, baseFloor) + n.radius;
        if (n.pos.y < fy) n.pos.y = fy;
        n.prev.copy(n.pos);
        n.contact = true;
      }
      torsoSpin = 0;
    } else if (rd.ejected) {
      const py = Math.max(p.y + 0.18, baseFloor + 0.22);
      pelvis.pos.set(p.x, py, p.z);
      chestN.pos.set(p.x + hDirX * rest.pelvisToChest * 0.72, py + rest.pelvisToChest * 0.68, p.z + hDirZ * rest.pelvisToChest * 0.72);
      headN.pos.set(chestN.pos.x + hDirX * rest.chestToHead * 0.65, chestN.pos.y + rest.chestToHead * 0.75, chestN.pos.z + hDirZ * rest.chestToHead * 0.65);
      chestSide.set(lx, 0.1, lz).normalize();
      computeTorsoFrame();
      updateAnchors();
      elbowL.pos.copy(shoulderL).addScaledVector(fwdAxis, rest.upperArm * 0.74).addScaledVector(sideAxis, rest.upperArm * 0.42);
      elbowR.pos.copy(shoulderR).addScaledVector(fwdAxis, rest.upperArm * 0.74).addScaledVector(sideAxis, -rest.upperArm * 0.36);
      handL.pos.copy(elbowL.pos).addScaledVector(fwdAxis, rest.forearm * 0.8).addScaledVector(upAxis, rest.forearm * 0.3);
      handR.pos.copy(elbowR.pos).addScaledVector(fwdAxis, rest.forearm * 0.8).addScaledVector(upAxis, rest.forearm * 0.22);
      kneeL.pos.copy(hipL).addScaledVector(fwdAxis, rest.thigh * 0.46).addScaledVector(upAxis, -rest.thigh * 0.78).addScaledVector(sideAxis, 0.12);
      kneeR.pos.copy(hipR).addScaledVector(fwdAxis, rest.thigh * 0.38).addScaledVector(upAxis, -rest.thigh * 0.82).addScaledVector(sideAxis, -0.12);
      footL.pos.copy(kneeL.pos).addScaledVector(upAxis, -rest.shin * 0.85).addScaledVector(fwdAxis, -rest.shin * 0.38).addScaledVector(sideAxis, 0.05);
      footR.pos.copy(kneeR.pos).addScaledVector(upAxis, -rest.shin * 0.88).addScaledVector(fwdAxis, -rest.shin * 0.34).addScaledVector(sideAxis, -0.05);

      const h = PHYS.substep;
      const tumble = clamp(speed * 0.11, 1.4, 3.2);
      const setVel = (n: Node, vx: number, vy: number, vz: number) => {
        n.prev.set(n.pos.x - vx * h, n.pos.y - vy * h, n.pos.z - vz * h);
        n.contact = false;
      };
      setVel(pelvis, p.vx, p.vy, p.vz);
      setVel(chestN, p.vx * 1.07 + lx * 0.35, p.vy + tumble * 0.38, p.vz * 1.07 + lz * 0.35);
      setVel(headN, p.vx * 1.1 + lx * 0.45, p.vy + tumble * 0.52, p.vz * 1.1 + lz * 0.45);
      setVel(elbowL, p.vx * 1.08 + lx * 0.85, p.vy + tumble * 0.32, p.vz * 1.08 + lz * 0.85);
      setVel(elbowR, p.vx * 1.04 - lx * 0.75, p.vy + tumble * 0.22, p.vz * 1.04 - lz * 0.75);
      setVel(handL, p.vx * 1.1 + lx * 1.05, p.vy + tumble * 0.42, p.vz * 1.1 + lz * 1.05);
      setVel(handR, p.vx * 1.06 - lx * 0.9, p.vy + tumble * 0.28, p.vz * 1.06 - lz * 0.9);
      setVel(kneeL, p.vx * 0.88 + lx * 0.25, p.vy + tumble * 0.78, p.vz * 0.88 + lz * 0.25);
      setVel(kneeR, p.vx * 0.85 - lx * 0.22, p.vy + tumble * 0.65, p.vz * 0.85 - lz * 0.22);
      setVel(footL, p.vx * 0.82 + lx * 0.32, p.vy + tumble * 1.05, p.vz * 0.82 + lz * 0.32);
      setVel(footR, p.vx * 0.8 - lx * 0.28, p.vy + tumble * 0.92, p.vz * 0.8 - lz * 0.28);
      torsoSpin = clamp(speed * 0.085, 0.8, 2.0);
    } else {
      const py = Math.max(p.y + 0.85, baseFloor + 0.55);
      pelvis.pos.set(p.x, py, p.z);
      chestN.pos.set(p.x - hDirX * 0.08, py + rest.pelvisToChest, p.z - hDirZ * 0.08);
      headN.pos.set(chestN.pos.x - hDirX * 0.05, chestN.pos.y + rest.chestToHead, chestN.pos.z - hDirZ * 0.05);
      chestSide.set(lx, 0, lz).normalize();
      computeTorsoFrame();
      updateAnchors();
      elbowL.pos.copy(shoulderL).addScaledVector(sideAxis, rest.upperArm * 0.45).addScaledVector(upAxis, -rest.upperArm * 0.75);
      elbowR.pos.copy(shoulderR).addScaledVector(sideAxis, -rest.upperArm * 0.45).addScaledVector(upAxis, -rest.upperArm * 0.75);
      handL.pos.copy(elbowL.pos).addScaledVector(fwdAxis, rest.forearm * 0.5).addScaledVector(upAxis, -rest.forearm * 0.75);
      handR.pos.copy(elbowR.pos).addScaledVector(fwdAxis, rest.forearm * 0.5).addScaledVector(upAxis, -rest.forearm * 0.75);
      kneeL.pos.copy(hipL).addScaledVector(upAxis, -rest.thigh * 0.95);
      kneeR.pos.copy(hipR).addScaledVector(upAxis, -rest.thigh * 0.95);
      footL.pos.copy(kneeL.pos).addScaledVector(upAxis, -rest.shin * 0.95);
      footR.pos.copy(kneeR.pos).addScaledVector(upAxis, -rest.shin * 0.95);
      const h = PHYS.substep;
      for (const n of nodes) {
        const mul = n === kneeL || n === kneeR || n === footL || n === footR ? 0.72 : n === headN ? 1.15 : 1;
        n.prev.set(n.pos.x - p.vx * mul * h, n.pos.y - p.vy * h, n.pos.z - p.vz * mul * h);
        n.contact = false;
      }
      torsoSpin = clamp(rd.spin * 0.35, -2.5, 2.5);
    }
    lastVx = p.vx;
    lastVy = p.vy;
    lastVz = p.vz;
  }

  function applyBoneWorld(bone: THREE.Bone, desiredWorld: THREE.Quaternion, weight: number): void {
    const local = parentWorldQuaternionInverse(bone, qInv).multiply(desiredWorld);
    if (weight >= 0.999) bone.quaternion.copy(local);
    else bone.quaternion.slerp(local, weight);
    bone.updateMatrixWorld(true);
  }

  function orientRestBone(bone: THREE.Bone, restWorldQ: THREE.Quaternion, from: THREE.Vector3, to: THREE.Vector3, sideRef: THREE.Vector3, weight: number): void {
    tmp.copy(to).sub(from);
    if (tmp.lengthSq() < 1e-6) return;
    tmp.normalize();
    tmp2.copy(sideRef).addScaledVector(tmp, -sideRef.dot(tmp));
    if (tmp2.lengthSq() < 1e-5) {
      tmp2.set(1, 0, 0).cross(tmp);
      if (tmp2.lengthSq() < 1e-5) tmp2.set(0, 0, 1).cross(tmp);
    }
    tmp2.normalize();
    delta.crossVectors(tmp2, tmp).normalize();
    mat.makeBasis(tmp2, tmp, delta);
    qTarget.setFromRotationMatrix(mat).multiply(restWorldQ);
    applyBoneWorld(bone, qTarget, weight);
  }

  return {
    reset() {
      activeRd = null;
    },
    step(root, p, rd, weight, ground, obstacle, dt) {
      if (!hipsBone || !chestBone || !headBone || weight <= 0.001) return;
      const first = activeRd !== rd;
      activeRd = rd;
      if (first) initParticles(p, rd, ground);

      const safeDt = clamp(dt, 0, 0.06);
      if (safeDt > 1e-5) {
        const substeps = Math.max(1, Math.min(PHYS.maxSubsteps, Math.ceil(safeDt / PHYS.substep)));
        const h = safeDt / substeps;

        if (!first && safeDt > 1e-4) {
          const dvx = p.vx - lastVx;
          const dvy = (p.vy - lastVy) + PHYS.gravity * safeDt;
          const dvz = p.vz - lastVz;
          const dvMag = Math.hypot(dvx, dvy, dvz);
          if (dvMag > PHYS.impactDetectDelta) {
            const nx = dvx / dvMag, ny = dvy / dvMag, nz = dvz / dvMag;
            for (const n of nodes) {
              const rel = (n.pos.x - pelvis.pos.x) * nx + (n.pos.y - pelvis.pos.y) * ny + (n.pos.z - pelvis.pos.z) * nz;
              const share = clamp(0.65 - rel * 0.45, 0.2, 1.1);
              n.prev.x -= dvx * share * h;
              n.prev.y -= dvy * share * h;
              n.prev.z -= dvz * share * h;
            }
            const sideHit = nx * chestSide.x + nz * chestSide.z;
            torsoSpin = clamp(torsoSpin + sideHit * dvMag * 0.28, -7.5, 7.5);
          }
        }
        lastVx = p.vx;
        lastVy = p.vy;
        lastVz = p.vz;

        const simFloor = groundAt(ground, p.x, p.y, p.z, p.y);
        const targetPelvisY = Math.max(p.y + pelvis.radius, simFloor + pelvis.radius);
        const bracing = rd.ejected && !p.grounded && rd.elapsed < PHYS.braceDuration;
        const ignoreVeh = rd.source;

        for (let s = 0; s < substeps; s++) {
          const airDamp = Math.exp(-PHYS.airDrag * h);
          const pvx = (pelvis.pos.x - pelvis.prev.x) * airDamp;
          const pvy = (pelvis.pos.y - pelvis.prev.y) * airDamp - PHYS.gravity * h * h;
          const pvz = (pelvis.pos.z - pelvis.prev.z) * airDamp;
          const relKeep = Math.exp(-(p.grounded ? PHYS.limbRelDampGround : PHYS.limbRelDampAir) * h);
          for (const n of nodes) {
            let vx = (n.pos.x - n.prev.x) * airDamp;
            let vy = (n.pos.y - n.prev.y) * airDamp - PHYS.gravity * h * h;
            let vz = (n.pos.z - n.prev.z) * airDamp;
            if (n !== pelvis && n !== chestN) {
              vx = pvx + (vx - pvx) * relKeep;
              vy = pvy + (vy - pvy) * relKeep;
              vz = pvz + (vz - pvz) * relKeep;
            }
            n.prev.copy(n.pos);
            n.pos.x += vx;
            n.pos.y += vy;
            n.pos.z += vz;
            n.contact = false;
          }

          computeTorsoFrame();
          updateAnchors();
          const toneK = (p.grounded ? PHYS.muscleToneGround : PHYS.muscleToneAir) * h * h;
          tmp.copy(hipL).addScaledVector(upAxis, -rest.thigh * 0.88).addScaledVector(fwdAxis, rest.thigh * 0.38).addScaledVector(pelvisSide, 0.05);
          kneeL.pos.addScaledVector(delta.copy(tmp).sub(kneeL.pos), toneK);
          tmp.copy(hipR).addScaledVector(upAxis, -rest.thigh * 0.88).addScaledVector(fwdAxis, rest.thigh * 0.32).addScaledVector(pelvisSide, -0.05);
          kneeR.pos.addScaledVector(delta.copy(tmp).sub(kneeR.pos), toneK);
          tmp.copy(kneeL.pos).addScaledVector(upAxis, -rest.shin * 0.86).addScaledVector(fwdAxis, -rest.shin * 0.42);
          footL.pos.addScaledVector(delta.copy(tmp).sub(footL.pos), toneK * 0.85);
          tmp.copy(kneeR.pos).addScaledVector(upAxis, -rest.shin * 0.88).addScaledVector(fwdAxis, -rest.shin * 0.36);
          footR.pos.addScaledVector(delta.copy(tmp).sub(footR.pos), toneK * 0.85);

          if (bracing) {
            const k = PHYS.braceForce * h * h;
            tmp.copy(headN.pos).addScaledVector(fwdAxis, 0.24).addScaledVector(sideAxis, 0.14);
            handL.pos.addScaledVector(delta.copy(tmp).sub(handL.pos), k);
            tmp.copy(headN.pos).addScaledVector(fwdAxis, 0.24).addScaledVector(sideAxis, -0.14);
            handR.pos.addScaledVector(delta.copy(tmp).sub(handR.pos), k);
          }

          const followK = 1 - Math.exp(-(p.grounded ? PHYS.pelvisFollowGround : PHYS.pelvisFollow) * h);
          const cx = (p.x - pelvis.pos.x) * followK;
          const cy = (targetPelvisY - pelvis.pos.y) * (followK * 0.72);
          const cz = (p.z - pelvis.pos.z) * followK;
          pelvis.pos.x += cx;
          pelvis.pos.y += cy;
          pelvis.pos.z += cz;
          pelvis.prev.x += cx * 0.85;
          pelvis.prev.y += cy * 0.85;
          pelvis.prev.z += cz * 0.85;

          delta.set(pelvis.pos.x - p.x, pelvis.pos.y - targetPelvisY, pelvis.pos.z - p.z);
          const drift = delta.length();
          if (drift > PHYS.maxPelvisDrift) {
            const pull = 1 - PHYS.maxPelvisDrift / drift;
            for (const n of nodes) {
              n.pos.addScaledVector(delta, -pull);
              n.prev.addScaledVector(delta, -pull);
            }
          }

          computeTorsoFrame();
          if (Math.abs(torsoSpin) > 1e-4) {
            qSpin.setFromAxisAngle(upAxis, torsoSpin * h);
            chestSide.applyQuaternion(qSpin).normalize();
            computeTorsoFrame();
          }

          for (let iter = 0; iter < PHYS.iterations; iter++) {
            solveLink(pelvis, chestN, rest.pelvisToChest, 1);
            solveLink(chestN, headN, rest.chestToHead, 1);
            computeTorsoFrame();
            clampCone(chestN.pos, headN, upAxis, Math.cos(PHYS.maxNeckBend));

            delta.copy(headN.pos).sub(pelvis.pos);
            const minSpan = (rest.pelvisToChest + rest.chestToHead) * PHYS.minTorsoSpanRatio;
            if (delta.length() < minSpan && delta.lengthSq() > 1e-6) {
              const push = (minSpan - delta.length()) * 0.5;
              delta.normalize();
              headN.pos.addScaledVector(delta, push);
              pelvis.pos.addScaledVector(delta, -push * 0.25);
            }

            updateAnchors();
            solveAnchorLink(shoulderL, elbowL, rest.upperArm, 1);
            solveAnchorLink(shoulderR, elbowR, rest.upperArm, 1);
            solveLink(elbowL, handL, rest.forearm, 1);
            solveLink(elbowR, handR, rest.forearm, 1);
            tmp.copy(sideAxis).multiplyScalar(0.58).addScaledVector(fwdAxis, 0.68).addScaledVector(upAxis, -0.3).normalize();
            clampCone(shoulderL, elbowL, tmp, 0.05);
            tmp.copy(sideAxis).multiplyScalar(-0.58).addScaledVector(fwdAxis, 0.68).addScaledVector(upAxis, -0.3).normalize();
            clampCone(shoulderR, elbowR, tmp, 0.05);
            solveElbowHinge(shoulderL, elbowL, handL, 1);
            solveElbowHinge(shoulderR, elbowR, handR, -1);

            solveAnchorLink(hipL, kneeL, rest.thigh, 1);
            solveAnchorLink(hipR, kneeR, rest.thigh, 1);
            solveLink(kneeL, footL, rest.shin, 1);
            solveLink(kneeR, footR, rest.shin, 1);
            tmp.copy(upAxis).multiplyScalar(-0.76).addScaledVector(fwdAxis, 0.62).addScaledVector(pelvisSide, 0.16).normalize();
            clampCone(hipL, kneeL, tmp, 0.18);
            tmp.copy(upAxis).multiplyScalar(-0.76).addScaledVector(fwdAxis, 0.62).addScaledVector(pelvisSide, -0.16).normalize();
            clampCone(hipR, kneeR, tmp, 0.18);
            solveKneeHinge(hipL, kneeL, footL);
            solveKneeHinge(hipR, kneeR, footR);

            separate(kneeL, kneeR, PHYS.minKneeSep);
            separate(footL, footR, PHYS.minFootSep);
            separate(chestN, elbowL, PHYS.minChestElbowSep);
            separate(chestN, elbowR, PHYS.minChestElbowSep);
            separate(chestN, handL, PHYS.minChestHandSep);
            separate(chestN, handR, PHYS.minChestHandSep);
            separate(headN, handL, PHYS.minHeadHandSep);
            separate(headN, handR, PHYS.minHeadHandSep);
            separate(pelvis, handL, PHYS.minPelvisHandSep);
            separate(pelvis, handR, PHYS.minPelvisHandSep);

            let anyGround = false;
            for (const n of nodes) {
              const fy = groundAt(ground, n.pos.x, n.pos.y, n.pos.z, simFloor) + n.radius;
              if (n.pos.y < fy) {
                const vy = (n.pos.y - n.prev.y) / h;
                const vx = n.pos.x - n.prev.x;
                const vz = n.pos.z - n.prev.z;
                n.pos.y = fy;
                const bounce = vy < -PHYS.groundBounceMinV ? -vy * PHYS.groundBounce * h : 0;
                n.prev.y = n.pos.y - bounce;
                const slip = 1 - PHYS.groundFriction * clamp(Math.abs(vy) * 0.15 + 0.35, 0.25, 0.92);
                n.prev.x = n.pos.x - vx * slip;
                n.prev.z = n.pos.z - vz * slip;
                n.contact = true;
                anyGround = true;
                if (iter === 0 && n === chestN) {
                  const sideVel = (vx * chestSide.x + vz * chestSide.z) / h;
                  if (Math.abs(sideVel) > 1.8) torsoSpin = clamp(torsoSpin - sideVel * 0.14 * h * 60, -5.2, 5.2);
                }
              }
              if (obstacle) {
                const push = obstacle(n.pos.x, n.pos.y, n.pos.z, n.radius, ignoreVeh);
                if (push) {
                  const vx = n.pos.x - n.prev.x;
                  const vz = n.pos.z - n.prev.z;
                  n.pos.x += push.x;
                  n.pos.z += push.z;
                  const vn = vx * push.nx + vz * push.nz;
                  if (vn < 0) {
                    const tx = vx - vn * push.nx;
                    const tz = vz - vn * push.nz;
                    const outX = -vn * PHYS.wallBounce * push.nx + tx * (1 - PHYS.wallFriction);
                    const outZ = -vn * PHYS.wallBounce * push.nz + tz * (1 - PHYS.wallFriction);
                    n.prev.x = n.pos.x - outX;
                    n.prev.z = n.pos.z - outZ;
                    if (iter === 0 && (n === chestN || n === pelvis)) {
                      const hitSide = push.nx * chestSide.x + push.nz * chestSide.z;
                      torsoSpin = clamp(torsoSpin + hitSide * (-vn / h) * 0.12, -5.5, 5.5);
                    }
                  }
                  n.contact = true;
                }
              }
            }
            if (iter === 0) {
              if (anyGround && Math.abs(upAxis.y) < 0.72) {
                const fy = fwdAxis.y >= 0 ? Math.max(fwdAxis.y, 0.22) : Math.min(fwdAxis.y, -0.22);
                torsoSpin = clamp(torsoSpin + chestSide.y * fy * 22 * h, -5.5, 5.5);
              }
              torsoSpin *= Math.exp(-(anyGround ? PHYS.spinDragGround : PHYS.spinDragAir) * h);
            }
          }
        }
      }

      computeTorsoFrame();
      updateAnchors();

      hipsBone.getWorldPosition(tmp);
      root.position.addScaledVector(delta.copy(pelvis.pos).sub(tmp), weight);
      root.updateMatrixWorld(true);

      orientRestBone(hipsBone, hipsRestQ, pelvis.pos, chestN.pos, sideAxis, weight);

      vHeadDir.copy(headN.pos).sub(chestN.pos).normalize();
      const headBendAngle = Math.acos(clamp(upAxis.dot(vHeadDir), -1, 1));
      if (spines.length > 0 && headBendAngle > 0.01) {
        vBendAxis.crossVectors(upAxis, vHeadDir);
        if (vBendAxis.lengthSq() > 1e-6) {
          vBendAxis.normalize();
          const spineArc = Math.min(PHYS.maxSpineBend, headBendAngle * 0.58) * weight;
          const share = spineArc / spines.length;
          for (const bone of spines) {
            bone.getWorldQuaternion(qCurr);
            qSpin.setFromAxisAngle(vBendAxis, share);
            qTarget.copy(qSpin).multiply(qCurr);
            applyBoneWorld(bone, qTarget, 1);
          }
        }
      }
      if (neckBone) orientRestBone(neckBone, neckRestQ, chestN.pos, headN.pos, sideAxis, weight * 0.65);
      orientRestBone(headBone, headRestQ, chestN.pos, headN.pos, sideAxis, weight);

      if (arms) {
        if (elbowFlexAxis(shoulderL, elbowL.pos, 1, delta)) {
          poleScratch.copy(elbowL.pos).addScaledVector(delta, -0.45);
          twoBoneIK(arms.L, handL.pos, poleScratch, weight);
        } else {
          twoBoneIK(arms.L, handL.pos, elbowL.pos, weight);
        }
        if (elbowFlexAxis(shoulderR, elbowR.pos, -1, delta)) {
          poleScratch.copy(elbowR.pos).addScaledVector(delta, -0.45);
          twoBoneIK(arms.R, handR.pos, poleScratch, weight);
        } else {
          twoBoneIK(arms.R, handR.pos, elbowR.pos, weight);
        }
      }
      if (kneeForwardAxis(hipL, kneeL.pos, delta)) {
        poleScratch.copy(kneeL.pos).addScaledVector(delta, 0.45);
        twoBoneIK(legs.L, footL.pos, poleScratch, weight);
      } else {
        twoBoneIK(legs.L, footL.pos, kneeL.pos, weight);
      }
      if (kneeForwardAxis(hipR, kneeR.pos, delta)) {
        poleScratch.copy(kneeR.pos).addScaledVector(delta, 0.45);
        twoBoneIK(legs.R, footR.pos, poleScratch, weight);
      } else {
        twoBoneIK(legs.R, footR.pos, kneeR.pos, weight);
      }

      for (const side of ['L', 'R'] as const) {
        const toe = toes[side];
        const leg = legs[side];
        const footNode = side === 'L' ? footL : footR;
        const kneeNode = side === 'L' ? kneeL : kneeR;
        if (!toe) continue;
        leg.end.getWorldPosition(tmp);
        toe.getWorldPosition(delta).sub(tmp);
        if (delta.lengthSq() < 1e-6) continue;
        delta.normalize();
        tmp2.copy(footNode.pos).sub(kneeNode.pos).normalize().multiplyScalar(0.55).addScaledVector(fwdAxis, 0.72).normalize();
        leg.end.getWorldQuaternion(qCurr);
        qTarget.setFromUnitVectors(delta, tmp2).multiply(qCurr);
        applyBoneWorld(leg.end, qTarget, weight * 0.75);
      }
      root.updateMatrixWorld(true);
    },
  };
}
