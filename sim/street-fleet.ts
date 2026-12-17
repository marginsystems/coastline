import { strikeCar } from './car.ts';
import { createChassis, stepChassis } from './chassis.ts';
import { beginBoarding } from './boarding.ts';
import type { CitizenVehicleBridge, CitizenVehicleCollider, CitizenVehicleImpact } from './citizen-contacts.ts';
import type { SimEvent } from './combat.ts';
import { M } from './dmath.ts';
import type { PlayerState } from './player.ts';
import { createPatrols } from './patrols.ts';
import { nearestEnterableVehicle, resolveVehicleContacts, spawnVehicles, VEHICLE_SIM, type Vehicle } from './vehicles.ts';
import type { World } from './world.ts';
import { POLICE, reportCrime, type Police, type Cop } from './world/police.ts';
import type { TownCar } from './world/town.ts';

const FLEET = {
  trafficId: 10000, patrolId: 20000, citizenId: 50000, drivewayId: 60000, takeSpeed: 5.5, interceptRadius: 3.6, trafficHp: 140, maxPromotedParked: 16,
  labels: {
    coupe: 'Malibu Coupe',
    vantage: 'Solara V12 GT',
    gt4rs: 'Weissach GT4 RS',
    gts911: 'Apex 991 GTS',
    gt: 'Apex 930 Turbo',
    suv: 'Malibu SRT-8 4x4',
    supercar: 'Monza 458 GT',
    sedan: 'Sedan',
    cruiser: 'Patrol Car',
    ambulance: 'Ambulance',
    jet: 'Sunset Viper Jet',
    cart: 'Turbo Shopping Cart',
    banana: 'Malibu Banana Mobile',
    duck: 'S.S. Quack',
    ufo: 'Malibu Saucer UFO',
    couch: 'Malibu Lounge Couch',
  },
} as const;

type StreetSource = { cop: Cop } | { town: TownCar } | { citizen: CitizenVehicleCollider };

export function createStreetFleet(
  world: World,
  vehicles: Vehicle[],
  police: Police,
  traffic: TownCar[],
  citizenBridge?: CitizenVehicleBridge,
) {
  const patrols = createPatrols(world, police);
  let parked = new WeakMap<Cop | TownCar, Vehicle>();
  const citizenVehicles = new Map<number, Vehicle>();
  const seenCitizenIds = new Set<number>();
  const live = new Map<Vehicle, StreetSource>();
  const promotedParked: { readonly vehicle: Vehicle; readonly citizenId: number }[] = [];
  const fleet: Vehicle[] = [];

  function syncCitizen(collider: CitizenVehicleCollider) {
    if (collider.wrecked) return;
    seenCitizenIds.add(collider.id);
    let v = citizenVehicles.get(collider.id);
    if (!v || (collider.paint !== undefined && v.livery !== collider.paint)) {
      const id = collider.id >= 0 ? FLEET.citizenId + collider.id : FLEET.drivewayId + (-1000 - collider.id);
      const spec = { kind: 'sedan', x: collider.x, z: collider.z, yaw: collider.yaw, paint: 'silver' } as const;
      const template = v ?? spawnVehicles([spec], world)[0];
      if (!template) return;
      v = { ...template, id, livery: collider.paint ?? template.livery ?? 0x9aa4b2 };
      citizenVehicles.set(collider.id, v);
    }
    const state = v.car;
    state.structure ??= createChassis('sedan');
    state.impact = 0;
    state.x = collider.x;
    state.z = collider.z;
    state.yaw = collider.yaw;
    state.vx = collider.vx;
    state.vz = collider.vz;
    state.speed = state.forwardSpeed = collider.speed;
    v.air.y = world.groundAt(collider.x, collider.z);
    v.hp = VEHICLE_SIM.maxHp;
    live.set(v, { citizen: collider });
  }

  function sync(source: { cop: Cop } | { town: TownCar }, id: number) {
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
    state.structure = car.structure ??= createChassis(kind);
    state.impact = 0;
    state.x = car.x;
    state.z = car.z;
    state.yaw = car.yaw;
    state.vx = M.sin(car.yaw) * car.speed;
    state.vz = M.cos(car.yaw) * car.speed;
    if ('town' in source) {
      state.vx += source.town.shoveX;
      state.vz += source.town.shoveZ;
    } else {
      state.vx += M.cos(car.yaw) * source.cop.slip;
      state.vz -= M.sin(car.yaw) * source.cop.slip;
    }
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
    seenCitizenIds.clear();
    if (active) {
      traffic.forEach((town, i) => { if (!town.taken) sync({ town }, FLEET.trafficId + i); });
      for (const cop of police.cops) sync({ cop }, FLEET.patrolId + cop.id);
      if (citizenBridge) {
        for (const collider of citizenBridge.colliders) syncCitizen(collider);
      }
    }
    for (const id of citizenVehicles.keys()) {
      if (!seenCitizenIds.has(id)) citizenVehicles.delete(id);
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
    if (!beginBoarding(id, p, v, fleet, world, buttons, events)) {
      car.speed = speed;
      return false;
    }
    if (!source) return true;
    car.forwardSpeed = car.vx = car.vz = 0;
    Object.assign(v.spawn, { x: car.x, z: car.z, yaw: car.yaw });
    vehicles.push(v);
    if (!fleet.includes(v)) fleet.push(v);
    live.delete(v);
    if ('cop' in source) {
      const at = police.cops.indexOf(source.cop);
      if (at >= 0) police.cops.splice(at, 1);
      patrols.displaced(source.cop);
      const event = reportCrime(police, 'hit-cop', true);
      if (event?.kind === 'wanted') events.push({ kind: 'wanted', level: event.level });
    } else if ('town' in source) {
      source.town.taken = true;
      const event = reportCrime(police, 'hit-traffic', true);
      if (event?.kind === 'wanted') events.push({ kind: 'wanted', level: event.level });
    } else {
      const cid = source.citizen.id;
      const wasDriving = source.citizen.parked !== true;
      citizenVehicles.delete(cid);
      if (citizenBridge) {
        const idx = citizenBridge.colliders.indexOf(source.citizen);
        if (idx >= 0) citizenBridge.colliders.splice(idx, 1);
        citizenBridge.onHijack?.(cid, car.x, car.z, car.yaw, wasDriving);
      }
      if (wasDriving) {
        const event = reportCrime(police, 'hit-traffic', true);
        if (event?.kind === 'wanted') events.push({ kind: 'wanted', level: event.level });
      }
    }
    return true;
  }

  function wakeParkedCitizen(collider: CitizenVehicleCollider, impact: CitizenVehicleImpact): boolean {
    if (collider.wrecked) return false;
    const id = collider.id >= 0 ? FLEET.citizenId + collider.id : FLEET.drivewayId + (-1000 - collider.id);
    if (vehicles.some((cand) => cand.id === id)) return false;
    let evictIdx = -1;
    if (promotedParked.length >= FLEET.maxPromotedParked) {
      let farthestSq = -1;
      for (let i = 0; i < promotedParked.length; i++) {
        const entry = promotedParked[i];
        if (!entry || entry.vehicle.driverId !== null || entry.vehicle.reservedBy !== null) continue;
        const d2 = (entry.vehicle.car.x - impact.x) ** 2 + (entry.vehicle.car.z - impact.z) ** 2;
        if (d2 > farthestSq) {
          farthestSq = d2;
          evictIdx = i;
        }
      }
      if (evictIdx < 0) return false;
    }
    const existing = citizenVehicles.get(collider.id);
    let v = existing;
    if (!v) {
      const spec = { kind: 'sedan', x: collider.x, z: collider.z, yaw: collider.yaw, paint: 'silver' } as const;
      const template = spawnVehicles([spec], world)[0];
      if (!template) return false;
      v = { ...template, id, livery: collider.paint ?? template.livery ?? 0x9aa4b2 };
    }
    if (evictIdx >= 0) {
      const evicted = promotedParked.splice(evictIdx, 1)[0];
      if (evicted) {
        const vi = vehicles.indexOf(evicted.vehicle);
        if (vi >= 0) vehicles.splice(vi, 1);
        const fi = fleet.indexOf(evicted.vehicle);
        if (fi >= 0) fleet.splice(fi, 1);
        citizenBridge?.onReleaseParked?.(evicted.citizenId);
      }
    }
    if (existing) {
      citizenVehicles.delete(collider.id);
      live.delete(existing);
    }
    const car = v.car;
    car.structure ??= createChassis('sedan');
    car.x = collider.x;
    car.z = collider.z;
    car.yaw = collider.yaw;
    car.vx = collider.vx;
    car.vz = collider.vz;
    car.speed = M.hypot(car.vx, car.vz);
    car.forwardSpeed = car.vx * M.sin(car.yaw) + car.vz * M.cos(car.yaw);
    car.yawRate = impact.npcDyawRate;
    v.air.y = world.groundAt(collider.x, collider.z);
    v.hp = VEHICLE_SIM.maxHp;
    Object.assign(v.spawn, { x: car.x, z: car.z, yaw: car.yaw });
    if (impact.forceB > 0.8) strikeCar(car, impact.forceB, impact.hitNx, impact.hitNz, impact.bias);
    vehicles.push(v);
    if (!fleet.includes(v)) fleet.push(v);
    promotedParked.push({ vehicle: v, citizenId: collider.id });
    citizenBridge?.onWakeParked?.(collider.id, impact.closingSpeed);
    return true;
  }

  return {
    patrols, fleet, refresh, nearest, board, wakeParkedCitizen,
    contacts(dt: number, primaryId: number, skipDynamicPair?: (a: Vehicle, b: Vehicle) => boolean) {
      resolveVehicleContacts(fleet, (a, b) => {
        if (skipDynamicPair?.(a, b)) return true;
        const first = live.get(a), second = live.get(b);
        const patrol = first && 'cop' in first ? first.cop : second && 'cop' in second ? second.cop : null;
        return !!patrol && !patrol.deployed && patrol.mode !== 'wrecked' && (a.driverId === primaryId || b.driverId === primaryId);
      });
      for (const [v, source] of live) {
        if ('citizen' in source) continue;
        const c = v.car, sx = M.sin(c.yaw), sz = M.cos(c.yaw);
        if (c.structure) stepChassis(c.structure, Math.abs(c.speed), dt, c, world.groundAt(c.x, c.z), false, v.air.y, world.groundAt);
        if ('town' in source) {
          const t = source.town;
          t.offsetX += c.x - t.x;
          t.offsetZ += c.z - t.z;
          t.x = c.x; t.z = c.z;
          t.shoveX = c.vx - sx * t.speed;
          t.shoveZ = c.vz - sz * t.speed;
        } else {
          const cop = source.cop;
          if (cop.mode === 'patrol') {
            cop.patrolOffset += (c.x - cop.x) * sz - (c.z - cop.z) * sx;
            cop.s += ((c.x - cop.x) * sx + (c.z - cop.z) * sz) * cop.dir;
          }
          cop.x = c.x; cop.z = c.z;
          cop.speed = c.vx * sx + c.vz * sz;
          cop.slip = c.vx * sz - c.vz * sx;
        }
      }
    },
    label: (v: Vehicle) => {
      const source = live.get(v);
      const take = source !== undefined && !('citizen' in source && source.citizen.parked === true);
      return '[F] ' + (take ? 'Take ' : 'Enter ') + FLEET.labels[v.kind];
    },
    reset() {
      for (const promoted of promotedParked) {
        const vi = vehicles.indexOf(promoted.vehicle);
        if (vi >= 0) vehicles.splice(vi, 1);
      }
      promotedParked.length = 0;
      parked = new WeakMap();
      citizenVehicles.clear();
      citizenBridge?.onReset?.();
      for (const town of traffic) {
        town.taken = false;
        town.structure = createChassis(town.ambulance ? 'ambulance' : 'sedan');
      }
      patrols.reset();
      refresh(false);
    },
  };
}
