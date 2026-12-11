import { clamp } from './math.ts';

export const SUSPENSION = {
  stock: { frequency: 11, damping: 0.67, loadShare: 1 },
  sport: { frequency: 16, damping: 0.85, loadShare: 0.66 },
  tyre: { frequency: 34, damping: 0.9 },
  pitchPerAccel: 0.0052,
  rollPerAccel: 0.0075,
  pitchLimit: 0.075,
  rollLimit: 0.097,
  averageOffset: 0.48,
  longitudinalHeave: 0.0015,
  lateralHeave: 0.0008,
  axleOffset: 0.17,
  trackOffset: 0.34,
  wheelDroop: -0.075,
  wheelBump: 0.115,
  landingSpeedLimit: 10,
  landingImpulse: 0.14,
  landingPitchImpulse: 0.033,
  maxHeave: 0.12,
  tarmacRipple: 0.007,
  roughRipple: 0.018,
  rippleWave: [2.6, 1.9],
  rippleStartSpeed: 2.4,
  rippleFullSpeed: 16,
} as const;

export interface WheelFootprint { readonly x: number; readonly z: number; readonly rear: boolean }

export interface RideSample {
  readonly grounded: boolean;
  readonly landingSpeed: number;
  readonly sport: boolean;
  readonly offsets: Float32Array;
}

interface Axis { x: number; v: number }
interface Spring { readonly frequency: number; readonly damping: number }

const axis = (): Axis => ({ x: 0, v: 0 });

export function createSuspension(wheels: readonly WheelFootprint[]) {
  const heave = axis(), pitch = axis(), roll = axis();
  const travel = wheels.map(axis);
  return { heave, pitch, roll, travel, wheels };
}

export type Suspension = ReturnType<typeof createSuspension>;

export function resetSuspension({ heave, pitch, roll, travel }: Suspension): void {
  heave.x = heave.v = pitch.x = pitch.v = roll.x = roll.v = 0;
  for (const wheel of travel) wheel.x = wheel.v = 0;
}

function spring(value: Axis, goal: number, { frequency, damping }: Spring, dt: number): void {
  const decay = frequency * damping;
  const oscillation = frequency * Math.sqrt(1 - damping * damping);
  const displacement = value.x - goal;
  const tangent = (value.v + decay * displacement) / oscillation;
  const c = Math.cos(oscillation * dt), s = Math.sin(oscillation * dt), envelope = Math.exp(-decay * dt);
  const remaining = displacement * c + tangent * s;
  value.x = goal + envelope * remaining;
  value.v = envelope * (oscillation * (tangent * c - displacement * s) - decay * remaining);
}

interface Load {
  readonly longAccel: number;
  readonly latAccel: number;
  readonly speed: number;
  readonly distance: number;
  readonly onRoad: boolean;
}

export function stepSuspension(state: Suspension, load: Load, dt: number, ride?: RideSample): void {
  if (dt <= 0) return;
  const { heave, pitch, roll, travel, wheels } = state;
  const setup = ride?.sport ? SUSPENSION.sport : SUSPENSION.stock;
  const grounded = ride?.grounded ?? true;
  const touchdown = clamp(ride?.landingSpeed ?? 0, 0, SUSPENSION.landingSpeedLimit);
  heave.v -= touchdown * SUSPENSION.landingImpulse;
  pitch.v += touchdown * SUSPENSION.landingPitchImpulse;

  let average = 0, axle = 0, across = 0;
  const motion = clamp((load.speed - SUSPENSION.rippleStartSpeed) / (SUSPENSION.rippleFullSpeed - SUSPENSION.rippleStartSpeed), 0, 1);
  const amplitude = motion * (load.onRoad ? SUSPENSION.tarmacRipple : SUSPENSION.roughRipple);
  for (const [i, wheel] of wheels.entries()) {
    const springTravel = travel[i];
    if (!springTravel) continue;
    const ripple = amplitude * Math.sin((load.distance + wheel.z) * SUSPENSION.rippleWave[0] + wheel.x * SUSPENSION.rippleWave[1]);
    const height = (ride?.offsets[i] ?? 0) + ripple;
    const target = grounded ? clamp(height, SUSPENSION.wheelDroop, SUSPENSION.wheelBump) : SUSPENSION.wheelDroop;
    spring(springTravel, target, SUSPENSION.tyre, dt);
    const contact = grounded ? springTravel.x : 0;
    average += contact;
    axle += wheel.rear ? contact : -contact;
    across += Math.sign(wheel.x) * contact;
  }
  const count = Math.max(1, wheels.length);
  const support = grounded ? setup.loadShare : 0;
  const push = grounded ? Math.abs(load.longAccel) * SUSPENSION.longitudinalHeave + Math.abs(load.latAccel) * SUSPENSION.lateralHeave : 0;
  spring(heave, SUSPENSION.averageOffset * average / count - push * setup.loadShare, setup, dt);
  spring(pitch, clamp(-load.longAccel * SUSPENSION.pitchPerAccel * support + SUSPENSION.axleOffset * axle / count,
    -SUSPENSION.pitchLimit, SUSPENSION.pitchLimit), setup, dt);
  spring(roll, clamp(load.latAccel * SUSPENSION.rollPerAccel * support + SUSPENSION.trackOffset * across / count,
    -SUSPENSION.rollLimit, SUSPENSION.rollLimit), setup, dt);
  heave.x = clamp(heave.x, -SUSPENSION.maxHeave, SUSPENSION.maxHeave);
}

export function wheelRoadOffset(wheelZ: number, bodyY: number, bodyPitch: number, roadY: number, wheelX = 0, bodyRoll = 0): number {
  const pitchCos = Math.cos(bodyPitch);
  return (roadY - bodyY + Math.sin(bodyPitch) * wheelZ - Math.sin(bodyRoll) * pitchCos * wheelX) / (pitchCos * Math.cos(bodyRoll));
}
