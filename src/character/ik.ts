import * as THREE from 'three';

export interface LimbBones {
  readonly upper: THREE.Bone;
  readonly lower: THREE.Bone;
  readonly end: THREE.Bone;
}

export type Side = 'L' | 'R';
export type ArmsBySide = Record<Side, LimbBones>;

const ikA = new THREE.Vector3();
const ikB = new THREE.Vector3();
const ikC = new THREE.Vector3();
const ikE = new THREE.Vector3();
const ikT = new THREE.Vector3();
const ikP = new THREE.Vector3();
const ikS = new THREE.Vector3();
const ikEl = new THREE.Vector3();
const ikH = new THREE.Vector3();
const ikGoal = new THREE.Vector3();
const ikQ1 = new THREE.Quaternion();
const ikQ2 = new THREE.Quaternion();
const ikQ3 = new THREE.Quaternion();
const ikI = new THREE.Quaternion();

export function parentWorldQuaternionInverse(bone: THREE.Object3D, out: THREE.Quaternion): THREE.Quaternion {
  if (bone.parent) bone.parent.getWorldQuaternion(out);
  else out.identity();
  return out.invert();
}

export function rotateBoneWorld(bone: THREE.Object3D, axis: THREE.Vector3, angle: number): void {
  const qw = ikQ1.setFromAxisAngle(axis, angle);
  const bw = bone.getWorldQuaternion(ikQ2);
  const pw = parentWorldQuaternionInverse(bone, ikQ3);
  bone.quaternion.copy(pw.multiply(qw.multiply(bw)));
}

function aimBone(bone: THREE.Object3D, tip: THREE.Vector3, target: THREE.Vector3, w: number): void {
  bone.getWorldPosition(ikA);
  ikB.copy(tip).sub(ikA);
  ikC.copy(target).sub(ikA);
  if (ikB.lengthSq() < 1e-10 || ikC.lengthSq() < 1e-10) return;
  ikB.normalize();
  ikC.normalize();
  ikQ1.setFromUnitVectors(ikB, ikC);
  if (w < 1) ikQ1.slerp(ikI.identity(), 1 - w);
  bone.getWorldQuaternion(ikQ2);
  ikQ1.multiply(ikQ2);
  parentWorldQuaternionInverse(bone, ikQ3);
  bone.quaternion.copy(ikQ3.multiply(ikQ1));
  bone.updateMatrixWorld(true);
}

export function twoBoneIK(limb: LimbBones, target: THREE.Vector3, pole: THREE.Vector3, w: number): void {
  const S = limb.upper.getWorldPosition(ikS);
  const E = limb.lower.getWorldPosition(ikEl);
  const H = limb.end.getWorldPosition(ikH);
  const a = S.distanceTo(E);
  const b = E.distanceTo(H);
  if (a < 1e-4 || b < 1e-4) return;
  const toT = ikT.copy(target).sub(S);
  const len = Math.max(1e-4, toT.length());
  const d = Math.min(Math.max(len, Math.abs(a - b) + 1e-3), a + b - 1e-3);
  const dir = toT.divideScalar(len);
  const x = (a * a - b * b + d * d) / (2 * d);
  const hh = Math.sqrt(Math.max(0, a * a - x * x));
  ikP.copy(pole).sub(S);
  ikP.addScaledVector(dir, -ikP.dot(dir));
  if (ikP.lengthSq() < 1e-8) return;
  ikP.normalize();
  ikE.copy(S).addScaledVector(dir, x).addScaledVector(ikP, hh);
  aimBone(limb.upper, E, ikE, w);
  limb.end.getWorldPosition(H);
  aimBone(limb.lower, H, ikGoal.copy(S).addScaledVector(dir, d), w);
}

export interface RigBones {
  readonly hips: THREE.Bone | null;
  readonly spines: THREE.Bone[];
  readonly chest: THREE.Bone | null;
  readonly head: THREE.Bone | null;
  readonly arms: ArmsBySide | null;
}

export function collectRigBones(model: THREE.Object3D): RigBones {
  let hips: THREE.Bone | null = null;
  let chest: THREE.Bone | null = null;
  let head: THREE.Bone | null = null;
  const spines: THREE.Bone[] = [];
  const partial: Partial<Record<'L' | 'R', { upper?: THREE.Bone; lower?: THREE.Bone; end?: THREE.Bone }>> = {};
  model.traverse((o) => {
    if (!(o instanceof THREE.Bone)) return;
    if (o.name === 'DEF-hips') hips = o;
    else if (/^DEF-spine\.?00[123]$/.test(o.name)) {
      spines.push(o);
      if (/003$/.test(o.name)) chest = o;
    } else if (o.name === 'DEF-head') head = o;
    const m = /^DEF-(upper_arm|forearm|hand)\.?([LR])$/.exec(o.name);
    if (m) {
      const part = m[1];
      const side = m[2];
      if (side === 'L' || side === 'R') {
        const entry = (partial[side] ??= {});
        if (part === 'upper_arm') entry.upper = o;
        else if (part === 'forearm') entry.lower = o;
        else if (part === 'hand') entry.end = o;
      }
    }
  });
  const makeLimb = (s: 'L' | 'R') => {
    const e = partial[s];
    return e?.upper && e.lower && e.end ? { upper: e.upper, lower: e.lower, end: e.end } : null;
  };
  const armL = makeLimb('L');
  const armR = makeLimb('R');
  return { hips, spines, chest, head, arms: armL && armR ? { L: armL, R: armR } : null };
}
