import type { Object3D } from 'three';
import type { CarState } from '../../sim/car.ts';
import { BOARDING, boardProgress, eased } from '../../sim/boarding.ts';
import { damp } from '../../sim/math.ts';
import type { PlayerState } from '../../sim/player.ts';

const DRIVER_DOOR = {
  name: 'DriverDoorPivot',
  open: -1.36,
  exitOpenProgress: 0.37,
  enterCloseFrom: 0.74,
  enterCloseEnd: 0.95,
  hingeX: 0.897,
  hingeZ: 0.812,
  handleOffset: 1.06,
  handleHeight: 0.85,
  closeRate: 11,
  openRate: 36,
  restAngle: 0.001,
} as const;

export type DoorCarPose = Pick<CarState, 'x' | 'z' | 'yaw'>;

export function driverDoorTarget(mode: PlayerState['mode'], car: DoorCarPose, held = false): number {
  if (mode.kind === 'exiting-vehicle') {
    const lateral = (mode.exitX - car.x) * Math.cos(car.yaw) - (mode.exitZ - car.z) * Math.sin(car.yaw);
    if (lateral <= 0) return 0;
    return DRIVER_DOOR.open * eased(mode.progress / DRIVER_DOOR.exitOpenProgress);
  }
  if (mode.kind === 'entering-vehicle' && mode.phase === 'board') {
    const bp = boardProgress(mode);
    const open = eased((bp - BOARDING.openFrom) / (BOARDING.boardSlideStart - BOARDING.openFrom));
    const close = mode.retreat ? 0 : eased((bp - DRIVER_DOOR.enterCloseFrom) / (DRIVER_DOOR.enterCloseEnd - DRIVER_DOOR.enterCloseFrom));
    return DRIVER_DOOR.open * open * (1 - close);
  }
  return held ? DRIVER_DOOR.open : 0;
}

export function doorHandle(angle: number) {
  return {
    x: DRIVER_DOOR.hingeX - Math.sin(angle) * DRIVER_DOOR.handleOffset,
    y: DRIVER_DOOR.handleHeight,
    z: DRIVER_DOOR.hingeZ - Math.cos(angle) * DRIVER_DOOR.handleOffset,
  };
}

export function createDriverDoorMotion(chassis: Object3D) {
  const pivot = chassis.getObjectByName(DRIVER_DOOR.name);
  if (!pivot) return null;
  return {
    pivot,
    update(mode: PlayerState['mode'], car: DoorCarPose, dt: number, held = false) {
      const target = driverDoorTarget(mode, car, held);
      const previous = pivot.rotation.y;
      pivot.rotation.y = Math.abs(target - previous) <= DRIVER_DOOR.restAngle
        ? target
        : damp(previous, target, target < previous ? DRIVER_DOOR.openRate : DRIVER_DOOR.closeRate, dt);
    },
  };
}
