import { clamp } from '../sim/math.ts';
import { VEHICLES, type VehicleKind } from '../sim/world/vehicle-contact.ts';

export const RAM_COLLISION = {
  pedRadius: 0.42,
  maxSweepDist: 10,
  incomingLagSec: 0.24,
  incomingMaxLagMargin: 13.5,
  incomingImpactBase: 5.5,
  incomingImpactSpeedShare: 0.14,
  incomingImpactMaxMargin: 8.5,
  carBumpRestitution: 0.35,
  carBumpMaxDeltaV: 14,
  carBumpMinSep: 0.02,
  carBumpMaxSep: 1.6,
  carBumpHardRelSpeed: 4.5,
  carBumpDamageMinSpeed: 6.0,
  carBumpDamagePerSpeed: 0.9,
  carBumpMaxDamage: 24,
  carBumpCooldownSec: 0.28,
  carBumpMaxHeightGap: 2.2,
} as const;

const VEHICLE_LABELS: Readonly<Record<VehicleKind, string>> = {
  coupe: 'Malibu Coupe',
  vantage: 'Solara V12 GT',
  gt4rs: 'Weissach GT4 RS',
  gts911: 'Apex 991 GTS',
  gt: 'Apex 930 Turbo',
  suv: 'Malibu SRT-8 4x4',
  supercar: 'Monza 458 GT',
  sedan: 'Malibu Sedan',
  cruiser: 'Malibu Cruiser',
  ambulance: 'Malibu Ambulance',
  jet: 'Sunset Viper Jet',
  cart: 'Turbo Shopping Cart',
  banana: 'Malibu Banana Mobile',
  duck: 'S.S. Quack',
  ufo: 'Malibu Saucer UFO',
  couch: 'Malibu Lounge Couch',
};

export function vehicleRamLabel(kind: VehicleKind | undefined): string {
  return VEHICLE_LABELS[kind ?? 'coupe'];
}

export interface SweptRamResult {
  readonly hit: boolean;
  readonly hitX: number;
  readonly hitZ: number;
  readonly t: number;
}

function slabIntersect(start: number, delta: number, limit: number): readonly [number, number] | null {
  if (Math.abs(delta) < 1e-8) {
    return Math.abs(start) <= limit ? [0, 1] : null;
  }
  const inv = 1 / delta;
  let t0 = (-limit - start) * inv;
  let t1 = (limit - start) * inv;
  if (t0 > t1) {
    const tmp = t0;
    t0 = t1;
    t1 = tmp;
  }
  return [t0, t1];
}

export function checkSweptVehicleRam(
  prevX: number,
  prevZ: number,
  currX: number,
  currZ: number,
  yaw: number,
  kind: VehicleKind,
  targetX: number,
  targetZ: number,
  targetRadius: number = RAM_COLLISION.pedRadius,
): SweptRamResult {
  const spec = VEHICLES[kind];
  const hx = spec.halfWidth + targetRadius;
  const hz = spec.halfLength + targetRadius;
  const sinY = Math.sin(yaw);
  const cosY = Math.cos(yaw);

  const sweepDist = Math.hypot(currX - prevX, currZ - prevZ);
  const startX = sweepDist > RAM_COLLISION.maxSweepDist ? currX : prevX;
  const startZ = sweepDist > RAM_COLLISION.maxSweepDist ? currZ : prevZ;

  const relStartX = targetX - startX;
  const relStartZ = targetZ - startZ;
  const relEndX = targetX - currX;
  const relEndZ = targetZ - currZ;

  const sLocalX = relStartX * cosY - relStartZ * sinY;
  const sLocalZ = relStartX * sinY + relStartZ * cosY;
  const eLocalX = relEndX * cosY - relEndZ * sinY;
  const eLocalZ = relEndX * sinY + relEndZ * cosY;

  const sx = slabIntersect(sLocalX, eLocalX - sLocalX, hx);
  if (!sx) return { hit: false, hitX: currX, hitZ: currZ, t: 1 };
  const sz = slabIntersect(sLocalZ, eLocalZ - sLocalZ, hz);
  if (!sz) return { hit: false, hitX: currX, hitZ: currZ, t: 1 };

  const tMin = Math.max(0, sx[0], sz[0]);
  const tMax = Math.min(1, sx[1], sz[1]);
  if (tMin > tMax) return { hit: false, hitX: currX, hitZ: currZ, t: 1 };

  return {
    hit: true,
    hitX: startX + (currX - startX) * tMin,
    hitZ: startZ + (currZ - startZ) * tMin,
    t: tMin,
  };
}

export interface CarBoxBody {
  readonly x: number;
  readonly z: number;
  readonly vx: number;
  readonly vz: number;
  readonly yaw: number;
  readonly kind: VehicleKind;
}

export interface CarBumpResult {
  readonly sepX: number;
  readonly sepZ: number;
  readonly dvx: number;
  readonly dvz: number;
  readonly impactSpeed: number;
  readonly chassisDamage: number;
}

export interface RamLaunch {
  readonly damage: number;
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
}

export function computeRamLaunch(
  speed: number,
  carVx: number,
  carVz: number,
  dx: number,
  dz: number,
  rules: {
    readonly ramDamagePerSpeed: number;
    readonly ramMinDamage: number;
    readonly ramMaxDamage: number;
    readonly ramPushPerSpeed: number;
    readonly ramPushMin: number;
    readonly ramPushMax: number;
    readonly ramVelocityKeep: number;
    readonly ramLiftBase: number;
    readonly ramLiftPerSpeed: number;
    readonly ramLiftMin: number;
    readonly ramLiftMax: number;
  },
): RamLaunch {
  const d = Math.hypot(dx, dz) || 1;
  const damage = Math.round(clamp(speed * rules.ramDamagePerSpeed, rules.ramMinDamage, rules.ramMaxDamage));
  const push = clamp(speed * rules.ramPushPerSpeed, rules.ramPushMin, rules.ramPushMax);
  return {
    damage,
    vx: carVx * rules.ramVelocityKeep + (dx / d) * push,
    vy: clamp(rules.ramLiftBase + speed * rules.ramLiftPerSpeed, rules.ramLiftMin, rules.ramLiftMax),
    vz: carVz * rules.ramVelocityKeep + (dz / d) * push,
  };
}

export function isIncomingRamGeometryValid(
  senderX: number,
  senderZ: number,
  senderSpeed: number,
  senderKind: VehicleKind | undefined,
  victimX: number,
  victimZ: number,
  fx: number,
  fz: number,
  baseSenderDist: number,
  baseOriginDrift: number,
): boolean {
  const spec = VEHICLES[senderKind ?? 'coupe'];
  const lagMargin = clamp(senderSpeed * RAM_COLLISION.incomingLagSec, 0, RAM_COLLISION.incomingMaxLagMargin);
  const maxImpact = RAM_COLLISION.incomingImpactBase
    + clamp(senderSpeed * RAM_COLLISION.incomingImpactSpeedShare, 0, RAM_COLLISION.incomingImpactMaxMargin);
  if (Math.hypot(senderX - victimX, senderZ - victimZ) > baseSenderDist + spec.halfLength + lagMargin) return false;
  if (Math.hypot(fx - senderX, fz - senderZ) > baseOriginDrift + lagMargin) return false;
  return Math.hypot(fx - victimX, fz - victimZ) <= maxImpact;
}

export function computeCarToCarBump(hero: CarBoxBody, remote: CarBoxBody): CarBumpResult | null {
  const hSpec = VEHICLES[hero.kind];
  const rSpec = VEHICLES[remote.kind];
  const dx = hero.x - remote.x;
  const dz = hero.z - remote.z;
  const maxReach = Math.hypot(hSpec.halfWidth, hSpec.halfLength) + Math.hypot(rSpec.halfWidth, rSpec.halfLength);
  if (dx * dx + dz * dz > maxReach * maxReach) return null;

  const hSin = Math.sin(hero.yaw), hCos = Math.cos(hero.yaw);
  const rSin = Math.sin(remote.yaw), rCos = Math.cos(remote.yaw);
  const hRightX = hCos, hRightZ = -hSin;
  const hFwdX = hSin, hFwdZ = hCos;
  const rRightX = rCos, rRightZ = -rSin;
  const rFwdX = rSin, rFwdZ = rCos;

  const axes: readonly (readonly [number, number])[] = [
    [hRightX, hRightZ],
    [hFwdX, hFwdZ],
    [rRightX, rRightZ],
    [rFwdX, rFwdZ],
  ];

  let minOverlap = Infinity;
  let bestAx = 0;
  let bestAz = 0;

  for (const [ax, az] of axes) {
    const hProj = hSpec.halfWidth * Math.abs(hRightX * ax + hRightZ * az)
      + hSpec.halfLength * Math.abs(hFwdX * ax + hFwdZ * az);
    const rProj = rSpec.halfWidth * Math.abs(rRightX * ax + rRightZ * az)
      + rSpec.halfLength * Math.abs(rFwdX * ax + rFwdZ * az);
    const centerDist = dx * ax + dz * az;
    const overlap = hProj + rProj - Math.abs(centerDist);
    if (overlap <= 0) return null;
    if (overlap < minOverlap) {
      minOverlap = overlap;
      const sign = centerDist >= 0 ? 1 : -1;
      bestAx = ax * sign;
      bestAz = az * sign;
    }
  }

  if (minOverlap < RAM_COLLISION.carBumpMinSep) return null;
  const massShare = rSpec.mass / (hSpec.mass + rSpec.mass);
  const sep = clamp(minOverlap * (0.4 + 0.6 * massShare), 0, RAM_COLLISION.carBumpMaxSep);
  const relVx = hero.vx - remote.vx;
  const relVz = hero.vz - remote.vz;
  const closing = -(relVx * bestAx + relVz * bestAz);
  const impulse = closing > 0
    ? clamp(closing * (1 + RAM_COLLISION.carBumpRestitution) * massShare, 0, RAM_COLLISION.carBumpMaxDeltaV)
    : 0;

  const impactSpeed = Math.max(0, closing);
  const chassisDamage = impactSpeed >= RAM_COLLISION.carBumpDamageMinSpeed
    ? Math.round(clamp((impactSpeed - 4) * RAM_COLLISION.carBumpDamagePerSpeed * (0.5 + massShare), 0, RAM_COLLISION.carBumpMaxDamage))
    : 0;

  return {
    sepX: bestAx * sep,
    sepZ: bestAz * sep,
    dvx: bestAx * impulse,
    dvz: bestAz * impulse,
    impactSpeed,
    chassisDamage,
  };
}
