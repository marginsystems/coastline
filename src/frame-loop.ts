import { onAnyRoad } from '../sim/world/roads.ts';
import { sprayWater } from './fx/tyre-spray.ts';
import { vehicleUser, type RoadUser } from '../sim/world/road-users.ts';
import { ballBone } from './character/gait.ts';
import { ROAD_WAVES } from './world/road-waves.ts';
import { createRoomPursuit } from './room-pursuit.ts';
import * as THREE from 'three';
import { computeBuildPreview, type BuildKind } from '../sim/building.ts';
import { CAR, IDLE_INPUT, type CarInput } from '../sim/car.ts';
import { DT } from '../sim/clock.ts';
import { crashScale } from '../sim/ejection.ts';
import { carInputFromFrame, type CoastlineSim } from '../sim/game.ts';
import { BTN, stripEdges, type InputFrame } from '../sim/input.ts';
import { activeWeapon } from '../sim/inventory.ts';
import { clamp, lerp, smoothstep, wrapAngle } from '../sim/math.ts';
import { wheelRoadOffset } from '../sim/suspension.ts';
import { isHeroVehicleId, isSpecialVehicleId, vehicleMaxHp } from '../sim/vehicle-catalog.ts';
import { pedestrianBody } from '../sim/vehicle-impacts.ts';
import type { Vehicle } from '../sim/vehicles.ts';
import { WEAPONS } from '../sim/weapons.ts';
import { rankInfoForRep } from '../sim/career-rep.ts';
import { carGroundAt } from '../sim/world/wheel-ground.ts';
import { shoreAt } from '../sim/world/world.ts';
import { encodeRemoteLoadout } from '../net/mp-sync-codecs.ts';
import type { GameAudio } from './audio/audio.ts';
import type { CoastalAmbience } from './audio/coastal-ambience.ts';
import type { DriveAcousticsTracker } from './audio/drive-acoustics.ts';
import type { DriveFeedbackTracker } from './audio/drive-feedback.ts';
import type { FootMotionTracker } from './audio/foot-motion-sfx.ts';
import type { ListenerAxes } from './audio/spatial-audio.ts';
import { BOOT_ASSETS } from './boot-assets.ts';
import { releaseBootGate } from './boot-gate.ts';
import type { BootProgress } from './boot-progress.ts';
import type { HybridCamera } from './camera/hybrid-camera.ts';
import type { CharacterRigPool } from './character/character-view.ts';
import { createActorFrameTracker } from './character/actor-frame.ts';
import { createEjectionFrame } from './character/ejection-frame.ts';
import { createCrashReport } from './hud/crash-report.ts';
import { createFootFrame } from './character/foot-frame.ts';
import { createRigVisibility, groundProbeFor } from './character/ground-probe.ts';
import type { DeathRecapSession } from './death-recap-session.ts';
import type { DriveAudioCoordinator } from './drive-audio-frame.ts';
import type { RainlineCarFx } from './fx/rainline-car-fx.ts';
import type { RemoteCosmeticsFx } from './fx/remote-cosmetics-fx.ts';
import type { ThrowableFx } from './fx/throwable-fx.ts';
import type { VehicleWreckFx } from './fx/vehicle-wreck-fx.ts';
import type { createWindshieldBurst } from './fx/windshield.ts';
import type { WorldFx } from './fx/world-fx.ts';
import type { CareerSession } from './hud/career-session.ts';
import type { CombatIndicators } from './hud/combat-indicators.ts';
import type { DamageNumbers } from './hud/damage-numbers.ts';
import { buildDriveTelemetryView } from './hud/drive-telemetry.ts';
import { vehicleAltitudeMetres } from './hud/flight-hud.ts';
import type { FreeroamActivity } from './hud/freeroam-activity.ts';
import type { LobbyBoard } from './hud/lobby-board.ts';
import type { NameTags, NameTagView } from './hud/name-tags.ts';
import type { OnFootHud } from './hud/onfoot-hud.ts';
import type { PursuitOverlay } from './hud/pursuit-hud.ts';
import type { RainlineHud } from './hud/rainline-hud.ts';
import type { StreakCallout } from './hud/streak-callout.ts';
import { touchMode, type TouchControls } from './hud/touch-controls.ts';
import type { MapDot } from './hud/world-hud.ts';
import type { Controls } from './input.ts';
import type { LivingCitySession } from './living-city-session.ts';
import { buildLocalRemoteLoadout } from './mp-loadout-sync.ts';
import type { MultiplayerPvp } from './multiplayer-pvp.ts';
import type { NetSession, RemoteActorView } from './net-session.ts';
import type { GarageSession } from './open-world/garage-session.ts';
import { applyQaCameraOverride, type QaCameraOverride } from './qa-bridge.ts';
import type { RemoteVehicleFleet } from './remote-vehicle-fleet.ts';
import type { AtmosphereController } from './render/atmosphere-control.ts';
import type { Stage } from './render/stage.ts';
import { probeEnvironmentKey, type VehicleProbe } from './render/vehicle-probe.ts';
import type { ThrowableController } from './throwable-controller.ts';
import type { WorldEventsSession } from './world-events-session.ts';
import type { WorldSync } from './world-sync.ts';
import { updateActorRigs, updateParkedFleet } from './world/actor-rigs-frame.ts';
import { modeForVehicleDoor } from './world/car-door.ts';
import { isPromotableVehicleKind, type HeroCarManager } from './world/hero-car-manager.ts';
import { EJECTED_WALKER_KEY } from './world/open-world/coastal-people.ts';
import { emergencyView } from './world/open-world/emergency.ts';
import type { FleetCar, FleetView } from './world/open-world/fleet-view.ts';
import type { FootHitCandidate } from './world/open-world/town-activity.ts';
import type { OpenWorldVenue } from './world/open-world/venue.ts';

const METRES_PER_SECOND_TO_KMH = 3.6;
const PERF_READOUT_SECONDS = 0.5;
const MAX_STEPS_PER_FRAME = 6;

export interface PrevCarPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
}

export interface MainLoopState {
  elapsed: number;
  heroPaint: string;
  buildKind: BuildKind | null;
  buildRotSteps: number;
  heroVehicleId: number;
  lastHeroVeh: Vehicle | null;
  prevCar: PrevCarPose;
  latestRemotes: readonly RemoteActorView[];
  copFleet: FleetView | null;
  lastCpuMs?: number;
  lastSimMs?: number;
  lastRenderMs?: number;
}

export interface FramePhone {
  readonly open: boolean;
  step(pedestrians: readonly { x: number; z: number }[]): void;
  showPickup(): void;
}

export interface FrameLoopDeps {
  readonly glass: ReturnType<typeof createWindshieldBurst>;
  readonly state: MainLoopState;
  readonly stage: Stage;
  readonly hudRoot: HTMLElement;
  readonly playerName: string;
  readonly openWorld: OpenWorldVenue;
  readonly sim: CoastlineSim;
  readonly rigPool: CharacterRigPool;
  readonly parkedFleet: FleetView | null;
  readonly atmosphere: AtmosphereController;
  readonly carFx: RainlineCarFx;
  readonly fx: WorldFx;
  readonly throwableFx: ThrowableFx;
  readonly remoteCosmeticsFx: RemoteCosmeticsFx;
  readonly wrecks: VehicleWreckFx;
  readonly heroCar: HeroCarManager;
  readonly remoteVehicles: RemoteVehicleFleet;
  readonly vehicleProbe: VehicleProbe;
  readonly touch: TouchControls | null;
  readonly hud: RainlineHud;
  readonly audio: GameAudio;
  readonly driveAudio: DriveAudioCoordinator;
  readonly coastalAmbience: CoastalAmbience;
  readonly onFootHud: OnFootHud;
  readonly combatIndicators: CombatIndicators;
  readonly pursuitOverlay: PursuitOverlay;
  readonly lobbyBoard: LobbyBoard;
  readonly streakCallout: StreakCallout;
  readonly damageNumbers: DamageNumbers;
  readonly nameTags: NameTags;
  readonly controls: Controls;
  readonly net: NetSession;
  readonly cameraRig: HybridCamera;
  readonly footMotion: FootMotionTracker;
  readonly career: CareerSession;
  readonly garageSession: GarageSession;
  readonly freeroamActivity: FreeroamActivity;
  readonly worldEvents: WorldEventsSession;
  readonly throwCtrl: ThrowableController;
  readonly deathRecap: DeathRecapSession;
  readonly phone: FramePhone;
  readonly driveAcoustics: DriveAcousticsTracker;
  readonly driveFeedback: DriveFeedbackTracker;
  readonly pvp: MultiplayerPvp;
  readonly worldSync: WorldSync;
  readonly livingCity: LivingCitySession;
  readonly progress: BootProgress;
  readonly activeVehicle: () => Vehicle | null;
  readonly getListenerAxes: () => ListenerAxes;
  readonly processEvents: (events: ReturnType<CoastlineSim['step']>) => void;
  readonly getQaCameraOverride?: () => QaCameraOverride | null;
  readonly onFrameMs?: (ms: number) => void;
}

export function createFrameLoop(deps: FrameLoopDeps): () => void {
  const {
    state, stage, hudRoot, playerName, openWorld, sim, rigPool, parkedFleet, atmosphere,
    carFx, fx, throwableFx, remoteCosmeticsFx, wrecks, heroCar, remoteVehicles, vehicleProbe,
    touch, hud, audio, driveAudio, coastalAmbience, onFootHud, combatIndicators, pursuitOverlay,
    lobbyBoard, streakCallout, damageNumbers, nameTags, controls, net, cameraRig, footMotion,
    career, garageSession, freeroamActivity, worldEvents, throwCtrl, deathRecap, phone,
    driveAcoustics, driveFeedback, pvp, worldSync, livingCity, progress, activeVehicle,
    getListenerAxes, processEvents, getQaCameraOverride, onFrameMs,
  } = deps;
  const pursuit = createRoomPursuit(sim,net);
  const venue = openWorld.venue;
  const roadExposure = (x: number, y: number, z: number) =>
    Math.abs(y) < ROAD_WAVES.maxHeight && onAnyRoad(openWorld.world.index, x, z) ? 1 - THREE.MathUtils.clamp(openWorld.shelter(x, y, z), 0, 1) : 0;
  const wheelWorld = new THREE.Vector3();
  const cabinPosition = new THREE.Vector3(), cabinAngles = new THREE.Euler();
  const hoodCameraWorld = new THREE.Vector3();
  const wheelYOffsets = new Float32Array(4);
  const groundProbe = groundProbeFor(sim.world, sim.builds);
  const { glass } = deps;
  const ejection = createEjectionFrame();
  const crashReport = createCrashReport(hudRoot);
  const groundFrame = createFootFrame();
  const actorFrames = createActorFrameTracker();
  let accumulator = 0;
  let lastFrameMs = performance.now();
  let lastCarInput: CarInput = IDLE_INPUT;
  let lastFrameBits = 0;
  let lastShelter = 0;
  let perfDue = 0;
  let fpsFrames = 0;
  let fpsMs = 0;
  let sceneShown = false;
  let wasInGarage = false;
  let lastDaylight = Number.NaN;
  let lastCopFleet: FleetView | null = null;
  const activeActorIds = new Set<number>();
  const parkedList: FleetCar[] = [];
  const copList: FleetCar[] = [];
  const spawnedBotRigs = new Set<number>();
  const rigVisibility = createRigVisibility();
  const emergency = emergencyView(stage.scene, rigPool);
  const pursuitEvents: ReturnType<CoastlineSim['step']> = [];
  const colliderUsers: RoadUser[] = [];
  const frames = new Map<number, InputFrame>();
  const footCandidates: FootHitCandidate[] = [];
  const tagViews: NameTagView[] = [];
  const extraDots: MapDot[] = [];
  const burnableVehicles: Vehicle[] = [];
  const wallRayOrigin = { x: 0, y: 0, z: 0 };
  const wallRayDir = { x: 0, y: 0, z: 0 };

  const frame = (nowMs: number): void => {
    requestAnimationFrame(frame);
    const cpuStart = performance.now();
    const frameMs = nowMs - lastFrameMs;
    lastFrameMs = nowMs;
    const rawDt = clamp(frameMs / 1000, 1 / 240, 0.08);
    deathRecap.step(rawDt);
    const dt = rawDt * crashScale(sim.primaryHuman().player) * deathRecap.timeScale;
    state.elapsed += dt;

    const atmo = atmosphere.stepWeather(openWorld, hud.menu.settings, state.elapsed, dt);
    sim.wetness = atmo.wetness;

    const daylight = openWorld.daylight();
    const heroBefore = activeVehicle();
    pursuitEvents.length = 0;
    net.advanceCity?.(nowMs);
    const contactView = pursuit(rawDt, heroBefore, pursuitEvents);
    const trafficView = net.city?.active ? net.city.pose : contactView?.trafficView;
    if (pursuitEvents.length) processEvents(pursuitEvents);
    if (heroBefore) {
      colliderUsers.length = 0;
      for (const collider of sim.citizenBridge.colliders) colliderUsers.push(vehicleUser(collider));
      openWorld.activity.step(state.elapsed, dt, sim.primaryHuman().player.mode.kind === 'driving' ? heroBefore.car : sim.primaryHuman().player, colliderUsers, trafficView);
    }

    footCandidates.length = 0;
    for (const { id, player } of sim.humans.values()) {
      const body = pedestrianBody(player);
      if (body) footCandidates.push({ id, x: body.x, y: body.y, z: body.z, height: player.height });
    }
    for (const { id, player } of sim.bots) {
      const body = pedestrianBody(player);
      if (body) footCandidates.push({ id, x: body.x, y: body.y, z: body.z, height: player.height });
    }
    if (footCandidates.length > 0) {
      for (const hit of openWorld.activity.checkFootHits(footCandidates)) {
        const hitEvts = sim.hitActorFromTraffic(hit.actorId, hit.carX, hit.carZ, hit.carVx, hit.carVz, hit.speed);
        processEvents(hitEvts);
        audio.play('impact', 0.45);
      }
      for (const hit of livingCity.checkFootHits(footCandidates)) {
        const hitEvts = sim.hitActorFromTraffic(hit.actorId, hit.carX, hit.carZ, hit.carVx, hit.carVz, hit.speed);
        processEvents(hitEvts);
        audio.play('impact', 0.45);
      }
    }

    sim.shelter = lastShelter;
    sim.headlightsOff = garageSession.headlightsOff;
    accumulator += dt;
    let steps = 0, frameCarImpact = 0, firstSubstep = true;
    frames.clear();
    const walkers = livingCity.collectWalkers();
    const simStart = performance.now();
    while (accumulator >= DT && steps < MAX_STEPS_PER_FRAME) {
      const modeKind = sim.primaryHuman().player.mode.kind;
      const isDriving = modeKind === 'driving';
      phone.step(walkers);
      const input = controls.sample(!garageSession.mapOpen, false, isDriving, firstSubstep);
      if (phone.open) state.buildKind = null;
      const sampled = phone.open ? { ...input, b: input.b & ~(BTN.FIRE | BTN.FIRE_P | BTN.ADS | BTN.RELOAD_P) } : input;
      const buildMasked = state.buildKind && modeKind === 'on-foot'
        ? { ...sampled, b: (sampled.b & ~(BTN.FIRE | BTN.FIRE_P | BTN.ADS | BTN.RELOAD_P | BTN.HOLSTER_P)) | BTN.BUILD }
        : sampled;
      if (firstSubstep) net.sendInput(buildMasked);
      let stepInput = firstSubstep ? buildMasked : stripEdges(buildMasked);
      if (garageSession.inGarage && isDriving) {
        stepInput = { ...stepInput, b: stepInput.b & ~(BTN.FWD | BTN.BACK | BTN.LEFT | BTN.RIGHT | BTN.JUMP | BTN.SPRINT) };
      }
      lastFrameBits = stepInput.b;
      firstSubstep = false;
      frames.set(1, stepInput);

      const hv = activeVehicle();
      const rawDriveInput = isDriving ? carInputFromFrame(sampled) : IDLE_INPUT;
      lastCarInput = garageSession.inGarage ? IDLE_INPUT : rawDriveInput;
      if (isDriving) state.buildKind = null;

      if (hv) {
        state.prevCar.x = hv.car.x;
        state.prevCar.y = hv.air.y;
        state.prevCar.z = hv.car.z;
        state.prevCar.yaw = hv.car.yaw;
        state.prevCar.pitch = hv.air.pitch;
        state.prevCar.roll = hv.air.roll;
      }
      actorFrames.captureVehicles(sim.vehicles);
      actorFrames.captureHeroWheels(hv);
      emergency.capture(sim);
      const gearBefore = hv?.car.gear ?? 0;
      const fromX = hv?.car.x ?? 0;
      const fromZ = hv?.car.z ?? 0;
      const intact = isDriving && hv && !hv.car.structure?.glass;
      groundFrame.capture(sim.primaryHuman().player);
      ejection.capture(sim.primaryHuman().player);
      for (const h of sim.humans.values()) actorFrames.capturePlayer(h.player);
      for (const bot of sim.bots) actorFrames.capturePlayer(bot.player);
      for (const unit of sim.street.patrols.units.values()) {
        for (const officer of unit.officers) actorFrames.capturePlayer(officer.player);
      }
      const events = sim.step(frames);
      const recovering = sim.primaryHuman().player;
      if (isDriving && recovering.ragdoll?.ejected) {
        accumulator = DT + (accumulator - DT) * crashScale(recovering);
        if (hv && intact) glass.burst(hv);
      }
      if (recovering.recovery > 0 || recovering.ragdoll?.ejected) {
        controls.yaw = recovering.yaw;
        controls.pitch = recovering.pitch;
        state.buildKind = null;
        lastFrameBits = 0;
      }
      if (hv) {
        garageSession.step(hv.car, hv.air.airborne, rawDriveInput, DT, isDriving);
        if (isDriving && !garageSession.inGarage) {
          const bump = openWorld.activity.bump(hv.car, fromX, fromZ, hv.air.y);
          frameCarImpact = Math.max(frameCarImpact, hv.car.impact);
          if (bump.pedestrian) {
            audio.play('impact', 0.25);
            cameraRig.shakeCar(0.075);
          }
          carFx.stepWallScrape(hv.car, hv.air.y, DT);
          const hit = carFx.onImpact(hv.car, hv.air.y, heroCar.current);
          if (hit) {
            audio.play(hit.sound, hit.loudness, 0.9 + Math.random() * 0.2);
            cameraRig.shakeCar(hit.shake);
          }
          driveAcoustics.step({
            gearBefore, gearAfter: hv.car.gear, rpm: hv.car.rpm, throttle: lastCarInput.throttle,
            speed: hv.car.speed, reversing: hv.car.forwardSpeed < -0.5, boosting: hv.car.boosting, onRoad: hv.car.onRoad, surface: hv.air.surface,
            wetness: sim.wetness, curbStrike: hv.air.curbStrike, landed: hv.air.landed, hadCrashImpact: hit !== null, dt: DT,
          });
        } else {
          driveAcoustics.reset();
        }
      }
      processEvents(events);
      accumulator -= DT;
      steps++;
    }
    if (steps === MAX_STEPS_PER_FRAME) accumulator = 0;
    state.lastSimMs = performance.now() - simStart;

    const alpha = accumulator / DT;
    const human = sim.primaryHuman();
    const player = human.player;
    const presented = player.ragdoll?.ejected
      ? ejection.sample(player, alpha)
      : (player.ragdoll || !player.alive)
        ? actorFrames.samplePlayer(player, alpha)
        : groundFrame.sample(player, alpha);
    crashReport(presented);
    const heroVeh = activeVehicle();
    const isDriving = player.mode.kind === 'driving';
    hud.setOnFoot(!isDriving);
    touch?.setMode(touchMode({
      modeKind: player.mode.kind, alive: player.alive, flying: heroVeh?.kind === 'jet' || heroVeh?.kind === 'ufo', phoneOpen: phone.open,
      covered: hud.menu.isOpen || garageSession.mapOpen || garageSession.inGarage,
    }));

    let carX = heroVeh?.car.x ?? 0, carY = heroVeh?.air.y ?? 0, carZ = heroVeh?.car.z ?? 0, carYaw = heroVeh?.car.yaw ?? 0;
    let carPitch = heroVeh?.air.pitch ?? 0, carRoll = heroVeh?.air.roll ?? 0;
    const promotableHero = Boolean(heroVeh && isPromotableVehicleKind(heroVeh.kind));
    const needHeroSwap = Boolean(heroVeh && promotableHero && (heroVeh.kind !== heroCar.desiredId || (isSpecialVehicleId(heroVeh.kind) && heroCar.activeId !== heroVeh.kind)));
    if (heroVeh && (heroVeh !== state.lastHeroVeh || heroVeh.id !== state.heroVehicleId || needHeroSwap)) {
      state.prevCar = { x: heroVeh.car.x, y: heroVeh.air.y, z: heroVeh.car.z, yaw: heroVeh.car.yaw, pitch: heroVeh.air.pitch, roll: heroVeh.air.roll };
      state.lastHeroVeh = heroVeh;
      state.heroVehicleId = heroVeh.id;
      state.heroPaint = heroVeh.paint;
      if (isPromotableVehicleKind(heroVeh.kind) && needHeroSwap) {
        void heroCar.select(
          heroVeh.kind,
          () => ({ x: heroVeh.car.x, y: heroVeh.air.y, z: heroVeh.car.z, yaw: heroVeh.car.yaw }),
          (visual, loadedId) => {
            if (loadedId === 'sedan') visual.setPaintHex?.(heroVeh.livery ?? null);
            else if (isHeroVehicleId(loadedId)) visual.setPaint?.(heroVeh.paint);
          },
        );
      } else {
        if (heroVeh.kind === 'sedan') heroCar.current.setPaintHex?.(heroVeh.livery ?? null);
        else if (isHeroVehicleId(heroVeh.kind)) heroCar.current.setPaint?.(heroVeh.paint);
        heroCar.current.resetRide?.();
      }
    }
    const activeCarVisual = heroCar.current;
    const promotedHeroActive = Boolean(heroVeh && promotableHero && heroCar.activeId === heroVeh.kind);
    if (heroVeh) {
      heroCar.setVisible(promotedHeroActive);
      if (promotedHeroActive && heroVeh.kind === 'cruiser') {
        activeCarVisual.setSiren?.(sim.police.heat.level > 0 || heroVeh.car.boosting || (lastFrameBits & BTN.HORN) !== 0, state.elapsed);
      }
      carX = lerp(state.prevCar.x, heroVeh.car.x, alpha);
      carY = lerp(state.prevCar.y, heroVeh.air.y, alpha);
      carZ = lerp(state.prevCar.z, heroVeh.car.z, alpha);
      carYaw = state.prevCar.yaw + wrapAngle(heroVeh.car.yaw - state.prevCar.yaw) * alpha;
      carPitch = lerp(state.prevCar.pitch, heroVeh.air.pitch, alpha);
      carRoll = state.prevCar.roll + wrapAngle(heroVeh.air.roll - state.prevCar.roll) * alpha;

      activeCarVisual.place(carX, carZ, carYaw);
      activeCarVisual.root.rotation.order = 'YXZ';
      activeCarVisual.root.position.y = carY;
      activeCarVisual.root.rotation.x = carPitch;
      activeCarVisual.root.rotation.z = carRoll;
      activeCarVisual.setHatchOpen?.(garageSession.hatchOpen);
      activeCarVisual.updateDriverDoor(modeForVehicleDoor(player.mode, heroVeh.id), heroVeh.car, dt, heroVeh.doorHold > 0);
      activeCarVisual.root.updateMatrixWorld(true);
      for (let i = 0; i < activeCarVisual.wheels.length; i++) {
        const w = activeCarVisual.wheels[i];
        if (!w) continue;
        const cornerIdx = (w.z >= 0 ? 0 : 2) + (w.x >= 0 ? 0 : 1);
        const rapierOff = actorFrames.sampleHeroWheel(heroVeh, cornerIdx, alpha);
        if (rapierOff !== undefined) {
          wheelYOffsets[i] = rapierOff;
        } else {
          activeCarVisual.localToWorld(w.x, 0, w.z, wheelWorld);
          wheelYOffsets[i] = wheelRoadOffset(w.z, carY, heroVeh.air.pitch, carGroundAt(sim.world.malibu, wheelWorld.x, wheelWorld.z), w.x, heroVeh.air.roll);
        }
      }
      wallRayOrigin.x = carX;
      wallRayOrigin.y = carY + 0.72;
      wallRayOrigin.z = carZ;
      wallRayDir.x = Math.sin(carYaw);
      wallRayDir.y = 0;
      wallRayDir.z = Math.cos(carYaw);
      const wallAhead = sim.world.shotRayDist(wallRayOrigin, wallRayDir, 30);
      heroCar.setEnvironmentLight(stage.scene.environmentIntensity);
      if (daylight !== lastDaylight) {
        lastDaylight = daylight;
        heroCar.setDaylight(daylight);
        openWorld.activity.setDaylight(daylight);
        parkedFleet?.setDaylight(daylight);
        state.copFleet?.setDaylight(daylight);
        remoteVehicles.setDaylight(daylight);
        lastCopFleet = state.copFleet;
      } else if (state.copFleet && state.copFleet !== lastCopFleet) {
        lastCopFleet = state.copFleet;
        state.copFleet.setDaylight(daylight);
      }
      activeCarVisual.update(heroVeh.car, isDriving ? lastCarInput : IDLE_INPUT, wallAhead, dt, {
        grounded: !heroVeh.air.airborne && heroVeh.air.surface !== 'water',
        landingSpeed: heroVeh.air.landed,
        sport: garageSession.sportSuspension || heroVeh.tune.id === 'grip',
        offsets: wheelYOffsets,
        rapierDriven: heroVeh.air.rapierOffsets !== undefined,
      }, alpha);
      activeCarVisual.damage.update(dt);
      activeCarVisual.root.updateMatrixWorld(true);
    }

    const focusX = isDriving && heroVeh ? carX : presented.x, focusY = isDriving && heroVeh ? carY : presented.y, focusZ = isDriving && heroVeh ? carZ : presented.z, focusYaw = isDriving && heroVeh ? carYaw : presented.yaw;

    venue.sky.follow(focusX, focusZ);
    const detailViewport = stage.detailViewportSize();
    const tier = stage.activeQuality();
    const streetShelter = venue.update({
      x: focusX, y: focusY, z: focusZ, yaw: focusYaw, trackIndex: heroVeh?.car.trackIndex ?? 0,
      viewportWidth: detailViewport.width, viewportHeight: detailViewport.height,
      treeDetailMetres: tier.treeDetailMetres, hillOakMetres: tier.hillOakMetres,
      townDetailMetres: tier.townDetailMetres, grassDensity: tier.grassDensity,
    });
    const shelter = Math.max(streetShelter, openWorld.shelter(focusX, focusY, focusZ));
    lastShelter = shelter;
    const exposedRain = atmo.rain * (1 - Math.max(0, Math.min(1, shelter)));
    const streetWater = sprayWater(atmo.rain, venue.road.retained.value);
    const heroMaxHp = heroVeh ? vehicleMaxHp(heroVeh.kind) : vehicleMaxHp('coupe');
    if (heroVeh) {
      const carShelter = isDriving ? shelter : openWorld.shelter(carX, carY, carZ);
      const exposure = garageSession.inGarage ? 0 : 1 - THREE.MathUtils.clamp(carShelter, 0, 1);
      const carRain = exposure * atmo.rain;
      const water = { exposedRain: carRain, roadMoisture: atmo.wetness, tyreWater: exposure * streetWater };
      activeCarVisual.updateFinish?.(carRain, heroVeh.car.speed, dt);
      carFx.emit(heroVeh.car, activeCarVisual, isDriving ? lastCarInput : IDLE_INPUT, dt, water, isDriving && !garageSession.inGarage, heroVeh.air.airborne, 1 - heroVeh.hp / heroMaxHp, heroVeh.hp <= 0, heroVeh.air.surface === 'water', heroVeh.kind === 'ufo');
    }

    stage.setCoastalSun(venue.sky.coastalSun);
    stage.setExposure(venue.sky.exposure);

    const driveLook = controls.readDriveLook();
    const lookBack = isDriving && driveLook.back;
    if (isDriving && heroVeh) {
      if (garageSession.inGarage !== wasInGarage) {
        wasInGarage = garageSession.inGarage;
        cameraRig.setDriveMode(wasInGarage ? 'orbit' : 'chase', heroVeh.car);
      }
      cameraRig.turnDrive(driveLook.pixelsX, driveLook.pixelsY);
    } else {
      wasInGarage = false;
    }
    const adsHeld = (lastFrameBits & BTN.ADS) !== 0 && human.inv.reloading <= 0 && activeWeapon(human.inv) !== null;
    const shoulderLeft = (lastFrameBits & BTN.SHOULDER_L) !== 0;
    hudRoot.classList.toggle('left-shoulder', shoulderLeft);
    hudRoot.classList.toggle('recovering', player.recovery > 0);
    const activeW = activeWeapon(human.inv);
    cameraRig.update(
      stage.camera, presented, heroVeh, sim.world, shoulderLeft, adsHeld && !isDriving && state.buildKind === null,
      activeW ? WEAPONS[activeW.id].zoom : 1.25, lookBack,
      controls.freeLookYaw + human.recoilYaw + human.swayYaw, controls.freeLookPitch, human.recoilPitch + human.swayPitch, dt,
      { x: carX, y: carY, z: carZ, yaw: carYaw, hoodMount: heroVeh ? activeCarVisual.hoodCameraWorld(hoodCameraWorld, lookBack) : undefined },
      deathRecap.cameraPose(presented),
    );
    applyQaCameraOverride(stage.camera, getQaCameraOverride?.() ?? null);
    stage.camera.updateMatrixWorld();
    phone.showPickup();
    const eye = stage.camera.position;
    const lensShelter = garageSession.inGarage || atmo.rain <= 0 ? 1 : openWorld.shelter(eye.x, eye.y, eye.z);
    atmosphere.updateVisuals(eye, stage, state.elapsed, atmo.rain, lensShelter, atmo.sunset, promotedHeroActive ? activeCarVisual.root : undefined);

    if (heroVeh) stage.setExhaustHeat(activeCarVisual.root.matrixWorld, activeCarVisual.exhausts, detailViewport.height, heroVeh.car.speed, heroVeh.car.boosting ? 1 : lastCarInput.throttle, atmo.wetness, dt);
    venue.sky.update(stage.camera, state.elapsed);
    const probeTex = sceneShown && state.elapsed >= BOOT_ASSETS.revealSettleSeconds && heroVeh && vehicleProbe.update(carX, carY, carZ, state.elapsed, stage.reflection.strength, isDriving ? null : stage.camera, probeEnvironmentKey(openWorld.daylight(), atmo.rain, atmo.sunset));
    if (probeTex) heroCar.setReflectionProbe(probeTex);

    const speedForLens = isDriving && heroVeh && !garageSession.inGarage ? heroVeh.car.forwardSpeed : 0;
    const rush = isDriving && heroVeh ? smoothstep(38, CAR.boostTopSpeed, heroVeh.car.speed) : 0;
    stage.setLens(rush, isDriving && Boolean(heroVeh?.car.boosting), speedForLens, activeCarVisual.root.matrixWorld, rawDt);

    carFx.beginNearbyExhaust(stage.camera.position.x, stage.camera.position.z, tier.trafficExhaustMetres);
    const exhaustOffer = tier.trafficExhaustMetres > 0 ? carFx.offerExhaust : undefined;

    const myRelProg = human.inv.reloading > 0 && human.inv.reloadTotal > 0 ? 1 - human.inv.reloading / human.inv.reloadTotal : 0;
    const localLoadout = encodeRemoteLoadout(buildLocalRemoteLoadout(
      garageSession.cosmetics,
      garageSession.underglowActive,
      garageSession.headlightsOff,
      rankInfoForRep(career.state.rep),
    ));
    net.sendPose({
      vx: heroVeh?.car.vx, vz: heroVeh?.car.vz,
      fallRemaining: player.ragdoll?.timer, ejected: player.ragdoll?.ejected,
      x: focusX, y: focusY, z: focusZ,
      yaw: isDriving && heroVeh ? carYaw : player.yaw, pitch: isDriving && heroVeh ? heroVeh.air.pitch : player.pitch,
      hp: player.hp, shield: player.shield, alive: player.alive, driving: isDriving && heroVeh !== null,
      speed: isDriving && heroVeh ? heroVeh.car.speed : Math.hypot(player.vx, player.vz), paint: heroVeh?.paint ?? state.heroPaint,
      vehicleKind: heroVeh?.kind ?? garageSession.activeVehicleId,
      bench: player.mode.kind === 'bench' ? player.mode.progress : undefined,
      recovery: player.recovery, gesture: player.gesture, sprinting: player.sprinting, weapon: activeW ? activeW.id : null, crouched: player.crouched, ads: adsHeld && !isDriving && state.buildKind === null,
      reloading: human.inv.reloading > 0, reloadProgress: myRelProg, ragdoll: player.ragdoll !== null,
      hammerActive: !isDriving && state.buildKind !== null, steer: heroVeh?.car.wheelAngle ?? 0, kills: human.kills,
    }, localLoadout);
    worldSync.step();
    sim.remoteManagedDrops = net.state === 'online' && net.hostId !== null && !net.isRoomHost;
    const actors = net.remoteActors(dt);
    const heroPose = heroVeh ? { id: heroVeh.id, x: carX, y: carY, z: carZ, yaw: carYaw, pitch: carPitch, roll: carRoll } : undefined;
    const remotes = contactView ? actors.map(actor => contactView.remoteView(actor, heroPose)) : actors;
    state.latestRemotes = actors;
    pvp.stepVehicleRams(heroVeh, isDriving, actors, dt);
    remoteCosmeticsFx.update(remotes, state.elapsed);

    updateParkedFleet({
      parkedFleet, parkedList, vehicles: sim.vehicles, heroVeh, remotes, handlesRemoteKind: remoteVehicles.handles, elapsed: state.elapsed, camera: stage.camera, exhaustOffer, actorFrames, alpha,
    });
    remoteVehicles.update(remotes, state.elapsed, stage.camera, exhaustOffer, sim.vehicles, heroVeh);
    activeActorIds.clear();
    copList.length = 0;
    openWorld.activity.claimed.length = 0;
    emergency.render(
      sim,
      activeActorIds,
      openWorld.activity.claimed,
      copList,
      groundProbe,
      dt,
      state.elapsed,
      alpha,
      heroPose,
      promotedHeroActive ? heroVeh?.id : undefined,
      actorFrames,
      steps * DT,
      contactView?.driver,
    );
    state.copFleet?.update(copList, state.elapsed, stage.camera, exhaustOffer);

    const axes = stage.camera.matrixWorld.elements;
    livingCity.stepAndDraw({ speedUnit: hud.menu.settings.speedUnit, trafficView, worldTime: atmo.worldTime, daylight, elapsed: state.elapsed, dt, focusX, focusZ, heroX: isDriving && heroVeh ? heroVeh.car.x : player.x, heroZ: isDriving && heroVeh ? heroVeh.car.z : player.z, heroYaw: heroVeh?.car.yaw, heroKind: heroVeh?.kind, heroSpeed: heroVeh?.car.speed ?? 0, isDriving, rain: atmo.rain, talking: player.gesture === 'talk', aiming: adsHeld && state.buildKind === null, remotes, rightX: axes[0] ?? 1, rightZ: axes[2] ?? 0, exhaustOffer });
    openWorld.activity.draw(focusX, focusZ, tier.treeDetailMetres, state.elapsed, stage.camera, exhaustOffer, (offer) => {
      livingCity.offerWalkers(offer, focusX, focusZ);
      let ejectSlot = 0;
      for (const h of sim.humans.values()) {
        const m = h.player.mode;
        if (m.kind !== 'entering-vehicle' || m.phase !== 'eject' || !m.occupant || m.occupant.committed || m.occupant.kind === 'cop') continue;
        const occ = m.occupant;
        const v = sim.street.fleet.find((cand) => cand.id === m.vehicleId);
        const key = EJECTED_WALKER_KEY + ejectSlot++;
        const { seed, look } = (occ.kind === 'citizen' ? livingCity.identify(occ.sourceId) : null) ?? { seed: occ.seed, look: undefined };
        if (occ.progress <= 0.05 && v) {
          offer({
            x: v.car.x, y: v.air.y, z: v.car.z, yaw: v.car.yaw, pitch: v.air.pitch, roll: v.air.roll,
            stride: 0, walking: false, waiting: false, look, vehicleKind: v.kind,
          }, seed, 'driver', key);
        } else {
          offer({ x: occ.x, y: occ.y, z: occ.z, yaw: occ.yaw, stride: occ.progress * 1.4, walking: true, waiting: false, look }, seed, 'street', key);
        }
      }
    }, groundProbe, sim.world.phys);
    const gull = openWorld.gullCall(state.elapsed, focusX, focusZ, axes[0] ?? 1, axes[2] ?? 0);
    if (gull) audio.play('coastal-gulls', gull.volume, gull.rate, gull.pan);
    const shoreZ = shoreAt(sim.world.malibu.map, focusX);
    coastalAmbience.update({ x: focusX, y: focusY, z: focusZ, shoreZ, shelter, driving: isDriving, elapsed: state.elapsed, rightX: axes[0] ?? 1, rightZ: axes[2] ?? 0 });
    carFx.update(dt, exposedRain, streetWater, roadExposure);
    glass.update(dt, presented.ragdoll?.ejected ? presented.ragdoll.elapsed : undefined);
    burnableVehicles.length = 0;
    for (const v of sim.vehicles) burnableVehicles.push(v);
    for (const v of sim.street.fleet) {
      if (v.kind === 'cruiser' && !sim.vehicles.includes(v)) burnableVehicles.push(v);
    }
    wrecks.update(dt, burnableVehicles, heroVeh, activeCarVisual, sim.world.groundAt);

    rigVisibility.prepare(stage.camera, focusX, focusZ, stage.reflection.strength.value > 0 || stage.pacific.uniforms.uPacificStrength.value > 0);
    const cabin = isDriving && promotedHeroActive ? activeCarVisual.cabinMatrix : undefined;
    if (cabin) {
      cabinPosition.setFromMatrixPosition(cabin);
      cabinAngles.setFromRotationMatrix(cabin, 'YXZ');
    }
    updateActorRigs({
      sim, rigPool, activeActorIds, spawnedBotRigs, presented, heroVeh, remotes, buildKind: state.buildKind,
      heroPose: cabin ? { x: cabinPosition.x, y: cabinPosition.y, z: cabinPosition.z, yaw: cabinAngles.y, pitch: cabinAngles.x, roll: cabinAngles.z } : heroPose,
      adsHeld, phoneOpen: phone.open, focusX, focusZ,
      nearBotRigDistSq: BOOT_ASSETS.nearBotRigDistSq, revealSettleSeconds: BOOT_ASSETS.revealSettleSeconds,
      sceneShown, elapsed: state.elapsed, dt, steps, alpha, actorFrames, groundProbe, rigVisibility,
      ambientWetness: Math.max(atmo.rain, atmo.wetness * 0.55),
      heroShelter: shelter,
      shelterAt: openWorld.shelter,
    });
    openWorld.surf.update(dt, presented, shoreZ, !isDriving && activeActorIds.has(human.id) ? rigPool.getOrCreate(human.id) : null);
    const { waves, retained } = venue.road;
    const exposed = !garageSession.inGarage && shelter < ROAD_WAVES.cover;
    const rolling = exposed && promotedHeroActive && isDriving && heroVeh && heroVeh.kind !== 'ufo'
      && heroVeh.car.onRoad && !heroVeh.air.airborne && heroVeh.air.surface !== 'water' ? heroVeh : null;
    if (waves.begin(focusX, focusZ, dt, retained.value, rolling?.id ?? null)) {
      if (rolling) waves.drive(activeCarVisual, rolling.car.speed, dt);
      if (exposed && player.mode.kind === 'on-foot' && player.grounded && player.alive && !player.platform
          && !player.ragdoll && !player.swimming && !player.sliding && !player.mantle && player.chute === 'none' && activeActorIds.has(human.id)) {
        const rig = rigPool.getOrCreate(human.id);
        for (const side of rig.footPlanter.landed) waves.foot(ballBone(rig.root, side).getWorldPosition(wheelWorld));
      }
      waves.publish();
    }
    footMotion.update({
      onFoot: player.mode.kind === 'on-foot', alive: player.alive, ragdoll: player.ragdoll !== null,
      x: player.x, z: player.z, vy: player.vy, grounded: player.grounded,
      sprinting: player.sprinting, crouched: player.crouched, sliding: player.sliding,
      mantling: player.mantle !== null, swimming: player.swimming,
      surface: sim.world.surfaceAt(player.x, player.z), sheltered: lastShelter > 0.5, activeSlot: human.inv.activeSlot,
      weapon: state.buildKind === null && activeW ? activeW.id : null,
    });
    driveFeedback.update({
      driving: isDriving, alive: player.alive, inGarage: garageSession.inGarage,
      boost: heroVeh?.car.boost ?? 1, boosting: Boolean(heroVeh?.car.boosting),
      boostCooldown: heroVeh?.car.boostCooldown ?? 0,
      driftActive: human.drift.active, driftPoints: human.drift.current,
      chassisHealth: heroVeh ? Math.max(0, heroVeh.hp / heroMaxHp) : 1,
    });
    const roadTraffic = livingCity.collectTraffic(openWorld.activity.trafficCars);
    freeroamActivity.step(heroVeh, isDriving, player.alive, roadTraffic, frameCarImpact, state.elapsed, dt);
    worldEvents.step(heroVeh, isDriving, state.elapsed, dt);
    const activityWaypoint = freeroamActivity.collectMarkers(heroVeh, isDriving, remotes, focusX, focusZ, extraDots, tagViews);
    const eventWaypoint = worldEvents.collectMarkers(extraDots);
    const waypoint = activityWaypoint?.kind === 'sprint' || activityWaypoint?.kind === 'drift' ? activityWaypoint : (eventWaypoint ?? activityWaypoint);
    nameTags.update(tagViews, stage.camera, dt);

    const buildPreview = state.buildKind && player.mode.kind === 'on-foot'
      ? computeBuildPreview(state.buildKind, player.x, player.y, player.z, player.yaw, state.buildRotSteps, sim.world, sim.builds, sim.vehicles)
      : null;
    fx.syncLoot(sim.loot.items, sim.loot.chests, state.elapsed, sim.world.groundAt, stage.camera);
    fx.syncSupplyDrops(sim.supplyDrops.active, state.elapsed);
    fx.syncBuilds(sim.builds.pieces, buildPreview);
    fx.update(dt);
    const throwFrame = throwCtrl.step(sim, controls, state.buildKind, dt);
    throwableFx.sync(sim.throwables.projectiles, sim.throwables.clouds, throwFrame.preview, throwFrame.previewKind, state.elapsed, dt);
    pursuitOverlay.update(sim.police.tactics, sim.police.heat.level, sim.world.groundAt, heroVeh?.car.structure?.wheels ?? null, isDriving, state.elapsed, dt);

    const driveAud = driveAudio.step({
      isDriving, inGarage: garageSession.inGarage, heroVeh, lastCarInput,
      focusX, focusZ, focusYaw, rain: atmo.rain, wetness: atmo.wetness, shelter,
      police: sim.police, traffic: roadTraffic, axes: getListenerAxes(), elapsed: state.elapsed, dt,
    });
    hud.update({
      speedKmh: (heroVeh?.car.speed ?? 0) * METRES_PER_SECOND_TO_KMH, gear: heroVeh?.car.gear ?? 0,
      reversing: (heroVeh?.car.forwardSpeed ?? 0) < -0.5, rpm: heroVeh?.car.rpm ?? 0,
      boost: heroVeh?.car.boost ?? 1, boosting: Boolean(heroVeh?.car.boosting),
      boostCooldown: heroVeh?.car.boostCooldown ?? 0, damage: heroVeh ? Math.max(heroVeh.car.damage, 1 - heroVeh.hp / heroMaxHp) : 0,
      driftPoints: human.drift.current, driftMultiplier: human.drift.multiplier,
      driftActive: human.drift.active, total: human.drift.total, bestDrift: human.drift.best,
      cash: human.cash, draft: driveAud.draft, turboPsi: driveAud.turbo.psi,
      vehicleKind: heroVeh?.kind, altitudeMetres: heroVeh ? vehicleAltitudeMetres(heroVeh.air.y, sim.world.groundAt(heroVeh.car.x, heroVeh.car.z)) : 0,
      airborne: Boolean(heroVeh?.air.airborne), onWater: heroVeh?.air.surface === 'water',
      telemetry: heroVeh ? buildDriveTelemetryView(heroVeh.car, human.manualDrive) : undefined,
    }, dt);

    garageSession.updateHud(
      sim, focusX, focusZ, focusYaw, isDriving && heroVeh ? heroVeh.air.surface : sim.world.surfaceAt(focusX, focusZ),
      isDriving ? (heroVeh?.car.speed ?? 0) : 0, isDriving, dt, extraDots, freeroamActivity.medalRecords(),
    );
    combatIndicators.update(focusX, focusZ, focusYaw, stage.camera, waypoint ?? garageSession.gpsWaypoint(sim.world.groundAt), dt);
    streakCallout.update(dt);
    career.update(dt);
    lobbyBoard.update(net.state === 'online', {
      name: playerName, kills: human.kills, streak: human.streak, bestStreak: human.bestStreak,
      cash: human.cash, bounties: sim.bounty.completed, driving: isDriving, paint: heroVeh?.paint ?? state.heroPaint,
      bestSprintSeconds: freeroamActivity.bestSprintSeconds(), bestJumpMetres: freeroamActivity.bestJumpMetres(),
      bestSpeedKmh: freeroamActivity.bestSpeedKmh(), speedUnit: hud.menu.settings.speedUnit,
      bestDriftZoneScore: freeroamActivity.bestDriftZoneScore(),
      medalSummary: freeroamActivity.medalSummary(), career: career.state,
    }, remotes, focusX, focusZ);
    onFootHud.update(
      sim, state.buildKind, controls.locked, adsHeld && !isDriving && state.buildKind === null, dt,
      freeroamActivity.objectiveBanner(focusX, focusZ, focusYaw, isDriving), (lastFrameBits & BTN.SPRINT) !== 0, throwFrame.cookHud,
      deathRecap.active,
    );
    damageNumbers.update(dt);
    onFrameMs?.(frameMs);
    fpsFrames += 1;
    fpsMs += frameMs;
    perfDue -= rawDt;
    if (perfDue <= 0) {
      perfDue = PERF_READOUT_SECONDS;
      const drawn = stage.drawnSize();
      hud.perf(fpsMs > 0 ? (1000 * fpsFrames) / fpsMs : 0, drawn.width, drawn.height);
      fpsFrames = 0;
      fpsMs = 0;
    }

    const renderStart = performance.now();
    stage.render(dt);
    const cpuEnd = performance.now();
    state.lastRenderMs = cpuEnd - renderStart;
    state.lastCpuMs = cpuEnd - cpuStart;
    if (!sceneShown) {
      sceneShown = true;
      progress.finish();
      setTimeout(releaseBootGate, BOOT_ASSETS.deferredReleaseMs);
    }
  };

  return () => {
    lastFrameMs = performance.now();
    requestAnimationFrame(frame);
  };
}
