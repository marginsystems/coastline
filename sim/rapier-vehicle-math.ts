import { M } from './dmath.ts';
import { clamp } from './math.ts';
import { VEHICLE_SUSPENSION } from './suspension.ts';
import { VEHICLES, type VehicleKind } from './world/vehicle-contact.ts';

export const VEHICLE_PHYS = {
  gravityScale: 1.65,
  earthGravity: 9.81,
  linearDamping: 0,
  angularDamping: 0.45,
  airAngularDamping: 0.9,
  solverIterations: 4,
  hullWidthScale: 0.92,
  hullLengthScale: 0.95,
  hullFriction: 0.18,
  hullRestitution: 0.06,
  clearanceMin: 0.24,
  clearanceMax: 0.36,
  mountY: 0.46,
  minStaticSag: 0.08,
  maxStaticSag: 0.18,
  maxDroop: 0.16,
  maxCompExtra: 0.22,
  baseFrequency: 9.5,
  baseDampingRatio: 0.94,
  bumpDampScale: 0.78,
  reboundDampScale: 1.08,
  downforceCoeff: 0.032,
  maxDownforceG: 0.55,
  antiRollShare: 0.62,
  maxSuspForcePerKg: 34,
  wheelOffsetMin: -0.09,
  wheelOffsetMax: 0.14,
  impactDetectDelta: 1.8,
  substepImpactNoise: 0.45,
  spinHoldSeconds: 0.22,
  unmannedSlideSeconds: 1.35,
  unmannedSlideDrag: 1.85,
  unmannedYawDrag: 1.4,
  selfRightUpY: 0.25,
  selfRightSpeedMax: 3.0,
  selfRightDelay: 1.2,
  selfRightTorquePerKg: 6.5,
  selfRightHopPerKg: 2.4,
  teleportPosDist: 0.75,
  teleportYDist: 1.2,
  teleportYawRad: 0.5,
  sleepLinearThreshold: 0.12,
} as const;

export interface QuatXYZW {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly w: number;
}

export interface Vec3XYZ {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface EulerYXZ {
  readonly yaw: number;
  readonly pitch: number;
  readonly roll: number;
}

export interface VehicleBodySpec {
  readonly kind: VehicleKind;
  readonly mass: number;
  readonly halfWidth: number;
  readonly halfLength: number;
  readonly height: number;
  readonly wheelbase: number;
  readonly halfTrack: number;
  readonly clearance: number;
  readonly bodyHalfY: number;
  readonly bodyCenterY: number;
  readonly comY: number;
  readonly inertia: Vec3XYZ;
  readonly mountY: number;
  readonly staticSag: number;
  readonly restLen: number;
  readonly maxRay: number;
  readonly maxComp: number;
  readonly springK: number;
  readonly dampC: number;
  readonly antiRollK: number;
  readonly wheels: readonly (readonly [number, number])[];
}

export function isRapierGroundVehicle(kind: VehicleKind): boolean {
  return kind !== 'jet' && kind !== 'ufo';
}

export function quatFromEulerYXZ(yaw: number, pitch: number, roll: number): QuatXYZW {
  const cy = M.cos(yaw * 0.5);
  const sy = M.sin(yaw * 0.5);
  const cp = M.cos(pitch * 0.5);
  const sp = M.sin(pitch * 0.5);
  const cr = M.cos(roll * 0.5);
  const sr = M.sin(roll * 0.5);
  return {
    x: cy * sp * cr + sy * cp * sr,
    y: sy * cp * cr - cy * sp * sr,
    z: cy * cp * sr - sy * sp * cr,
    w: cy * cp * cr + sy * sp * sr,
  };
}

export function quatToEulerYXZ(q: QuatXYZW): EulerYXZ {
  const m12 = 2 * (q.y * q.z - q.w * q.x);
  const pitch = Math.asin(clamp(-m12, -1, 1));
  const m02 = 2 * (q.x * q.z + q.w * q.y);
  const m22 = 1 - 2 * (q.x * q.x + q.y * q.y);
  const yaw = M.atan2(m02, m22);
  const m10 = 2 * (q.x * q.y + q.w * q.z);
  const m11 = 1 - 2 * (q.x * q.x + q.z * q.z);
  const roll = M.atan2(m10, m11);
  return { yaw, pitch, roll };
}

export function rotateVecByQuat(v: Vec3XYZ, q: QuatXYZW): Vec3XYZ {
  const tx = 2 * (q.y * v.z - q.z * v.y);
  const ty = 2 * (q.z * v.x - q.x * v.z);
  const tz = 2 * (q.x * v.y - q.y * v.x);
  return {
    x: v.x + q.w * tx + (q.y * tz - q.z * ty),
    y: v.y + q.w * ty + (q.z * tx - q.x * tz),
    z: v.z + q.w * tz + (q.x * ty - q.y * tx),
  };
}

export function wheelCompressionSpeed(lv: Vec3XYZ, av: Vec3XYZ, mountRel: Vec3XYZ, nx: number, ny: number, nz: number): number {
  const vmx = lv.x + av.y * mountRel.z - av.z * mountRel.y;
  const vmy = lv.y + av.z * mountRel.x - av.x * mountRel.z;
  const vmz = lv.z + av.x * mountRel.y - av.y * mountRel.x;
  return clamp(-(vmx * nx + vmy * ny + vmz * nz), -8, 8);
}

export function groundedDownforceImpulse(mass: number, vx: number, vz: number, upY: number, subDt: number): number {
  if (upY <= 0.65) return 0;
  const spd = M.hypot(vx, vz);
  if (spd <= 4) return 0;
  const downG = Math.min(VEHICLE_PHYS.maxDownforceG, (spd * spd * VEHICLE_PHYS.downforceCoeff) / 100);
  return -mass * VEHICLE_PHYS.earthGravity * downG * subDt;
}

export function vehicleBodySpec(kind: VehicleKind): VehicleBodySpec {
  const spec = VEHICLES[kind];
  const susp = VEHICLE_SUSPENSION[kind];
  const clearance = clamp(spec.height * 0.22, VEHICLE_PHYS.clearanceMin, VEHICLE_PHYS.clearanceMax);
  const bodyHalfY = Math.max(0.28, (spec.height - clearance) * 0.5);
  const bodyCenterY = clearance + bodyHalfY;
  const comY = clamp(clearance + bodyHalfY * 0.24, 0.3, 0.52);
  const mass = spec.mass;
  const halfTrack = spec.halfWidth * 0.84;
  const halfWheelbase = spec.wheelbase * 0.5;
  const g = VEHICLE_PHYS.earthGravity * VEHICLE_PHYS.gravityScale;
  const omega = VEHICLE_PHYS.baseFrequency * susp.freqScale;
  const staticSag = clamp(g / (omega * omega), VEHICLE_PHYS.minStaticSag, VEHICLE_PHYS.maxStaticSag);
  const cornerMass = mass * 0.25;
  const springK = (cornerMass * g) / staticSag;
  const zeta = clamp(VEHICLE_PHYS.baseDampingRatio * susp.dampScale, 0.78, 1.12);
  const dampC = 2 * zeta * Math.sqrt(springK * cornerMass);
  const mountY = VEHICLE_PHYS.mountY;
  const restLen = mountY + staticSag;
  const maxRay = restLen + VEHICLE_PHYS.maxDroop;
  const maxComp = staticSag + VEHICLE_PHYS.maxCompExtra;
  const ix = mass * (spec.halfLength * spec.halfLength + spec.height * spec.height) * 0.36;
  const iy = mass * (spec.halfWidth * spec.halfWidth + spec.halfLength * spec.halfLength) * 0.36;
  const iz = mass * (spec.halfWidth * spec.halfWidth + spec.height * spec.height) * 0.48;
  return {
    kind,
    mass,
    halfWidth: spec.halfWidth,
    halfLength: spec.halfLength,
    height: spec.height,
    wheelbase: spec.wheelbase,
    halfTrack,
    clearance,
    bodyHalfY,
    bodyCenterY,
    comY,
    inertia: { x: ix, y: iy, z: iz },
    mountY,
    staticSag,
    restLen,
    maxRay,
    maxComp,
    springK,
    dampC,
    antiRollK: springK * VEHICLE_PHYS.antiRollShare,
    wheels: [
      [halfTrack, halfWheelbase],
      [-halfTrack, halfWheelbase],
      [halfTrack, -halfWheelbase],
      [-halfTrack, -halfWheelbase],
    ],
  };
}
