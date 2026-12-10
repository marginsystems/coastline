import type { CoastlineSim } from '../../sim/game.ts';
import {
  cancelSprint,
  createSprintState,
  currentSprintGate,
  nextSprintGate,
  parseSprintBestTimes,
  SPRINT_RULES,
  startSprint,
  stepSprint,
  type SprintState,
} from '../../sim/sprint.ts';
import { createStuntState, stepStunts } from '../../sim/stunts.ts';
import type { Vehicle } from '../../sim/vehicles.ts';
import type { GameAudio } from '../audio/audio.ts';
import { createSprintGateVisuals, type SprintGateVisuals } from '../fx/sprint-gates.ts';
import { PVP_RULES } from '../multiplayer-pvp.ts';
import type { RemoteActorView } from '../net-session.ts';
import type { GarageSession } from '../open-world/garage-session.ts';
import { readStorage, writeStorage } from '../page.ts';
import type { WaypointTarget } from './combat-indicators.ts';
import type { NameTagView } from './name-tags.ts';
import type { RainlineHud } from './rainline-hud.ts';
import type { MapDot } from './world-hud.ts';

export const ACTIVITY_AUDIO = {
  gateVolume: 0.62,
  gateRate: 1.14,
  finishVolume: 0.8,
  stuntVolume: 0.72,
  stuntRate: 1.08,
} as const;

export const ACTIVITY_MARKERS = {
  bountyTagMaxMetres: 55,
  mostWantedKills: PVP_RULES.mostWantedKills,
  remoteTagLiftDriving: 0.15,
  remoteTagLiftFoot: 0.1,
  airBannerMinSeconds: 0.35,
} as const;

export interface FreeroamActivityDeps {
  readonly sim: CoastlineSim;
  readonly garageSession: GarageSession;
  readonly hud: RainlineHud;
  readonly audio: GameAudio;
}

export interface ActivityObjectiveView {
  readonly text: string;
  readonly kind: 'sprint';
}

export interface FreeroamActivity {
  readonly sprint: SprintState;
  readonly visuals: SprintGateVisuals;
  toggleSprint(vehicle: Vehicle | null, driving: boolean): void;
  step(vehicle: Vehicle | null, driving: boolean, alive: boolean, elapsedSeconds: number, dt: number): void;
  objectiveBanner(focusX: number, focusZ: number): ActivityObjectiveView | null;
  bestSprintSeconds(): number | null;
  bestJumpMetres(): number;
  collectMarkers(
    heroVeh: Vehicle | null,
    isDriving: boolean,
    remotes: readonly RemoteActorView[],
    focusX: number,
    focusZ: number,
    extraDots: MapDot[],
    tagViews: NameTagView[],
  ): WaypointTarget | null;
}

export function createFreeroamActivity(deps: FreeroamActivityDeps): FreeroamActivity {
  const sprint = createSprintState(parseSprintBestTimes(readStorage(SPRINT_RULES.storageKey)));
  const stunts = createStuntState();
  const visuals = createSprintGateVisuals();

  const awardCash = (delta: number): void => {
    const balance = deps.garageSession.adjustCash(delta);
    deps.sim.primaryHuman().cash = balance;
  };

  return {
    sprint,
    visuals,
    toggleSprint(vehicle, driving) {
      if (sprint.activeCourseId) {
        const cancelled = cancelSprint(sprint, 'manual');
        if (cancelled) deps.hud.toast('Street Sprint cancelled', 'good');
        return;
      }
      if (!driving || !vehicle || vehicle.hp <= 0) {
        deps.hud.toast('Get in a car to start a Malibu Street Sprint', 'bad');
        return;
      }
      const started = startSprint(sprint, deps.sim.world, vehicle.car.x, vehicle.car.z);
      if (started.kind === 'sprint-started') {
        deps.audio.play('ui-start', ACTIVITY_AUDIO.gateVolume);
        deps.hud.toast(`${started.courseName}  ·  ${started.gateCount} Gates`, 'best');
      }
    },
    step(vehicle, driving, alive, elapsedSeconds, dt) {
      const fx = vehicle ? vehicle.car.x : deps.sim.primaryHuman().player.x;
      const fy = vehicle ? vehicle.air.y : deps.sim.primaryHuman().player.y;
      const fz = vehicle ? vehicle.car.z : deps.sim.primaryHuman().player.z;

      const sEvt = stepSprint(sprint, fx, fy, fz, driving, alive, dt);
      if (sEvt) {
        if (sEvt.kind === 'sprint-gate') {
          awardCash(sEvt.reward);
          deps.audio.play('score-bank', ACTIVITY_AUDIO.gateVolume, ACTIVITY_AUDIO.gateRate);
          deps.hud.toast(`GATE ${sEvt.index}/${sEvt.total}  ·  ${sEvt.elapsed.toFixed(1)}s  ·  +$${sEvt.reward}`, 'good');
        } else if (sEvt.kind === 'sprint-finished') {
          awardCash(sEvt.reward);
          writeStorage(SPRINT_RULES.storageKey, JSON.stringify(sprint.bestTimes));
          deps.audio.play('score-bank', ACTIVITY_AUDIO.finishVolume);
          const tags = [sEvt.beatPar ? 'GOLD PAR' : null, sEvt.newBest ? 'NEW PB' : null].filter(Boolean).join(' · ');
          deps.hud.toast(
            `${sEvt.courseName}  ·  ${sEvt.elapsed.toFixed(1)}s${tags ? `  ·  ${tags}` : ''}  ·  +$${sEvt.reward}`,
            'best',
          );
        } else if (sEvt.kind === 'sprint-cancelled' && sEvt.reason === 'abandoned') {
          deps.hud.toast('Street Sprint abandoned', 'bad');
        }
      }

      if (vehicle) {
        const groundY = deps.sim.world.groundAt(vehicle.car.x, vehicle.car.z);
        const jump = stepStunts(
          stunts,
          driving,
          alive,
          vehicle.air.airborne,
          vehicle.car.x,
          vehicle.air.y,
          vehicle.car.z,
          groundY,
          vehicle.car.speed,
          dt,
        );
        if (jump) {
          awardCash(jump.reward);
          deps.audio.play('score-bank', ACTIVITY_AUDIO.stuntVolume, ACTIVITY_AUDIO.stuntRate);
          deps.hud.toast(
            `${jump.label}  ·  ${jump.distanceMetres}m  (${jump.airSeconds.toFixed(1)}s AIR)  ·  +$${jump.reward}`,
            'best',
          );
        }
      } else {
        stepStunts(stunts, false, alive, false, 0, 0, 0, 0, 0, dt);
      }

      const cur = currentSprintGate(sprint);
      const next = nextSprintGate(sprint);
      const isFinal = cur !== null && sprint.gateIndex === sprint.gates.length - 1;
      visuals.update(cur, next, isFinal, elapsedSeconds);
    },
    objectiveBanner(focusX, focusZ) {
      const gate = currentSprintGate(sprint);
      if (gate) {
        const dist = Math.round(Math.hypot(gate.x - focusX, gate.z - focusZ));
        return {
          kind: 'sprint',
          text: `SPRINT ${sprint.gateIndex + 1}/${sprint.gates.length} · ${sprint.elapsed.toFixed(1)}s · ${dist}m · ${gate.name}`,
        };
      }
      if (stunts.airborne && stunts.airSeconds >= ACTIVITY_MARKERS.airBannerMinSeconds) {
        const airDist = Math.round(Math.hypot(focusX - stunts.launchX, focusZ - stunts.launchZ));
        return {
          kind: 'sprint',
          text: `AIR TIME · ${stunts.airSeconds.toFixed(1)}s · ${airDist}m`,
        };
      }
      return null;
    },
    bestSprintSeconds() {
      let best: number | null = null;
      for (const t of Object.values(sprint.bestTimes)) {
        if (best === null || t < best) best = t;
      }
      return best;
    },
    bestJumpMetres() {
      return stunts.bestDistanceMetres;
    },
    collectMarkers(heroVeh, isDriving, remotes, focusX, focusZ, extraDots, tagViews) {
      tagViews.length = 0;
      extraDots.length = 0;
      if (!isDriving && heroVeh && heroVeh.hp > 0) extraDots.push({ x: heroVeh.car.x, z: heroVeh.car.z, kind: 'car', flash: false });
      const gate = currentSprintGate(sprint);
      if (gate) extraDots.push({ x: gate.x, z: gate.z, kind: 'checkpoint', flash: true });

      const bBot = deps.sim.bounty.targetBotId !== null
        ? deps.sim.bots.find((b) => b.id === deps.sim.bounty.targetBotId && b.player.alive)
        : null;
      const bDist = bBot ? Math.hypot(bBot.player.x - focusX, bBot.player.z - focusZ) : Number.POSITIVE_INFINITY;
      if (bBot) {
        extraDots.push({ x: bBot.player.x, z: bBot.player.z, kind: 'bounty', flash: true });
        if (bDist <= ACTIVITY_MARKERS.bountyTagMaxMetres) {
          tagViews.push({
            id: `bounty-${bBot.id}`,
            name: `BOUNTY · ${bBot.name} · $${deps.sim.bounty.reward}`,
            x: bBot.player.x,
            y: bBot.player.y,
            z: bBot.player.z,
            wanted: true,
          });
        }
      }
      for (const remote of remotes) {
        const wanted = remote.kills >= ACTIVITY_MARKERS.mostWantedKills;
        if (!remote.player.alive) continue;
        extraDots.push({ x: remote.player.x, z: remote.player.z, kind: wanted ? 'bounty' : 'friend', flash: wanted });
        tagViews.push({
          id: String(remote.id),
          name: remote.kills > 0 ? `${remote.name} · ${remote.kills}K` : remote.name,
          x: remote.player.x,
          y: remote.player.y - (remote.driving ? ACTIVITY_MARKERS.remoteTagLiftDriving : ACTIVITY_MARKERS.remoteTagLiftFoot),
          z: remote.player.z,
          wanted,
        });
      }

      if (gate) {
        return { kind: 'sprint', label: `GATE ${sprint.gateIndex + 1}/${sprint.gates.length}`, x: gate.x, y: gate.y, z: gate.z };
      }
      const activeDrop = deps.sim.supplyDrops.active[0];
      if (activeDrop) {
        return { kind: 'drop', label: 'DROP', x: activeDrop.x, y: activeDrop.y, z: activeDrop.z };
      }
      if (bBot && bDist > ACTIVITY_MARKERS.bountyTagMaxMetres) {
        return { kind: 'bounty', label: 'BOUNTY', x: bBot.player.x, y: bBot.player.y, z: bBot.player.z };
      }
      return null;
    },
  };
}
