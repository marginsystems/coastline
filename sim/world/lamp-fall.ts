import { M } from '../dmath.ts';
import { clamp } from '../math.ts';
import { orientedBox, rotationAxes } from './oriented-box.ts';
import { TOWN_LAMPS, type TownLamp } from './town-fixtures.ts';

export const LAMP_FALL = {
  breakSpeed: 6.5,
  retainedSpeed: 0.8,
  impactDamage: 0.45,
  initialRate: [1.3, 3] as const,
  speedToRate: 0.09,
  acceleration: 5.4,
  settlingSeconds: 0.36,
  bounceAngle: 0.065,
  groundLift: 0.18, armLength: 3.6, armRadius: 0.115, housingDepth: 0.18, shaftScale: 0.65,
} as const;

export interface LampFall {
  readonly slide?: import('./detached.ts').Slide;
  readonly x: number;
  readonly z: number;
  readonly rate: number;
  readonly contactTime: number;
  seconds: number;
}

export function createLampFall(vx: number, vz: number, closingSpeed: number): LampFall {
  const speed = M.hypot(vx, vz);
  const rate = clamp(closingSpeed * LAMP_FALL.speedToRate, ...LAMP_FALL.initialRate);
  const contactTime = (Math.sqrt(rate * rate + LAMP_FALL.acceleration * M.PI) - rate) / LAMP_FALL.acceleration;
  return { x: vx / speed, z: vz / speed, rate, contactTime, seconds: 0 };
}

export function stepLampFalls(falls: Iterable<LampFall>, dt: number): void {
  for (const fall of falls) {
    fall.seconds = Math.min(fall.seconds + dt, fall.contactTime + LAMP_FALL.settlingSeconds);
  }
}

export function lampFallAngle(fall: LampFall): number {
  const { seconds, contactTime, rate } = fall;
  if (seconds < contactTime) return seconds * (rate + seconds * LAMP_FALL.acceleration * 0.5);
  const settled = (seconds - contactTime) / LAMP_FALL.settlingSeconds;
  return M.PI / 2 - LAMP_FALL.bounceAngle * Math.max(0, 1 - settled) * M.sin(M.PI * settled);
}

export function lampFallLift(angle: number): number {
  return LAMP_FALL.groundLift * M.sin(angle);
}

export function lampFrame(yaw: number, base: number, x: number, z: number, fall?: LampFall) {
  const angle = fall ? lampFallAngle(fall) : 0;
  const sin = M.sin(angle / 2), cos = M.cos(angle / 2);
  const across = fall ? M.atan2(fall.x, fall.z) - yaw : 0;
  const turn = across - Math.round(across / M.PI) * M.PI;
  const roll = yaw + turn * Math.min(1, angle / (M.PI / 3));
  const sy = M.sin(roll / 2), cy = M.cos(roll / 2);
  const dx = fall?.x ?? 0, dz = fall?.z ?? 0;
  const rotation = {
    x: sin * (dz * cy + dx * sy), y: cos * sy, z: sin * (dz * sy - dx * cy), w: cos * cy,
  };
  const { right } = rotationAxes(rotation);
  const lift = Math.max(lampFallLift(angle), LAMP_FALL.armRadius - TOWN_LAMPS.height * M.cos(angle) - LAMP_FALL.armLength * right.y);
  return { x: fall?.slide?.x ?? x, y: (fall?.slide?.y ?? base) + lift, z: fall?.slide?.z ?? z, rotation };
}

export function lampBoxes(post: TownLamp, fall?: LampFall) {
  const yaw = post.yaw + (post.lateral > 0 ? M.PI : 0);
  const { x, y, z, rotation } = lampFrame(yaw, post.base, post.x, post.z, fall);
  const { right, up } = rotationAxes(rotation);
  const h = TOWN_LAMPS.height, half = LAMP_FALL.armLength / 2, r = TOWN_LAMPS.postWidth * LAMP_FALL.shaftScale;
  const at = (distance: number, height: number) => ({
    x: x + right.x * distance + up.x * height,
    y: y + right.y * distance + up.y * height,
    z: z + right.z * distance + up.z * height,
  });
  return [
    orientedBox(at(0, h / 2), rotation, r, h / 2, r),
    orientedBox(at(half, h), rotation, half, LAMP_FALL.armRadius, LAMP_FALL.housingDepth),
  ];
}
