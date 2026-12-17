import { clamp } from './math.ts';
import type { VehicleKind } from './world/vehicle-contact.ts';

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

export const VEHICLE_SUSPENSION: Record<VehicleKind, { readonly rollScale: number; readonly pitchScale: number; readonly freqScale: number; readonly dampScale: number }> = {
  coupe: { rollScale: 1, pitchScale: 1, freqScale: 1, dampScale: 1 },
  vantage: { rollScale: 0.66, pitchScale: 0.72, freqScale: 1.32, dampScale: 1.14 },
  gt4rs: { rollScale: 0.52, pitchScale: 0.62, freqScale: 1.48, dampScale: 1.18 },
  gts911: { rollScale: 0.60, pitchScale: 0.68, freqScale: 1.38, dampScale: 1.15 },
  gt: { rollScale: 0.72, pitchScale: 0.78, freqScale: 1.25, dampScale: 1.12 },
  suv: { rollScale: 1.85, pitchScale: 1.55, freqScale: 0.72, dampScale: 0.85 },
  supercar: { rollScale: 0.55, pitchScale: 0.65, freqScale: 1.45, dampScale: 1.15 },
  sedan: { rollScale: 1.35, pitchScale: 1.3, freqScale: 0.82, dampScale: 0.88 },
  cruiser: { rollScale: 1.15, pitchScale: 1.1, freqScale: 0.95, dampScale: 1 },
  ambulance: { rollScale: 2.1, pitchScale: 1.75, freqScale: 0.65, dampScale: 0.8 },
  jet: { rollScale: 0.35, pitchScale: 0.45, freqScale: 1.6, dampScale: 1.25 },
  cart: { rollScale: 1.55, pitchScale: 1.45, freqScale: 1.35, dampScale: 0.72 },
  banana: { rollScale: 1.1, pitchScale: 0.95, freqScale: 1.15, dampScale: 0.92 },
  duck: { rollScale: 1.95, pitchScale: 1.65, freqScale: 0.68, dampScale: 0.76 },
  ufo: { rollScale: 0.3, pitchScale: 0.3, freqScale: 1.8, dampScale: 1.3 },
  couch: { rollScale: 2.1, pitchScale: 1.85, freqScale: 0.62, dampScale: 0.68 },
} as const;

export interface WheelFootprint { readonly x: number; readonly z: number; readonly rear: boolean }

export interface RideSample {
  readonly grounded: boolean;
  readonly landingSpeed: number;
  readonly sport: boolean;
  readonly offsets: Float32Array;
  readonly kind?: VehicleKind;
  readonly rapierDriven?: boolean;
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
  readonly structure?: { readonly kind: VehicleKind };
}

export function stepSuspension(state: Suspension, load: Load, dt: number, ride?: RideSample): void {
  if (dt <= 0) return;
  const { heave, pitch, roll, travel, wheels } = state;
  const baseSetup = ride?.sport ? SUSPENSION.sport : SUSPENSION.stock;
  const body = VEHICLE_SUSPENSION[ride?.kind ?? load.structure?.kind ?? 'coupe'];
  const setup = body.freqScale === 1 && body.dampScale === 1
    ? baseSetup
    : { frequency: baseSetup.frequency * body.freqScale, damping: clamp(baseSetup.damping * body.dampScale, 0.35, 0.96), loadShare: baseSetup.loadShare };
  const grounded = ride?.grounded ?? true;
  const rapier = ride?.rapierDriven === true;
  const touchdown = rapier ? 0 : clamp(ride?.landingSpeed ?? 0, 0, SUSPENSION.landingSpeedLimit);
  heave.v -= touchdown * SUSPENSION.landingImpulse;
  pitch.v += touchdown * SUSPENSION.landingPitchImpulse;

  let average = 0, axle = 0, across = 0;
  const motion = clamp((load.speed - SUSPENSION.rippleStartSpeed) / (SUSPENSION.rippleFullSpeed - SUSPENSION.rippleStartSpeed), 0, 1);
  const amplitude = rapier ? 0 : motion * (load.onRoad ? SUSPENSION.tarmacRipple : SUSPENSION.roughRipple);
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
  const heaveGoal = rapier ? 0 : SUSPENSION.averageOffset * average / count - push * setup.loadShare;
  spring(heave, heaveGoal, setup, dt);
  const pitchLimit = SUSPENSION.pitchLimit * Math.max(1, body.pitchScale);
  const rollLimit = SUSPENSION.rollLimit * Math.max(1, body.rollScale);
  const loadPitch = -load.longAccel * SUSPENSION.pitchPerAccel * body.pitchScale * support;
  const loadRoll = load.latAccel * SUSPENSION.rollPerAccel * body.rollScale * support;
  const pitchGoal = rapier ? loadPitch * 0.4 : loadPitch + SUSPENSION.axleOffset * axle / count;
  const rollGoal = rapier ? loadRoll * 0.45 : loadRoll + SUSPENSION.trackOffset * across / count;
  spring(pitch, clamp(pitchGoal, -pitchLimit, pitchLimit), setup, dt);
  spring(roll, clamp(rollGoal, -rollLimit, rollLimit), setup, dt);
  heave.x = clamp(heave.x, -SUSPENSION.maxHeave, SUSPENSION.maxHeave);
}

export function wheelRoadOffset(wheelZ: number, bodyY: number, bodyPitch: number, roadY: number, wheelX = 0, bodyRoll = 0): number {
  const pitchCos = Math.cos(bodyPitch);
  return (roadY - bodyY + Math.sin(bodyPitch) * wheelZ - Math.sin(bodyRoll) * pitchCos * wheelX) / (pitchCos * Math.cos(bodyRoll));
}
