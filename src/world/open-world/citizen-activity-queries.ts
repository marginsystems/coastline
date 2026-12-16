import type { CitizenVehicleCollider } from '../../../sim/citizen-contacts.ts';
import { rayHitsVehicleOBB } from '../../../sim/combat.ts';
import { IMPACT_RULES } from '../../../sim/vehicle-impacts.ts';
import { overlapsVehicleHeight } from '../../../sim/vehicle-surfaces.ts';
import type { Vec3 } from '../../../sim/vec.ts';
import type { CitizenMoodTag } from '../../../sim/world/citizen-mood.ts';
import { damageCitizenVehicle, type CitizenSim } from '../../../sim/world/citizen-sim.ts';
import type { ParkedDestinationCar } from '../../../sim/world/citizen-steps.ts';
import { VEHICLES } from '../../../sim/world/vehicle-contact.ts';
import { CLOCK_HUD, type NearbyCitizenHudInfo } from '../../hud/clock-hud.ts';
import type { RemoteCitizenRender } from './citizen-remote-views.ts';
import { shootCitizenVehicleRig, type CitizenVehicleRig } from './citizen-vehicle-state.ts';
import type { FootHitCandidate, TrafficFootHit } from './town-activity.ts';

export interface CitizenTrafficCar {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly speed: number;
  readonly wrecked: boolean;
}

export function collectCitizenTraffic(
  online: boolean,
  remotes: ReadonlyMap<number, RemoteCitizenRender>,
  sim: CitizenSim,
  out: CitizenTrafficCar[],
): void {
  if (online) {
    for (const r of remotes.values()) {
      if (!r.inVehicle) continue;
      out.push({ x: r.x, y: 0, z: r.z, yaw: r.yaw, speed: r.wrecked ? 0 : r.speed, wrecked: r.wrecked });
    }
    return;
  }
  for (const agent of sim.active.values()) {
    if (!agent.inVehicle) continue;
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
): void {
  let count = 0;
  const write = (id: number, x: number, z: number, yaw: number, vx: number, vz: number, speed: number, wrecked: boolean, movable: boolean): void => {
    const effSpeed = wrecked ? Math.hypot(vx, vz) : speed;
    const existing = out[count];
    if (existing && existing.id === id) {
      existing.x = x; existing.z = z; existing.yaw = yaw;
      existing.vx = vx; existing.vz = vz; existing.speed = effSpeed; existing.wrecked = wrecked; existing.movable = movable;
    } else {
      out[count] = { id, x, z, yaw, vx, vz, speed: effSpeed, wrecked, movable };
    }
    count++;
  };
  if (online) {
    for (const r of remotes.values()) {
      if (!r.inVehicle) continue;
      write(r.id, r.x, r.z, r.yaw, r.vx, r.vz, Math.max(r.speed, r.renderSpeed), r.wrecked, true);
    }
  } else {
    for (const agent of sim.active.values()) {
      if (!agent.inVehicle) continue;
      write(agent.id, agent.x, agent.z, agent.yaw, agent.vx, agent.vz, agent.speed, agent.wrecked, true);
    }
  }
  if (hasObserver) {
    const colReachSq = parkedColliderReach * parkedColliderReach;
    for (const p of parkedCars) {
      if ((p.x - lastObserverX) ** 2 + (p.z - lastObserverZ) ** 2 > colReachSq) continue;
      write(p.citizenId, p.x, p.z, p.yaw, 0, 0, 0, false, false);
    }
  }
  out.length = count;
}

export function checkCitizenFootHits(
  online: boolean,
  remotes: ReadonlyMap<number, RemoteCitizenRender>,
  sim: CitizenSim,
  actors: readonly FootHitCandidate[],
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
      if (!r.inVehicle || r.wrecked) continue;
      checkCar(r.x, r.z, r.yaw, r.speed);
    }
    return hits;
  }
  for (const agent of sim.active.values()) {
    if (!agent.inVehicle || agent.wrecked) continue;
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
      if (r.phase === 'sleeping') continue;
      consider(sim.registry.citizens[r.id]?.name ?? `Citizen #${r.id}`, r.activityLabel, r.moodTag, r.energy, r.stress, r.aggression, r.delayMinutes, r.x, r.z);
    }
    return best;
  }
  for (const a of sim.active.values()) {
    if (a.phase === 'sleeping') continue;
    consider(a.profile.name, a.activityLabel, a.moodTag, a.energy, a.stress, a.aggression, a.delayMinutes, a.x, a.z);
  }
  return best;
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
): { readonly citizenId: number; readonly x: number; readonly y: number; readonly z: number; readonly destroyed: boolean } | null {
  let bestDist = maxDist;
  let hitId = -1;
  const spec = VEHICLES.sedan;
  if (online) {
    for (const r of remotes.values()) {
      if (!r.inVehicle) continue;
      const t = rayHitsVehicleOBB(origin, dir, bestDist, r.x, 0, r.z, r.yaw, spec.halfWidth, spec.height * 0.5, spec.halfLength);
      if (t !== null) {
        bestDist = t;
        hitId = r.id;
      }
    }
  } else {
    for (const a of sim.active.values()) {
      if (!a.inVehicle) continue;
      const t = rayHitsVehicleOBB(origin, dir, bestDist, a.x, 0, a.z, a.yaw, spec.halfWidth, spec.height * 0.5, spec.halfLength);
      if (t !== null) {
        bestDist = t;
        hitId = a.id;
      }
    }
  }
  if (hitId < 0) return null;
  const hitX = origin.x + dir.x * bestDist;
  const hitY = origin.y + dir.y * bestDist;
  const hitZ = origin.z + dir.z * bestDist;
  const rig = vehicleRigs.get(hitId);
  const hitPose = online ? remotes.get(hitId) : sim.active.get(hitId);
  if (rig && hitPose) shootCitizenVehicleRig(rig, hitPose.x, hitPose.z, hitPose.yaw, hitX, hitY, hitZ, damage);
  if (online) {
    return { citizenId: hitId, x: hitX, y: hitY, z: hitZ, destroyed: false };
  }
  const res = damageCitizenVehicle(sim, hitId, damage, totalMinutes);
  if (res?.destroyed) {
    const active = sim.active.get(hitId);
    if (active) {
      knownWrecked.add(hitId);
      spawnEvictedDriver(hitId, active.x, active.z, active.yaw);
    }
  }
  return { citizenId: hitId, x: hitX, y: hitY, z: hitZ, destroyed: res?.destroyed ?? false };
}
