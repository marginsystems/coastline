import { M } from '../dmath.ts';
import { rayHitsCylinder } from '../combat-rays.ts';
import type { Vec3 } from '../vec.ts';
import { vehicleSeatLayout } from '../vehicle-catalog.ts';

const WINDOWS = {
  sedan: { sill: 0.89, top: 1.3, side: 0.74, front: 0.88, rear: 1.49, taper: 0.39, rake: 1.19, backSlope: 1.15 },
  ambulance: { sill: 1.18, top: 1.91, side: 0.99, front: 1.92, rear: -0.33, taper: 0.1, rake: 0.56, backSlope: 0 },
} as const;
const OCCUPANT = {
  torsoRise: 0.13, torsoHeight: 0.4, torsoRadius: 0.228, shoulderLean: 0.04,
  headRise: 0.485, headHeight: 0.27, headRadius: 0.145,
} as const;

type Cabin = keyof typeof WINDOWS;
type Car = { readonly x: number; readonly z: number; readonly yaw: number };

function throughWindow(kind: Cabin, o: Vec3, d: Vec3, target: number) {
  const pane = WINDOWS[kind];
  let entry = 0, rear = false;
  function plane(offset: number, speed: number, back = false) {
    if (offset <= 0 || speed >= 0) return;
    const t = -offset / speed;
    if (t > entry) { entry = t; rear = back; }
  }
  for (const sign of [-1, 1]) {
    plane(sign * o.x + pane.taper * (o.y - pane.sill) - pane.side, sign * d.x + pane.taper * d.y);
  }
  plane(o.z + pane.rake * (o.y - pane.sill) - pane.front, d.z + pane.rake * d.y);
  plane(-o.z + pane.backSlope * (o.y - pane.sill) - pane.rear, -d.z + pane.backSlope * d.y, true);
  const height = o.y + d.y * entry;
  if (entry >= target || height < pane.sill || height > pane.top || (rear && kind === 'ambulance')) return false;
  const x = Math.abs(o.x + d.x * entry), z = o.z + d.z * entry;
  return !(kind === 'sedan' && x > 0.52 && z > -0.36 && z < -0.265);
}

export function driverHit(kind: Cabin, car: Car, lift: number, origin: Vec3, dir: Vec3, limit: number) {
  const c = M.cos(car.yaw), s = M.sin(car.yaw), dx = origin.x - car.x, dz = origin.z - car.z;
  const o = { x: dx * c - dz * s, y: origin.y - lift, z: dx * s + dz * c };
  const d = { x: dir.x * c - dir.z * s, y: dir.y, z: dir.x * s + dir.z * c };
  const { seatX, hipHeight, hipZ } = vehicleSeatLayout(kind);
  const z = hipZ - OCCUPANT.shoulderLean;
  const torso = rayHitsCylinder(o, d, limit, seatX, hipHeight + OCCUPANT.torsoRise, z, OCCUPANT.torsoHeight, OCCUPANT.torsoRadius);
  const head = rayHitsCylinder(o, d, torso?.t ?? limit, seatX, hipHeight + OCCUPANT.headRise, z, OCCUPANT.headHeight, OCCUPANT.headRadius);
  const hit = head ?? torso;
  if (!hit || !throughWindow(kind, o, d, hit.t)) return null;
  return {
    x: origin.x + dir.x * hit.t, y: origin.y + dir.y * hit.t, z: origin.z + dir.z * hit.t,
    distance: hit.t, headshot: !!head,
  };
}
