import { strideTiming } from './eight-way.ts';
import { wrapAngle } from '../../sim/math.ts';
import { MOVE } from '../../sim/player.ts';
import { FOOT_SIDES, type ClipGait, type FootSide, type Stance } from './gait.ts';
import type { MotionLibrary } from './motion-library.ts';

export const LOCOMOTION_TUNING = {
  moveStartsAtSpeed: 0.14,
  moveFullOverSpeed: 0.72,
  directionHeldBelowSpeed: 0.25,
  directionRate: 14,
  tierSpeedFallPerSecond: 10,
  sprintBlendRate: 8,
  tierBlendRate: 12,
  wishHoldsStrideSeconds: 0.12,
  standingSecondsThatRestartStride: 0.25,
  walkSpeedCeiling: MOVE.casualSpeed + 0.35,
  runFullAtSpeed: MOVE.walkSpeed,
  sprintFromSpeed: MOVE.walkSpeed,
  sprintFullAtSpeed: MOVE.sprintSpeed,
  leadFootStanceMargin: 0.1,
  startReach: 0.72,
  maxCadenceWalk: 1.32,
  maxCadenceRun: 1.48,
  maxCadenceSprint: 1.66,
  maxCadenceCrouch: 1.18,
} as const;

export type LocomotionTier = 'walk' | 'jog' | 'run' | 'sprint' | 'crouch';
export const TIER_NAMES: readonly LocomotionTier[] = ['walk', 'jog', 'run', 'crouch'];
export const GAITS: readonly LocomotionTier[] = [...TIER_NAMES, 'sprint'];
export type GaitClips = Readonly<Record<Exclude<LocomotionTier, 'run'>, ClipGait> & { run?: ClipGait }>;
export type TierWeights = Partial<Record<LocomotionTier, number>>;
const wrap01 = (x: number): number => ((x % 1) + 1) % 1;
const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));

export function naturalSpeed(clips: GaitClips, tier: LocomotionTier): number {
  const g = clips[tier] ?? clips.jog;
  return g.strideLength / Math.max(1e-3, g.duration);
}

export function clipPhase(clips: GaitClips, tier: LocomotionTier, phase: number): number {
  return wrap01(phase + (clips[tier] ?? clips.jog).contacts.L.down);
}

export function tierWeightsFor(clips: GaitClips, speed: number, crouch: boolean, sprinting: boolean, walking = false): TierWeights {
  const L = LOCOMOTION_TUNING;
  if (crouch) return { crouch: 1 };
  if (walking) return { walk: 1 };
  const walkNat = Math.min(L.walkSpeedCeiling, Math.max(1.2, naturalSpeed(clips, 'walk')));
  const runNat = Math.max(walkNat + 0.8, Math.min(L.runFullAtSpeed, naturalSpeed(clips, 'run')));
  if (speed <= walkNat) return { walk: 1 };
  const runBlend = clamp01((speed - walkNat) / Math.max(0.4, runNat - walkNat));
  const sprintBlend = sprinting
    ? clamp01((speed - L.sprintFromSpeed) / Math.max(0.5, L.sprintFullAtSpeed - L.sprintFromSpeed))
    : 0;
  return {
    walk: 1 - runBlend,
    run: runBlend * (1 - sprintBlend),
    sprint: runBlend * sprintBlend,
  };
}

export function leadFootStanceFraction(leadAhead: number, stanceTravel: number): number {
  const m = LOCOMOTION_TUNING.leadFootStanceMargin;
  const f = stanceTravel > 0 ? 0.5 - leadAhead / stanceTravel : 0.5;
  return Math.min(1 - m, Math.max(m, f));
}

export function headingFor(_travelOffAim: number): number {
  return 0;
}

function maxCadenceFor(tiers: TierWeights): number {
  const L = LOCOMOTION_TUNING;
  let rate = 0, total = 0;
  const add = (w: number | undefined, cap: number): void => {
    if (!w || w <= 0) return;
    rate += w * cap;
    total += w;
  };
  add(tiers.walk, L.maxCadenceWalk);
  add(tiers.jog, L.maxCadenceRun);
  add(tiers.run, L.maxCadenceRun);
  add(tiers.sprint, L.maxCadenceSprint);
  add(tiers.crouch, L.maxCadenceCrouch);
  return total > 0 ? rate / total : L.maxCadenceRun;
}

function timingFromGait(gait: GaitClips, tiers: TierWeights): { length: number; duty: number; duration: number } {
  let length = 0, duty = 0, duration = 0, total = 0;
  for (const tier of GAITS) {
    const w = tiers[tier] ?? 0;
    if (w <= 0) continue;
    const clip = gait[tier] ?? gait.jog;
    const clipDuty = wrap01(clip.contacts.L.up - clip.contacts.L.down) || 0.4;
    length += w * clip.strideLength;
    duty += w * clip.strideLength * clipDuty;
    duration += w * clip.duration;
    total += w;
  }
  if (length <= 1e-4 || total <= 0) return { length: 1.5, duty: 0.4, duration: 0.85 };
  return { length: length / total, duty: duty / length, duration: Math.max(0.35, duration / total) };
}

export interface StepCycle {
  readonly x: number;
  readonly z: number;
  readonly span: number;
  readonly duty: number;
}

export interface StrideInput {
  readonly speed: number;
  readonly travelled: number;
  readonly moveYaw: number;
  readonly aimYaw: number;
  readonly facingYaw?: number;
  readonly orientToTravel?: boolean;
  readonly crouch: boolean;
  readonly sprinting: boolean;
  readonly wishing: boolean;
  readonly walking?: boolean;
  readonly ads?: boolean;
  readonly motions?: MotionLibrary;
  readonly prefix?: '' | 'rifle_';
}

export interface Stride {
  readonly phase: number;
  readonly move: number;
  readonly cycle: StepCycle;
  readonly legsOffset: number;
  readonly tierWeights: Readonly<TierWeights>;
  readonly strideLength: number;
  readonly contact: Readonly<Record<FootSide, boolean>>;
  readonly swing: Readonly<Record<FootSide, number>>;
  advance(dt: number, input: StrideInput, gait: GaitClips, stances: { readonly stand: Stance; readonly crouch: Stance } | null): void;
}

export function createStride(): Stride {
  const L = LOCOMOTION_TUNING;
  let phase = 0, move = 0, strideLength = 1.5, standing = Infinity, tierSpeed = 0, slowFor = Infinity;
  let sprintMix = 0;
  const cycle = { x: 0, z: 1, span: 0, duty: 0.4 };
  let tierWeights: TierWeights = { walk: 1 };
  const contact: Record<FootSide, boolean> = { L: true, R: true };
  const swing: Record<FootSide, number> = { L: -1, R: -1 };
  return {
    contact,
    swing,
    get phase() { return phase; },
    get move() { return move; },
    cycle,
    get legsOffset() { return 0; },
    get tierWeights() { return tierWeights; },
    get strideLength() { return strideLength; },
    advance(dt, I, gait, stances) {
      const fresh = standing > L.standingSecondsThatRestartStride;
      const orient = I.orientToTravel ?? false;
      const refYaw = I.facingYaw ?? I.aimYaw;
      if (orient) {
        const follow = 1 - Math.exp(-L.directionRate * dt);
        cycle.x += (0 - cycle.x) * follow;
        cycle.z += (1 - cycle.z) * follow;
      } else if (I.speed > L.directionHeldBelowSpeed) {
        const dir = wrapAngle(I.moveYaw - refYaw);
        const follow = fresh ? 1 : 1 - Math.exp(-L.directionRate * dt);
        cycle.x += (Math.sin(dir) - cycle.x) * follow;
        cycle.z += (Math.cos(dir) - cycle.z) * follow;
      }
      const moveBySpeed = clamp01((I.speed - L.moveStartsAtSpeed) / L.moveFullOverSpeed);
      slowFor = moveBySpeed >= 1 ? 0 : slowFor + dt;
      move = I.wishing && slowFor < L.wishHoldsStrideSeconds ? 1 : moveBySpeed;
      tierSpeed = fresh ? I.speed : Math.max(I.speed, tierSpeed - L.tierSpeedFallPerSecond * dt);
      const raw = tierWeightsFor(gait, tierSpeed, I.crouch, I.sprinting, Boolean(I.walking));
      const targetSprint = raw.sprint ?? 0;
      sprintMix = fresh ? targetSprint : sprintMix + (targetSprint - sprintMix) * (1 - Math.exp(-L.sprintBlendRate * dt));
      if (I.crouch || I.walking) {
        tierWeights = raw;
      } else {
        const walkW = raw.walk ?? 0;
        const nonWalk = Math.max(0, 1 - walkW);
        const sW = Math.min(nonWalk, sprintMix);
        tierWeights = { walk: walkW, run: Math.max(0, nonWalk - sW), sprint: sW };
      }
      const angle = orient ? 0 : Math.atan2(cycle.x, cycle.z);
      const timing = I.motions
        ? strideTiming(angle, tierWeights, I.motions, I.prefix ?? '')
        : timingFromGait(gait, tierWeights);
      strideLength = Math.max(0.6, timing.length);
      cycle.duty = timing.duty;
      cycle.span = strideLength * cycle.duty;
      if (move > 0 && fresh) {
        const stance = I.crouch ? stances?.crouch : stances?.stand;
        const lead = stance ? stance.L.x * cycle.x + stance.L.z * cycle.z : 0;
        phase = cycle.duty * leadFootStanceFraction(lead, Math.min(cycle.span, L.startReach));
      } else if (move > 0) {
        const rawStep = I.travelled / strideLength;
        const maxStep = maxCadenceFor(tierWeights) * Math.max(0, dt);
        phase = wrap01(phase + Math.min(rawStep, maxStep));
      }
      standing = move > 0 ? 0 : standing + dt;
      for (const side of FOOT_SIDES) {
        const t = wrap01(phase + (side === 'L' ? 0 : 0.5));
        contact[side] = t <= cycle.duty;
        swing[side] = contact[side] ? -1 : (t - cycle.duty) / Math.max(1e-4, 1 - cycle.duty);
      }
    },
  };
}
