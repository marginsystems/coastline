import { beginBoarding } from './boarding.ts';
import type { SimEvent } from './combat.ts';
import { M } from './dmath.ts';
import type { PlayerState } from './player.ts';
import { createPatrols } from './patrols.ts';
import { nearestEnterableVehicle, spawnVehicles, VEHICLE_SIM, type Vehicle } from './vehicles.ts';
import type { World } from './world.ts';
import { POLICE, reportCrime, type Police, type Cop } from './world/police.ts';
import type { TownCar } from './world/town.ts';

const FLEET = {
  trafficId: 10000, patrolId: 20000, takeSpeed: 3.5, interceptRadius: 3.35, trafficHp: 140,
  labels: { coupe: 'Malibu Coupe', sedan: 'Sedan', cruiser: 'Patrol Car', ambulance: 'Ambulance' },
} as const;

type StreetSource = { cop: Cop } | { town: TownCar };

export function createStreetFleet(world: World, vehicles: Vehicle[], police: Police, traffic: TownCar[]) {
  const patrols = createPatrols(world, police);
  let parked = new WeakMap<Cop | TownCar, Vehicle>();
  const live = new Map<Vehicle, StreetSource>();
  const fleet: Vehicle[] = [];

  function sync(source: StreetSource, id: number) {
    const car = 'cop' in source ? source.cop : source.town;
    const kind = 'cop' in source ? 'cruiser' : source.town.ambulance ? 'ambulance' : 'sedan';
    let v = parked.get(car);
    if (!v) {
      const spec = { kind, x: car.x, z: car.z, yaw: car.yaw, paint: kind === 'sedan' ? 'silver' : 'white' } as const;
      const template = spawnVehicles([spec], world)[0];
      if (!template) return;
      v = { ...template, id, livery: 'town' in source ? source.town.paint : null };
      parked.set(car, v);
    }
    const state = v.car;
    state.x = car.x;
    state.z = car.z;
    state.yaw = car.yaw;
    state.vx = M.sin(car.yaw) * car.speed;
    state.vz = M.cos(car.yaw) * car.speed;
    state.speed = state.forwardSpeed = car.speed;
    v.air.y = world.groundAt(car.x, car.z);
    v.hp = 'cop' in source ? source.cop.mode === 'wrecked' ? 0 : source.cop.health * VEHICLE_SIM.maxHp / POLICE.health
      : (source.town.integrity ?? FLEET.trafficHp) * VEHICLE_SIM.maxHp / FLEET.trafficHp;
    live.set(v, source);
    fleet.push(v);
    if ('cop' in source) patrols.assign(source.cop, v);
  }

  function refresh(active: boolean) {
    fleet.length = 0;
    fleet.push(...vehicles);
    live.clear();
    if (active) {
      traffic.forEach((town, i) => { if (!town.taken) sync({ town }, FLEET.trafficId + i); });
      for (const cop of police.cops) sync({ cop }, FLEET.patrolId + cop.id);
    }
    patrols.prune(active);
  }

  function nearest(p: PlayerState): Vehicle | null {
    let best = nearestEnterableVehicle(vehicles, p.x, p.y, p.z);
    let distance = best ? M.hypot(best.car.x - p.x, best.car.z - p.z) : VEHICLE_SIM.enterRadius;
    for (const [v] of live) {
      const gap = M.hypot(v.car.x - p.x, v.car.z - p.z);
      if (gap >= distance || Math.abs(v.air.y - p.y) > 1.8 || v.hp <= 0) continue;
      if (Math.abs(v.car.speed) > (gap <= FLEET.interceptRadius ? FLEET.takeSpeed : VEHICLE_SIM.boardSpeedLimit)) continue;
      best = v;
      distance = gap;
    }
    return best;
  }

  function board(id: number, p: PlayerState, v: Vehicle, buttons: number, events: SimEvent[]) {
    const source = live.get(v);
    const car = v.car, speed = car.speed;
    if (source) car.speed = 0;
    if (!beginBoarding(id, p, v, fleet, world, buttons)) {
      car.speed = speed;
      return false;
    }
    if (!source) return true;
    car.forwardSpeed = car.vx = car.vz = 0;
    Object.assign(v.spawn, { x: car.x, z: car.z, yaw: car.yaw });
    vehicles.push(v);
    live.delete(v);
    if ('cop' in source) {
      const at = police.cops.indexOf(source.cop);
      if (at >= 0) police.cops.splice(at, 1);
      patrols.displaced(source.cop);
    } else source.town.taken = true;
    const event = reportCrime(police, 'cop' in source ? 'hit-cop' : 'hit-traffic', true);
    if (event?.kind === 'wanted') events.push({ kind: 'wanted', level: event.level });
    return true;
  }

  return {
    patrols, fleet, refresh, nearest, board,
    label: (v: Vehicle) => '[F] ' + (live.has(v) ? 'Take ' : 'Enter ') + FLEET.labels[v.kind],
    reset() {
      parked = new WeakMap();
      for (const town of traffic) town.taken = false;
      patrols.reset();
      refresh(false);
    },
  };
}
