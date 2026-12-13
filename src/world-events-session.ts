import * as THREE from 'three';
import { rallyBotsToSpot } from '../sim/bots.ts';
import type { CareerStats } from '../sim/career-rep.ts';
import type { CoastlineSim } from '../sim/game.ts';
import { addSupplyChest } from '../sim/loot.ts';
import { createRng } from '../sim/rng.ts';
import type { ThrowableKind } from '../sim/throwables.ts';
import type { Vec3 } from '../sim/vec.ts';
import type { Vehicle } from '../sim/vehicles.ts';
import { reportCrime } from '../sim/world/police.ts';
import {
  createWorldEventState,
  damageWorldEventConvoy,
  resetWorldEvents,
  stepWorldEvents,
  worldEventMarker,
  type WorldEventContestant,
  type WorldEventSimEvent,
} from '../sim/world-events.ts';
import type { GameAudio } from './audio/audio.ts';
import type { CombatSfx } from './audio/combat-sfx.ts';
import { computeStereoPan, type ListenerAxes } from './audio/spatial-audio.ts';
import type { HybridCamera } from './camera/hybrid-camera.ts';
import { wreckShake, type VehicleWreckFx } from './fx/vehicle-wreck-fx.ts';
import { createWorldEventsFx } from './fx/world-events-fx.ts';
import type { WorldFx } from './fx/world-fx.ts';
import type { WaypointTarget } from './hud/combat-indicators.ts';
import type { DamageNumbers } from './hud/damage-numbers.ts';
import type { OnFootHud } from './hud/onfoot-hud.ts';
import type { RainlineHud } from './hud/rainline-hud.ts';
import { createWorldEventsHud } from './hud/world-events-hud.ts';
import type { MapDot } from './hud/world-hud.ts';
import type { GarageSession } from './open-world/garage-session.ts';
import {
  computeConvoyRamDamage,
  CONVOY_COMBAT,
  rayHitsConvoy,
  throwableHitsConvoy,
  worldEventMapDot,
  worldEventWaypoint,
} from './world-events-combat.ts';

export const WORLD_EVENT_SESSION_TUNE = {
  rngSeedStride: 997,
  rngSeedOffset: 1337,
  botRallyRangeMetres: 260,
  announceVolume: 0.62,
  announceRate: 1.06,
  startVolume: 0.72,
  ramImpactVolume: 0.65,
  ramCarShake: 0.24,
  convoyBlastLift: 0.8,
  convoyHitSparkCount: 10,
  convoyDestroySparkCount: 22,
  convoySparkColor: 0xffb648,
} as const;

export interface WorldEventsSessionDeps {
  readonly sim: CoastlineSim;
  readonly scene: THREE.Scene;
  readonly hudRoot: HTMLElement;
  readonly garageSession: GarageSession;
  readonly hud: RainlineHud;
  readonly onFootHud: OnFootHud;
  readonly audio: GameAudio;
  readonly combatSfx: CombatSfx;
  readonly fx: WorldFx;
  readonly wrecks: VehicleWreckFx;
  readonly damageNumbers: DamageNumbers;
  readonly cameraRig: HybridCamera;
  readonly getListenerAxes: () => ListenerAxes;
  readonly onCareerAward: (repDelta: number, reason: string, statsDelta?: Partial<CareerStats>) => void;
  readonly onFeat: (text: string) => void;
}

export interface ConvoyShotResult {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly damage: number;
  readonly destroyed: boolean;
}

export interface WorldEventsSession {
  step(heroVeh: Vehicle | null, isDriving: boolean, elapsed: number, dt: number): void;
  handlePlayerShot(origin: Vec3, dir: Vec3, maxDist: number, damage: number): ConvoyShotResult | null;
  handleThrowableDetonate(ownerId: number, throwable: ThrowableKind, x: number, y: number, z: number, radius: number): void;
  collectMarkers(extraDots: MapDot[]): WaypointTarget | null;
}

export function createWorldEventsSession(deps: WorldEventsSessionDeps): WorldEventsSession {
  const rng = createRng(
    deps.sim.world.malibu.roads.length * WORLD_EVENT_SESSION_TUNE.rngSeedStride + WORLD_EVENT_SESSION_TUNE.rngSeedOffset,
  );
  const state = createWorldEventState(deps.sim.world.malibu, rng);
  const fx = createWorldEventsFx(deps.scene);
  const hud = createWorldEventsHud(deps.hudRoot);
  const contestants: WorldEventContestant[] = [];
  let wasFreeroam = deps.sim.mode === 'freeroam';
  let ramCooldown = 0;

  const blastConvoy = (x: number, z: number): void => {
    const listener = deps.sim.primaryHuman().player;
    const groundY = deps.sim.world.groundAt(x, z);
    const y = groundY + WORLD_EVENT_SESSION_TUNE.convoyBlastLift;
    const dist = Math.hypot(x - listener.x, y - listener.y, z - listener.z);
    const axes = deps.getListenerAxes();
    const pan = computeStereoPan(x, z, listener.x, listener.z, axes.rightX, axes.rightZ);
    deps.wrecks.blast(x, y, z, groundY, true);
    deps.fx.spawnScorch?.(x, groundY, z);
    deps.combatSfx.playExplosion(dist, pan);
    deps.cameraRig.shake(wreckShake(dist));
  };

  const handleEvents = (events: readonly WorldEventSimEvent[]): void => {
    for (const evt of events) {
      if (evt.kind === 'world-event-announced') {
        deps.audio.play('ui-start', WORLD_EVENT_SESSION_TUNE.announceVolume, WORLD_EVENT_SESSION_TUNE.announceRate);
        deps.hud.toast(`WORLD EVENT IN ${Math.ceil(evt.countdown)}s  ·  ${evt.title}`, 'best');
        deps.onFootHud.pushFeed(`WORLD EVENT · ${evt.title} starting at ${evt.subtitle}`, 'feat');
      } else if (evt.kind === 'world-event-started') {
        deps.audio.play('countdown-go', WORLD_EVENT_SESSION_TUNE.startVolume, 1);
        deps.hud.toast(`LIVE EVENT  ·  ${evt.title}`, 'best');
        if (evt.rallyBots > 0) {
          rallyBotsToSpot(deps.sim.bots, evt.x, evt.z, evt.rallyBots, WORLD_EVENT_SESSION_TUNE.botRallyRangeMetres);
        }
      } else if (evt.kind === 'world-event-completed') {
        deps.garageSession.adjustCash(evt.cash);
        deps.sim.primaryHuman().cash = deps.garageSession.cash;
        deps.onCareerAward(evt.rep, evt.title, { cashEarned: evt.cash });
        if (evt.spawnLootChest) {
          const gy = deps.sim.world.groundAt(evt.x, evt.z);
          addSupplyChest(deps.sim.loot, evt.x, gy, evt.z, state.convoyYaw);
        }
        if (evt.eventKind === 'armored-convoy') blastConvoy(evt.x, evt.z);
        if (evt.wantedPulse > 0 && deps.sim.police.heat.level < evt.wantedPulse + 1) {
          const crime = reportCrime(deps.sim.police, evt.wantedPulse >= 2 ? 'wrecked-cop' : 'hit-cop', true);
          if (crime?.kind === 'wanted') {
            deps.garageSession.flash(`WANTED  ${'★'.repeat(crime.level)}`, 'wanted');
          }
        }
        deps.combatSfx.playBountyClaimed();
        deps.hud.toast(`${evt.title} COMPLETE  ·  +$${evt.cash.toLocaleString('en-US')}  ·  +${evt.rep} REP`, 'best');
        deps.onFootHud.pushFeed(`EVENT WON · ${evt.title} · +$${evt.cash.toLocaleString('en-US')}`, 'feat');
        deps.onFeat(`Completed ${evt.title} (+$${evt.cash.toLocaleString('en-US')})`);
      } else if (evt.kind === 'world-event-expired') {
        deps.hud.toast(`EVENT EXPIRED  ·  ${evt.title}`, 'bad');
      } else if (evt.kind === 'world-event-convoy-stalled') {
        deps.hud.toast(`CONVOY EMP STALLED  ·  ${evt.duration.toFixed(1)}s`, 'best');
      }
    }
  };

  return {
    step(heroVeh, isDriving, elapsed, dt) {
      const inFreeroam = deps.sim.mode === 'freeroam';
      if (!inFreeroam) {
        if (wasFreeroam) {
          wasFreeroam = false;
          resetWorldEvents(state, rng);
          fx.update(null, deps.sim.world.groundAt, elapsed, dt);
          hud.reset();
        }
        return;
      }
      wasFreeroam = true;
      if (ramCooldown > 0) ramCooldown = Math.max(0, ramCooldown - dt);

      const player = deps.sim.primaryHuman().player;
      const focusX = isDriving && heroVeh ? heroVeh.car.x : player.x;
      const focusY = isDriving && heroVeh ? heroVeh.air.y : player.y;
      const focusZ = isDriving && heroVeh ? heroVeh.car.z : player.z;

      if (isDriving && heroVeh && ramCooldown <= 0) {
        const markerBefore = worldEventMarker(state);
        const ramDmg = computeConvoyRamDamage(heroVeh.car.x, heroVeh.car.z, heroVeh.car.speed, markerBefore);
        if (ramDmg > 0) {
          const beforeHp = state.convoyHp;
          const hit = damageWorldEventConvoy(state, ramDmg);
          if (hit.hit) {
            const applied = Math.max(1, Math.round(beforeHp - hit.remainingHp));
            ramCooldown = CONVOY_COMBAT.ramCooldownSeconds;
            const gy = deps.sim.world.groundAt(hit.x, hit.z);
            deps.audio.play('impact', WORLD_EVENT_SESSION_TUNE.ramImpactVolume);
            deps.combatSfx.playVehicleHit();
            deps.cameraRig.shakeCar(WORLD_EVENT_SESSION_TUNE.ramCarShake);
            deps.fx.spawnImpactSparks(
              hit.x,
              gy + CONVOY_COMBAT.centerLift,
              hit.z,
              hit.destroyed ? WORLD_EVENT_SESSION_TUNE.convoyDestroySparkCount : WORLD_EVENT_SESSION_TUNE.convoyHitSparkCount,
              WORLD_EVENT_SESSION_TUNE.convoySparkColor,
            );
            deps.damageNumbers.spawn('world-convoy', hit.x, gy + CONVOY_COMBAT.height, hit.z, applied, 'vehicle');
          }
        }
      }

      contestants.length = 0;
      for (const bot of deps.sim.bots) {
        if (bot.player.alive) contestants.push({ x: bot.player.x, z: bot.player.z, alive: true });
      }
      const events = stepWorldEvents(
        state,
        { x: focusX, y: focusY, z: focusZ, alive: player.alive, driving: isDriving },
        contestants,
        dt,
        rng,
      );
      if (events.length > 0) handleEvents(events);

      const marker = worldEventMarker(state);
      fx.update(marker, deps.sim.world.groundAt, elapsed, dt);
      hud.update(marker, focusX, focusZ);
    },
    handlePlayerShot(origin, dir, maxDist, damage) {
      if (deps.sim.mode !== 'freeroam') return null;
      const marker = worldEventMarker(state);
      if (!marker || marker.phase !== 'active' || marker.kind !== 'armored-convoy') return null;
      const groundY = deps.sim.world.groundAt(marker.x, marker.z);
      const hit = rayHitsConvoy(origin, dir, maxDist, marker, groundY);
      if (!hit) return null;
      const beforeHp = state.convoyHp;
      const res = damageWorldEventConvoy(state, damage);
      if (!res.hit) return null;
      const applied = Math.max(1, Math.round(beforeHp - res.remainingHp));
      return { x: hit.x, y: hit.y, z: hit.z, damage: applied, destroyed: res.destroyed };
    },
    handleThrowableDetonate(ownerId, throwable, x, y, z, radius) {
      if (ownerId !== 1 || deps.sim.mode !== 'freeroam') return;
      const marker = worldEventMarker(state);
      if (!marker || marker.phase !== 'active' || marker.kind !== 'armored-convoy') return;
      const groundY = deps.sim.world.groundAt(marker.x, marker.z);
      const impact = throwableHitsConvoy(throwable, x, y, z, radius, marker, groundY);
      if (impact.damage <= 0 && impact.empStallSeconds <= 0) return;
      const beforeHp = state.convoyHp;
      const res = damageWorldEventConvoy(state, impact.damage, impact.empStallSeconds);
      if (res.hit) {
        deps.combatSfx.playVehicleHit();
        const applied = Math.round(beforeHp - res.remainingHp);
        if (applied > 0) {
          deps.damageNumbers.spawn('world-convoy', res.x, groundY + CONVOY_COMBAT.height, res.z, applied, 'vehicle');
        }
      }
    },
    collectMarkers(extraDots) {
      if (deps.sim.mode !== 'freeroam') return null;
      const marker = worldEventMarker(state);
      const dot = worldEventMapDot(marker);
      if (dot) extraDots.push(dot);
      return marker ? worldEventWaypoint(marker, deps.sim.world.groundAt(marker.x, marker.z)) : null;
    },
  };
}
