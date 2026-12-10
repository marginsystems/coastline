import * as THREE from 'three';
import type { SimEvent } from '../sim/combat.ts';
import type { CoastlineSim } from '../sim/game.ts';
import { clamp, wrapAngle } from '../sim/math.ts';
import { WEAPONS } from '../sim/weapons.ts';
import { MIX, type GameAudio } from './audio/audio.ts';
import type { CombatSfx } from './audio/combat-sfx.ts';
import { POLICE_RADIOS, type ShotSound } from './audio/sounds.ts';
import type { HybridCamera } from './camera/hybrid-camera.ts';
import type { CharacterRigPool } from './character/character-view.ts';
import type { WorldFx } from './fx/world-fx.ts';
import type { DamageNumbers, DamageTier } from './hud/damage-numbers.ts';
import type { OnFootHud } from './hud/onfoot-hud.ts';
import type { RainlineHud } from './hud/rainline-hud.ts';
import type { Controls } from './input.ts';
import type { GarageSession } from './open-world/garage-session.ts';
import { PURSUIT_AUDIO } from './open-world/pursuit-audio.ts';
import type { TownActivity } from './world/open-world/town-activity.ts';

export interface SimEventSink {
  readonly sim: CoastlineSim;
  readonly fx: WorldFx;
  readonly rigPool: CharacterRigPool;
  readonly controls: Controls;
  readonly audio: GameAudio;
  readonly combatSfx: CombatSfx;
  readonly hud: RainlineHud;
  readonly onFootHud: OnFootHud;
  readonly damageNumbers: DamageNumbers;
  readonly garageSession: GarageSession;
  readonly cameraRig: HybridCamera;
  readonly activity: TownActivity;
  playVaried(group: string, pool: readonly ShotSound[], cooldown: number, baseVolume: number): boolean;
  onClearBuild(): void;
}

const muzzlePos = new THREE.Vector3();

export function dispatchSimEvents(events: readonly SimEvent[], s: SimEventSink): void {
  for (const evt of events) {
    if (evt.kind === 'shot') {
      const hp = s.sim.primaryHuman().player;
      let ox = evt.ox;
      let oy = evt.oy;
      let oz = evt.oz;
      if (evt.actorId === 1) {
        const rig = s.rigPool.getOrCreate(1);
        const def = WEAPONS[evt.weapon];
        rig.muzzleWorld(muzzlePos);
        if (muzzlePos.lengthSq() > 0.1) {
          ox = muzzlePos.x;
          oy = muzzlePos.y;
          oz = muzzlePos.z;
          s.fx.spawnMuzzleFlash(ox, oy, oz);
        }
        rig.kickGun(evt.weapon === 'shotgun' ? 0.14 : evt.weapon === 'sniper' ? 0.16 : 0.08);
        s.cameraRig.kickFov(evt.weapon === 'shotgun' ? 2.4 : evt.weapon === 'sniper' ? 3.2 : 0.75);
        s.controls.pitch = clamp(s.controls.pitch + def.recoilUp * 0.85, -1.32, 1.32);
        s.controls.yaw = wrapAngle(s.controls.yaw + (Math.random() - 0.5) * def.recoilSide * 1.1);
        s.onFootHud.kickCrosshair(evt.weapon === 'shotgun' ? 18 : 7.5);
      }
      s.fx.spawnTracer(ox, oy, oz, evt.tx, evt.ty, evt.tz, evt.headshot);
      s.fx.spawnImpactSparks(evt.tx, evt.ty, evt.tz, evt.hitActorId !== null ? 5 : 7, evt.hitActorId !== null ? 0xff6b5b : 0xffcf5c);
      s.combatSfx.playShot(evt.weapon, Math.hypot(ox - hp.x, oz - hp.z));
      if (evt.actorId === 1 && evt.hitActorId === null) {
        const def = WEAPONS[evt.weapon];
        const dx = evt.tx - evt.ox;
        const dy = evt.ty - evt.oy;
        const dz = evt.tz - evt.oz;
        const dist = Math.hypot(dx, dy, dz) || 1;
        const tHit = s.activity.shootTraffic(
          { x: evt.ox, y: evt.oy, z: evt.oz },
          { x: dx / dist, y: dy / dist, z: dz / dist },
          dist,
          def.damage,
        );
        if (tHit) {
          s.fx.spawnImpactSparks(tHit.x, tHit.y, tHit.z, tHit.destroyed ? 18 : 8, 0xffa53b);
          s.damageNumbers.spawn(`traffic-${Math.round(tHit.x)}-${Math.round(tHit.z)}`, tHit.x, tHit.y, tHit.z, def.damage, 'vehicle');
          s.combatSfx.playVehicleHit();
          if (tHit.destroyed) {
            s.fx.spawnExplosion(tHit.x, tHit.y + 0.5, tHit.z);
            s.combatSfx.playExplosion();
          }
        }
      }
    } else if (evt.kind === 'hit' && evt.shooterId === 1) {
      const tier: DamageTier = evt.kill
        ? (evt.headshot ? 'headKill' : 'kill')
        : evt.headshot
          ? 'head'
          : evt.shieldBroken
            ? 'shieldBreak'
            : evt.shieldHit
              ? 'shield'
              : 'body';
      s.damageNumbers.spawn(`actor-${evt.targetId}`, evt.x, evt.y, evt.z, evt.damage, tier);
      s.onFootHud.flashHit(evt.kill ? 'kill' : evt.headshot ? 'head' : 'body');
      s.combatSfx.playHit(evt.headshot, evt.kill);
      if (evt.shieldBroken) s.combatSfx.playShieldBreak();
    } else if (evt.kind === 'vehicle-hit' && evt.shooterId === 1) {
      s.damageNumbers.spawn(`veh-${evt.vehicleId}-${evt.copId ?? 0}`, evt.x, evt.y, evt.z, evt.damage, 'vehicle');
      s.fx.spawnImpactSparks(evt.x, evt.y, evt.z, evt.destroyed ? 18 : 9, 0xffb347);
      s.onFootHud.flashHit(evt.destroyed ? 'kill' : 'body');
      s.combatSfx.playVehicleHit();
    } else if (evt.kind === 'vehicle-explode') {
      s.fx.spawnExplosion(evt.x, evt.y, evt.z);
      s.combatSfx.playExplosion();
      s.cameraRig.shakeCar(0.75);
      s.hud.toast('Vehicle destroyed', 'best');
    } else if (evt.kind === 'player-damaged' && evt.targetId === 1) {
      s.onFootHud.flashDamaged(evt.shieldBroken);
      s.combatSfx.playPlayerHit();
      if (evt.shieldBroken) s.combatSfx.playShieldBreak();
    } else if (evt.kind === 'reload' && evt.actorId === 1) {
      s.combatSfx.playReload(evt.duration);
    } else if (evt.kind === 'kill') {
      s.onFootHud.pushFeed(`${evt.killerName} eliminated ${evt.victimName} (${evt.weapon})`);
      if (evt.killerId === 1) s.combatSfx.playHit(true, true);
    } else if (evt.kind === 'enter-vehicle' && evt.actorId === 1) {
      s.onClearBuild();
      document.exitPointerLock?.();
      s.audio.play('engine-start', MIX.engineStart);
    } else if (evt.kind === 'exit-vehicle' && evt.actorId === 1) {
      s.combatSfx.playDoor(true);
      s.controls.yaw = s.sim.primaryHuman().player.yaw;
    } else if (evt.kind === 'chest-opened') {
      s.combatSfx.playChest();
    } else if (evt.kind === 'pickup' && evt.actorId === 1) {
      s.hud.toast(`Picked up ${evt.label}`, 'good');
    } else if (evt.kind === 'drift-banked' && evt.actorId === 1) {
      s.audio.play('score-bank', 0.7);
      s.hud.driftBanked();
      const reward = s.garageSession.bankDrift(evt.points);
      s.hud.toast(`+${evt.points.toLocaleString('en-US')}${reward > 0 ? `  ·  +$${reward.toLocaleString('en-US')}` : ''}`, 'best');
    } else if (evt.kind === 'wanted') {
      s.audio.play('wanted-up', PURSUIT_AUDIO.wantedVolume);
      s.playVaried('police-radio', POLICE_RADIOS, PURSUIT_AUDIO.radioCooldownSeconds, PURSUIT_AUDIO.radioVolume);
      s.cameraRig.shakeCar(0.25);
      s.garageSession.flash(evt.level === 1 ? 'PULL OVER  ★' : `WANTED  ${'★'.repeat(evt.level)}`, 'wanted');
    } else if (evt.kind === 'escaped') {
      s.garageSession.flash('LOST THEM', 'clear');
    } else if (evt.kind === 'busted') {
      s.audio.play('drift-fail', 0.8);
      s.garageSession.flash('BUSTED', 'busted');
    } else if (evt.kind === 'supply-drop') {
      s.hud.toast(evt.stage === 'launched' ? 'Supply Drop incoming over Malibu' : 'Supply Drop touched down', 'best');
    } else if (evt.kind === 'build-placed') {
      s.combatSfx.playBuild();
    } else if (evt.kind === 'hammer' && evt.actorId === 1) {
      s.combatSfx.playHammer(evt.hit);
    }
  }
}
