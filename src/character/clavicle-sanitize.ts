import * as THREE from 'three';

export const CLAVICLE_LIMITS = {
  leftMinTwist: -0.14,
  leftMaxTwist: 0.34,
  rightMinTwist: -0.34,
  rightMaxTwist: 0.14,
  maxSwing: 0.56,
} as const;

const AIM_UPPER = /^DEF-(spine00[23]|spine\.00[23]|neck|head|shoulder|upper_arm|forearm|hand|f_|thumb|palm)/;

const invRest = new THREE.Quaternion();
const deltaQ = new THREE.Quaternion();
const twistQ = new THREE.Quaternion();
const invTwistQ = new THREE.Quaternion();
const swingQ = new THREE.Quaternion();
const swingAxis = new THREE.Vector3();
const localY = new THREE.Vector3(0, 1, 0);

export function clavicleTwistAngle(rest: THREE.Quaternion, current: THREE.Quaternion): number {
  invRest.copy(rest).invert();
  deltaQ.multiplyQuaternions(invRest, current);
  if (deltaQ.w < 0) deltaQ.set(-deltaQ.x, -deltaQ.y, -deltaQ.z, -deltaQ.w);
  const len = Math.hypot(deltaQ.y, deltaQ.w);
  if (len < 1e-6) return Math.PI;
  let angle = 2 * Math.atan2(deltaQ.y / len, deltaQ.w / len);
  while (angle > Math.PI) angle -= Math.PI * 2;
  while (angle < -Math.PI) angle += Math.PI * 2;
  return angle;
}

export function clampClavicleQuaternion(
  rest: THREE.Quaternion,
  current: THREE.Quaternion,
  side: 'L' | 'R',
  out: THREE.Quaternion,
): THREE.Quaternion {
  invRest.copy(rest).invert();
  deltaQ.multiplyQuaternions(invRest, current);
  if (deltaQ.w < 0) deltaQ.set(-deltaQ.x, -deltaQ.y, -deltaQ.z, -deltaQ.w);
  const len = Math.hypot(deltaQ.y, deltaQ.w);
  let twistAngle = len < 1e-6 ? 0 : 2 * Math.atan2(deltaQ.y / len, deltaQ.w / len);
  while (twistAngle > Math.PI) twistAngle -= Math.PI * 2;
  while (twistAngle < -Math.PI) twistAngle += Math.PI * 2;
  if (len < 1e-6) twistQ.identity();
  else twistQ.set(0, deltaQ.y / len, 0, deltaQ.w / len);
  invTwistQ.copy(twistQ).invert();
  swingQ.multiplyQuaternions(deltaQ, invTwistQ).normalize();
  if (swingQ.w < 0) swingQ.set(-swingQ.x, -swingQ.y, -swingQ.z, -swingQ.w);
  const swingAngle = 2 * Math.acos(Math.min(1, swingQ.w));
  const minTw = side === 'L' ? CLAVICLE_LIMITS.leftMinTwist : CLAVICLE_LIMITS.rightMinTwist;
  const maxTw = side === 'L' ? CLAVICLE_LIMITS.leftMaxTwist : CLAVICLE_LIMITS.rightMaxTwist;
  const clampedTwist = THREE.MathUtils.clamp(twistAngle, minTw, maxTw);
  const clampedSwing = Math.min(swingAngle, CLAVICLE_LIMITS.maxSwing);
  if (Math.abs(clampedTwist - twistAngle) < 1e-4 && Math.abs(clampedSwing - swingAngle) < 1e-4) {
    return out.copy(current);
  }
  if (swingAngle > 1e-5) {
    const sinHalf = Math.sqrt(Math.max(0, 1 - swingQ.w * swingQ.w));
    if (sinHalf > 1e-5) {
      swingAxis.set(swingQ.x / sinHalf, swingQ.y / sinHalf, swingQ.z / sinHalf);
      swingQ.setFromAxisAngle(swingAxis, clampedSwing);
    } else {
      swingQ.identity();
    }
  } else {
    swingQ.identity();
  }
  twistQ.setFromAxisAngle(localY, clampedTwist);
  return out.copy(rest).multiply(swingQ).multiply(twistQ).normalize();
}

export function sanitizeRifleClavicleClips(
  clips: Iterable<THREE.AnimationClip>,
  template: THREE.Object3D,
): void {
  const restL = template.getObjectByName('DEF-shoulderL')?.quaternion.clone();
  const restR = template.getObjectByName('DEF-shoulderR')?.quaternion.clone();
  if (!restL && !restR) return;
  const q = new THREE.Quaternion();
  const clamped = new THREE.Quaternion();
  const prev = new THREE.Quaternion();
  for (const clip of clips) {
    if (!clip.name.startsWith('rifle_')) continue;
    for (const track of clip.tracks) {
      if (!track.name.endsWith('.quaternion')) continue;
      const bone = track.name.split('.')[0] ?? '';
      const side = bone === 'DEF-shoulderL' ? 'L' : bone === 'DEF-shoulderR' ? 'R' : null;
      if (!side) continue;
      const rest = side === 'L' ? restL : restR;
      if (!rest) continue;
      const vals = track.values;
      for (let i = 0; i < vals.length; i += 4) {
        q.set(vals[i] ?? 0, vals[i + 1] ?? 0, vals[i + 2] ?? 0, vals[i + 3] ?? 1);
        clampClavicleQuaternion(rest, q, side, clamped);
        if (i > 0 && prev.dot(clamped) < 0) clamped.set(-clamped.x, -clamped.y, -clamped.z, -clamped.w);
        vals[i] = clamped.x;
        vals[i + 1] = clamped.y;
        vals[i + 2] = clamped.z;
        vals[i + 3] = clamped.w;
        prev.copy(clamped);
      }
    }
  }
}

export function bodyWithoutAimUpper(clip: THREE.AnimationClip): THREE.AnimationClip {
  const tracks = clip.tracks.filter((t) => !AIM_UPPER.test(t.name.split('.')[0] ?? ''));
  return new THREE.AnimationClip(`${clip.name}_ads_legs`, clip.duration, tracks);
}

export function aimUpperClip(clip: THREE.AnimationClip): THREE.AnimationClip {
  const tracks = clip.tracks.filter((t) => AIM_UPPER.test(t.name.split('.')[0] ?? ''));
  return new THREE.AnimationClip(`${clip.name}_aim`, clip.duration, tracks);
}

export function adsAimScale(useAdsSplit: boolean, trFromAdsLegs: boolean, landWeight: number, locoScale: number): number {
  return useAdsSplit && trFromAdsLegs ? Math.max(0, 1 - landWeight) : locoScale;
}

export function adsUpperFireWeight(reloading: boolean, useAdsSplit: boolean, aimScale: number, fireWeight: number): number {
  if (reloading) return 0.9;
  return useAdsSplit && aimScale > 0.001 ? (aimScale * fireWeight) / Math.max(0.05, 1 - fireWeight) : fireWeight;
}

export function maxActionWeight(
  weights: ReadonlyMap<THREE.AnimationAction, number>,
  ...actions: readonly (THREE.AnimationAction | undefined)[]
): number {
  let peak = 0;
  for (const act of actions) {
    if (!act) continue;
    const w = weights.get(act) ?? 0;
    if (w > peak) peak = w;
  }
  return peak;
}
