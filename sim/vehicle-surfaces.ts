import { M } from './dmath.ts';
import type { VehiclePose } from './physics.ts';
import type { PlayerState } from './player.ts';
import type { Vehicle } from './vehicles.ts';
import type { BoxCollider, World } from './world.ts';
import { VEHICLES, type VehicleKind } from './world/vehicle-contact.ts';

const SURFACE = {
  panelCount: 4, tolerance: 0.045, edge: 0.16, maxCarry: 1.8,
  sedan: { height: 1.36, width: 0.78, back: -1.41, front: 0.71, deck: 0.94 },
  cruiser: { height: 1.36, width: 0.78, back: -1.41, front: 0.71, deck: 0.94 },
  coupe: { height: 1.28, width: 0.78, back: -1.31, front: 0.68, deck: 0.88 },
  vantage: { height: 1.30, width: 0.84, back: -1.26, front: 0.56, deck: 0.86 },
  gt4rs: { height: 1.24, width: 0.86, back: -1.24, front: 0.56, deck: 0.82 },
  gts911: { height: 1.33, width: 0.78, back: -1.25, front: 0.58, deck: 0.86 },
  gt: { height: 1.33, width: 0.78, back: -1.25, front: 0.58, deck: 0.86 },
  suv: { height: 1.89, width: 0.92, back: -2.08, front: 0.95, deck: 1.22 },
  supercar: { height: 1.24, width: 0.82, back: -1.18, front: 0.52, deck: 0.82 },
  ambulance: { height: 2.55, width: 1.085, back: -2.65, front: 1.62, deck: 1.15 },
  jet: { height: 1.85, width: 0.95, back: -2.8, front: 2.4, deck: 0.96 },
  cart: { height: 1.18, width: 0.64, back: -1.0, front: 0.95, deck: 0.62 },
  banana: { height: 1.28, width: 0.78, back: -2.2, front: 2.2, deck: 0.78 },
  duck: { height: 1.95, width: 1.02, back: -1.9, front: 1.7, deck: 1.12 },
  ufo: { height: 1.75, width: 1.45, back: -1.5, front: 1.5, deck: 0.92 },
  couch: { height: 1.38, width: 1.12, back: -1.15, front: 0.95, deck: 0.74 },
  bar: { width: 0.62, back: -0.28, front: 0.08, height: 1.495 },
} as const;

type Panel = { width: number; back: number; front: number; height: number };
const profiles = new Map<VehicleKind, Panel[]>();

export function panels(kind: VehicleKind) {
  const prior = profiles.get(kind);
  if (prior) return prior;
  const shape = VEHICLES[kind], cabin = SURFACE[kind];
  const base = { width: shape.halfWidth, back: -shape.halfLength, front: shape.halfLength, height: cabin.deck };
  const parts = kind === 'cruiser' ? [SURFACE.bar, cabin, base] : [cabin, base];
  profiles.set(kind, parts);
  return parts;
}

export interface VehicleSurface extends BoxCollider {
  readonly id: number;
  readonly part: number;
  readonly kind: VehicleKind;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly c: number;
  readonly s: number;
  readonly width: number;
  readonly length: number;
  readonly vx: number;
  readonly vz: number;
}

export function vehicleSurfaces(poses: readonly VehiclePose[]) {
  const out: VehicleSurface[] = [];
  for (const pose of poses) {
    const { id, kind, yaw, y } = pose, c = M.cos(yaw), s = M.sin(yaw);
    for (const [i, panel] of panels(kind).entries()) {
      const { width, back, front, height } = panel;
      const offset = (front + back) / 2, length = (front - back) / 2;
      const x = pose.x + offset * s, z = pose.z + offset * c;
      const rx = Math.abs(c) * width + Math.abs(s) * length, rz = Math.abs(s) * width + Math.abs(c) * length;
      out.push({
        id, kind, part: id * SURFACE.panelCount + i, x, z, c, s, yaw, width, length, vx: pose.vx ?? 0, vz: pose.vz ?? 0,
        minX: x - rx, maxX: x + rx, minZ: z - rz, maxZ: z + rz, minY: y, maxY: y + height,
      });
    }
  }
  return out;
}

export function fleetPoses(fleet: readonly Vehicle[]): VehiclePose[] {
  return fleet.map(({ id, kind, car, air }) => ({ id, kind, x: car.x, y: air.y, z: car.z, yaw: car.yaw, vx: car.vx, vz: car.vz }));
}

export function overPanel(b: VehicleSurface, x: number, z: number, margin = 0) {
  if (x < b.minX - margin || x > b.maxX + margin || z < b.minZ - margin || z > b.maxZ + margin) return false;
  const dx = x - b.x, dz = z - b.z;
  return Math.abs(dx * b.c - dz * b.s) <= b.width + margin && Math.abs(dx * b.s + dz * b.c) <= b.length + margin;
}

export function overlapsVehicleHeight(kind: VehicleKind, side: number, forward: number, feet: number, stature: number) {
  if (feet + stature <= 0) return false;
  const roof = panels(kind).find(b => Math.abs(side) < b.width + SURFACE.edge && forward >= b.back && forward <= b.front);
  return feet < (roof?.height ?? SURFACE[kind].deck) - SURFACE.tolerance;
}

export function rememberSupport(p: PlayerState, world: World) {
  p.platform = undefined;
  if (!p.grounded || p.mode.kind !== 'on-foot') return;
  for (const b of world.vehicleSurfaces) {
    if (Math.abs(b.maxY - p.y) > SURFACE.tolerance || !overPanel(b, p.x, p.z, SURFACE.edge)) continue;
    const dx = p.x - b.x, dz = p.z - b.z;
    p.platform = { part: b.part, side: dx * b.c - dz * b.s, forward: dx * b.s + dz * b.c };
    return;
  }
}

export function rideSupport(p: PlayerState, world: World) {
  const platform = p.platform;
  if (!platform || !p.grounded || p.mode.kind !== 'on-foot') return;
  const b = world.vehicleSurfaces.find(part => part.part === platform.part);
  if (!b) return;
  const x = b.x + platform.side * b.c + platform.forward * b.s;
  const z = b.z - platform.side * b.s + platform.forward * b.c;
  if (M.hypot(x - p.x, z - p.z) > SURFACE.maxCarry || Math.abs(p.y - b.maxY) > SURFACE.maxCarry) return;
  if (world.blockedAt(x, b.maxY + SURFACE.tolerance, z, p.height)) return;
  p.x = x;
  p.z = z;
  p.y = b.maxY;
}
