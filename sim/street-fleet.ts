import { strikeCar } from './car.ts';
import { createChassis, stepChassis } from './chassis.ts';
import { beginBoarding, type BoardingHooks } from './boarding.ts';
import { resolveStreetContacts, type CitizenVehicleBridge, type CitizenVehicleCollider, type CitizenVehicleImpact } from './citizen-contacts.ts';
import type { SimEvent } from './combat.ts';
import { M } from './dmath.ts';
import type { BoardingOccupant, PlayerState } from './player.ts';
import { createPatrols } from './patrols.ts';
import { driverSeatWorld, nearestEnterableVehicle, spawnVehicles, VEHICLE_SIM, type Vehicle } from './vehicles.ts';
import type { World } from './world.ts';
import { POLICE, reportCrime, type Police, type Cop } from './world/police.ts';
import { confineToStreet } from './world/street-confine.ts';
import { setTownMomentum, type TownCar } from './world/town.ts';

const FLEET = {
  shoveSeconds: 0.45, trafficId: 10000, patrolId: 20000, citizenId: 50000, drivewayId: 60000, takeSpeed: VEHICLE_SIM.interceptSpeedLimit, interceptRadius: VEHICLE_SIM.enterRadius, trafficHp: 140, maxPromotedParked: 16,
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
  const pendingHijacks = new Map<number, {
    readonly vehicle: Vehicle;
    readonly source: StreetSource;
    promoted: boolean;
    completed: boolean;
    readonly unoccupied?: boolean;
  }>();
  const fleet: Vehicle[] = [];

  function syncCitizen(collider: CitizenVehicleCollider) {
    if (collider.wrecked) return;
    seenCitizenIds.add(collider.id);
    let v = citizenVehicles.get(collider.id);
    if (!v || (v.reservedBy === null && collider.paint !== undefined && v.livery !== collider.paint)) {
      const id = collider.id >= 0 ? FLEET.citizenId + collider.id : FLEET.drivewayId + (-1000 - collider.id);
      const spec = { kind: collider.kind ?? 'sedan', x: collider.x, z: collider.z, yaw: collider.yaw, paint: 'silver' } as const;
      const template = v ?? spawnVehicles([spec], world)[0];
      if (!template) return;
      v = { ...template, id, livery: collider.paint ?? template.livery ?? 0x9aa4b2 };
      citizenVehicles.set(collider.id, v);
    }
    const state = v.car;
    state.structure ??= createChassis(collider.kind ?? 'sedan');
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
    state.wheelAngle = car.steer ?? 0;
    state.yawRate = car.yawRate ?? 0;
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
    for (const pending of pendingHijacks.values()) {
      if (!pending.promoted && !fleet.includes(pending.vehicle)) {
        fleet.push(pending.vehicle);
      }
    }
    for (const id of citizenVehicles.keys()) {
      if (!seenCitizenIds.has(id)) {
        const existing = citizenVehicles.get(id);
        if (!existing || !pendingHijacks.has(existing.id)) citizenVehicles.delete(id);
      }
    }
    patrols.prune(active);
  }

  function nearest(p: PlayerState): Vehicle | null {
    let best = nearestEnterableVehicle(vehicles, p.x, p.y, p.z);
    let distance = best ? M.hypot(best.car.x - p.x, best.car.z - p.z) : VEHICLE_SIM.enterRadius;
    for (const [v, source] of live) {
      if (police.report && 'cop' in source) continue;
      const gap = M.hypot(v.car.x - p.x, v.car.z - p.z);
      if (gap >= distance || Math.abs(v.air.y - p.y) > 1.8 || v.hp <= 0) continue;
      if (Math.abs(v.car.speed) > FLEET.takeSpeed) continue;
      best = v;
      distance = gap;
    }
    return best;
  }

  function promoteStreetSource(v: Vehicle, source: StreetSource): void {
    const car = v.car;
    car.forwardSpeed = car.vx = car.vz = car.speed = 0;
    Object.assign(v.spawn, { x: car.x, z: car.z, yaw: car.yaw });
    if (!vehicles.includes(v)) vehicles.push(v);
    if (!fleet.includes(v)) fleet.push(v);
    live.delete(v);
    if ('cop' in source) {
      const at = police.cops.indexOf(source.cop);
      if (at >= 0) police.cops.splice(at, 1);
      patrols.displaced(source.cop);
    } else if ('town' in source) {
      source.town.reserved = false;
      source.town.taken = true;
      source.town.suppressEvict = true;
    } else {
      const cid = source.citizen.id;
      citizenVehicles.delete(cid);
      if (citizenBridge) {
        const idx = citizenBridge.colliders.indexOf(source.citizen);
        if (idx >= 0) citizenBridge.colliders.splice(idx, 1);
        citizenBridge.onClaimForHijack?.(cid);
      }
    }
  }

  function finalizeHijack(source: StreetSource, ejectX: number, ejectZ: number, ejectYaw: number, events: SimEvent[]): void {
    if ('cop' in source) {
      const event = reportCrime(police, 'hit-cop', true);
      if (event?.kind === 'wanted') events.push({ kind: 'wanted', level: event.level });
    } else if ('town' in source) {
      source.town.suppressEvict = false;
      source.town.evictPose = { x: ejectX, z: ejectZ, yaw: ejectYaw };
      const event = reportCrime(police, 'hit-traffic', true);
      if (event?.kind === 'wanted') events.push({ kind: 'wanted', level: event.level });
    } else {
      const cid = source.citizen.id;
      const wasDriving = source.citizen.parked !== true;
      citizenBridge?.onHijack?.(cid, ejectX, ejectZ, ejectYaw, wasDriving, true);
      if (wasDriving) {
        const event = reportCrime(police, 'hit-traffic', true);
        if (event?.kind === 'wanted') events.push({ kind: 'wanted', level: event.level });
      }
    }
  }

  const boardingHooks: BoardingHooks = {
    onEjectStart(vehicleId) {
      const pending = pendingHijacks.get(vehicleId);
      if (!pending || pending.promoted) return;
      pending.promoted = true;
      promoteStreetSource(pending.vehicle, pending.source);
    },
    onEjectComplete(vehicleId, occupant, events) {
      const pending = pendingHijacks.get(vehicleId);
      if (!pending || pending.completed) return;
      pending.completed = true;
      pendingHijacks.delete(vehicleId);
      finalizeHijack(pending.source, occupant.x, occupant.z, occupant.yaw, events);
    },
    onEnterComplete(vehicleId) {
      pendingHijacks.delete(vehicleId);
    },
    onAbort(vehicleId, occupant, phase, events) {
      const pending = pendingHijacks.get(vehicleId);
      if (!pending) return;
      pendingHijacks.delete(vehicleId);
      if (pending.unoccupied && phase === 'approach' && 'citizen' in pending.source) {
        const vi = vehicles.indexOf(pending.vehicle);
        if (vi >= 0) vehicles.splice(vi, 1);
        const col = pending.source.citizen;
        if (citizenBridge && !citizenBridge.colliders.includes(col)) {
          citizenBridge.colliders.push(col);
        }
        citizenBridge?.onReleaseParked?.(col.id);
        return;
      }
      if (!pending.promoted) {
        if ('citizen' in pending.source) {
          citizenBridge?.onReserve?.(pending.source.citizen.id, false);
        } else if ('town' in pending.source) {
          pending.source.town.reserved = false;
        }
        return;
      }
      if (!pending.completed) {
        pending.completed = true;
        const fx = occupant ? occupant.x : pending.vehicle.car.x;
        const fz = occupant ? occupant.z : pending.vehicle.car.z;
        const fyaw = occupant ? occupant.yaw : pending.vehicle.car.yaw;
        finalizeHijack(pending.source, fx, fz, fyaw, events);
      }
    },
  };

  function hasSeatedDriver(source: StreetSource): boolean {
    if ('citizen' in source) return source.citizen.parked !== true;
    if ('town' in source) return !source.town.taken;
    const unit = patrols.units.get(source.cop);
    if (!unit) return true;
    return unit.officers.some((o) => o.player.alive && o.player.mode.kind === 'driving');
  }

  function makeOccupant(v: Vehicle, source: StreetSource): BoardingOccupant {
    const seat = driverSeatWorld(v);
    if ('citizen' in source) {
      return {
        kind: 'citizen',
        sourceId: source.citizen.id,
        seed: source.citizen.id * 7919 + 17,
        x: seat.x, y: seat.y, z: seat.z, yaw: v.car.yaw,
        progress: 0, committed: false,
      };
    }
    if ('town' in source) {
      const idx = Math.max(0, traffic.indexOf(source.town));
      return {
        kind: 'town',
        sourceId: idx,
        seed: 0x2f1d + idx * 7,
        x: seat.x, y: seat.y, z: seat.z, yaw: v.car.yaw,
        progress: 0, committed: false,
      };
    }
    return {
      kind: 'cop',
      sourceId: source.cop.id,
      seed: 0x51a7 + source.cop.id * 13,
      x: seat.x, y: seat.y, z: seat.z, yaw: v.car.yaw,
      progress: 0, committed: false,
    };
  }

  function board(id: number, p: PlayerState, v: Vehicle, buttons: number, events: SimEvent[]) {
    const source = live.get(v);
    if (!source) {
      return beginBoarding(id, p, v, fleet, world, buttons, events);
    }
    const occupied = hasSeatedDriver(source);
    if (!occupied) {
      if (!beginBoarding(id, p, v, fleet, world, buttons, events)) return false;
      promoteStreetSource(v, source);
      if ('citizen' in source) {
        pendingHijacks.set(v.id, { vehicle: v, source, promoted: true, completed: true, unoccupied: true });
        citizenBridge?.onHijack?.(source.citizen.id, v.car.x, v.car.z, v.car.yaw, false, false);
      } else if ('cop' in source) {
        const event = reportCrime(police, 'hit-cop', true);
        if (event?.kind === 'wanted') events.push({ kind: 'wanted', level: event.level });
      }
      return true;
    }

    const occupant = makeOccupant(v, source);
    if (!beginBoarding(id, p, v, fleet, world, buttons, events, occupant)) return false;
    pendingHijacks.set(v.id, { vehicle: v, source, promoted: false, completed: false });
    if ('citizen' in source) {
      citizenBridge?.onReserve?.(source.citizen.id, true);
    } else if ('town' in source) {
      source.town.reserved = true;
    } else {
      source.cop.speed = Math.min(source.cop.speed, 2.2);
    }
    return true;
  }

  function wakeParkedCitizen(collider: CitizenVehicleCollider, impact: Pick<CitizenVehicleImpact, 'x' | 'z' | 'forceB' | 'hitNx' | 'hitNz' | 'bias' | 'npcDyawRate' | 'closingSpeed'>): boolean {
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
      const spec = { kind: collider.kind ?? 'sedan', x: collider.x, z: collider.z, yaw: collider.yaw, paint: 'silver' } as const;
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
    car.structure ??= createChassis(collider.kind ?? 'sedan');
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
    promotedParked,
    resumeParking([, id = 0, x = 0, z = 0, yaw = 0, vx = 0, vz = 0, spin = 0]: number[]) {
      wakeParkedCitizen({ id, x, z, yaw, vx, vz, speed: M.hypot(vx, vz), wrecked: false, parked: true },
        { x, z, forceB: 0, hitNx: 0, hitNz: 0, bias: 0, npcDyawRate: spin, closingSpeed: 0 });
    },
    releaseRoomParking() {
      for (const entry of promotedParked.slice()) {
        const v = entry.vehicle;
        if (v.driverId !== null || v.reservedBy !== null) continue;
        promotedParked.splice(promotedParked.indexOf(entry), 1);
        if (vehicles.includes(v)) vehicles.splice(vehicles.indexOf(v), 1);
        if (fleet.includes(v)) fleet.splice(fleet.indexOf(v), 1);
        citizenBridge?.onReleaseParked?.(entry.citizenId);
      }
    },
    isRoomCruiser: (v: Vehicle) => { const s = live.get(v); return Boolean(police.report && s && 'cop' in s); },
    patrols, fleet, boardingHooks, refresh, nearest, board, wakeParkedCitizen,
    contacts(dt: number, primaryId: number, skipDynamicPair?: (a: Vehicle, b: Vehicle) => boolean, freeroam = true) {
      const local = fleet.filter(v => {
        const source = live.get(v);
        return !source || (!('citizen' in source) && !('cop' in source && police.report && !citizenBridge?.onContactFrame));
      });
      resolveStreetContacts(local, freeroam ? citizenBridge : undefined, wakeParkedCitizen, (a, b) => {
        if (pendingHijacks.get(a.id)?.promoted === false || pendingHijacks.get(b.id)?.promoted === false) return true;
        if (skipDynamicPair?.(a, b)) return true;
        const first = live.get(a), second = live.get(b);
        const patrol = first && 'cop' in first ? first.cop : second && 'cop' in second ? second.cop : null;
        if (police.report && patrol) return !citizenBridge?.onContactFrame;
        return !!patrol && !patrol.deployed && patrol.mode !== 'wrecked' && (a.driverId === primaryId || b.driverId === primaryId);
      }, world.groundAt, v => live.has(v), primaryId, v => {
        const source = live.get(v);
        if (!source) return;
        if ('cop' in source) return [2, source.cop.id];
        if ('town' in source && source.town.ambulance) return [3, traffic.filter(t => t.ambulance).indexOf(source.town)];
      }, body => confineToStreet(world.malibu, body));
      for (const [v, source] of live) {
        if ('citizen' in source) continue;
        const c = v.car, sx = M.sin(c.yaw), sz = M.cos(c.yaw);
        if (c.structure) stepChassis(c.structure, Math.abs(c.speed), dt, c, world.groundAt(c.x, c.z), false, v.air.y, world.groundAt);
        if ('town' in source) {
          const t = source.town;
          if (c.x !== t.x || c.z !== t.z || c.vx !== sx * t.speed + t.shoveX || c.vz !== sz * t.speed + t.shoveZ) setTownMomentum(t, c);
        } else {
          const cop = source.cop;
          if (police.report) {
            if (!citizenBridge?.onContactFrame || (c.x === cop.x && c.z === cop.z && c.vx === sx * cop.speed + sz * cop.slip &&
              c.vz === sz * cop.speed - sx * cop.slip)) continue;
            cop.shoveTimer = 0.55;
            cop.returningPose = { vx: c.vx, vz: c.vz };
          }
          if (c.impact > POLICE.hitFrom) cop.shoveTimer = FLEET.shoveSeconds;
          cop.yawRate = c.yawRate;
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
      pendingHijacks.clear();
      parked = new WeakMap();
      citizenVehicles.clear();
      citizenBridge?.onReset?.();
      for (const town of traffic) {
        town.taken = false;
        town.reserved = false;
        town.suppressEvict = false;
        town.evictPose = undefined;
        town.structure = createChassis(town.ambulance ? 'ambulance' : 'sedan');
      }
      patrols.reset();
      refresh(false);
    },
  };
}
