import type { CitizenVehicleCollider } from '../../../sim/citizen-contacts.ts';
import { rayHitsCylinder, rayHitsVehicleOBB } from '../../../sim/combat.ts';
import { IMPACT_RULES } from '../../../sim/vehicle-impacts.ts';
import { overlapsVehicleHeight } from '../../../sim/vehicle-surfaces.ts';
import type { Vec3 } from '../../../sim/vec.ts';
import type { CitizenMoodTag } from '../../../sim/world/citizen-mood.ts';
import { isIndoorPhase } from '../../../sim/world/citizen-schedule.ts';
import { damageCitizenVehicle, interruptCitizen, type CitizenSim } from '../../../sim/world/citizen-sim.ts';
import type { ParkedDestinationCar } from '../../../sim/world/citizen-steps.ts';
import { VEHICLES } from '../../../sim/world/vehicle-contact.ts';
import type { World } from '../../../sim/world/world.ts';
import { CLOCK_HUD, type NearbyCitizenHudInfo } from '../../hud/clock-hud.ts';
import type { EvictedCitizenDriver, RemoteCitizenRender } from './citizen-remote-views.ts';
import {
  launchCitizenWalkerFall,
  shootCitizenVehicleRig,
  type CitizenVehicleRig,
  type CitizenWalkerFall,
} from './citizen-vehicle-state.ts';
import { PARKED_CARS } from './residence-cars.ts';
import type { FootHitCandidate, TrafficFootHit } from './town-activity.ts';

export const CITIZEN_SHOT = {
  walkerRadius: 0.34,
  walkerHeight: 1.72,
  proneHeight: 0.51,
  proneRadius: 0.46,
  headShare: 0.78,
  headMult: 1.5,
  walkerMaxHp: 100,
  parkedMaxHp: 140,
  knockDamage: 40,
  bulletImpulseSpeed: 5.2,
  flinchSeconds: 0.48,
  drivewayIdOffset: 1000,
} as const;

export interface CitizenTrafficCar {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly speed: number;
  readonly wrecked: boolean;
}

export interface CitizenVehicleShotHit {
  readonly citizenId: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly distance: number;
  readonly destroyed: boolean;
  readonly parked: boolean;
}

export interface CitizenWalkerShotHit {
  readonly citizenId: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly distance: number;
  readonly damage: number;
  readonly headshot: boolean;
  readonly killed: boolean;
  readonly seated?: boolean;
  readonly ivx?: number;
  readonly ivz?: number;
  readonly iyr?: number;
}

export function drivewayColliderId(lotIndex: number): number {
  return -CITIZEN_SHOT.drivewayIdOffset - lotIndex;
}

export function drivewayPaintForTone(tone: number): number {
  return PARKED_CARS.paints[Math.floor(tone * 997) % PARKED_CARS.paints.length] ?? 0xe9e8e3;
}

export function collectCitizenTraffic(
  online: boolean,
  remotes: ReadonlyMap<number, RemoteCitizenRender>,
  sim: CitizenSim,
  out: CitizenTrafficCar[],
  takenCitizenIds?: ReadonlySet<number>,
): void {
  if (online) {
    for (const r of remotes.values()) {
      if (!r.inVehicle || takenCitizenIds?.has(r.id)) continue;
      out.push({ x: r.x, y: 0, z: r.z, yaw: r.yaw, speed: r.wrecked ? 0 : r.speed, wrecked: r.wrecked });
    }
    return;
  }
  for (const agent of sim.active.values()) {
    if (!agent.inVehicle || takenCitizenIds?.has(agent.id)) continue;
    out.push({ x: agent.x, y: 0, z: agent.z, yaw: agent.yaw, speed: agent.wrecked ? 0 : agent.speed, wrecked: agent.wrecked });
  }
}

export function collectCitizenColliders(
  online: boolean,
  remotes: ReadonlyMap<number, RemoteCitizenRender>,
  sim: CitizenSim,
  parkedCars: readonly ParkedDestinationCar[],
  hasObserver: boolean,
  lastObserverX: number,
  lastObserverZ: number,
  parkedColliderReach: number,
  out: CitizenVehicleCollider[],
  takenCitizenIds?: ReadonlySet<number>,
  world?: World,
  takenLotIndices?: ReadonlySet<number>,
  isLotCarParked?: (lotIndex: number) => boolean,
  parkedWrecked?: ReadonlySet<number>,
): void {
  let count = 0;
  const write = (
    id: number,
    x: number,
    z: number,
    yaw: number,
    vx: number,
    vz: number,
    speed: number,
    wrecked: boolean,
    movable: boolean,
    paint: number,
    parked: boolean,
  ): void => {
    const effSpeed = wrecked ? Math.hypot(vx, vz) : speed;
    const existing = out[count];
    if (existing && existing.id === id) {
      existing.x = x; existing.z = z; existing.yaw = yaw;
      existing.vx = vx; existing.vz = vz; existing.speed = effSpeed;
      existing.wrecked = wrecked; existing.movable = movable;
      existing.paint = paint; existing.parked = parked;
    } else {
      out[count] = { id, x, z, yaw, vx, vz, speed: effSpeed, wrecked, movable, paint, parked };
    }
    count++;
  };
  if (online) {
    for (const r of remotes.values()) {
      if (!r.inVehicle || takenCitizenIds?.has(r.id)) continue;
      write(r.id, r.x, r.z, r.yaw, r.vx, r.vz, Math.max(r.speed, r.renderSpeed), r.wrecked, true, r.paint, false);
    }
  } else {
    for (const agent of sim.active.values()) {
      if (!agent.inVehicle || takenCitizenIds?.has(agent.id)) continue;
      write(agent.id, agent.x, agent.z, agent.yaw, agent.vx, agent.vz, agent.speed, agent.wrecked, true, agent.profile.paint, false);
    }
  }
  if (hasObserver) {
    const colReachSq = parkedColliderReach * parkedColliderReach;
    for (const p of parkedCars) {
      if (takenCitizenIds?.has(p.citizenId)) continue;
      if ((p.x - lastObserverX) ** 2 + (p.z - lastObserverZ) ** 2 > colReachSq) continue;
      write(p.citizenId, p.x, p.z, p.yaw, 0, 0, 0, parkedWrecked?.has(p.citizenId) ?? false, true, p.paint, true);
    }
    if (world) {
      for (let lotIndex = 0; lotIndex < world.houseLots.length; lotIndex++) {
        const lot = world.houseLots[lotIndex];
        if (!lot?.car || takenLotIndices?.has(lotIndex)) continue;
        if (isLotCarParked && !isLotCarParked(lotIndex)) continue;
        if ((lot.car.x - lastObserverX) ** 2 + (lot.car.z - lastObserverZ) ** 2 > colReachSq) continue;
        const cid = drivewayColliderId(lotIndex);
        write(cid, lot.car.x, lot.car.z, lot.car.yaw, 0, 0, 0, parkedWrecked?.has(cid) ?? false, true, drivewayPaintForTone(lot.tone), true);
      }
    }
  }
  out.length = count;
}

export function checkCitizenFootHits(
  online: boolean,
  remotes: ReadonlyMap<number, RemoteCitizenRender>,
  sim: CitizenSim,
  actors: readonly FootHitCandidate[],
  takenCitizenIds?: ReadonlySet<number>,
): TrafficFootHit[] {
  const hits: TrafficFootHit[] = [];
  const shape = VEHICLES.sedan;
  const checkCar = (x: number, z: number, yaw: number, speed: number, onHit?: () => void): void => {
    if (speed < IMPACT_RULES.minHitSpeed) return;
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    let hitAny = false;
    for (const a of actors) {
      const dx = a.x - x;
      const dz = a.z - z;
      const lx = dx * cosY - dz * sinY;
      const lz = dx * sinY + dz * cosY;
      if (!overlapsVehicleHeight('sedan', lx, lz, a.y, a.height)) continue;
      if (Math.abs(lx) < shape.halfWidth + IMPACT_RULES.clearance && lz >= 0 && lz < shape.halfLength + IMPACT_RULES.clearance) {
        hits.push({ actorId: a.id, carX: x, carZ: z, carVx: sinY * speed, carVz: cosY * speed, speed });
        hitAny = true;
      }
    }
    if (hitAny) onHit?.();
  };
  if (online) {
    for (const r of remotes.values()) {
      if (!r.inVehicle || r.wrecked || takenCitizenIds?.has(r.id)) continue;
      checkCar(r.x, r.z, r.yaw, r.speed);
    }
    return hits;
  }
  for (const agent of sim.active.values()) {
    if (!agent.inVehicle || agent.wrecked || takenCitizenIds?.has(agent.id)) continue;
    checkCar(agent.x, agent.z, agent.yaw, agent.speed, () => {
      agent.speed *= 0.55;
      agent.braking = true;
    });
  }
  return hits;
}

export function findNearestCitizenHudInfo(
  online: boolean,
  remotes: ReadonlyMap<number, RemoteCitizenRender>,
  sim: CitizenSim,
  x: number,
  z: number,
): NearbyCitizenHudInfo | null {
  let bestDistSq = CLOCK_HUD.inspectDistanceMetres * CLOCK_HUD.inspectDistanceMetres;
  let best: NearbyCitizenHudInfo | null = null;
  const consider = (
    name: string, activity: string, moodTag: CitizenMoodTag, energy: number,
    stress: number, aggression: number, delayMinutes: number, px: number, pz: number,
  ): void => {
    const d2 = (px - x) ** 2 + (pz - z) ** 2;
    if (d2 >= bestDistSq) return;
    bestDistSq = d2;
    best = { name, activity, moodTag, energy, stress, aggression, delayMinutes };
  };
  if (online) {
    for (const r of remotes.values()) {
      if (r.phase === 'sleeping' || sim.deceased.has(r.id)) continue;
      consider(sim.registry.citizens[r.id]?.name ?? `Citizen #${r.id}`, r.activityLabel, r.moodTag, r.energy, r.stress, r.aggression, r.delayMinutes, r.x, r.z);
    }
    return best;
  }
  for (const a of sim.active.values()) {
    if (a.phase === 'sleeping' || sim.deceased.has(a.id)) continue;
    consider(a.profile.name, a.activityLabel, a.moodTag, a.energy, a.stress, a.aggression, a.delayMinutes, a.x, a.z);
  }
  return best;
}

export interface CitizenVehicleHitCandidate {
  readonly citizenId: number;
  readonly distance: number;
  readonly parked: boolean;
}

export function findCitizenVehicleHit(
  online: boolean,
  remotes: ReadonlyMap<number, RemoteCitizenRender>,
  sim: CitizenSim,
  origin: Vec3,
  dir: Vec3,
  maxDist: number,
  parkedCars: readonly ParkedDestinationCar[] = [],
  takenCitizenIds?: ReadonlySet<number>,
  world?: World,
  takenLotIndices?: ReadonlySet<number>,
  isLotCarParked?: (lotIndex: number) => boolean,
): CitizenVehicleHitCandidate | null {
  let bestDist = maxDist;
  let hitId = -1;
  let hitParked = false;
  const spec = VEHICLES.sedan;
  if (online) {
    for (const r of remotes.values()) {
      if (!r.inVehicle || takenCitizenIds?.has(r.id)) continue;
      const t = rayHitsVehicleOBB(origin, dir, bestDist, r.x, 0, r.z, r.yaw, spec.halfWidth, spec.height * 0.5, spec.halfLength);
      if (t !== null) {
        bestDist = t;
        hitId = r.id;
        hitParked = false;
      }
    }
  } else {
    for (const a of sim.active.values()) {
      if (!a.inVehicle || takenCitizenIds?.has(a.id)) continue;
      const t = rayHitsVehicleOBB(origin, dir, bestDist, a.x, 0, a.z, a.yaw, spec.halfWidth, spec.height * 0.5, spec.halfLength);
      if (t !== null) {
        bestDist = t;
        hitId = a.id;
        hitParked = false;
      }
    }
  }
  for (const p of parkedCars) {
    if (takenCitizenIds?.has(p.citizenId)) continue;
    const t = rayHitsVehicleOBB(origin, dir, bestDist, p.x, 0, p.z, p.yaw, spec.halfWidth, spec.height * 0.5, spec.halfLength);
    if (t !== null) {
      bestDist = t;
      hitId = p.citizenId;
      hitParked = true;
    }
  }
  if (world) {
    for (let lotIndex = 0; lotIndex < world.houseLots.length; lotIndex++) {
      const lot = world.houseLots[lotIndex];
      if (!lot?.car || takenLotIndices?.has(lotIndex)) continue;
      if (isLotCarParked && !isLotCarParked(lotIndex)) continue;
      if ((lot.car.x - origin.x) ** 2 + (lot.car.z - origin.z) ** 2 > (maxDist + 5) ** 2) continue;
      const t = rayHitsVehicleOBB(origin, dir, bestDist, lot.car.x, 0.01, lot.car.z, lot.car.yaw, spec.halfWidth, spec.height * 0.5, spec.halfLength);
      if (t !== null) {
        bestDist = t;
        hitId = drivewayColliderId(lotIndex);
        hitParked = true;
      }
    }
  }
  if (hitId === -1 && !hitParked) return null;
  return { citizenId: hitId, distance: bestDist, parked: hitParked };
}

export function shootCitizenVehicleQuery(
  online: boolean,
  remotes: ReadonlyMap<number, RemoteCitizenRender>,
  sim: CitizenSim,
  vehicleRigs: ReadonlyMap<number, CitizenVehicleRig>,
  knownWrecked: Set<number>,
  spawnEvictedDriver: (id: number, x: number, z: number, yaw: number) => void,
  origin: Vec3,
  dir: Vec3,
  maxDist: number,
  damage: number,
  totalMinutes: number,
  parkedCars: readonly ParkedDestinationCar[] = [],
  takenCitizenIds?: ReadonlySet<number>,
  parkedHp?: Map<number, number>,
  parkedWrecked?: Set<number>,
  world?: World,
  takenLotIndices?: ReadonlySet<number>,
  isLotCarParked?: (lotIndex: number) => boolean,
): CitizenVehicleShotHit | null {
  const found = findCitizenVehicleHit(
    online, remotes, sim, origin, dir, maxDist, parkedCars, takenCitizenIds, world, takenLotIndices, isLotCarParked,
  );
  if (!found) return null;
  const { citizenId: hitId, distance: bestDist, parked: hitParked } = found;
  const hitX = origin.x + dir.x * bestDist;
  const hitY = origin.y + dir.y * bestDist;
  const hitZ = origin.z + dir.z * bestDist;
  if (hitParked) {
    const prev = parkedHp?.get(hitId) ?? CITIZEN_SHOT.parkedMaxHp;
    const next = Math.max(0, prev - damage);
    parkedHp?.set(hitId, next);
    const destroyed = prev > 0 && next <= 0;
    if (destroyed) parkedWrecked?.add(hitId);
    return { citizenId: hitId, x: hitX, y: hitY, z: hitZ, distance: bestDist, destroyed, parked: true };
  }
  const rig = vehicleRigs.get(hitId);
  const hitPose = online ? remotes.get(hitId) : sim.active.get(hitId);
  if (rig && hitPose) shootCitizenVehicleRig(rig, hitPose.x, hitPose.z, hitPose.yaw, hitX, hitY, hitZ, damage);
  if (online) {
    return { citizenId: hitId, x: hitX, y: hitY, z: hitZ, distance: bestDist, destroyed: false, parked: false };
  }
  const res = damageCitizenVehicle(sim, hitId, damage, totalMinutes);
  if (res?.destroyed) {
    const active = sim.active.get(hitId);
    if (active) {
      knownWrecked.add(hitId);
      spawnEvictedDriver(hitId, active.x, active.z, active.yaw);
    }
  }
  return { citizenId: hitId, x: hitX, y: hitY, z: hitZ, distance: bestDist, destroyed: res?.destroyed ?? false, parked: false };
}

export function shootCitizenWalkerQuery(
  online: boolean,
  remotes: ReadonlyMap<number, RemoteCitizenRender>,
  sim: CitizenSim,
  evictedDrivers: ReadonlyMap<number, EvictedCitizenDriver>,
  walkerFalls: Map<number, CitizenWalkerFall>,
  walkerHp: Map<number, number>,
  walkerFlinches: Map<number, number>,
  walkerGroundY: (x: number, z: number) => number,
  origin: Vec3,
  dir: Vec3,
  maxDist: number,
  damage: number,
  totalMinutes: number,
  fatal = false,
): CitizenWalkerShotHit | null {
  let bestDist = maxDist;
  let bestHit: {
    readonly citizenId: number;
    readonly fallKey: number;
    readonly x: number;
    readonly baseY: number;
    readonly z: number;
    readonly hitY: number;
    readonly height: number;
    readonly isCitizen: boolean;
  } | null = null;

  const testTarget = (citizenId: number, fallKey: number, x: number, baseY: number, z: number, height: number, isCitizen: boolean): void => {
    if (sim.deceased.has(citizenId)) return;
    const existingFall = walkerFalls.get(fallKey);
    const prone = existingFall && existingFall.down > 0 ? existingFall : undefined;
    if (prone) {
      if (!fatal || prone.fatal) return;
      x = prone.x;
      z = prone.z;
      baseY = prone.y;
      height = CITIZEN_SHOT.proneHeight;
    }
    const hit = rayHitsCylinder(origin, dir, bestDist, x, baseY, z, height, prone ? CITIZEN_SHOT.proneRadius : CITIZEN_SHOT.walkerRadius);
    if (!hit || hit.t >= bestDist) return;
    bestDist = hit.t;
    bestHit = { citizenId, fallKey, x, baseY, z, hitY: origin.y + dir.y * hit.t, height, isCitizen };
  };

  if (online) {
    for (const r of remotes.values()) {
      if (r.inVehicle || r.phase === 'sleeping') continue;
      const profile = sim.registry.citizens[r.id];
      const indoor = isIndoorPhase(r.phase);
      const baseY = indoor
        ? (r.phase === 'at-home' ? (profile ? profile.homeFloorY : 0.12) : (profile ? profile.workFloorY : 0.06))
        : walkerGroundY(r.x, r.z);
      testTarget(r.id, r.id, r.x, baseY, r.z, CITIZEN_SHOT.walkerHeight, true);
    }
  } else {
    for (const a of sim.active.values()) {
      if (a.inVehicle || a.phase === 'sleeping') continue;
      const indoor = isIndoorPhase(a.phase);
      const baseY = indoor
        ? (a.phase === 'at-home' ? a.profile.homeFloorY : a.profile.workFloorY)
        : walkerGroundY(a.x, a.z);
      testTarget(a.id, a.id, a.x, baseY, a.z, CITIZEN_SHOT.walkerHeight, true);
    }
  }
  for (const ev of evictedDrivers.values()) {
    const fallKey = -1 - ev.id;
    testTarget(ev.id, fallKey, ev.x, walkerGroundY(ev.x, ev.z), ev.z, CITIZEN_SHOT.walkerHeight, false);
  }

  if (!bestHit) return null;
  const target: {
    readonly citizenId: number;
    readonly fallKey: number;
    readonly x: number;
    readonly baseY: number;
    readonly z: number;
    readonly hitY: number;
    readonly height: number;
    readonly isCitizen: boolean;
  } = bestHit;
  const prone = (walkerFalls.get(target.fallKey)?.down ?? 0) > 0;
  const headshot = !prone && target.hitY >= target.baseY + target.height * CITIZEN_SHOT.headShare;
  const dealt = Math.max(1, Math.round(headshot ? damage * CITIZEN_SHOT.headMult : damage));
  const prevHp = walkerHp.get(target.citizenId) ?? CITIZEN_SHOT.walkerMaxHp;
  const nextHp = fatal ? 0 : Math.max(0, prevHp - dealt);
  const killed = nextHp <= 0;
  walkerHp.set(target.citizenId, nextHp);
  walkerFlinches.set(target.fallKey, CITIZEN_SHOT.flinchSeconds);

  const flatLen = Math.hypot(dir.x, dir.z) || 1;
  const pushX = (dir.x / flatLen) * CITIZEN_SHOT.bulletImpulseSpeed;
  const pushZ = (dir.z / flatLen) * CITIZEN_SHOT.bulletImpulseSpeed;
  const knocked = killed || headshot || dealt >= CITIZEN_SHOT.knockDamage;
  const launched = knocked && launchCitizenWalkerFall(
    walkerFalls,
    target.fallKey,
    target.x,
    target.baseY,
    target.z,
    target.x - (dir.x / flatLen) * 0.6,
    target.z - (dir.z / flatLen) * 0.6,
    pushX,
    pushZ,
    CITIZEN_SHOT.bulletImpulseSpeed,
    killed,
  );
  if (!online && target.isCitizen && !killed) {
    interruptCitizen(sim, target.citizenId, 35, 35, 40, totalMinutes, true);
  }
  const fall = launched ? walkerFalls.get(target.fallKey) : undefined;
  return {
    citizenId: target.citizenId,
    x: origin.x + dir.x * bestDist,
    y: target.hitY,
    z: origin.z + dir.z * bestDist,
    distance: bestDist,
    damage: dealt,
    headshot,
    killed,
    ivx: prone ? pushX : fall?.vx,
    ivz: prone ? pushZ : fall?.vz,
    iyr: fall?.spin,
  };
}
