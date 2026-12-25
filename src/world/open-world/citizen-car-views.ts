import { CITIZEN_SIM, type CitizenSim } from '../../../sim/world/citizen-sim.ts';
import type { ParkedDestinationCar } from '../../../sim/world/citizen-steps.ts';
import type { World } from '../../../sim/world/world.ts';
import { drivewayColliderId } from './citizen-activity-queries.ts';
import type { RemoteCitizenRender } from './citizen-remote-views.ts';
import type { CitizenVehicleRig } from './citizen-vehicle-state.ts';
import type { FleetCar } from './fleet-view.ts';

export interface CitizenCarView extends FleetCar {
  readonly citizenId: number;
  readonly parked: boolean;
}

export interface HomeCar {
  readonly citizenId: number;
  readonly lotIndex: number;
  readonly hasDriveway: boolean;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly paint: number;
}

export interface CitizenCarSource {
  readonly online: boolean;
  readonly remotes: ReadonlyMap<number, RemoteCitizenRender>;
  readonly sim: CitizenSim;
  readonly rigs: ReadonlyMap<number, CitizenVehicleRig>;
  readonly parked: readonly ParkedDestinationCar[];
  readonly homes: readonly HomeCar[];
  readonly isHomeCarParked: (lotIndex: number) => boolean;
  readonly parkedWrecked: ReadonlySet<number>;
  readonly taken: ReadonlySet<number>;
  readonly parkedReach: number;
  readonly capacity: number;
}

export function listHomeCars(world: World, sim: CitizenSim): HomeCar[] {
  return world.houseLots.flatMap((lot, lotIndex) => {
    const citizenId = sim.registry.homePrimaryByLot.get(lotIndex);
    const owner = citizenId === undefined ? undefined : sim.registry.citizens[citizenId];
    if (!owner) return [];
    const { homeDrive: { x, z, yaw }, paint } = owner;
    return [{ citizenId: owner.id, lotIndex, hasDriveway: lot.car !== null, x, z, yaw, paint }];
  });
}

export function parkAtHome(homes: readonly HomeCar[], isParked: (lotIndex: number) => boolean, x: number, z: number, reach: number, out: ParkedDestinationCar[]): void {
  for (const home of homes) {
    if (home.hasDriveway || (home.x - x) ** 2 + (home.z - z) ** 2 > reach * reach || !isParked(home.lotIndex)) continue;
    out.push({ citizenId: home.citizenId, stallId: drivewayColliderId(home.lotIndex), x: home.x, z: home.z, yaw: home.yaw, paint: home.paint });
  }
}

export function listCitizenCars(source: CitizenCarSource, x: number, z: number, out: CitizenCarView[]): void {
  out.length = 0;
  const { rigs, taken, capacity } = source;
  const reachSq = CITIZEN_SIM.despawnRadius * CITIZEN_SIM.despawnRadius;
  if (source.online) {
    for (const r of source.remotes.values()) {
      if (!r.inVehicle || taken.has(r.id) || (r.x - x) ** 2 + (r.z - z) ** 2 > reachSq) continue;
      if (out.length >= capacity) break;
      const rig = rigs.get(r.id);
      out.push({
        citizenId: r.id, parked: false,
        structure: rig?.chassis, x: r.x, y: rig ? rig.y : 0, z: r.z, yaw: r.yaw,
        pitch: rig ? rig.pitch : 0, roll: rig ? rig.roll : 0, steer: r.steer, paint: r.paint,
        strobe: false, dim: r.wrecked, charred: r.wrecked, braking: r.braking,
        exhaust: { key: r, speed: r.wrecked ? 0 : Math.max(r.speed, r.renderSpeed) },
      });
    }
  } else {
    for (const agent of source.sim.active.values()) {
      if (!agent.inVehicle || taken.has(agent.id) || (agent.x - x) ** 2 + (agent.z - z) ** 2 > reachSq) continue;
      if (out.length >= capacity) break;
      const rig = rigs.get(agent.id);
      out.push({
        citizenId: agent.id, parked: false,
        structure: rig?.chassis, x: agent.x, y: rig ? rig.y : 0, z: agent.z, yaw: agent.yaw,
        pitch: rig ? rig.pitch : 0, roll: rig ? rig.roll : 0, steer: agent.steer, paint: agent.profile.paint,
        strobe: false, dim: agent.wrecked, charred: agent.wrecked, braking: agent.braking,
        exhaust: { key: agent, speed: agent.wrecked ? 0 : agent.speed },
      });
    }
  }
  const parkedSq = source.parkedReach * source.parkedReach;
  for (const p of source.parked) {
    if (taken.has(p.citizenId)) continue;
    if (out.length >= capacity) break;
    if ((p.x - x) ** 2 + (p.z - z) ** 2 > parkedSq) continue;
    out.push({
      citizenId: p.citizenId, parked: true,
      x: p.x, y: 0, z: p.z, yaw: p.yaw, pitch: 0, paint: p.paint,
      strobe: false, dim: true, charred: source.parkedWrecked.has(p.citizenId), braking: false,
    });
  }
  for (const home of source.homes) {
    if (out.length >= capacity) break;
    if (!home.hasDriveway || (home.x - x) ** 2 + (home.z - z) ** 2 > reachSq || !source.isHomeCarParked(home.lotIndex)) continue;
    out.push({
      citizenId: home.citizenId, parked: true,
      x: home.x, y: 0, z: home.z, yaw: home.yaw, pitch: 0, paint: home.paint,
      strobe: false, dim: true, charred: source.parkedWrecked.has(drivewayColliderId(home.lotIndex)), braking: false,
    });
  }
}
