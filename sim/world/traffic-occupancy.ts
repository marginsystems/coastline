import { isStillInSpace, type LeavingCarView } from './citizen-maneuver.ts';
import type { CitizenSim } from './citizen-state.ts';
import { collectParkedDestinationCars, type ParkedDestinationCar } from './citizen-steps.ts';
import type { CitizenCarLocation, ObserverPoint } from './citizens.ts';
import { vehicleUser, type RoadUser } from './road-users.ts';

export function refreshParking(sim: CitizenSim, observers: readonly ObserverPoint[], radius: number): void {
  const parked: ParkedDestinationCar[] = [];
  const seen = new Set<number>();
  const locations = new Map<number, CitizenCarLocation>();
  sim.parked.length = 0;
  for (const observer of observers) {
    collectParkedDestinationCars(sim.registry, observer.x, observer.z, radius, sim.lastTotalMinutes,
      sim.activeVehicleIds, sim.active, sim.memories, parked, locations, sim.deceased);
    for (const car of parked) {
      if (seen.has(car.stallId) || sim.hijackedIds.has(car.citizenId)) continue;
      seen.add(car.stallId);
      sim.parked.push({ ...vehicleUser({ ...car, speed: 0 }), parked: true, id: car.citizenId });
    }
  }
}

export function splitTraffic<T extends Omit<LeavingCarView, 'profile'>>(active: ReadonlyMap<number, T>): { moving: Map<number, T>; waiting: RoadUser[] } {
  const moving = new Map(active);
  const waiting: RoadUser[] = [];
  for (const agent of active.values()) {
    if (!isStillInSpace(agent)) continue;
    moving.delete(agent.id);
    waiting.push({ ...vehicleUser(agent), parked: true, id: agent.id });
  }
  return { moving, waiting };
}

export function stationaryUsers(parked: readonly RoadUser[], active: ReadonlySet<number>): RoadUser[] {
  return parked.filter(b => b.id === undefined || !active.has(b.id));
}
