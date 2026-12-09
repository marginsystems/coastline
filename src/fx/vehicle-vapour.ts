import { Vector3 } from 'three';
import type { CarState } from '../../sim/car.ts';
import { clamp, lerp, smoothstep } from '../../sim/math.ts';
import type { CarVisual } from '../world/car-model.ts';
import { between } from '../world/random.ts';
import type { ParticleSpawn } from './particles.ts';

export const VAPOUR_TILE = { rubber: 0, exhaust: 1, spray: 2, dust: 3 } as const;

export const VAPOUR = {
  tileColumns: 2,
  tyreRate: 96,
  dustRate: 26,
  sprayRate: 22,
  slipRange: [0.09, 0.53],
  driftSpeed: [3, 12],
  spinRange: [0.17, 0.86],
  lockSpeed: [4, 16],
  lockShare: 0.48,
  wetSmokeShare: 0.44,
  wetOpacityShare: 0.58,
  smokeColour: [0.39, 0.39, 0.4],
  dustColour: [0.27, 0.22, 0.17],
  sprayColour: [0.43, 0.47, 0.53],
  exhaustColour: [0.52, 0.53, 0.54],
  smokeAlpha: 0.33,
  dustAlpha: 0.24,
  sprayAlpha: 0.13,
  spraySpeed: [11, 45],
  tyreContact: [0.14, 0.13],
  tyreCarry: 0.27,
  tyreJitter: 1.7,
  tyreRise: [0.22, 0.75],
  tyreLife: [1.05, 1.95],
  tyreStartSize: [0.32, 0.61],
  tyreEndSize: [1.65, 3.35],
  dustSizeShare: 0.8,
  dustLifeShare: 0.72,
  sprayContact: [0.5, 0.14],
  sprayCarry: 0.42,
  sprayJitter: 1.5,
  sprayRise: [0.32, 0.84],
  sprayLife: [0.42, 0.73],
  sprayStartSize: 0.43,
  sprayEndSize: 2.3,
  pipeOffset: 0.11,
  exhaustIdleRate: 5.2,
  exhaustLoadRate: 10,
  exhaustShiftPuffs: 2,
  exhaustPulseBaseHz: 3.5,
  exhaustPulseRpmHz: 4.5,
  exhaustPulseBaseline: 0.72,
  exhaustSpeed: [6, 37],
  exhaustFastShare: 0.4,
  exhaustWetLift: 1.28,
  exhaustAlpha: 0.091,
  exhaustJitter: 0.32,
  exhaustCarry: 0.32,
  exhaustJet: [1.15, 2.35],
  exhaustThrottleJet: 0.9,
  exhaustLift: [0.15, 0.43],
  exhaustLife: [0.34, 0.61],
  exhaustStartSize: [0.13, 0.18],
  exhaustEndSize: [0.52, 0.84],
} as const;

interface Traction {
  readonly drifting: boolean;
  readonly slip: number;
  readonly speed: number;
  readonly wheelSpin: number;
  readonly onRoad: boolean;
}

export function tyreSmokeDemand(car: Traction, handbrake: boolean, wetness: number): number {
  if (!car.onRoad) return 0;
  const slide = car.drifting ? smoothstep(...VAPOUR.slipRange, Math.abs(car.slip)) * smoothstep(...VAPOUR.driftSpeed, car.speed) : 0;
  const spin = smoothstep(...VAPOUR.spinRange, car.wheelSpin);
  const lock = handbrake ? VAPOUR.lockShare * smoothstep(...VAPOUR.lockSpeed, car.speed) : 0;
  return Math.max(slide, spin, lock) * lerp(1, VAPOUR.wetSmokeShare, clamp(wetness, 0, 1));
}

export function exhaustOutput(throttle: number, speed: number, boosting: boolean, pulse: number, humidity: number): { rate: number; alpha: number } {
  const load = clamp(throttle, 0, 1);
  const visible = lerp(1, VAPOUR.exhaustFastShare, smoothstep(...VAPOUR.exhaustSpeed, speed));
  const wetLift = lerp(1, VAPOUR.exhaustWetLift, clamp(humidity, 0, 1));
  return {
    rate: boosting ? 0 : (VAPOUR.exhaustIdleRate + load * VAPOUR.exhaustLoadRate) * pulse * visible,
    alpha: boosting ? 0 : VAPOUR.exhaustAlpha * visible * wetLift,
  };
}

export function createPlayerExhaust(spawn: (puff: ParticleSpawn) => void) {
  const point = new Vector3();
  let phase = 0, debt = 0, nextPipe = 0;
  return {
    clear() { debt = 0; },
    shift() { debt += VAPOUR.exhaustShiftPuffs; },
    emit(car: CarState, visual: Pick<CarVisual, 'exhausts' | 'localToWorld'>, throttle: number, rain: number, dt: number) {
      phase = (phase + (VAPOUR.exhaustPulseBaseHz + car.rpm * VAPOUR.exhaustPulseRpmHz) * dt) % 1;
      const pulse = lerp(VAPOUR.exhaustPulseBaseline, 1, Math.sin(phase * Math.PI * 2) * 0.5 + 0.5);
      const exhaust = exhaustOutput(throttle, car.speed, car.boosting, pulse, rain);
      debt = car.boosting ? 0 : debt + exhaust.rate * dt;
      while (debt >= 1) {
        debt -= 1;
        const pipe = visual.exhausts[nextPipe % visual.exhausts.length];
        if (!pipe) break;
        nextPipe = (nextPipe + 1) % visual.exhausts.length;
        visual.localToWorld(pipe.x, pipe.y, pipe.z - VAPOUR.pipeOffset, point);
        const back = between(Math.random, ...VAPOUR.exhaustJet) + throttle * VAPOUR.exhaustThrottleJet;
        spawn({
          x: point.x, y: point.y, z: point.z,
          vx: car.vx * VAPOUR.exhaustCarry - Math.sin(car.yaw) * back + between(Math.random, -VAPOUR.exhaustJitter, VAPOUR.exhaustJitter),
          vy: between(Math.random, ...VAPOUR.exhaustLift),
          vz: car.vz * VAPOUR.exhaustCarry - Math.cos(car.yaw) * back + between(Math.random, -VAPOUR.exhaustJitter, VAPOUR.exhaustJitter),
          life: between(Math.random, ...VAPOUR.exhaustLife),
          startSize: between(Math.random, ...VAPOUR.exhaustStartSize), endSize: between(Math.random, ...VAPOUR.exhaustEndSize),
          colour: VAPOUR.exhaustColour, alpha: exhaust.alpha, tile: VAPOUR_TILE.exhaust,
        });
      }
    },
  };
}
