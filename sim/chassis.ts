import type { CarState } from './car.ts';
import { M } from './dmath.ts';
import { clamp } from './math.ts';
import { VEHICLES, type VehicleKind } from './world/vehicle-contact.ts';

export const CHASSIS = {
  bendFrom: 7, crushRate: 0.044, release: 0.84, drag: 0.42, shearRate: 0.007,
  alignmentFrom: 12, toeRate: 0.029, maxToe: 0.49, burstFrom: 20, pressureLoss: 0.91,
  tyreHeight: 0.71, tyreSide: 0.57, axleDistance: 0.54, tyreReach: 0.55, sink: 0.087,
  lateralPull: 0.22, dragLoss: 0.088, freeSpeed: 0.1, maxHits: 16, buckleTravel: 0.3,
  debrisLife: 14, debrisFriction: 1.75, debrisTurn: 1.9,
  debrisGravity: 21, debrisRestitution: 0.34, debrisBounceDrag: 0.68,
  debrisAirDrag: 0.32, debrisGroundDrag: 2.8, debrisAngularDrag: 2.4,
  debrisGroundClear: 0.16,
  hoodSpawnY: 0.92, hoodSpawnZ: 1.25, hoodLiftSpeed: 6.2, hoodSpeedLift: 0.14,
  hoodBackBase: 2.2, hoodBackShare: 0.24, hoodSideDrift: 0.95,
  hoodPitchSpin: 5.4, hoodYawSpin: 1.8, hoodRollSpin: 2.2,
  panelSpawnY: 0.44, panelLiftSpeed: 3.4, panelSpeedLift: 0.09,
  panelPitchSpin: 3.2, panelRollSpin: 2.6,
  spinShare: 0.46, maxRotation: 2.95,
} as const;

export type Panel = 'nose' | 'tail' | 'left' | 'right';
export type DebrisPart = Panel | 'hood';
export const PANELS: readonly Panel[] = ['nose', 'tail', 'left', 'right'];

export interface Fragment {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy?: number;
  vz: number;
  pitch?: number;
  yaw: number;
  roll?: number;
  vPitch?: number;
  vYaw?: number;
  vRoll?: number;
  groundY?: number;
  age: number;
}

export function createChassis(kind: VehicleKind) {
  return {
    kind,
    debris: {} as Partial<Record<DebrisPart, Fragment>>,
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

function stepFragment(piece: Fragment, dt: number, fallbackGround: number, flatTargetRoll: number, groundAt?: (x: number, z: number) => number): void {
  if (piece.age >= CHASSIS.debrisLife) return;
  piece.age += dt;
  const airDrag = M.exp(-CHASSIS.debrisAirDrag * dt);
  let vy = (piece.vy ?? 0) - CHASSIS.debrisGravity * dt;
  piece.vx *= airDrag;
  piece.vz *= airDrag;
  piece.x += piece.vx * dt;
  piece.y += vy * dt;
  piece.z += piece.vz * dt;
  const groundY = groundAt ? groundAt(piece.x, piece.z) : fallbackGround;
  const floorY = groundY + CHASSIS.debrisGroundClear;
  let pitch = (piece.pitch ?? 0) + (piece.vPitch ?? 0) * dt;
  let yaw = piece.yaw + (piece.vYaw ?? 0) * dt;
  let roll = (piece.roll ?? 0) + (piece.vRoll ?? 0) * dt;
  let vPitch = piece.vPitch ?? 0;
  let vYaw = piece.vYaw ?? 0;
  let vRoll = piece.vRoll ?? 0;
  if (piece.y <= floorY) {
    piece.y = floorY;
    if (vy < -1.1) {
      vy = -vy * CHASSIS.debrisRestitution;
      piece.vx *= CHASSIS.debrisBounceDrag;
      piece.vz *= CHASSIS.debrisBounceDrag;
      vPitch *= 0.72;
      vYaw *= 0.76;
      vRoll *= 0.72;
    } else {
      vy = 0;
      const slide = M.exp(-CHASSIS.debrisGroundDrag * dt);
      const angSlide = M.exp(-CHASSIS.debrisAngularDrag * dt);
      piece.vx *= slide;
      piece.vz *= slide;
      vPitch *= angSlide;
      vYaw *= angSlide;
      vRoll *= angSlide;
      const flatPitch = Math.round(pitch / Math.PI) * Math.PI;
      const settle = 1 - M.exp(-8 * dt);
      pitch += (flatPitch - pitch) * settle;
      const flatRoll = Math.round((roll - flatTargetRoll) / Math.PI) * Math.PI + flatTargetRoll;
      roll += (flatRoll - roll) * settle;
    }
  }
  piece.vy = vy;
  piece.pitch = pitch;
  piece.yaw = yaw;
  piece.roll = roll;
  piece.vPitch = vPitch;
  piece.vYaw = vYaw;
  piece.vRoll = vRoll;
  piece.groundY = groundY;
}

export function stepChassis(f: Chassis, speed: number, dt: number, car: CarState, ground: number, rolling = true, carY = ground, groundAt?: (x: number, z: number) => number) {
  let drag = 0, pull = 0;
  for (const w of f.wheels) {
    if (w.punctured) w.pressure = Math.max(0, w.pressure - dt * CHASSIS.pressureLoss);
    drag += 1 - w.pressure + Math.abs(w.toe);
    pull += w.x * (1 - w.pressure) + w.toe * w.z;
  }
  const s = M.sin(car.yaw), c = M.cos(car.yaw);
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
    const outX = dx * c + dz * s, outZ = dz * c - dx * s;
    const piece = f.debris[part] ??= {
      x: car.x + outX,
      y: carY + CHASSIS.panelSpawnY,
      z: car.z + outZ,
      vx: car.vx * 0.62 + outX * 1.15,
      vy: CHASSIS.panelLiftSpeed + Math.min(2.8, speed * CHASSIS.panelSpeedLift),
      vz: car.vz * 0.62 + outZ * 1.15,
      pitch: 0,
      yaw: car.yaw,
      roll: side ? sign * 0.25 : 0,
      vPitch: (side ? 0.8 : sign) * CHASSIS.panelPitchSpin,
      vYaw: sign * CHASSIS.debrisTurn,
      vRoll: side ? sign * CHASSIS.panelRollSpin : sign * 1.1,
      groundY: ground,
      age: 0,
    };
    stepFragment(piece, dt, ground, side ? Math.PI * 0.5 : 0, groundAt);
    if (part === 'nose') {
      const hood = f.debris.hood ??= {
        x: car.x + s * CHASSIS.hoodSpawnZ,
        y: carY + CHASSIS.hoodSpawnY,
        z: car.z + c * CHASSIS.hoodSpawnZ,
        vx: car.vx * 0.46 - s * (CHASSIS.hoodBackBase + speed * CHASSIS.hoodBackShare) + c * CHASSIS.hoodSideDrift,
        vy: CHASSIS.hoodLiftSpeed + Math.min(3.5, speed * CHASSIS.hoodSpeedLift),
        vz: car.vz * 0.46 - c * (CHASSIS.hoodBackBase + speed * CHASSIS.hoodBackShare) - s * CHASSIS.hoodSideDrift,
        pitch: -0.35,
        yaw: car.yaw,
        roll: 0.08,
        vPitch: -CHASSIS.hoodPitchSpin,
        vYaw: CHASSIS.hoodYawSpin,
        vRoll: CHASSIS.hoodRollSpin,
        groundY: ground,
        age: 0,
      };
      stepFragment(hood, dt, ground, 0, groundAt);
    }
  }
  if (!rolling || speed < CHASSIS.freeSpeed || !drag) return;
  const slow = M.exp(-CHASSIS.dragLoss * dt * drag);
  car.vx *= slow;
  car.vz *= slow;
  car.yawRate += pull * clamp(car.forwardSpeed / 8, -1, 1) * CHASSIS.lateralPull * dt;
}
