import type { CarState } from './car.ts';
import { M } from './dmath.ts';
import { clamp } from './math.ts';
import { VEHICLES, type VehicleKind } from './world/vehicle-contact.ts';

export const CHASSIS = {
  bendFrom: 4.8, crushRate: 0.037, release: 0.84, drag: 0.42, shearRate: 0.007,
  alignmentFrom: 7, toeRate: 0.018, maxToe: 0.49, burstFrom: 13, pressureLoss: 0.91,
  tyreHeight: 0.71, tyreSide: 0.57, axleDistance: 0.54, tyreReach: 0.55, sink: 0.087,
  lateralPull: 0.22, dragLoss: 0.088, freeSpeed: 0.1, maxHits: 16, buckleTravel: 0.3,
  debrisLife: 12, debrisFriction: 1.75, debrisTurn: 1.9,
  spinShare: 0.46, maxRotation: 2.95,
} as const;

export type Panel = 'nose' | 'tail' | 'left' | 'right';
export const PANELS: readonly Panel[] = ['nose', 'tail', 'left', 'right'];

interface Fragment {
  x: number; y: number; z: number; vx: number; vz: number; yaw: number; age: number;
}

export function createChassis(kind: VehicleKind) {
  return {
    kind,
    debris: {} as Partial<Record<Panel, Fragment>>,
    wheels: [1, -1].flatMap((z) => [1, -1].map((x) => ({ x, z, toe: 0, punctured: false, pressure: 1 }))),
    crush: { nose: 0, tail: 0, left: 0, right: 0 },
    hitCount: 0,
    hits: [] as { x: number; z: number; strength: number; bullet: boolean }[],
    glass: false,
    speedBefore: 0,
  };
}

export type Chassis = ReturnType<typeof createChassis>;

export function wheelAt(frame: Chassis, x: number, z: number) {
  return frame.wheels[(x < 0 ? 1 : 0) + (z < 0 ? 2 : 0)];
}

function record(frame: Chassis, x: number, z: number, strength: number, bullet: boolean) {
  if (frame.hits.length >= CHASSIS.maxHits) frame.hits.shift();
  frame.hitCount++;
  frame.hits.push({ x, z, strength, bullet });
}

export function strikeBody(car: Pick<CarState, 'yaw' | 'structure'>, speed: number, nx: number, nz: number, bias = 0) {
  const f = car.structure, c = M.cos(car.yaw), s = M.sin(car.yaw);
  if (!f || speed <= CHASSIS.bendFrom) return;
  const x = nx * c - nz * s, z = nz * c + nx * s;
  const sx = clamp(x + bias * z, -1, 1), sz = clamp(z - bias * x, -1, 1);
  const energy = (speed - CHASSIS.bendFrom) * CHASSIS.crushRate;
  const end = z > 0 ? 'nose' : 'tail', side = x > 0 ? 'left' : 'right';
  f.crush[end] = Math.min(1, f.crush[end] + Math.abs(z) * energy);
  f.crush[side] = Math.min(1, f.crush[side] + Math.abs(x) * energy);
  for (const w of f.wheels) {
    const sideLoad = clamp(0.52 + w.x * sx, 0, 1);
    const axleLoad = clamp(0.52 + w.z * sz, 0, 1);
    const load = speed * sideLoad * axleLoad;
    if (load <= CHASSIS.alignmentFrom) continue;
    w.toe = clamp(w.toe + w.x * w.z * (load - CHASSIS.alignmentFrom) * CHASSIS.toeRate, -CHASSIS.maxToe, CHASSIS.maxToe);
    if (load > CHASSIS.burstFrom) w.punctured = true;
  }
  record(f, sx, sz, speed, false);
}

export function strikeBodyAt(f: Chassis, x: number, y: number, z: number, damage: number) {
  if (!Number.isFinite(damage) || damage <= 0) return;
  const spec = VEHICLES[f.kind], w = wheelAt(f, x, z);
  if (w && y >= 0 && y < CHASSIS.tyreHeight && Math.abs(x) > CHASSIS.tyreSide
    && Math.abs(Math.abs(z) - spec.halfLength * CHASSIS.axleDistance) < CHASSIS.tyreReach) w.punctured = true;
  record(f, x, z, damage, true);
}

export function strikeWorldPoint(car: Pick<CarState, 'x' | 'z' | 'yaw' | 'structure'>, y: number, tx: number, ty: number, tz: number, damage: number) {
  if (!car.structure) return;
  const c = M.cos(car.yaw), s = M.sin(car.yaw), dx = tx - car.x, dz = tz - car.z;
  strikeBodyAt(car.structure, dx * c - dz * s, ty - y, dz * c + dx * s, damage);
}

export function stepChassis(f: Chassis, speed: number, dt: number, car: CarState, ground: number, rolling = true) {
  let drag = 0, pull = 0;
  for (const w of f.wheels) {
    if (w.punctured) w.pressure = Math.max(0, w.pressure - dt * CHASSIS.pressureLoss);
    drag += 1 - w.pressure + Math.abs(w.toe);
    pull += w.x * (1 - w.pressure) + w.toe * w.z;
  }
  for (const part of PANELS) {
    const bend = f.crush[part];
    if (bend < CHASSIS.drag) continue;
    if (bend < CHASSIS.release) {
      f.crush[part] = Math.min(1, bend + speed * dt * CHASSIS.shearRate * bend);
      drag += bend;
      continue;
    }
    const side = part === 'left' || part === 'right';
    const sign = part === 'left' || part === 'nose' ? 1 : -1;
    const dx = side ? sign * 1.15 : 0, dz = side ? -0.75 : sign * VEHICLES[f.kind].halfLength;
    const s = M.sin(car.yaw), c = M.cos(car.yaw);
    const piece = f.debris[part] ??= {
      x: car.x + dx * c + dz * s, z: car.z + dz * c - dx * s, y: ground + 0.19,
      vx: car.vx * 0.68 + dx * c + dz * s, vz: car.vz * 0.68 + dz * c - dx * s,
      yaw: car.yaw, age: 0,
    };
    if (piece.age >= CHASSIS.debrisLife) continue;
    piece.age += dt;
    const keep = M.exp(-piece.age * CHASSIS.debrisFriction);
    piece.x += piece.vx * dt * keep;
    piece.z += piece.vz * dt * keep;
    piece.yaw += sign * dt * keep * CHASSIS.debrisTurn;
  }
  if (!rolling || speed < CHASSIS.freeSpeed || !drag) return;
  const slow = M.exp(-CHASSIS.dragLoss * dt * drag);
  car.vx *= slow;
  car.vz *= slow;
  car.yawRate += pull * clamp(car.forwardSpeed / 8, -1, 1) * CHASSIS.lateralPull * dt;
}
