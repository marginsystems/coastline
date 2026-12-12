import * as THREE from 'three';
import { FOOT_SIDES, type FootSide } from './gait.ts';
import { twoBoneIK, type LimbBones } from './ik.ts';
import type { LocomotionTier, TierWeights } from './locomotion.ts';

const SECTORS = [
  { name: 'F', yaw: 0, reach: 1, width: 0.068, stagger: 0, fold: 1 },
  { name: 'FL', yaw: 0.706, reach: 0.985, width: 0.073, stagger: -0.006, fold: 0.99 },
  { name: 'L', yaw: 0.49, reach: 0.683, width: 0.213, stagger: 0.021, fold: 0.44 },
  { name: 'BL', yaw: -0.42, reach: 0.84, width: 0.094, stagger: 0.037, fold: 0.39 },
  { name: 'B', yaw: 0, reach: 0.9, width: 0.083, stagger: 0, fold: 0.46 },
  { name: 'BR', yaw: 0.42, reach: 0.84, width: 0.094, stagger: -0.037, fold: 0.39 },
  { name: 'R', yaw: -0.49, reach: 0.683, width: 0.213, stagger: -0.021, fold: 0.44 },
  { name: 'FR', yaw: -0.706, reach: 0.985, width: 0.073, stagger: 0.006, fold: 0.99 },
] as const;

const CYCLES = {
  walk:   { stride: 1.47, duty: 0.492, hip: 0.853, lift: 0.098, roll: 0.40, bob: 0.025, wind: 0.11, pitch: 0.30, sway: 0.032, width: 0.022 },
  jog:    { stride: 3.06, duty: 0.244, hip: 0.806, lift: 0.32, roll: 0.84, bob: 0.064, wind: 0.15, pitch: 0.42, sway: 0.021, width: 0 },
  sprint: { stride: 4.04, duty: 0.197, hip: 0.798, lift: 0.446, roll: 1.04, bob: 0.087, wind: 0.19, pitch: 0.50, sway: 0.019, width: -0.003 },
  crouch: { stride: 1.63, duty: 0.463, hip: 0.614, lift: 0.104, roll: 0.29, bob: 0.021, wind: 0.1, pitch: 0.44, sway: 0.033, width: 0.032 },
} as const;

const KEYS = {
  frames: 40, step: Math.PI / 4, footYaw: 0.09, hipRoll: 0.053,
  hipBack: 0.048, crouchBack: 0.13, kneeOut: 0.083, ankleBack: 0.064,
  heelKick: 0.185, drive: 0.146, sideDuty: 1.044, closeStep: 0.759, sideLead: 2.15, sideGather: 0.72, closeDuty: 0.86, sideWind: 0.081, load: 0.49, sweep: 0.105,
} as const;

type Sector = typeof SECTORS[number];

export function directionPair(angle: number) {
  const sector = ((angle / KEYS.step) % SECTORS.length + SECTORS.length) % SECTORS.length;
  const i = Math.floor(sector);
  const a = SECTORS[i] ?? SECTORS[0], b = SECTORS[(i + 1) % SECTORS.length] ?? SECTORS[0];
  return { a, b, weight: THREE.MathUtils.smoothstep(sector - i, 0, 1) };
}

function dutyFor(tier: LocomotionTier, lateral: boolean): number {
  const share = CYCLES[tier].duty;
  if (!lateral) return share;
  return share * (tier === 'jog' || tier === 'sprint' ? KEYS.sideDuty : KEYS.closeDuty);
}

function lateral(sector: Sector) {
  return sector.name === 'L' || sector.name === 'R';
}

function reachFor(tier: LocomotionTier, sector: Sector): number {
  return sector.reach * (lateral(sector) && (tier === 'walk' || tier === 'crouch') ? KEYS.closeStep : 1);
}

function support(tier: LocomotionTier, sector: Sector): number {
  return reachFor(tier, sector) * dutyFor(tier, lateral(sector));
}

export function strideTiming(angle: number, tiers: TierWeights) {
  const { a, b, weight } = directionPair(angle);
  let length = 0, duty = 0;
  for (const name of Object.keys(tiers) as LocomotionTier[]) {
    const cycle = CYCLES[name], w = tiers[name] ?? 0;
    length += w * cycle.stride * THREE.MathUtils.lerp(reachFor(name, a), reachFor(name, b), weight);
    duty += w * cycle.stride * THREE.MathUtils.lerp(support(name, a), support(name, b), weight);
  }
  return { length, duty: duty / length };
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
    const sideStep = lateral(sector);
    const duty = dutyFor(tier, sideStep);
    const span = profile.stride * reachFor(tier, sector) * duty;
    const rotations = joints.map(() => [] as number[]), translations: number[] = [];
    for (const phase of times) {
      const beat = (phase - duty / 2) * Math.PI * 2;
      const weight = Math.cos(beat);
      const bounce = (tier === 'walk' ? weight ** 2 : Math.sin(beat) ** 2) * profile.bob;
      const back = tier === 'crouch' ? KEYS.crouchBack : KEYS.hipBack;
      const turn = -profile.wind * Math.cos(beat + Math.PI * duty) * dz + KEYS.sideWind * dx * Math.sin(beat);
      joints.forEach((j, i) => j.quaternion.copy(rest[i] ?? j.quaternion));
      hip.position.copy(parent.worldToLocal(goal.set(profile.sway * weight * (1 + Math.abs(dx) * KEYS.load), profile.hip + bounce, -back)));
      hip.quaternion.copy(inverse).multiply(foot.setFromEuler(angles.set(profile.pitch, turn, KEYS.hipRoll * weight)));
      hip.updateMatrixWorld(true);
      for (const side of FOOT_SIDES) {
        const sign = side === 'L' ? 1 : -1;
        const limb = limbs[side], local = (phase + (side === 'L' ? 0 : 0.5)) % 1;
        const t = Math.max(0, (local - duty) / (1 - duty));
        const rise = Math.sin(Math.PI * t) ** 2;
        const kick = rise * (1 - t) * sector.fold;
        const sweep = profile.stride * sector.reach * (1 - duty) * t * (1 - t)
          * (Math.exp(-(1 - t) / KEYS.sweep) - Math.exp(-t / KEYS.sweep));
        const leading = dx * sign > 0;
        const open = leading ? 1 - t : t;
        const lead = KEYS.sideLead * open ** 5 - KEYS.sideGather * (1 - open) ** 5;
        const follow = t * (1 - t) * (leading ? lead : -lead);
        const progress = sideStep ? t + follow : t * t * (3 - 2 * t) + rise * t * (t - 0.5);
        const travel = span * (t > 0 ? progress - 0.5 : 0.5 - local / duty) + (sideStep ? 0 : sweep);
        const clearance = Math.sin(Math.PI * t);
        const lift = sideStep
          ? profile.lift * (0.50 + 0.35 * sector.fold) * rise * (1.45 - 0.9 * t)
          : profile.lift * (0.59 + 0.41 * sector.fold) * clearance * (0.48 + 0.52 * clearance) * (1.57 - 1.14 * t);
        const drive = Math.sin(t * Math.PI * 2) * KEYS.drive * sector.fold * profile.roll * rise;
        const recovery = sideStep ? 0 : KEYS.heelKick * kick * profile.roll * Math.abs(dz) + drive;
        const width = sector.width + (sideStep ? profile.width * 0.5 : profile.width);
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
  const end = dutyFor(tier, lateral);
  if (local < duty) return half + local * end / duty;
  return half + end + (local - duty) * (0.5 - end) / (0.5 - duty);
}
