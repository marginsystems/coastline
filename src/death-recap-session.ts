import {
  buildDeathRecap,
  clearDamageLedger,
  computeKillCamPose,
  createDamageLedger,
  createKillCamState,
  pruneDamageLedger,
  recordIncomingDamage,
  resetKillCam,
  stepKillCam,
  triggerKillCam,
  type KillCamPose,
} from '../sim/death-recap.ts';
import { SIM_RULES, type CoastlineSim } from '../sim/game.ts';
import type { Controls } from './input.ts';
import { createDeathRecapHud } from './hud/death-recap-hud.ts';
import type { RemoteActorView } from './net-session.ts';
import { lookupLiveKillerPosition, resolveSimAttacker } from './death-recap-logic.ts';

export interface DeathRecapSessionDeps {
  readonly sim: CoastlineSim;
  readonly hudRoot: HTMLElement;
  readonly controls: Controls;
  readonly getRemotes: () => readonly RemoteActorView[];
}

export interface IncomingDamageInput {
  readonly attackerId: number;
  readonly attackerName: string;
  readonly weapon: string;
  readonly damage: number;
  readonly shieldDamage: number;
  readonly hpDamage: number;
  readonly headshot: boolean;
  readonly fromX?: number;
  readonly fromY?: number;
  readonly fromZ?: number;
}

export interface PlayerKillInput {
  readonly killerId: number;
  readonly killerName: string;
  readonly weapon: string;
  readonly headshot: boolean;
  readonly distanceMetres?: number;
  readonly fromX?: number;
  readonly fromY?: number;
  readonly fromZ?: number;
}

export interface VictimViewPose {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw?: number;
}

export interface DeathRecapSession {
  readonly timeScale: number;
  readonly active: boolean;
  readonly canManualRespawn: boolean;
  recordDamage(sample: IncomingDamageInput): void;
  onPlayerKilled(info: PlayerKillInput): void;
  step(rawDt: number): void;
  cameraPose(victimPose?: VictimViewPose): KillCamPose | null;
  reset(): void;
}

export function createDeathRecapSession(deps: DeathRecapSessionDeps): DeathRecapSession {
  const ledger = createDamageLedger();
  const killCam = createKillCamState();
  const hud = createDeathRecapHud(deps.hudRoot);
  let clock = 0;
  let wasAlive = true;

  hud.onRespawn(() => {
    const me = deps.sim.primaryHuman();
    if (!me.player.alive && killCam.canManualRespawn && deps.sim.mode === 'freeroam') {
      deps.controls.queueCommand({ kind: 'respawn' });
    }
  });

  const resetAll = (): void => {
    clearDamageLedger(ledger);
    resetKillCam(killCam);
    hud.reset();
  };

  return {
    get timeScale() {
      return killCam.phase === 'inactive' ? 1 : killCam.timeScale;
    },
    get active() {
      return killCam.phase !== 'inactive';
    },
    get canManualRespawn() {
      return killCam.phase === 'inactive' || killCam.canManualRespawn;
    },
    recordDamage(sample) {
      const me = deps.sim.primaryHuman().player;
      const resolved = resolveSimAttacker(
        deps.sim,
        sample.attackerId,
        sample.attackerName,
        sample.weapon,
        deps.getRemotes(),
        sample.fromX,
        sample.fromY,
        sample.fromZ,
      );
      const fromX = sample.fromX ?? resolved.livePos?.x;
      const fromY = sample.fromY ?? resolved.livePos?.y;
      const fromZ = sample.fromZ ?? resolved.livePos?.z;
      const dist = fromX !== undefined && fromZ !== undefined
        ? Math.round(Math.hypot(me.x - fromX, me.z - fromZ))
        : undefined;
      recordIncomingDamage(ledger, {
        attackerId: resolved.attackerId,
        attackerKey: resolved.attackerKey,
        attackerName: resolved.attackerName,
        attackerRole: resolved.attackerRole,
        attackerRank: resolved.attackerRank,
        source: resolved.source,
        weapon: sample.weapon,
        damage: sample.damage,
        shieldDamage: sample.shieldDamage,
        hpDamage: sample.hpDamage,
        headshot: sample.headshot,
        distanceMetres: dist,
        fromX,
        fromY,
        fromZ,
        time: clock,
      });
    },
    onPlayerKilled(info) {
      const me = deps.sim.primaryHuman().player;
      const resolved = resolveSimAttacker(
        deps.sim,
        info.killerId,
        info.killerName,
        info.weapon,
        deps.getRemotes(),
        info.fromX,
        info.fromY,
        info.fromZ,
      );
      const killerPos = resolved.livePos ?? (info.fromX !== undefined && info.fromZ !== undefined
        ? { x: info.fromX, y: info.fromY ?? deps.sim.world.groundAt(info.fromX, info.fromZ), z: info.fromZ }
        : null);
      const summary = buildDeathRecap(
        ledger,
        {
          killerId: resolved.attackerId,
          killerKey: resolved.attackerKey,
          killerName: resolved.attackerName,
          killerRole: resolved.attackerRole,
          killerRank: resolved.attackerRank,
          source: resolved.source,
          weapon: info.weapon,
          headshot: info.headshot,
          distanceMetres: info.distanceMetres,
          killerPos,
        },
        { x: me.x, y: me.y, z: me.z },
        clock,
      );
      const respawnSeconds = deps.sim.mode === 'freeroam' ? SIM_RULES.freeroamRespawnSeconds : 0;
      triggerKillCam(killCam, summary, respawnSeconds);
      if (typeof document !== 'undefined') document.exitPointerLock?.();
      hud.update(killCam, deps.sim.mode);
    },
    step(rawDt) {
      clock += rawDt;
      const me = deps.sim.primaryHuman();
      const alive = me.player.alive;
      if (alive) {
        if (!wasAlive || killCam.phase !== 'inactive') {
          resetAll();
        } else {
          pruneDamageLedger(ledger, clock);
        }
        wasAlive = true;
        return;
      }
      wasAlive = false;
      const livePos = lookupLiveKillerPosition(deps.sim, killCam.summary, deps.getRemotes());
      stepKillCam(killCam, rawDt, livePos);
      if (deps.sim.mode === 'freeroam') {
        killCam.respawnRemaining = Math.max(0, SIM_RULES.freeroamRespawnSeconds - me.respawnTimer);
      }
      hud.update(killCam, deps.sim.mode);
    },
    cameraPose(victimPose) {
      const me = deps.sim.primaryHuman().player;
      if (me.alive || killCam.phase === 'inactive') return null;
      const pos = victimPose ? { x: victimPose.x, y: victimPose.y, z: victimPose.z } : { x: me.x, y: me.y, z: me.z };
      const pose = computeKillCamPose(killCam, pos, victimPose?.yaw ?? me.yaw);
      return pose.active ? pose : null;
    },
    reset: resetAll,
  };
}
