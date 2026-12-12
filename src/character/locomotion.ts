import { wrapAngle } from '../../sim/math.ts';
import { MOVE } from '../../sim/player.ts';
import type * as THREE from 'three';
import { FOOT_SIDES, measureLayeredGait, type ClipGait, type FootContact, type FootSide, type Stance } from './gait.ts';

export const LOCOMOTION_TUNING = {
  moveStartsAtSpeed: 0.14,
  moveFullOverSpeed: 0.85,
  directionHeldBelowSpeed: 0.35,
  maxLegsOffAimRadians: 0.39,
  maxStride: 3.25,
  sprintStride: 3.95,
  sidewaysStride: 2.42,
  crouchStride: 1.54,
  forwardPlant: 0.61,
  sidewaysPlant: 0.35,
  walkDuty: 0.52,
  crouchDuty: 0.42,
  directionRate: 22,
  blendSamples: 5,
  tierSpeedFallPerSecond: 8,
  wishHoldsStrideSeconds: 0.2,
  standingSecondsThatRestartStride: 0.25,
  jogFullAtSpeed: MOVE.backSpeed,
  sprintFromSpeed: MOVE.walkSpeed,
  sprintFullAtSpeed: MOVE.sprintSpeed,
  leadFootStanceMargin: 0.1,
} as const;

export type LocomotionTier = 'walk' | 'jog' | 'sprint' | 'crouch';
export const TIER_NAMES: readonly LocomotionTier[] = ['walk', 'jog', 'sprint', 'crouch'];
export type GaitClips = Readonly<Record<LocomotionTier, ClipGait>>;
export type TierWeights = Partial<Record<LocomotionTier, number>>;
export type BlendPair = 'walkJog' | 'jogSprint';
const BLEND_TIERS: Readonly<Record<BlendPair, readonly [LocomotionTier, LocomotionTier]>> = { walkJog: ['walk', 'jog'], jogSprint: ['jog', 'sprint'] };

export interface GaitTable {
  readonly clips: GaitClips;
  readonly crouch: ClipGait;
  readonly blends: Readonly<Record<BlendPair, readonly ClipGait[]>>;
}

export interface ResolvedGait {
  readonly strideLength: number;
  readonly contacts: Readonly<Record<FootSide, FootContact>>;
}

const wrap01 = (x: number): number => ((x % 1) + 1) % 1;
const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));

export function naturalSpeed(clips: GaitClips, tier: LocomotionTier): number {
  const g = clips[tier];
  return g.strideLength / g.duration;
}

export function clipPhase(clips: GaitClips, tier: LocomotionTier, phase: number): number {
  return wrap01(phase + clips[tier].contacts.L.down);
}

export function measureGaitTable(model: THREE.Object3D, animations: Readonly<Record<LocomotionTier, THREE.AnimationClip>>, clips: GaitClips): GaitTable {
  const layered = (tiers: readonly (readonly [LocomotionTier, number])[]): ClipGait =>
    measureLayeredGait(model, tiers.map(([t, w]) => `${t}*${w.toFixed(2)}`).join('+'), 1, tiers.filter(([, w]) => w > 0).map(([tier, weight]) => ({
      clip: animations[tier],
      weight,
      phaseAt: (p: number) => clipPhase(clips, tier, p),
    })));
  const blend = (pair: BlendPair): ClipGait[] => {
    const [a, b] = BLEND_TIERS[pair];
    const n = LOCOMOTION_TUNING.blendSamples;
    return Array.from({ length: n }, (_, k) => {
      const w = k / (n - 1);
      return layered([[a, 1 - w], [b, w]]);
    });
  };
  return { clips, crouch: layered([['crouch', 1]]), blends: { walkJog: blend('walkJog'), jogSprint: blend('jogSprint') } };
}

export function tierWeightsFor(clips: GaitClips, speed: number, crouch: boolean, sprinting: boolean): TierWeights {
  const L = LOCOMOTION_TUNING;
  if (crouch) return { crouch: 1 };
  const walk = naturalSpeed(clips, 'walk');
  const jog = clamp01((speed - walk) / Math.max(1e-3, L.jogFullAtSpeed - walk));
  const sprint = sprinting ? clamp01((speed - L.sprintFromSpeed) / (L.sprintFullAtSpeed - L.sprintFromSpeed)) : 0;
  return { walk: 1 - jog, jog: jog * (1 - sprint), sprint: jog * sprint };
}

function phaseLerp(a: number, b: number, t: number): number {
  const d = wrap01(b - a + 0.5) - 0.5;
  return wrap01(a + d * t);
}

function lerpGait(a: ClipGait, b: ClipGait, t: number): ResolvedGait {
  const side = (s: FootSide): FootContact => ({
    down: phaseLerp(a.contacts[s].down, b.contacts[s].down, t),
    up: phaseLerp(a.contacts[s].up, b.contacts[s].up, t),
    travel: a.contacts[s].travel + (b.contacts[s].travel - a.contacts[s].travel) * t,
  });
  return { strideLength: a.strideLength + (b.strideLength - a.strideLength) * t, contacts: { L: side('L'), R: side('R') } };
}

export function resolveGait(table: GaitTable, weights: Readonly<TierWeights>): ResolvedGait {
  if ((weights.crouch ?? 0) > 0) return table.crouch;
  const walk = weights.walk ?? 0, jog = weights.jog ?? 0, sprint = weights.sprint ?? 0;
  const pair: BlendPair = sprint > 0 ? 'jogSprint' : 'walkJog';
  const total = walk + jog + sprint;
  if (!(total > 0)) throw new Error('no locomotion tier carries weight');
  const w = pair === 'jogSprint' ? sprint / total : jog / total;
  const samples = table.blends[pair];
  const x = clamp01(w) * (samples.length - 1);
  const i = Math.min(samples.length - 2, Math.floor(x));
  const a = samples[i], b = samples[i + 1];
  if (!a || !b) throw new Error(`gait table has no ${pair} samples`);
  return lerpGait(a, b, x - i);
}

export function leadFootStanceFraction(leadAhead: number, stanceTravel: number): number {
  const m = LOCOMOTION_TUNING.leadFootStanceMargin;
  const f = stanceTravel > 0 ? 0.5 - leadAhead / stanceTravel : 0.5;
  return Math.min(1 - m, Math.max(m, f));
}

export function headingFor(travelOffAim: number): number {
  return Math.sin(travelOffAim) * LOCOMOTION_TUNING.maxLegsOffAimRadians;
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
  advance(dt: number, input: StrideInput, gait: GaitTable, stances: { readonly stand: Stance; readonly crouch: Stance } | null): void;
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
      if (I.speed > L.directionHeldBelowSpeed) {
        const dir = wrapAngle(I.moveYaw - I.aimYaw);
        const follow = standing > L.standingSecondsThatRestartStride ? 1 : 1 - Math.exp(-L.directionRate * dt);
        cycle.x += (Math.sin(dir) - cycle.x) * follow;
        cycle.z += (Math.cos(dir) - cycle.z) * follow;
        legsOffset = headingFor(dir);
      }
      const moveBySpeed = clamp01((I.speed - L.moveStartsAtSpeed) / L.moveFullOverSpeed);
      slowFor = moveBySpeed >= 1 ? 0 : slowFor + dt;
      move = I.wishing && slowFor < L.wishHoldsStrideSeconds ? 1 : moveBySpeed;
      tierSpeed = Math.max(I.speed, tierSpeed - L.tierSpeedFallPerSecond * dt);
      tierWeights = tierWeightsFor(gait.clips, tierSpeed, I.crouch, I.sprinting);
      const resolved = resolveGait(gait, tierWeights);
      const lateral = Math.abs(cycle.x);
      const full = L.maxStride + (L.sprintStride - L.maxStride) * (tierWeights.sprint ?? 0);
      strideLength = I.crouch ? L.crouchStride : Math.min(resolved.strideLength, full + (L.sidewaysStride - full) * lateral);
      cycle.span = Math.min(strideLength * (I.crouch ? L.crouchDuty : L.walkDuty), L.forwardPlant + (L.sidewaysPlant - L.forwardPlant) * lateral);
      cycle.duty = cycle.span / strideLength;
      if (move > 0 && standing > L.standingSecondsThatRestartStride) {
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
