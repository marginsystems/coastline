import type { Object3D } from 'three';
import type { CarState } from '../../sim/car.ts';
import { BOARDING, boardProgress, eased } from '../../sim/boarding.ts';
import { damp } from '../../sim/math.ts';
import type { PlayerState } from '../../sim/player.ts';
import type { VehicleKind } from '../../sim/world/vehicle-contact.ts';

interface DoorGeometry {
  readonly hingeX: number;
  readonly hingeZ: number;
  readonly handleOffset: number;
  readonly handleHeight: number;
}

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

const VEHICLE_DOOR_GEOMETRY: Readonly<Partial<Record<VehicleKind, DoorGeometry>>> = {
  coupe: { hingeX: 0.897, hingeZ: 0.812, handleOffset: 1.06, handleHeight: 0.85 },
  gt4rs: { hingeX: 0.94, hingeZ: 0.655, handleOffset: 1.12, handleHeight: 0.68 },
  gts911: { hingeX: 0.86, hingeZ: 0.735, handleOffset: 1.10, handleHeight: 0.73 },
  vantage: { hingeX: 0.93, hingeZ: 0.500, handleOffset: 1.08, handleHeight: 0.76 },
  gt: { hingeX: 0.85, hingeZ: 0.742, handleOffset: 1.10, handleHeight: 0.76 },
  suv: { hingeX: 0.93, hingeZ: 0.905, handleOffset: 0.92, handleHeight: 1.08 },
  supercar: { hingeX: 0.94, hingeZ: 0.725, handleOffset: 1.06, handleHeight: 0.74 },
};

const ON_FOOT_MODE: PlayerState['mode'] = { kind: 'on-foot' };

export type DoorCarPose = Pick<CarState, 'x' | 'z' | 'yaw'>;

export function modeForVehicleDoor(mode: PlayerState['mode'], vehicleId: number): PlayerState['mode'] {
  return 'vehicleId' in mode && mode.vehicleId !== vehicleId ? ON_FOOT_MODE : mode;
}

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

export function doorHandle(angle: number, kind?: VehicleKind) {
  const geom = (kind ? VEHICLE_DOOR_GEOMETRY[kind] : undefined) ?? DRIVER_DOOR;
  return {
    x: geom.hingeX - Math.sin(angle) * geom.handleOffset,
    y: geom.handleHeight,
    z: geom.hingeZ - Math.cos(angle) * geom.handleOffset,
  };
}

export function createDriverDoorMotion(chassis: Object3D) {
  const pivot = chassis.getObjectByName(DRIVER_DOOR.name);
  if (!pivot) return null;
  return {
    pivot,
    reset() {
      pivot.rotation.y = 0;
    },
    update(mode: PlayerState['mode'], car: DoorCarPose, dt: number, held = false) {
      const target = driverDoorTarget(mode, car, held);
      const previous = pivot.rotation.y;
      pivot.rotation.y = Math.abs(target - previous) <= DRIVER_DOOR.restAngle
        ? target
        : damp(previous, target, target < previous ? DRIVER_DOOR.openRate : DRIVER_DOOR.closeRate, dt);
    },
  };
}
