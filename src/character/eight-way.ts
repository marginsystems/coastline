import * as THREE from 'three';
import { FOOT_SIDES, type FootSide } from './gait.ts';
import { twoBoneIK, type LimbBones } from './ik.ts';
import type { LocomotionTier, TierWeights } from './locomotion.ts';

const SECTORS = [
  { name: 'F', yaw: 0, reach: 1, width: 0.068, stagger: 0, fold: 1 },
  { name: 'FL', yaw: 0.46, reach: 0.94, width: 0.081, stagger: -0.027, fold: 0.9 },
  { name: 'L', yaw: 0.49, reach: 0.725, width: 0.133, stagger: -0.074, fold: 0.33 },
  { name: 'BL', yaw: -0.42, reach: 0.84, width: 0.094, stagger: 0.037, fold: 0.39 },
  { name: 'B', yaw: 0, reach: 0.9, width: 0.083, stagger: 0, fold: 0.46 },
  { name: 'BR', yaw: 0.42, reach: 0.84, width: 0.094, stagger: -0.037, fold: 0.39 },
  { name: 'R', yaw: -0.49, reach: 0.725, width: 0.133, stagger: 0.074, fold: 0.33 },
  { name: 'FR', yaw: -0.46, reach: 0.94, width: 0.081, stagger: 0.027, fold: 0.9 },
] as const;

const CYCLES = {
  walk:   { stride: 1.53, duty: 0.48, hip: 0.849, lift: 0.114, roll: 0.40, bob: 0.025, wind: 0.11, pitch: 0.30, sway: 0.032, width: 0.022 },
  jog:    { stride: 3.64, duty: 0.18, hip: 0.809, lift: 0.26, roll: 0.87, bob: 0.065, wind: 0.15, pitch: 0.42, sway: 0.021, width: 0 },
  sprint: { stride: 4.5, duty: 0.15, hip: 0.799, lift: 0.345, roll: 1.04, bob: 0.078, wind: 0.19, pitch: 0.50, sway: 0.019, width: -0.003 },
  crouch: { stride: 1.65, duty: 0.4, hip: 0.525, lift: 0.13, roll: 0.32, bob: 0.027, wind: 0.11, pitch: 0.59, sway: 0.043, width: 0.048 },
} as const;

const KEYS = {
  frames: 40, step: Math.PI / 4, footYaw: 0.09, hipRoll: 0.053,
  hipBack: 0.048, crouchBack: 0.16, kneeOut: 0.083, ankleBack: 0.064,
  heelKick: 0.14, drive: 0.13, sideDuty: 0.84, sideWind: 0.047,
} as const;

type Sector = typeof SECTORS[number];

export function directionPair(angle: number) {
  const sector = ((angle / KEYS.step) % SECTORS.length + SECTORS.length) % SECTORS.length;
  const i = Math.floor(sector);
  const a = SECTORS[i] ?? SECTORS[0], b = SECTORS[(i + 1) % SECTORS.length] ?? SECTORS[0];
  return { a, b, weight: sector - i };
}

function dutyScale(sector: Sector): number {
  return sector.name === 'L' || sector.name === 'R' ? KEYS.sideDuty : 1;
}

export function strideTiming(angle: number, tiers: TierWeights) {
  const { a, b, weight } = directionPair(angle);
  let length = 0, duty = 0;
  for (const name of Object.keys(tiers) as LocomotionTier[]) {
    const cycle = CYCLES[name], w = tiers[name] ?? 0;
    length += w * cycle.stride;
    duty += w * cycle.duty * cycle.stride;
  }
  const reach = THREE.MathUtils.lerp(a.reach, b.reach, weight);
  const plant = THREE.MathUtils.lerp(a.reach * dutyScale(a), b.reach * dutyScale(b), weight);
  return { length: length * reach, duty: duty * plant / (length * reach) };
}

function bone(root: THREE.Object3D, name: string): THREE.Bone {
  const joint = root.getObjectByName('DEF-' + name);
  if (!(joint instanceof THREE.Bone)) throw new Error('Missing locomotion joint ' + name);
  return joint;
}

export function buildDirectionalClips(model: THREE.Object3D, tier: LocomotionTier, source: THREE.AnimationClip, leftDown: number): THREE.AnimationClip[] {
  const profile = CYCLES[tier], hip = bone(model, 'hips');
  const parent = hip.parent;
  if (!parent) throw new Error('Missing pelvis frame');
  const leg = (side: FootSide): LimbBones => ({
    upper: bone(model, 'thigh' + side), lower: bone(model, 'shin' + side), end: bone(model, 'foot' + side),
  });
  const limbs = { L: leg('L'), R: leg('R') };
  const joints = [hip, ...FOOT_SIDES.flatMap((side) => Object.values(limbs[side]) as THREE.Bone[])];
  const rest = joints.map((j) => j.quaternion.clone());
  const neutral = hip.position.clone();
  const inverse = parent.getWorldQuaternion(new THREE.Quaternion()).invert();
  const shoe = (side: FootSide) => limbs[side].end.getWorldQuaternion(new THREE.Quaternion());
  const shoes = { L: shoe('L'), R: shoe('R') };
  const sole = limbs.L.end.getWorldPosition(new THREE.Vector3()).y;
  const times = Array.from({ length: KEYS.frames + 1 }, (_, i) => i / KEYS.frames);
  const goal = new THREE.Vector3(), pole = new THREE.Vector3(), angles = new THREE.Euler(0, 0, 0, 'YXZ');
  const foot = new THREE.Quaternion(), inv = new THREE.Quaternion();
  const upper = source.tracks.filter((tr) => !/^DEF-(hips|thigh|shin|foot|toe)/.test(tr.name)).map((tr) => {
    const curve = tr.InterpolantFactoryMethodLinear();
    const values = times.flatMap((t) => Array.from<number>(curve.evaluate(((t + leftDown) % 1) * source.duration)));
    return tr.name.endsWith('.quaternion') ? new THREE.QuaternionKeyframeTrack(tr.name, times, values) : new THREE.VectorKeyframeTrack(tr.name, times, values);
  });

  const clips = SECTORS.map((sector, index) => {
    const dir = index * KEYS.step - sector.yaw;
    const dx = Math.sin(dir), dz = Math.cos(dir);
    const duty = profile.duty * dutyScale(sector);
    const span = profile.stride * sector.reach * duty;
    const rotations = joints.map(() => [] as number[]), translations: number[] = [];
    for (const phase of times) {
      const beat = (phase - duty / 2) * Math.PI * 2;
      const weight = Math.cos(beat);
      const bounce = (tier === 'walk' ? weight ** 2 : Math.sin(beat) ** 2) * profile.bob;
      const back = tier === 'crouch' ? KEYS.crouchBack : KEYS.hipBack;
      const turn = -profile.wind * Math.cos(beat + Math.PI * duty) * dz + KEYS.sideWind * dx * Math.sin(beat);
      joints.forEach((j, i) => j.quaternion.copy(rest[i] ?? j.quaternion));
      hip.position.copy(parent.worldToLocal(goal.set(profile.sway * weight, profile.hip + bounce, -back)));
      hip.quaternion.copy(inverse).multiply(foot.setFromEuler(angles.set(profile.pitch, turn, KEYS.hipRoll * weight)));
      hip.updateMatrixWorld(true);
      for (const side of FOOT_SIDES) {
        const sign = side === 'L' ? 1 : -1;
        const limb = limbs[side], local = (phase + (side === 'L' ? 0 : 0.5)) % 1;
        const t = Math.max(0, (local - duty) / (1 - duty));
        const rise = Math.sin(Math.PI * t) ** 2;
        const kick = rise * (1 - t) * sector.fold;
        const travel = span * (t > 0 ? t * t * (3 - 2 * t) - 0.5 : 0.5 - local / duty);
        const lift = profile.lift * (0.64 + 0.36 * sector.fold) * rise * (1.45 - 0.9 * t);
        const drive = Math.sin(t * Math.PI * 2) * KEYS.drive * sector.fold * profile.roll;
        const recovery = KEYS.heelKick * kick * profile.roll * Math.abs(dz) + drive;
        const width = sector.width + profile.width;
        goal.set(sign * width + dx * (travel - recovery), sole + lift, -KEYS.ankleBack + sign * sector.stagger + dz * travel - recovery * dz);
        limb.upper.getWorldPosition(pole);
        pole.x += sign * KEYS.kneeOut;
        pole.z += 1;
        twoBoneIK(limb, goal, pole, 1);
        const pitch = profile.roll * (1.64 * kick - 0.25 * rise * t);
        foot.setFromEuler(angles.set(pitch, sign * KEYS.footYaw, 0)).multiply(shoes[side]);
        limb.end.quaternion.copy(limb.lower.getWorldQuaternion(inv).invert()).multiply(foot);
      }
      translations.push(...hip.position.toArray());
      joints.forEach((j, i) => rotations[i]?.push(...j.quaternion.toArray()));
    }
    const tracks = joints.map((j, i) => new THREE.QuaternionKeyframeTrack(j.name + '.quaternion', times, rotations[i] ?? []));
    return new THREE.AnimationClip(tier + '_' + sector.name, 1, [
      new THREE.VectorKeyframeTrack(hip.name + '.position', times, translations), ...tracks, ...upper,
    ]);
  });
  hip.position.copy(neutral);
  joints.forEach((j, i) => j.quaternion.copy(rest[i] ?? j.quaternion));
  hip.updateMatrixWorld(true);
  return clips;
}

export function phaseForTier(tier: LocomotionTier, phase: number, duty: number, lateral = false): number {
  const half = phase >= 0.5 ? 0.5 : 0;
  const local = phase - half;
  const end = CYCLES[tier].duty * (lateral ? KEYS.sideDuty : 1);
  if (local < duty) return half + local * end / duty;
  return half + end + (local - duty) * (0.5 - end) / (0.5 - duty);
}
