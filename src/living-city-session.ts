import { createLocalHistory } from './local-history.ts';
import type { CoastlineSim } from '../sim/game.ts';
import type { WeaponId } from '../sim/weapons.ts';
import { propLayout } from '../sim/world/prop-sync.ts';
import type { SimEvent } from '../sim/combat.ts';
import { reportCrime } from '../sim/world/police.ts';
import { contactSender } from '../net/contact-frame.ts';
import { resumeCity } from '../net/city-seed.ts';
import { cityRows, createCitySender } from '../net/city-owner.ts';
import type { ShotSound } from './audio/sounds.ts';
import { VEHICLES } from '../sim/world/vehicle-contact.ts';
import { createCitizenVoices, type VoicePlayer } from './audio/citizen-voices.ts';
import { createSpeechChannel } from './audio/speech-channel.ts';
import { createSpeechCaption } from './hud/speech-caption.ts';
import type { SpeedUnit } from './hud/speed-units.ts';
import { createLabHud } from './hud/driving-lab.ts';
import type { DrivingLab } from '../sim/world/driving-lab.ts';
import type { TrafficPlayback } from '../net/contact-playback.ts';
import type * as THREE from 'three';
import type { OwaCitizenDoorUpdate } from '../net/citizen-wire.ts';
import type { Vehicle } from '../sim/vehicles.ts';
import type { CitizenVehicleBridge } from '../sim/citizen-contacts.ts';
import type { Vec3 } from '../sim/vec.ts';
import { townUser } from '../sim/world/road-users.ts';
import { receiveAmbulances } from '../sim/world/emergency-traffic.ts';
import { CITIZEN_SIM, type CitizenObstacle } from '../sim/world/citizen-sim.ts';
import { WORLD_CLOCK, type WorldTime } from '../sim/world/world-clock.ts';
import type { OfferExhaust } from './fx/near-exhaust.ts';
import { createClockHud } from './hud/clock-hud.ts';
import type { NetSession, RemoteActorView } from './net-session.ts';
import type { AtmosphereController } from './render/atmosphere-control.ts';
import type { Stage } from './render/stage.ts';
import { buildCitizenActivity, type CitizenActivity, type CitizenTrafficCar } from './world/open-world/citizen-activity.ts';
import type { WalkerPoint } from './world/open-world/citizen-walkers.ts';
import type { CitizenIdentity } from './world/open-world/citizen-offers.ts';
import type { CoastalVisitor } from './world/open-world/coastal-people.ts';
import type { FootHitCandidate, TrafficFootHit } from './world/open-world/town-activity.ts';
import type { OpenWorldVenue } from './world/open-world/venue.ts';

const HOUSE = { warningHold: 2.45, knockSpeed: 3.65, lift: 0.9, damage: 9 } as const;

const DRIVER_LINES = [
  ["driver-0", "What's the hold up up there?", 2.8],
  ["driver-1", "I should've taken the coast road.", 2.78],
  ["driver-2", "We're gonna be here all night.", 2.3],
  ["driver-3", "Anybody moving up there?", 2.65],
  ["driver-4", "Hey\u0021 Can you move up a little?", 2.53],
  ["driver-5", "Come on\u0021 I'm already late\u0021", 2.43],
  ["driver-6", "Hey\u0021 You're blocking the whole street\u0021", 3.15],
  ["driver-7", "Seriously? Right here?", 2.53],
] as const;

export const LIVING_CITY_AUDIO = {
  voiceGain: 2.2,
  voiceMax: 0.75,
  voiceRange: 18,
  hornInterval: 2.4,
  voiceInterval: 18,
  speakerReach: 26,
  hornMaxRange: 75,
  hornBaseVolume: 0.28,
  hornAggressiveVolume: 0.42,
} as const;

export interface LivingCityAudio {
  play(sound: ShotSound, volume?: number, rate?: number, pan?: number): void;
  say?: VoicePlayer['say'];
}

export interface LivingCityDeps {
  readonly lab?: DrivingLab;
  readonly citizens?: CitizenActivity['sim'];
  readonly drivenVehicleId?: () => number | null;
  readonly openWorld: OpenWorldVenue;
  readonly stage: Stage;
  readonly hudRoot: HTMLElement;
  readonly atmosphere: AtmosphereController;
  readonly net: NetSession;
  readonly audio: LivingCityAudio;
  readonly sim?: Partial<Pick<CoastlineSim, 'police' | 'street' | 'primaryHuman' | 'applyExternalDamage' | 'mode' | 'bots' | 'fallenLocals'>> &
    { readonly citizenBridge: CitizenVehicleBridge; readonly vehicles?: readonly Vehicle[] };
  readonly dispatchEvents?: (events: SimEvent[]) => void;
  readonly onServerDoor?: (door: OwaCitizenDoorUpdate) => void;
}

export interface LivingCityFrame {
  readonly worldTime: WorldTime;
  readonly daylight: number;
  readonly elapsed: number;
  readonly dt: number;
  readonly focusX: number;
  readonly focusZ: number;
  readonly heroX: number;
  readonly heroZ: number;
  readonly trafficView?: TrafficPlayback;
  readonly heroYaw?: number;
  readonly heroKind?: Vehicle['kind'];
  readonly heroSpeed: number;
  readonly speedUnit?: SpeedUnit;
  readonly isDriving: boolean;
  readonly rain?: number;
  readonly talking?: boolean;
  readonly aiming?: boolean;
  readonly remotes: readonly RemoteActorView[];
  readonly rightX: number;
  readonly rightZ: number;
  readonly exhaustOffer?: OfferExhaust;
}

export interface LivingCitySession {
  readonly activity: CitizenActivity;
  stepAndDraw(frame: LivingCityFrame): void;
  offerWalkers(offer: CoastalVisitor, focusX?: number, focusZ?: number): void;
  identify(citizenId: number): CitizenIdentity | null;
  collectWalkers(): readonly WalkerPoint[];
  collectTraffic(baseTraffic: readonly CitizenTrafficCar[]): readonly CitizenTrafficCar[];
  checkFootHits(actors: readonly FootHitCandidate[]): TrafficFootHit[];
  handlePlayerVehicleShot(origin: Vec3, dir: Vec3, maxDist: number, damage: number): {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly distance: number;
    readonly destroyed: boolean;
    readonly damage: number;
    readonly parked: boolean;
  } | null;
  handlePlayerWalkerShot(origin: Vec3, dir: Vec3, maxDist: number, damage: number, weapon?: WeaponId): {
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
  panicWalkersNear(x: number, z: number, radius?: number): number;
  hearHorn(vehicleId: number): void;
  dispose(): void;
}

export function computeHornSpatial(
  sourceX: number,
  sourceZ: number,
  listenerX: number,
  listenerZ: number,
  rightX: number,
  rightZ: number,
  aggressive: boolean,
): { readonly volume: number; readonly rate: number; readonly pan: number } | null {
  const dx = sourceX - listenerX;
  const dz = sourceZ - listenerZ;
  const dist = Math.hypot(dx, dz);
  if (dist > LIVING_CITY_AUDIO.hornMaxRange) return null;
  const falloff = 1 - dist / LIVING_CITY_AUDIO.hornMaxRange;
  const base = aggressive ? LIVING_CITY_AUDIO.hornAggressiveVolume : LIVING_CITY_AUDIO.hornBaseVolume;
  const volume = base * falloff * falloff;
  if (volume < 0.01) return null;
  const inv = dist > 1e-4 ? 1 / dist : 0;
  const pan = Math.max(-1, Math.min(1, (dx * rightX + dz * rightZ) * inv));
  const rate = aggressive ? 1.12 : 0.96;
  return { volume, rate, pan };
}

export function createLivingCitySession(deps: LivingCityDeps): LivingCitySession {
  const { openWorld, stage, hudRoot, atmosphere, net, audio, sim, onServerDoor } = deps;
  const saveLocals = !deps.lab && sim?.mode === 'freeroam' && sim.bots && sim.fallenLocals
    ? createLocalHistory(sim.bots, sim.fallenLocals) : undefined;
  const activity = buildCitizenActivity(openWorld.world, (object) => stage.compile(object), !deps.lab, deps.citizens);
  activity.sim.lab = deps.lab;
  const drawLab = deps.lab && createLabHud(hudRoot, deps.lab, stage.camera);
  stage.scene.add(activity.group);
  openWorld.setParkedCarFilter?.((lotIndex) => activity.needsDrivewayModel(lotIndex));
  const clockHud = createClockHud(hudRoot);

  let latestElapsed = 0;
  let latestTotalMinutes: number = WORLD_CLOCK.defaultStartMinutes;
  let latestFocusX = 0;
  let latestFocusZ = 0;
  let latestRightX = 1;
  let latestRightZ = 0;
  let hasListenerPose = false;

  const speech = createSpeechChannel(createSpeechCaption(hudRoot));
  const voices = createCitizenVoices(audio, speech, (speaker) => activity.spoke(speaker.id));
  function visitHome(frame: LivingCityFrame) {
    if (!sim?.primaryHuman || sim.mode !== 'freeroam' || deps.lab || frame.dt <= 0) return;
    const { player, id, inv } = sim.primaryHuman();
    const onFoot = player.alive && player.mode.kind === 'on-foot' && !frame.isDriving;
    const response = activity.visitHome(onFoot ? {
      x: player.x, y: player.y, z: player.z,
      aiming: !!frame.aiming || inv.cooldown > 0,
      vulnerable: !player.ragdoll && player.recovery <= 0 && !player.mantle,
    } : null, frame.dt);
    if (!response) return;
    if (response.line) {
      speech.take(HOUSE.warningHold);
      speech.caption(response.name, response.line, HOUSE.warningHold);
    }
    if (response.callPolice && sim.police) {
      const event = reportCrime(sim.police, 'trespass', true);
      if (event?.kind === 'wanted') deps.dispatchEvents?.([{ kind: 'wanted', level: event.level }]);
    }
    if (response.shove && sim.applyExternalDamage) {
      const dx = player.x - response.x, dz = player.z - response.z;
      const speed = HOUSE.knockSpeed / Math.max(0.05, Math.hypot(dx, dz));
      const result = sim.applyExternalDamage(id, response.name, 'Shove', HOUSE.damage, response.x, response.z,
        { vx: dx * speed, vy: HOUSE.lift, vz: dz * speed });
      deps.dispatchEvents?.(result.events);
    }
  }
  const speakers = () => activity.speakersNear(latestFocusX, latestFocusZ, LIVING_CITY_AUDIO.speakerReach);
  let nextHorn = 0;
  let nextVoice = 0;
  let hornCount = 0;
  let calm = 0;
  let impatient = 0;

  function react(horns: readonly { x: number; z: number; aggressive: boolean }[]) {
    if (latestElapsed < nextHorn) return;
    let nearest: number = LIVING_CITY_AUDIO.hornMaxRange;
    let source;
    for (const horn of horns) {
      const distance = Math.hypot(horn.x - latestFocusX, horn.z - latestFocusZ);
      if (distance >= nearest) continue;
      nearest = distance;
      source = horn;
    }
    if (!source) return;
    const spatial = computeHornSpatial(source.x, source.z, latestFocusX, latestFocusZ, latestRightX, latestRightZ, source.aggressive);
    if (!spatial) return;
    const { volume, rate, pan } = spatial;
    nextHorn = latestElapsed + LIVING_CITY_AUDIO.hornInterval;
    hornCount++;
    audio.play(hornCount % 3 === 2 ? 'horn-double' : 'horn', volume, rate, pan);
    if (nearest > LIVING_CITY_AUDIO.voiceRange || latestElapsed < nextVoice || hornCount < 2 || !speech.quietFor(0)) return;
    const line = DRIVER_LINES[source.aggressive ? 4 + impatient++ % 4 : calm++ % 4];
    if (!line) return;
    nextVoice = latestElapsed + LIVING_CITY_AUDIO.voiceInterval;
    audio.play(line[0], Math.min(LIVING_CITY_AUDIO.voiceMax, volume * LIVING_CITY_AUDIO.voiceGain), 1, pan);
    speech.take(line[2]);
    speech.caption('Driver', line[1], line[2]);
  }

  const impacts = contactSender();
  const syncBridgeColliders = (): void => {
    if (!sim) return;
    if (net.state !== 'online' || net.lease) {
      sim.citizenBridge.roomParking = false;
      sim.citizenBridge.onContactFrame = undefined;
      impacts.clear();
    }
    activity.collectColliders(sim.citizenBridge.colliders);
  };

  if (sim) {
    sim.citizenBridge.onParkedContact = activity.hitParking;
    sim.citizenBridge.onSecondary = (id, vx, vz, spin, dx, dz) => activity.applySecondary(id, vx, vz, spin, dx, dz);
    sim.citizenBridge.onImpact = (impact) => {
      if (deps.lab && deps.drivenVehicleId?.() === impact.vehicleId) deps.lab.impact(impact.citizenId);
      const report = activity.handleVehicleImpact(impact.citizenId, impact.closingSpeed, latestTotalMinutes, impact);
      if (!report) return;
      if (impact.closingSpeed >= 1.5) audio.play('impact', Math.min(0.45, 0.16 + impact.closingSpeed * 0.018));
      if (net.state === 'online' && !net.lease) {
        net.sendEvent({
          k: 'cit',
          id: report.citizenId,
          d: report.delayMinutes,
          st: report.stressHit,
          ag: report.aggressionHit,
          dmg: report.damage,
          hit: sim.citizenBridge.onContactFrame ? undefined : report.hit, px: report.px, pz: report.pz,
          ivx: sim.citizenBridge.onContactFrame ? undefined : report.ivx,
          ivz: sim.citizenBridge.onContactFrame ? undefined : report.ivz,
          iyr: sim.citizenBridge.onContactFrame ? undefined : report.iyr,
        });
      }
    };
    sim.citizenBridge.onWakeParked = (citizenId, closingSpeed) => {
      const refreshDriveways = activity.wakeParkedVehicle(citizenId);
      if (refreshDriveways) openWorld.refreshParkedCars?.(latestFocusX, latestFocusZ);
      if (closingSpeed >= 1.2) audio.play('impact', Math.min(0.5, 0.18 + closingSpeed * 0.02));
    };
    sim.citizenBridge.onReleaseParked = (citizenId) => {
      const refreshDriveways = activity.releaseParkedVehicle(citizenId);
      if (refreshDriveways) openWorld.refreshParkedCars?.(latestFocusX, latestFocusZ);
    };
    sim.citizenBridge.onReserve = (citizenId, reserved) => {
      activity.reserveCitizen(citizenId, reserved);
    };
    sim.citizenBridge.onClaimForHijack = (citizenId) => {
      const refreshDriveways = activity.claimVehicleForHijack(citizenId, latestTotalMinutes);
      syncBridgeColliders();
      if (refreshDriveways) openWorld.refreshParkedCars?.(latestFocusX, latestFocusZ);
    };
    sim.citizenBridge.onHijack = (citizenId, x, z, yaw, wasDriving, exactPose) => {
      const refreshDriveways = activity.hijackVehicle(citizenId, x, z, yaw, wasDriving, latestTotalMinutes, exactPose);
      syncBridgeColliders();
      if (refreshDriveways) openWorld.refreshParkedCars?.(latestFocusX, latestFocusZ);
      if (wasDriving) voices.react('robbed', x, z, speakers(), citizenId);
      if (net.state === 'online' && !net.lease && wasDriving && citizenId >= 0) {
        net.sendEvent({ k: 'cit', hijack: 1, id: citizenId, d: 45, st: 35, ag: 40, dmg: 0 });
      }
    };
    sim.citizenBridge.onReset = () => {
      activity.resetTaken();
      openWorld.refreshParkedCars?.(latestFocusX, latestFocusZ);
    };
  }

  let sharedDeaths = false;
  net.onResident?.((decision) => {
    if (sharedDeaths && net.state === 'online') activity.reconcileResident(decision);
  });
  net.onWorld((baseline) => {
    if (deps.lab) return;
    sharedDeaths = !!baseline.deaths && baseline.layout === propLayout(openWorld.world);
    activity.setOnline(false);
    if (sharedDeaths) {
      activity.setOnline(true);
      for (const death of baseline.deaths ?? []) activity.reconcileResident(death);
    }
    if (baseline.clock) atmosphere.setClockAnchor(baseline.clock);
  });
  const checkpoint = createCitySender();
  let owned = false, releasing = false;
  net.onCitizens((packet) => {
    if (deps.lab) return;
    if (packet.lease) {
      owned = true;
      releasing = false;
      activity.setOnline(false, true);
      if (packet.seed) resumeCity(activity.sim, openWorld.world, openWorld.activity.cars, sim?.police, packet.seed,
        packet.minute, row => sim?.street?.resumeParking(row), impacts.pending(packet.contactAck ?? 0, performance.now()));
      syncBridgeColliders();
      return;
    }
    if (owned) releasing = true;
    if (releasing && sim?.street) {
      sim.street.releaseRoomParking();
      releasing = sim.street.promotedParked.length > 0;
    }
    owned = false;
    activity.setOnline(true);
    if (packet.ambulances) receiveAmbulances(openWorld.activity.cars, packet.ambulances);
    if (sim) {
      sim.citizenBridge.roomParking = packet.displaced !== undefined;
      sim.citizenBridge.onContactFrame = packet.localContacts ? impacts.record : undefined;
    }
    activity.applyServerSnapshot(packet.minute, packet.list, latestElapsed, packet.simMs, packet.displaced, packet.acceptedHits);
    syncBridgeColliders();
    if (packet.doors && onServerDoor) {
      for (const door of packet.doors) onServerDoor(door);
    }
    if (packet.horns && hasListenerPose) react(packet.horns);
  });
  net.onEvent((_fromId, _fromName, evt) => {
    if (deps.lab) return;
    if (net.state === 'online' && evt.k === 'cit' && (evt.ivx || evt.ivz || evt.iyr)) {
      activity.applyRemoteImpulse(evt.id, evt.ivx ?? 0, evt.ivz ?? 0, evt.iyr ?? 0, !sharedDeaths && evt.fatal === 1, evt.dmg > 0);
    }
  });

  const obstacles: CitizenObstacle[] = [];
  const combinedTraffic: CitizenTrafficCar[] = [];
  const walkers: WalkerPoint[] = [];

  return {
    activity,
    stepAndDraw(frame) {
      saveLocals?.();
      latestElapsed = frame.elapsed;
      speech.step(latestElapsed);
      latestTotalMinutes = frame.worldTime.totalMinutes;
      latestFocusX = frame.focusX;
      latestFocusZ = frame.focusZ;
      latestRightX = frame.rightX;
      latestRightZ = frame.rightZ;
      hasListenerPose = true;
      const isOnline = net.state === 'online' && !net.lease;
      if (net.state !== 'online') sharedDeaths = false;
      if (!isOnline) activity.setOnline(false, net.state === 'online' && !deps.lab);
      activity.setDaylight(frame.daylight);

      obstacles.length = 0;
      const shape = deps.lab && frame.isDriving && frame.heroKind ? VEHICLES[frame.heroKind] : undefined;
      obstacles.push({
        labPlayer: !!deps.lab && frame.isDriving, x: frame.heroX, z: frame.heroZ, yaw: frame.heroYaw,
        speed: frame.isDriving ? frame.heroSpeed : 0, pedestrian: !frame.isDriving,
        halfLength: shape?.halfLength ?? (frame.isDriving ? 2.4 : 0.75),
        halfWidth: shape?.halfWidth, radius: shape?.halfWidth ?? (frame.isDriving ? 1.15 : 0.75),
      });
      const bridge = sim?.citizenBridge;
      if (bridge) bridge.remoteDrivers = bridge.onContactFrame ? [] : undefined;
      for (const remote of frame.remotes) {
        const p = remote.player;
        if (remote.driving && p.alive) bridge?.remoteDrivers?.push({
          kind: remote.vehicleKind ?? 'coupe', inVehicle: true, x: p.x, z: p.z, bottom: p.y, yaw: p.yaw,
          vx: p.vx, vz: p.vz, speed: remote.speed, yawRate: 0, shoveTimer: 0,
        });
        obstacles.push({ x: remote.player.x, z: remote.player.z, radius: remote.driving ? 1.15 : 0.75 });
      }
      for (const car of openWorld.activity.trafficCars) {
        if ((car.x - frame.focusX) ** 2 + (car.z - frame.focusZ) ** 2 < 220 * 220) {
          obstacles.push(townUser(car));
        }
      }

      const events = activity.step(
        frame.worldTime.totalMinutes,
        frame.elapsed,
        frame.dt,
        frame.focusX,
        frame.focusZ,
        obstacles,
        WORLD_CLOCK.defaultScale, frame.trafficView,
      );
      visitHome(frame);
      syncBridgeColliders();

      if (net.lease && !deps.lab) checkpoint(performance.now(), net.lease,
        () => cityRows(activity.sim, openWorld.activity.cars, sim?.police, sim?.street?.promotedParked),
        packet => !!net.sendCheckpoint?.(packet));
      if (isOnline) {
        if (sim?.citizenBridge.onContactFrame) impacts.flush(performance.now(), packet => !!net.sendContacts?.(packet));
        for (const imp of activity.drainPendingImpulses()) {
          if (sim?.citizenBridge.onContactFrame) continue;
          net.sendEvent({
            k: 'cit', id: imp.citizenId, d: 0, st: 0, ag: 0, dmg: 0,
            hit: imp.hit, px: imp.px, pz: imp.pz, ivx: imp.ivx, ivz: imp.ivz, iyr: imp.iyr,
          });
        }
      }

      if (sim?.vehicles) {
        for (const v of sim.vehicles) {
          if (v.car.speed < 2.2 || (sharedDeaths && v.driverId !== 1)) continue;
          if ((v.car.x - frame.focusX) ** 2 + (v.car.z - frame.focusZ) ** 2 > 140 * 140) continue;
          const walkerHit = activity.bumpWalkers(
            v.car.x, v.car.z, v.car.vx, v.car.vz, v.car.yaw, v.car.speed, frame.worldTime.totalMinutes,
          );
          if (!walkerHit) continue;
          audio.play('impact', Math.min(0.42, 0.18 + v.car.speed * 0.015));
          voices.react('struck', v.car.x, v.car.z, speakers());
          if ((isOnline || (net.lease && (sharedDeaths || walkerHit.fatal))) && walkerHit.citizenId >= 0) {
            const sent = net.sendEvent({
              k: 'cit',
              id: walkerHit.citizenId,
              fatal: walkerHit.fatal,
              pedestrian: sharedDeaths ? 1 : undefined,
              d: walkerHit.delayMinutes,
              st: walkerHit.stressHit,
              ag: walkerHit.aggressionHit,
              dmg: 0,
              ivx: walkerHit.ivx,
              ivz: walkerHit.ivz,
              iyr: walkerHit.iyr,
            });
            if (!sent && sharedDeaths && walkerHit.fatal) activity.reconcileResident({ id: walkerHit.citizenId, status: 'alive', vx: 0, vz: 0 });
          }
        }
      }
      if (isOnline && !sharedDeaths) {
        for (const remote of frame.remotes) {
          if (!remote.driving || remote.speed < 2.2) continue;
          if ((remote.player.x - frame.focusX) ** 2 + (remote.player.z - frame.focusZ) ** 2 > 140 * 140) continue;
          const rvx = Math.sin(remote.player.yaw) * remote.speed;
          const rvz = Math.cos(remote.player.yaw) * remote.speed;
          activity.bumpWalkers(
            remote.player.x, remote.player.z, rvx, rvz, remote.player.yaw, remote.speed, frame.worldTime.totalMinutes,
          );
        }
      }

      if (events.length) react(events.filter(evt => evt.kind === 'honk'));
      voices.step(
        speakers(), frame.elapsed,
        { x: frame.focusX, z: frame.focusZ, speed: Math.abs(frame.heroSpeed), driving: frame.isDriving, rightX: frame.rightX, rightZ: frame.rightZ },
        { hour: frame.worldTime.hour, daylight: frame.daylight, rain: frame.rain ?? 0 }, frame.talking,
      );

      if (activity.shouldRefreshDriveways(frame.dt)) {
        openWorld.refreshParkedCars?.(frame.focusX, frame.focusZ);
      }

      drawLab?.(activity.sim, frame.heroX, frame.heroZ, frame.elapsed, frame.isDriving, frame.speedUnit);
      activity.draw(frame.focusX, frame.focusZ, frame.elapsed, stage.camera, frame.exhaustOffer);
      const nearby = frame.isDriving ? null : activity.nearestHudInfo(frame.focusX, frame.focusZ);
      clockHud.update(frame.worldTime, activity.activeCount, nearby);
    },
    offerWalkers(offer, focusX, focusZ) {
      activity.offerWalkers(offer, openWorld.visitorKeyOffset, focusX, focusZ);
    },
    identify(citizenId) {
      return activity.identify(citizenId);
    },
    collectWalkers() {
      activity.collectWalkers(walkers);
      return walkers;
    },
    collectTraffic(baseTraffic) {
      combinedTraffic.length = 0;
      for (const car of baseTraffic) combinedTraffic.push(car);
      activity.collectTraffic(combinedTraffic);
      return combinedTraffic;
    },
    checkFootHits(actors) {
      return activity.checkFootHits(actors);
    },
    handlePlayerVehicleShot(origin, dir, maxDist, damage) {
      const hit = activity.shootCitizenVehicle(origin, dir, maxDist, damage, latestTotalMinutes);
      if (!hit) return null;
      if (net.state === 'online' && !net.lease && !hit.parked && hit.citizenId >= 0) {
        net.sendEvent({
          k: 'cit',
          id: hit.citizenId,
          d: hit.destroyed ? 95 : 15,
          st: hit.destroyed ? 40 : 18,
          ag: hit.destroyed ? 45 : 20,
          dmg: Math.round(damage),
        });
      }
      return { x: hit.x, y: hit.y, z: hit.z, distance: hit.distance, destroyed: hit.destroyed, damage, parked: hit.parked };
    },
    handlePlayerWalkerShot(origin, dir, maxDist, damage, weapon) {
      const hit = activity.shootCitizenWalker(origin, dir, maxDist, damage, latestTotalMinutes, true);
      if (!hit) return null;
      if (sharedDeaths && net.state === 'online' && hit.killed && weapon) {
        const sent = net.sendEvent({
          k: 'shot', w: weapon, resident: hit.citizenId, imp: 'a', hs: hit.headshot ? 1 : 0,
          ox: origin.x, oy: origin.y, oz: origin.z, tx: hit.x, ty: hit.y, tz: hit.z,
        });
        if (!sent) {
          activity.reconcileResident({ id: hit.citizenId, status: 'alive', vx: 0, vz: 0 });
          return { ...hit, relayed: false, killed: false, damage: 0, headshot: false };
        }
        return { ...hit, relayed: true };
      }
      if (net.state === 'online' && (!net.lease || hit.killed) && hit.citizenId >= 0) {
        net.sendEvent({
          k: 'cit',
          id: hit.citizenId,
          fatal: hit.killed ? 1 : undefined,
          d: hit.killed ? 90 : 35,
          st: 35,
          ag: 40,
          dmg: hit.seated ? CITIZEN_SIM.vehicleMaxHp : 0,
          ivx: hit.ivx,
          ivz: hit.ivz,
          iyr: hit.iyr,
        });
      }
      return hit;
    },
    panicWalkersNear(x, z, radius) {
      voices.react('threat', x, z, speakers());
      return activity.panicWalkersNear(x, z, radius);
    },
    hearHorn(vehicleId) {
      const car = sim?.vehicles?.find((vehicle) => vehicle.id === vehicleId)?.car;
      if (car) voices.react('honk', car.x, car.z, speakers());
    },
    dispose() {
      if (sim) {
        sim.citizenBridge.colliders.length = 0;
        sim.citizenBridge.onParkedContact = undefined;
        sim.citizenBridge.onSecondary = undefined;
        sim.citizenBridge.onImpact = undefined;
        sim.citizenBridge.onReserve = undefined;
        sim.citizenBridge.onClaimForHijack = undefined;
        sim.citizenBridge.onHijack = undefined;
        sim.citizenBridge.onReset = undefined;
      }
      openWorld.setParkedCarFilter?.(null);
      stage.scene.remove(activity.group);
      saveLocals?.();
      activity.dispose();
      speech.dispose();
      clockHud.dispose();
    },
  };
}
