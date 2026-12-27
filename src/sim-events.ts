import * as THREE from 'three';
import { BOT_ARCHETYPES } from '../sim/bot-tactics.ts';
import { BOUNTY_RULES } from '../sim/bounties.ts';
import { CAREER_REP, driftBankRep, type CareerStats } from '../sim/career-rep.ts';
import type { SimEvent } from '../sim/combat.ts';
import { SIM_RULES, type CoastlineSim } from '../sim/game.ts';
import { activeWeapon } from '../sim/inventory.ts';
import { VEHICLE_SIM } from '../sim/vehicles.ts';
import type { ThrowableKind } from '../sim/throwables.ts';
import type { Vec3 } from '../sim/vec.ts';
import { WEAPONS, type WeaponId } from '../sim/weapons.ts';
import { WORLD_PHYS } from '../sim/world.ts';
import { copWitnesses, reportCrime, type Crime } from '../sim/world/police.ts';
import type { PursuitDispatchTone } from '../sim/world/pursuit-tactics.ts';
import { MIX, type GameAudio } from './audio/audio.ts';
import { lowAmmoCue, type CombatSfx } from './audio/combat-sfx.ts';
import type { ReloadAudio } from './audio/reload-audio.ts';
import { computeBulletWhiz, computeStereoPan, type ListenerAxes } from './audio/spatial-audio.ts';
import { POLICE_RADIOS, type ShotSound } from './audio/sounds.ts';
import type { HybridCamera } from './camera/hybrid-camera.ts';
import type { CharacterRigPool } from './character/character-view.ts';
import { classifyBulletImpact, waterSurfaceHit } from './fx/ballistic-fx.ts';
import type { ThrowableFx } from './fx/throwable-fx.ts';
import { wreckShake, type VehicleWreckFx } from './fx/vehicle-wreck-fx.ts';
import type { WorldFx } from './fx/world-fx.ts';
import type { CombatIndicators } from './hud/combat-indicators.ts';
import type { IncomingDamageInput, PlayerKillInput } from './death-recap-session.ts';
import { formatEnrichedKillFeedLine } from './death-recap-logic.ts';
import type { DamageNumbers, DamageTier } from './hud/damage-numbers.ts';
import type { OnFootHud } from './hud/onfoot-hud.ts';
import type { RainlineHud } from './hud/rainline-hud.ts';
import type { Controls } from './input.ts';
import type { MultiplayerPvp, RemoteShotHit } from './multiplayer-pvp.ts';
import type { RemoteActorView } from './net-session.ts';
import type { GarageSession } from './open-world/garage-session.ts';
import { PURSUIT_AUDIO } from './open-world/pursuit-audio.ts';
import type { OpenWorldVenue } from './world/open-world/venue.ts';
import type { TownActivity } from './world/open-world/town-activity.ts';
import type { ConvoyShotResult } from './world-events-session.ts';

export interface SimEventSink {
  readonly sim: CoastlineSim;
  readonly fx: WorldFx;
  readonly wrecks: VehicleWreckFx;
  readonly throwableFx?: ThrowableFx;
  readonly rigPool: CharacterRigPool;
  readonly controls: Controls;
  readonly audio: GameAudio;
  readonly combatSfx: CombatSfx;
  readonly reloadAudio?: ReloadAudio;
  readonly hud: RainlineHud;
  readonly onFootHud: OnFootHud;
  readonly damageNumbers: DamageNumbers;
  readonly combatIndicators?: CombatIndicators;
  readonly garageSession: GarageSession;
  readonly cameraRig: HybridCamera;
  readonly activity: TownActivity;
  readonly pvp?: MultiplayerPvp;
  getRemotes?: () => readonly RemoteActorView[];
  getListenerAxes?: () => ListenerAxes;
  onAdrenalineDuck?(strength: number): void;
  readonly breakFacadeGlass: OpenWorldVenue['breakFacadeGlass'];
  readonly shatterInteriorGlass?: OpenWorldVenue['shatterInteriorGlass'];
  playVaried(group: string, pool: readonly ShotSound[], cooldown: number, baseVolume: number): boolean;
  onClearBuild(): void;
  onVehicleReset?(): void;
  onVehicleShot?(vehicleId: number, x: number, z: number, damage: number, destroyed: boolean): void;
  onStreak?(streak: number): void;
  onKillConfirm?(victimName: string, weapon: string, distanceMetres?: number): void;
  onDriftBanked?(points: number): void;
  onFeat?(text: string): void;
  onPoliceDispatch?(line: string, tone: PursuitDispatchTone): void;
  onCareerAward?(repDelta: number, reason: string, statsDelta?: Partial<CareerStats>): void;
  onIncomingDamage?(sample: IncomingDamageInput): void;
  onPlayerKilled?(info: PlayerKillInput): void;
  onShotConvoy?(origin: Vec3, dir: Vec3, maxDist: number, damage: number): ConvoyShotResult | null;
  onShotCitizenVehicle?(origin: Vec3, dir: Vec3, maxDist: number, damage: number): (ConvoyShotResult & { readonly distance?: number; readonly parked?: boolean }) | null;
  onShotCitizenWalker?(origin: Vec3, dir: Vec3, maxDist: number, damage: number, weapon?: WeaponId): {
    readonly relayed?: boolean;
    readonly citizenId: number;
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly distance: number;
    readonly damage: number;
    readonly headshot: boolean;
    readonly killed: boolean;
  } | null;
  onGunfire?(x: number, z: number): void;
  onHorn?(vehicleId: number): void;
  onThrowableConvoy?(ownerId: number, throwable: ThrowableKind, x: number, y: number, z: number, radius: number): void;
}

const muzzlePos = new THREE.Vector3();

const SHOT_KICK = {
  shotgun: { gun: 0.14, fov: 2.4, crosshair: 18 },
  sniper: { gun: 0.16, fov: 3.2, crosshair: 7.5 },
  smg: { gun: 0.055, fov: 0.52, crosshair: 6 },
  ar: { gun: 0.09, fov: 0.85, crosshair: 8 },
} as const;

const SIM_EVENT_TUNE = {
  copWreckLift: 0.5,
  ticketFailVolume: 0.45,
  trafficWreckLift: 0.5,
  featMinDriftPoints: 4000,
  killFeedMinDistMetres: 15,
  longshotMinMetres: 45,
  recallHornVolume: 0.36,
  resetClickVolume: 0.42,
  driftFailVolume: 0.62,
  driftFailToastMinPoints: 100,
  bestDriftMinPoints: 500,
  botMuzzleFlashRange: 65,
  vehicleShotShakeMin: 0.08,
  vehicleShotShakePerDamage: 0.0045,
  vehicleShotShakeMax: 0.32,
  criticalHpDuckThreshold: 25,
  shieldBreakDuckStrength: 0.82,
  criticalHpDuckStrength: 0.62,
  killFovKick: 1.5,
  spikeHitVolume: 0.65,
  spikeHitShake: 0.32,
  manualClickVolume: 0.32,
  perfectShiftVolume: 0.36,
  perfectShiftRate: 1.32,
  downshiftClickRate: 0.84,
  upshiftClickRate: 1.12,
  overrevClickRate: 0.62,
  launchControlVolume: 0.48,
  launchControlRate: 1.18,
  launchControlShake: 0.18,
  botThrowCueMaxDist: 42,
  botThrowCueSpeed: 6,
} as const;

const COMPASS_8 = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;

export function compassBearing(dx: number, dz: number): string {
  const angle = Math.atan2(dx, -dz);
  const idx = ((Math.round(angle / (Math.PI / 4)) % COMPASS_8.length) + COMPASS_8.length) % COMPASS_8.length;
  return COMPASS_8[idx] ?? 'N';
}

export function formatSupplyDropToast(
  stage: 'launched' | 'landed',
  fromX: number,
  fromZ: number,
  dropX: number,
  dropZ: number,
): string {
  const dx = dropX - fromX;
  const dz = dropZ - fromZ;
  const dist = Math.round(Math.hypot(dx, dz));
  const dir = dist > 0 ? ` ${compassBearing(dx, dz)}` : '';
  return stage === 'launched'
    ? `Supply Drop incoming  ·  ${dist}m${dir}`
    : `Supply Drop landed  ·  ${dist}m${dir}  ·  $${SIM_RULES.supplyChestReward}`;
}

export function formatDriftBankedToast(points: number, reward: number, best: boolean): string {
  const bestPart = best && points >= SIM_EVENT_TUNE.bestDriftMinPoints ? '  ·  NEW BEST' : '';
  const rewardPart = reward > 0 ? `  ·  +$${reward.toLocaleString('en-US')}` : '';
  return `+${points.toLocaleString('en-US')}${bestPart}${rewardPart}`;
}

export function formatDriftFailedToast(lost: number): string | null {
  return lost >= SIM_EVENT_TUNE.driftFailToastMinPoints
    ? `Drift lost  ·  -${lost.toLocaleString('en-US')} PTS`
    : null;
}

function listenerAxes(s: SimEventSink, yaw: number): ListenerAxes {
  return s.getListenerAxes ? s.getListenerAxes() : { rightX: -Math.cos(yaw), rightZ: Math.sin(yaw) };
}

function bigBlast(s: SimEventSink, x: number, y: number, z: number, lingering: boolean): void {
  const listener = s.sim.primaryHuman().player;
  const dist = Math.hypot(x - listener.x, y - listener.y, z - listener.z);
  const axes = listenerAxes(s, listener.yaw);
  const pan = computeStereoPan(x, z, listener.x, listener.z, axes.rightX, axes.rightZ);
  const groundY = s.sim.world.groundAt(x, z);
  s.wrecks.blast(x, y, z, groundY, lingering);
  s.fx.spawnScorch?.(x, groundY, z);
  s.combatSfx.playExplosion(dist, pan);
  s.cameraRig.shake(wreckShake(dist));
}

function applyWantedFeedback(s: SimEventSink, level: number): void {
  s.audio?.play('wanted-up', PURSUIT_AUDIO.wantedVolume);
  s.playVaried?.('police-radio', POLICE_RADIOS, PURSUIT_AUDIO.radioCooldownSeconds, PURSUIT_AUDIO.radioVolume);
  s.cameraRig?.shakeCar(0.25);
  s.garageSession?.flash(
    level === 1 && s.sim.primaryHuman().player.mode.kind === 'driving' ? 'PULL OVER  ★' : `WANTED  ${'★'.repeat(level)}`,
    'wanted',
  );
}

function reportCitizenCrime(s: SimEventSink, crime: Crime, witnessed: boolean): void {
  if (s.sim.mode !== 'freeroam' || !s.sim.police) return;
  const result = reportCrime(s.sim.police, crime, witnessed);
  if (result?.kind === 'wanted') applyWantedFeedback(s, result.level);
}

export function dispatchSimEvents(events: readonly SimEvent[], s: SimEventSink): void {
  const pendingRemoteHits = new Map<string, { readonly evt: Extract<SimEvent, { kind: 'shot' }>; hit: RemoteShotHit }>();
  const headshotKillVictims = new Set<number>();
  for (const evt of events) {
    if (evt.kind === 'shot' || evt.kind === 'weapon-fired') {
      let ox = evt.ox;
      let oy = evt.oy;
      let oz = evt.oz;
      const listener = s.sim.primaryHuman().player;
      if (evt.actorId === 1) {
        const rig = s.rigPool.getOrCreate(1);
        rig.muzzleWorld(muzzlePos);
        if (muzzlePos.lengthSq() > 0.1) {
          ox = muzzlePos.x;
          oy = muzzlePos.y;
          oz = muzzlePos.z;
          if (evt.kind === 'weapon-fired') {
            s.fx.spawnMuzzleFlash(ox, oy, oz, evt.weapon);
            const fxDir = Math.sin(listener.yaw);
            const fzDir = Math.cos(listener.yaw);
            const groundY = s.sim.world.groundAt(ox - fzDir * 0.6, oz + fxDir * 0.6);
            s.fx.spawnShellCasing?.(ox, oy, oz, fxDir, fzDir, groundY, evt.weapon, (bx, bz) => {
              s.combatSfx.playShellClink?.(s.sim.world.surfaceAt(bx, bz));
            });
          }
        }
        if (evt.kind === 'weapon-fired') {
          const kick = SHOT_KICK[evt.weapon];
          rig.kickGun(kick.gun);
          s.cameraRig.kickFov(kick.fov);
          s.onFootHud.kickCrosshair(kick.crosshair);
        }
      }
      if (evt.kind === 'weapon-fired') {
        const shotDist = evt.actorId === 1 ? 0 : Math.hypot(ox - listener.x, oz - listener.z);
        if (evt.actorId !== 1 && shotDist <= SIM_EVENT_TUNE.botMuzzleFlashRange) {
          s.fx.spawnMuzzleFlash(ox, oy, oz, evt.weapon);
        }
        const cue = evt.actorId === 1 && evt.magRemaining !== undefined && evt.magCapacity !== undefined
          ? lowAmmoCue(evt.magRemaining, evt.magCapacity)
          : { intensity: 0, empty: false };
        const axes = evt.actorId === 1 ? null : listenerAxes(s, listener.yaw);
        const pan = axes ? computeStereoPan(ox, oz, listener.x, listener.z, axes.rightX, axes.rightZ) : 0;
        s.combatSfx.playShot(evt.weapon, shotDist, cue.intensity, cue.empty, pan);
        if (evt.actorId === 1) s.onGunfire?.(ox, oz);
        continue;
      }
      let trafficHit: ReturnType<TownActivity['shootTraffic']> = null;
      const def = WEAPONS[evt.weapon];
      const remotes = s.getRemotes?.() ?? [];
      const wSlot = activeWeapon(s.sim.primaryHuman().inv);
      const remoteHit = evt.actorId === 1 && evt.impact === 'remote'
        ? (s.pvp?.findShotRemoteHit(evt, wSlot?.rarity ?? 'rare', remotes) ?? null)
        : null;
      const dx = evt.tx - evt.ox;
      const dy = evt.ty - evt.oy;
      const dz = evt.tz - evt.oz;
      let convoyHit: ConvoyShotResult | null = null;
      let citizenVehicleHit: (ConvoyShotResult & { readonly distance?: number; readonly parked?: boolean }) | null = null;
      let walkerHit: {
        readonly relayed?: boolean;
        readonly citizenId: number;
        readonly x: number;
        readonly y: number;
        readonly z: number;
        readonly distance: number;
        readonly damage: number;
        readonly headshot: boolean;
        readonly killed: boolean;
      } | null = null;
      if (evt.actorId === 1) {
        const dist = Math.hypot(dx, dy, dz) || 1;
        const trafficLimit = Math.min(evt.vehicleLimit ?? dist, remoteHit?.t ?? def.range, def.range);
        const shotLimit = Math.min(trafficLimit, dist);
        const shotOrigin = { x: evt.ox, y: evt.oy, z: evt.oz };
        const shotDir = { x: dx / dist, y: dy / dist, z: dz / dist };
        convoyHit = s.onShotConvoy?.(shotOrigin, shotDir, shotLimit, def.damage) ?? null;
        if (!convoyHit) {
          walkerHit = s.onShotCitizenWalker?.(shotOrigin, shotDir, shotLimit, def.damage, evt.weapon) ?? null;
          if (!walkerHit) {
            citizenVehicleHit = s.onShotCitizenVehicle?.(shotOrigin, shotDir, shotLimit, def.damage) ?? null;
          }
        }
        if (!convoyHit && !walkerHit && !citizenVehicleHit) {
          trafficHit = s.activity.shootTraffic(shotOrigin, shotDir, trafficLimit, def.damage, dist);
        }
      }
      if (walkerHit && walkerHit.damage > 0) {
        const { citizenId, x, y, z, damage, headshot, killed } = walkerHit;
        const tier: DamageTier = killed ? (headshot ? 'headKill' : 'kill') : headshot ? 'head' : 'body';
        s.fx.spawnTracer(ox, oy, oz, x, y, z, headshot, evt.weapon);
        if (s.fx.spawnSurfaceImpact) s.fx.spawnSurfaceImpact(x, y, z, dx, dy, dz, 'flesh', headshot || killed, s.sim.world.groundAt(x, z), false);
        else s.fx.spawnImpactSparks(x, y, z, headshot ? 9 : 6, 0xff6b5b);
        s.damageNumbers.spawn(`citizen-${citizenId}`, x, y, z, damage, tier);
        s.onFootHud.flashHit(killed ? 'kill' : headshot ? 'head' : 'body');
        s.combatSfx.playHit(headshot, killed);
        s.onGunfire?.(x, z);
        reportCitizenCrime(s, killed ? 'hit-cop' : 'hit-traffic', true);
        if (!walkerHit.relayed) s.pvp?.relayLocalEvent(evt, x, y, z, 'a', headshot);
      } else if (convoyHit || citizenVehicleHit) {
        const hit = convoyHit ?? citizenVehicleHit;
        if (hit) {
          const { x, y, z, destroyed, damage } = hit;
          s.fx.spawnTracer(ox, oy, oz, x, y, z, false, evt.weapon);
          if (s.fx.spawnSurfaceImpact) s.fx.spawnSurfaceImpact(x, y, z, dx, dy, dz, 'metal', destroyed, s.sim.world.groundAt(x, z), false);
          else s.fx.spawnImpactSparks(x, y, z, destroyed ? 18 : 8, 0xffa53b);
          s.damageNumbers.spawn(citizenVehicleHit ? 'citizen-vehicle' : 'world-convoy', x, y, z, damage, 'vehicle');
          s.onFootHud.flashHit(destroyed ? 'kill' : 'body');
          s.combatSfx.playVehicleHit();
          if (destroyed) bigBlast(s, x, y + SIM_EVENT_TUNE.trafficWreckLift, z, true);
          if (citizenVehicleHit) {
            s.onGunfire?.(x, z);
            const witnessed = !citizenVehicleHit.parked || destroyed || (Boolean(s.sim.police) && copWitnesses(s.sim.police, x, z));
            reportCitizenCrime(s, destroyed ? 'chase' : 'hit-traffic', witnessed);
          }
          s.pvp?.relayLocalEvent(evt, x, y, z, 'v');
        }
      } else if (trafficHit?.pedestrian) {
        const { index, x, y, z } = trafficHit;
        s.fx.spawnTracer(ox, oy, oz, x, y, z, false, evt.weapon);
        if (s.fx.spawnSurfaceImpact) s.fx.spawnSurfaceImpact(x, y, z, dx, dy, dz, 'flesh', false, s.sim.world.groundAt(x, z), false);
        else s.fx.spawnImpactSparks(x, y, z, 6, 0xff6b5b);
        const killed = index < 0;
        s.damageNumbers.spawn(`ped-${index}`, x, y, z, def.damage, killed ? 'kill' : 'body');
        s.onFootHud.flashHit(killed ? 'kill' : 'body');
        s.combatSfx.playHit(false, killed);
        s.onGunfire?.(x, z);
        reportCitizenCrime(s, killed ? 'hit-cop' : 'hit-traffic', true);
        s.pvp?.relayLocalEvent(evt, x, y, z, 'a', false);
      } else if (trafficHit) {
        const { index, x, y, z, destroyed } = trafficHit;
        s.fx.spawnTracer(ox, oy, oz, x, y, z, evt.headshot, evt.weapon);
        if (s.fx.spawnSurfaceImpact) s.fx.spawnSurfaceImpact(x, y, z, dx, dy, dz, 'metal', destroyed, s.sim.world.groundAt(x, z), false);
        else s.fx.spawnImpactSparks(x, y, z, destroyed ? 18 : 8, 0xffa53b);
        s.damageNumbers.spawn(`traffic-${index}`, x, y, z, def.damage, 'vehicle', s.activity.trafficCars[index]);
        s.combatSfx.playVehicleHit();
        if (destroyed) bigBlast(s, x, y + SIM_EVENT_TUNE.trafficWreckLift, z, true);
        s.pvp?.relayLocalEvent(evt, x, y, z, 'v');
      } else if (remoteHit) {
        s.fx.spawnTracer(ox, oy, oz, remoteHit.x, remoteHit.y, remoteHit.z, remoteHit.headshot, evt.weapon);
        if (remoteHit.remote.owaId) {
          const prev = pendingRemoteHits.get(remoteHit.remote.owaId);
          if (prev) {
            prev.hit = {
              ...prev.hit,
              damage: prev.hit.damage + remoteHit.damage,
              headshot: prev.hit.headshot || remoteHit.headshot,
            };
          } else {
            pendingRemoteHits.set(remoteHit.remote.owaId, { evt, hit: remoteHit });
          }
        }
        s.pvp?.relayLocalEvent(evt, remoteHit.x, remoteHit.y, remoteHit.z, remoteHit.driving ? 'v' : 'a', remoteHit.headshot);
      } else {
        const glass = evt.impact === 'world' && !evt.hitStorefront ? s.breakFacadeGlass(evt) : null;
        const rawWaterHit = !glass && (evt.impact === 'world' || evt.impact === 'range')
          ? waterSurfaceHit(evt.ox, evt.oy, evt.oz, evt.tx, evt.ty, evt.tz, WORLD_PHYS.seaLevel)
          : null;
        const waterHit = rawWaterHit && (s.sim.world.isDeepWater(rawWaterHit.x, rawWaterHit.z) || s.sim.world.surfaceAt(rawWaterHit.x, rawWaterHit.z) === 'water')
          ? rawWaterHit
          : null;
        const endX = glass?.x ?? waterHit?.x ?? evt.tx;
        const endY = glass?.y ?? waterHit?.y ?? evt.ty;
        const endZ = glass?.z ?? waterHit?.z ?? evt.tz;
        s.fx.spawnTracer(ox, oy, oz, endX, endY, endZ, evt.headshot, evt.weapon);
        const axes = listenerAxes(s, listener.yaw);
        if (evt.actorId !== 1 && evt.hitActorId !== 1 && listener.alive) {
          const whiz = computeBulletWhiz(
            ox, oy, oz, endX, endY, endZ,
            listener.x, listener.y, listener.z, axes.rightX, axes.rightZ, evt.weapon,
          );
          if (whiz) s.combatSfx.playBulletWhiz?.(whiz.proximity, whiz.pan, whiz.supersonic);
        }
        if (waterHit) {
          if (s.fx.spawnSurfaceImpact) s.fx.spawnSurfaceImpact(waterHit.x, waterHit.y, waterHit.z, dx, dy, dz, 'water', evt.weapon === 'sniper', WORLD_PHYS.seaLevel);
          else s.fx.spawnImpactSparks(waterHit.x, waterHit.y, waterHit.z, 7, 0xe0f2fe);
          const pan = computeStereoPan(waterHit.x, waterHit.z, listener.x, listener.z, axes.rightX, axes.rightZ);
          s.combatSfx.playBulletImpact?.('water', Math.hypot(waterHit.x - listener.x, waterHit.z - listener.z), pan);
          s.pvp?.relayLocalEvent(evt, waterHit.x, waterHit.y, waterHit.z, 'w');
        } else {
          if (evt.impact === 'actor' && evt.actorId !== 1) {
            if (s.fx.spawnSurfaceImpact) s.fx.spawnSurfaceImpact(evt.tx, evt.ty, evt.tz, dx, dy, dz, 'flesh', evt.headshot, s.sim.world.groundAt(evt.tx, evt.tz));
            else s.fx.spawnImpactSparks(evt.tx, evt.ty, evt.tz, 5, 0xff6b5b);
          } else if (!glass && !evt.hitStorefront && (evt.impact === 'world' || (evt.impact === 'vehicle' && evt.actorId !== 1))) {
            const groundY = s.sim.world.groundAt(evt.tx, evt.tz);
            const surface = classifyBulletImpact({
              impact: evt.impact,
              surface: s.sim.world.surfaceAt(evt.tx, evt.tz),
              deepWater: s.sim.world.isDeepWater(evt.tx, evt.tz),
              heightAboveGround: evt.ty - groundY,
            });
            const floorY = surface === 'water' ? Math.max(groundY, WORLD_PHYS.seaLevel) : groundY;
            if (s.fx.spawnSurfaceImpact) s.fx.spawnSurfaceImpact(evt.tx, evt.ty, evt.tz, dx, dy, dz, surface, evt.weapon === 'sniper', floorY, evt.impact === 'world');
            else s.fx.spawnImpactSparks(evt.tx, evt.ty, evt.tz, 7, 0xffcf5c);
            const pan = computeStereoPan(evt.tx, evt.tz, listener.x, listener.z, axes.rightX, axes.rightZ);
            s.combatSfx.playBulletImpact?.(surface, Math.hypot(evt.tx - listener.x, evt.tz - listener.z), pan);
          }
          if (glass) s.pvp?.relayLocalEvent(evt, glass.x, glass.y, glass.z, 'w');
          else s.pvp?.relayLocalEvent(evt);
        }
      }
    } else if (evt.kind === 'hit' && evt.shooterId === 1) {
      if (evt.kill && evt.headshot) headshotKillVictims.add(evt.targetId);
      const tier: DamageTier = evt.kill
        ? (evt.headshot ? 'headKill' : 'kill')
        : evt.headshot
          ? 'head'
          : evt.shieldBroken
            ? 'shieldBreak'
            : evt.shieldHit
              ? 'shield'
              : 'body';
      const shooter = s.sim.primaryHuman().player;
      const hitSurface = evt.shieldHit || evt.shieldBroken ? 'shield' : 'flesh';
      if (s.fx.spawnSurfaceImpact) {
        s.fx.spawnSurfaceImpact(evt.x, evt.y, evt.z, evt.x - shooter.x, evt.y - (shooter.y + 1.4), evt.z - shooter.z, hitSurface, evt.shieldBroken || evt.headshot, s.sim.world.groundAt(evt.x, evt.z));
      } else {
        s.fx.spawnImpactSparks(evt.x, evt.y, evt.z, evt.shieldBroken ? 10 : 5, hitSurface === 'shield' ? 0x38bdf8 : 0xff6b5b);
      }
      const target = s.sim.humans.get(evt.targetId)?.player ?? s.sim.bots.find((b) => b.id === evt.targetId)?.player;
      s.damageNumbers.spawn(`actor-${evt.targetId}`, evt.x, evt.y, evt.z, evt.damage, tier, target);
      s.onFootHud.flashHit(evt.kill ? 'kill' : evt.headshot ? 'head' : evt.shieldBroken ? 'shieldBreak' : evt.shieldHit ? 'shield' : 'body');
      if (!evt.kill) s.combatSfx.playHit(evt.headshot, false);
      if (evt.shieldHit || evt.shieldBroken) {
        if (s.reloadAudio) s.reloadAudio.playShieldHit(evt.shieldBroken);
        else if (evt.shieldBroken) s.combatSfx.playShieldBreak();
      }
    } else if (evt.kind === 'vehicle-hit') {
      if (evt.vehicleId > 0) s.onVehicleShot?.(evt.vehicleId, evt.x, evt.z, evt.damage, evt.destroyed);
      if (evt.shooterId === 1) {
        const shooter = s.sim.primaryHuman().player;
        s.damageNumbers.spawn(`veh-${evt.vehicleId}-${evt.copId ?? 0}`, evt.x, evt.y, evt.z, evt.damage, 'vehicle');
        if (s.fx.spawnSurfaceImpact) {
          s.fx.spawnSurfaceImpact(evt.x, evt.y, evt.z, evt.x - shooter.x, evt.y - (shooter.y + 1.4), evt.z - shooter.z, 'metal', evt.destroyed, s.sim.world.groundAt(evt.x, evt.z), false);
        } else {
          s.fx.spawnImpactSparks(evt.x, evt.y, evt.z, evt.destroyed ? 18 : 9, 0xffb347);
        }
        s.onFootHud.flashHit(evt.destroyed ? 'kill' : 'body');
        s.combatSfx.playVehicleHit();
      } else {
        const listener = s.sim.primaryHuman().player;
        if (listener.mode.kind === 'driving' && listener.mode.vehicleId === evt.vehicleId) {
          const jolt = Math.min(
            SIM_EVENT_TUNE.vehicleShotShakeMax,
            Math.max(SIM_EVENT_TUNE.vehicleShotShakeMin, evt.damage * SIM_EVENT_TUNE.vehicleShotShakePerDamage),
          );
          s.cameraRig.shakeCar(jolt);
          s.combatSfx.playVehicleHit();
        }
      }
    } else if (evt.kind === 'build-hit') {
      if (s.fx.spawnSurfaceImpact) s.fx.spawnSurfaceImpact(evt.x, evt.y, evt.z, 0, -0.3, 0, 'wood', evt.broken, s.sim.world.groundAt(evt.x, evt.z), false);
      else s.fx.spawnImpactSparks(evt.x, evt.y, evt.z, evt.broken ? 14 : 6, 0xd9a05b);
      if (evt.shooterId === 1) {
        s.damageNumbers.spawn(`build-${evt.pieceId}`, evt.x, evt.y, evt.z, evt.damage, 'vehicle');
        s.onFootHud.flashHit(evt.broken ? 'kill' : 'body');
        s.combatSfx.playHammer(true);
      } else {
        const listener = s.sim.primaryHuman().player;
        const axes = listenerAxes(s, listener.yaw);
        const pan = computeStereoPan(evt.x, evt.z, listener.x, listener.z, axes.rightX, axes.rightZ);
        s.combatSfx.playBulletImpact?.('wood', Math.hypot(evt.x - listener.x, evt.z - listener.z), pan);
      }
    } else if (evt.kind === 'cash' && evt.actorId === 1) {
      const balance = s.garageSession.adjustCash(evt.delta);
      s.sim.primaryHuman().cash = balance;
      if (evt.delta > 0) {
        s.onCareerAward?.(0, 'Cash', { cashEarned: evt.delta });
        s.hud.toast(`+$${evt.delta.toLocaleString('en-US')}  ·  ${evt.reason}`, 'best');
      }
    } else if (evt.kind === 'vehicle-recall' && evt.actorId === 1) {
      if (evt.delivered) s.audio.play('horn', SIM_EVENT_TUNE.recallHornVolume);
      s.hud.toast(evt.delivered ? 'Coupe delivered to nearest road' : "Coupe can't be recalled from here", evt.delivered ? 'good' : 'bad');
    } else if (evt.kind === 'vehicle-reset' && evt.actorId === 1) {
      const veh = s.sim.vehicles.find((v) => v.id === evt.vehicleId);
      s.onVehicleReset?.();
      if (veh) s.cameraRig.snapCar(veh.car);
      s.audio.play('ui-click', SIM_EVENT_TUNE.resetClickVolume);
      s.hud.toast('Coupe reset to road', 'good');
    } else if (evt.kind === 'vehicle-explode') {
      bigBlast(s, evt.x, evt.y, evt.z, evt.vehicleId <= 0);
      if (evt.driverId === 1) s.hud.toast(`Your coupe exploded · a fresh one respawns in ${VEHICLE_SIM.wreckRespawnSeconds}s`, 'bad');
      else if (evt.vehicleId > 0) s.hud.toast(`Vehicle wrecked · fresh coupe respawns in ${VEHICLE_SIM.wreckRespawnSeconds}s`, 'best');
      s.pvp?.relayLocalEvent(evt);
    } else if (evt.kind === 'interior-prop-explode') {
      bigBlast(s, evt.x, evt.y, evt.z, true);
    } else if (evt.kind === 'interior-prop-hit') {
      const sparkCount = evt.shattered ? 14 : 7;
      const sparkColor = evt.behavior === 'fragile' ? 0x9be7ff : evt.behavior === 'explosive' ? 0xff7b3d : 0xffd275;
      s.fx.spawnImpactSparks(evt.x, evt.y, evt.z, sparkCount, sparkColor);
      if (evt.shooterId === 1) {
        s.onFootHud.flashHit(evt.detonated ? 'kill' : 'body');
        if (evt.behavior === 'explosive') s.combatSfx.playVehicleHit();
        else s.combatSfx.playHit(false, false);
      } else {
        const listener = s.sim.primaryHuman().player;
        const axes = listenerAxes(s, listener.yaw);
        const pan = computeStereoPan(evt.x, evt.z, listener.x, listener.z, axes.rightX, axes.rightZ);
        s.combatSfx.playBulletImpact?.(evt.behavior === 'explosive' ? 'metal' : 'wood', Math.hypot(evt.x - listener.x, evt.z - listener.z), pan);
      }
    } else if (evt.kind === 'player-damaged' && evt.targetId === 1) {
      const me = s.sim.primaryHuman().player;
      s.onIncomingDamage?.({
        attackerId: evt.attackerId ?? 0,
        attackerName: evt.attackerName ?? 'Unknown',
        weapon: evt.weapon ?? 'Weapon',
        damage: evt.damage,
        shieldDamage: evt.shieldDamage ?? 0,
        hpDamage: evt.hpDamage ?? evt.damage,
        headshot: Boolean(evt.headshot),
        fromX: evt.fromX,
        fromY: evt.fromY,
        fromZ: evt.fromZ,
      });
      s.onFootHud.flashDamaged(evt.shieldBroken);
      if (evt.fromX !== undefined && evt.fromZ !== undefined) s.combatIndicators?.pushDamage(evt.fromX, evt.fromZ);
      s.cameraRig.flinch?.(evt.fromX, evt.fromZ, me.x, me.z, me.yaw, evt.damage, evt.shieldBroken);
      s.combatSfx.playPlayerHit();
      if (evt.shieldBroken) {
        s.combatSfx.playShieldBreak();
        s.combatSfx.triggerAdrenalineDuck?.(SIM_EVENT_TUNE.shieldBreakDuckStrength);
        s.onAdrenalineDuck?.(SIM_EVENT_TUNE.shieldBreakDuckStrength);
      } else if (me.hp > 0 && me.hp <= SIM_EVENT_TUNE.criticalHpDuckThreshold) {
        s.combatSfx.triggerAdrenalineDuck?.(SIM_EVENT_TUNE.criticalHpDuckStrength);
        s.onAdrenalineDuck?.(SIM_EVENT_TUNE.criticalHpDuckStrength);
      }
    } else if (evt.kind === 'reload' && evt.actorId === 1) {
      if (s.reloadAudio) s.reloadAudio.startReload(evt.weapon, evt.duration);
      else s.combatSfx.playReload(evt.duration);
    } else if (evt.kind === 'reload-cancel' && evt.actorId === 1) {
      s.reloadAudio?.cancelReload();
    } else if (evt.kind === 'reload-shell' && evt.actorId === 1) {
      s.reloadAudio?.playShellInsert();
    } else if (evt.kind === 'active-reload' && evt.actorId === 1) {
      if (evt.perfect) s.reloadAudio?.cancelReload();
      s.reloadAudio?.playActiveReload(evt.perfect);
      s.hud.toast(evt.perfect ? 'PERFECT RELOAD' : 'RELOAD JAMMED', evt.perfect ? 'best' : 'bad');
    } else if (evt.kind === 'dry-fire' && evt.actorId === 1) {
      s.combatSfx.playDryFire();
    } else if (evt.kind === 'kill') {
      const wasHeadshot = Boolean(evt.headshot) || headshotKillVictims.has(evt.victimId);
      const killerBot = evt.killerId > 0 ? s.sim.bots.find((b) => b.id === evt.killerId) : undefined;
      const killerRole = killerBot ? BOT_ARCHETYPES[killerBot.tactics.archetype].label.toUpperCase() : undefined;
      const feedDist = evt.distanceMetres !== undefined && evt.distanceMetres >= SIM_EVENT_TUNE.killFeedMinDistMetres
        ? evt.distanceMetres
        : undefined;
      s.onFootHud.pushFeed(formatEnrichedKillFeedLine(evt.killerName, evt.victimName, evt.weapon, wasHeadshot, feedDist, killerRole));
      if (evt.victimId === 1) {
        s.onClearBuild();
        s.onFootHud.setEliminatedBy({ killerName: evt.killerName, weapon: evt.weapon, distanceMetres: evt.distanceMetres });
        s.onPlayerKilled?.({
          killerId: evt.killerId,
          killerName: evt.killerName,
          weapon: evt.weapon,
          headshot: wasHeadshot,
          distanceMetres: evt.distanceMetres,
          fromX: evt.fromX,
          fromY: evt.fromY,
          fromZ: evt.fromZ,
        });
      }
      if (evt.killerId === 1) {
        s.combatSfx.playHit(true, true);
        s.cameraRig.kickFov(SIM_EVENT_TUNE.killFovKick);
        s.onKillConfirm?.(evt.victimName, evt.weapon, evt.distanceMetres);
        const isLongshot = evt.distanceMetres !== undefined && evt.distanceMetres >= SIM_EVENT_TUNE.longshotMinMetres;
        const killRep = CAREER_REP.awards.kill
          + (wasHeadshot ? CAREER_REP.awards.headshotBonus : 0)
          + (isLongshot ? CAREER_REP.awards.longshotBonus : 0);
        const killReason = wasHeadshot && isLongshot
          ? 'Headshot Longshot'
          : wasHeadshot
            ? 'Headshot Elimination'
            : isLongshot
              ? 'Longshot Elimination'
              : 'Elimination';
        s.onCareerAward?.(killRep, killReason, {
          kills: 1,
          headshots: wasHeadshot ? 1 : 0,
          longestKillMetres: evt.distanceMetres,
        });
        if (isLongshot && evt.distanceMetres !== undefined) {
          s.hud.toast(`LONGSHOT  ·  ${evt.distanceMetres}m  ·  ${evt.victimName}`, 'best');
          s.onFeat?.(`${evt.distanceMetres}m ${evt.weapon} Longshot`);
        }
      }
    } else if (evt.kind === 'streak' && evt.actorId === 1) {
      s.onStreak?.(evt.streak);
    } else if (evt.kind === 'enter-vehicle' && evt.actorId === 1) {
      s.onClearBuild();
      s.reloadAudio?.cancelReload();
      s.combatSfx.playDoor(false);
      s.audio.play('engine-start', MIX.engineStart);
    } else if (evt.kind === 'exit-vehicle' && evt.actorId === 1) {
      s.combatSfx.playDoor(true);
      const me = s.sim.primaryHuman().player;
      s.controls.yaw = me.yaw;
      s.controls.pitch = me.pitch;
      s.controls.freeLookYaw = 0;
      s.controls.freeLookPitch = 0;
    } else if (evt.kind === 'chest-opened') {
      s.combatSfx.playChest();
    } else if (evt.kind === 'pickup' && evt.actorId === 1) {
      s.combatSfx.playPickup();
      s.hud.toast(`Picked up ${evt.label}`, 'good');
    } else if (evt.kind === 'drift-banked' && evt.actorId === 1) {
      s.audio.play('score-bank', 0.7);
      s.hud.driftBanked();
      const reward = s.garageSession.bankDrift(evt.points);
      s.sim.primaryHuman().cash = s.garageSession.cash;
      s.onDriftBanked?.(evt.points);
      s.onCareerAward?.(driftBankRep(evt.points), evt.best ? 'Best Drift Chain' : 'Drift Banked', { driftPoints: evt.points });
      s.hud.toast(formatDriftBankedToast(evt.points, reward, evt.best), 'best');
      if (evt.points >= SIM_EVENT_TUNE.featMinDriftPoints) s.onFeat?.(`Banked ${evt.points.toLocaleString('en-US')} PT Drift`);
    } else if (evt.kind === 'drift-failed' && evt.actorId === 1) {
      const msg = formatDriftFailedToast(evt.lost);
      if (msg) {
        s.audio.play('drift-fail', SIM_EVENT_TUNE.driftFailVolume);
        s.hud.driftFailed();
        s.hud.toast(msg, 'bad');
      }
    } else if (evt.kind === 'wanted') {
      applyWantedFeedback(s, evt.level);
    } else if (evt.kind === 'escaped') {
      const stars = '★'.repeat(Math.max(1, Math.min(5, evt.level)));
      s.combatSfx.playPursuitEscaped(evt.level);
      s.onCareerAward?.(CAREER_REP.awards.escapePerStar * Math.max(1, evt.level), 'Pursuit Escaped', { escapes: 1 });
      s.garageSession.flash(`LOST THEM  ${stars}`, 'clear');
      if (evt.level >= BOUNTY_RULES.featMinEscapeLevel) s.onFeat?.(`Escaped ${stars} Police Pursuit`);
    } else if (evt.kind === 'cop-wrecked') {
      bigBlast(s, evt.x, evt.y + SIM_EVENT_TUNE.copWreckLift, evt.z, true);
      s.onCareerAward?.(CAREER_REP.awards.copTakedown, 'Cruiser Takedown', { copTakedowns: 1 });
    } else if (evt.kind === 'ticket') {
      s.audio.play('drift-fail', SIM_EVENT_TUNE.ticketFailVolume);
      s.garageSession.flash(`TICKET  -$${evt.fine}`, 'ticket');
    } else if (evt.kind === 'busted') {
      s.audio.play('drift-fail', 0.8);
      s.garageSession.flash(`BUSTED  -$${evt.fine}`, 'busted');
    } else if (evt.kind === 'police-dispatch') {
      if (evt.tone !== 'stealth') {
        s.playVaried('police-radio', POLICE_RADIOS, PURSUIT_AUDIO.radioCooldownSeconds, PURSUIT_AUDIO.radioVolume);
      }
      s.onPoliceDispatch?.(evt.line, evt.tone);
    } else if (evt.kind === 'spike-hit') {
      s.audio.play('impact', SIM_EVENT_TUNE.spikeHitVolume);
      s.cameraRig.shakeCar(SIM_EVENT_TUNE.spikeHitShake);
      s.hud.toast(
        evt.count === 1 ? 'SPIKE STRIP  ·  1 TYRE PUNCTURED' : `SPIKE STRIP  ·  ${evt.count} TYRES PUNCTURED`,
        'bad',
      );
    } else if (evt.kind === 'bounty-claimed' && evt.actorId === 1) {
      s.combatSfx.playBountyClaimed();
      s.onCareerAward?.(CAREER_REP.awards.bounty, 'Bounty Claimed', { bounties: 1 });
      s.onFeat?.(`Claimed $${evt.reward} Bounty on ${evt.targetName}`);
    } else if (evt.kind === 'throwable-thrown') {
      if (evt.actorId === 1) {
        s.pvp?.relayLocalEvent(evt);
      } else {
        const listener = s.sim.primaryHuman().player;
        const dist = Math.hypot(evt.x - listener.x, evt.y - listener.y, evt.z - listener.z);
        if (dist <= SIM_EVENT_TUNE.botThrowCueMaxDist) {
          const axes = listenerAxes(s, listener.yaw);
          const pan = computeStereoPan(evt.x, evt.z, listener.x, listener.z, axes.rightX, axes.rightZ);
          s.combatSfx.playGrenadeBounce?.(dist, pan, SIM_EVENT_TUNE.botThrowCueSpeed);
        }
      }
    } else if (evt.kind === 'throwable-bounce') {
      const listener = s.sim.primaryHuman().player;
      const dist = Math.hypot(evt.x - listener.x, evt.y - listener.y, evt.z - listener.z);
      const axes = listenerAxes(s, listener.yaw);
      const pan = computeStereoPan(evt.x, evt.z, listener.x, listener.z, axes.rightX, axes.rightZ);
      s.combatSfx.playGrenadeBounce?.(dist, pan, evt.speed);
    } else if (evt.kind === 'throwable-detonate') {
      const listener = s.sim.primaryHuman().player;
      const dist = Math.hypot(evt.x - listener.x, evt.y - listener.y, evt.z - listener.z);
      const axes = listenerAxes(s, listener.yaw);
      const pan = computeStereoPan(evt.x, evt.z, listener.x, listener.z, axes.rightX, axes.rightZ);
      if (evt.throwable === 'frag') {
        bigBlast(s, evt.x, evt.y, evt.z, false);
      } else if (evt.throwable === 'smoke') {
        s.combatSfx.playSmokeHiss?.(dist, pan);
      } else {
        s.throwableFx?.triggerEmpPulse(evt.x, evt.y, evt.z, evt.radius);
        s.combatSfx.playEmpBlast?.(dist, pan);
        s.cameraRig.shake(wreckShake(dist) * 0.72);
      }
      s.onThrowableConvoy?.(evt.ownerId, evt.throwable, evt.x, evt.y, evt.z, evt.radius);
      s.pvp?.relayLocalEvent(evt);
    } else if (evt.kind === 'emp-stall') {
      const me = s.sim.primaryHuman().player;
      if (me.mode.kind === 'driving' && me.mode.vehicleId === evt.vehicleId) {
        s.cameraRig.shakeCar(0.28);
        s.hud.toast(`EMP HIT  ·  Engine stalled (${evt.duration.toFixed(1)}s)`, 'bad');
      } else if (evt.copId !== null) {
        s.hud.toast('EMP DISABLED CRUISER', 'best');
      }
    } else if (evt.kind === 'supply-drop') {
      const me = s.sim.primaryHuman().player;
      if (me.mode.kind !== 'driving') s.hud.toast(formatSupplyDropToast(evt.stage, me.x, me.z, evt.x, evt.z), 'best');
      s.pvp?.relayLocalEvent(evt);
    } else if (evt.kind === 'build-placed') {
      s.combatSfx.playBuild();
      s.pvp?.relayLocalEvent(evt);
    } else if (evt.kind === 'build-broken') {
      s.pvp?.relayLocalEvent(evt);
    } else if (evt.kind === 'hammer' && evt.actorId === 1) {
      s.combatSfx.playHammer(evt.hit);
    } else if (evt.kind === 'door') {
      s.combatSfx.playDoor(evt.open, evt.style, evt.barge);
    } else if (evt.kind === 'glass-shatter') {
      s.shatterInteriorGlass?.(evt.x, evt.y, evt.z, evt.yaw, evt.width, evt.height, evt.nx, evt.nz);
      const listener = s.sim.primaryHuman().player;
      const dist = Math.hypot(evt.x - listener.x, evt.y - listener.y, evt.z - listener.z);
      const axes = listenerAxes(s, listener.yaw);
      const pan = computeStereoPan(evt.x, evt.z, listener.x, listener.z, axes.rightX, axes.rightZ);
      s.combatSfx.playGlassShatter?.(dist, pan);
    } else if (evt.kind === 'horn') {
      s.pvp?.relayLocalEvent(evt);
      s.onHorn?.(evt.vehicleId);
    } else if (evt.kind === 'manual-shift' && evt.actorId === 1) {
      if (evt.action === 'mode') {
        s.audio.play('ui-click', SIM_EVENT_TUNE.resetClickVolume);
        s.hud.toast(
          evt.mode === 'manual' ? 'Transmission  ·  MANUAL [Z/X Shift]' : 'Transmission  ·  AUTOMATIC',
          evt.mode === 'manual' ? 'best' : 'good',
        );
      } else if (evt.action === 'perfect') {
        s.audio.play('score-bank', SIM_EVENT_TUNE.perfectShiftVolume, SIM_EVENT_TUNE.perfectShiftRate);
        s.onCareerAward?.(CAREER_REP.awards.perfectShift, 'Perfect Shift');
        s.hud.toast(`PERFECT SHIFT  ·  GEAR ${evt.gear + 1}`, 'best');
      } else if (evt.action === 'down') {
        s.audio.play('ui-click', SIM_EVENT_TUNE.manualClickVolume, SIM_EVENT_TUNE.downshiftClickRate);
      } else if (evt.action === 'blocked') {
        s.audio.play('ui-click', SIM_EVENT_TUNE.manualClickVolume, SIM_EVENT_TUNE.overrevClickRate);
        s.hud.toast('OVERREV GUARD  ·  Too fast for downshift', 'bad');
      } else {
        s.audio.play('ui-click', SIM_EVENT_TUNE.manualClickVolume, SIM_EVENT_TUNE.upshiftClickRate);
      }
    } else if (evt.kind === 'launch-control' && evt.actorId === 1) {
      s.audio.play('score-bank', SIM_EVENT_TUNE.launchControlVolume, SIM_EVENT_TUNE.launchControlRate);
      s.onCareerAward?.(CAREER_REP.awards.launchControl, 'Launch Control');
      s.cameraRig.shakeCar(SIM_EVENT_TUNE.launchControlShake);
      s.hud.toast('2-STEP LAUNCH CONTROL', 'best');
    }
  }
  for (const item of pendingRemoteHits.values()) {
    s.pvp?.commitShotRemoteHit(item.evt, item.hit);
  }
}
