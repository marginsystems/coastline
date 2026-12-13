import { directionPair, strideTiming } from './eight-way.ts';
import { wrapAngle } from '../../sim/math.ts';
import { MOVE } from '../../sim/player.ts';
import { FOOT_SIDES, type ClipGait, type FootSide, type Stance } from './gait.ts';

export const LOCOMOTION_TUNING = {
  moveStartsAtSpeed: 0.14,
  moveFullOverSpeed: 0.85,
  directionHeldBelowSpeed: 0.35,
  maxLegsOffAimRadians: 0.71,
  directionRate: 72,
  tierSpeedFallPerSecond: 8,
  wishHoldsStrideSeconds: 0.2,
  standingSecondsThatRestartStride: 0.25,
  jogFullAtSpeed: MOVE.backSpeed,
  sprintFromSpeed: MOVE.walkSpeed,
  sprintFullAtSpeed: MOVE.sprintSpeed,
  sideStart: 0.91,
  sideSupport: 0.48,
  sideRestart: 0.09,
  leadFootStanceMargin: 0.1,
} as const;

export type LocomotionTier = 'walk' | 'jog' | 'sprint' | 'crouch';
export const TIER_NAMES: readonly LocomotionTier[] = ['walk', 'jog', 'sprint', 'crouch'];
export type GaitClips = Readonly<Record<LocomotionTier, ClipGait>>;
export type TierWeights = Partial<Record<LocomotionTier, number>>;
const wrap01 = (x: number): number => ((x % 1) + 1) % 1;
const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));

export function naturalSpeed(clips: GaitClips, tier: LocomotionTier): number {
  const g = clips[tier];
  return g.strideLength / g.duration;
}

export function clipPhase(clips: GaitClips, tier: LocomotionTier, phase: number): number {
  return wrap01(phase + clips[tier].contacts.L.down);
}

export function tierWeightsFor(clips: GaitClips, speed: number, crouch: boolean, sprinting: boolean): TierWeights {
  const L = LOCOMOTION_TUNING;
  if (crouch) return { crouch: 1 };
  const walk = naturalSpeed(clips, 'walk');
  const jog = clamp01((speed - walk) / Math.max(1e-3, L.jogFullAtSpeed - walk));
  const sprint = sprinting ? clamp01((speed - L.sprintFromSpeed) / (L.sprintFullAtSpeed - L.sprintFromSpeed)) : 0;
  return { walk: 1 - jog, jog: jog * (1 - sprint), sprint: jog * sprint };
}

export function leadFootStanceFraction(leadAhead: number, stanceTravel: number): number {
  const m = LOCOMOTION_TUNING.leadFootStanceMargin;
  const f = stanceTravel > 0 ? 0.5 - leadAhead / stanceTravel : 0.5;
  return Math.min(1 - m, Math.max(m, f));
}

export function headingFor(travelOffAim: number): number {
  const { a, b, weight } = directionPair(travelOffAim);
  return a.yaw + (b.yaw - a.yaw) * weight;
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
  readonly crouch: boolean;
  readonly sprinting: boolean;
  readonly wishing: boolean;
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
  let phase = 0, move = 0, legsOffset = 0, strideLength = 1, standing = Infinity, tierSpeed = 0, slowFor = Infinity;
  const cycle = { x: 0, z: 1, span: 0, duty: 0 };
  let tierWeights: TierWeights = { walk: 1 };
  const contact: Record<FootSide, boolean> = { L: true, R: true };
  const swing: Record<FootSide, number> = { L: -1, R: -1 };
  return {
    contact,
    swing,
    get phase() { return phase; },
    get move() { return move; },
    cycle,
    get legsOffset() { return legsOffset; },
    get tierWeights() { return tierWeights; },
    get strideLength() { return strideLength; },
    advance(dt, I, gait, stances) {
      if (I.speed > L.directionHeldBelowSpeed || (standing > L.sideRestart && I.speed > L.moveStartsAtSpeed)) {
        const dir = wrapAngle(I.moveYaw - I.aimYaw);
        const follow = standing > L.sideRestart ? 1 : 1 - Math.exp(-L.directionRate * dt);
        cycle.x += (Math.sin(dir) - cycle.x) * follow;
        cycle.z += (Math.cos(dir) - cycle.z) * follow;
        legsOffset = headingFor(Math.atan2(cycle.x, cycle.z));
      }
      const moveBySpeed = clamp01((I.speed - L.moveStartsAtSpeed) / L.moveFullOverSpeed);
      slowFor = moveBySpeed >= 1 ? 0 : slowFor + dt;
      move = I.wishing && slowFor < L.wishHoldsStrideSeconds ? 1 : moveBySpeed;
      tierSpeed = standing > L.sideRestart ? I.speed : Math.max(I.speed, tierSpeed - L.tierSpeedFallPerSecond * dt);
      tierWeights = tierWeightsFor(gait, tierSpeed, I.crouch, I.sprinting);
      const timing = strideTiming(Math.atan2(cycle.x, cycle.z), tierWeights);
      strideLength = timing.length;
      cycle.duty = timing.duty;
      cycle.span = timing.length * timing.duty;
      const sideways = Math.abs(cycle.x) > L.sideStart;
      if (move > 0 && sideways && standing > L.sideRestart) {
        phase = (cycle.x > 0 ? 0.5 : 0) + cycle.duty * L.sideSupport;
      } else if (move > 0 && standing > L.standingSecondsThatRestartStride) {
        const stance = I.crouch ? stances?.crouch : stances?.stand;
        const lead = stance ? stance.L.x * cycle.x + stance.L.z * cycle.z : 0;
        phase = cycle.duty * leadFootStanceFraction(lead, cycle.span);
      } else {
        phase = wrap01(phase + I.travelled / strideLength);
      }
      standing = move > 0 ? 0 : standing + dt;
      for (const side of FOOT_SIDES) {
        const t = wrap01(phase + (side === 'L' ? 0 : 0.5));
        contact[side] = t <= cycle.duty;
        swing[side] = contact[side] ? -1 : (t - cycle.duty) / (1 - cycle.duty);
      }
    },
  };
}
