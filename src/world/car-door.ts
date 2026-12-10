import type { Object3D } from 'three';
import type { CarState } from '../../sim/car.ts';
import { clamp, damp } from '../../sim/math.ts';
import type { PlayerState } from '../../sim/player.ts';

const DRIVER_DOOR = {
  name: 'DriverDoorPivot',
  open: -1.36,
  exitOpenProgress: 0.37,
  approachOpenFrom: 0.82,
  approachOpenShare: 0.3,
  boardOpenProgress: 0.26,
  closeRate: 11,
  restAngle: 0.001,
} as const;

type DoorCarPose = Pick<CarState, 'x' | 'z' | 'yaw'>;

function easedProgress(t: number): number {
  const p = clamp(t, 0, 1);
  return p * p * (3 - 2 * p);
}

export function driverDoorTarget(mode: PlayerState['mode'], car: DoorCarPose): number {
  if (mode.kind === 'exiting-vehicle') {
    const lateral = (mode.exitX - car.x) * Math.cos(car.yaw) - (mode.exitZ - car.z) * Math.sin(car.yaw);
    if (lateral <= 0) return 0;
    return DRIVER_DOOR.open * easedProgress(mode.progress / DRIVER_DOOR.exitOpenProgress);
  }
  if (mode.kind === 'entering-vehicle') {
    const { approachOpenFrom, approachOpenShare } = DRIVER_DOOR;
    const share = mode.phase === 'approach'
      ? easedProgress((mode.progress - approachOpenFrom) / (1 - approachOpenFrom)) * approachOpenShare
      : approachOpenShare + (1 - approachOpenShare) * easedProgress(mode.progress / DRIVER_DOOR.boardOpenProgress);
    return DRIVER_DOOR.open * share;
  }
  return 0;
}

export function createDriverDoorMotion(chassis: Object3D) {
  const pivot = chassis.getObjectByName(DRIVER_DOOR.name);
  if (!pivot) return null;
  return {
    pivot,
    update(mode: PlayerState['mode'], car: DoorCarPose, dt: number) {
      const target = driverDoorTarget(mode, car);
      const previous = pivot.rotation.y;
      pivot.rotation.y = target - previous <= DRIVER_DOOR.restAngle
        ? target
        : damp(previous, target, DRIVER_DOOR.closeRate, dt);
    },
  };
}
