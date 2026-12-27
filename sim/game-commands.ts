import { alertBot, CITY_LOCAL_TUNE, provokeBot, provokeBotsNear, type BotActor } from './bots.ts';
import { BOUNTY_RULES, recallVehicleNear } from './bounties.ts';
import { BUILD_GRID, computeBuildPreview, damageBuildPiece, findBuildPieceInFront, placeBuildPiece, type BuildState } from './building.ts';
import { createChassis } from './chassis.ts';
import { applyCombatDamage, fireActorWeapon, type CombatTarget, type SimEvent } from './combat.ts';
import { DT } from './clock.ts';
import { M } from './dmath.ts';
import { clamp } from './math.ts';
import { settleDriftScore } from './drift-score.ts';
import {
  ACTIVE_RELOAD,
  availableFireModes,
  computeShotBallistics,
  cycleFireMode,
  evaluateActiveReload,
  GUNPLAY_TUNE,
  resetGunplayForWeapon,
  SHELL_RELOAD,
  stepGunplay,
  stepShellReload,
} from './gunplay.ts';
import type { GameMode, HumanActor } from './game.ts';
import { BTN, type InputFrame } from './input.ts';
import { activeWeapon, clearReloadState, consumeThrowable, cycleThrowable, finishReload, pickQuickHeal, startReload, tryStartHeal } from './inventory.ts';
import { requestDownshift, requestUpshift, resetManualTransient, toggleTransmissionMode } from './manual-drive.ts';
import type { LootState } from './loot.ts';
import { launchPlayerRagdoll, MOVE } from './player.ts';
import type { Rng } from './rng.ts';
import type { Vec3 } from './vec.ts';
import { rarityDef, WEAPONS } from './weapons.ts';
import {
  blastInteriorProps,
  INTERIOR_PROP_BLAST,
  stepInteriorProps,
  type InteriorPropBlastInfo,
} from './world/interior-props.ts';
import {
  computeThrowVelocity,
  fragDamageFalloff,
  spawnThrowable,
  THROWABLE_DEFS,
  THROWABLE_SIM,
  type ThrowableSimEvent,
  type ThrowableState,
} from './throwables.ts';
import { carTuneFor } from './tuning.ts';
import { applyVehicleClassTune, vehicleMaxHp, type PlayerVehicleId } from './vehicle-catalog.ts';
import { fleetPoses, vehicleSurfaces } from './vehicle-surfaces.ts';
import { damageVehicle, detonateVehicle } from './vehicle-wreck.ts';
import { applyGaragePerformance, resetVehicleToRoad, swapVehicleClass, type Vehicle } from './vehicles.ts';
import { clearHeat, copWitnesses, reportCrime, type Police } from './world/police.ts';
import { blastWorldDoors } from './world/world-doors.ts';
import type { World } from './world.ts';

const THROW_ORIGIN = {
  eyeHeight: 1.48,
  crouchEyeHeight: 1.02,
  forwardOffset: 0.55,
  fragLaunchSpeed: 10.5,
  fragLaunchLift: 4.8,
  fragRagdollSeconds: 1.25,
  fragCopDamageDivisor: 55,
  witnessRange: 95,
} as const;

export interface CommandContext {
  readonly mode: GameMode;
  readonly humans: Map<number, HumanActor>;
  readonly vehicles: Vehicle[];
  readonly builds: BuildState;
  readonly throwables: ThrowableState;
  readonly police: Police;
  readonly world: World;
  readonly releaseHumanVehicle: (h: HumanActor) => void;
  readonly respawnFreeroamHuman: (h: HumanActor) => void;
}

export function resolveHumanTune(h: HumanActor): void {
  h.resolvedTune = applyVehicleClassTune(applyGaragePerformance(carTuneFor(h.tuneId), h.garageUpgrades), h.vehicleClass);
}

export function applyPlayerVehicleClass(
  h: HumanActor,
  vehicleId: PlayerVehicleId,
  vehicles: readonly Vehicle[],
  world: World,
): void {
  h.vehicleClass = vehicleId;
  resolveHumanTune(h);
  const drivenId = h.player.mode.kind === 'driving' ? h.player.mode.vehicleId : null;
  const targetId = drivenId ?? h.garageVehicleId ?? vehicles[0]?.id ?? null;
  const v = (targetId !== null ? vehicles.find((cand) => cand.id === targetId) : undefined) ?? vehicles[0];
  if (v) {
    h.garageVehicleId = v.id;
    swapVehicleClass(v, vehicleId, world);
    v.tune = h.resolvedTune;
    v.car.armorScale = h.resolvedTune.armorScale ?? 1;
    const poses = fleetPoses(vehicles);
    world.vehicleSurfaces = vehicleSurfaces(poses);
    world.phys?.syncVehicles(poses, drivenId, world.vehicleSurfaces);
  }
}

export function processHumanCommands(
  frames: ReadonlyMap<number, InputFrame>,
  events: SimEvent[],
  ctx: CommandContext,
): GameMode | null {
  let modeRequest: GameMode | null = null;
  for (const h of ctx.humans.values()) {
    const frame = frames.get(h.id) ?? { b: 0, yaw: h.player.yaw, pitch: h.player.pitch };
    const cmd = frame.cmd;
    if (!cmd) continue;
    if (cmd.kind === 'join-br' && ctx.mode !== 'br') modeRequest = 'br';
    if (cmd.kind === 'leave-br' && ctx.mode !== 'freeroam') modeRequest = 'freeroam';
    if (h.player.recovery > 0) continue;
    if (cmd.kind === 'respawn' && ctx.mode === 'freeroam' && !h.player.alive) {
      ctx.releaseHumanVehicle(h);
      ctx.respawnFreeroamHuman(h);
    } else if (cmd.kind === 'reset-car' && h.player.mode.kind === 'driving') {
      const vid = h.player.mode.vehicleId;
      const v = ctx.vehicles.find((cand) => cand.id === vid);
      if (v) {
        resetVehicleToRoad(v, ctx.world, ctx.vehicles);
        resetManualTransient(h.manualDrive, 0);
        events.push({ kind: 'vehicle-reset', actorId: h.id, vehicleId: v.id });
        const rd = settleDriftScore(h.drift, false);
        if (rd?.kind === 'fail') events.push({ kind: 'drift-failed', actorId: h.id, lost: rd.lost });
      }
    } else if (cmd.kind === 'recall-car' && h.player.mode.kind === 'on-foot' && h.player.alive && h.recallCooldown <= 0) {
      const target = (h.lastVehicleId !== null ? ctx.vehicles.find((cand) => cand.id === h.lastVehicleId) : undefined) ?? ctx.vehicles[0];
      const delivered = target !== undefined && recallVehicleNear(target, h.player.x, h.player.z, ctx.world, ctx.vehicles);
      if (delivered) h.recallCooldown = BOUNTY_RULES.recallCooldownSeconds;
      events.push({ kind: 'vehicle-recall', actorId: h.id, delivered });
    } else if (cmd.kind === 'quick-heal' && h.player.mode.kind === 'on-foot' && h.player.alive && !h.player.ragdoll) {
      const pick = pickQuickHeal(h.inv, h.player.hp, h.player.shield, MOVE.maxHp, MOVE.maxShield);
      if (pick) tryStartHeal(h.inv, pick, h.player.hp, h.player.shield, MOVE.maxHp, MOVE.maxShield);
    } else if (cmd.kind === 'repair' && h.player.mode.kind === 'driving') {
      const vid = h.player.mode.vehicleId;
      const v = ctx.vehicles.find((cand) => cand.id === vid);
      if (v) {
        v.hp = vehicleMaxHp(v.kind);
        v.car.damage = 0;
        v.car.structure = createChassis(v.kind);
        v.empStallTimer = 0;
        clearHeat(ctx.police, ctx.world.malibu, v.car);
      }
    } else if (cmd.kind === 'tune') {
      h.tuneId = cmd.tuneId;
      resolveHumanTune(h);
      const garageCar = h.garageVehicleId !== null ? ctx.vehicles.find((cand) => cand.id === h.garageVehicleId) : undefined;
      if (garageCar) {
        garageCar.tune = h.resolvedTune;
        garageCar.car.armorScale = h.resolvedTune.armorScale ?? 1;
      }
    } else if (cmd.kind === 'toggle-transmission' && h.player.mode.kind === 'driving') {
      const vid = h.player.mode.vehicleId;
      const v = ctx.vehicles.find((cand) => cand.id === vid);
      if (v) {
        const nextMode = toggleTransmissionMode(h.manualDrive, v.car.gear);
        events.push({ kind: 'manual-shift', actorId: h.id, action: 'mode', gear: h.manualDrive.gear, mode: nextMode });
      }
    } else if (cmd.kind === 'shift-up' && h.player.mode.kind === 'driving') {
      const vid = h.player.mode.vehicleId;
      const v = ctx.vehicles.find((cand) => cand.id === vid);
      if (v && (v.empStallTimer ?? 0) <= 0 && v.car.forwardSpeed >= -0.5) {
        const res = requestUpshift(h.manualDrive, v.car.rpm);
        if (res.shifted) {
          events.push({ kind: 'manual-shift', actorId: h.id, action: res.perfect ? 'perfect' : 'up', gear: h.manualDrive.gear, mode: h.manualDrive.mode });
        }
      }
    } else if (cmd.kind === 'shift-down' && h.player.mode.kind === 'driving') {
      const vid = h.player.mode.vehicleId;
      const v = ctx.vehicles.find((cand) => cand.id === vid);
      if (v && (v.empStallTimer ?? 0) <= 0 && v.car.forwardSpeed >= -0.5) {
        const res = requestDownshift(h.manualDrive, v.car.forwardSpeed);
        if (res.shifted) {
          events.push({ kind: 'manual-shift', actorId: h.id, action: 'down', gear: h.manualDrive.gear, mode: h.manualDrive.mode });
        } else if (res.overrevBlocked) {
          events.push({ kind: 'manual-shift', actorId: h.id, action: 'blocked', gear: h.manualDrive.gear, mode: h.manualDrive.mode });
        }
      }
    } else if (cmd.kind === 'place-build' && h.player.mode.kind === 'on-foot' && h.player.alive) {
      if (h.materials >= BUILD_GRID.materialCost) {
        const preview = computeBuildPreview(cmd.buildKind, h.player.x, h.player.y, h.player.z, h.player.yaw, cmd.rotSteps, ctx.world, ctx.builds, ctx.vehicles);
        const placed = placeBuildPiece(ctx.builds, preview, h.id);
        if (placed) {
          h.materials -= BUILD_GRID.materialCost;
          h.hammerSwingTimer = 0.28;
          events.push({ kind: 'build-placed', pieceId: placed.id });
        }
      }
    } else if (cmd.kind === 'hammer-swing' && h.player.mode.kind === 'on-foot' && h.player.alive && h.hammerSwingTimer <= 0) {
      h.hammerSwingTimer = 0.36;
      const cp = M.cos(h.player.pitch);
      const dir = { x: M.sin(h.player.yaw) * cp, y: M.sin(h.player.pitch), z: M.cos(h.player.yaw) * cp };
      const hitPiece = findBuildPieceInFront(ctx.builds, { x: h.player.x, y: h.player.y + BUILD_GRID.hammerEyeHeight, z: h.player.z }, dir, BUILD_GRID.hammerReach);
      if (hitPiece) {
        const broken = damageBuildPiece(ctx.builds, hitPiece.id, BUILD_GRID.hammerDamage, ctx.world);
        h.materials += BUILD_GRID.harvestReward;
        if (broken) events.push({ kind: 'build-broken', pieceId: hitPiece.id });
        events.push({ kind: 'hammer', actorId: h.id, hit: true });
      } else {
        h.materials += 6;
        events.push({ kind: 'hammer', actorId: h.id, hit: false });
      }
    } else if (cmd.kind === 'cycle-fire-mode' && h.player.mode.kind === 'on-foot' && h.player.alive) {
      const w = activeWeapon(h.inv);
      if (w && availableFireModes(w.id).length > 1) {
        h.gunplay.fireMode = cycleFireMode(w.id, h.gunplay.fireMode);
        h.gunplay.burstRemaining = 0;
        h.gunplay.burstTimer = 0;
      }
    } else if (cmd.kind === 'cycle-throwable' && h.player.mode.kind === 'on-foot' && h.player.alive) {
      cycleThrowable(h.inv);
    } else if (cmd.kind === 'throw-grenade' && h.player.mode.kind === 'on-foot' && h.player.alive && !h.player.ragdoll && !h.player.swimming) {
      if (ctx.throwables.projectiles.length < THROWABLE_SIM.maxActive && consumeThrowable(h.inv, cmd.throwable)) {
        const eyeY = h.player.y + (h.player.crouched ? THROW_ORIGIN.crouchEyeHeight : THROW_ORIGIN.eyeHeight);
        const fx = M.sin(frame.yaw);
        const fz = M.cos(frame.yaw);
        const wallDist = ctx.world.shotRayDist({ x: h.player.x, y: eyeY, z: h.player.z }, { x: fx, y: 0, z: fz }, THROW_ORIGIN.forwardOffset + 0.16);
        const reach = Math.max(0.05, Math.min(THROW_ORIGIN.forwardOffset, wallDist - 0.16));
        const origin = {
          x: h.player.x + fx * reach,
          y: eyeY,
          z: h.player.z + fz * reach,
        };
        const vel = computeThrowVelocity(frame.yaw, frame.pitch, cmd.throwable, h.player.vx, h.player.vz);
        spawnThrowable(ctx.throwables, h.id, h.name, cmd.throwable, origin, vel, cmd.cookSeconds);
        h.inv.using = null;
        events.push({
          kind: 'throwable-thrown',
          actorId: h.id,
          throwable: cmd.throwable,
          x: origin.x,
          y: origin.y,
          z: origin.z,
          vx: vel.x,
          vy: vel.y,
          vz: vel.z,
          cookSeconds: cmd.cookSeconds,
        });
      }
    }
  }
  return modeRequest;
}

export interface ThrowableResolveContext {
  readonly mode: GameMode;
  readonly targets: readonly CombatTarget[];
  readonly bots: readonly BotActor[];
  readonly vehicles: readonly Vehicle[];
  readonly builds: BuildState;
  readonly police: Police;
  readonly loot: LootState;
  readonly world: World;
  readonly onEliminated: (killerId: number, victimId: number) => void;
}

export function resolveThrowableEvents(
  throwEvents: readonly ThrowableSimEvent[],
  events: SimEvent[],
  ctx: ThrowableResolveContext,
): void {
  for (const te of throwEvents) {
    if (te.kind === 'throwable-bounce') {
      events.push({
        kind: 'throwable-bounce',
        throwable: te.throwable,
        x: te.x,
        y: te.y,
        z: te.z,
        speed: te.speed,
        surface: te.surface,
      });
      continue;
    }
    events.push({
      kind: 'throwable-detonate',
      ownerId: te.ownerId,
      throwable: te.throwable,
      x: te.x,
      y: te.y,
      z: te.z,
      radius: te.radius,
    });
    if (te.throwable === 'frag') {
      const def = THROWABLE_DEFS.frag;
      for (const target of ctx.targets) {
        if (!target.player.alive || target.player.recovery > 0) continue;
        const dx = target.player.x - te.x;
        const dy = target.player.y + 0.9 - te.y;
        const dz = target.player.z - te.z;
        const dist = M.hypot(M.hypot(dx, dz), dy);
        const dmg = fragDamageFalloff(dist, def.blastRadius, def.maxActorDamage);
        if (dmg <= 0) continue;
        const res = applyCombatDamage(
          te.ownerId, te.ownerName, target, dmg, def.name, false,
          ctx.vehicles, ctx.loot, ctx.onEliminated, events, te.x, te.z, false, ctx.world,
        );
        if (target.player.mode.kind === 'on-foot') {
          const hd = M.hypot(dx, dz);
          const nx = hd > 1e-3 ? dx / hd : 0;
          const nz = hd > 1e-3 ? dz / hd : 1;
          const share = Math.max(0.25, 1 - dist / def.blastRadius);
          launchPlayerRagdoll(
            target.player,
            nx * THROW_ORIGIN.fragLaunchSpeed * share,
            THROW_ORIGIN.fragLaunchLift * share,
            nz * THROW_ORIGIN.fragLaunchSpeed * share,
            res.killed ? 2.2 : THROW_ORIGIN.fragRagdollSeconds,
          );
        }
        const hitBot = ctx.bots.find((b) => b.id === target.id);
        if (hitBot) {
          if (ctx.mode === 'freeroam') provokeBot(hitBot, te.x, te.z);
          else alertBot(hitBot, te.x, te.z);
        }
      }
      if (ctx.mode === 'freeroam' && !ctx.bots.some((b) => b.id === te.ownerId)) {
        provokeBotsNear(ctx.bots, te.x, te.z, CITY_LOCAL_TUNE.gunshotProvokeRange);
      }
      const wreckScene = {
        vehicles: ctx.vehicles,
        targets: ctx.targets,
        world: ctx.world,
        loot: ctx.loot,
        onEliminated: ctx.onEliminated,
        events,
      };
      for (const v of ctx.vehicles) {
        if (v.hp <= 0) continue;
        const dist = M.hypot(M.hypot(v.car.x - te.x, v.car.z - te.z), v.air.y + 0.7 - te.y);
        const vDmg = fragDamageFalloff(dist, def.blastRadius, def.maxVehicleDamage);
        if (vDmg <= 0) continue;
        const destroyed = damageVehicle(v, vDmg);
        events.push({
          kind: 'vehicle-hit',
          shooterId: te.ownerId,
          vehicleId: v.id,
          copId: null,
          damage: vDmg,
          x: v.car.x,
          y: v.air.y + 0.8,
          z: v.car.z,
          destroyed,
        });
        if (destroyed) detonateVehicle(v, te.x, te.z, { id: te.ownerId, name: te.ownerName }, wreckScene);
      }
      for (let i = ctx.builds.pieces.length - 1; i >= 0; i--) {
        const bp = ctx.builds.pieces[i];
        if (!bp) continue;
        const dist = M.hypot(M.hypot(bp.x - te.x, bp.z - te.z), bp.y + 1.2 - te.y);
        const bDmg = fragDamageFalloff(dist, def.blastRadius, def.maxBuildDamage);
        if (bDmg <= 0) continue;
        const broken = damageBuildPiece(ctx.builds, bp.id, bDmg, ctx.world);
        events.push({ kind: 'build-hit', shooterId: te.ownerId, pieceId: bp.id, damage: bDmg, x: bp.x, y: bp.y + 1.2, z: bp.z, broken });
        if (broken) events.push({ kind: 'build-broken', pieceId: bp.id });
      }
      blastInteriorProps(ctx.world.malibu.interiorProps, te.x, te.y, te.z, def.blastRadius, 11, def.maxActorDamage, te.ownerId);
      blastWorldDoors(ctx.world.malibu, te.x, te.y, te.z, def.blastRadius, events);
      if (ctx.mode === 'freeroam') {
        let hitCop = false;
        let wreckedCop = false;
        for (const cop of ctx.police.cops) {
          if (cop.mode === 'wrecked') continue;
          const dist = M.hypot(cop.x - te.x, cop.z - te.z);
          const cDmg = fragDamageFalloff(dist, def.blastRadius, def.maxVehicleDamage);
          if (cDmg <= 0) continue;
          hitCop = true;
          cop.health -= Math.max(1, Math.round(cDmg / THROW_ORIGIN.fragCopDamageDivisor));
          const wrecked = cop.health <= 0;
          if (wrecked) {
            cop.mode = 'wrecked';
            cop.wreckSeconds = 0;
            wreckedCop = true;
            events.push({ kind: 'cop-wrecked', x: cop.x, y: ctx.world.groundAt(cop.x, cop.z), z: cop.z });
          }
          events.push({
            kind: 'vehicle-hit',
            shooterId: te.ownerId,
            vehicleId: 0,
            copId: cop.id,
            damage: cDmg,
            x: cop.x,
            y: ctx.world.groundAt(cop.x, cop.z) + 0.8,
            z: cop.z,
            destroyed: wrecked,
          });
        }
        if (te.ownerId === 1 && (hitCop || wreckedCop || copWitnesses(ctx.police, te.x, te.z, THROW_ORIGIN.witnessRange))) {
          const crime = reportCrime(ctx.police, wreckedCop ? 'wrecked-cop' : hitCop ? 'hit-cop' : 'hit-traffic', true);
          if (crime?.kind === 'wanted') events.push({ kind: 'wanted', level: crime.level });
        }
      }
    } else if (te.throwable === 'emp') {
      const def = THROWABLE_DEFS.emp;
      for (const target of ctx.targets) {
        if (!target.player.alive || target.player.recovery > 0 || target.player.shield <= 0) continue;
        const dist = M.hypot(M.hypot(target.player.x - te.x, target.player.z - te.z), target.player.y + 0.9 - te.y);
        const strip = fragDamageFalloff(dist, def.empRadius, def.maxShieldDamage);
        if (strip <= 0) continue;
        const taken = Math.min(target.player.shield, strip);
        target.player.shield = Math.max(0, target.player.shield - taken);
        const broken = taken > 0 && target.player.shield === 0;
        if (target.id !== te.ownerId) {
          events.push({
            kind: 'hit',
            shooterId: te.ownerId,
            targetId: target.id,
            damage: taken,
            headshot: false,
            shieldHit: true,
            shieldBroken: broken,
            kill: false,
            x: target.player.x,
            y: target.player.y + 1.2,
            z: target.player.z,
          });
        }
        events.push({
          kind: 'player-damaged',
          targetId: target.id,
          damage: taken,
          shieldBroken: broken,
          fromX: te.x,
          fromZ: te.z,
        });
        const hitBot = ctx.bots.find((b) => b.id === target.id);
        if (hitBot) {
          if (ctx.mode === 'freeroam') provokeBot(hitBot, te.x, te.z);
          else alertBot(hitBot, te.x, te.z);
        }
      }
      if (ctx.mode === 'freeroam' && !ctx.bots.some((b) => b.id === te.ownerId)) {
        provokeBotsNear(ctx.bots, te.x, te.z, CITY_LOCAL_TUNE.gunshotProvokeRange);
      }
      for (const v of ctx.vehicles) {
        if (v.hp <= 0) continue;
        const dist = M.hypot(v.car.x - te.x, v.car.z - te.z);
        if (dist > def.empRadius) continue;
        v.empStallTimer = Math.max(v.empStallTimer ?? 0, def.vehicleStallSeconds);
        v.car.boost = 0;
        events.push({
          kind: 'emp-stall',
          vehicleId: v.id,
          copId: null,
          duration: def.vehicleStallSeconds,
          x: v.car.x,
          y: v.air.y,
          z: v.car.z,
        });
      }
      if (ctx.mode === 'freeroam') {
        let stalledCop = false;
        for (const cop of ctx.police.cops) {
          if (cop.mode === 'wrecked') continue;
          const dist = M.hypot(cop.x - te.x, cop.z - te.z);
          if (dist > def.empRadius) continue;
          cop.empStallSeconds = Math.max(cop.empStallSeconds ?? 0, def.vehicleStallSeconds);
          stalledCop = true;
          events.push({
            kind: 'emp-stall',
            vehicleId: 0,
            copId: cop.id,
            duration: def.vehicleStallSeconds,
            x: cop.x,
            y: ctx.world.groundAt(cop.x, cop.z),
            z: cop.z,
          });
        }
        if (te.ownerId === 1 && stalledCop) {
          const crime = reportCrime(ctx.police, 'hit-cop', true);
          if (crime?.kind === 'wanted') events.push({ kind: 'wanted', level: crime.level });
        }
      }
    }
  }
}

export function stepHumanReload(h: HumanActor, frame: InputFrame, events: SimEvent[]): void {
  const p = h.player;
  const reloadingBefore = h.inv.reloading > 0;
  let completed = false;
  if (h.inv.reloading > 0) {
    const curW = activeWeapon(h.inv);
    if (!p.alive || p.mode.kind !== 'on-foot' || !curW) {
      clearReloadState(h.inv);
    } else if (h.inv.shellReloading && curW.id === 'shotgun') {
      const def = WEAPONS.shotgun;
      const rMult = Math.max(0.5, rarityDef(curW.rarity).reloadMult);
      const sh = stepShellReload(h.inv.reloading, curW.mag, def.mag, h.inv.ammo[def.ammo], DT / rMult);
      if (sh.shellsLoaded > 0) {
        curW.mag += sh.shellsLoaded;
        h.inv.ammo[def.ammo] -= sh.shellsLoaded;
        events.push({ kind: 'reload-shell', actorId: h.id });
      }
      if (sh.done) {
        clearReloadState(h.inv);
        completed = true;
      } else {
        h.inv.reloading = sh.timer;
        if (sh.shellsLoaded > 0) h.inv.reloadTotal = SHELL_RELOAD.perShellSec;
      }
    } else {
      h.inv.reloading -= DT;
      if (h.inv.reloading <= 0) {
        finishReload(h.inv);
        completed = true;
      }
    }
  }
  if ((frame.b & BTN.RELOAD_P) !== 0 && p.mode.kind === 'on-foot' && p.alive && !p.ragdoll) {
    if (h.inv.reloading > 0 && !h.inv.shellReloading && h.inv.reloadTotal > 0) {
      const prog = 1 - h.inv.reloading / h.inv.reloadTotal;
      const verdict = evaluateActiveReload(prog, Boolean(h.inv.activeReloadAttempted));
      if (verdict === 'perfect') {
        h.inv.activeReloadAttempted = true;
        h.inv.activeReloadResult = 'perfect';
        h.inv.reloading *= ACTIVE_RELOAD.perfectRemainScale;
        events.push({ kind: 'active-reload', actorId: h.id, perfect: true });
      } else if (verdict === 'jam') {
        h.inv.activeReloadAttempted = true;
        h.inv.activeReloadResult = 'jam';
        h.inv.reloading += ACTIVE_RELOAD.jamPenaltySec;
        h.inv.reloadTotal += ACTIVE_RELOAD.jamPenaltySec;
        events.push({ kind: 'active-reload', actorId: h.id, perfect: false });
      }
    } else if (startReload(h.inv, true)) {
      const w = activeWeapon(h.inv);
      if (w && !h.inv.shellReloading) events.push({ kind: 'reload', actorId: h.id, weapon: w.id, duration: h.inv.reloadTotal });
    }
  }
  if (reloadingBefore && !completed && h.inv.reloading <= 0) {
    events.push({ kind: 'reload-cancel', actorId: h.id });
  }
}

export interface HumanFireContext {
  readonly mode: GameMode;
  readonly brElapsed: number;
  readonly brGraceSeconds: number;
  readonly witnessRange: number;
  readonly targets: () => CombatTarget[];
  readonly bots: readonly BotActor[];
  readonly vehicles: readonly Vehicle[];
  readonly builds: BuildState;
  readonly police: Police;
  readonly loot: LootState;
  readonly world: World;
  readonly rng: Rng;
  readonly isOfficer: (id: number, target?: CombatTarget) => boolean;
  readonly remoteShotClip: ((origin: Vec3, dir: Vec3, maxDist: number) => number | null) | null;
  readonly onEliminated: (killerId: number, victimId: number) => void;
}

export function stepHumanFire(h: HumanActor, frame: InputFrame, events: SimEvent[], ctx: HumanFireContext): void {
  const p = h.player;
  const activeW = activeWeapon(h.inv);
  if (activeW && h.gunplay.weaponId !== activeW.id) resetGunplayForWeapon(h.gunplay, activeW.id);
  const adsHeld = (frame.b & BTN.ADS) !== 0 && h.inv.reloading <= 0 && activeW !== null;
  const holdBreath = (frame.b & BTN.SPRINT) !== 0;
  const canShoot = activeW && p.chute === 'none' && !p.swimming && !p.mantle && (ctx.mode === 'freeroam' || ctx.brElapsed >= ctx.brGraceSeconds);
  if (!canShoot || !activeW || h.inv.reloading > 0) h.gunplay.burstRemaining = 0;
  if (canShoot && activeW && activeW.id === 'shotgun' && h.inv.shellReloading && activeW.mag > 0 && h.inv.cooldown <= 0 && (frame.b & BTN.FIRE_P) !== 0) {
    clearReloadState(h.inv);
    events.push({ kind: 'reload-cancel', actorId: h.id });
  }
  if (canShoot && activeW && h.gunplay.fireMode === 'burst' && (frame.b & BTN.FIRE_P) !== 0 && h.gunplay.burstRemaining <= 0 && h.inv.cooldown <= 0 && h.inv.reloading <= 0) {
    h.gunplay.burstRemaining = GUNPLAY_TUNE.burstCount;
    h.gunplay.burstTimer = 0;
  }
  const trigger = activeW
    ? h.gunplay.fireMode === 'auto'
      ? (frame.b & BTN.FIRE) !== 0
      : h.gunplay.fireMode === 'burst'
        ? (h.gunplay.burstRemaining > 0 && h.gunplay.burstTimer <= 0)
        : (frame.b & BTN.FIRE_P) !== 0
    : false;
  let firedThisTick = false;
  if (canShoot && trigger && activeW) {
    if (activeW.mag <= 0 && h.inv.reloading <= 0) {
      h.gunplay.burstRemaining = 0;
      if (startReload(h.inv, true)) {
        if (!h.inv.shellReloading) events.push({ kind: 'reload', actorId: h.id, weapon: activeW.id, duration: h.inv.reloadTotal });
      } else if ((frame.b & BTN.FIRE_P) !== 0) {
        events.push({ kind: 'dry-fire', actorId: h.id });
      }
    } else if (h.inv.cooldown <= 0 && h.inv.reloading <= 0) {
      const eventsBeforeShot = events.length;
      const bal = computeShotBallistics(
        h.gunplay, activeW.id,
        { ads: adsHeld, moving: M.hypot(p.vx, p.vz) > 0.35, crouched: p.crouched, airborne: !p.grounded, fireMode: h.gunplay.fireMode },
        () => ctx.rng.next(),
      );
      const fired = fireActorWeapon(
        h, ctx.targets(), adsHeld, h.gunplay.bloom, ctx.world, ctx.rng, ctx.vehicles, ctx.mode === 'freeroam' ? ctx.police.cops : [], ctx.loot, ctx.onEliminated, events,
        { shoulderLeft: (frame.b & BTN.SHOULDER_L) !== 0, recoilPitch: h.recoilPitch + h.swayPitch, recoilYaw: h.recoilYaw + h.swayYaw, spreadOverride: bal.spreadRad }, ctx.builds,
        h.id === 1 ? ctx.remoteShotClip : null,
        ctx.mode === 'freeroam' ? (target) => ctx.bots.some((bot) => bot === target) || ctx.isOfficer(target.id, target) : undefined,
      );
      if (fired) {
        firedThisTick = true;
        h.recoilPitch = Math.min(0.32, h.recoilPitch + bal.kickPitch);
        h.recoilYaw = clamp(h.recoilYaw + bal.kickYaw, -0.14, 0.14);
        if (h.gunplay.fireMode === 'burst' && h.gunplay.burstRemaining > 0) {
          h.gunplay.burstRemaining--;
          if (h.gunplay.burstRemaining > 0) {
            h.inv.cooldown = GUNPLAY_TUNE.burstIntervalSec;
            h.gunplay.burstTimer = GUNPLAY_TUNE.burstIntervalSec;
          } else {
            h.inv.cooldown = WEAPONS[activeW.id].interval + GUNPLAY_TUNE.burstCooldownBonusSec;
          }
        }
        if (activeW.mag <= 0 && startReload(h.inv, true)) {
          h.gunplay.burstRemaining = 0;
          if (!h.inv.shellReloading) events.push({ kind: 'reload', actorId: h.id, weapon: activeW.id, duration: h.inv.reloadTotal });
        }
        let hitCop = false;
        let copWrecked = false;
        let hitCivilian = false;
        for (let ei = eventsBeforeShot; ei < events.length; ei++) {
          const ev = events[ei];
          if (ev?.kind === 'hit') {
            const hitBot = ctx.bots.find((b) => b.id === ev.targetId);
            if (hitBot) {
              if (ctx.mode === 'freeroam') {
                provokeBot(hitBot, p.x, p.z);
                provokeBotsNear(ctx.bots, hitBot.player.x, hitBot.player.z, CITY_LOCAL_TUNE.attackProvokeRange);
              } else {
                alertBot(hitBot, p.x, p.z);
              }
            } else if (ctx.isOfficer(ev.targetId)) hitCop = true;
          } else if (ev?.kind === 'vehicle-hit') {
            if (ev.copId !== null) hitCop = true;
            else hitCivilian = true;
          } else if (ev?.kind === 'cop-wrecked') {
            copWrecked = true;
          }
        }
        if (ctx.mode === 'freeroam') {
          provokeBotsNear(ctx.bots, p.x, p.z, CITY_LOCAL_TUNE.gunshotProvokeRange);
        }
        if (ctx.mode === 'freeroam' && copWrecked) {
          h.cash += BOUNTY_RULES.copTakedownReward;
          events.push({ kind: 'cash', actorId: h.id, delta: BOUNTY_RULES.copTakedownReward, reason: 'Cruiser Takedown' });
        }
        if (ctx.mode === 'freeroam' && (copWrecked || hitCop || hitCivilian)) {
          const seen = copWrecked || hitCop || copWitnesses(ctx.police, p.x, p.z, ctx.witnessRange);
          const crime = reportCrime(ctx.police, copWrecked ? 'wrecked-cop' : hitCop ? 'hit-cop' : 'hit-traffic', seen);
          if (crime?.kind === 'wanted') events.push({ kind: 'wanted', level: crime.level });
        }
      }
    }
  }
  const gpStep = stepGunplay(h.gunplay, activeW?.id ?? 'ar', DT, adsHeld, holdBreath, firedThisTick);
  h.bloom = h.gunplay.bloom;
  h.swayPitch = gpStep.swayPitch;
  h.swayYaw = gpStep.swayYaw;
}

function applyInteriorPropBlast(
  blast: InteriorPropBlastInfo,
  events: SimEvent[],
  ctx: ThrowableResolveContext,
): void {
  const attacker = ctx.targets.find((t) => t.id === blast.attackerId);
  const attackerName = attacker?.name ?? 'Explosion';
  for (const target of ctx.targets) {
    if (!target.player.alive || target.player.recovery > 0) continue;
    const dx = target.player.x - blast.x;
    const dy = target.player.y + 0.9 - blast.y;
    const dz = target.player.z - blast.z;
    const dist = M.hypot(M.hypot(dx, dz), dy);
    const dmg = fragDamageFalloff(dist, blast.radius, blast.maxDamage);
    if (dmg <= 0) continue;
    const res = applyCombatDamage(
      blast.attackerId, attackerName, target, dmg, 'Explosion', false,
      ctx.vehicles, ctx.loot, ctx.onEliminated, events, blast.x, blast.z, false, ctx.world, false, blast.y,
    );
    if (target.player.mode.kind === 'on-foot') {
      const hd = M.hypot(dx, dz);
      const nx = hd > 1e-3 ? dx / hd : 0;
      const nz = hd > 1e-3 ? dz / hd : 1;
      const share = Math.max(0.25, 1 - dist / blast.radius);
      launchPlayerRagdoll(
        target.player,
        nx * THROW_ORIGIN.fragLaunchSpeed * share,
        THROW_ORIGIN.fragLaunchLift * share,
        nz * THROW_ORIGIN.fragLaunchSpeed * share,
        res.killed ? 2.2 : THROW_ORIGIN.fragRagdollSeconds,
      );
    }
    const hitBot = ctx.bots.find((b) => b.id === target.id);
    if (hitBot) {
      if (ctx.mode === 'freeroam') provokeBot(hitBot, blast.x, blast.z);
      else alertBot(hitBot, blast.x, blast.z);
    }
  }
  const wreckScene = {
    vehicles: ctx.vehicles,
    targets: ctx.targets,
    world: ctx.world,
    loot: ctx.loot,
    onEliminated: ctx.onEliminated,
    events,
  };
  let hitCivilian = false;
  for (const v of ctx.vehicles) {
    if (v.hp <= 0) continue;
    const dist = M.hypot(M.hypot(v.car.x - blast.x, v.car.z - blast.z), v.air.y + 0.7 - blast.y);
    const vDmg = Math.round(fragDamageFalloff(dist, blast.radius, INTERIOR_PROP_BLAST.vehicleDamage));
    if (vDmg <= 0) continue;
    hitCivilian = true;
    const destroyed = damageVehicle(v, vDmg);
    events.push({
      kind: 'vehicle-hit',
      shooterId: blast.attackerId,
      vehicleId: v.id,
      copId: null,
      damage: vDmg,
      x: v.car.x,
      y: v.air.y + 0.8,
      z: v.car.z,
      destroyed,
    });
    if (destroyed) detonateVehicle(v, blast.x, blast.z, { id: blast.attackerId, name: attackerName }, wreckScene);
  }
  for (let i = ctx.builds.pieces.length - 1; i >= 0; i--) {
    const bp = ctx.builds.pieces[i];
    if (!bp) continue;
    const dist = M.hypot(M.hypot(bp.x - blast.x, bp.z - blast.z), bp.y + 1.2 - blast.y);
    const bDmg = Math.round(fragDamageFalloff(dist, blast.radius, INTERIOR_PROP_BLAST.buildDamage));
    if (bDmg <= 0) continue;
    const broken = damageBuildPiece(ctx.builds, bp.id, bDmg, ctx.world);
    events.push({ kind: 'build-hit', shooterId: blast.attackerId, pieceId: bp.id, damage: bDmg, x: bp.x, y: bp.y + 1.2, z: bp.z, broken });
    if (broken) events.push({ kind: 'build-broken', pieceId: bp.id });
  }
  if (ctx.mode === 'freeroam') {
    let hitCop = false;
    let wreckedCop = false;
    for (const cop of ctx.police.cops) {
      if (cop.mode === 'wrecked') continue;
      const dist = M.hypot(cop.x - blast.x, cop.z - blast.z);
      const cDmg = Math.round(fragDamageFalloff(dist, blast.radius, INTERIOR_PROP_BLAST.vehicleDamage));
      if (cDmg <= 0) continue;
      hitCop = true;
      cop.health = Math.max(0, cop.health - Math.max(1, Math.round(cDmg / INTERIOR_PROP_BLAST.copDamageDivisor)));
      const destroyed = cop.health <= 0;
      if (destroyed) {
        cop.mode = 'wrecked';
        cop.speed = 0;
        cop.wreckSeconds = 0;
        wreckedCop = true;
      }
      const cy = ctx.world.groundAt(cop.x, cop.z);
      events.push({ kind: 'vehicle-hit', shooterId: blast.attackerId, vehicleId: -1, copId: cop.id, damage: cDmg, x: cop.x, y: cy + 0.8, z: cop.z, destroyed });
      if (destroyed) events.push({ kind: 'cop-wrecked', x: cop.x, y: cy, z: cop.z });
    }
    if (blast.attackerId === 1 && (hitCop || wreckedCop || (hitCivilian && copWitnesses(ctx.police, blast.x, blast.z, THROW_ORIGIN.witnessRange)))) {
      const crime = reportCrime(ctx.police, wreckedCop ? 'wrecked-cop' : hitCop ? 'hit-cop' : 'hit-traffic', true);
      if (crime?.kind === 'wanted') events.push({ kind: 'wanted', level: crime.level });
    }
  }
}

export function stepWorldInteriorProps(
  dt: number,
  events: SimEvent[],
  ctx: ThrowableResolveContext,
): void {
  stepInteriorProps(ctx.world.malibu.interiorProps, ctx.world.pushCircleOut, dt, events, (blast) => {
    blastWorldDoors(ctx.world.malibu, blast.x, blast.y, blast.z, blast.radius, events);
    applyInteriorPropBlast(blast, events, ctx);
  });
}
