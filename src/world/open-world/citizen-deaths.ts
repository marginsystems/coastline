import type { ResidentDecision } from '../../../net/resident-wire.ts';
import { isIndoorPhase } from '../../../sim/world/citizen-schedule.ts';
import type { CitizenSim } from '../../../sim/world/citizen-state.ts';
import { carLocationForPhase } from '../../../sim/world/citizen-steps.ts';
import type { CitizenCarLocation, CitizenPhaseKind } from '../../../sim/world/citizens.ts';
import { readStorage, writeStorage } from '../../page.ts';
import type { EvictedCitizenDriver, RemoteCitizenRender } from './citizen-remote-views.ts';
import { CITIZEN_RIG, type CitizenWalkerFall } from './citizen-vehicle-state.ts';

const RESIDENT_HISTORY = 'coastline.residents.v1';

function restore(sim: CitizenSim): void {
  const saved = readStorage(RESIDENT_HISTORY);
  if (!saved) return;
  try {
    const rows: unknown = JSON.parse(saved);
    if (!Array.isArray(rows)) return;
    for (const row of rows) {
      if (!Array.isArray(row)) continue;
      const [id, seed, car]: unknown[] = row;
      if (typeof id !== 'number' || typeof seed !== 'number' || sim.registry.citizens[id]?.seed !== seed) continue;
      if (car === 'home' || car === 'work-park' || car === 'leisure-park' || car === 'none') sim.deceased.set(id, car);
    }
  } catch {
    return;
  }
}

function settle(fall: CitizenWalkerFall, phase: CitizenPhaseKind, x: number, z: number, floor: number) {
  fall.fatal = phase;
  fall.down = fall.duration = CITIZEN_RIG.walkerKnockoutSeconds;
  fall.grace = CITIZEN_RIG.bodySeconds;
  if (isIndoorPhase(phase)) {
    fall.floor = floor;
    fall.x = x;
    fall.z = z;
    fall.vx *= 0.1;
    fall.vz *= 0.1;
    fall.vy *= 0.5;
  }
}

export function createResidentHistory(
  sim: CitizenSim, remotes: Map<number, RemoteCitizenRender>, evicted: Map<number, EvictedCitizenDriver>,
  falls: Map<number, CitizenWalkerFall>, persist: boolean,
) {
  const offline = new Map<number, CitizenCarLocation>();
  let inRoom = false;
  if (persist) restore(sim);
  return {
    switchRoom(next: boolean) {
      if (inRoom === next) return false;
      inRoom = next;
      if (next) {
        offline.clear();
        for (const [id, location] of sim.deceased) offline.set(id, location);
      }
      sim.deceased.clear();
      if (!next) for (const [id, location] of offline) sim.deceased.set(id, location);
      sim.active.clear();
      sim.activeVehicleIds.clear();
      sim.memories.clear();
      sim.hijackedIds.clear();
      sim.reservedIds.clear();
      sim.promotedObservers = null;
      sim.promoteAccumulator = 1;
      return true;
    },
    decide({ id, status }: ResidentDecision) {
      if (!inRoom || !sim.registry.citizens[id]) return;
      if (status === 'alive') {
        if (!sim.deceased.delete(id)) return;
        falls.delete(id);
        falls.delete(-1 - id);
        sim.promotedObservers = null;
        sim.promoteAccumulator = 1;
      } else {
        sim.deceased.set(id, status === 'driver' ? 'none' : status);
        const agent = sim.active.get(id) ?? remotes.get(id);
        if (agent?.inVehicle && agent.wrecked) return;
      }
      evicted.delete(id);
      sim.active.delete(id);
      sim.activeVehicleIds.delete(id);
      sim.reservedIds.delete(id);
      sim.memories.delete(id);
      remotes.delete(id);
    },
    kill(id: number, seated = false) {
      const profile = sim.registry.citizens[id];
      if (!profile || sim.deceased.has(id)) return;
      const agent = sim.active.get(id) ?? remotes.get(id);
      const driver = evicted.get(id);
      const target = driver ?? agent;
      if (!target || (!seated && !driver && agent?.inVehicle)) return;
      const phase = !driver && agent ? agent.phase : 'walking-home';
      const car = seated || driver || profile.outing ? 'none' : carLocationForPhase(phase, false, false);
      sim.deceased.set(id, car === 'driving' ? 'none' : car);
      const fall = falls.get(driver ? -1 - id : id);
      if (fall) settle(fall, phase, target.x, target.z, phase === 'at-work' ? profile.workFloorY : profile.homeFloorY);
      evicted.delete(id);
      if (!agent?.inVehicle || !agent.wrecked) {
        sim.active.delete(id);
        sim.activeVehicleIds.delete(id);
        sim.memories.delete(id);
        remotes.delete(id);
      }
      sim.reservedIds.delete(id);
      if (!inRoom && persist) {
        const rows = Array.from(sim.deceased, ([index, parked]) => [index, sim.registry.citizens[index]?.seed, parked]);
        writeStorage(RESIDENT_HISTORY, JSON.stringify(rows));
      }
    },
  };
}
