import type { CarState } from '../car.ts';
import { DT } from '../clock.ts';
import { M } from '../dmath.ts';
import { clamp } from '../math.ts';
import { looseMass, looseResting, LOOSE_PROPS, looseShapes, type Knockable, type LooseMotion } from './loose-props.ts';
import { horizontalFootprint, type OrientedBox } from './oriented-box.ts';
import { obbOverlap, VEHICLES } from './vehicle-contact.ts';
import { WHEEL_LAYOUT, wheelPoint, type WheelHeights } from './wheel-ground.ts';
import type { World } from './world.ts';

export const ROLL_OVER = {
  clearance: 0.34,
  maxBump: 0.14,
  tyreReach: 0.12,
  reach: 12,
  wakeSpeed: 3,
  dragShare: 0.32,
  redragShare: 0.16,
  fullDragMass: 40,
  spinPerOffset: 4.5,
  spinPerSpeed: 0.28,
} as const;

interface Underfoot {
  readonly prop: Knockable;
  readonly motion: LooseMotion;
  readonly solid: OrientedBox;
  readonly height: number;
}

export function passesUnder(prop: Knockable, motion: LooseMotion | undefined, solid: OrientedBox, bottom: number, clearance: number): boolean {
  return motion !== undefined && motion.topples && solid.bounds.maxY - Math.max(bottom, motion.grade ?? prop.y) <= clearance;
}

function* propsUnder(world: World, car: CarState, bottom: number): Iterable<Underfoot> {
  for (const [prop, motion] of world.looseMotions) {
    if (!motion.topples) continue;
    if (Math.abs(motion.x - car.x) > ROLL_OVER.reach || Math.abs(motion.z - car.z) > ROLL_OVER.reach) continue;
    for (const solid of looseShapes(prop, motion)) {
      if (passesUnder(prop, motion, solid, bottom, ROLL_OVER.clearance)) {
        yield { prop, motion, solid, height: solid.bounds.maxY - (motion.grade ?? prop.y) };
      }
    }
  }
}

export function propBumps(world: World, car: CarState, heights: WheelHeights): void {
  const sweep = car.speed * DT / 2;
  for (const { solid, height } of propsUnder(world, car, 0)) {
    const { x, z, yaw, halfWidth, halfLength } = horizontalFootprint(solid);
    const sin = M.sin(yaw), cos = M.cos(yaw);
    WHEEL_LAYOUT.forEach(([localX, localZ], i) => {
      const point = wheelPoint(car.x, car.z, car.yaw, localX, localZ);
      const dx = point.x - x, dz = point.z - z;
      const across = Math.abs(dx * cos - dz * sin), along = Math.abs(dx * sin + dz * cos);
      const reachAcross = halfWidth + ROLL_OVER.tyreReach + sweep * Math.abs(M.sin(car.yaw - yaw));
      const reachAlong = halfLength + ROLL_OVER.tyreReach + sweep * Math.abs(M.cos(car.yaw - yaw));
      if (across < reachAcross && along < reachAlong) heights[i] = (heights[i] ?? 0) + Math.min(height, ROLL_OVER.maxBump);
    });
  }
}

export function dragUnderCar(world: World, car: CarState, bottom: number): void {
  const speed = M.hypot(car.vx, car.vz);
  if (speed < ROLL_OVER.wakeSpeed) return;
  const { mass, halfWidth, halfLength } = VEHICLES[car.structure?.kind ?? 'coupe'];
  const dx = car.vx / speed, dz = car.vz / speed;
  const caught = new Map<Knockable, Underfoot>();
  for (const under of propsUnder(world, car, bottom)) {
    if (caught.has(under.prop)) continue;
    const foot = horizontalFootprint(under.solid);
    if (obbOverlap(car.x, car.z, car.yaw, halfWidth, halfLength, foot.x, foot.z, foot.yaw, foot.halfWidth, foot.halfLength)) caught.set(under.prop, under);
  }
  for (const [prop, { motion, solid }] of caught) {
    const propMass = looseMass(prop);
    const grab = Math.min(1, ROLL_OVER.fullDragMass / propMass);
    const along = motion.vx * dx + motion.vz * dz;
    if (along >= speed * ROLL_OVER.redragShare * grab) continue;
    const gain = Math.min(speed * ROLL_OVER.dragShare * grab, LOOSE_PROPS.maxLaunch) - along;
    const offset = clamp(((solid.centre.x - car.x) * dz - (solid.centre.z - car.z) * dx) / halfWidth, -1, 1);
    const twist = -(Math.sign(offset) || 1) * (ROLL_OVER.spinPerOffset * Math.abs(offset) + ROLL_OVER.spinPerSpeed * speed * grab);
    world.looseMotions.set(prop, {
      ...motion, replicated: false, revision: motion.revision + 1,
      vx: motion.vx + dx * gain, vz: motion.vz + dz * gain,
      spin: looseResting(motion) ? clamp(twist, -LOOSE_PROPS.maxSpin, LOOSE_PROPS.maxSpin) : motion.spin,
    });
    const loss = gain * propMass / mass;
    car.vx -= dx * loss;
    car.vz -= dz * loss;
  }
}
