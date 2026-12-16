import * as THREE from 'three';
import type { HealId } from '../../sim/inventory.ts';
import type { WeaponId } from '../../sim/weapons.ts';
import { createEquipmentMotion, reloadPose } from './equipment-motion.ts';
import { createHandPose } from './hand-pose.ts';
import { rotateBoneWorld, twoBoneIK, type ArmsBySide } from './ik.ts';

interface HoldSpec {
  readonly pocketIn: number;
  readonly pocketDown: number;
  readonly pocketForward: number;
  readonly foreZ: number;
  readonly foreY: number;
}

const HOLD_SPECS: Readonly<Record<WeaponId, HoldSpec>> = {
  ar: { pocketIn: 0.03, pocketDown: 0.092, pocketForward: 0.432, foreZ: 0.162, foreY: -0.032 },
  smg: { pocketIn: 0.03, pocketDown: 0.096, pocketForward: 0.432, foreZ: 0.162, foreY: -0.032 },
  shotgun: { pocketIn: 0.03, pocketDown: 0.092, pocketForward: 0.432, foreZ: 0.162, foreY: -0.032 },
  sniper: { pocketIn: 0.03, pocketDown: 0.088, pocketForward: 0.44, foreZ: 0.162, foreY: -0.032 },
};

const CONTACT = {
  raiseSeconds: 0.19, lowerSeconds: 0.22, gripX: 0.034, gripY: -0.059, gripZ: 0.081, supportX: 0.009, shoulderForward: 0.49,
  magazineDepth: 0.11, shellDepth: 0.013, grabBlend: 0.1,
} as const;

const CARRY = {
  back: 0.11, down: 0.36, out: 0.15, pitch: 1.08, yaw: -0.38, roll: 0.5,
  aimIn: -0.005, aimLift: 0.038, aimBack: -0.01, reloadOut: 0.11, reloadBack: 0.09, reloadYaw: -0.36,
  firing: 0.01, jogDrop: 0.45, jogStart: 2.2, jogEnd: 5.1, runRoll: 0.043, runYaw: 0.029, runPitch: 0.023,
  recoilLift: 0.34, recoilTravel: 0.28, recoilPitch: 1.32,
  stockBack: 0.384, headRadius: 0.148, neckRadius: 0.116, chestRadius: 0.152, shoulderAhead: 0.064,
} as const;

const FINGER_RE = /^DEF-(?:f_)?(index|middle|ring|pinky|thumb)\.?0?([123])\.?([LR])$/;
const FIST_CURL: readonly [number, number, number] = [1.05, 1.28, 0.78];
const TRIGGER_CURL: readonly [number, number, number] = [0.46, 0.68, 0.36];
const THUMB_CURL: readonly [number, number, number] = [0.22, 0.45, 0.55];
const FLEX_AXIS = new THREE.Vector3(1, 0, 0);
const THUMB_AXIS_R = new THREE.Vector3(0, 0, -1);
const THUMB_AXIS_L = new THREE.Vector3(0, 0, 1);
const fingerQuat = new THREE.Quaternion();

interface CachedFinger {
  readonly bone: THREE.Bone;
  readonly rest: THREE.Quaternion;
  readonly axis: THREE.Vector3;
  readonly angle: number;
}

const fingerCache = new WeakMap<THREE.Object3D, readonly CachedFinger[]>();

function getHandFingers(hand: THREE.Object3D): readonly CachedFinger[] {
  const cached = fingerCache.get(hand);
  if (cached) return cached;
  const list: CachedFinger[] = [];
  hand.traverse((o) => {
    if (!(o instanceof THREE.Bone)) return;
    const m = FINGER_RE.exec(o.name);
    if (!m) return;
    const finger = m[1];
    const joint = Number(m[2]) - 1;
    const side = m[3];
    if (joint < 0 || joint > 2) return;
    const angles = finger === 'thumb' ? THUMB_CURL : finger === 'index' && side === 'R' ? TRIGGER_CURL : FIST_CURL;
    const axis = finger === 'thumb' ? (side === 'R' ? THUMB_AXIS_R : THUMB_AXIS_L) : FLEX_AXIS;
    list.push({ bone: o, rest: o.quaternion.clone(), axis, angle: angles[joint] ?? 0.6 });
  });
  fingerCache.set(hand, list);
  return list;
}

function curlHand(hand: THREE.Object3D, amount: number): void {
  const w = Math.max(0, Math.min(1, amount));
  if (w < 0.01) return;
  for (const f of getHandFingers(hand)) {
    fingerQuat.setFromAxisAngle(f.axis, f.angle * w);
    f.bone.quaternion.copy(f.rest).multiply(fingerQuat);
  }
}

const approach = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);

function buildHammerMesh(): THREE.Group {
  const g = new THREE.Group();
  const handleMat = new THREE.MeshStandardMaterial({ color: 0x7c5332, roughness: 0.78, metalness: 0.06 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0x3b424c, roughness: 0.36, metalness: 0.78 });
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.021, 0.48, 10), handleMat);
  handle.position.set(0, 0.18, 0);
  handle.castShadow = true;
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 0.22), headMat);
  head.position.set(0, 0.42, 0.02);
  head.castShadow = true;
  const claw = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.04, 0.09), headMat);
  claw.position.set(0, 0.41, -0.11);
  claw.rotation.x = 0.45;
  g.add(handle, head, claw);
  return g;
}

export interface GunHold {
  readonly pivot: THREE.Group;
  readonly recoil: number;
  setWeapon(id: WeaponId | null, templates: ReadonlyMap<WeaponId, THREE.Object3D>): void;
  setHealItem(id: HealId | null, templates: ReadonlyMap<string, THREE.Object3D>): void;
  kick(amount: number): void;
  update(
    dt: number,
    carry: boolean,
    showHammer: boolean,
    hammerSwing: number,
    showHeal: boolean,
    yaw: number,
    pitch: number,
    sprinting: boolean,
    ads: boolean,
    reloading: boolean,
    reloadProgress: number,
    arms: ArmsBySide | null,
    spine: THREE.Bone | null,
    phase: number, speed?: number, travelYaw?: number, head?: THREE.Bone | null,
  ): void;
  muzzleWorld(out: THREE.Vector3): THREE.Vector3;
  hide(): void;
  dispose(): void;
}

export function createGunHold(parentScene: THREE.Object3D, armBones: ArmsBySide | null): GunHold {
  let restCollarFwdAngle: number | null = null;
  if (armBones) {
    const collar = armBones.L.upper.parent;
    const chest = collar?.parent;
    if (collar instanceof THREE.Bone && collar.name === 'DEF-shoulderL' && chest) {
      chest.updateMatrixWorld(true);
      const invChest = chest.getWorldQuaternion(new THREE.Quaternion()).invert();
      const d = armBones.L.upper.getWorldPosition(new THREE.Vector3())
        .sub(collar.getWorldPosition(new THREE.Vector3()))
        .applyQuaternion(invChest);
      restCollarFwdAngle = Math.atan2(d.z, Math.max(0.02, Math.abs(d.x)));
    }
  }
  const chestInvQ = new THREE.Quaternion();
  const collarOrigin = new THREE.Vector3();
  if (armBones) {
    getHandFingers(armBones.R.end);
    getHandFingers(armBones.L.end);
  }

  const pivot = new THREE.Group();
  pivot.visible = false;
  parentScene.add(pivot);

  const hammerPivot = new THREE.Group();
  hammerPivot.add(buildHammerMesh());
  hammerPivot.visible = false;
  parentScene.add(hammerPivot);

  const healPivot = new THREE.Group();
  healPivot.visible = false;
  parentScene.add(healPivot);

  let currentId: WeaponId | null = null;
  let currentMesh: THREE.Object3D | null = null;
  let gripSocket: THREE.Object3D | null = null;
  let supportSocket: THREE.Object3D | null = null;
  let muzzleSocket: THREE.Object3D | null = null;
  let currentHealId: HealId | null = null;
  let currentHealMesh: THREE.Object3D | null = null;
  let holdWeight = 0;
  let toolPhase = 0, toolYaw = 0;
  const toolWrist = new THREE.Vector3(), toolElbow = new THREE.Vector3();
  let lowReady = 0;
  const motion = createEquipmentMotion();
  const primary = createHandPose(), support = createHandPose();
  let requested: WeaponId | null = null;
  let sources: ReadonlyMap<WeaponId, THREE.Object3D> = new Map();
  let mag: THREE.Object3D | null = null;
  const magOrigin = new THREE.Vector3();
  const home = new THREE.Vector3();
  const offset = new THREE.Vector3();

  const vertical = new THREE.Vector3(0, 1, 0);
  const shoulderR = new THREE.Vector3();
  const shoulderL = new THREE.Vector3();
  const fwd = new THREE.Vector3();
  const left = new THREE.Vector3();
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  const gunFwd = new THREE.Vector3();
  const gunPos = new THREE.Vector3();
  const headPos = new THREE.Vector3();
  const headTop = new THREE.Vector3();
  const chestPos = new THREE.Vector3();
  const neckPos = new THREE.Vector3();
  const samplePt = new THREE.Vector3();
  const segPt = new THREE.Vector3();
  const pushVec = new THREE.Vector3();
  const gripWorld = new THREE.Vector3();
  const foreWorld = new THREE.Vector3();
  const foreRest = new THREE.Vector3();
  const palmOffset = new THREE.Vector3();
  const foreKey = new THREE.Vector3();
  const poleR = new THREE.Vector3();
  const poleL = new THREE.Vector3();
  const basis = new THREE.Matrix4();
  const gunQuat = new THREE.Quaternion();
  const extraQuat = new THREE.Quaternion();
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');

  function showModel(id: WeaponId | null): void {
    if (id === currentId) return;
    currentId = id;
    if (currentMesh) pivot.remove(currentMesh);
    currentMesh = id ? sources.get(id)?.clone(true) ?? null : null;
    gripSocket = currentMesh?.getObjectByName(`${id}_grip_R`) ?? null;
    supportSocket = currentMesh?.getObjectByName(`${id}_support_L`) ?? null;
    muzzleSocket = currentMesh?.getObjectByName(`${id}_muzzle`) ?? null;
    const spec = id ? HOLD_SPECS[id] : null;
    gripSocket?.position.set(CONTACT.gripX, CONTACT.gripY, CONTACT.gripZ);
    if (spec) supportSocket?.position.set(CONTACT.supportX, spec.foreY, -spec.foreZ);
    mag = currentMesh?.getObjectByName(id === 'shotgun' ? 'shotgun_shell' : `${id}_mag`) ?? null;
    if (mag) magOrigin.copy(mag.position);
    if (currentMesh) {
      currentMesh.rotation.y = Math.PI;
      pivot.add(currentMesh);
    }
  }

  return {
    pivot,
    get recoil() { return motion.recoil; },
    setWeapon(id, templates) {
      requested = id;
      sources = templates;
    },
    setHealItem(id, templates) {
      if (id === currentHealId) return;
      currentHealId = id;
      if (currentHealMesh) {
        healPivot.remove(currentHealMesh);
        currentHealMesh = null;
      }
      if (!id) return;
      const key = id === 'medkit' ? 'Medkit' : id === 'large_shield' || id === 'large_hp' ? 'Potion_Large' : 'Potion_Small';
      const tpl = templates.get(key);
      if (!tpl) return;
      currentHealMesh = tpl.clone(true);
      healPivot.add(currentHealMesh);
    },
    kick(amount) {
      motion.kick(amount);
    },
    update(dt, carry, showHammer, hammerSwing, showHeal, yaw, pitch, sprinting, ads, reloading, reloadProgress, arms, spine, phase, speed = 0, travelYaw = 0, head = null) {
      const cp = Math.cos(pitch);
      fwd.set(Math.sin(yaw) * cp, Math.sin(pitch), Math.cos(yaw) * cp).normalize();
      left.set(Math.cos(yaw), 0, -Math.sin(yaw)).normalize();
      up.crossVectors(fwd, left).normalize();
      left.crossVectors(up, fwd).normalize();
      right.copy(left).negate();

      const swap = motion.update(dt, requested, carry, ads, reloading);
      showModel(swap.shown);
      const want = carry && currentId !== null && currentMesh !== null;
      holdWeight += ((want ? 1 : 0) - holdWeight) * approach(14, dt);
      const running = sprinting ? 1 : CARRY.jogDrop * THREE.MathUtils.smoothstep(speed, CARRY.jogStart, CARRY.jogEnd);
      lowReady += ((ads || reloading || motion.recoil > CARRY.firing ? 0 : running) - lowReady) * approach(10, dt);
      const recoilKick = motion.recoil * (1 - swap.sight * 0.34);

      const holding = (showHeal && currentHealMesh !== null) || showHammer;
      toolPhase = THREE.MathUtils.clamp(toolPhase + (holding ? dt / CONTACT.raiseSeconds : -dt / CONTACT.lowerSeconds), 0, 1);
      if (!holding && !carry) toolPhase = 0;
      const toolWeight = THREE.MathUtils.smoothstep(toolPhase, 0, 1);
      if (arms && toolWeight && !holding) {
        arms.R.upper.getWorldPosition(shoulderR);
        gunPos.copy(toolWrist).applyAxisAngle(vertical, yaw - toolYaw).add(shoulderR);
        poleR.copy(toolElbow).applyAxisAngle(vertical, yaw - toolYaw).add(shoulderR);
        twoBoneIK(arms.R, gunPos, poleR, toolWeight);
      }
      if (showHeal && currentHealMesh && arms) {
        pivot.visible = false;
        hammerPivot.visible = false;
        healPivot.visible = true;
        arms.R.upper.getWorldPosition(shoulderR);
        gunPos.copy(shoulderR).addScaledVector(fwd, 0.28).addScaledVector(up, -0.06).addScaledVector(left, 0.08);
        basis.makeBasis(left, up, fwd);
        healPivot.quaternion.setFromRotationMatrix(basis);
        poleR.copy(shoulderR).addScaledVector(right, 0.35).addScaledVector(up, -0.75);
        toolYaw = yaw;
        toolWrist.copy(gunPos).sub(shoulderR);
        toolElbow.copy(poleR).sub(shoulderR);
        twoBoneIK(arms.R, gunPos, poleR, toolWeight);
        arms.R.end.getWorldPosition(healPivot.position);
        curlHand(arms.R.end, toolWeight * 0.85);
        return;
      }
      healPivot.visible = false;

      if (showHammer && arms) {
        pivot.visible = false;
        hammerPivot.visible = true;
        arms.R.upper.getWorldPosition(shoulderR);
        const swingU = Math.sin(Math.min(1, hammerSwing * 3.2) * Math.PI);
        gunPos
          .copy(shoulderR)
          .addScaledVector(right, 0.14)
          .addScaledVector(up, -0.22 + swingU * 0.28)
          .addScaledVector(fwd, 0.32 + swingU * 0.16);
        basis.makeBasis(left, up, fwd);
        gunQuat.setFromRotationMatrix(basis);
        extraQuat.setFromEuler(euler.set(0.35 + swingU * 1.15, -0.2, 0.15));
        gunQuat.multiply(extraQuat);
        hammerPivot.quaternion.copy(gunQuat);
        poleR.copy(shoulderR).addScaledVector(right, 0.35).addScaledVector(up, -0.78).addScaledVector(fwd, -0.1);
        toolYaw = yaw;
        toolWrist.copy(gunPos).sub(shoulderR);
        toolElbow.copy(poleR).sub(shoulderR);
        twoBoneIK(arms.R, gunPos, poleR, toolWeight);
        arms.R.end.getWorldPosition(hammerPivot.position);
        curlHand(arms.R.end, toolWeight);
        return;
      }
      hammerPivot.visible = false;

      if (!want || !currentId || !currentMesh || holdWeight < 0.02 || !arms) {
        pivot.visible = false;
        return;
      }
      pivot.visible = true;
      const carryTurn = travelYaw * lowReady * (1 - swap.sight);
      fwd.applyAxisAngle(vertical, carryTurn);
      left.applyAxisAngle(vertical, carryTurn);
      up.applyAxisAngle(vertical, carryTurn);
      right.copy(left).negate();
      const spec = HOLD_SPECS[currentId];

      arms.R.upper.getWorldPosition(shoulderR);
      arms.L.upper.getWorldPosition(shoulderL);
      const collar = arms.L.upper.parent;
      if (collar instanceof THREE.Bone && collar.name === 'DEF-shoulderL') {
        const wantForward = CONTACT.shoulderForward * holdWeight * (1 - swap.release) * (1 - lowReady * 0.85);
        let alreadyForward = 0;
        if (restCollarFwdAngle !== null && collar.parent) {
          collar.parent.getWorldQuaternion(chestInvQ).invert();
          collar.getWorldPosition(collarOrigin);
          home.copy(shoulderL).sub(collarOrigin).applyQuaternion(chestInvQ);
          const curAngle = Math.atan2(home.z, Math.max(0.02, Math.abs(home.x)));
          alreadyForward = THREE.MathUtils.clamp(curAngle - restCollarFwdAngle, 0, CONTACT.shoulderForward);
        }
        const addForward = Math.max(0, wantForward - alreadyForward);
        if (addForward > 0.005) {
          rotateBoneWorld(collar, vertical, -addForward);
          arms.L.upper.getWorldPosition(shoulderL);
        }
      }
      if (spine && shoulderR.lengthSq() < 1e-6) spine.getWorldPosition(shoulderR);
      if (lowReady > 0.01) {
        home.copy(shoulderL).sub(shoulderR);
        home.y = 0;
        if (home.lengthSq() > 1e-4) {
          home.normalize();
          const chestTrack = sprinting ? 0.92 : 0.78;
          left.lerp(home, lowReady * chestTrack).normalize();
          right.copy(left).negate();
          fwd.crossVectors(left, vertical).normalize();
          up.crossVectors(fwd, left).normalize();
        }
      }

      const reload = reloadPose(reloading && currentId === requested ? reloadProgress : 0, currentId === 'shotgun');
      const lower = swap.lowered;
      const inward = spec.pocketIn + lowReady * 0.105 + swap.sight * CARRY.aimIn - lower * CARRY.out - reload.weight * CARRY.reloadOut;
      const down = spec.pocketDown + lowReady * 0.09 - swap.sight * CARRY.aimLift + lower * CARRY.down;
      const forward = spec.pocketForward - lowReady * 0.12 - swap.sight * CARRY.aimBack - recoilKick * CARRY.recoilTravel - lower * CARRY.back - reload.weight * CARRY.reloadBack;
      home.copy(shoulderR).add(shoulderL).multiplyScalar(0.5).addScaledVector(right, 0.125);
      gunPos.copy(shoulderR).lerp(home, lowReady)
        .addScaledVector(left, inward)
        .addScaledVector(up, -down + recoilKick * CARRY.recoilLift + reload.seat)
        .addScaledVector(fwd, forward);
      basis.makeBasis(left, up, fwd);
      gunQuat.setFromRotationMatrix(basis);
      const beat = phase * Math.PI * 2;
      const swing = lowReady * (1 - swap.sight) * (1 - reload.weight);
      const tiltPitch = lowReady * 0.34 + CARRY.runPitch * swing * Math.sin(beat * 2) + reload.pitch - recoilKick * CARRY.recoilPitch + lower * CARRY.pitch;
      const tiltYaw = lowReady * 0.72 + CARRY.runYaw * swing * Math.cos(beat) + reload.weight * CARRY.reloadYaw + lower * CARRY.yaw;
      const tiltRoll = CARRY.runRoll * swing * Math.sin(beat) + reload.roll + lower * CARRY.roll;
      if (Math.abs(tiltPitch) > 0.002 || Math.abs(tiltYaw) > 0.002 || Math.abs(tiltRoll) > 0.002) {
        extraQuat.setFromEuler(euler.set(tiltPitch, tiltYaw, tiltRoll));
        gunQuat.multiply(extraQuat);
      }

      gunFwd.set(0, 0, 1).applyQuaternion(gunQuat);
      const gunUp = up.set(0, 1, 0).applyQuaternion(gunQuat);
      const gunRight = right.set(-1, 0, 0).applyQuaternion(gunQuat);

      const aimClear = Math.max(0, 1 - lowReady * 1.4) * (1 - lower) * (1 - reload.weight);
      if (aimClear > 0.02) {
        const hasChest = spine !== null;
        if (spine) spine.getWorldPosition(chestPos);
        else chestPos.copy(shoulderR).add(shoulderL).multiplyScalar(0.5).addScaledVector(vertical, -0.12);
        if (head) head.getWorldPosition(headPos);
        else headPos.copy(shoulderR).add(shoulderL).multiplyScalar(0.5).addScaledVector(vertical, 0.16);
        neckPos.copy(shoulderR).add(shoulderL).multiplyScalar(0.5).lerp(headPos, 0.55);

        const pushOut = (center: THREE.Vector3, radius: number, allowDown: number): void => {
          const rSq = radius * radius;
          for (let k = 0; k < 5; k++) {
            const zOff = -CARRY.stockBack + k * 0.1;
            samplePt.copy(gunPos).addScaledVector(gunFwd, zOff);
            if (k >= 2) samplePt.addScaledVector(gunUp, 0.065);
            pushVec.copy(samplePt).sub(center);
            const dSq = pushVec.lengthSq();
            if (dSq >= rSq) continue;
            const d = Math.sqrt(dSq);
            const pen = (radius - d) * aimClear;
            if (d > 1e-4) pushVec.multiplyScalar(1 / d);
            else pushVec.copy(gunRight);
            const rComp = Math.max(0.35, pushVec.dot(gunRight));
            const fComp = Math.max(0.08, pushVec.dot(gunFwd));
            const uComp = allowDown > 0 ? Math.min(-0.18, pushVec.dot(gunUp)) * allowDown : 0;
            const norm = Math.hypot(rComp, fComp, uComp) || 1;
            gunPos.addScaledVector(gunRight, pen * (rComp / norm))
              .addScaledVector(gunFwd, pen * (fComp / norm))
              .addScaledVector(gunUp, pen * (uComp / norm));
          }
        };

        const pushCapsule = (a: THREE.Vector3, b: THREE.Vector3, radius: number, allowDown: number): void => {
          const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
          const abSq = abx * abx + aby * aby + abz * abz;
          const rSq = radius * radius;
          for (let k = 0; k < 5; k++) {
            const zOff = -CARRY.stockBack + k * 0.1;
            samplePt.copy(gunPos).addScaledVector(gunFwd, zOff);
            if (k >= 2) samplePt.addScaledVector(gunUp, 0.065);
            const t = abSq > 1e-6 ? THREE.MathUtils.clamp(((samplePt.x - a.x) * abx + (samplePt.y - a.y) * aby + (samplePt.z - a.z) * abz) / abSq, 0, 1) : 0;
            segPt.set(a.x + abx * t, a.y + aby * t, a.z + abz * t);
            pushVec.copy(samplePt).sub(segPt);
            const dSq = pushVec.lengthSq();
            if (dSq >= rSq) continue;
            const d = Math.sqrt(dSq);
            const pen = (radius - d) * aimClear;
            if (d > 1e-4) pushVec.multiplyScalar(1 / d);
            else pushVec.copy(gunRight);
            const rComp = Math.max(0.4, pushVec.dot(gunRight));
            const fComp = Math.max(0.12, pushVec.dot(gunFwd));
            const uComp = allowDown > 0 ? Math.min(-0.12, pushVec.dot(gunUp)) * allowDown : 0;
            const norm = Math.hypot(rComp, fComp, uComp) || 1;
            gunPos.addScaledVector(gunRight, pen * (rComp / norm))
              .addScaledVector(gunFwd, pen * (fComp / norm))
              .addScaledVector(gunUp, pen * (uComp / norm));
          }
        };

        for (let iter = 0; iter < 2; iter++) {
          if (hasChest) pushCapsule(chestPos, neckPos, CARRY.chestRadius, 0);
          pushCapsule(neckPos, headTop.copy(headPos).addScaledVector(vertical, 0.06), CARRY.neckRadius, 0.55);
          pushOut(headTop.copy(headPos).addScaledVector(vertical, 0.03), CARRY.headRadius, 0.7);
          pushOut(shoulderL, 0.12, 0);
          samplePt.copy(gunPos).addScaledVector(gunFwd, -CARRY.stockBack).sub(shoulderR);
          const stockAhead = samplePt.dot(gunFwd);
          const minAhead = CARRY.shoulderAhead * aimClear;
          if (stockAhead < minAhead) {
            gunPos.addScaledVector(gunFwd, minAhead - stockAhead);
          }
        }
      }

      pivot.position.copy(gunPos);
      pivot.quaternion.copy(gunQuat);
      pivot.updateMatrixWorld(true);

      if (gripSocket) {
        gripSocket.getWorldPosition(gripWorld);
      } else {
        gripWorld.copy(gunPos).addScaledVector(gunFwd, -CONTACT.gripZ).addScaledVector(gunUp, CONTACT.gripY);
      }

      const restFore = supportSocket
        ? supportSocket.getWorldPosition(foreRest)
        : foreRest.copy(gunPos).addScaledVector(gunFwd, spec.foreZ).addScaledVector(gunUp, spec.foreY);

      const reach = arms.L.lower.getWorldPosition(home).distanceTo(shoulderL) + arms.L.end.getWorldPosition(offset).distanceTo(home);
      primary.wrist('R', gripWorld, gunFwd, gunUp, gunRight);
      support.wrist('L', restFore, gunFwd, gunUp, gunRight);
      support.support(restFore, shoulderL, gunFwd, reach);
      if (mag) {
        mag.position.copy(magOrigin);
        home.copy(magOrigin).applyMatrix4(currentMesh.matrixWorld);
      } else {
        home.copy(gunPos).addScaledVector(gunFwd, 0.09);
      }
      const depth = currentId === 'shotgun' ? CONTACT.shellDepth : CONTACT.magazineDepth;
      foreKey.copy(home).addScaledVector(gunUp, -depth);
      palmOffset.copy(foreKey);
      support.wrist('L', foreKey, gunFwd, gunUp, gunRight, reload.reach);
      palmOffset.sub(foreKey);
      offset.copy(left).multiplyScalar(reload.across).addScaledVector(fwd, -reload.back);
      offset.y -= reload.down;
      foreWorld.copy(restFore).lerp(foreKey, reload.reach).add(offset);
      if (swap.release > 0) {
        home.copy(shoulderL).addScaledVector(left, 0.08).addScaledVector(fwd, 0.22);
        home.y -= 0.35;
        foreWorld.lerp(home, swap.release);
      }
      foreWorld.sub(shoulderL).clampLength(0, reach).add(shoulderL);
      if (mag && reload.down > 0) {
        home.copy(foreWorld).add(palmOffset).addScaledVector(gunUp, depth);
        mag.position.copy(currentMesh.worldToLocal(home)).lerp(magOrigin, 1 - Math.min(1, reload.carry / CONTACT.grabBlend));
      }

      poleR.copy(shoulderR).addScaledVector(gunRight, 0.32 * (1 - lowReady * 0.35)).addScaledVector(right, 0.22 * lowReady).addScaledVector(gunUp, -0.88).addScaledVector(gunFwd, -0.14 * (1 - lowReady));
      poleL.copy(shoulderL).addScaledVector(gunRight, -0.28 * (1 - lowReady * 0.5)).addScaledVector(left, 0.24 * lowReady).addScaledVector(gunUp, -0.92).addScaledVector(gunFwd, -0.1 * (1 - lowReady));

      const gripWeight = holdWeight * (1 - toolWeight);
      twoBoneIK(arms.R, gripWorld, poleR, gripWeight);
      twoBoneIK(arms.L, foreWorld, poleL, holdWeight);
      primary.follow(arms.R.end, gripWeight);
      support.follow(arms.L.end, holdWeight * (1 - swap.release));
      curlHand(arms.R.end, gripWeight);
      curlHand(arms.L.end, holdWeight * (1 - 0.6 * swap.release - 0.08 * reload.weight));
    },
    muzzleWorld(out) {
      if (!pivot.visible) return out.set(0, 0, 0);
      if (muzzleSocket) return muzzleSocket.getWorldPosition(out);
      return out.set(0, 0.03, 0.56).applyMatrix4(pivot.matrixWorld);
    },
    hide() {
      pivot.visible = false;
      hammerPivot.visible = false;
      healPivot.visible = false;
    },
    dispose() {
      parentScene.remove(pivot, hammerPivot, healPivot);
    },
  };
}
