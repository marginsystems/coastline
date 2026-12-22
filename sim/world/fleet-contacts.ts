import { M } from '../dmath.ts';
import { clamp } from '../math.ts';
import { ACKERMANN } from './ackermann-body.ts';
import { exchangeMomentum, obbOverlap, VEHICLES, type VehicleKind } from './vehicle-contact.ts';

const FLEET = {
  contactIterations: 24,
  contactTolerance: 0.001,
  travelPerSlice: 0.65,
  maxSlices: 16,
  spinThreshold: 2.2,
  spinLimit: 4.8,
  span: 8,
  spinShare: 0.65,
  wakeSpeed: 0.35,
} as const;

export interface FleetImpact {
  other: FleetBody;
  closing: number;
  force: number;
  nx: number;
  nz: number;
  bias: number;
  dvx: number;
  dvz: number;
  spin: number;
  dx: number;
  dz: number;
}

export interface FleetBody {
  readonly id: number;
  readonly inVehicle: boolean;
  readonly kind?: VehicleKind;
  readonly bottom?: number;
  readonly fixed?: boolean;
  sleeping?: boolean;
  x: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  speed: number;
  yawRate: number;
  shoveTimer: number;
  onContact?: (impact: FleetImpact) => void;
}

type Skip = (a: FleetBody, b: FleetBody) => boolean;

function resolvePair(a: FleetBody, b: FleetBody): number {
  if ((a.sleeping && b.sleeping) || (a.fixed && b.fixed)) return 0;
  const sa = VEHICLES[a.kind ?? 'sedan'], sb = VEHICLES[b.kind ?? 'sedan'];
  if ((a.bottom ?? 0) >= (b.bottom ?? 0) + sb.height || (b.bottom ?? 0) >= (a.bottom ?? 0) + sa.height) return 0;
  const hit = obbOverlap(a.x, a.z, a.yaw, sa.halfWidth, sa.halfLength, b.x, b.z, b.yaw, sb.halfWidth, sb.halfLength);
  if (!hit) return 0;
  const { nx, nz, overlap } = hit;
  const bias = clamp(((a.x - b.x) * nz - (a.z - b.z) * nx) / (sa.halfWidth + sb.halfWidth), -1, 1);
  const approach = -((a.vx - b.vx) * nx + (a.vz - b.vz) * nz);
  if (approach >= FLEET.wakeSpeed) {
    if (a.sleeping && !a.fixed) a.sleeping = false;
    if (b.sleeping && !b.fixed) b.sleeping = false;
  }
  const fixedA = a.fixed || a.sleeping, fixedB = b.fixed || b.sleeping;
  if (fixedA && fixedB) return 0;
  const ax = a.x, az = a.z, avx = a.vx, avz = a.vz;
  const bx = b.x, bz = b.z, bvx = b.vx, bvz = b.vz;
  const closing = exchangeMomentum(a, b, fixedB ? 0 : sa.mass, fixedA ? 0 : sb.mass, hit);
  function finish(car: FleetBody, other: FleetBody, sign: number, share: number, x: number, z: number, vx: number, vz: number) {
    car.speed = M.hypot(car.vx, car.vz);
    const force = closing * share;
    const before = car.yawRate;
    if (closing > FLEET.spinThreshold) {
      const spin = clamp(bias * force * FLEET.spinShare, -FLEET.spinLimit, FLEET.spinLimit);
      car.yawRate = clamp(before + spin, -ACKERMANN.maxYawRate, ACKERMANN.maxYawRate);
      car.shoveTimer = Math.max(car.shoveTimer, ACKERMANN.shoveDuration);
    }
    car.onContact?.({ other, closing, force, nx: nx * sign, nz: nz * sign, bias,
      dvx: car.vx - vx, dvz: car.vz - vz, spin: car.yawRate - before, dx: car.x - x, dz: car.z - z });
  }
  if (!fixedA) finish(a, b, 1, fixedB ? 1 : sb.mass / (sa.mass + sb.mass), ax, az, avx, avz);
  if (!fixedB) finish(b, a, -1, fixedA ? 1 : sa.mass / (sa.mass + sb.mass), bx, bz, bvx, bvz);
  return overlap;
}

type Link = (a: number, b: number) => void;
export type Confine = (body: FleetBody) => number;

function solveContacts(cars: FleetBody[], connected: Map<number, number> | undefined, skip: Skip | undefined, link?: Link, confine?: Confine): void {
  const touched = new Set<FleetBody>();
  for (let pass = 0; pass < FLEET.contactIterations; pass++) {
    cars.sort((a, b) => a.x - b.x || a.z - b.z || a.id - b.id);
    let depth = 0;
    for (const [i, a] of cars.entries()) {
      for (let j = i + 1; j < cars.length; j++) {
        const b = cars[j];
        if (!b || b.x - a.x > FLEET.span) break;
        if (Math.abs(a.z - b.z) > FLEET.span) continue;
        if (connected && !connected.has(a.id) && !connected.has(b.id)) continue;
        if (skip?.(a, b)) continue;
        const overlap = resolvePair(a, b);
        if (overlap > 0) {
          link?.(a.id, b.id);
          touched.add(a).add(b);
          if (connected) {
            if (!connected.has(a.id)) connected.set(a.id, connected.get(b.id) ?? 0);
            if (!connected.has(b.id)) connected.set(b.id, connected.get(a.id) ?? 0);
          }
          depth = Math.max(depth, overlap);
        }
      }
    }
    if (confine) for (const car of touched) if (!car.fixed && !car.sleeping) depth = Math.max(depth, confine(car));
    if (depth <= FLEET.contactTolerance) break;
  }
}

export interface ContactStart {
  x: number;
  z: number;
}

export function resolveFleetContacts(
  active: ReadonlyMap<number, FleetBody>,
  starts?: ReadonlyMap<number, ContactStart>,
  dt = 0,
  connected?: Map<number, number>,
  skip?: Skip,
  link?: Link,
  confine?: Confine,
): void {
  const cars = Array.from(active.values()).filter(car => car.inVehicle);
  if (cars.length < 2) return;
  let slices = 1;
  for (const car of cars) {
    const start = starts?.get(car.id);
    if (!start) continue;
    const distance = M.hypot(car.x - start.x, car.z - start.z);
    slices = Math.max(slices, Math.min(FLEET.maxSlices, Math.ceil(distance / FLEET.travelPerSlice)));
  }
  if (slices === 1) return solveContacts(cars, connected, skip, link, confine);
  const paths = cars.map(car => {
    const start = starts?.get(car.id) ?? car;
    const dx = (car.x - start.x) / slices, dz = (car.z - start.z) / slices;
    car.x = start.x;
    car.z = start.z;
    return { car, dx, dz, vx: car.vx, vz: car.vz };
  });
  for (let slice = 0; slice < slices; slice++) {
    for (const { car, dx, dz, vx, vz } of paths) {
      car.x += dx + (car.vx - vx) * dt / slices;
      car.z += dz + (car.vz - vz) * dt / slices;
    }
    solveContacts(cars, connected, skip, link, confine);
  }
}
