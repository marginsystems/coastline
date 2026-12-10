import * as THREE from 'three';
import type { SimEvent } from '../sim/combat.ts';
import type { CoastlineSim } from '../sim/game.ts';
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
import type { OpenWorldVenue } from './world/open-world/venue.ts';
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
  readonly breakFacadeGlass: OpenWorldVenue['breakFacadeGlass'];
  playVaried(group: string, pool: readonly ShotSound[], cooldown: number, baseVolume: number): boolean;
  onClearBuild(): void;
}

const muzzlePos = new THREE.Vector3();

const SHOT_KICK = {
  shotgun: { gun: 0.14, fov: 2.4, crosshair: 18 },
  sniper: { gun: 0.16, fov: 3.2, crosshair: 7.5 },
  standard: { gun: 0.08, fov: 0.75, crosshair: 7.5 },
} as const;

export function dispatchSimEvents(events: readonly SimEvent[], s: SimEventSink): void {
  for (const evt of events) {
    if (evt.kind === 'shot' || evt.kind === 'weapon-fired') {
      let ox = evt.ox;
      let oy = evt.oy;
      let oz = evt.oz;
      if (evt.actorId === 1) {
        const rig = s.rigPool.getOrCreate(1);
        rig.muzzleWorld(muzzlePos);
        if (muzzlePos.lengthSq() > 0.1) {
          ox = muzzlePos.x;
          oy = muzzlePos.y;
          oz = muzzlePos.z;
          if (evt.kind === 'weapon-fired') s.fx.spawnMuzzleFlash(ox, oy, oz);
        }
        if (evt.kind === 'weapon-fired') {
          const kick = evt.weapon === 'shotgun' || evt.weapon === 'sniper' ? SHOT_KICK[evt.weapon] : SHOT_KICK.standard;
          rig.kickGun(kick.gun);
          s.cameraRig.kickFov(kick.fov);
          s.onFootHud.kickCrosshair(kick.crosshair);
        }
      }
      if (evt.kind === 'weapon-fired') {
        const listener = s.sim.primaryHuman().player;
        s.combatSfx.playShot(evt.weapon, Math.hypot(ox - listener.x, oz - listener.z));
        continue;
      }
      let trafficHit: ReturnType<TownActivity['shootTraffic']> = null;
      const def = WEAPONS[evt.weapon];
      if (evt.actorId === 1) {
        const dx = evt.tx - evt.ox;
        const dy = evt.ty - evt.oy;
        const dz = evt.tz - evt.oz;
        const dist = Math.hypot(dx, dy, dz) || 1;
        trafficHit = s.activity.shootTraffic(
          { x: evt.ox, y: evt.oy, z: evt.oz },
          { x: dx / dist, y: dy / dist, z: dz / dist },
          dist,
          def.damage,
        );
      }
      if (trafficHit) {
        const { x, y, z, destroyed } = trafficHit;
        s.fx.spawnTracer(ox, oy, oz, x, y, z, evt.headshot);
        s.fx.spawnImpactSparks(x, y, z, destroyed ? 18 : 8, 0xffa53b);
        s.damageNumbers.spawn(`traffic-${Math.round(x)}-${Math.round(z)}`, x, y, z, def.damage, 'vehicle');
        s.combatSfx.playVehicleHit();
        if (destroyed) {
          s.fx.spawnExplosion(x, y + 0.5, z);
          s.combatSfx.playExplosion();
        }
      } else {
        const glass = evt.impact === 'world' && !evt.hitStorefront ? s.breakFacadeGlass(evt) : null;
        s.fx.spawnTracer(ox, oy, oz, glass?.x ?? evt.tx, glass?.y ?? evt.ty, glass?.z ?? evt.tz, evt.headshot);
        if (evt.impact === 'actor') {
          s.fx.spawnImpactSparks(evt.tx, evt.ty, evt.tz, 5, 0xff6b5b);
        } else if (!glass && (evt.impact === 'world' || (evt.impact === 'vehicle' && evt.actorId !== 1))) {
          s.fx.spawnImpactSparks(evt.tx, evt.ty, evt.tz, 7, 0xffcf5c);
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
