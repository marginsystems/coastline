import { BOARDING, eased } from './boarding.ts';
import { DT } from './clock.ts';
import { applyCombatDamage, fireActorWeapon, type CombatTarget, type SimEvent } from './combat.ts';
import { doorRoute, span, type StepPoint } from './door-route.ts';
import { M } from './dmath.ts';
import { BTN } from './input.ts';
import { activeWeapon, createInventory, finishReload, giveFreeroamLoadout, startReload } from './inventory.ts';
import type { LootState } from './loot.ts';
import { clamp, lerp, wrapAngle } from './math.ts';
import { createPlayerState, launchPlayerRagdoll, MOVE, stepPlayerOnFoot, stepPlayerRagdoll, type PlayerState } from './player.ts';
import type { Rng } from './rng.ts';
import { canSee } from './sight.ts';
import { IMPACT_RULES } from './vehicle-impacts.ts';
import { carLocalToWorld, VEHICLE_SIM, type Vehicle } from './vehicles.ts';
import type { World } from './world.ts';
import { sightRange, type Cop, type Police } from './world/police.ts';
import { roadPointAt } from './world/roads.ts';

const PATROL = {
  displacedAft: 1.82, stolenDelay: 2.05, firstId: 50000, stand: 1.73, approach: 15, close: 9, attack: 27, abandon: 46, remount: 0.33,
  turnRate: 7.5, pause: 1.02, firstBurst: 0.99, spread: 0.083, patrolRange: 65, stepAside: 2.42,
  aimHeight: 1.1, eyeHeight: 1.52, rollIn: 1.4, hold: 0.5, burst: 2, startOffset: 0.52,
  seatSight: 60, lookEvery: 0.2, drawnRange: 100,
} as const;

export interface Officer extends CombatTarget {
  side: 1 | -1;
  pause: number;
  rounds: number;
  aiming: boolean;
  path: StepPoint[];
}

export interface Unit {
  readonly cop: Cop;
  readonly car: Vehicle;
  readonly officers: Officer[];
  lostCar: boolean;
  stop: number;
  look: number;
}

function officer(id: number, side: 1 | -1, car: Vehicle): Officer {
  const inv = createInventory();
  giveFreeroamLoadout(inv);
  const p = createPlayerState(car.car.x, car.air.y, car.car.z, car.car.yaw);
  p.mode = { kind: 'driving', vehicleId: car.id };
  return { id, name: 'Malibu PD', side, inv, player: p, pause: PATROL.firstBurst + (side < 0 ? PATROL.startOffset : 0), rounds: 0, aiming: false, path: [] };
}

function crew(cop: Cop, car: Vehicle): Officer[] {
  const id = PATROL.firstId + cop.id * 2;
  return [officer(id, 1, car), officer(id + 1, -1, car)];
}

function takeWheel(unit: Unit): void {
  const driver = unit.officers.find((a) => a.side > 0), partner = unit.officers.find((a) => a.side < 0);
  if (!driver || !partner || driver.player.alive || !partner.player.alive || partner.player.mode.kind !== 'on-foot') return;
  driver.side = -1;
  partner.side = 1;
  partner.path.length = 0;
}

function station(unit: Unit, actor: Officer, inside: boolean) {
  const { car, air } = unit.car;
  return carLocalToWorld(car, air.y, actor.side * (inside ? VEHICLE_SIM.seatLocalX : PATROL.stand), 0, inside ? VEHICLE_SIM.seatLocalZ : VEHICLE_SIM.doorLocalZ);
}

function sit(unit: Unit, actor: Officer) {
  const p = actor.player;
  Object.assign(p, station(unit, actor, true));
  p.yaw = unit.car.car.yaw;
  p.vx = p.vy = p.vz = p.pitch = 0;
  p.grounded = false;
  actor.aiming = false;
}

function transition(unit: Unit, actor: Officer, world: World, returning: boolean) {
  const p = actor.player, mode = p.mode;
  const car = unit.car, seat = station(unit, actor, true), door = { ...station(unit, actor, false) };
  if (unit.lostCar && actor.side > 0) {
    const aft = carLocalToWorld(car.car, car.air.y, PATROL.stepAside, 0, -PATROL.displacedAft);
    if (!world.blockedAt(aft.x, aft.y + 0.12, aft.z, MOVE.standHeight)) Object.assign(door, aft);
  }
  door.y = world.groundAt(door.x, door.z);
  if (mode.kind === 'driving') {
    sit(unit, actor);
    if (returning || world.blockedAt(door.x, door.y + 0.12, door.z, MOVE.standHeight)) return;
    p.mode = { kind: 'exiting-vehicle', vehicleId: car.id, progress: 0, duration: MOVE.exitSeconds, exitX: door.x, exitY: door.y, exitZ: door.z };
    return;
  }
  if (mode.kind === 'on-foot') {
    p.mode = {
      kind: 'entering-vehicle', vehicleId: car.id, phase: 'board', progress: 0,
      duration: MOVE.boardSeconds, path: [], remaining: 0, held: 0, open: false, retreat: false,
      seat: { ...seat, yaw: car.car.yaw }, startYaw: p.yaw, doorX: p.x, doorY: p.y, doorZ: p.z,
      side: actor.side, cross: 0,
    };
    actor.aiming = false;
    return;
  }
  if (mode.kind === 'bench') return;
  mode.progress = Math.min(1, mode.progress + DT / mode.duration);
  const entering = mode.kind === 'entering-vehicle';
  const t = entering ? 1 - eased((mode.progress - BOARDING.boardSlideStart) / (BOARDING.seatedAt - BOARDING.boardSlideStart))
    : eased((mode.progress - BOARDING.exitSlideStart) / (1 - BOARDING.exitSlideStart));
  const outside = entering ? { x: mode.doorX, y: mode.doorY, z: mode.doorZ } : { x: mode.exitX, y: mode.exitY, z: mode.exitZ };
  p.x = lerp(seat.x, outside.x, t);
  p.y = lerp(seat.y, outside.y, t);
  p.z = lerp(seat.z, outside.z, t);
  p.yaw = car.car.yaw + actor.side * M.PI * (entering ? -t : M.sin(t * M.PI)) / 2;
  p.vx = p.vy = p.vz = p.pitch = 0;
  p.grounded = t >= 1;
  if (mode.progress === 1) p.mode = entering ? { kind: 'driving', vehicleId: car.id } : { kind: 'on-foot' };
}

export function createPatrols(world: World, police: Police) {
  const units = new Map<Cop, Unit>();
  function assign(cop: Cop, car: Vehicle) {
    if (units.has(cop)) return;
    const unit: Unit = { cop, car, officers: [], lostCar: false, stop: 0, look: 0 };
    relieve(unit);
    units.set(cop, unit);
  }
  function relieve(unit: Unit) {
    const { cop, car } = unit;
    unit.officers.splice(0, unit.officers.length, ...crew(cop, car));
    for (const actor of unit.officers) sit(unit, actor);
    unit.stop = 0;
    cop.deployed = cop.crewless = cop.relief = false;
    cop.watched = undefined;
  }
  const inView = (at: { readonly x: number; readonly z: number }, viewer: PlayerState): boolean =>
    canSee(world, viewer, at, { always: sightRange(police.heat.level) });
  function look(unit: Unit, viewer: PlayerState) {
    const { cop, officers } = unit;
    const scattered = officers.some((a) => !a.player.alive || a.player.mode.kind === 'on-foot');
    if (!scattered && cop.mode !== 'wrecked') {
      cop.watched = undefined;
      return;
    }
    unit.look -= DT;
    if (unit.look > 0) return;
    unit.look = PATROL.lookEvery;
    const peopleSeen = officers.some((a) => a.player.mode.kind !== 'driving' && inView(a.player, viewer));
    const seatsSeen = M.hypot(cop.x - viewer.x, cop.z - viewer.z) < PATROL.seatSight;
    if (!peopleSeen && !seatsSeen && cop.mode !== 'wrecked' && (police.report || cop.mode === 'patrol')) return relieve(unit);
    cop.watched = peopleSeen || inView(cop, viewer)
      || cop.id <= world.malibu.map.patrols.length && inView(roadPointAt(cop.home.road, cop.home.s), viewer);
  }
  function targets() {
    const out: Officer[] = [];
    for (const unit of units.values()) {
      for (const actor of unit.officers) if (actor.player.mode.kind === 'on-foot') out.push(actor);
    }
    return out;
  }
  function step(primary: CombatTarget, fleet: readonly Vehicle[], vehicles: readonly Vehicle[], loot: LootState,
    rng: Rng, elim: (killer: number, victim: number) => void, events: SimEvent[]) {
    const target = primary.player;
    const wanted = police.heat.level > 0 && target.alive && target.recovery <= 0;
    for (const unit of units.values()) {
      const { cop, car } = unit;
      if (!unit.lostCar) {
        if (cop.relief) relieve(unit);
        else look(unit, target);
        takeWheel(unit);
      }
      const distance = M.hypot(target.x - cop.x, target.z - cop.z);
      const engage = wanted && cop.pursuingLocal !== false && (cop.mode === 'chase' || cop.mode === 'wrecked' || unit.lostCar);
      const near = engage && distance < PATROL.approach && target.mode.kind !== 'driving';
      const occupied = unit.officers.every((a) => a.player.mode.kind === 'driving' || !a.player.alive)
        && unit.officers.some((a) => a.player.alive);
      const driverless = !unit.officers.some((a) => a.side > 0 && a.player.alive);
      cop.crewless = !unit.lostCar && unit.officers.every((a) => !a.player.alive);
      if (cop.crewless) cop.deployed = true;
      if (occupied && !unit.lostCar) {
        if (near && (Math.abs(cop.speed) < PATROL.rollIn || cop.stuckSeconds > PATROL.hold)) unit.stop += DT;
        else unit.stop = 0;
        cop.deployed = cop.mode === 'wrecked' || driverless || unit.stop >= PATROL.hold;
      }
      const returning = !unit.lostCar && cop.mode !== 'wrecked' && (!engage || distance > PATROL.abandon || target.mode.kind === 'driving' && distance > PATROL.approach);
      if (!unit.lostCar && cop.mode !== 'wrecked') {
        car.car.x = cop.x;
        car.car.z = cop.z;
        car.car.yaw = cop.yaw;
        car.air.y = world.groundAt(cop.x, cop.z);
      }
      const wreckedNow = cop.mode === 'wrecked' && !unit.lostCar;
      if (wreckedNow) cop.deployed = true;
      for (const actor of unit.officers) {
        const p = actor.player, inv = actor.inv;
        if (p.ragdoll) { stepPlayerRagdoll(p, world, DT); continue; }
        if (!p.alive) continue;
        if (wreckedNow && (p.mode.kind === 'driving' || p.mode.kind === 'entering-vehicle' || (p.mode.kind === 'exiting-vehicle' && p.mode.progress < 0.6))) {
          const door = station(unit, actor, false);
          const ox = door.x - car.car.x, oz = door.z - car.car.z, od = M.hypot(ox, oz) || 1;
          p.x = lerp(car.car.x, door.x, 0.72);
          p.z = lerp(car.car.z, door.z, 0.72);
          p.y = car.air.y + 0.65;
          launchPlayerRagdoll(p, (ox / od) * 6.5 + car.car.vx * 0.4, 3.8, (oz / od) * 6.5 + car.car.vz * 0.4, 2.6);
          const launched = actor.player.ragdoll;
          if (launched) launched.source = car.id;
          applyCombatDamage(primary.id, primary.name, actor, MOVE.maxHp + MOVE.maxShield, 'Explosion', true, vehicles, loot, elim, events, car.car.x, car.car.z, true, world);
          continue;
        }
        if (p.mode.kind !== 'on-foot') {
          if (p.mode.kind === 'driving' && !cop.deployed && !unit.lostCar) sit(unit, actor);
          else transition(unit, actor, world, returning && !driverless);
          continue;
        }
        if (!returning) actor.path.length = 0;
        const door = station(unit, actor, false);
        if (returning && !actor.path.length) actor.path = doorRoute(p, door, car, fleet, world) ?? [door];
        while (actor.path.length > 1 && span(p, actor.path[0] ?? door) < PATROL.remount) actor.path.shift();
        const goal = returning ? { ...door, ...actor.path[0] } : target;
        const dx = goal.x - p.x, dz = goal.z - p.z, gap = M.hypot(dx, dz);
        if (returning && actor.path.length <= 1 && gap < PATROL.remount) { actor.path.length = 0; transition(unit, actor, world, true); continue; }
        const follow = returning || engage;
        const yaw = M.atan2(dx, dz);
        const limit = PATROL.turnRate * DT;
        const turn = wrapAngle(yaw - p.yaw);
        const facing = follow ? p.yaw + clamp(turn, -limit, limit) : p.yaw;
        const pitch = returning ? 0 : M.atan2(goal.y - p.y + PATROL.aimHeight - PATROL.eyeHeight, gap);
        const clear = !returning && engage && gap < PATROL.attack && Math.abs(turn) < 0.22
          && world.shotRayDist({ x: p.x, y: p.y + PATROL.eyeHeight, z: p.z }, { x: M.sin(yaw) * M.cos(pitch), y: M.sin(pitch), z: M.cos(yaw) * M.cos(pitch) }, gap) >= gap - 0.45;
        const stride = follow && Math.abs(turn) < 0.7 && (returning || gap > PATROL.close || !clear);
        actor.aiming = clear;
        const lateral = !returning && engage && !clear && gap < PATROL.approach ? actor.side > 0 ? BTN.LEFT : BTN.RIGHT : 0;
        const bits = (stride ? BTN.FWD : 0) | lateral | (clear ? BTN.ADS : 0);
        p.walking = returning && gap < PATROL.stepAside;
        world.dynamicColliders = world.vehicleSurfaces.filter((s) => M.hypot(s.vx, s.vz) < IMPACT_RULES.minHitSpeed);
        stepPlayerOnFoot(p, { b: bits, yaw: facing, pitch }, world, DT, false);
        world.dynamicColliders = [];
        actor.pause = Math.max(0, actor.pause - DT);
        inv.cooldown = Math.max(0, inv.cooldown - DT);
        if (inv.reloading > 0) {
          inv.reloading -= DT;
          if (inv.reloading <= 0) finishReload(inv);
        }
        const w = activeWeapon(inv);
        if (!clear || !w || actor.pause > 0 || inv.reloading > 0) continue;
        if (w.mag === 0) {
          if (startReload(inv)) events.push({ kind: 'reload', actorId: actor.id, weapon: w.id, duration: inv.reloadTotal });
        } else if (fireActorWeapon(actor, [primary], true, PATROL.spread, world, rng, vehicles, police.cops, loot, elim, events)) {
          if (++actor.rounds >= PATROL.burst) { actor.pause = PATROL.pause; actor.rounds = 0; }
        }
      }
      if (unit.lostCar && (!wanted || distance > PATROL.patrolRange) && unit.officers.every((a) => a.player.mode.kind === 'on-foot' && !canSee(world, target, a.player, { always: PATROL.patrolRange, never: PATROL.drawnRange }))) units.delete(cop);
    }
  }
  return {
    units, assign, targets, step,
    isOfficer: (id: number) => targets().some((officer) => officer.id === id),
    displaced(cop: Cop) {
      const unit = units.get(cop);
      if (unit) {
        unit.lostCar = true;
        cop.deployed = true;
        for (const actor of unit.officers) if (actor.player.mode.kind === 'driving') actor.pause = PATROL.stolenDelay;
      }
    },
    prune(active: boolean) {
      for (const [cop, unit] of units) {
        if (!active || !unit.lostCar && !police.cops.includes(cop)) units.delete(cop);
      }
    },
    reset() {
      for (const cop of units.keys()) {
        cop.deployed = cop.crewless = false;
        cop.watched = undefined;
      }
      units.clear();
    },
  };
}
