import { createRemoteInterpTrack, stepRemoteInterp, type RemoteInterpSample, type RemoteInterpTrack } from '../net/remote-interp.ts';
import { applyPoliceEvents } from '../sim/bounties.ts';
import { createPursuitTactics, type PursuitTacticsState } from '../sim/world/pursuit-tactics.ts';
import { strikeCar } from '../sim/car.ts';
import type { CoastlineSim, SimEvent } from '../sim/game.ts';
import { createPolice, POLICE, type Cop, type Crime, type PoliceEvent } from '../sim/world/police.ts';
import { VEHICLES } from '../sim/world/vehicle-contact.ts';
import type { NetSession } from './net-session.ts';

const SYNC = { maxUnits: 32, tickMs: 50, maxImpulse: 160, maxDisplacement: 12, maxEvents: 64 } as const;
const record = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const crime = (x: unknown): x is Crime => typeof x === 'string' && Object.hasOwn(POLICE.points, x);

function readEvent(e: unknown): PoliceEvent[] {
  if (!record(e)) return [];
  const { kind, level, line, tone, count, fine } = e;
  if (kind === 'busted') return [{ kind }];
  if (kind === 'ticket' && fine === POLICE.ticketFine && crime(e.crime)) return [{ kind, fine, crime: e.crime }];
  if (
    kind === 'dispatch' &&
    typeof line === 'string' &&
    (tone === 'alert' || tone === 'info' || tone === 'chopper' || tone === 'stealth')
  )
    return [{ kind, line, tone }];
  if (kind === 'spike-hit' && typeof count === 'number') return [{ kind, count }];
  if (typeof level === 'number' && Number.isInteger(level) && level >= 1 && level <= POLICE.thresholds.length) {
    if (kind === 'escaped') return [{ kind, level }];
    if (kind === 'wanted' && crime(e.crime)) return [{ kind, level, crime: e.crime }];
  }
  return [];
}

export function readPursuit(raw: unknown) {
  if (!record(raw)) return null;
  const { sequence, cops, heat, impulse, events } = raw;
  if (
    typeof sequence !== 'number' ||
    !Number.isSafeInteger(sequence) ||
    sequence < 0 ||
    !Array.isArray(cops) ||
    cops.length > SYNC.maxUnits ||
    !record(heat) ||
    !crime(heat.lastCrime) ||
    !Array.isArray(events) ||
    events.length > SYNC.maxEvents ||
    !Array.isArray(impulse) ||
    impulse.length !== 5 ||
    !impulse.every(
      (n: unknown, i: number) =>
        typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= (i < 2 ? SYNC.maxDisplacement : SYNC.maxImpulse),
    )
  )
    return null;
  const {
    level,
    points,
    chaseSeconds,
    nextEscalation,
    evadeSeconds,
    bustSeconds,
    pullOverSeconds,
    wrongLaneSeconds,
    ticketGraceSeconds,
  } = heat;
  if (
    typeof level !== 'number' ||
    !Number.isInteger(level) ||
    level < 0 ||
    level > POLICE.thresholds.length ||
    typeof points !== 'number' ||
    typeof chaseSeconds !== 'number' ||
    typeof nextEscalation !== 'number' ||
    typeof evadeSeconds !== 'number' ||
    typeof bustSeconds !== 'number' ||
    typeof pullOverSeconds !== 'number' ||
    typeof wrongLaneSeconds !== 'number' ||
    typeof ticketGraceSeconds !== 'number' ||
    ![points, chaseSeconds, nextEscalation, evadeSeconds, bustSeconds, pullOverSeconds, wrongLaneSeconds, ticketGraceSeconds].every(
      Number.isFinite,
    )
  )
    return null;
  const targets = Array.isArray(raw.targets) ? raw.targets.filter(Number.isSafeInteger) : [];
  const pedestrian =
    Array.isArray(raw.pedestrian) && raw.pedestrian.length === 5 && raw.pedestrian.every(Number.isFinite)
      ? (raw.pedestrian as [number, number, number, number, number])
      : null;
  const punctures = Array.isArray(raw.punctures) ? raw.punctures.map((p) => p === true) : [];
  const tactics =
    record(raw.tactics) &&
    record(raw.tactics.chopper) &&
    record(raw.tactics.lkp) &&
    Array.isArray(raw.tactics.roadblocks) &&
    raw.tactics.roadblocks.every(record)
      ? (raw.tactics as unknown as PursuitTacticsState)
      : null;
  const units = [];
  for (const row of cops) {
    if (!Array.isArray(row) || row.length !== 10 || !row.every((v: unknown, i: number) => i === 1 || Number.isFinite(v))) return null;
    const [id, mode, x, z, yaw, speed, slip, steer, health, braking] = row as [
      number,
      Cop['mode'],
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    if (!Number.isSafeInteger(id) || id <= 0 || !['patrol', 'returning', 'chase', 'wrecked'].includes(mode)) return null;
    units.push({ pursuingLocal: targets.includes(id), id, mode, x, z, yaw, speed, slip, steer, health, braking: Boolean(braking) });
  }
  return {
    sequence,
    units,
    pedestrian,
    punctures,
    tactics,
    heat: {
      level,
      points,
      chaseSeconds,
      nextEscalation,
      evadeSeconds,
      bustSeconds,
      pullOverSeconds,
      wrongLaneSeconds,
      ticketGraceSeconds,
      lastCrime: heat.lastCrime,
    },
    impulse: impulse as [number, number, number, number, number],
    events: events.flatMap(readEvent),
  };
}

interface Unit {
  cop: Cop;
  sample: RemoteInterpSample;
  track: RemoteInterpTrack;
}

export function createRoomPursuit(sim: CoastlineSim, net: Pick<NetSession, 'state' | 'onCitizens' | 'sendEvent'>) {
  const police = sim.police;
  const units = new Map<number, Unit>();
  let sequence = -1;
  const pending: NonNullable<ReturnType<typeof readPursuit>>[] = [];
  net.onCitizens((packet) => {
    const update = readPursuit(packet.police);
    if (update && update.sequence > sequence) {
      sequence = update.sequence;
      pending.push(update);
    }
  });
  return (now: number, dt: number, driven: CoastlineSim['vehicles'][number] | null, events: SimEvent[]) => {
    if (net.state !== 'online' || sim.mode !== 'freeroam') {
      if (sequence >= 0) {
        sequence = -1;
        units.clear();
        pending.length = 0;
        delete police.report;
        delete police.pedestrianHit;
        Object.assign(police, createPolice(sim.world.malibu));
      }
      return;
    }
    for (const update of pending.splice(0)) {
      police.report ??= (crime) => net.sendEvent({ k: 'crime', crime });
      if (update.pedestrian) police.pedestrianHit = update.pedestrian;
      if (update.tactics) Object.assign(police.tactics, update.tactics);
      else if (police.heat.level) Object.assign(police.tactics, createPursuitTactics());
      Object.assign(police.heat, update.heat);
      for (const id of units.keys()) if (!update.units.some((u) => u.id === id)) units.delete(id);
      for (const u of update.units) {
        const road = sim.world.malibu.roads[0];
        if (!road) continue;
        const sample = {
          x: u.x,
          y: 0,
          z: u.z,
          yaw: u.yaw,
          speed: Math.abs(u.speed),
          steer: u.steer,
          wheelbase: VEHICLES.cruiser.wheelbase,
          driving: true,
          alive: true,
          seq: update.sequence,
          serverTimeMs: update.sequence * SYNC.tickMs,
          recvTimeMs: now,
        };
        const unit = units.get(u.id);
        if (unit) {
          unit.sample = sample;
          Object.assign(unit.cop, {
            pursuingLocal: u.pursuingLocal,
            mode: u.mode,
            speed: u.speed,
            slip: u.slip,
            steer: u.steer,
            braking: u.braking,
            health: u.health,
          });
        } else {
          const cop: Cop = {
            ...u,
            prevX: u.x,
            prevZ: u.z,
            prevYaw: u.yaw,
            road,
            s: 0,
            dir: 1,
            home: { road, s: 0 },
            wreckSeconds: 0,
            hitCooldown: 0,
            reverseSeconds: 0,
            stuckSeconds: 0,
          };
          units.set(u.id, { cop, sample, track: createRemoteInterpTrack(sample) });
        }
      }
      const [dx, dz, ix, iz, impact] = update.impulse;
      const primary = sim.primaryHuman();
      const v = primary.player.mode.kind === 'driving' && primary.player.mode.vehicleId === driven?.id ? driven : null;
      if (v) {
        const c = v.car;
        c.structure?.wheels.forEach((wheel, i) => {
          if (update.punctures[i]) wheel.punctured = true;
        });
        c.x += dx;
        c.z += dz;
        c.vx += ix;
        c.vz += iz;
        const length = Math.hypot(ix, iz);
        if (length && impact >= POLICE.hitFrom) strikeCar(c, length, ix / length, iz / length);
      }
      applyPoliceEvents(update.events, primary, v, sim.world, events);
    }
    if (!police.report) return;
    police.cops.length = 0;
    for (const { cop, track, sample } of units.values()) {
      const pose = stepRemoteInterp(track, sample, now, dt, 0);
      cop.prevX = cop.x;
      cop.prevZ = cop.z;
      cop.prevYaw = cop.yaw;
      cop.x = pose.x;
      cop.z = pose.z;
      cop.yaw = pose.yaw;
      police.cops.push(cop);
    }
  };
}
