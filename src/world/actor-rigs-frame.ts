import type * as THREE from 'three';
import { overPanel } from '../../sim/vehicle-surfaces.ts';
import { circleOutOfBox, pushOutOfOrientedBox } from '../../sim/world/push-geometry.ts';
import { WORLD_PHYS } from '../../sim/world.ts';
import { shoreAt } from '../../sim/world/world.ts';
import { swellAt } from './ocean.ts';
import { DT } from '../../sim/clock.ts';
import type { BuildKind } from '../../sim/building.ts';
import { isBotHostile } from '../../sim/bots.ts';
import type { CoastlineSim } from '../../sim/game.ts';
import { activeWeapon } from '../../sim/inventory.ts';
import type { PlayerState } from '../../sim/player.ts';
import { isPlayerVehicleId } from '../../sim/vehicle-catalog.ts';
import type { Vehicle } from '../../sim/vehicles.ts';
import { VEHICLES, type VehicleKind } from '../../sim/world/vehicle-contact.ts';
import type { ActorFrameTracker } from '../character/actor-frame.ts';
import type { CharacterRigPool } from '../character/character-view.ts';
import type { GroundProbe } from '../character/foot-plant.ts';
import { distantRig, shoreFooting, type RigVisibility } from '../character/ground-probe.ts';
import type { ObstacleProbe } from '../character/ragdoll-physics.ts';
import type { OfferExhaust } from '../fx/near-exhaust.ts';
import type { RemoteActorView } from '../net-session.ts';
import { paintById } from './car-model.ts';
import { leftEmpty } from './open-world/fleet-lamps.ts';
import type { FleetCar, FleetView } from './open-world/fleet-view.ts';

const RIG_FRAME = {
  botTints: [
    0x3b82f6, 0x10b981, 0xf59e0b, 0xef4444, 0x8b5cf6, 0xec4899,
    0x0ea5e9, 0x14b8a6, 0xeab308, 0xf97316, 0x64748b, 0x84cc16,
  ] as readonly number[],
  remoteTint: 0x38bdf8,
  remoteBoostTopShare: 0.94,
  brakeSpeedFloor: 0.2,
} as const;

export interface ParkedFleetUpdateArgs {
  readonly parkedFleet: FleetView | null;
  readonly parkedList: FleetCar[];
  readonly vehicles: readonly Vehicle[];
  readonly heroVeh: Vehicle | null;
  readonly heroPose?: { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number; readonly pitch?: number; readonly roll?: number };
  readonly remotes: readonly RemoteActorView[];
  readonly handlesRemoteKind?: (kind: VehicleKind) => boolean;
  readonly elapsed: number;
  readonly camera: THREE.Camera;
  readonly exhaustOffer: OfferExhaust | undefined;
  readonly actorFrames?: ActorFrameTracker;
  readonly alpha?: number;
}

export function updateParkedFleet(args: ParkedFleetUpdateArgs): void {
  if (!args.parkedFleet) return;
  args.parkedList.length = 0;
  const alpha = args.alpha ?? 1;
  for (const v of args.vehicles) {
    if (!isPlayerVehicleId(v.kind) || (args.heroVeh && v.id === args.heroVeh.id) || args.handlesRemoteKind?.(v.kind)) continue;
    const pose = args.actorFrames
      ? args.actorFrames.sampleVehicle(v, alpha)
      : { x: v.car.x, y: v.air.y, z: v.car.z, yaw: v.car.yaw, pitch: v.air.pitch, roll: v.air.roll };
    args.parkedList.push({
      x: pose.x,
      y: pose.y,
      z: pose.z,
      yaw: pose.yaw,
      pitch: pose.pitch,
      roll: pose.roll,
      structure: v.car.structure,
      paint: paintById(v.paint).colour,
      strobe: false,
      dim: v.hp <= 0,
      charred: v.hp <= 0,
      lightsOff: leftEmpty(v),
      braking: v.delivery ? v.delivery.brake > 0 : v.car.speed > RIG_FRAME.brakeSpeedFloor && v.driverId === null,
      boosting: v.car.boosting,
      steer: v.car.wheelAngle,
      exhaust: { key: v, speed: v.car.speed },
    });
  }
  for (const remote of args.remotes) {
    const kind = remote.vehicleKind ?? 'coupe';
    if (!remote.driving || args.handlesRemoteKind?.(kind)) continue;
    args.parkedList.push({
      x: remote.player.x,
      y: remote.player.y,
      z: remote.player.z,
      yaw: remote.player.yaw,
      pitch: remote.player.pitch,
      paint: paintById(remote.paint).colour,
      strobe: false,
      dim: !remote.player.alive,
      headlightsOff: Boolean(remote.loadout?.headlightsOff),
      braking: Boolean(remote.braking),
      boosting: remote.speed > VEHICLES[kind].topSpeed * RIG_FRAME.remoteBoostTopShare,
      steer: remote.steer,
      exhaust: { key: remote, speed: remote.speed },
    });
  }
  args.parkedFleet.update(args.parkedList, args.elapsed, args.camera, args.exhaustOffer);
}

export interface ActorRigsUpdateArgs {
  readonly sim: CoastlineSim;
  readonly rigPool: CharacterRigPool;
  readonly activeActorIds: Set<number>;
  readonly spawnedBotRigs: Set<number>;
  readonly presented: PlayerState;
  readonly heroVeh: Vehicle | null;
  readonly heroPose?: { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number; readonly pitch?: number; readonly roll?: number };
  readonly remotes: readonly RemoteActorView[];
  readonly buildKind: BuildKind | null;
  readonly adsHeld: boolean;
  readonly phoneOpen: boolean;
  readonly focusX: number;
  readonly focusZ: number;
  readonly nearBotRigDistSq: number;
  readonly revealSettleSeconds: number;
  readonly sceneShown: boolean;
  readonly elapsed: number;
  readonly dt: number;
  readonly steps: number;
  readonly alpha?: number;
  readonly actorFrames?: ActorFrameTracker;
  readonly groundProbe: GroundProbe;
  readonly rigVisibility: RigVisibility;
  readonly ambientWetness?: number;
  readonly heroShelter?: number;
  readonly shelterAt?: (x: number, y: number, z: number) => number;
}

export function updateActorRigs(args: ActorRigsUpdateArgs): void {
  const primary = args.sim.primaryHuman();
  const simDt = args.steps * DT;
  const world = args.sim.world;
  const obstacle: ObstacleProbe = (x, y, z, radius, ignoreVehicleId) => {
    for (const b of world.vehicleSurfaces) {
      if (b.id === ignoreVehicleId || y + radius < b.minY || y - radius >= b.maxY) continue;
      if (!overPanel(b, x, z, radius)) continue;
      const hit = pushOutOfOrientedBox(x, z, radius, { x: b.x, z: b.z, yaw: b.yaw, halfWidth: b.width, halfLength: b.length });
      if (hit) return hit;
    }
    const block = world.pushCircleOut(x, z, radius, y - radius, radius * 2);
    if (block) return block;
    for (const box of world.fallCover) {
      if (y + radius < box.minY || y - radius >= box.maxY) continue;
      const hit = circleOutOfBox(box, x, z, radius);
      if (hit) return hit;
    }
    return null;
  };
  const ambientWetness = args.ambientWetness ?? 0;
  const wetnessFor = (p: PlayerState, isHero: boolean) => {
    if (ambientWetness <= 0) return 0;
    const s = isHero ? (args.heroShelter ?? 0) : (args.shelterAt ? args.shelterAt(p.x, p.y, p.z) : 0);
    return ambientWetness * (1 - Math.max(0, Math.min(1, s)));
  };
  const surface = (p: PlayerState) => p.swimming
    ? WORLD_PHYS.seaLevel + swellAt(p.x, p.z, p.z - shoreAt(world.malibu.map, p.x), args.elapsed)
    : undefined;
  const alpha = args.alpha ?? 1;
  const rigVehicle = (mode: PlayerState['mode']) => {
    if (!('vehicleId' in mode)) return undefined;
    const vehicle = args.heroVeh?.id === mode.vehicleId ? args.heroVeh : args.sim.vehicles.find(v => v.id === mode.vehicleId);
    if (!vehicle) return undefined;
    const pose = vehicle === args.heroVeh ? args.heroPose : args.actorFrames?.sampleVehicle(vehicle, alpha);
    if (!pose) return vehicle;
    return {
      id: vehicle.id, kind: vehicle.kind,
      car: { x: pose.x, z: pose.z, yaw: pose.yaw, wheelAngle: vehicle.car.wheelAngle },
      air: pose,
    };
  };
  for (const h of args.sim.humans.values()) {
    args.activeActorIds.add(h.id);
    const rig = args.rigPool.getOrCreate(h.id);
    const relProg = h.inv.reloading > 0 && h.inv.reloadTotal > 0 ? 1 - h.inv.reloading / h.inv.reloadTotal : 0;
    const shownPlayer = h === primary ? args.presented : (args.actorFrames ? args.actorFrames.samplePlayer(h.player, alpha) : h.player);
    const vehicle = rigVehicle(shownPlayer.mode);
    rig.update({
      dt: args.dt,
      simDt: h === primary && args.presented !== h.player && !args.presented.ragdoll ? args.dt : simDt,
      alpha,
      simPlayer: h.player,
      player: shownPlayer,
      waterline: surface(shownPlayer),
      shoreFloor: shoreFooting(world, shownPlayer),
      weapon: h.id === 1 && args.phoneOpen ? null : activeWeapon(h.inv)?.id ?? null,
      phone: h.id === 1 && args.phoneOpen,
      activeHeal: h.inv.using ? h.inv.using.heal : null,
      hammerActive: h.id === 1 && args.buildKind !== null,
      hammerSwing: h.hammerSwingTimer,
      recoilPitch: h.recoilPitch,
      recoilYaw: h.recoilYaw,
      ads: h.id === 1 && args.adsHeld && h.player.mode.kind === 'on-foot' && args.buildKind === null,
      reloading: h.inv.reloading > 0,
      reloadProgress: relProg,
      openingChest: h.openingChestId !== null,
      consuming: h.inv.using !== null,
      vehicle,
      steerAngle: vehicle?.car.wheelAngle ?? 0,
      ground: args.groundProbe,
      obstacle,
      physics: world.phys,
      wetness: wetnessFor(shownPlayer, h === primary),
    });
  }
  let spawnedThisFrame = false;
  for (let i = 0; i < args.sim.bots.length; i++) {
    const b = args.sim.bots[i];
    if (!b || b.bodyCleared) continue;
    const distSq = (b.player.x - args.focusX) ** 2 + (b.player.z - args.focusZ) ** 2;
    if (!args.spawnedBotRigs.has(b.id) && distSq > args.nearBotRigDistSq) {
      if (!args.sceneShown || args.elapsed < args.revealSettleSeconds || spawnedThisFrame) continue;
      spawnedThisFrame = true;
    }
    args.spawnedBotRigs.add(b.id);
    args.activeActorIds.add(b.id);
    const rig = args.rigPool.getOrCreate(b.id, RIG_FRAME.botTints[i % RIG_FRAME.botTints.length]);
    const relProg = b.inv.reloading > 0 && b.inv.reloadTotal > 0 ? 1 - b.inv.reloading / b.inv.reloadTotal : 0;
    const shownBot = args.actorFrames ? args.actorFrames.samplePlayer(b.player, alpha) : b.player;
    const vehicle = rigVehicle(shownBot.mode);
    rig.update({
      dt: args.dt,
      simDt,
      alpha,
      simPlayer: b.player,
      player: shownBot,
      waterline: surface(shownBot),
      shoreFloor: shoreFooting(world, shownBot),
      weapon: isBotHostile(b, args.sim.mode === 'freeroam') ? (activeWeapon(b.inv)?.id ?? null) : null,
      activeHeal: null,
      hammerActive: false,
      hammerSwing: 0,
      ads: false,
      reloading: b.inv.reloading > 0,
      reloadProgress: relProg,
      openingChest: false,
      consuming: false,
      vehicle,
      steerAngle: vehicle?.car.wheelAngle ?? 0,
      ground: args.groundProbe,
      obstacle,
      physics: world.phys,
      wetness: wetnessFor(shownBot, false),
      skipFootIk: distantRig(shownBot, args.focusX, args.focusZ),
      culled: args.rigVisibility.isCulled(shownBot),
    });
  }
  for (const remote of args.remotes) {
    if (remote.driving) continue;
    args.activeActorIds.add(remote.id);
    const rig = args.rigPool.getOrCreate(remote.id, RIG_FRAME.remoteTint);
    rig.update({
      dt: args.dt,
      player: remote.player,
      waterline: surface(remote.player),
      shoreFloor: shoreFooting(world, remote.player),
      weapon: remote.weapon,
      activeHeal: null,
      hammerActive: remote.hammerActive,
      hammerSwing: 0,
      ads: remote.ads,
      reloading: remote.reloading,
      reloadProgress: remote.reloadProgress,
      openingChest: false,
      consuming: false,
      steerAngle: remote.steer,
      ground: args.groundProbe,
      obstacle,
      physics: world.phys,
      wetness: wetnessFor(remote.player, false),
      skipFootIk: distantRig(remote.player, args.focusX, args.focusZ),
      culled: args.rigVisibility.isCulled(remote.player),
      useReportedMotion: true,
    });
  }
  args.rigPool.prune(args.activeActorIds);
}
