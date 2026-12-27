import { CHASSIS, createChassis, strikeBody, strikeWorldPoint, type Chassis } from '../../../sim/chassis.ts';
import { clamp, smoothstep } from '../../../sim/math.ts';
import {
  createSuspension,
  stepSuspension,
  wheelRoadOffset,
  type Suspension,
  type WheelFootprint,
} from '../../../sim/suspension.ts';
import type { CitizenPhaseKind } from '../../../sim/world/citizens.ts';
import type { CitizenMoodTag } from '../../../sim/world/citizen-mood.ts';
import { isIndoorPhase } from '../../../sim/world/citizen-schedule.ts';
import type { MaterializedCitizen } from '../../../sim/world/citizen-state.ts';
import { carGroundAt } from '../../../sim/world/wheel-ground.ts';
import type { World } from '../../../sim/world/world.ts';
import { CLOCK_HUD, type NearbyCitizenHudInfo } from '../../hud/clock-hud.ts';

export const CITIZEN_RIG = {
  wheelProbeReachSq: 75 * 75,
  staleSeconds: 4.5,
  joltScale: 0.42,
  maxJolt: 9.5,
  walkerGravity: 21,
  walkerBounce: 0.24,
  walkerFallSeconds: 2.45,
  walkerKnockoutSeconds: 11.0,
  walkerKnockoutSpeed: 18.0,
  walkerRecoverGrace: 0.9,
  bodySeconds: 45,
} as const;

export const SEDAN_WHEELS: readonly WheelFootprint[] = [
  { x: 0.8, z: 1.42, rear: false },
  { x: -0.8, z: 1.42, rear: false },
  { x: 0.8, z: -1.32, rear: true },
  { x: -0.8, z: -1.32, rear: true },
] as const;

export interface CitizenVehicleRig {
  readonly suspension: Suspension;
  readonly chassis: Chassis;
  readonly offsets: Float32Array;
  distance: number;
  jolt: number;
  y: number;
  pitch: number;
  roll: number;
  lastSeen: number;
}

export interface CitizenWalkerFall {
  fatal?: CitizenPhaseKind;
  floor?: number;
  readonly id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  spin: number;
  down: number;
  duration: number;
  grace: number;
}

export function createCitizenVehicleRig(seconds: number): CitizenVehicleRig {
  return {
    suspension: createSuspension(SEDAN_WHEELS),
    chassis: createChassis('sedan'),
    offsets: new Float32Array(SEDAN_WHEELS.length),
    distance: 0,
    jolt: 0,
    y: 0,
    pitch: 0,
    roll: 0,
    lastSeen: seconds,
  };
}

export function stepCitizenVehicleRig(
  rig: CitizenVehicleRig,
  world: World,
  x: number,
  z: number,
  yaw: number,
  speed: number,
  longAccel: number,
  latAccel: number,
  dt: number,
  nearFocus: boolean,
  seconds: number,
): void {
  rig.lastSeen = seconds;
  if (dt <= 0) return;
  const groundY = nearFocus ? carGroundAt(world, x, z) : 0;
  if (nearFocus) {
    const s = Math.sin(yaw);
    const c = Math.cos(yaw);
    for (let i = 0; i < SEDAN_WHEELS.length; i++) {
      const w = SEDAN_WHEELS[i];
      if (!w) continue;
      const wx = x + w.x * c + w.z * s;
      const wz = z - w.x * s + w.z * c;
      const roadY = carGroundAt(world, wx, wz);
      rig.offsets[i] = wheelRoadOffset(w.z, groundY, 0, roadY, w.x, 0);
    }
  } else {
    rig.offsets.fill(0);
  }
  rig.distance += speed * dt;
  stepSuspension(
    rig.suspension,
    {
      longAccel: clamp(longAccel, -16, 12),
      latAccel: clamp(latAccel, -14, 14),
      speed,
      distance: rig.distance,
      onRoad: true,
      structure: rig.chassis,
    },
    dt,
    {
      grounded: true,
      landingSpeed: rig.jolt,
      sport: false,
      offsets: rig.offsets,
      kind: 'sedan',
    },
  );
  rig.jolt = 0;
  if (rig.chassis.hitCount > 0) {
    for (const w of rig.chassis.wheels) {
      if (w.punctured) w.pressure = Math.max(0, w.pressure - dt * CHASSIS.pressureLoss);
    }
  }
  rig.y = groundY + rig.suspension.heave.x;
  rig.pitch = rig.suspension.pitch.x;
  rig.roll = rig.suspension.roll.x;
}

export function dentCitizenVehicleRig(
  rig: CitizenVehicleRig,
  yaw: number,
  force: number,
  hitNx: number,
  hitNz: number,
  bias: number,
): void {
  strikeBody({ yaw, structure: rig.chassis }, force, hitNx, hitNz, bias);
  rig.jolt = Math.min(CITIZEN_RIG.maxJolt, Math.max(rig.jolt, force * CITIZEN_RIG.joltScale));
}

export function shootCitizenVehicleRig(
  rig: CitizenVehicleRig,
  carX: number,
  carZ: number,
  yaw: number,
  tx: number,
  ty: number,
  tz: number,
  damage: number,
): void {
  strikeWorldPoint({ x: carX, z: carZ, yaw, structure: rig.chassis }, rig.y, tx, ty, tz, damage);
  rig.jolt = Math.min(4, Math.max(rig.jolt, 1.6));
}

export function pruneCitizenVehicleRigs(rigs: Map<number, CitizenVehicleRig>, seconds: number): void {
  for (const [id, rig] of rigs) {
    if (seconds - rig.lastSeen > CITIZEN_RIG.staleSeconds) rigs.delete(id);
  }
}

export function launchCitizenWalkerFall(
  falls: Map<number, CitizenWalkerFall>,
  id: number,
  x: number,
  y: number,
  z: number,
  carX: number,
  carZ: number,
  carVx: number,
  carVz: number,
  carSpeed: number,
  knockout = false,
): boolean {
  const existing = falls.get(id);
  if (existing && (existing.down > 0 || existing.grace > 0 && !knockout)) return false;
  const dx = x - carX;
  const dz = z - carZ;
  const d = Math.hypot(dx, dz) || 1;
  const dirX = dx / d;
  const dirZ = dz / d;
  const push = clamp(carSpeed * 0.35, 2.2, 8.5);
  const vx = carVx * 1.12 + dirX * push;
  const vz = carVz * 1.12 + dirZ * push;
  const vy = clamp(1.5 + carSpeed * 0.10, 1.7, 4.4);
  const duration = knockout || carSpeed >= CITIZEN_RIG.walkerKnockoutSpeed ? CITIZEN_RIG.walkerKnockoutSeconds : CITIZEN_RIG.walkerFallSeconds;
  falls.set(id, {
    id,
    x: x + dirX * 0.42,
    y: y + 0.04,
    z: z + dirZ * 0.42,
    vx,
    vy,
    vz,
    yaw: Math.atan2(vx, vz),
    spin: clamp((carSpeed * 0.45) * ((id & 1) === 0 ? 1 : -1), -6.5, 6.5),
    down: duration,
    duration,
    grace: duration + CITIZEN_RIG.walkerRecoverGrace,
  });
  return true;
}

export function stepCitizenWalkerFalls(
  falls: Map<number, CitizenWalkerFall>,
  groundAt: (x: number, z: number) => number,
  dt: number,
  recover?: (id: number, fall: CitizenWalkerFall) => void,
): void {
  if (dt <= 0) return;
  for (const [id, f] of falls) {
    f.grace = Math.max(0, f.grace - dt);
    if (f.fatal && f.grace <= 0) {
      falls.delete(id);
      continue;
    }
    if (f.down > 0) {
      f.down = Math.max(f.fatal ? 1 : 0, f.down - dt);
      f.vy -= CITIZEN_RIG.walkerGravity * dt;
      f.x += f.vx * dt;
      f.z += f.vz * dt;
      f.y += f.vy * dt;
      const floor = f.floor ?? groundAt(f.x, f.z);
      if (f.y <= floor) {
        f.y = floor;
        if (f.vy < -2.6) {
          f.vy = -f.vy * CITIZEN_RIG.walkerBounce;
          f.vx *= 0.52;
          f.vz *= 0.52;
          f.spin *= 0.55;
        } else {
          f.vy = 0;
          const dampF = Math.exp(-5.6 * dt);
          f.vx *= dampF;
          f.vz *= dampF;
          f.spin *= Math.exp(-7 * dt);
        }
      } else {
        const air = Math.exp(-0.45 * dt);
        f.vx *= air;
        f.vz *= air;
        f.yaw += f.spin * dt * 0.35;
      }
      if (f.down === 0) recover?.(id, f);
    } else if (f.grace <= 0) {
      falls.delete(id);
    }
  }
}

export function holdFallenWalkers(
  falls: Iterable<CitizenWalkerFall>,
  citizens: ReadonlyMap<number, MaterializedCitizen>,
  drivers: ReadonlyMap<number, { x: number; z: number; yaw: number }>,
): void {
  for (const { id, x, z, yaw, down } of falls) {
    if (down <= 0) continue;
    const citizen = citizens.get(id);
    if (citizen && !citizen.inVehicle && !isIndoorPhase(citizen.phase)) Object.assign(citizen, { x, z, yaw, panicDisplaced: true });
    const driver = drivers.get(-1 - id);
    if (driver) Object.assign(driver, { x, z, yaw });
  }
}

export function walkerFallShare(down: number, duration: number = CITIZEN_RIG.walkerFallSeconds): number {
  if (down <= 0) return 0;
  const onset = 0.35 + 0.65 * smoothstep(0, 0.06, Math.max(0, duration - down));
  return onset * smoothstep(0, 0.52, down);
}

export interface PendingCitizenImpulse {
  hit?: number; px?: number; pz?: number;
  ivx: number;
  ivz: number;
  iyr: number;
}

export function queueCitizenImpulse(
  pending: Map<number, PendingCitizenImpulse>,
  citizenId: number,
  dvx: number,
  dvz: number,
  dyr: number,
  hit?: number, px = 0, pz = 0,
): PendingCitizenImpulse {
  const cur = pending.get(citizenId);
  const next: PendingCitizenImpulse = {
    ...(hit ? { hit, px: (cur?.px ?? 0) + px, pz: (cur?.pz ?? 0) + pz } : {}),
    ivx: clamp((cur?.ivx ?? 0) + dvx, -34, 34),
    ivz: clamp((cur?.ivz ?? 0) + dvz, -34, 34),
    iyr: clamp((cur?.iyr ?? 0) + dyr, -6.5, 6.5),
  };
  pending.set(citizenId, next);
  return next;
}

export function drainReadyCitizenImpulses(
  pending: Map<number, PendingCitizenImpulse>,
  cooldowns: Map<number, number>,
  relayInterval = 0.05,
): { readonly citizenId: number; readonly ivx: number; readonly ivz: number; readonly iyr: number }[] {
  const ready: { readonly citizenId: number; readonly ivx: number; readonly ivz: number; readonly iyr: number }[] = [];
  for (const [citizenId, imp] of pending) {
    if (cooldowns.has(citizenId)) continue;
    pending.delete(citizenId);
    if (Math.hypot(imp.ivx, imp.ivz) < 0.25 && Math.abs(imp.iyr) < 0.1) continue;
    cooldowns.set(citizenId, relayInterval);
    ready.push({ citizenId, ...imp });
  }
  return ready;
}

export function overlapsCarWalkerBox(
  wx: number,
  wz: number,
  carX: number,
  carZ: number,
  carYaw: number,
): boolean {
  const dx = wx - carX;
  const dz = wz - carZ;
  if (dx * dx + dz * dz > 16) return false;
  const s = Math.sin(carYaw);
  const c = Math.cos(carYaw);
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  return Math.abs(lx) <= 1.38 && lz >= -2.4 && lz <= 2.95;
}

export function selectNearestCitizenHud(
  candidates: readonly {
    readonly name: string;
    readonly activity: string;
    readonly moodTag: CitizenMoodTag;
    readonly energy: number;
    readonly stress: number;
    readonly aggression: number;
    readonly delayMinutes: number;
    readonly x: number;
    readonly z: number;
  }[],
  x: number,
  z: number,
  maxDistance: number = CLOCK_HUD.inspectDistanceMetres,
): NearbyCitizenHudInfo | null {
  let bestDistSq = maxDistance * maxDistance;
  let best: NearbyCitizenHudInfo | null = null;
  for (const item of candidates) {
    const dx = item.x - x;
    const dz = item.z - z;
    const d2 = dx * dx + dz * dz;
    if (d2 >= bestDistSq) continue;
    bestDistSq = d2;
    best = {
      name: item.name,
      activity: item.activity,
      moodTag: item.moodTag,
      energy: item.energy,
      stress: item.stress,
      aggression: item.aggression,
      delayMinutes: item.delayMinutes,
    };
  }
  return best;
}
