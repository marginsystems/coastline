import { lerp, smoothstep } from '../../sim/math.ts';
import { between } from '../world/random.ts';
import type { ParticleSpawn } from './particles.ts';
import { exhaustOutput, VAPOUR, VAPOUR_TILE } from './vehicle-vapour.ts';

const EXHAUST = {
  maxCars: 5,
  fadeFrom: 0.52,
  rateShare: 0.67,
  edgeRateShare: 0.6,
  opacityShare: 0.83,
  defaultPipeAcrossShare: -0.43,
  pipeHeight: 0.27,
  pipeBehind: 0.11,
  maxCarrySpeed: 32,
} as const;

export type Tailpipe = readonly [x: number, y: number, z: number];

export function trafficTailpipe(halfWidth: number, rear: number): Tailpipe {
  return [halfWidth * EXHAUST.defaultPipeAcrossShare, EXHAUST.pipeHeight, rear - EXHAUST.pipeBehind];
}

export interface ExhaustPose {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly speed: number;
  readonly pitch?: number;
  readonly axle?: { readonly halfTrack: number; readonly rear: number; readonly front: number };
}

export type ExhaustKey = object | string;
export type OfferExhaust = (key: ExhaustKey, pose: ExhaustPose, pipe: Tailpipe) => void;

interface Candidate {
  readonly key: ExhaustKey;
  readonly pose: ExhaustPose;
  readonly pipe: Tailpipe;
  readonly distance2: number;
}

export function createNearExhaust(spawn: (puff: ParticleSpawn) => void, random: () => number = Math.random) {
  const candidates: Candidate[] = [];
  const debts = new Map<ExhaustKey, number>();
  let viewX = 0, viewZ = 0, reach = 0;

  return {
    get nearby(): readonly Candidate[] { return candidates; },
    begin(x: number, z: number, metres: number) {
      viewX = x;
      viewZ = z;
      reach = metres;
      candidates.length = 0;
    },
    offer(key: ExhaustKey, pose: ExhaustPose, pipe: Tailpipe) {
      if (reach <= 0) return;
      const distance2 = (pose.x - viewX) ** 2 + (pose.z - viewZ) ** 2;
      if (distance2 >= reach * reach) return;
      const tail = candidates[candidates.length - 1];
      if (tail && candidates.length >= EXHAUST.maxCars && distance2 >= tail.distance2) return;
      const slot = candidates.findIndex((other) => other.distance2 > distance2);
      if (slot < 0) candidates.push({ key, pose, pipe, distance2 });
      else candidates.splice(slot, 0, { key, pose, pipe, distance2 });
      if (candidates.length > EXHAUST.maxCars) candidates.pop();
    },
    emit(dt: number, humidity: number) {
      for (const key of debts.keys()) {
        if (!candidates.some((candidate) => candidate.key === key)) debts.delete(key);
      }
      for (const { key, pose, pipe, distance2 } of candidates) {
        const distance = Math.sqrt(distance2);
        const visibility = 1 - smoothstep(reach * EXHAUST.fadeFrom, reach, distance);
        const speed = Math.min(EXHAUST.maxCarrySpeed, Math.abs(pose.speed));
        const output = exhaustOutput(0, speed, false, 1, humidity);
        const debt = (debts.get(key) ?? random()) + dt * output.rate * EXHAUST.rateShare * lerp(EXHAUST.edgeRateShare, 1, visibility);
        debts.set(key, debt % 1);
        if (debt < 1) continue;
        const fx = Math.sin(pose.yaw), fz = Math.cos(pose.yaw);
        const pitch = pose.pitch ?? 0, cp = Math.cos(pitch), sp = Math.sin(pitch);
        const behind = pipe[2] * cp + pipe[1] * sp;
        const movement = Math.sign(pose.speed) * speed * VAPOUR.exhaustCarry - between(random, ...VAPOUR.exhaustJet);
        spawn({
          x: pose.x + pipe[0] * fz + behind * fx,
          y: pose.y + pipe[1] * cp - pipe[2] * sp,
          z: pose.z - pipe[0] * fx + behind * fz,
          vx: fx * movement, vy: between(random, ...VAPOUR.exhaustLift), vz: fz * movement,
          life: between(random, ...VAPOUR.exhaustLife),
          startSize: between(random, ...VAPOUR.exhaustStartSize), endSize: between(random, ...VAPOUR.exhaustEndSize),
          colour: VAPOUR.exhaustColour, alpha: output.alpha * EXHAUST.opacityShare * visibility, tile: VAPOUR_TILE.exhaust,
        });
      }
    },
    clear() {
      candidates.length = 0;
      debts.clear();
    },
  };
}
