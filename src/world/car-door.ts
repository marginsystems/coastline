import * as THREE from 'three';
import type { CarState } from '../../sim/car.ts';
import { BOARDING, boardProgress, eased } from '../../sim/boarding.ts';
import { damp } from '../../sim/math.ts';
import type { DoorSide, PlayerState } from '../../sim/player.ts';
import type { VehicleKind } from '../../sim/world/vehicle-contact.ts';
import { clipDriverDoorGeometry } from './door-clip.ts';
import type { DoorPanelBounds } from './open-world/fleet-doors.ts';
import { yieldFrame } from '../boot-progress.ts';

interface DoorGeometry {
  readonly hingeX: number;
  readonly hingeZ: number;
  readonly handleOffset: number;
  readonly handleHeight: number;
}

const DRIVER_DOOR = {
  name: 'DriverDoorPivot',
  passengerName: 'PassengerDoorPivot',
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
const DOOR_SKIP_NAME = /^(Wheel|CAD_|CarLightbar|Exhaust)/;
const DOOR_SKIP_MAT = /^(Tyre|Tire|Rim|Brake|Caliper|Disc|Headlight|Taillight|Lamps|Decal|Cargo)/i;

export type DoorCarPose = Pick<CarState, 'x' | 'z' | 'yaw'>;

export function modeForVehicleDoor(mode: PlayerState['mode'], vehicleId: number): PlayerState['mode'] {
  return 'vehicleId' in mode && mode.vehicleId !== vehicleId ? ON_FOOT_MODE : mode;
}

export function driverDoorTarget(mode: PlayerState['mode'], car: DoorCarPose, held = false): number {
  return doorTarget(mode, car, 1, held);
}

export function doorTarget(mode: PlayerState['mode'], car: DoorCarPose, side: DoorSide, held = false): number {
  if (mode.kind === 'exiting-vehicle') {
    const lateral = (mode.exitX - car.x) * Math.cos(car.yaw) - (mode.exitZ - car.z) * Math.sin(car.yaw);
    if (side * lateral <= 0) return 0;
    return DRIVER_DOOR.open * eased(mode.progress / DRIVER_DOOR.exitOpenProgress);
  }
  if (mode.kind === 'entering-vehicle' && mode.side !== side) return held ? DRIVER_DOOR.open : 0;
  if (mode.kind === 'entering-vehicle' && mode.phase === 'eject') {
    return DRIVER_DOOR.open * eased(mode.progress / BOARDING.ejectOpenEnd);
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

function bodyBounds(chassis: THREE.Object3D): THREE.Box3 {
  const paintBox = new THREE.Box3();
  const meshBox = new THREE.Box3();
  chassis.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const mats = Array.isArray(child.material) ? child.material : [child.material];
    if (!mats.some((m) => m.name === 'Body' || m.name === 'Paint')) return;
    meshBox.setFromObject(child);
    if (!meshBox.isEmpty()) paintBox.union(meshBox);
  });
  return paintBox.isEmpty() ? new THREE.Box3().setFromObject(chassis) : paintBox;
}

export function computeDoorPanelBounds(
  chassis: THREE.Object3D,
  wheels?: readonly { readonly x: number; readonly z: number; readonly rear: boolean }[],
): DoorPanelBounds | null {
  chassis.updateMatrixWorld(true);
  const box = bodyBounds(chassis);
  if (box.isEmpty()) return null;
  const maxX = Math.max(0.7, box.max.x);
  const maxY = Math.max(1.0, box.max.y);
  const length = box.max.z - box.min.z;
  const fourDoor = length > 4.65;
  let frontZ = fourDoor ? 0.84 : box.max.z * 0.34;
  let rearZ = fourDoor ? -0.22 : -0.5;
  if (wheels && wheels.length >= 2) {
    const fronts = wheels.filter((w) => !w.rear);
    const rears = wheels.filter((w) => w.rear);
    if (fronts.length > 0 && rears.length > 0) {
      const fAvg = fronts.reduce((sum, w) => sum + w.z, 0) / fronts.length;
      const rAvg = rears.reduce((sum, w) => sum + w.z, 0) / rears.length;
      frontZ = Math.min(fAvg - (fourDoor ? 0.42 : 0.44), fourDoor ? 0.86 : 0.74);
      rearZ = fourDoor ? Math.max(-0.24, rAvg + 0.96) : Math.max(-0.56, rAvg + 0.62);
    }
  }
  if (frontZ - rearZ < 0.6) {
    frontZ = 0.72;
    rearZ = -0.24;
  }
  return {
    side: maxX * 0.6,
    sill: Math.max(0.24, box.min.y + 0.14),
    roof: maxY - 0.05,
    rear: rearZ,
    front: frontZ,
    hingeX: maxX * 0.92,
    hingeZ: frontZ,
  };
}

function meshEligibleForDoor(mesh: THREE.Mesh): boolean {
  if (DOOR_SKIP_NAME.test(mesh.name)) return false;
  const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  if (mats.length !== 1) return false;
  const mat = mats[0];
  return Boolean(mat && !DOOR_SKIP_MAT.test(mat.name));
}

function insideDoorPivot(mesh: THREE.Object3D): boolean {
  for (let node = mesh.parent; node; node = node.parent) {
    if (node.name === DRIVER_DOOR.name || node.name === DRIVER_DOOR.passengerName) return true;
  }
  return false;
}

export function extractProceduralDriverDoor(
  chassis: THREE.Object3D,
  wheels?: readonly { readonly x: number; readonly z: number; readonly rear: boolean }[],
): THREE.Object3D | null {
  return extractProceduralDoor(chassis, 1, wheels);
}

export function extractProceduralDoor(
  chassis: THREE.Object3D,
  side: DoorSide,
  wheels?: readonly { readonly x: number; readonly z: number; readonly rear: boolean }[],
): THREE.Object3D | null {
  const name = side > 0 ? DRIVER_DOOR.name : DRIVER_DOOR.passengerName;
  const existing = chassis.getObjectByName(name);
  if (existing) return existing;
  const bounds = computeDoorPanelBounds(chassis, wheels);
  if (!bounds) return null;

  chassis.updateMatrixWorld(true);
  const chassisInv = new THREE.Matrix4().copy(chassis.matrixWorld).invert();
  const toChassis = new THREE.Matrix4();
  const mirror = new THREE.Matrix4().makeScale(-1, 1, 1);
  const pivot = new THREE.Group();
  pivot.name = name;
  pivot.position.set(side * bounds.hingeX, 0, bounds.hingeZ);
  const offsetGroup = new THREE.Group();
  offsetGroup.position.set(-side * bounds.hingeX, 0, -bounds.hingeZ);
  pivot.add(offsetGroup);

  const candidates: THREE.Mesh[] = [];
  chassis.traverse((child) => {
    if (child instanceof THREE.Mesh && meshEligibleForDoor(child) && !insideDoorPivot(child)) candidates.push(child);
  });

  const meshInv = new THREE.Matrix4();
  let extracted = 0;
  for (const mesh of candidates) {
    toChassis.multiplyMatrices(chassisInv, mesh.matrixWorld);
    const localGeo = mesh.geometry.clone().applyMatrix4(toChassis);
    if (side < 0) localGeo.applyMatrix4(mirror);
    const clipped = clipDriverDoorGeometry(localGeo, bounds);
    if (!clipped.door) {
      localGeo.dispose();
      continue;
    }
    if (side < 0) {
      clipped.door.applyMatrix4(mirror);
      clipped.rest?.applyMatrix4(mirror);
    }
    if (clipped.rest) {
      meshInv.copy(toChassis).invert();
      clipped.rest.applyMatrix4(meshInv);
      mesh.geometry = clipped.rest;
    } else {
      mesh.visible = false;
    }
    const doorMesh = new THREE.Mesh(clipped.door, mesh.material);
    doorMesh.name = `${mesh.name || 'Door'}_${side > 0 ? 'DriverDoor' : 'PassengerDoor'}`;
    doorMesh.castShadow = mesh.castShadow;
    doorMesh.receiveShadow = mesh.receiveShadow;
    offsetGroup.add(doorMesh);
    localGeo.dispose();
    extracted++;
  }

  if (extracted === 0) return null;
  chassis.add(pivot);
  return pivot;
}

export function createDriverDoorMotion(
  chassis: THREE.Object3D,
  wheels?: readonly { readonly x: number; readonly z: number; readonly rear: boolean }[],
) {
  return createDoorMotion(chassis, 1, wheels);
}

export function createDoorMotion(
  chassis: THREE.Object3D,
  side: DoorSide,
  wheels?: readonly { readonly x: number; readonly z: number; readonly rear: boolean }[],
) {
  const pivot = extractProceduralDoor(chassis, side, wheels);
  if (!pivot) return null;
  let angle = 0;
  return {
    pivot,
    reset() {
      angle = 0;
      pivot.rotation.y = 0;
    },
    update(mode: PlayerState['mode'], car: DoorCarPose, dt: number, held = false) {
      const target = doorTarget(mode, car, side, side > 0 && held);
      angle = Math.abs(target - angle) <= DRIVER_DOOR.restAngle
        ? target
        : damp(angle, target, target < angle ? DRIVER_DOOR.openRate : DRIVER_DOOR.closeRate, dt);
      pivot.rotation.y = side * angle;
    },
  };
}

export async function createDoorMotions(
  chassis: THREE.Object3D,
  wheels?: readonly { readonly x: number; readonly z: number; readonly rear: boolean }[],
) {
  const driver = createDoorMotion(chassis, 1, wheels);
  await yieldFrame();
  return [driver, createDoorMotion(chassis, -1, wheels)].filter((door) => door !== null);
}
