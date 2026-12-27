import { encodeCitizenTuple } from '../sim/world/citizen-sync.ts';
import type { CitizenSim } from '../sim/world/citizen-state.ts';
import type { Police } from '../sim/world/police.ts';
import type { TownCar } from '../sim/world/town.ts';
import type { Vehicle } from '../sim/vehicles.ts';

export const OWNER = { chunk: 3800, parts: 10, perSecond: 14, hz: 10, timeout: 2500 } as const;
export type ParkedEntry = { readonly citizenId: number; readonly vehicle: Vehicle };
export type Checkpoint = { t: 'checkpoint'; lease: number; seq: number; index: number; count: number; data: string };

export function cityRows(city: CitizenSim, traffic: readonly TownCar[], police?: Police, parking: readonly ParkedEntry[] = []): number[][] {
  const rows: number[][] = [];
  if (police) {
    const h = police.heat;
    rows.push([1, h.level, h.points, h.chaseSeconds, h.evadeSeconds, h.bustSeconds, h.nextEscalation]);
    for (const c of police.cops) rows.push([2, c.id, c.x, c.z, c.yaw, c.speed, c.slip, c.yawRate ?? 0,
      c.shoveTimer ?? 0, c.health, c.s, c.dir, ['patrol', 'chase', 'returning', 'wrecked'].indexOf(c.mode), c.wreckSeconds]);
  }
  let index = 0;
  for (const c of traffic) if (c.ambulance) rows.push([3, index++, c.x, c.z, c.yaw, c.speed, c.s, c.direction,
    c.shoveX, c.shoveZ, c.offsetX, c.offsetZ, c.impactSeconds ?? 0, c.yawRate ?? 0]);
  const displaced = new Set<number>();
  for (const { citizenId, vehicle } of parking) {
    const c = vehicle.car;
    if (vehicle.driverId !== null) continue;
    displaced.add(citizenId);
    rows.push([4, citizenId, c.x, c.z, c.yaw, c.vx, c.vz, c.yawRate]);
  }
  for (const id of city.hijackedIds) if (!displaced.has(id)) rows.push([5, id]);
  for (const a of city.active.values()) {
    if (city.deceased.has(a.id) && !(a.inVehicle && a.wrecked && a.integrity === 0 && city.deceased.get(a.id) === 'none')) continue;
    rows.push([0, ...encodeCitizenTuple({ ...a, paint: a.profile.paint }), a.routeId ?? -1, a.routeS,
      a.routeDirection, a.transitionProgress, a.integrity, a.shoveTimer, +a.indoor, +(a.tripKind === 'leisure'),
      a.blockedSeconds, a.wreckAgeSeconds, a.bypassOffset, a.stride]);
  }
  return rows.map(row => row.map(n => Math.round(n * 100) / 100));
}

export function chunkCity(rows: number[][], lease: number, seq: number): Checkpoint[] {
  if (rows.some(row => !row.every(Number.isFinite))) return [];
  const text = JSON.stringify(rows);
  const count = Math.ceil(text.length / OWNER.chunk);
  if (count > OWNER.parts) return [];
  return Array.from({ length: count }, (_, index) => ({
    t: 'checkpoint', lease, seq, index, count, data: text.slice(index * OWNER.chunk, (index + 1) * OWNER.chunk),
  }));
}

export function createCitySender() {
  let next = 0, sequence = 0;
  return (now: number, lease: number, build: () => number[][], send: (packet: Checkpoint) => boolean) => {
    if (!lease || now < next) return;
    const packets = chunkCity(build(), lease, ++sequence);
    if (!packets.length) packets.push({ t: 'checkpoint', lease, seq: sequence, index: 0, count: 1, data: '-' });
    next = now + Math.max(1000 / OWNER.hz, packets.length * 1000 / OWNER.perSecond);
    for (const packet of packets) if (!send(packet)) break;
  };
}
