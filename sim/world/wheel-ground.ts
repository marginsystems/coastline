import { strikeCar, type CarState } from '../car.ts';
import { M } from '../dmath.ts';
import { clamp } from '../math.ts';
import { curbHeightAt } from './street-edge.ts';
import { VEHICLES } from './vehicle-contact.ts';
import { groundHeight, type World, type WorldLayout } from './world.ts';

export const WHEEL_GROUND = {
  halfTrack: 0.8,
  halfWheelbase: VEHICLES.coupe.wheelbase / 2,
  liftFrequency: 24,
  liftDamping: 0.54,
  maxLift: 0.44,
  tiltRate: 22,
  maxTilt: 0.24,
  strikeRise: 0.055,
  strikeSpeed: 2.2,
  strikeImpactPerRise: 2.3,
  scrubPerRise: 0.35,
  maxScrub: 0.14,
  yawKickPerRise: 0.62,
  maxYawKick: 0.28,
  dropThump: 0.05,
  thumpGravity: 24,
} as const;

export type WheelHeights = [number, number, number, number];

export interface WheelRide {
  curb: number;
  curbVy: number;
  roll: number;
  curbPitch: number;
  curbStrike: number;
  readonly wheels: WheelHeights;
}

export const WHEEL_LAYOUT: readonly (readonly [x: number, z: number])[] = [
  [WHEEL_GROUND.halfTrack, WHEEL_GROUND.halfWheelbase],
  [-WHEEL_GROUND.halfTrack, WHEEL_GROUND.halfWheelbase],
  [WHEEL_GROUND.halfTrack, -WHEEL_GROUND.halfWheelbase],
  [-WHEEL_GROUND.halfTrack, -WHEEL_GROUND.halfWheelbase],
];

export function createWheelRide(): WheelRide {
  return { curb: 0, curbVy: 0, roll: 0, curbPitch: 0, curbStrike: 0, wheels: [NaN, NaN, NaN, NaN] };
}

export function resetWheelRide(ride: WheelRide): void {
  ride.curb = 0;
  ride.curbVy = 0;
  ride.roll = 0;
  ride.curbPitch = 0;
  ride.curbStrike = 0;
  ride.wheels.fill(NaN);
}

export function wheelPoint(x: number, z: number, yaw: number, localX: number, localZ: number): { x: number; z: number } {
  const sine = M.sin(yaw), cosine = M.cos(yaw);
  return { x: x + localX * cosine + localZ * sine, z: z - localX * sine + localZ * cosine };
}

export function carGroundAt(world: World, x: number, z: number): number {
  const base = groundHeight(world, x, z);
  const curb = curbHeightAt(world, x, z);
  return curb > 0 ? Math.max(base, curb) : base;
}

export function sampleCurbs(world: WorldLayout, x: number, z: number, yaw: number, out: WheelHeights): WheelHeights {
  WHEEL_LAYOUT.forEach(([localX, localZ], i) => {
    const point = wheelPoint(x, z, yaw, localX, localZ);
    out[i] = curbHeightAt(world, point.x, point.z);
  });
  return out;
}

const sampled: WheelHeights = [0, 0, 0, 0];

export function rideCurbs(car: CarState, ride: WheelRide, world: WorldLayout, grounded: boolean, dt: number): number {
  const g = WHEEL_GROUND;
  const [fl, fr, rl, rr] = sampleCurbs(world, car.x, car.z, car.yaw, sampled);
  let thump = 0;
  ride.curbStrike = 0;
  if (grounded) {
    const curbScale = VEHICLES[car.structure?.kind ?? 'coupe'].curbScale;
    let scrub = 0, yawKick = 0;
    sampled.forEach((height, i) => {
      const before = ride.wheels[i] ?? NaN;
      if (Number.isNaN(before)) return;
      const step = height - before;
      const [localX, localZ] = WHEEL_LAYOUT[i] ?? [0, 0];
      if (step > g.strikeRise && car.speed > g.strikeSpeed) {
        const strength = step * car.speed * g.strikeImpactPerRise * curbScale;
        ride.curbStrike = Math.max(ride.curbStrike, strength);
        const point = wheelPoint(0, 0, car.yaw, localX, localZ);
        const reach = M.hypot(point.x, point.z) || 1;
        strikeCar(car, strength, point.x / reach, point.z / reach);
        scrub += step * g.scrubPerRise * curbScale;
        yawKick += Math.sign(localX) * Math.sign(localZ) * step * g.yawKickPerRise * curbScale;
      } else if (-step > g.dropThump) {
        thump = Math.max(thump, Math.sqrt(2 * g.thumpGravity * -step));
      }
    });
    if (scrub > 0) {
      const keep = 1 - Math.min(scrub, g.maxScrub);
      car.vx *= keep;
      car.vz *= keep;
      car.yawRate += clamp(yawKick, -g.maxYawKick, g.maxYawKick) * Math.sign(car.forwardSpeed || 1);
    }
  }
  sampled.forEach((height, i) => { ride.wheels[i] = height; });
  const lift = grounded ? (fl + fr + rl + rr) / 4 : 0;
  const stiffness = g.liftFrequency * g.liftFrequency, damping = 2 * g.liftDamping * g.liftFrequency;
  ride.curbVy += (stiffness * (lift - ride.curb) - damping * ride.curbVy) * dt;
  ride.curb = clamp(ride.curb + ride.curbVy * dt, 0, g.maxLift);
  const blend = 1 - M.exp(-g.tiltRate * dt);
  const roll = grounded ? clamp(M.atan2((fl + rl) - (fr + rr), 4 * g.halfTrack), -g.maxTilt, g.maxTilt) : 0;
  const pitch = grounded ? clamp(-M.atan2((fl + fr) - (rl + rr), 4 * g.halfWheelbase), -g.maxTilt, g.maxTilt) : 0;
  ride.roll += (roll - ride.roll) * blend;
  ride.curbPitch += (pitch - ride.curbPitch) * blend;
  return thump;
}
