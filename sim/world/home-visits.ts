import { M } from '../dmath.ts';
import type { CitizenInteraction } from './citizen-interaction.ts';
import type { CitizenSim } from './citizen-state.ts';
import { CITIZEN_TURN, steerToward, type TurningBody } from './citizen-turn.ts';
import type { CitizenPhaseKind, CitizenProfile } from './citizens.ts';
import { insideHome } from './households.ts';
import { stopIndoors, walkIndoors } from './indoor-life.ts';
import { pushOutOfBlocks, type World } from './world.ts';

const HOME_VISIT = {
  notice: 0.55, lastWarning: 5.5, report: 10.5, armedReport: 1.65,
  shotMemory: 6, hearing: 12, reach: 1.28, windup: 0.34, push: 0.79, cooldown: 3.2,
  speed: 1.5, rush: 2.15, standoff: 1.85, personalSpace: 0.94,
  floorGap: 1.35, margin: 0.27, talkGrace: 3, apologyGrace: 5, responseRange: 10,
} as const;

export interface HomeVisitor {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly aiming: boolean;
  readonly vulnerable: boolean;
}

interface Occupant extends TurningBody, CitizenInteraction {
  readonly id: number;
  readonly phase: CitizenPhaseKind;
  readonly x: number;
  readonly z: number;
  readonly walking: boolean;
  activityLabel: string;
}

export interface HomeResponse {
  readonly id: number;
  readonly name: string;
  readonly x: number;
  readonly z: number;
  readonly line?: string;
  readonly callPolice?: boolean;
  readonly shove?: boolean;
}

interface Visit {
  lot: number;
  lead: number;
  time: number;
  danger: number;
  stage: number;
  cooldown: number;
  winding?: number;
  strike: number;
  grace: number;
  apologized?: boolean;
}

function clearSight(world: World, from: Occupant, to: HomeVisitor, floor: number) {
  const dx = to.x - from.x, dz = to.z - from.z, parts = Math.ceil(M.hypot(dx, dz) / 0.28);
  for (let i = 1; i < parts; i++) {
    if (pushOutOfBlocks(world, from.x + dx * i / parts, from.z + dz * i / parts, 0.05, floor + 1.1, 0.35)) return false;
  }
  return true;
}

function present(world: World, agent: Occupant, profile: CitizenProfile, guest: HomeVisitor) {
  if (agent.phase !== 'at-home' || Math.abs(guest.y - profile.homeFloorY) > HOME_VISIT.floorGap) return false;
  if ((agent.x - guest.x) ** 2 + (agent.z - guest.z) ** 2 > HOME_VISIT.responseRange ** 2) return false;
  const lot = world.houseLots[profile.homeLotIndex];
  return lot && lot.style !== 'apartments' && insideHome(lot, guest.x, guest.z, HOME_VISIT.margin) &&
    clearSight(world, agent, guest, profile.homeFloorY);
}

function calm(person: Occupant) {
  person.defending = false;
  if (!person.listener) person.action = undefined;
  person.activityLabel = 'At home';
}

function face(person: Occupant, visitor: HomeVisitor, dt: number) {
  steerToward(person, M.atan2(visitor.x - person.x, visitor.z - person.z), CITIZEN_TURN.panicRate, dt);
}

export function createHomeVisits(world: World, sim: CitizenSim) {
  let visit: Visit | undefined;
  const family: Occupant[] = [];
  const responding = new Set<Occupant>();
  let shot: { x: number; z: number; left: number } | undefined;
  function move(person: Occupant, target: { x: number; z: number }, dt: number, speed: number) {
    const local = sim.active.get(person.id);
    return local && local === person && walkIndoors(world, sim.active, local, target, dt, speed);
  }
  return {
    apologize(id: number): boolean {
      if (!visit || visit.lead !== id || visit.stage === 0 || visit.stage >= 3 || visit.danger > 0 || visit.apologized) return false;
      visit.apologized = true;
      return true;
    },
    gunfire(x: number, z: number) { shot = { x, z, left: HOME_VISIT.shotMemory }; },
    step(agents: Iterable<Occupant>, guest: HomeVisitor | null, dt: number): HomeResponse | undefined {
      if (shot && (shot.left -= dt) <= 0) shot = undefined;
      family.length = 0;
      if (guest && dt > 0) for (const agent of agents) {
        if (agent.phase !== 'at-home') continue;
        const profile = sim.registry.citizens[agent.id];
        if (profile && present(world, agent, profile, guest)) family.push(agent);
      }
      for (const person of responding) if (!family.includes(person)) {
        calm(person);
        responding.delete(person);
      }
      if (!guest || !family.length) {
        visit = undefined;
        return;
      }
      const lead = family.find((p) => visit?.lead === p.id) ?? family.find((p) => sim.registry.citizens[p.id]?.isPrimaryHomeDriver) ?? family[0];
      const profile = lead && sim.registry.citizens[lead.id];
      if (!lead || !profile) return;
      if (!visit || visit.lot !== profile.homeLotIndex) {
        visit = { lot: profile.homeLotIndex, lead: lead.id, time: 0, danger: 0, stage: 0, cooldown: 0, strike: 0, grace: 0 };
      }
      if (lead.id !== visit.lead) {
        visit.lead = lead.id;
        visit.winding = undefined;
        visit.strike = 0;
      }
      const gunfire = shot && M.hypot(shot.x - lead.x, shot.z - lead.z) <= HOME_VISIT.hearing;
      if (gunfire || guest.aiming) visit.danger += dt;
      visit.time += dt;
      if (visit.time < HOME_VISIT.notice) return;
      const danger = visit.danger > 0;
      if (lead.listener && !danger && visit.stage < 3 && visit.time < HOME_VISIT.report) {
        visit.grace = HOME_VISIT.talkGrace;
        return;
      }
      visit.grace = Math.max(0, visit.grace - dt);
      const elapsed = visit.time - (visit.apologized && !danger ? HOME_VISIT.apologyGrace : 0);
      let line: string | undefined, callPolice = false, shove = false;
      if (visit.stage < 3 && (visit.danger >= HOME_VISIT.armedReport || elapsed - visit.grace >= HOME_VISIT.report)) {
        visit.stage = 3;
        callPolice = true;
        line = danger ? 'Step back. I called the police.' : 'I asked you to leave. The police are coming.';
      } else if (visit.stage < 2 && elapsed >= HOME_VISIT.lastWarning) {
        visit.stage = 2;
        line = family.length > 1 ? 'Leave my family alone. Get out.' : 'Get out or I’m calling the police.';
      } else if (visit.stage === 0) {
        visit.stage = 1;
        line = danger ? 'Put that down.' : family.length > 1 ? 'Who are you? This is our home.' : 'This is my house. Please leave.';
      }
      const defending = visit.stage === 3;
      visit.cooldown = Math.max(0, visit.cooldown - dt);
      visit.strike = Math.max(0, visit.strike - dt);
      for (const person of family) {
        responding.add(person);
        person.defending = true;
        person.listener = undefined;
        const dx = guest.x - person.x, dz = guest.z - person.z, distance = M.hypot(dx, dz);
        const local = sim.active.get(person.id);
        const retreat = person !== lead;
        person.activityLabel = retreat ? 'Taking cover' : defending ? 'Defending the house' : 'Asking you to leave';
        const approach = defending ? HOME_VISIT.personalSpace : HOME_VISIT.standoff;
        if (retreat && distance < 3.8) {
          const away = { x: person.x - dx, z: person.z - dz };
          if (move(person, away, dt, HOME_VISIT.speed)) continue;
        }
        if (!retreat && distance > approach && !visit.strike && move(person, guest, dt, defending ? HOME_VISIT.rush : HOME_VISIT.speed)) continue;
        if (local && local === person) stopIndoors(local);
        face(person, guest, dt);
        if (!retreat && defending && distance <= HOME_VISIT.reach && guest.vulnerable && !visit.cooldown) {
          const facing = M.sin(person.yaw) * dx + M.cos(person.yaw) * dz;
          if (facing >= distance * 0.65) {
            visit.winding = HOME_VISIT.windup;
            visit.strike = HOME_VISIT.push;
            visit.cooldown = HOME_VISIT.cooldown;
          }
        }
        if (!retreat && visit.winding !== undefined && (visit.winding -= dt) <= 0) {
          visit.winding = undefined;
          shove = guest.vulnerable && distance <= HOME_VISIT.reach && clearSight(world, person, guest, profile.homeFloorY);
        }
        if (!retreat && visit.strike > 0) {
          person.action = { kind: 'push', elapsed: HOME_VISIT.push - visit.strike, duration: HOME_VISIT.push };
        } else if (line && !retreat) {
          person.action = { kind: 'talk', elapsed: 0, duration: 2.3 };
        } else if (person.action?.kind === 'talk' && person.action.elapsed < person.action.duration) {
          person.action.elapsed += dt;
        } else if (person.action?.kind === 'guard') {
          person.action.elapsed = Math.min(1, person.action.elapsed + dt);
        } else {
          person.action = { kind: 'guard', elapsed: 0, duration: 2 };
        }
      }
      if (line || shove) return { id: lead.id, name: profile.name, x: lead.x, z: lead.z, line, callPolice, shove };
    },
  };
}
