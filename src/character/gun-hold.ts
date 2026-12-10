import * as THREE from 'three';
import type { HealId } from '../../sim/inventory.ts';
import type { WeaponId } from '../../sim/weapons.ts';
import { twoBoneIK, type ArmsBySide } from './ik.ts';

interface HoldSpec {
  readonly pocketIn: number;
  readonly pocketDown: number;
  readonly pocketForward: number;
  readonly gripZ: number;
  readonly gripY: number;
  readonly foreZ: number;
  readonly foreY: number;
}

const HOLD_SPECS: Readonly<Record<WeaponId, HoldSpec>> = {
  ar: { pocketIn: -0.025, pocketDown: 0.085, pocketForward: 0.50, gripZ: -0.21, gripY: -0.12, foreZ: 0.25, foreY: -0.05 },
  smg: { pocketIn: -0.025, pocketDown: 0.09, pocketForward: 0.49, gripZ: -0.21, gripY: -0.12, foreZ: 0.25, foreY: -0.055 },
  shotgun: { pocketIn: -0.025, pocketDown: 0.085, pocketForward: 0.50, gripZ: -0.21, gripY: -0.12, foreZ: 0.27, foreY: -0.09 },
  sniper: { pocketIn: -0.025, pocketDown: 0.08, pocketForward: 0.51, gripZ: -0.21, gripY: -0.12, foreZ: 0.26, foreY: -0.08 },
};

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
  setWeapon(id: WeaponId | null, templates: ReadonlyMap<WeaponId, THREE.Object3D>): void;
  setHealItem(id: HealId | null, templates: ReadonlyMap<string, THREE.Object3D>): void;
  kick(amount: number): void;
  update(
    dt: number,
    showGun: boolean,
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
  ): void;
  muzzleWorld(out: THREE.Vector3): THREE.Vector3;
  dispose(): void;
}

export function createGunHold(parentScene: THREE.Object3D, armBones: ArmsBySide | null): GunHold {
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
  let lowReady = 0;
  let adsBlend = 0;
  let recoilKick = 0;

  const shoulderR = new THREE.Vector3();
  const shoulderL = new THREE.Vector3();
  const fwd = new THREE.Vector3();
  const left = new THREE.Vector3();
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  const gunPos = new THREE.Vector3();
  const gripWorld = new THREE.Vector3();
  const foreWorld = new THREE.Vector3();
  const foreRest = new THREE.Vector3();
  const foreKey = new THREE.Vector3();
  const poleR = new THREE.Vector3();
  const poleL = new THREE.Vector3();
  const basis = new THREE.Matrix4();
  const gunQuat = new THREE.Quaternion();
  const extraQuat = new THREE.Quaternion();
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');

  return {
    pivot,
    setWeapon(id, templates) {
      if (id === currentId) return;
      currentId = id;
      gripSocket = null;
      supportSocket = null;
      muzzleSocket = null;
      if (currentMesh) {
        pivot.remove(currentMesh);
        currentMesh = null;
      }
      if (!id) return;
      const tpl = templates.get(id);
      if (!tpl) return;
      currentMesh = tpl.clone(true);
      currentMesh.rotation.y = Math.PI;
      gripSocket = currentMesh.getObjectByName(`${id}_grip_R`) ?? null;
      supportSocket = currentMesh.getObjectByName(`${id}_support_L`) ?? null;
      muzzleSocket = currentMesh.getObjectByName(`${id}_muzzle`) ?? null;
      pivot.add(currentMesh);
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
      recoilKick = Math.min(0.18, recoilKick + amount);
    },
    update(dt, showGun, showHammer, hammerSwing, showHeal, yaw, pitch, sprinting, ads, reloading, reloadProgress, arms, spine) {
      const cp = Math.cos(pitch);
      fwd.set(Math.sin(yaw) * cp, Math.sin(pitch), Math.cos(yaw) * cp).normalize();
      left.set(Math.cos(yaw), 0, -Math.sin(yaw)).normalize();
      up.crossVectors(fwd, left).normalize();
      left.crossVectors(up, fwd).normalize();
      right.copy(left).negate();

      const want = showGun && currentId !== null && currentMesh !== null;
      holdWeight += ((want ? 1 : 0) - holdWeight) * approach(14, dt);
      lowReady += ((sprinting && !ads ? 1 : 0) - lowReady) * approach(10, dt);
      adsBlend += ((ads ? 1 : 0) - adsBlend) * approach(16, dt);
      recoilKick *= Math.exp(-15 * dt);

      if (showHeal && currentHealMesh && arms) {
        pivot.visible = false;
        hammerPivot.visible = false;
        healPivot.visible = true;
        arms.R.upper.getWorldPosition(shoulderR);
        gunPos.copy(shoulderR).addScaledVector(fwd, 0.28).addScaledVector(up, -0.06).addScaledVector(left, 0.08);
        healPivot.position.copy(gunPos);
        basis.makeBasis(left, up, fwd);
        healPivot.quaternion.setFromRotationMatrix(basis);
        poleR.copy(shoulderR).addScaledVector(right, 0.35).addScaledVector(up, -0.75);
        twoBoneIK(arms.R, gunPos, poleR, 1);
        curlHand(arms.R.end, 0.85);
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
        hammerPivot.position.copy(gunPos);
        hammerPivot.quaternion.copy(gunQuat);
        poleR.copy(shoulderR).addScaledVector(right, 0.35).addScaledVector(up, -0.78).addScaledVector(fwd, -0.1);
        twoBoneIK(arms.R, gunPos, poleR, 1);
        curlHand(arms.R.end, 1);
        return;
      }
      hammerPivot.visible = false;

      if (!want || !currentId || holdWeight < 0.02 || !arms) {
        pivot.visible = false;
        return;
      }
      pivot.visible = true;
      const spec = HOLD_SPECS[currentId];

      arms.R.upper.getWorldPosition(shoulderR);
      arms.L.upper.getWorldPosition(shoulderL);
      if (spine && shoulderR.lengthSq() < 1e-6) spine.getWorldPosition(shoulderR);

      const inward = spec.pocketIn + lowReady * 0.02 + adsBlend * 0.05;
      const down = spec.pocketDown + lowReady * 0.065 - adsBlend * 0.045;
      const forward = spec.pocketForward + adsBlend * 0.035 - recoilKick * 0.45;
      const climbPitch = -recoilKick * 2.4;

      const u = reloading ? Math.max(0, Math.min(1, reloadProgress)) : 0;
      const envIn = Math.min(1, u / 0.14);
      const envOut = Math.min(1, (1 - u) / 0.16);
      const reloadWeight = reloading ? Math.min(envIn, envOut) : 0;
      const seatBump = reloading && u > 0.68 && u < 0.78 ? Math.sin(((u - 0.68) / 0.1) * Math.PI) * 0.035 : 0;

      gunPos
        .copy(shoulderR)
        .addScaledVector(left, inward + reloadWeight * 0.04)
        .addScaledVector(up, -down + recoilKick * 0.4 + seatBump)
        .addScaledVector(fwd, forward);

      basis.makeBasis(left, up, fwd);
      gunQuat.setFromRotationMatrix(basis);
      const tiltPitch = lowReady * 0.42 + reloadWeight * 0.28 + climbPitch;
      const tiltYaw = lowReady * 0.38 + reloadWeight * 0.22;
      const tiltRoll = reloadWeight * 0.46;
      if (Math.abs(tiltPitch) > 0.002 || Math.abs(tiltYaw) > 0.002 || Math.abs(tiltRoll) > 0.002) {
        extraQuat.setFromEuler(euler.set(tiltPitch, tiltYaw, tiltRoll));
        gunQuat.multiply(extraQuat);
      }

      pivot.position.copy(gunPos);
      pivot.quaternion.copy(gunQuat);
      pivot.updateMatrixWorld(true);

      const gunFwd = fwd.set(0, 0, 1).applyQuaternion(gunQuat);
      const gunUp = up.set(0, 1, 0).applyQuaternion(gunQuat);
      const gunRight = right.set(-1, 0, 0).applyQuaternion(gunQuat);

      if (gripSocket) {
        gripSocket.getWorldPosition(gripWorld);
      } else {
        gripWorld.copy(gunPos).addScaledVector(gunFwd, spec.gripZ).addScaledVector(gunUp, spec.gripY);
      }

      const restFore = supportSocket
        ? supportSocket.getWorldPosition(foreRest)
        : foreRest.copy(gunPos).addScaledVector(gunFwd, spec.foreZ).addScaledVector(gunUp, spec.foreY);

      if (reloading) {
        let lx = 0;
        let ly = spec.foreY;
        let lz = spec.foreZ;
        if (u < 0.22) {
          const k = u / 0.22;
          ly = spec.foreY + (-0.14 - spec.foreY) * k;
          lz = spec.foreZ + (0.06 - spec.foreZ) * k;
        } else if (u < 0.48) {
          const k = (u - 0.22) / 0.26;
          lx = 0.14 * k;
          ly = -0.14 + (-0.38 + 0.14) * k;
          lz = 0.06 + (-0.12 - 0.06) * k;
        } else if (u < 0.72) {
          const k = (u - 0.48) / 0.24;
          lx = 0.14 * (1 - k);
          ly = -0.38 + (-0.13 + 0.38) * k;
          lz = -0.12 + (0.06 + 0.12) * k;
        } else if (u < 0.88) {
          const k = (u - 0.72) / 0.16;
          lx = -0.04 * Math.sin(k * Math.PI);
          ly = -0.13 + (0.05 + 0.13) * Math.sin(k * Math.PI);
          lz = 0.06 - 0.12 * Math.sin(k * Math.PI);
        } else {
          const k = (u - 0.88) / 0.12;
          ly = -0.13 + (spec.foreY + 0.13) * k;
          lz = 0.06 + (spec.foreZ - 0.06) * k;
        }
        foreKey.copy(gunPos).addScaledVector(gunRight, -lx).addScaledVector(gunUp, ly).addScaledVector(gunFwd, lz);
        foreWorld.copy(restFore).lerp(foreKey, reloadWeight);
      } else {
        foreWorld.copy(restFore);
      }

      poleR.copy(shoulderR).addScaledVector(gunRight, 0.32).addScaledVector(gunUp, -0.88).addScaledVector(gunFwd, -0.14);
      poleL.copy(shoulderL).addScaledVector(gunRight, -0.28).addScaledVector(gunUp, -0.92).addScaledVector(gunFwd, -0.1);

      twoBoneIK(arms.R, gripWorld, poleR, holdWeight);
      twoBoneIK(arms.L, foreWorld, poleL, holdWeight);
      curlHand(arms.R.end, holdWeight);
      curlHand(arms.L.end, reloading ? holdWeight * 0.7 : holdWeight);
    },
    muzzleWorld(out) {
      if (!pivot.visible) return out.set(0, 0, 0);
      if (muzzleSocket) return muzzleSocket.getWorldPosition(out);
      return out.set(0, 0.03, 0.56).applyMatrix4(pivot.matrixWorld);
    },
    dispose() {
      parentScene.remove(pivot, hammerPivot, healPivot);
    },
  };
}
