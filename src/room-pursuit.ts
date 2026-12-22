import { returnToTraffic } from '../sim/world/contact-return.ts';
import { pushOutOfBlocks, type World } from '../sim/world/world.ts';
import { VEHICLES } from '../sim/world/vehicle-contact.ts';
import { decodeCitizenSnapshot } from '../sim/world/citizen-sync.ts';
import { type ContactPose, alignContact, type DriverPose, readDriver, remainingPush, sampleDriver, blendContact, contactWeight, createContactPlayback, readContactVehicles, sampleContact } from '../net/contact-playback.ts';
import { applyPoliceEvents } from '../sim/bounties.ts';
import { createPursuitTactics, type PursuitTacticsState } from '../sim/world/pursuit-tactics.ts';
import { strikeCar } from '../sim/car.ts';
import type { CoastlineSim, SimEvent } from '../sim/game.ts';
import { coastCruiser, createPolice, POLICE, type Cop, type Crime, type PoliceEvent } from '../sim/world/police.ts';
import type { NetSession, RemoteActorView } from './net-session.ts';

const SYNC = { maxShiftRate: 6, sweepStep: 0.1, maxShiftFrame: 0.4, maxUnits: 32, maxImpulse: 160, maxDisplacement: 12, maxEvents: 64 } as const;
type Driven = CoastlineSim['vehicles'][number];

export function stepPoliceShift(world: World, v: Driven, shift: { x: number; z: number }, dt: number) {
  const distance = Math.hypot(shift.x, shift.z);
  if (!distance || dt <= 0) return;
  const length = Math.min(distance, SYNC.maxShiftRate * dt, SYNC.maxShiftFrame);
  const steps = Math.ceil(length / SYNC.sweepStep);
  const dx = shift.x * length / distance / steps, dz = shift.z * length / distance / steps;
  const { halfWidth, halfLength, height } = VEHICLES[v.kind];
  const body = { yaw: v.car.yaw, halfWidth, halfLength };
  for (let i = 0; i < steps; i++) {
    const x = v.car.x + dx, z = v.car.z + dz;
    if (pushOutOfBlocks(world, x, z, Math.hypot(halfWidth, halfLength), v.air.y, height, body)) {
      shift.x = shift.z = 0;
      return;
    }
    v.car.x = x; v.car.z = z;
  }
  shift.x *= 1 - length / distance;
  shift.z *= 1 - length / distance;
}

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
    stateSequence: typeof raw.stateSequence === 'number' && Number.isSafeInteger(raw.stateSequence) ? raw.stateSequence : undefined,
    driver: readDriver(raw.driver),
    resolved: Array.isArray(raw.resolvedVelocity) && raw.resolvedVelocity.length === 2 &&
      raw.resolvedVelocity.every(Number.isFinite) ? raw.resolvedVelocity as [number, number] : undefined,
    vehicles: readContactVehicles(raw.vehicles),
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

export function createRoomPursuit(sim: CoastlineSim, net: Pick<NetSession, 'lease' | 'state' | 'onCitizens' | 'sendEvent' | 'city'>) {
  const police = sim.police;
  const units = new Map<number, Cop>();
  type Frame = NonNullable<ReturnType<typeof readPursuit>> & { traffic: Map<number, ContactPose> };
  const playback = createContactPlayback<Frame>();
  const shift: { vehicle: Driven | null; x: number; z: number } = { vehicle: null, x: 0, z: 0 };
  let lastShiftState: number | undefined;
  const contacts: { sequence: number; vehicle: CoastlineSim['vehicles'][number]; frame: Frame }[] = [];
  let current: Frame | undefined;
  let sequence = -1;
  let epoch = net.city?.epoch;
  let sequenceOffset = 0;
  const pending: Frame[] = [];
  net.onCitizens((packet) => {
    const update = readPursuit(packet.police);
    if (update && epoch !== net.city?.epoch) {
      shift.x = shift.z = 0;
      contacts.length = pending.length = 0;
      epoch = net.city?.epoch;
      sequenceOffset = Math.max(0, sequence + 1 - update.sequence);
      playback.clear();
      current = undefined;
    }
    if (update && update.sequence + sequenceOffset > sequence) {
      sequence = update.sequence + sequenceOffset;
      const traffic = new Map<number, ContactPose>();
      for (const row of packet.list) {
        const citizen = decodeCitizenSnapshot(row);
        if (citizen?.inVehicle) traffic.set(citizen.id, citizen);
      }
      for (const [index, x, z, yaw, speed] of packet.ambulances ?? []) {
        if (index === undefined || x === undefined || z === undefined || yaw === undefined || speed === undefined) continue;
        traffic.set(-1 - index, { x, z, yaw, speed, steer: 0 });
      }
      pending.push({ ...update, traffic, sequence });
    }
  });
  return (dt: number, driven: CoastlineSim['vehicles'][number] | null, events: SimEvent[]) => {
    if (net.lease || net.state !== 'online' || sim.mode !== 'freeroam') {
      shift.x = shift.z = 0;
      if (sequence >= 0) {
        current = undefined;
        sequence = -1;
        sequenceOffset = 0;
        units.clear();
        playback.clear();
        pending.length = contacts.length = 0;
        delete police.report;
        delete police.pedestrianHit;
        if (!net.lease) Object.assign(police, createPolice(sim.world.malibu));
      }
      return;
    }
    for (const update of pending.splice(0)) {
      police.report ??= (crime) => net.sendEvent({ k: 'crime', crime });
      if (update.pedestrian) police.pedestrianHit = update.pedestrian;
      if (update.tactics) Object.assign(police.tactics, update.tactics);
      else if (police.heat.level) Object.assign(police.tactics, createPursuitTactics());
      Object.assign(police.heat, update.heat);
      current = update;
      if (!net.city?.active) playback.push(update);

      const primary = sim.primaryHuman();
      const v = primary.player.mode.kind === 'driving' && primary.player.mode.vehicleId === driven?.id ? driven : null;
      if (v) {
        const c = v.car;
        c.structure?.wheels.forEach((wheel, i) => {
          if (update.punctures[i]) wheel.punctured = true;
        });
        if (update.impulse.some(Boolean)) {
          contacts.push({ sequence: update.driver ? update.sequence : -1, vehicle: v, frame: update });
        }
      }
      applyPoliceEvents(update.events, primary, v, sim.world, events);
    }
    if (!police.report) return;
    const future = net.city?.active ? readPursuit(net.city.nextPolice) : null;
    const pair = net.city?.active && current
      ? { left: current, right: future && future.sequence + sequenceOffset > current.sequence ? { ...future, traffic: current.traffic } : current, t: net.city.fraction }
      : playback.step(dt, contacts[0]?.sequence);
    const road = sim.world.malibu.roads[0];
    if (!pair || !road) return;
    const { left, right, t } = pair;
    const mode = sim.primaryHuman().player.mode;
    const local = mode.kind === 'driving' && mode.vehicleId === driven?.id ? driven : null;
    if (shift.vehicle !== local) {
      lastShiftState = undefined;
      shift.vehicle = local;
      shift.x = shift.z = 0;
    }
    while (contacts[0] && contacts[0].sequence <= left.sequence) {
      const hit = contacts.shift();
      if (!hit || hit.vehicle !== local) continue;
      const [dx, dz, ix, iz, impact] = hit.frame.impulse;
      const c = local.car;
      const lengthSq = dx * dx + dz * dz;
      const repeat = hit.frame.stateSequence !== undefined && lastShiftState === hit.frame.stateSequence;
      if (lengthSq > 0 && !repeat) {
        const outstanding = Math.max(0, Math.min(1, (shift.x * dx + shift.z * dz) / lengthSq));
        shift.x += dx * (1 - outstanding);
        shift.z += dz * (1 - outstanding);
        lastShiftState = hit.frame.stateSequence;
      }
      const scale = Math.min(1, SYNC.maxDisplacement / (Math.hypot(shift.x, shift.z) || 1));
      shift.x *= scale; shift.z *= scale;
      const length = Math.hypot(ix, iz);
      if (!length) continue;
      const push = remainingPush(c.vx, c.vz, ix, iz, hit.frame.resolved);
      c.vx += ix / length * push;
      c.vz += iz / length * push;
      if (impact >= POLICE.hitFrom) strikeCar(c, length, ix / length, iz / length);
    }
    if (local) stepPoliceShift(sim.world.malibu, local, shift, dt);
    const driver = local && !sim.citizenBridge.onContactFrame ? sampleDriver(left.driver, right.driver, t) : undefined;
    police.cops.length = 0;
    for (const id of units.keys()) if (!left.units.some((u) => u.id === id)) units.delete(id);
    for (const u of left.units) {
      const next = right.units.find((v) => v.id === u.id);
      const pose = sampleContact(u, next, t);
      let cop = units.get(u.id);
      if (!cop) {
        cop = {
          ...u, ...pose, prevX: pose.x, prevZ: pose.z, prevYaw: pose.yaw, road, s: 0, dir: 1,
          home: { road, s: 0 }, wreckSeconds: 0, hitCooldown: 0, reverseSeconds: 0, stuckSeconds: 0,
        };
        units.set(u.id, cop);
      }
      cop.prevX = cop.x;
      cop.prevZ = cop.z;
      cop.prevYaw = cop.yaw;
      const coast = cop.returningPose;
      if (coast && (cop.shoveTimer ?? 0) > 0) {
        coastCruiser(cop, sim.world.malibu, dt);
        coast.vx = Math.sin(cop.yaw) * cop.speed + Math.cos(cop.yaw) * cop.slip;
        coast.vz = Math.cos(cop.yaw) * cop.speed - Math.sin(cop.yaw) * cop.slip;
      } else if (!coast || !returnToTraffic(coast, cop, pose, dt)) {
        cop.returningPose = undefined;
        Object.assign(cop, u, pose);
      }
      if (cop.returningPose) {
        const vx = coast?.vx ?? 0, vz = coast?.vz ?? 0;
        cop.speed = vx * Math.sin(cop.yaw) + vz * Math.cos(cop.yaw);
        cop.slip = vx * Math.cos(cop.yaw) - vz * Math.sin(cop.yaw);
      }
      police.cops.push(cop);
    }
    const remoteView = (remote: RemoteActorView, hero?: DriverPose): RemoteActorView => {
      if (!remote.driving || !remote.owaId || !remote.player.alive) return remote;
      const a = left.vehicles.get(remote.owaId), b = right.vehicles.get(remote.owaId);
      if (!a || !b) return remote;
      const pose = sampleContact(a, b, t);
      const weight = contactWeight(pose, police.cops);
      if (!weight || Math.hypot(remote.player.x - pose.x, remote.player.z - pose.z) > SYNC.maxDisplacement) return remote;
      const view = blendContact({ ...remote.player, speed: remote.speed, steer: remote.steer }, pose, weight);
      const { speed, steer } = view;
      const { x, z, yaw } = driver && hero ? alignContact(view, driver, hero) : view;
      const y = remote.player.y + (a.y + (b.y - a.y) * t - remote.player.y) * weight;
      return { ...remote, speed, steer, player: { ...remote.player, x, y, z, yaw } };
    };
    const trafficView = (id: number, pose: ContactPose): ContactPose => {
      const a = left.traffic.get(id), b = right.traffic.get(id);
      if (!a || !b) return pose;
      const sample = sampleContact(a, b, t);
      if (Math.hypot(sample.x - pose.x, sample.z - pose.z) > SYNC.maxDisplacement) return pose;
      return blendContact(pose, sample, contactWeight(sample, police.cops));
    };
    return { remoteView, driver, trafficView };
  };
}
