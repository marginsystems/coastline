import { BUILD_GRID, isBuildPlacementClear, placeBuildPiece, type BuildKind, type BuildPiece } from '../sim/building.ts';
import type { SimEvent } from '../sim/combat.ts';
import type { CoastlineSim } from '../sim/game.ts';
import { clamp } from '../sim/math.ts';
import { MOVE } from '../sim/player.ts';
import { spawnSupplyDropAt } from '../sim/supply-drops.ts';
import { spawnThrowable, THROWABLE_DEFS, THROWABLE_SIM } from '../sim/throwables.ts';
import { WRECK_BLAST } from '../sim/vehicle-wreck.ts';
import type { Vehicle } from '../sim/vehicles.ts';
import { WEAPONS, type Rarity } from '../sim/weapons.ts';
import { computeRemoteThrowableDamage, MP_SYNC, validateIncomingRemoteThrow } from '../net/mp-sync-codecs.ts';
import { OWA_RT, type OwaGameEvent } from '../net/owa-realtime.ts';
import { checkSweptVehicleRam, computeCarToCarBump, computeRamLaunch, RAM_COLLISION, vehicleRamLabel } from '../net/ram-collision.ts';
import type { GameAudio } from './audio/audio.ts';
import type { CombatSfx } from './audio/combat-sfx.ts';
import { computeBulletWhiz, computeStereoPan, type ListenerAxes } from './audio/spatial-audio.ts';
import type { HybridCamera } from './camera/hybrid-camera.ts';
import type { CharacterRigPool } from './character/character-view.ts';
import { classifyBulletImpact } from './fx/ballistic-fx.ts';
import type { WorldFx } from './fx/world-fx.ts';
import type { DamageNumbers } from './hud/damage-numbers.ts';
import type { OnFootHud } from './hud/onfoot-hud.ts';
import type { RainlineHud } from './hud/rainline-hud.ts';
import { NET_BLEND, type NetSession, type RemoteActorView } from './net-session.ts';
import type { GarageSession } from './open-world/garage-session.ts';
import { formatSupplyDropToast } from './sim-events.ts';
import {
  buildSig,
  checkRemoteShotHit,
  classifyRemoteHitFeedback,
  consumePredictedShield,
  formatPvpElimToast,
  incomingBlastDamage,
  incomingCarDamage,
  PVP_RULES,
  validateIncomingBuildBreak,
  validateIncomingHit,
  validateIncomingRam,
  type PredictedShieldEntry,
  type RemoteShotHit,
} from './multiplayer-pvp-rules.ts';

export {
  buildSig,
  checkRemoteShotHit,
  classifyRemoteHitFeedback,
  consumePredictedShield,
  formatPvpElimToast,
  incomingBlastDamage,
  incomingCarDamage,
  PVP_RULES,
  validateIncomingBuildBreak,
  validateIncomingHit,
  validateIncomingRam,
  type PredictedShieldEntry,
  type RemoteShotHit,
};

export interface MultiplayerPvpDeps {
  readonly sim: CoastlineSim;
  readonly net: NetSession;
  readonly fx: WorldFx;
  readonly rigPool: CharacterRigPool;
  readonly audio: GameAudio;
  readonly combatSfx: CombatSfx;
  readonly hud: RainlineHud;
  readonly onFootHud: OnFootHud;
  readonly damageNumbers: DamageNumbers;
  readonly garageSession: GarageSession;
  readonly cameraRig: HybridCamera;
  dispatchEvents(events: readonly SimEvent[]): void;
  getRemotes(): readonly RemoteActorView[];
  getListenerAxes?: () => ListenerAxes;
  onStreak?(streak: number): void;
}

export interface MultiplayerPvp {
  findShotRemoteHit(
    evt: Extract<SimEvent, { kind: 'shot' }>,
    rarity: Rarity,
    remotes: readonly RemoteActorView[],
  ): RemoteShotHit | null;
  commitShotRemoteHit(
    evt: Extract<SimEvent, { kind: 'shot' }>,
    hit: RemoteShotHit,
  ): void;
  relayLocalEvent(
    evt: SimEvent,
    txOverride?: number,
    tyOverride?: number,
    tzOverride?: number,
    impOverride?: 'a' | 'v' | 'w' | 'r',
    headshotOverride?: boolean,
  ): void;
  stepVehicleRams(heroVeh: Vehicle | null, isDriving: boolean, remotes: readonly RemoteActorView[], dt: number): void;
  handleRemoteEvent(fromId: string, fromName: string, event: OwaGameEvent, remotes: readonly RemoteActorView[]): void;
}

export function createMultiplayerPvp(deps: MultiplayerPvpDeps): MultiplayerPvp {
  const ramCooldowns = new Map<string, number>();
  const carBumpCooldowns = new Map<string, number>();
  let prevHeroPos: { readonly id: number; readonly x: number; readonly z: number } | null = null;
  const knownBuilds = new Map<number, { readonly kind: BuildKind; readonly x: number; readonly y: number; readonly z: number; readonly yaw: number; sentOnline: boolean }>();
  const pendingBreaks: { readonly kind: BuildKind; readonly x: number; readonly y: number; readonly z: number; readonly yaw: number }[] = [];
  const outgoingHits = new Map<string, { readonly at: number; readonly mostWanted: boolean }>();
  const incomingHitTimes = new Map<string, number>();
  const incomingRamTimes = new Map<string, number>();
  const incomingBreakTimes = new Map<string, number>();
  const incomingHornTimes = new Map<string, number>();
  const incomingFeatTimes = new Map<string, number>();
  const incomingBoomTimes = new Map<string, number>();
  const incomingThrowTimes = new Map<string, number>();
  const incomingDetTimes = new Map<string, number>();
  const lastSeenDriving = new Map<string, number>();
  const predictedShields = new Map<string, PredictedShieldEntry>();

  const rememberPiece = (p: BuildPiece, sentOnline: boolean): void => {
    knownBuilds.set(p.id, { kind: p.kind, x: p.x, y: p.y, z: p.z, yaw: p.yaw, sentOnline });
  };

  const flushPendingBreaks = (): void => {
    if (deps.net.state !== 'online' || pendingBreaks.length === 0) return;
    while (pendingBreaks.length > 0) {
      const next = pendingBreaks[0];
      if (!next) break;
      if (!deps.net.sendEvent({ k: 'bbreak', bk: next.kind, x: next.x, y: next.y, z: next.z, yaw: next.yaw })) break;
      pendingBreaks.shift();
    }
  };

  const flushPendingBuilds = (): void => {
    if (deps.net.state !== 'online') return;
    for (const build of knownBuilds.values()) {
      if (build.sentOnline) continue;
      if (!deps.net.sendEvent({ k: 'badd', bk: build.kind, x: build.x, y: build.y, z: build.z, yaw: build.yaw })) break;
      build.sentOnline = true;
    }
  };

  deps.sim.remoteShotClip = (origin, dir, maxDist) => {
    const remotes = deps.getRemotes();
    if (remotes.length === 0) return null;
    const hit = checkRemoteShotHit(origin, dir, maxDist, 'ar', 'rare', remotes);
    return hit ? hit.t : null;
  };

  return {
    findShotRemoteHit(evt, rarity, remotes) {
      if (evt.actorId !== 1 || remotes.length === 0) return null;
      const dx = evt.tx - evt.ox;
      const dy = evt.ty - evt.oy;
      const dz = evt.tz - evt.oz;
      const dist = Math.hypot(dx, dy, dz) || 1;
      return checkRemoteShotHit(
        { x: evt.ox, y: evt.oy, z: evt.oz },
        { x: dx / dist, y: dy / dist, z: dz / dist },
        dist + PVP_RULES.clipEps,
        evt.weapon,
        rarity,
        remotes,
      );
    },
    commitShotRemoteHit(evt, hit) {
      if (!hit.remote.owaId) return;
      const now = performance.now();
      const damage = Math.min(hit.damage, OWA_RT.maxHitDamage);
      const effectiveShield = hit.driving
        ? 0
        : consumePredictedShield(predictedShields, hit.remote.owaId, hit.remote.player.shield, damage, now);
      const feedback = classifyRemoteHitFeedback(hit.driving, hit.headshot, effectiveShield, damage);
      deps.damageNumbers.spawn(`remote-${hit.remote.id}`, hit.x, hit.y, hit.z, damage, feedback.tier, hit.remote.player);
      if (deps.fx.spawnSurfaceImpact) {
        const hitSurface = hit.driving ? 'metal' : feedback.tier === 'shield' || feedback.tier === 'shieldBreak' ? 'shield' : 'flesh';
        deps.fx.spawnSurfaceImpact(hit.x, hit.y, hit.z, hit.x - evt.ox, hit.y - evt.oy, hit.z - evt.oz, hitSurface, feedback.shieldBroken || hit.headshot, deps.sim.world.groundAt(hit.x, hit.z), false);
      } else {
        deps.fx.spawnImpactSparks(hit.x, hit.y, hit.z, hit.driving ? 9 : 6, hit.driving ? 0xffb347 : 0xff6b5b);
      }
      deps.onFootHud.flashHit(hit.headshot ? 'head' : 'body');
      if (hit.driving) deps.combatSfx.playVehicleHit();
      else deps.combatSfx.playHit(hit.headshot, false);
      if (feedback.shieldBroken) deps.combatSfx.playShieldBreak();
      outgoingHits.set(hit.remote.owaId, { at: now, mostWanted: hit.remote.kills >= PVP_RULES.mostWantedKills });
      deps.net.sendEvent({
        k: 'hit',
        to: hit.remote.owaId,
        d: damage,
        hs: hit.headshot ? 1 : 0,
        w: evt.weapon,
        fx: evt.ox,
        fz: evt.oz,
      });
    },
    relayLocalEvent(evt, txOverride, tyOverride, tzOverride, impOverride, headshotOverride) {
      flushPendingBreaks();
      flushPendingBuilds();
      if (evt.kind === 'build-placed') {
        const piece = deps.sim.builds.pieces.find((p) => p.id === evt.pieceId);
        if (piece) {
          const sentOnline = deps.net.state === 'online'
            && deps.net.sendEvent({ k: 'badd', bk: piece.kind, x: piece.x, y: piece.y, z: piece.z, yaw: piece.yaw });
          rememberPiece(piece, sentOnline);
        }
        return;
      }
      if (evt.kind === 'build-broken') {
        const cached = knownBuilds.get(evt.pieceId);
        if (cached) {
          knownBuilds.delete(evt.pieceId);
          if (deps.net.state === 'online') {
            deps.net.sendEvent({ k: 'bbreak', bk: cached.kind, x: cached.x, y: cached.y, z: cached.z, yaw: cached.yaw });
          } else if (cached.sentOnline) {
            pendingBreaks.push({ kind: cached.kind, x: cached.x, y: cached.y, z: cached.z, yaw: cached.yaw });
          }
        }
        return;
      }
      if (deps.net.state !== 'online') return;
      if (evt.kind === 'shot' && evt.actorId === 1) {
        const imp: 'a' | 'v' | 'w' | 'r' = impOverride ?? (evt.impact === 'actor' ? 'a' : evt.impact === 'vehicle' ? 'v' : evt.impact === 'world' ? 'w' : 'r');
        const hs = headshotOverride ?? evt.headshot;
        deps.net.sendEvent({
          k: 'shot',
          w: evt.weapon,
          ox: evt.ox,
          oy: evt.oy,
          oz: evt.oz,
          tx: txOverride ?? evt.tx,
          ty: tyOverride ?? evt.ty,
          tz: tzOverride ?? evt.tz,
          hs: hs ? 1 : 0,
          imp,
        });
      } else if (evt.kind === 'supply-drop' && evt.stage === 'launched' && deps.net.isRoomHost) {
        const drop = deps.sim.supplyDrops.active[deps.sim.supplyDrops.active.length - 1];
        if (drop) deps.net.sendEvent({ k: 'drop', x: drop.x, z: drop.z, yaw: drop.yaw });
      } else if (evt.kind === 'vehicle-explode' && evt.vehicleId > 0 && evt.driverId === 1) {
        deps.net.sendEvent({ k: 'boom', x: evt.x, y: evt.y, z: evt.z });
      } else if (evt.kind === 'horn') {
        const veh = deps.sim.vehicles.find((v) => v.id === evt.vehicleId);
        if (veh) deps.net.sendEvent({ k: 'horn', x: veh.car.x, z: veh.car.z });
      } else if (evt.kind === 'throwable-thrown' && evt.actorId === 1 && evt.vx !== undefined && evt.vy !== undefined && evt.vz !== undefined) {
        deps.net.sendEvent({
          k: 'throw',
          tk: evt.throwable,
          ox: evt.x,
          oy: evt.y,
          oz: evt.z,
          vx: evt.vx,
          vy: evt.vy,
          vz: evt.vz,
          cook: evt.cookSeconds ?? 0,
        });
      } else if (evt.kind === 'throwable-detonate' && evt.ownerId === 1) {
        deps.net.sendEvent({ k: 'tdet', tk: evt.throwable, x: evt.x, y: evt.y, z: evt.z, r: evt.radius });
      }
    },
    stepVehicleRams(heroVeh, isDriving, remotes, dt) {
      flushPendingBreaks();
      flushPendingBuilds();
      const tickCooldowns = (map: Map<string, number>): void => {
        for (const [id, left] of map.entries()) {
          if (left <= dt) map.delete(id);
          else map.set(id, left - dt);
        }
      };
      tickCooldowns(ramCooldowns);
      tickCooldowns(carBumpCooldowns);
      const seenAt = performance.now();
      for (const r of remotes) if (r.owaId && r.driving) lastSeenDriving.set(r.owaId, seenAt);
      if (!isDriving || !heroVeh || deps.net.state !== 'online') { prevHeroPos = null; return; }
      const prevX = prevHeroPos?.id === heroVeh.id ? prevHeroPos.x : heroVeh.car.x;
      const prevZ = prevHeroPos?.id === heroVeh.id ? prevHeroPos.z : heroVeh.car.z;
      for (const r of remotes) {
        if (!r.owaId || !r.player.alive) continue;
        if (r.driving) {
          if (Math.abs(r.player.y - heroVeh.air.y) > RAM_COLLISION.carBumpMaxHeightGap) continue;
          const bump = computeCarToCarBump(
            { x: heroVeh.car.x, z: heroVeh.car.z, vx: heroVeh.car.vx, vz: heroVeh.car.vz, yaw: heroVeh.car.yaw, kind: heroVeh.kind },
            { x: r.player.x, z: r.player.z, vx: r.player.vx, vz: r.player.vz, yaw: r.player.yaw, kind: r.vehicleKind ?? 'coupe' },
          );
          if (!bump) continue;
          heroVeh.car.x += bump.sepX; heroVeh.car.z += bump.sepZ;
          heroVeh.car.vx += bump.dvx; heroVeh.car.vz += bump.dvz;
          heroVeh.car.speed = Math.hypot(heroVeh.car.vx, heroVeh.car.vz);
          if (bump.impactSpeed >= RAM_COLLISION.carBumpHardRelSpeed && !carBumpCooldowns.has(r.owaId)) {
            carBumpCooldowns.set(r.owaId, RAM_COLLISION.carBumpCooldownSec);
            deps.audio.play('impact', PVP_RULES.ramImpactVolume);
            deps.cameraRig.shakeCar(PVP_RULES.ramCarShake);
            deps.fx.spawnImpactSparks((heroVeh.car.x + r.player.x) * 0.5, heroVeh.air.y + 0.7, (heroVeh.car.z + r.player.z) * 0.5, 10, 0xffb347);
            if (bump.chassisDamage > 0) {
              const res = deps.sim.applyExternalVehicleDamage(1, r.name, bump.chassisDamage, r.player.x, r.player.z);
              deps.dispatchEvents(res.events);
              if (res.killed) deps.net.sendEvent({ k: 'kill', by: r.owaId, byName: r.name, w: vehicleRamLabel(r.vehicleKind) });
            }
          }
          continue;
        }
        if (heroVeh.car.speed < PVP_RULES.ramMinSpeed || r.ragdoll || ramCooldowns.has(r.owaId) || Math.abs(r.player.y - heroVeh.air.y) > PVP_RULES.ramMaxHeightGap) continue;
        const hit = checkSweptVehicleRam(prevX, prevZ, heroVeh.car.x, heroVeh.car.z, heroVeh.car.yaw, heroVeh.kind, r.player.x, r.player.z);
        if (!hit.hit) continue;
        ramCooldowns.set(r.owaId, PVP_RULES.ramCooldownSeconds);
        const launch = computeRamLaunch(heroVeh.car.speed, heroVeh.car.vx, heroVeh.car.vz, r.player.x - hit.hitX, r.player.z - hit.hitZ, PVP_RULES);
        deps.audio.play('impact', PVP_RULES.ramImpactVolume); deps.cameraRig.shakeCar(PVP_RULES.ramCarShake);
        const now = performance.now();
        const effectiveShield = consumePredictedShield(predictedShields, r.owaId, r.player.shield, launch.damage, now);
        const feedback = classifyRemoteHitFeedback(false, false, effectiveShield, launch.damage);
        deps.damageNumbers.spawn(`ram-${r.id}`, r.player.x, r.player.y + 1.1, r.player.z, launch.damage, feedback.tier);
        if (feedback.shieldBroken) deps.combatSfx.playShieldBreak();
        outgoingHits.set(r.owaId, { at: now, mostWanted: r.kills >= PVP_RULES.mostWantedKills });
        deps.net.sendEvent({ k: 'ram', to: r.owaId, d: launch.damage, vx: launch.vx, vy: launch.vy, vz: launch.vz, fx: hit.hitX, fz: hit.hitZ });
      }
      prevHeroPos = { id: heroVeh.id, x: heroVeh.car.x, z: heroVeh.car.z };
    },
    handleRemoteEvent(fromId, fromName, event, remotes) {
      const me = deps.sim.primaryHuman();
      const myId = deps.net.selfId;
      const sender = remotes.find((r) => r.owaId === fromId);
      const now = performance.now();
      if (event.k === 'shot') {
        if (sender && !sender.driving) {
          deps.rigPool.getOrCreate(sender.id, 0x38bdf8).kickGun(event.w === 'shotgun' ? 0.14 : 0.08);
        }
        deps.fx.spawnMuzzleFlash(event.ox, event.oy, event.oz, event.w);
        deps.fx.spawnTracer(event.ox, event.oy, event.oz, event.tx, event.ty, event.tz, event.hs === 1, event.w);
        const dx = event.tx - event.ox;
        const dy = event.ty - event.oy;
        const dz = event.tz - event.oz;
        const axes = deps.getListenerAxes ? deps.getListenerAxes() : { rightX: -Math.cos(me.player.yaw), rightZ: Math.sin(me.player.yaw) };
        if (me.player.alive) {
          const whiz = computeBulletWhiz(
            event.ox, event.oy, event.oz, event.tx, event.ty, event.tz,
            me.player.x, me.player.y, me.player.z, axes.rightX, axes.rightZ, event.w,
          );
          if (whiz) deps.combatSfx.playBulletWhiz?.(whiz.proximity, whiz.pan, whiz.supersonic);
        }
        if (event.imp === 'a') {
          if (deps.fx.spawnSurfaceImpact) deps.fx.spawnSurfaceImpact(event.tx, event.ty, event.tz, dx, dy, dz, 'flesh', event.hs === 1, deps.sim.world.groundAt(event.tx, event.tz));
          else deps.fx.spawnImpactSparks(event.tx, event.ty, event.tz, 5, 0xff6b5b);
        } else if (event.imp === 'v' || event.imp === 'w') {
          const groundY = deps.sim.world.groundAt(event.tx, event.tz);
          const surface = event.imp === 'v'
            ? 'metal'
            : classifyBulletImpact({
                impact: 'world',
                surface: deps.sim.world.surfaceAt(event.tx, event.tz),
                deepWater: deps.sim.world.isDeepWater(event.tx, event.tz),
                heightAboveGround: event.ty - groundY,
              });
          const floorY = surface === 'water' ? event.ty : groundY;
          if (deps.fx.spawnSurfaceImpact) deps.fx.spawnSurfaceImpact(event.tx, event.ty, event.tz, dx, dy, dz, surface, event.w === 'sniper', floorY, event.imp === 'w');
          else deps.fx.spawnImpactSparks(event.tx, event.ty, event.tz, 7, 0xffcf5c);
          const impactPan = computeStereoPan(event.tx, event.tz, me.player.x, me.player.z, axes.rightX, axes.rightZ);
          deps.combatSfx.playBulletImpact?.(surface, Math.hypot(event.tx - me.player.x, event.tz - me.player.z), impactPan);
        }
        const shotPan = computeStereoPan(event.ox, event.oz, me.player.x, me.player.z, axes.rightX, axes.rightZ);
        deps.combatSfx.playShot(event.w, Math.hypot(event.ox - me.player.x, event.oz - me.player.z), 0, false, shotPan);
      } else if (event.k === 'hit' && myId && event.to === myId) {
        const minMs = WEAPONS[event.w].interval * 1000 * PVP_RULES.incomingHitMinRatio;
        const lastHit = incomingHitTimes.get(fromId) ?? -Infinity;
        if (now - lastHit < minMs) return;
        const validDmg = validateIncomingHit(sender, me.player, event, deps.sim.world, deps.sim.builds);
        if (validDmg === null) return;
        incomingHitTimes.set(fromId, now);
        const wName = WEAPONS[event.w].name;
        const res = me.player.mode.kind === 'driving'
          ? deps.sim.applyExternalVehicleDamage(1, fromName, incomingCarDamage(validDmg, event.w), event.fx, event.fz)
          : deps.sim.applyExternalDamage(1, fromName, wName, validDmg, event.fx, event.fz, undefined, event.hs === 1);
        deps.dispatchEvents(res.events);
        if (res.killed) deps.net.sendEvent({ k: 'kill', by: fromId, byName: fromName, w: wName });
      } else if (event.k === 'ram' && myId && event.to === myId) {
        const lastRam = incomingRamTimes.get(fromId) ?? -Infinity;
        if (now - lastRam < PVP_RULES.incomingRamCooldownMs) return;
        const ramDmg = validateIncomingRam(sender, me.player, event);
        if (ramDmg === null) return;
        incomingRamTimes.set(fromId, now);
        const ramLabel = vehicleRamLabel(sender?.vehicleKind);
        const res = deps.sim.applyExternalDamage(1, fromName, ramLabel, ramDmg, event.fx, event.fz, { vx: event.vx, vy: event.vy, vz: event.vz });
        deps.dispatchEvents(res.events);
        deps.audio.play('impact', 0.5);
        if (res.killed) deps.net.sendEvent({ k: 'kill', by: fromId, byName: fromName, w: ramLabel });
      } else if (event.k === 'kill') {
        deps.onFootHud.pushFeed(`${event.byName} eliminated ${fromName} (${event.w})`);
        if (myId && event.by === myId) {
          const hitRec = outgoingHits.get(fromId);
          if (hitRec !== undefined && now - hitRec.at <= PVP_RULES.killCreditWindowMs) {
            outgoingHits.delete(fromId);
            me.kills++;
            me.streak++;
            if (me.streak > me.bestStreak) me.bestStreak = me.streak;
            const shieldBefore = me.player.shield;
            if (me.player.alive) me.player.shield = Math.min(MOVE.maxShield, me.player.shield + PVP_RULES.killShieldSiphon);
            const shieldGained = me.player.alive ? me.player.shield - shieldBefore : 0;
            const payout = hitRec.mostWanted ? PVP_RULES.mostWantedReward : PVP_RULES.killReward;
            const bal = deps.garageSession.adjustCash(payout);
            me.cash = bal;
            deps.onFootHud.flashHit('kill');
            deps.combatSfx.playHit(true, true);
            deps.onStreak?.(me.streak);
            deps.hud.toast(formatPvpElimToast(fromName, payout, hitRec.mostWanted, shieldGained), 'best');
          }
        }
      } else if (event.k === 'badd') {
        const sig = buildSig(event.bk, event.x, event.y, event.z, event.yaw);
        const dup = deps.sim.builds.pieces.some((p) => buildSig(p.kind, p.x, p.y, p.z, p.yaw) === sig);
        const onLocalPlayer =
          Math.hypot(event.x - me.player.x, event.z - me.player.z) < PVP_RULES.buildPlayerClearRadius &&
          me.player.y < event.y + BUILD_GRID.height &&
          event.y < me.player.y + me.player.height;
        if (!dup && !onLocalPlayer && validateIncomingBuildBreak(sender, event, deps.sim.world) && isBuildPlacementClear(event.bk, event.x, event.y, event.z, event.yaw, deps.sim.world, deps.sim.builds, deps.sim.vehicles)) {
          const placed = placeBuildPiece(deps.sim.builds, { kind: event.bk, x: event.x, y: event.y, z: event.z, yaw: event.yaw, valid: true }, 9000);
          if (placed) {
            rememberPiece(placed, true);
            deps.sim.world.phys?.syncBuiltPieces(deps.sim.builds.pieces, deps.sim.builds.version);
            if (Math.hypot(event.x - me.player.x, event.z - me.player.z) < PVP_RULES.remoteBuildHearingRange) {
              deps.combatSfx.playBuild();
            }
          }
        }
      } else if (event.k === 'bbreak') {
        const sig = buildSig(event.bk, event.x, event.y, event.z, event.yaw);
        const breakKey = `${fromId}:${sig}`;
        const lastBreak = incomingBreakTimes.get(breakKey) ?? -Infinity;
        if (now - lastBreak < PVP_RULES.incomingBreakCooldownMs) return;
        const idx = deps.sim.builds.pieces.findIndex((p) => buildSig(p.kind, p.x, p.y, p.z, p.yaw) === sig);
        if (idx >= 0) {
          const piece = deps.sim.builds.pieces[idx];
          if (!piece || !validateIncomingBuildBreak(sender, piece, deps.sim.world)) return;
          incomingBreakTimes.set(breakKey, now);
          knownBuilds.delete(piece.id);
          deps.sim.builds.pieces.splice(idx, 1);
          deps.sim.builds.version++;
          deps.sim.world.phys?.syncBuiltPieces(deps.sim.builds.pieces, deps.sim.builds.version);
          if (deps.fx.spawnSurfaceImpact) {
            deps.fx.spawnSurfaceImpact(piece.x, piece.y + BUILD_GRID.height * 0.5, piece.z, 0, -0.3, 0, 'wood', true, piece.y, false);
          } else {
            deps.fx.spawnImpactSparks(
              piece.x,
              piece.y + BUILD_GRID.height * 0.5,
              piece.z,
              PVP_RULES.remoteBreakSparkCount,
              PVP_RULES.remoteBreakSparkColor,
            );
          }
          if (Math.hypot(piece.x - me.player.x, piece.z - me.player.z) < PVP_RULES.remoteBuildHearingRange) {
            deps.combatSfx.playHammer(true);
          }
        }
      } else if (event.k === 'drop') {
        if (deps.net.hostId !== fromId) return;
        const dup = deps.sim.supplyDrops.active.some((d) => Math.hypot(d.x - event.x, d.z - event.z) < PVP_RULES.dropDedupeRadius);
        if (!dup) {
          const spawned = spawnSupplyDropAt(deps.sim.supplyDrops, deps.sim.world, event.x, event.z, event.yaw);
          if (spawned) deps.hud.toast(formatSupplyDropToast('launched', me.player.x, me.player.z, event.x, event.z), 'best');
        }
      } else if (event.k === 'horn') {
        if (!sender || !sender.player.alive || !sender.driving) return;
        const lastHorn = incomingHornTimes.get(fromId) ?? -Infinity;
        if (now - lastHorn < PVP_RULES.hornCooldownMs) return;
        const dist = Math.hypot(sender.player.x - me.player.x, sender.player.z - me.player.z);
        if (dist >= PVP_RULES.hornHearingRange) return;
        incomingHornTimes.set(fromId, now);
        const vol = PVP_RULES.hornMaxVolume * (1 - dist / PVP_RULES.hornHearingRange);
        const axes = deps.getListenerAxes ? deps.getListenerAxes() : { rightX: -Math.cos(me.player.yaw), rightZ: Math.sin(me.player.yaw) };
        const hornPan = computeStereoPan(sender.player.x, sender.player.z, me.player.x, me.player.z, axes.rightX, axes.rightZ);
        deps.audio.play('horn', vol, 1, hornPan);
      } else if (event.k === 'boom') {
        if (!sender || Math.hypot(sender.player.x - event.x, sender.player.z - event.z) > PVP_RULES.boomSenderReach) return;
        if (now - (incomingBoomTimes.get(fromId) ?? -Infinity) < PVP_RULES.boomCooldownMs) return;
        if (now - (lastSeenDriving.get(fromId) ?? -Infinity) > PVP_RULES.boomDrivingWindowMs) return;
        incomingBoomTimes.set(fromId, now);
        deps.dispatchEvents([{ kind: 'vehicle-explode', vehicleId: -1, driverId: null, attackerId: 0, x: event.x, y: event.y, z: event.z }]);
        const blast = incomingBlastDamage(me.player, event.x, event.y, event.z);
        if (blast <= 0) return;
        const dx = me.player.x - event.x, dz = me.player.z - event.z, d = Math.hypot(dx, dz) || 1, share = blast / WRECK_BLAST.playerMaxDamage;
        const launch = { vx: (dx / d) * WRECK_BLAST.playerLaunch * share, vy: WRECK_BLAST.playerLift * share + WRECK_BLAST.playerLiftBase, vz: (dz / d) * WRECK_BLAST.playerLaunch * share };
        const res = deps.sim.applyExternalDamage(1, fromName, PVP_RULES.boomLabel, blast, event.x, event.z, launch);
        deps.dispatchEvents(res.events);
        if (res.killed) deps.net.sendEvent({ k: 'kill', by: fromId, byName: fromName, w: PVP_RULES.boomLabel });
      } else if (event.k === 'throw') {
        if (!sender) return;
        let activeRemoteCount = 0;
        for (const p of deps.sim.throwables.projectiles) {
          if (p.ownerId >= NET_BLEND.wsActorIdBase) activeRemoteCount += 1;
        }
        const lastThrow = incomingThrowTimes.get(fromId) ?? -Infinity;
        if (!validateIncomingRemoteThrow(sender, event, now, lastThrow, activeRemoteCount)) return;
        if (deps.sim.throwables.projectiles.length >= THROWABLE_SIM.maxActive) return;
        incomingThrowTimes.set(fromId, now);
        spawnThrowable(
          deps.sim.throwables, sender.id, fromName, event.tk,
          { x: event.ox, y: event.oy, z: event.oz }, { x: event.vx, y: event.vy, z: event.vz }, event.cook, true,
        );
      } else if (event.k === 'tdet') {
        if (!sender) return;
        if (Math.hypot(sender.player.x - event.x, sender.player.z - event.z) > PVP_RULES.remoteDetMaxSenderDist) return;
        const inFlightIdx = deps.sim.throwables.projectiles.findIndex((p) => p.ownerId === sender.id && p.kind === event.tk);
        const detKey = `${fromId}:${event.tk}`;
        const lastDet = incomingDetTimes.get(detKey) ?? -Infinity;
        if (inFlightIdx < 0 && now - lastDet < MP_SYNC.remoteThrowCooldownMs) return;
        if (inFlightIdx >= 0) deps.sim.throwables.projectiles.splice(inFlightIdx, 1);
        incomingDetTimes.set(detKey, now);
        deps.dispatchEvents([{
          kind: 'throwable-detonate',
          ownerId: sender.id,
          throwable: event.tk,
          x: event.x,
          y: event.y,
          z: event.z,
          radius: event.r,
        }]);
        if (event.tk === 'smoke') {
          if (deps.sim.throwables.clouds.length >= THROWABLE_SIM.maxClouds) deps.sim.throwables.clouds.shift();
          deps.sim.throwables.clouds.push({
            id: deps.sim.throwables.nextId++,
            ownerId: sender.id,
            x: event.x,
            y: event.y,
            z: event.z,
            radius: Math.min(THROWABLE_DEFS.smoke.cloudRadius, event.r),
            remaining: THROWABLE_DEFS.smoke.cloudDuration,
            duration: THROWABLE_DEFS.smoke.cloudDuration,
          });
          return;
        }
        const dist = Math.hypot(me.player.x - event.x, me.player.y + 0.9 - event.y, me.player.z - event.z);
        const dmg = computeRemoteThrowableDamage(
          event.tk,
          { alive: me.player.alive, shield: me.player.shield, recovery: me.player.recovery, mode: me.player.mode },
          dist,
          event.r,
        );
        if (dmg.empStallSeconds > 0 && me.player.mode.kind === 'driving') {
          const driven = deps.sim.vehicles.find((v) => v.id === (me.player.mode.kind === 'driving' ? me.player.mode.vehicleId : -1));
          if (driven && driven.hp > 0) {
            driven.empStallTimer = Math.max(driven.empStallTimer ?? 0, dmg.empStallSeconds);
            deps.dispatchEvents([{ kind: 'emp-stall', vehicleId: driven.id, copId: null, duration: dmg.empStallSeconds, x: driven.car.x, y: driven.air.y, z: driven.car.z }]);
          }
        }
        if (event.tk === 'emp' && dmg.shieldDamage > 0 && me.player.alive && me.player.recovery <= 0) {
          const stripped = Math.min(me.player.shield, dmg.shieldDamage);
          if (stripped > 0) {
            me.player.shield = Math.max(0, me.player.shield - stripped);
            deps.dispatchEvents([{
              kind: 'player-damaged', targetId: 1, damage: stripped, shieldBroken: me.player.shield <= 0,
              fromX: event.x, fromZ: event.z, attackerId: sender.id, attackerName: fromName,
              weapon: THROWABLE_DEFS.emp.name, shieldDamage: stripped, hpDamage: 0,
            }]);
          }
        }
        if (dmg.vehicleDamage > 0 && me.player.mode.kind === 'driving') {
          const res = deps.sim.applyExternalVehicleDamage(1, fromName, dmg.vehicleDamage, event.x, event.z);
          deps.dispatchEvents(res.events);
          if (res.killed) deps.net.sendEvent({ k: 'kill', by: fromId, byName: fromName, w: THROWABLE_DEFS[event.tk].name });
        }
        if (dmg.damage > 0) {
          const res = deps.sim.applyExternalDamage(1, fromName, THROWABLE_DEFS[event.tk].name, dmg.damage, event.x, event.z);
          deps.dispatchEvents(res.events);
          if (res.killed) deps.net.sendEvent({ k: 'kill', by: fromId, byName: fromName, w: THROWABLE_DEFS[event.tk].name });
        }
      } else if (event.k === 'feat') {
        if (!sender) return;
        const lastFeat = incomingFeatTimes.get(fromId) ?? -Infinity;
        if (now - lastFeat < PVP_RULES.featCooldownMs) return;
        incomingFeatTimes.set(fromId, now);
        deps.onFootHud.pushFeed(`${fromName} · ${event.text}`, 'feat');
      }
    },
  };
}
