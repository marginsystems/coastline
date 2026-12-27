import { decodeCitizenSnapshot, phaseActivityLabel } from '../sim/world/citizen-sync.ts';
import type { CitizenSim, MaterializedCitizen } from '../sim/world/citizen-state.ts';
import { createCitizenMemory } from '../sim/world/citizen-mood.ts';
import { createPolice, restoreCruiser, type Police } from '../sim/world/police.ts';
import type { ContactRow } from './contact-frame.ts';
import { setTownMomentum, type TownCar } from '../sim/world/town.ts';
import type { World } from '../sim/world/world.ts';
import { ambulanceFleet } from '../sim/world/emergency-traffic.ts';

const valid = (n: number | undefined, min: number, max: number) => n !== undefined && n >= min && n <= max;

export function readAgent(sim: CitizenSim, row: number[]): MaterializedCitizen | undefined {
  const snap = decodeCitizenSnapshot(row.slice(1));
  const profile = snap && sim.registry.citizens[snap.id];
  if (!snap || !profile) return;
  const [route = -1, routeS = 0, direction, transitionProgress = 0, integrity = 0, shoveTimer = 0,
    indoor, leisure, blockedSeconds = 0, wreckAgeSeconds = 0, bypassOffset = 0, stride = 0] = row.slice(17);
  if (sim.deceased.has(snap.id) && !(snap.inVehicle && snap.wrecked && integrity === 0 && sim.deceased.get(snap.id) === 'none')) return;
  if (!Number.isInteger(route) || (route !== -1 && !sim.registry.routes[route]) ||
      (direction !== 1 && direction !== -1) || !valid(integrity, 0, 140) || !valid(transitionProgress, 0, 1.01) ||
      Math.hypot(snap.vx, snap.vz) > 110 || !valid(snap.speed, 0, 110) || !valid(shoveTimer, 0, 3) ||
      !valid(snap.delayMinutes, 0, 1023) || !valid(routeS, -10, (sim.registry.routes[route]?.totalMetres ?? 0) + 10)) return;
  return { ...snap, profile, tripKind: leisure ? 'leisure' : 'commute', routeId: route < 0 ? null : route,
    routeDirection: direction, routeS, transitionProgress, integrity, shoveTimer, indoor: !!indoor,
    activityLabel: phaseActivityLabel(snap.phase), blockedSeconds, wreckAgeSeconds, bypassOffset, stride,
    longAccel: 0, latAccel: 0, doorOpened: false, workDoorCloseTimer: 0, hornCooldown: 0, unobservedSeconds: 0,
    panicSeconds: 0, panicDirX: 0, panicDirZ: 0, panicDisplaced: false };
}

export function resumeCity(sim: CitizenSim, world: World, traffic: readonly TownCar[], police: Police | undefined,
  rows: number[][], minute: number, park: (row: number[]) => void, pending: ContactRow[] = []) {
  const parking = new Map<number, number[]>();
  const vans = ambulanceFleet(traffic);
  sim.lastTotalMinutes = sim.promotedMinutes = minute;
  sim.promotedObservers = null;
  sim.promoteAccumulator = 1;
  sim.parked.length = 0;
  sim.memories.clear();
  sim.active.clear();
  sim.activeVehicleIds.clear();
  sim.hijackedIds.clear();
  sim.reservedIds.clear();
  if (police) {
    delete police.report;
    delete police.pedestrianHit;
    Object.assign(police, createPolice(world), { tactics: police.tactics });
  }
  for (const row of rows) {
    const [kind, id = -1, x, z, yaw, speed, s, dir, a, b, c, d, e, f] = row;
    if (kind === 0) {
      const body = readAgent(sim, row);
      if (!body) continue;
      sim.active.set(id, body);
      if (body.inVehicle) sim.activeVehicleIds.add(id);
      const memory = createCitizenMemory(minute);
      Object.assign(memory, { stress: body.stress, energy: body.energy, aggression: body.aggression, delayMinutes: body.delayMinutes });
      if (body.wrecked) Object.assign(memory, { carWreckedUntilMinute: minute + 1440, wreckX: x, wreckZ: z, wreckYaw: yaw });
      sim.memories.set(id, memory);
    }
    if (kind === 1 && police) Object.assign(police.heat, { level: id, points: x, chaseSeconds: z, evadeSeconds: yaw, bustSeconds: speed, nextEscalation: s });
    if (kind === 2 && police) {
      const cop = restoreCruiser(police, world, id, x ?? 0, z ?? 0, d ?? 1);
      if (cop) Object.assign(cop, { x, z, yaw, prevX: x, prevZ: z, prevYaw: yaw, speed, slip: s, yawRate: dir,
        shoveTimer: a, health: b, s: Math.max(0, Math.min(c ?? 0, cop.road.length)), dir: d, mode: ['patrol', 'chase', 'returning', 'wrecked'][e ?? 0], wreckSeconds: f });
    }
    const van = vans[id];
    if (kind === 3 && van) Object.assign(van, { x, z, yaw, speed, s, direction: dir, shoveX: a, shoveZ: b,
      offsetX: c, offsetZ: d, impactSeconds: e, yawRate: f, remote: undefined, handoff: undefined });
    if (kind === 4) parking.set(id, row);
    if (kind === 5) sim.hijackedIds.add(id);
  }
  for (const row of pending) {
    const [kind, id, x, z, yaw, vx, vz, yawRate] = row;
    const car = sim.active.get(id);
    if (kind === 0 && car?.inVehicle) Object.assign(car, { x, z, yaw, vx, vz, yawRate, speed: Math.hypot(vx, vz), shoveTimer: 0.8 });
    if (kind === 2) {
      const cop = police?.cops.find(c => c.id === id);
      if (cop) Object.assign(cop, { x, z, yaw, yawRate, speed: vx * Math.sin(yaw) + vz * Math.cos(yaw),
        slip: vx * Math.cos(yaw) - vz * Math.sin(yaw), shoveTimer: 0.55 });
    }
    const van = vans[id];
    if (kind === 3 && van) {
      van.yaw = yaw;
      setTownMomentum(van, { x, z, vx, vz, yawRate });
    }
    if (kind === 4 && !sim.activeVehicleIds.has(id)) parking.set(id, row);
  }
  for (const row of parking.values()) park(row);
}
