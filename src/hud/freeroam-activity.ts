import * as THREE from 'three';
import {
  MEDAL_RULES,
  awardActivityMedal,
  countMedals,
  medalLabel,
  parseMedalRecords,
  serializeMedalRecords,
  sprintMedalFor,
  starsToMedal,
  type MedalRecords,
  type MedalSummary,
  type MedalTier,
} from '../../sim/activity-medals.ts';
import { BOT_ARCHETYPES } from '../../sim/bot-tactics.ts';
import {
  CAREER_REP,
  type CareerStats,
} from '../../sim/career-rep.ts';
import {
  CONTRACT_RULES,
  createContractState,
  formatContractHud,
  stepContract,
} from '../../sim/street-contracts.ts';
import {
  activeDriftExitGate,
  bestDriftZoneScore,
  createDriftZoneState,
  DRIFT_ZONE_RULES,
  driftZoneStars,
  parseDriftZoneBests,
  stepDriftZones,
  type DriftZoneDef,
} from '../../sim/drift-zones.ts';
import type { CoastlineSim } from '../../sim/game.ts';
import { createNearMissState, NEAR_MISS_RULES, stepNearMiss, type TrafficActorLike } from '../../sim/near-miss.ts';
import {
  bestSpeedTrapKmh,
  createSpeedTrapState,
  parseSpeedTrapBests,
  SPEED_TRAP_RULES,
  stepSpeedTraps,
} from '../../sim/speed-traps.ts';
import {
  cancelSprint,
  createSprintState,
  currentSprintGate,
  cycleSprintCourse,
  formatSprintCourseLabel,
  nextSprintGate,
  parseSprintRecords,
  serializeSprintRecords,
  SPRINT_RULES,
  startSprint,
  stepSprint,
  type SprintState,
} from '../../sim/sprint.ts';
import {
  createStuntState,
  parseStuntBestMetres,
  serializeStuntBestMetres,
  stepStunts,
  STUNT_RULES,
} from '../../sim/stunts.ts';
import { findActiveSupplyDropTarget, SUPPLY_DROP, type ActiveSupplyDropTarget } from '../../sim/supply-drops.ts';
import type { Vehicle } from '../../sim/vehicles.ts';
import type { GameAudio } from '../audio/audio.ts';
import type { CombatSfx } from '../audio/combat-sfx.ts';
import { createDriftZoneVisuals } from '../fx/drift-zone-visuals.ts';
import { createSpeedTrapVisuals } from '../fx/speed-trap-visuals.ts';
import { createSprintGateVisuals } from '../fx/sprint-gates.ts';
import { PVP_RULES } from '../multiplayer-pvp.ts';
import type { RemoteActorView } from '../net-session.ts';
import type { GarageSession } from '../open-world/garage-session.ts';
import { readStorage, writeStorage } from '../page.ts';
import type { WaypointTarget } from './combat-indicators.ts';
import type { NameTagView } from './name-tags.ts';
import type { RainlineHud } from './rainline-hud.ts';
import { displaySpeed, formatSpeed, preciseMph, type SpeedUnit } from './speed-units.ts';
import { createSwapText } from './swap-text.ts';
import { createSprintGhostSession } from './sprint-ghost-hud.ts';
import { sprintProgress, type SprintProgress } from './sprint-progress.ts';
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
  tagWithinMetres: 250,
  radarMapRangeMetres: 260,
  driftMapRangeMetres: 280,
  chestMapRangeMetres: 95,
  rampMapRangeMetres: 320,
  radarFlashHoldSeconds: 0.08,
  featMinJumpMetres: 28,
  featMinTrapStars: 2,
  featMinDriftStars: 2,
  mostWantedKills: PVP_RULES.mostWantedKills,
  remoteTagLiftDriving: 0.15,
  remoteTagLiftFoot: 0.1,
  airBannerMinSeconds: 0.35,
} as const;

export function farDropDot(drop: ActiveSupplyDropTarget | null, x: number, z: number): MapDot | null {
  if (drop?.stage !== 'landed' || Math.hypot(drop.x - x, drop.z - z) <= SUPPLY_DROP.landedMapRangeMetres) return null;
  return { x: drop.x, z: drop.z, kind: 'drop', flash: true };
}

export function supplyDropWaypoint(drop: ActiveSupplyDropTarget | null, x: number, z: number): WaypointTarget | null {
  if (!drop || Math.hypot(drop.x - x, drop.z - z) > ACTIVITY_MARKERS.tagWithinMetres) return null;
  return { kind: 'drop', label: drop.stage === 'landed' ? 'DROP CHEST' : 'DROP', x: drop.x, y: drop.y, z: drop.z };
}

export function formatDriftZoneProgress(
  zone: Pick<DriftZoneDef, 'target1' | 'target2' | 'target3'>,
  score: number,
): string {
  const pts = Math.max(0, Math.round(score));
  const stars = driftZoneStars(zone, pts);
  const ptsStr = pts.toLocaleString('en-US');
  if (stars === 0) return `${ptsStr} / ${zone.target1.toLocaleString('en-US')} PTS (★)`;
  if (stars === 1) return `${ptsStr} / ${zone.target2.toLocaleString('en-US')} PTS (★ → ★★)`;
  if (stars === 2) return `${ptsStr} / ${zone.target3.toLocaleString('en-US')} PTS (★★ → ★★★)`;
  return `${ptsStr} PTS · ★★★`;
}

export function formatSprintStartToast(courseName: string, gateCount: number, parSeconds: number): string {
  return `${courseName}  ·  ${gateCount} Gates  ·  Par ${parSeconds}s`;
}

export function sprintGateTone(splitDelta: number | null): 'best' | 'good' {
  return splitDelta !== null && splitDelta < 0 ? 'best' : 'good';
}

export function formatNearMissToast(combo: number, speedKmh: number, reward: number, unit: SpeedUnit = 'km/h'): string {
  return `NEAR MISS ×${combo}  ·  ${formatSpeed(speedKmh, unit)}  ·  +$${reward}`;
}

export function formatSpeedTrapMissToast(trapName: string, speedKmh: number, targetKmh: number, unit: SpeedUnit = 'km/h'): string {
  const speed = displaySpeed(speedKmh, unit);
  const target = displaySpeed(targetKmh, unit);
  const comparison = unit === 'mph' && speed === target
    ? `${preciseMph(speedKmh)} / ${preciseMph(targetKmh)}`
    : `${speed} / ${target}`;
  return `SPEED TRAP  ·  ${trapName}  ·  ${comparison} ${unit} needed for ★`;
}

export function formatContractTitle(title: string, unit: SpeedUnit): string {
  const threshold = CONTRACT_RULES.highSpeedThresholdKmh;
  return unit === 'km/h' ? title : title.replace(`${threshold}+ km/h`, `${displaySpeed(threshold, unit)}+ ${unit}`);
}

export function shouldAnnounceNearMissFeat(prevCombo: number, nextCombo: number): boolean {
  return prevCombo < NEAR_MISS_RULES.maxCombo && nextCombo >= NEAR_MISS_RULES.maxCombo;
}

export interface FreeroamActivityDeps {
  readonly sim: CoastlineSim;
  readonly garageSession: GarageSession;
  readonly hud: RainlineHud;
  readonly hudRoot: HTMLElement;
  readonly audio: GameAudio;
  readonly combatSfx: CombatSfx;
  onFeat?(text: string): void;
  onCareerAward?(repDelta: number, reason: string, statsDelta?: Partial<CareerStats>): void;
  readonly onSprintFinished?: (courseId: string, seconds: number) => void;
}

export type ActivityObjectiveView =
  | { readonly kind: 'race'; readonly progress: SprintProgress }
  | { readonly kind: 'sprint' | 'drift'; readonly text: string };

export interface FreeroamActivityVisuals {
  readonly group: THREE.Group;
  readonly overlays: readonly THREE.Object3D[];
}

export interface FreeroamActivity {
  readonly sprint: SprintState;
  readonly visuals: FreeroamActivityVisuals;
  toggleSprint(vehicle: Vehicle | null, driving: boolean): void;
  cycleSprintCourse(driving: boolean): void;
  step(
    vehicle: Vehicle | null,
    driving: boolean,
    alive: boolean,
    traffic: readonly TrafficActorLike[],
    carImpact: number,
    elapsedSeconds: number,
    dt: number,
  ): void;
  objectiveBanner(focusX: number, focusZ: number, yaw: number, driving: boolean): ActivityObjectiveView | null;
  bestSprintSeconds(): number | null;
  bestJumpMetres(): number;
  bestSpeedKmh(): number;
  bestDriftZoneScore(): number;
  medalRecords(): Readonly<MedalRecords>;
  medalSummary(): MedalSummary;
  recordDriftPoints(points: number): void;
  recordKill(): void;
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
  const sprintRecords = parseSprintRecords(readStorage(SPRINT_RULES.storageKey));
  const sprint = createSprintState(sprintRecords.bestTimes, sprintRecords.bestSplits);
  const stunts = createStuntState(parseStuntBestMetres(readStorage(STUNT_RULES.storageKey)));
  const speedTraps = createSpeedTrapState(deps.sim.world, parseSpeedTrapBests(readStorage(SPEED_TRAP_RULES.storageKey)));
  const driftZones = createDriftZoneState(deps.sim.world, parseDriftZoneBests(readStorage(DRIFT_ZONE_RULES.storageKey)));
  const nearMiss = createNearMissState();
  let medals: MedalRecords = parseMedalRecords(readStorage(MEDAL_RULES.storageKey));
  const contracts = createContractState(Math.floor(Date.now() / 60000));
  let pendingDriftPoints = 0;
  let pendingKills = 0;

  const contractCard = document.createElement('div');
  contractCard.className = 'of-contract-pill';
  const contractHead = document.createElement('div');
  contractHead.className = 'of-contract-head';
  const contractKicker = document.createElement('span');
  contractKicker.className = 'of-contract-kicker';
  contractKicker.textContent = 'CONTRACT';
  const contractReward = document.createElement('span');
  contractReward.className = 'of-contract-reward';
  contractHead.append(contractKicker, contractReward);
  const contractBody = document.createElement('div');
  contractBody.className = 'of-contract-body';
  const contractTitle = createSwapText('of-contract-title');
  const contractProg = document.createElement('span');
  contractProg.className = 'of-contract-prog';
  contractBody.append(contractTitle.element, contractProg);
  const contractTrack = document.createElement('div');
  contractTrack.className = 'of-contract-track';
  const contractFill = document.createElement('div');
  contractFill.className = 'of-contract-fill';
  contractTrack.append(contractFill);
  contractCard.append(contractHead, contractBody, contractTrack);
  deps.hudRoot.append(contractCard);
  let lastContractKey = '';

  const sprintVisuals = createSprintGateVisuals();
  const sprintGhost = createSprintGhostSession(deps.hudRoot);
  const trapVisuals = createSpeedTrapVisuals(deps.sim.world.malibu);
  const driftVisuals = createDriftZoneVisuals(driftZones.zones, deps.sim.world.malibu);
  const group = new THREE.Group();
  group.add(sprintVisuals.group, sprintGhost.group, trapVisuals.group, driftVisuals.group);
  const overlays: THREE.Object3D[] = [...sprintVisuals.overlays, ...trapVisuals.overlays, ...driftVisuals.overlays];

  const flashOverlay = document.createElement('div');
  flashOverlay.className = 'of-radar-flash';
  deps.hudRoot.append(flashOverlay);
  let flashTimer = 0;

  const awardCash = (delta: number): void => {
    const balance = deps.garageSession.adjustCash(delta);
    deps.sim.primaryHuman().cash = balance;
    if (delta > 0) deps.onCareerAward?.(0, 'Cash', { cashEarned: delta });
  };

  const claimMedal = (activityId: string, achieved: MedalTier, activityName: string): { readonly label: string; readonly bonusCash: number } | null => {
    const res = awardActivityMedal(medals, activityId, achieved);
    if (!res.upgraded) return null;
    medals = res.records;
    writeStorage(MEDAL_RULES.storageKey, serializeMedalRecords(medals));
    if (res.bonusCash > 0) awardCash(res.bonusCash);
    const medalRep = res.next === 'gold'
      ? CAREER_REP.awards.medalGold
      : res.next === 'silver'
        ? CAREER_REP.awards.medalSilver
        : res.next === 'bronze'
          ? CAREER_REP.awards.medalBronze
          : 0;
    if (medalRep > 0) deps.onCareerAward?.(medalRep, `${medalLabel(res.next)} Medal`);
    if (res.next === 'gold') deps.onFeat?.(`Gold Medal · ${activityName}`);
    return { label: `${medalLabel(res.next)} MEDAL`, bonusCash: res.bonusCash };
  };

  return {
    sprint,
    visuals: { group, overlays },
    toggleSprint(vehicle, driving) {
      if (sprint.activeCourseId) {
        const cancelled = cancelSprint(sprint, 'manual');
        if (cancelled) {
          sprintGhost.onCancel();
          deps.hud.toast('Street Sprint cancelled', 'good');
        }
        return;
      }
      if (!driving || !vehicle || vehicle.hp <= 0) {
        deps.hud.toast('Get in a car to start a Malibu Street Sprint', 'bad');
        return;
      }
      const started = startSprint(sprint, deps.sim.world, vehicle.car.x, vehicle.car.z);
      if (started.kind === 'sprint-started' && sprint.activeCourseId) {
        const cid = sprint.activeCourseId;
        sprintGhost.onStart(cid, sprint.bestTimes[cid] ?? null, sprint.bestSplits[cid]);
        deps.audio.play('ui-start', ACTIVITY_AUDIO.gateVolume);
        deps.hud.toast(formatSprintStartToast(started.courseName, started.gateCount, started.parSeconds), 'best');
      }
    },
    cycleSprintCourse(driving) {
      if (!driving) {
        deps.hud.toast('Get in a car to pick a Malibu Street Sprint', 'bad');
        return;
      }
      if (sprint.activeCourseId) {
        deps.hud.toast('Press [J] to cancel active Sprint before switching courses', 'good');
        return;
      }
      const next = cycleSprintCourse(sprint);
      deps.audio.play('ui-click', ACTIVITY_AUDIO.gateVolume);
      deps.hud.toast(`COURSE  ·  ${formatSprintCourseLabel(next, sprint.bestTimes[next.id])}  ·  [J] Start`, 'good');
    },
    step(vehicle, driving, alive, traffic, carImpact, elapsedSeconds, dt) {
      const speedUnit = deps.hud.menu.settings.speedUnit;
      if (flashTimer > 0) {
        flashTimer = Math.max(0, flashTimer - dt);
        if (flashTimer === 0) flashOverlay.classList.remove('show');
      }

      const fx = vehicle ? vehicle.car.x : deps.sim.primaryHuman().player.x;
      const fy = vehicle ? vehicle.air.y : deps.sim.primaryHuman().player.y;
      const fz = vehicle ? vehicle.car.z : deps.sim.primaryHuman().player.z;

      const sEvt = stepSprint(sprint, fx, fy, fz, driving, alive, dt);
      if (sEvt) {
        if (sEvt.kind === 'sprint-gate') {
          awardCash(sEvt.reward);
          sprintGhost.onGate(sEvt.elapsed, sEvt.index - 1, sEvt.total, sprint.parSeconds);
          deps.audio.play('score-bank', ACTIVITY_AUDIO.gateVolume, ACTIVITY_AUDIO.gateRate);
          const deltaText = sEvt.splitDelta === null
            ? ''
            : `  (${sEvt.splitDelta <= 0 ? '' : '+'}${sEvt.splitDelta.toFixed(1)}s PB)`;
          deps.hud.toast(
            `GATE ${sEvt.index}/${sEvt.total}  ·  ${sEvt.elapsed.toFixed(1)}s${deltaText}  ·  +$${sEvt.reward}`,
            sprintGateTone(sEvt.splitDelta),
          );
        } else if (sEvt.kind === 'sprint-finished') {
          awardCash(sEvt.reward);
          deps.onSprintFinished?.(sEvt.courseId, sEvt.elapsed);
          writeStorage(SPRINT_RULES.storageKey, serializeSprintRecords(sprint));
          deps.audio.play('score-bank', ACTIVITY_AUDIO.finishVolume);
          const medal = sprintMedalFor(sEvt.elapsed, sEvt.parSeconds);
          const medalGain = claimMedal(`sprint:${sEvt.courseId}`, medal, sEvt.courseName);
          const sprintRep = CAREER_REP.awards.sprintFinish
            + (sEvt.beatPar ? CAREER_REP.awards.sprintParBonus : 0)
            + (sEvt.newBest ? CAREER_REP.awards.sprintPbBonus : 0);
          deps.onCareerAward?.(sprintRep, sEvt.newBest ? 'Sprint PB' : 'Sprint Complete', { sprints: 1 });
          const totalReward = sEvt.reward + (medalGain?.bonusCash ?? 0);
          sprintGhost.onFinish({
            courseId: sEvt.courseId,
            courseName: sEvt.courseName,
            elapsed: sEvt.elapsed,
            parSeconds: sEvt.parSeconds,
            beatPar: sEvt.beatPar,
            newBest: sEvt.newBest,
            totalReward,
            repEarned: sprintRep,
            medalTier: medal,
            splits: sEvt.splits,
            finalPose: vehicle ? { x: vehicle.car.x, y: vehicle.air.y, z: vehicle.car.z, yaw: vehicle.car.yaw } : null,
          });
          const tags = [medalGain?.label ?? null, sEvt.newBest ? 'NEW PB' : null].filter(Boolean).join(' · ');
          deps.hud.toast(
            `${sEvt.courseName}  ·  ${sEvt.elapsed.toFixed(1)}s${tags ? `  ·  ${tags}` : ''}  ·  +$${totalReward}`,
            'best',
          );
          deps.onFeat?.(`${sEvt.courseName} in ${sEvt.elapsed.toFixed(1)}s`);
        } else if (sEvt.kind === 'sprint-cancelled' && sEvt.reason === 'abandoned') {
          sprintGhost.onCancel();
          deps.hud.toast('Street Sprint abandoned', 'bad');
        }
      }

      let frameJumpMetres = 0;
      let frameTrapHits = 0;
      let frameNearMisses = 0;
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
          deps.sim.world.isDeepWater(vehicle.car.x, vehicle.car.z),
          vehicle.car.wallContact || vehicle.hp <= 0,
        );
        if (jump) {
          frameJumpMetres = jump.distanceMetres;
          awardCash(jump.reward);
          if (jump.newBest) writeStorage(STUNT_RULES.storageKey, serializeStuntBestMetres(stunts.bestDistanceMetres));
          deps.audio.play('score-bank', ACTIVITY_AUDIO.stuntVolume, ACTIVITY_AUDIO.stuntRate);
          const pbTag = jump.newBest ? '  ·  NEW PB' : '';
          deps.hud.toast(
            `${jump.label}  ·  ${jump.distanceMetres}m  (${jump.airSeconds.toFixed(1)}s AIR)${pbTag}  ·  +$${jump.reward}`,
            'best',
          );
          if (jump.newBest || jump.distanceMetres >= ACTIVITY_MARKERS.featMinJumpMetres) {
            deps.onFeat?.(`${jump.label} · ${jump.distanceMetres}m`);
          }
        }

        const trapEvt = stepSpeedTraps(
          speedTraps,
          vehicle.car.x,
          vehicle.air.y,
          vehicle.car.z,
          vehicle.car.speed,
          driving,
          alive,
          dt,
        );
        if (trapEvt?.kind === 'speed-trap') {
          frameTrapHits = 1;
          awardCash(trapEvt.reward);
          if (trapEvt.newBest) writeStorage(SPEED_TRAP_RULES.storageKey, JSON.stringify(speedTraps.bestKmh));
          trapVisuals.flash(trapEvt.trapIndex);
          flashOverlay.classList.add('show');
          flashTimer = ACTIVITY_MARKERS.radarFlashHoldSeconds;
          deps.combatSfx.playRadarFlash();
          const medalGain = claimMedal(`trap-${trapEvt.trapId}`, starsToMedal(trapEvt.stars), trapEvt.trapName);
          const totalReward = trapEvt.reward + (medalGain?.bonusCash ?? 0);
          const starStr = '★'.repeat(trapEvt.stars);
          const trapSpeed = formatSpeed(trapEvt.speedKmh, speedUnit);
          const tags = [medalGain?.label ?? null, trapEvt.newBest ? 'NEW PB' : null].filter(Boolean).join('  ·  ');
          deps.hud.toast(
            `SPEED TRAP  ·  ${trapEvt.trapName}  ·  ${trapSpeed}  ${starStr}${tags ? `  ·  ${tags}` : ''}  ·  +$${totalReward}`,
            trapEvt.stars >= 2 || trapEvt.newBest || medalGain !== null ? 'best' : 'good',
          );
          if (trapEvt.stars >= ACTIVITY_MARKERS.featMinTrapStars) {
            deps.onFeat?.(`${trapEvt.speedKmh} km/h at ${trapEvt.trapName} ${starStr}`);
          }
        } else if (trapEvt?.kind === 'speed-trap-miss') {
          deps.hud.toast(formatSpeedTrapMissToast(trapEvt.trapName, trapEvt.speedKmh, trapEvt.targetKmh, speedUnit), 'bad');
        }

        const prevNearMissCombo = nearMiss.combo;
        const nmEvt = stepNearMiss(
          nearMiss,
          vehicle.car.x,
          vehicle.car.z,
          vehicle.car.yaw,
          vehicle.car.speed,
          carImpact,
          driving,
          alive,
          vehicle.air.airborne,
          traffic,
          dt,
        );
        if (nmEvt) {
          frameNearMisses = 1;
          awardCash(nmEvt.reward);
          deps.combatSfx.playNearMiss(nmEvt.combo);
          deps.hud.toast(formatNearMissToast(nmEvt.combo, nmEvt.speedKmh, nmEvt.reward, speedUnit), nmEvt.combo >= 3 ? 'best' : 'good');
          if (shouldAnnounceNearMissFeat(prevNearMissCombo, nmEvt.combo)) {
            deps.onFeat?.(`×${nmEvt.combo} Near Miss Streak at ${nmEvt.speedKmh} km/h`);
          }
        }

        const dzEvt = stepDriftZones(
          driftZones,
          vehicle.car.x,
          vehicle.air.y,
          vehicle.car.z,
          vehicle.car.speed,
          vehicle.car.slip,
          vehicle.car.drifting,
          vehicle.air.airborne,
          driving,
          alive,
          sprint.activeCourseId !== null,
          dt,
        );
        if (dzEvt) {
          if (dzEvt.kind === 'drift-zone-started') {
            deps.combatSfx.playDriftZone(0);
            deps.hud.toast(`DRIFT ZONE  ·  ${dzEvt.zoneName}  ·  Target ${dzEvt.target1.toLocaleString('en-US')}`, 'best');
          } else if (dzEvt.kind === 'drift-zone-finished') {
            if (dzEvt.stars > 0) {
              awardCash(dzEvt.reward);
              if (dzEvt.newBest) writeStorage(DRIFT_ZONE_RULES.storageKey, JSON.stringify(driftZones.bestScores));
              deps.combatSfx.playDriftZone(dzEvt.stars);
              const medalGain = claimMedal(`dz-${dzEvt.zoneId}`, starsToMedal(dzEvt.stars), dzEvt.zoneName);
              const totalReward = dzEvt.reward + (medalGain?.bonusCash ?? 0);
              const starStr = '★'.repeat(dzEvt.stars);
              const tags = [medalGain?.label ?? null, dzEvt.newBest ? 'NEW PB' : null].filter(Boolean).join('  ·  ');
              deps.hud.toast(
                `DRIFT ZONE  ·  ${dzEvt.zoneName}  ·  ${dzEvt.score.toLocaleString('en-US')} PTS  ${starStr}${tags ? `  ·  ${tags}` : ''}  ·  +$${totalReward}`,
                dzEvt.stars >= 2 || dzEvt.newBest || medalGain !== null ? 'best' : 'good',
              );
              if (dzEvt.stars >= ACTIVITY_MARKERS.featMinDriftStars) {
                deps.onFeat?.(`${dzEvt.score.toLocaleString('en-US')} pts at ${dzEvt.zoneName} ${starStr}`);
              }
            } else {
              deps.hud.toast(
                `DRIFT ZONE  ·  ${dzEvt.score.toLocaleString('en-US')} / ${dzEvt.target1.toLocaleString('en-US')} PTS needed for ★`,
                'bad',
              );
            }
          } else if (dzEvt.kind === 'drift-zone-cancelled') {
            deps.hud.toast(`Drift Zone ${dzEvt.reason === 'off-course' ? 'off course' : 'cancelled'}`, 'bad');
          }
        }
      } else {
        stepStunts(stunts, false, alive, false, 0, 0, 0, 0, 0, dt);
        stepSpeedTraps(speedTraps, 0, 0, 0, 0, false, alive, dt);
        stepNearMiss(nearMiss, 0, 0, 0, 0, 0, false, alive, false, traffic, dt);
        stepDriftZones(driftZones, 0, 0, 0, 0, 0, false, false, false, alive, sprint.activeCourseId !== null, dt);
      }

      const contractEvt = stepContract(
        contracts,
        {
          driving,
          alive,
          speedMps: vehicle ? vehicle.car.speed : 0,
          driftBankedPoints: pendingDriftPoints,
          nearMisses: frameNearMisses,
          speedTrapHits: frameTrapHits,
          kills: pendingKills,
          jumpMetres: frameJumpMetres,
        },
        dt,
      );
      pendingDriftPoints = 0;
      pendingKills = 0;
      if (contractEvt) {
        const completedTitle = formatContractTitle(contractEvt.title, speedUnit);
        awardCash(contractEvt.reward);
        deps.onCareerAward?.(CAREER_REP.awards.contractComplete, 'Street Contract', { contracts: 1 });
        deps.audio.play('score-bank', ACTIVITY_AUDIO.finishVolume);
        deps.hud.toast(`CONTRACT COMPLETE  ·  ${completedTitle}  ·  +$${contractEvt.reward}`, 'best');
        deps.onFeat?.(`Contract · ${contractEvt.title}`);
      }
      const cHud = formatContractHud(contracts);
      const nextContractKey = `${speedUnit}|${cHud.coolingDown ? 1 : 0}|${cHud.title}|${cHud.progressText}|${cHud.ratio.toFixed(2)}`;
      if (nextContractKey !== lastContractKey) {
        lastContractKey = nextContractKey;
        contractCard.classList.toggle('cooling', cHud.coolingDown);
        contractTitle.set(cHud.coolingDown ? 'Next contract incoming…' : formatContractTitle(cHud.title, speedUnit));
        contractProg.textContent = cHud.coolingDown ? '' : cHud.progressText;
        contractReward.textContent = cHud.coolingDown ? '' : `+$${cHud.reward}`;
        contractFill.style.transform = `scaleX(${cHud.coolingDown ? 0 : cHud.ratio.toFixed(3)})`;
      }

      const cur = currentSprintGate(sprint);
      const next = nextSprintGate(sprint);
      const isFinal = cur !== null && sprint.gateIndex === sprint.gates.length - 1;
      sprintVisuals.update(cur, next, isFinal, elapsedSeconds);
      sprintGhost.step(sprint.activeCourseId, sprint.elapsed, vehicle, driving, elapsedSeconds, dt);
      trapVisuals.update(speedTraps.cooldowns, elapsedSeconds, dt);
      driftVisuals.update(driftZones.activeIndex, driftZones.exitSide, driftZones.cooldowns, elapsedSeconds);
    },
    objectiveBanner(focusX, focusZ, yaw, driving) {
      const progress = sprintProgress(sprint, focusX, focusZ, yaw, driving);
      if (progress) return { kind: 'race', progress };
      if (driftZones.activeIndex !== null) {
        const zone = driftZones.zones[driftZones.activeIndex];
        const exitGate = activeDriftExitGate(driftZones);
        if (zone && exitGate) {
          const dist = Math.round(Math.hypot(exitGate.x - focusX, exitGate.z - focusZ));
          return {
            kind: 'drift',
            text: `DRIFT ZONE · ${formatDriftZoneProgress(zone, driftZones.score)} · ${dist}m · ${zone.name}`,
          };
        }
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
    bestSpeedKmh() {
      return bestSpeedTrapKmh(speedTraps);
    },
    bestDriftZoneScore() {
      return bestDriftZoneScore(driftZones);
    },
    medalRecords() {
      return medals;
    },
    medalSummary() {
      return countMedals(medals);
    },
    recordDriftPoints(points) {
      if (Number.isFinite(points) && points > 0) pendingDriftPoints += points;
    },
    recordKill() {
      pendingKills += 1;
    },
    collectMarkers(heroVeh, isDriving, remotes, focusX, focusZ, extraDots, tagViews) {
      tagViews.length = 0;
      extraDots.length = 0;
      if (!isDriving && heroVeh && heroVeh.hp > 0) extraDots.push({ x: heroVeh.car.x, z: heroVeh.car.z, kind: 'car', flash: false });
      const maxChestSq = ACTIVITY_MARKERS.chestMapRangeMetres ** 2;
      const maxSupplyChestSq = SUPPLY_DROP.landedMapRangeMetres ** 2;
      for (const chest of deps.sim.loot.chests) {
        if (chest.opened) continue;
        const limitSq = chest.fromSupplyDrop ? maxSupplyChestSq : isDriving ? 0 : maxChestSq;
        if (limitSq <= 0) continue;
        const dx = chest.x - focusX;
        const dz = chest.z - focusZ;
        if (dx * dx + dz * dz <= limitSq) {
          extraDots.push({
            x: chest.x,
            z: chest.z,
            kind: chest.fromSupplyDrop ? 'drop' : 'chest',
            flash: Boolean(chest.fromSupplyDrop) || chest.special,
          });
        }
      }
      if (isDriving) {
        const maxRampSq = ACTIVITY_MARKERS.rampMapRangeMetres ** 2;
        for (const ramp of deps.sim.world.malibu.ramps) {
          const dx = ramp.x - focusX;
          const dz = ramp.z - focusZ;
          if (dx * dx + dz * dz <= maxRampSq) extraDots.push({ x: ramp.x, z: ramp.z, kind: 'ramp', flash: false });
        }
      }
      const activeDrop = findActiveSupplyDropTarget(deps.sim.supplyDrops, deps.sim.loot.chests, focusX, focusZ);
      const farDrop = farDropDot(activeDrop, focusX, focusZ);
      if (farDrop) extraDots.push(farDrop);
      const gate = currentSprintGate(sprint);
      if (gate) extraDots.push({ x: gate.x, z: gate.z, kind: 'checkpoint', flash: true });

      const maxRadarSq = ACTIVITY_MARKERS.radarMapRangeMetres ** 2;
      for (let i = 0; i < speedTraps.traps.length; i++) {
        const trap = speedTraps.traps[i];
        if (!trap) continue;
        const dx = trap.x - focusX;
        const dz = trap.z - focusZ;
        if (dx * dx + dz * dz <= maxRadarSq) {
          extraDots.push({ x: trap.x, z: trap.z, kind: 'radar', flash: (speedTraps.cooldowns[i] ?? 0) <= 0 });
        }
      }

      const maxDriftSq = ACTIVITY_MARKERS.driftMapRangeMetres ** 2;
      const activeDriftExit = activeDriftExitGate(driftZones);
      if (activeDriftExit) {
        extraDots.push({ x: activeDriftExit.x, z: activeDriftExit.z, kind: 'drift', flash: true, pinToRim: true });
      } else {
        for (let i = 0; i < driftZones.zones.length; i++) {
          const z = driftZones.zones[i];
          if (!z) continue;
          const armed = (driftZones.cooldowns[i] ?? 0) <= 0;
          for (const g of [z.gateA, z.gateB]) {
            const dx = g.x - focusX;
            const dz = g.z - focusZ;
            if (dx * dx + dz * dz <= maxDriftSq) extraDots.push({ x: g.x, z: g.z, kind: 'drift', flash: armed });
          }
        }
      }

      const bBot = deps.sim.bounty.targetBotId !== null
        ? deps.sim.bots.find((b) => b.id === deps.sim.bounty.targetBotId && b.player.alive)
        : null;
      const bDist = bBot ? Math.hypot(bBot.player.x - focusX, bBot.player.z - focusZ) : Number.POSITIVE_INFINITY;
      if (bBot) {
        extraDots.push({ x: bBot.player.x, z: bBot.player.z, kind: 'bounty', flash: true });
        if (bDist <= ACTIVITY_MARKERS.bountyTagMaxMetres) {
          const role = BOT_ARCHETYPES[bBot.tactics.archetype].label.toUpperCase();
          tagViews.push({
            id: `bounty-${bBot.id}`,
            name: `BOUNTY · ${bBot.name} [${role}] · $${deps.sim.bounty.reward}`,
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
        const rankPart = remote.loadout ? ` · R${remote.loadout.careerRank}` : '';
        const killsPart = remote.kills > 0 ? ` · ${remote.kills}K` : '';
        tagViews.push({
          id: String(remote.id),
          name: `${remote.name}${rankPart}${killsPart}`,
          x: remote.player.x,
          y: remote.player.y - (remote.driving ? ACTIVITY_MARKERS.remoteTagLiftDriving : ACTIVITY_MARKERS.remoteTagLiftFoot),
          z: remote.player.z,
          wanted,
        });
      }

      if (gate) {
        return { kind: 'sprint', label: `GATE ${sprint.gateIndex + 1}/${sprint.gates.length}`, x: gate.x, y: gate.y, z: gate.z };
      }
      if (activeDriftExit) {
        return { kind: 'drift', label: 'DRIFT EXIT', x: activeDriftExit.x, y: activeDriftExit.y, z: activeDriftExit.z };
      }
      const dropTag = supplyDropWaypoint(activeDrop, focusX, focusZ);
      if (dropTag) return dropTag;
      if (bBot && bDist > ACTIVITY_MARKERS.bountyTagMaxMetres && bDist <= ACTIVITY_MARKERS.tagWithinMetres) {
        return { kind: 'bounty', label: 'BOUNTY', x: bBot.player.x, y: bBot.player.y, z: bBot.player.z };
      }
      return null;
    },
  };
}
