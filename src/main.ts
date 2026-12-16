import { createFootFrame } from './character/foot-frame.ts';
import { createEjectionFrame } from './character/ejection-frame.ts';
import { crashScale } from '../sim/ejection.ts';
import './styles/hud.css';
import './styles/dashboard.css';
import './styles/onfoot.css';
import './styles/phone.css';
import { createPhone } from './hud/phone.ts';
import { vehicleAltitudeMetres } from './hud/flight-hud.ts';
import './styles/combat-hud.css';
import './styles/damage-numbers.css';
import './styles/garage-studio.css';
import './styles/tactical-hud.css';
import './styles/gunplay-hud.css';
import './styles/sprint-hud.css';
import './styles/menu.css';
import * as THREE from 'three';
import { encodeRemoteLoadout } from '../net/mp-sync-codecs.ts';
import { rankInfoForRep } from '../sim/career-rep.ts';
import { computeBuildPreview, type BuildKind } from '../sim/building.ts';
import { CAR, IDLE_INPUT } from '../sim/car.ts';
import { DT } from '../sim/clock.ts';
import { carInputFromFrame, createCoastlineSim } from '../sim/game.ts';
import { BTN, stripEdges, type InputFrame } from '../sim/input.ts';
import { activeWeapon } from '../sim/inventory.ts';
import { clamp, lerp, smoothstep, wrapAngle } from '../sim/math.ts';
import { wheelRoadOffset } from '../sim/suspension.ts';
import { pedestrianBody } from '../sim/vehicle-impacts.ts';
import { isHeroVehicleId, isPlayerVehicleId, isSpecialVehicleId, vehicleMaxHp, type PlayerVehicleId } from '../sim/vehicle-catalog.ts';
import { WEAPONS } from '../sim/weapons.ts';
import { emergencyView } from './world/open-world/emergency.ts';
import { pushOutOfBlocks, shoreAt } from '../sim/world/world.ts';
import { carGroundAt } from '../sim/world/wheel-ground.ts';
import { createAudio, MIX } from './audio/audio.ts';
import { createCoastalAmbience } from './audio/coastal-ambience.ts';
import { createCombatSfx } from './audio/combat-sfx.ts';
import { createReloadAudio } from './audio/reload-audio.ts';
import { createDriveAcousticsTracker } from './audio/drive-acoustics.ts';
import { createDriveFeedbackTracker } from './audio/drive-feedback.ts';
import { createDriveAudioCoordinator } from './drive-audio-frame.ts';
import { createFootMotionTracker, FOOT_MOTION_TUNE } from './audio/foot-motion-sfx.ts';
import { createRadioSession } from './audio/radio-session.ts';
import { createSfxVariator } from './audio/sfx-variation.ts';
import type { ShotSound } from './audio/sounds.ts';
import { createHybridCamera } from './camera/hybrid-camera.ts';
import { createRigVisibility, groundProbeFor } from './character/ground-probe.ts';
import { createDeathRecapSession } from './death-recap-session.ts';
import { createWorldEventsSession } from './world-events-session.ts';
import { createRainlineCarFx } from './fx/rainline-car-fx.ts';
import { createWindshieldBurst } from './fx/windshield.ts';
import { createThrowableFx } from './fx/throwable-fx.ts';
import { createRemoteCosmeticsFx } from './fx/remote-cosmetics-fx.ts';
import { createVehicleWreckFx } from './fx/vehicle-wreck-fx.ts';
import { createWorldFx } from './fx/world-fx.ts';
import { createCombatIndicators } from './hud/combat-indicators.ts';
import { createCareerSession } from './hud/career-session.ts';
import { createDamageNumbers } from './hud/damage-numbers.ts';
import { createFreeroamActivity } from './hud/freeroam-activity.ts';
import { createLobbyBoard } from './hud/lobby-board.ts';
import { createNameTags, type NameTagView } from './hud/name-tags.ts';
import { createOnFootHud } from './hud/onfoot-hud.ts';
import { createPursuitOverlay } from './hud/pursuit-hud.ts';
import { createStreakCallout, killConfirmBadge } from './hud/streak-callout.ts';
import { buildDriveTelemetryView } from './hud/drive-telemetry.ts';
import { createRainlineHud } from './hud/rainline-hud.ts';
import { createControls } from './input.ts';
import { createMultiplayerPvp } from './multiplayer-pvp.ts';
import { buildLocalRemoteLoadout } from './mp-loadout-sync.ts';
import { createWorldSync } from './world-sync.ts';
import { propLayout } from '../sim/world/prop-sync.ts';
import { receiveBuildingSun } from './render/building-sun.ts';
import { createLivingCitySession } from './living-city-session.ts';
import { createAtmosphereController, shouldPreloadNeon } from './render/atmosphere-control.ts';
import { createNetSession, formatPeerChangeFeed, type RemoteActorView } from './net-session.ts';
import { createRemoteVehicleFleet } from './remote-vehicle-fleet.ts';
import { installRuntimeKeys } from './runtime-keys.ts';
import { dispatchSimEvents } from './sim-events.ts';
import { createThrowableController } from './throwable-controller.ts';
import type { MapDot } from './hud/world-hud.ts';
import { createGarageSession } from './open-world/garage-session.ts';
import { element, readStorage } from './page.ts';
import { FULL_QUALITY } from './render/quality.ts';
import type { GameSettings } from './hud/game-settings.ts';
import { createStage } from './render/stage.ts';
import { probeEnvironmentKey, VehicleProbe } from './render/vehicle-probe.ts';
import { installSpringVariables } from './ui-spring.ts';
import { PAINT_STORAGE_KEY, paintById } from './world/car-model.ts';
import { createHeroCarManager } from './world/hero-car-manager.ts';
import { updateActorRigs, updateParkedFleet } from './world/actor-rigs-frame.ts';
import type { FleetCar, FleetView } from './world/open-world/fleet-view.ts';
import type { FootHitCandidate } from './world/open-world/town-activity.ts';
import { buildOpenWorldVenueAsync } from './world/open-world/venue-async.ts';
import { BOOT_ASSETS, loadDeferredPoliceFleet, primeSceneForCompile, resolveInitialBootVehicle, startBootAssets } from './boot-assets.ts';
import { armBootGate, releaseBootGate } from './boot-gate.ts';
import { createBootProgress } from './boot-progress.ts';
import { venueInfo } from './world/venue.ts';

const METRES_PER_SECOND_TO_KMH = 3.6, PERF_READOUT_SECONDS = 0.5, CAMERA_RADIUS = 0.7, MAX_STEPS_PER_FRAME = 6;

async function boot(): Promise<void> {
  armBootGate();
  installSpringVariables(document.documentElement.style);
  const progress = createBootProgress();
  const canvas = element('#game', HTMLCanvasElement);
  const hudRoot = element('#hud', HTMLDivElement);
  const params = new URLSearchParams(window.location.search);
  const stage = createStage(canvas);
  stage.renderer.toneMapping = THREE.AgXToneMapping;
  progress.setTarget(0.14, 'Loading Malibu…', 'Starting world layout & downloading assets');
  await progress.yieldFrame();
  const bootVehicle = resolveInitialBootVehicle();
  let heroPaint = bootVehicle.paint;
  const assets = startBootAssets(stage, heroPaint, bootVehicle.id);
  const openWorld = await buildOpenWorldVenueAsync(venueInfo('world'), stage, true, assets.townTrees, async (fraction, label, detail) => {
    progress.setTarget(fraction, label, detail);
    await progress.yieldFrame();
  }, () => assets.surfaceScans, shouldPreloadNeon(params));
  progress.setTarget(0.82, 'Finishing Assets…', 'Preparing coupe, character rigs & shadow atlas');
  await progress.yieldFrame();
  const [RAPIER, carVisual, rigPool, parkedFleet] = await Promise.all([assets.rapier, assets.carVisual, assets.rigPool, assets.parkedFleet, assets.buildingSun]);
  let copFleet: FleetView | null = null;
  loadDeferredPoliceFleet(stage, (fleet) => { copFleet = fleet; });
  const venue = openWorld.venue;
  stage.scene.add(venue.group);
  const atmosphere = createAtmosphereController(stage, params);
  window.addEventListener('pagehide', () => atmosphere.dispose(), { once: true });
  const carFx = createRainlineCarFx(stage);
  const fx = createWorldFx(rigPool.assets.weapons, rigPool.assets.items);
  const throwableFx = createThrowableFx();
  const remoteCosmeticsFx = createRemoteCosmeticsFx();
  const wrecks = createVehicleWreckFx(stage.scene);
  carVisual.setCoastFallback?.(true);
  carVisual.setPaint?.(heroPaint);
  for (const group of [carVisual.root, parkedFleet?.group]) if (group) receiveBuildingSun(group);
  stage.scene.add(fx.group, throwableFx.group, remoteCosmeticsFx.group, carVisual.root);
  const heroCar = createHeroCarManager({ scene: stage.scene, initialCoupe: carVisual, initialId: bootVehicle.id, initialPaint: heroPaint, onPrepareRoot: receiveBuildingSun });
  const remoteVehicles = createRemoteVehicleFleet({ scene: stage.scene, onPrepareRoot: receiveBuildingSun });
  if (parkedFleet) stage.scene.add(parkedFleet.group);
  const vehicleProbe = new VehicleProbe(stage.renderer, stage.scene, venue.group, venue.sky.dome);
  progress.setTarget(0.86, 'Starting Malibu Physics…', 'Building colliders & traffic simulation');
  await progress.yieldFrame();
  const sim = createCoastlineSim({ seed: 4242, RAPIER, traffic: openWorld.activity.cars, malibu: openWorld.world, initialMode: 'freeroam', startInCar: true });
  if (bootVehicle.id !== 'coupe') sim.setVehicleClass(1, bootVehicle.id);
  const initialVeh = sim.vehicles[0];
  if (initialVeh) initialVeh.paint = heroPaint;
  const hud = createRainlineHud(hudRoot);
  const audio = createAudio();
  const driveAudio = createDriveAudioCoordinator(audio);
  const combatSfx = createCombatSfx(), reloadAudio = createReloadAudio(), coastalAmbience = createCoastalAmbience();
  const onFootHud = createOnFootHud(hudRoot, {
    onHeartbeat: (intensity) => combatSfx.playHeartbeat(intensity),
    onHealComplete: () => combatSfx.playHealComplete(),
  }, stage.camera);
  const combatIndicators = createCombatIndicators(hudRoot);
  const pursuitOverlay = createPursuitOverlay(stage.scene, hudRoot);
  const lobbyBoard = createLobbyBoard(hudRoot);
  const streakCallout = createStreakCallout(hudRoot);
  const damageNumbers = createDamageNumbers(stage.camera);
  const nameTags = createNameTags();
  hudRoot.append(nameTags.element);
  const sfx = createSfxVariator();
  let buildKind: BuildKind | null = null;
  const controls = createControls(window, canvas, () => {
    const { player } = sim.primaryHuman();
    return player.alive && !player.ragdoll && player.mode.kind === 'on-foot';
  }, () => buildKind !== null && sim.primaryHuman().player.mode.kind === 'on-foot', () => sim.primaryHuman().player.mode.kind === 'entering-vehicle');
  controls.yaw = sim.primaryHuman().player.yaw;
  let joinShiftApplied = false;
  const net = createNetSession(params.get('server'), params.get('name') ?? 'Driver', (label, online) => onFootHud.setMultiplayerStatus(label, online), (playerId) => {
    const slot = Math.max(0, (playerId - 10) % 4);
    const hv = sim.vehicles[0];
    if (!hv || joinShiftApplied || slot === 0 || hv.car.speed > 1.5) return;
    joinShiftApplied = true;
    const fwdX = Math.sin(hv.car.yaw), fwdZ = Math.cos(hv.car.yaw);
    const lateral = (slot % 2) * -3.5, ahead = Math.floor(slot / 2) * 7.5 + (slot % 2) * 6.0;
    hv.car.x += fwdX * ahead + fwdZ * lateral;
    hv.car.z += fwdZ * ahead - fwdX * lateral;
    const h = sim.primaryHuman();
    if (h.player.mode.kind === 'driving') { h.player.x = hv.car.x; h.player.z = hv.car.z; }
    prevCar = { x: hv.car.x, y: hv.air.y, z: hv.car.z, yaw: hv.car.yaw, pitch: hv.air.pitch, roll: hv.air.roll };
  }, (name, joined) => onFootHud.pushFeed(formatPeerChangeFeed(name, joined), 'feat'), propLayout(sim.world.malibu));
  onFootHud.onToggleMultiplayer(() => net.toggle());

  const cameraRig = createHybridCamera();
  const footMotion = createFootMotionTracker({
    onStep: (surface, sprinting, crouched, sheltered) => combatSfx.playFootstep(surface, sprinting, crouched, sheltered),
    onJump: () => combatSfx.playJump(),
    onLand: (intensity) => combatSfx.playLand(intensity),
    onSlideStart: () => { combatSfx.playSlide(); cameraRig.kickFov(FOOT_MOTION_TUNE.slideFovKick); },
    onMantleStart: () => { combatSfx.playMantle(); cameraRig.kickFov(FOOT_MOTION_TUNE.mantleFovKick); },
    onWeaponDraw: (weapon) => combatSfx.playWeaponDraw(weapon),
  });
  cameraRig.setConfine((pos) => {
    const push = pushOutOfBlocks(openWorld.world, pos.x, pos.z, CAMERA_RADIUS, pos.y, 0.3);
    if (!push) return 0;
    pos.x += push.x;
    pos.z += push.z;
    return push.depth;
  });

  stage.applyTier(FULL_QUALITY);
  venue.sky.setShadowMapSize(FULL_QUALITY.shadowMapSize);
  vehicleProbe.setInterval(FULL_QUALITY.vehicleReflectionInterval);
  venue.road.tarSeal.value = Number(FULL_QUALITY.tarSeal);
  const applySettings = (settings: GameSettings): void => {
    cameraRig.setFovOffset(settings.fovOffset);
    cameraRig.setShakeScale(settings.cameraShake ? 1 : 0);
    cameraRig.setArrival(settings.motionEffects);
    controls.sensitivity = settings.sensitivity;
    stage.setRenderScale(settings.renderScale); stage.setAutoScale(settings.autoScale);
    stage.setMotionEffects(settings.motionEffects);
  };
  applySettings(hud.menu.settings);
  hud.menu.onChange(applySettings);

  const syncAudioSetting = (volume: number, muted: boolean): void => {
    audio.setVolume(volume, muted); driveAudio.setVolume(volume, muted); reloadAudio.setVolume(volume, muted); combatSfx.setMuted(muted, volume); coastalAmbience.setMuted(muted, volume);
  };
  syncAudioSetting(hud.audio.volume, hud.audio.muted);
  hud.onAudio((setting) => syncAudioSetting(setting.volume, setting.muted));

  let elapsed = 0;
  const playVaried = (group: string, pool: readonly ShotSound[], cooldown: number, baseVolume: number): boolean => {
    const shot = sfx.pick(group, pool, elapsed, cooldown, baseVolume);
    if (!shot) return false;
    audio.play(shot.sound, shot.volume, shot.rate);
    return true;
  };

  const { tuneRadio, skipRadio } = createRadioSession(hud, audio, playVaried);
  let buildRotSteps = 0;
  let heroVehicleId = initialVeh?.id ?? 1, lastHeroVeh = initialVeh ?? null;
  const activeVehicle = () => {
    const m = sim.primaryHuman().player.mode;
    if (m.kind === 'driving' || m.kind === 'entering-vehicle' || m.kind === 'exiting-vehicle') {
      return sim.vehicles.find((v) => v.id === m.vehicleId) ?? sim.vehicles[0] ?? null;
    }
    return sim.vehicles.find((v) => v.id === heroVehicleId) ?? sim.vehicles[0] ?? null;
  };

  const sendFeat = (text: string): void => { net.sendEvent({ k: 'feat', text }); };
  const career = createCareerSession({ hudRoot, audio, combatSfx, streakCallout, onFeat: sendFeat });
  const equipHeroVehicleClass = (vehicleId: PlayerVehicleId): void => {
    void heroCar.select(
      vehicleId,
      () => {
        const cur = activeVehicle();
        return cur ? { x: cur.car.x, y: cur.air.y, z: cur.car.z, yaw: cur.car.yaw } : null;
      },
      (visual, loadedId) => {
        if (isPlayerVehicleId(loadedId)) sim.setVehicleClass(1, loadedId);
        const cur = activeVehicle();
        visual.setPaint?.(cur?.paint ?? heroPaint);
        if (cur) prevCar = { x: cur.car.x, y: cur.air.y, z: cur.car.z, yaw: cur.car.yaw, pitch: cur.air.pitch, roll: cur.air.roll };
      },
    );
  };
  const garageSession = createGarageSession(openWorld.world, hudRoot, {
    toast: (text, tone) => hud.toast(text, tone),
    onStartSound: () => audio.play('ui-start', MIX.uiStart),
    onClickSound: () => audio.play('ui-click', MIX.uiClick),
    onRepair: (carDamaged) => {
      const hv = activeVehicle();
      const repaired = carDamaged || (hv !== null && hv.hp < vehicleMaxHp(hv.kind));
      const clearedHeat = sim.police.heat.level > 0;
      controls.queueCommand({ kind: 'repair' });
      heroCar.repair();
      carFx.clear();
      if (repaired || clearedHeat) {
        combatSfx.playGarageRepair();
        const msg = repaired && clearedHeat
          ? 'Vehicle repaired to 100%  ·  Police heat cleared'
          : repaired
            ? 'Vehicle repaired to 100%'
            : 'Police heat cleared at Garage';
        hud.toast(msg, 'good');
      }
    },
    onCarbonSpoiler: (fitted) => heroCar.setCarbonSpoiler(fitted),
    onPerformanceUpgrades: (u) => sim.setGarageUpgrades(1, u), onCashChange: (cash) => { sim.primaryHuman().cash = cash; },
    onCosmetics: (c, glow, dark) => {
      heroPaint = c.paint;
      const hv = activeVehicle();
      if (hv) hv.paint = c.paint;
      heroCar.applyCosmetics(c, glow, dark);
    },
    onTuneSelect: (id) => hud.setTune(id), getTune: () => hud.tune,
    getLoadout: () => { const h = sim.primaryHuman(); return { inv: h.inv, materials: h.materials }; },
    onArmoryMaterials: (delta) => { const h = sim.primaryHuman(); h.materials = Math.min(999, Math.max(0, h.materials + delta)); },
    getCareerRank: () => rankInfoForRep(career.state.rep).rank,
    onVehicleClass: equipHeroVehicleClass,
  });
  if (garageSession.activeVehicleId !== heroCar.activeId) equipHeroVehicleClass(garageSession.activeVehicleId);
  hud.onTune((id) => {
    controls.queueCommand({ kind: 'tune', tuneId: id });
    garageSession.syncTune(id);
    hud.toast(`Handling  ${id.toUpperCase()}`, 'good');
  });

  sim.primaryHuman().cash = garageSession.cash; controls.queueCommand({ kind: 'tune', tuneId: hud.tune });
  const freeroamActivity = createFreeroamActivity({
    sim, garageSession, hud, hudRoot, audio, combatSfx, onFeat: sendFeat, onCareerAward: career.award,
  });
  stage.scene.add(freeroamActivity.visuals.group);
  const getListenerAxes = () => { const e = stage.camera.matrixWorld.elements; return { rightX: e[0] ?? 1, rightZ: e[2] ?? 0 }; };
  const worldEvents = createWorldEventsSession({
    sim, scene: stage.scene, hudRoot, garageSession, hud, onFootHud, audio, combatSfx, fx, wrecks,
    damageNumbers, cameraRig, getListenerAxes, onCareerAward: career.award, onFeat: sendFeat,
  });
  let audioUnlocked = false;
  const unlockAudio = (): void => {
    if (audioUnlocked) return;
    audioUnlocked = true;
    audio.unlock(); driveAudio.unlock(); reloadAudio.unlock(); combatSfx.unlock(); coastalAmbience.unlock();
    audio.music('radio');
  };
  window.addEventListener('pointerdown', unlockAudio, { passive: true });
  window.addEventListener('keydown', unlockAudio, { passive: true });

  const throwCtrl = createThrowableController(combatSfx);
  const deathRecap = createDeathRecapSession({ sim, hudRoot, controls, getRemotes: () => latestRemotes });
  const phone = createPhone(hudRoot, sim, stage.camera, hud, lobbyBoard, {
    onClickSound: () => audio.play('ui-click', MIX.uiClick),
    onRepairSound: () => combatSfx.playGarageRepair(),
    onCashSpent: (cost) => { garageSession.adjustCash(-cost); },
    onVehicleRepaired: (veh) => { if (veh.id === activeVehicle()?.id) { heroCar.repair(); carFx.clear(); } },
    onToggleCadCutaway: () => { heroCar.setCadCutaway(!heroCar.cadCutaway); return heroCar.cadCutaway; },
    isCadCutawayOn: () => heroCar.cadCutaway,
  });
  installRuntimeKeys({
    win: window, canvas, sim, controls, hud, audio, cameraRig, stage, garageSession, lobbyBoard, freeroamActivity, activeVehicle,
    tuneRadio, skipRadio, syncAudioSetting, throwables: throwCtrl, canManualRespawn: () => deathRecap.canManualRespawn,
    getBuildKind: () => buildKind, setBuildKind: (next) => { buildKind = next; },
    getBuildRotSteps: () => buildRotSteps, setBuildRotSteps: (next) => { buildRotSteps = next; },
  });

  const wheelWorld = new THREE.Vector3();
  const hoodCameraWorld = new THREE.Vector3();
  const wheelYOffsets = new Float32Array(4);
  const groundProbe = groundProbeFor(sim.world, sim.builds);
  let prevCar = { x: initialVeh?.car.x ?? 0, y: initialVeh?.air.y ?? 0, z: initialVeh?.car.z ?? 0, yaw: initialVeh?.car.yaw ?? 0, pitch: initialVeh?.air.pitch ?? 0, roll: initialVeh?.air.roll ?? 0 };
  const glass = createWindshieldBurst(stage.scene, sim.world.groundAt);
  const ejection = createEjectionFrame();
  const groundFrame = createFootFrame();
  let accumulator = 0, lastFrameMs = performance.now(), lastCarInput = IDLE_INPUT, lastFrameBits = 0, lastShelter = 0;
  let perfDue = 0, fpsFrames = 0, fpsMs = 0, sceneShown = false, wasInGarage = false;
  const activeActorIds = new Set<number>();
  const parkedList: FleetCar[] = [];
  const copList: FleetCar[] = [];
  const spawnedBotRigs = new Set<number>();
  const rigVisibility = createRigVisibility();
  rigPool.getOrCreate(1);
  const emergency = emergencyView(stage.scene, rigPool);
  const footCandidates: FootHitCandidate[] = [];
  const tagViews: NameTagView[] = [];
  const extraDots: MapDot[] = [];
  let latestRemotes: readonly RemoteActorView[] = [];
  primeSceneForCompile(stage, openWorld, atmosphere, hud.menu.settings, carVisual, sim, fx);
  progress.setTarget(0.89, 'Warming Graphics Pipeline…', 'Compiling PBR shaders & lighting');
  await progress.yieldFrame();
  await stage.compileInSlices(stage.scene, progress.yieldFrame, (done, total) => {
    progress.setTarget(0.89 + (done / total) * 0.09, 'Warming Graphics Pipeline…', `Compiling shaders (${done}/${total})`);
  }).catch((error: unknown) => console.error(error));
  stage.primeNextFrame();
  lastFrameMs = performance.now();

  const handleStreak = (streak: number): void => {
    if (streakCallout.trigger(streak)) combatSfx.playStreak(streak);
  };
  const driveAcoustics = createDriveAcousticsTracker({
    playVaried,
    playSound: (name, vol) => audio.play(name, vol),
    playSuspensionThump: (intensity, hard) => combatSfx.playSuspensionThump?.(intensity, hard),
    onShift: () => carFx.onShift(),
    shakeCar: (amount) => cameraRig.shakeCar(amount),
  });
  const driveFeedback = createDriveFeedbackTracker({
    onNitroReady: () => combatSfx.playNitroReady(),
    onDriftMilestone: (m) => {
      streakCallout.show({ title: m.title, sub: m.sub, tier: 'drift' });
      combatSfx.playDriftMilestone(m.tier);
    },
    onChassisCritical: () => {
      combatSfx.playChassisCritical();
      hud.toast('CHASSIS CRITICAL  ·  Repair at any Garage', 'bad');
    },
  });
  const processEvents = (events: ReturnType<typeof sim.step>): void => dispatchSimEvents(events, eventSink);
  const pvp = createMultiplayerPvp({
    sim, net, fx, rigPool, audio, combatSfx, hud, onFootHud, damageNumbers, garageSession, cameraRig,
    dispatchEvents: processEvents, getRemotes: () => latestRemotes, getListenerAxes, onStreak: handleStreak,
  });
  const worldSync = createWorldSync(sim.world.malibu, net);
  const livingCity = createLivingCitySession({ openWorld, stage, hudRoot, atmosphere, net, audio, sim, onServerDoor: (door) => { worldSync.applyServerProp({ c: 'door', i: door.id, open: door.open, revision: door.revision }, false); } });
  window.addEventListener('pagehide', () => livingCity.dispose(), { once: true });
  const eventSink = {
    sim, fx, rigPool, controls, audio, combatSfx, reloadAudio, hud, onFootHud, damageNumbers, combatIndicators, garageSession, cameraRig, wrecks, throwableFx,
    activity: openWorld.activity, breakFacadeGlass: openWorld.breakFacadeGlass, shatterInteriorGlass: openWorld.shatterInteriorGlass, pvp, getRemotes: () => latestRemotes, getListenerAxes, playVaried,
    onAdrenalineDuck: (s: number) => coastalAmbience.triggerAdrenalineDuck(s),
    onClearBuild() { buildKind = null; }, onVehicleReset() { heroCar.resetRide(); stage.resetShutter(); }, onStreak: handleStreak, onKillConfirm: (v: string, w: string, d?: number) => { streakCallout.show(killConfirmBadge(v, w, d)); freeroamActivity.recordKill(); }, onDriftBanked: (pts: number) => freeroamActivity.recordDriftPoints(pts), onFeat: sendFeat, onPoliceDispatch: pursuitOverlay.showDispatch, onCareerAward: career.award,
    onIncomingDamage: deathRecap.recordDamage, onPlayerKilled: deathRecap.onPlayerKilled,
    onShotConvoy: worldEvents.handlePlayerShot, onShotCitizenVehicle: livingCity.handlePlayerVehicleShot, onThrowableConvoy: worldEvents.handleThrowableDetonate,
  };
  net.onEvent((fromId, fromName, evt) => evt.k === 'prop' ? worldSync.handleEvent(evt, net.lastReported(fromId)) : pvp.handleRemoteEvent(fromId, fromName, evt, latestRemotes));
  net.onWorld((world) => worldSync.handleBaseline(world));

  const frame = (nowMs: number): void => {
    requestAnimationFrame(frame);
    const frameMs = nowMs - lastFrameMs;
    lastFrameMs = nowMs;
    const rawDt = clamp(frameMs / 1000, 1 / 240, 0.08);
    deathRecap.step(rawDt);
    const dt = rawDt * crashScale(sim.primaryHuman().player) * deathRecap.timeScale;
    elapsed += dt;

    const atmo = atmosphere.stepWeather(openWorld, hud.menu.settings, elapsed, dt);
    sim.wetness = atmo.wetness;

    const daylight = openWorld.daylight();
    const heroBefore = activeVehicle();
    if (heroBefore) {
      openWorld.activity.step(elapsed, dt, sim.primaryHuman().player.mode.kind === 'driving' ? heroBefore.car : sim.primaryHuman().player);
    }

    footCandidates.length = 0;
    for (const actors of [sim.humans.values(), sim.bots]) {
      for (const { id, player } of actors) {
        const body = pedestrianBody(player);
        if (body) footCandidates.push({ id, x: body.x, y: body.y, z: body.z, height: player.height });
      }
    }
    if (footCandidates.length > 0) {
      for (const hit of [...openWorld.activity.checkFootHits(footCandidates), ...livingCity.checkFootHits(footCandidates)]) {
        const hitEvts = sim.hitActorFromTraffic(hit.actorId, hit.carX, hit.carZ, hit.carVx, hit.carVz, hit.speed);
        processEvents(hitEvts);
        audio.play('impact', 0.45);
      }
    }

    sim.shelter = lastShelter;
    sim.headlightsOff = garageSession.headlightsOff;
    accumulator += dt;
    let steps = 0;
    let frameCarImpact = 0;
    const frames = new Map<number, InputFrame>();
    let firstSubstep = true;
    while (accumulator >= DT && steps < MAX_STEPS_PER_FRAME) {
      const modeKind = sim.primaryHuman().player.mode.kind;
      const isDriving = modeKind === 'driving';
      phone.step(openWorld.activity.pedestrians);
      const input = controls.sample(!garageSession.mapOpen, false, isDriving, firstSubstep);
      if (phone.open) buildKind = null;
      const sampled = phone.open ? { ...input, b: input.b & ~(BTN.FIRE | BTN.FIRE_P | BTN.ADS | BTN.RELOAD_P) } : input;
      const buildMasked = buildKind && modeKind === 'on-foot'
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
      if (isDriving) buildKind = null;

      if (hv) prevCar = { x: hv.car.x, y: hv.air.y, z: hv.car.z, yaw: hv.car.yaw, pitch: hv.air.pitch, roll: hv.air.roll };
      emergency.capture(sim);
      const gearBefore = hv?.car.gear ?? 0;
      const fromX = hv?.car.x ?? 0;
      const fromZ = hv?.car.z ?? 0;
      const intact = isDriving && hv && !hv.car.structure?.glass;
      groundFrame.capture(sim.primaryHuman().player);
      ejection.capture(sim.primaryHuman().player);
      const events = sim.step(frames);
      const recovering = sim.primaryHuman().player;
      if (isDriving && recovering.ragdoll?.ejected) {
        accumulator = DT + (accumulator - DT) * crashScale(recovering);
        if (hv && intact) glass.burst(hv);
      }
      if (recovering.recovery > 0 || recovering.ragdoll?.ejected) {
        controls.yaw = recovering.yaw;
        controls.pitch = recovering.pitch;
        buildKind = null;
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

    const alpha = accumulator / DT;
    const human = sim.primaryHuman();
    const player = human.player;
    const presented = player.ragdoll ? ejection.sample(player, alpha) : groundFrame.sample(player, alpha);
    const heroVeh = activeVehicle();
    const isDriving = player.mode.kind === 'driving';
    hud.setOnFoot(!isDriving);

    let carX = heroVeh?.car.x ?? 0, carY = heroVeh?.air.y ?? 0, carZ = heroVeh?.car.z ?? 0, carYaw = heroVeh?.car.yaw ?? 0;
    let carPitch = heroVeh?.air.pitch ?? 0, carRoll = heroVeh?.air.roll ?? 0;
    const needHeroSwap = Boolean(heroVeh && isHeroVehicleId(heroVeh.kind) && (heroVeh.kind !== heroCar.desiredId || (isSpecialVehicleId(heroVeh.kind) && heroCar.activeId !== heroVeh.kind)));
    if (heroVeh && (heroVeh !== lastHeroVeh || heroVeh.id !== heroVehicleId || needHeroSwap)) {
      prevCar = { x: heroVeh.car.x, y: heroVeh.air.y, z: heroVeh.car.z, yaw: heroVeh.car.yaw, pitch: heroVeh.air.pitch, roll: heroVeh.air.roll };
      lastHeroVeh = heroVeh;
      heroVehicleId = heroVeh.id;
      heroPaint = heroVeh.paint;
      if (isHeroVehicleId(heroVeh.kind) && needHeroSwap) {
        void heroCar.select(
          heroVeh.kind,
          () => ({ x: heroVeh.car.x, y: heroVeh.air.y, z: heroVeh.car.z, yaw: heroVeh.car.yaw }),
          (visual) => { visual.setPaint?.(heroVeh.paint); },
        );
      } else {
        heroCar.current.setPaint?.(heroVeh.paint);
        heroCar.current.resetRide?.();
      }
    }
    const activeCarVisual = heroCar.current;
    if (heroVeh) {
      heroCar.setVisible(isHeroVehicleId(heroVeh.kind) && heroCar.activeId === heroVeh.kind);
      carX = lerp(prevCar.x, heroVeh.car.x, alpha);
      carY = lerp(prevCar.y, heroVeh.air.y, alpha);
      carZ = lerp(prevCar.z, heroVeh.car.z, alpha);
      carYaw = prevCar.yaw + wrapAngle(heroVeh.car.yaw - prevCar.yaw) * alpha;
      carPitch = lerp(prevCar.pitch, heroVeh.air.pitch, alpha);
      carRoll = lerp(prevCar.roll, heroVeh.air.roll, alpha);

      activeCarVisual.place(carX, carZ, carYaw);
      activeCarVisual.root.rotation.order = 'YXZ';
      activeCarVisual.root.position.y = carY;
      activeCarVisual.root.rotation.x = carPitch;
      activeCarVisual.root.rotation.z = carRoll;
      activeCarVisual.setHatchOpen?.(garageSession.hatchOpen);
      activeCarVisual.updateDriverDoor(player.mode, heroVeh.car, dt, heroVeh.doorHold > 0);
      activeCarVisual.root.updateMatrixWorld(true);
      for (let i = 0; i < activeCarVisual.wheels.length; i++) {
        const w = activeCarVisual.wheels[i];
        if (!w) continue;
        activeCarVisual.localToWorld(w.x, 0, w.z, wheelWorld);
        wheelYOffsets[i] = wheelRoadOffset(w.z, carY, heroVeh.air.pitch, carGroundAt(sim.world.malibu, wheelWorld.x, wheelWorld.z), w.x, heroVeh.air.roll);
      }
      const wallAhead = sim.world.shotRayDist(
        { x: carX, y: carY + 0.72, z: carZ },
        { x: Math.sin(carYaw), y: 0, z: Math.cos(carYaw) },
        30,
      );
      heroCar.setEnvironmentLight(stage.scene.environmentIntensity);
      heroCar.setDaylight(daylight);
      for (const fleet of [openWorld.activity, parkedFleet, copFleet, remoteVehicles]) fleet?.setDaylight(daylight);
      activeCarVisual.update(heroVeh.car, isDriving ? lastCarInput : IDLE_INPUT, wallAhead, dt, {
        grounded: !heroVeh.air.airborne && heroVeh.air.surface !== 'water',
        landingSpeed: heroVeh.air.landed,
        sport: garageSession.sportSuspension || heroVeh.tune.id === 'grip',
        offsets: wheelYOffsets,
      });
      activeCarVisual.damage.update(dt);
      activeCarVisual.root.updateMatrixWorld(true);
    }

    const focusX = isDriving && heroVeh ? carX : player.x, focusY = isDriving && heroVeh ? carY : player.y, focusZ = isDriving && heroVeh ? carZ : player.z, focusYaw = isDriving && heroVeh ? carYaw : player.yaw;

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
    const heroMaxHp = heroVeh ? vehicleMaxHp(heroVeh.kind) : vehicleMaxHp('coupe');
    if (heroVeh) carFx.emit(heroVeh.car, activeCarVisual, isDriving ? lastCarInput : IDLE_INPUT, dt, exposedRain, atmo.wetness, isDriving && !garageSession.inGarage, heroVeh.air.airborne, 1 - heroVeh.hp / heroMaxHp, heroVeh.hp <= 0, heroVeh.air.surface === 'water', heroVeh.kind === 'ufo');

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
      stage.camera, presented, heroVeh, sim.world, shoulderLeft, adsHeld && !isDriving && buildKind === null,
      activeW ? WEAPONS[activeW.id].zoom : 1.25, lookBack,
      controls.freeLookYaw + human.recoilYaw + human.swayYaw, controls.freeLookPitch, human.recoilPitch + human.swayPitch, dt,
      { x: carX, y: carY, z: carZ, yaw: carYaw, hoodMount: heroVeh ? activeCarVisual.hoodCameraWorld(hoodCameraWorld, lookBack) : undefined },
      deathRecap.cameraPose(),
    );
    stage.camera.updateMatrixWorld();
    phone.showPickup();
    atmosphere.updateVisuals(stage.camera.position, stage, elapsed, atmo.rain, shelter, atmo.sunset);

    if (heroVeh) stage.setExhaustHeat(activeCarVisual.root.matrixWorld, activeCarVisual.exhausts, detailViewport.height, heroVeh.car.speed, heroVeh.car.boosting ? 1 : lastCarInput.throttle, atmo.wetness, dt);
    venue.sky.update(stage.camera, elapsed);
    const probeTex = sceneShown && elapsed >= BOOT_ASSETS.revealSettleSeconds && heroVeh && vehicleProbe.update(carX, carY, carZ, elapsed, stage.reflection.strength, isDriving ? null : stage.camera, probeEnvironmentKey(openWorld.daylight(), atmo.rain, atmo.sunset));
    if (probeTex) heroCar.setReflectionProbe(probeTex);

    const speedForLens = isDriving && heroVeh && !garageSession.inGarage ? heroVeh.car.forwardSpeed : 0;
    const rush = isDriving && heroVeh ? smoothstep(38, CAR.boostTopSpeed, heroVeh.car.speed) : 0;
    stage.setLens(rush, isDriving && Boolean(heroVeh?.car.boosting), speedForLens, activeCarVisual.root.matrixWorld, dt);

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
      fallRemaining: player.ragdoll?.timer, ejected: player.ragdoll?.ejected,
      x: focusX, y: focusY, z: focusZ,
      yaw: isDriving && heroVeh ? carYaw : player.yaw, pitch: isDriving && heroVeh ? heroVeh.air.pitch : player.pitch,
      hp: player.hp, shield: player.shield, alive: player.alive, driving: isDriving && heroVeh !== null,
      speed: isDriving && heroVeh ? heroVeh.car.speed : Math.hypot(player.vx, player.vz), paint: heroVeh?.paint ?? heroPaint,
      vehicleKind: heroVeh?.kind ?? garageSession.activeVehicleId,
      bench: player.mode.kind === 'bench' ? player.mode.progress : undefined,
      recovery: player.recovery, gesture: player.gesture, sprinting: player.sprinting, weapon: activeW ? activeW.id : null, crouched: player.crouched, ads: adsHeld && !isDriving && buildKind === null,
      reloading: human.inv.reloading > 0, reloadProgress: myRelProg, ragdoll: player.ragdoll !== null,
      hammerActive: !isDriving && buildKind !== null, steer: heroVeh?.car.wheelAngle ?? 0, kills: human.kills,
    }, localLoadout);
    worldSync.step();
    sim.remoteManagedDrops = net.state === 'online' && net.hostId !== null && !net.isRoomHost;
    const remotes = net.remoteActors(dt);
    latestRemotes = remotes;
    pvp.stepVehicleRams(heroVeh, isDriving, remotes, dt);
    remoteCosmeticsFx.update(remotes, elapsed);

    updateParkedFleet({
      parkedFleet, parkedList, vehicles: sim.vehicles, heroVeh, remotes, handlesRemoteKind: remoteVehicles.handles, elapsed, camera: stage.camera, exhaustOffer,
    });
    remoteVehicles.update(remotes, elapsed, stage.camera, exhaustOffer, sim.vehicles, heroVeh);
    activeActorIds.clear();
    copList.length = 0;
    openWorld.activity.claimed.length = 0;
    emergency.render(sim, activeActorIds, openWorld.activity.claimed, copList, groundProbe, dt, elapsed, alpha, heroVeh ? { id: heroVeh.id, x: carX, y: carY, z: carZ, yaw: carYaw, pitch: carPitch, roll: carRoll } : undefined);
    copFleet?.update(copList, elapsed, stage.camera, exhaustOffer);

    const axes = stage.camera.matrixWorld.elements;
    livingCity.stepAndDraw({ worldTime: atmo.worldTime, daylight, elapsed, dt, focusX, focusZ, heroX: isDriving && heroVeh ? heroVeh.car.x : player.x, heroZ: isDriving && heroVeh ? heroVeh.car.z : player.z, heroSpeed: heroVeh?.car.speed ?? 0, isDriving, remotes, rightX: axes[0] ?? 1, rightZ: axes[2] ?? 0, exhaustOffer });
    openWorld.activity.draw(focusX, focusZ, tier.treeDetailMetres, elapsed, stage.camera, exhaustOffer, (offer) => { livingCity.offerWalkers(offer, focusX, focusZ); });
    const gull = openWorld.gullCall(elapsed, focusX, focusZ, axes[0] ?? 1, axes[2] ?? 0);
    if (gull) audio.play('coastal-gulls', gull.volume, gull.rate, gull.pan);
    coastalAmbience.update({ x: focusX, y: focusY, z: focusZ, shoreZ: shoreAt(sim.world.malibu.map, focusX), shelter, driving: isDriving, elapsed, rightX: axes[0] ?? 1, rightZ: axes[2] ?? 0 });
    carFx.update(dt, exposedRain);
    glass.update(dt, presented.ragdoll?.ejected ? presented.ragdoll.elapsed : undefined);
    eventSink.wrecks.update(dt, sim.vehicles, heroVeh, activeCarVisual);

    rigVisibility.prepare(stage.camera, focusX, focusZ, stage.reflection.strength.value > 0);
    updateActorRigs({
      sim, rigPool, activeActorIds, spawnedBotRigs, presented, heroVeh, heroPose: heroVeh ? { x: carX, y: carY, z: carZ, yaw: carYaw, pitch: carPitch, roll: carRoll } : undefined, remotes, buildKind,
      adsHeld, phoneOpen: phone.open, focusX, focusZ,
      nearBotRigDistSq: BOOT_ASSETS.nearBotRigDistSq, revealSettleSeconds: BOOT_ASSETS.revealSettleSeconds,
      sceneShown, elapsed, dt, steps, groundProbe, rigVisibility,
      ambientWetness: Math.max(atmo.rain, atmo.wetness * 0.55),
      heroShelter: shelter,
      shelterAt: openWorld.shelter,
    });
    footMotion.update({
      onFoot: player.mode.kind === 'on-foot', alive: player.alive, ragdoll: player.ragdoll !== null,
      x: player.x, z: player.z, vy: player.vy, grounded: player.grounded,
      sprinting: player.sprinting, crouched: player.crouched, sliding: player.sliding,
      mantling: player.mantle !== null, swimming: player.swimming,
      surface: sim.world.surfaceAt(player.x, player.z), sheltered: lastShelter > 0.5, activeSlot: human.inv.activeSlot,
      weapon: buildKind === null && activeW ? activeW.id : null,
    });
    driveFeedback.update({
      driving: isDriving, alive: player.alive, inGarage: garageSession.inGarage,
      boost: heroVeh?.car.boost ?? 1, boosting: Boolean(heroVeh?.car.boosting),
      boostCooldown: heroVeh?.car.boostCooldown ?? 0,
      driftActive: human.drift.active, driftPoints: human.drift.current,
      chassisHealth: heroVeh ? Math.max(0, heroVeh.hp / heroMaxHp) : 1,
    });
    const roadTraffic = livingCity.collectTraffic(openWorld.activity.trafficCars);
    freeroamActivity.step(heroVeh, isDriving, player.alive, roadTraffic, frameCarImpact, elapsed, dt);
    worldEvents.step(heroVeh, isDriving, elapsed, dt);
    const activityWaypoint = freeroamActivity.collectMarkers(heroVeh, isDriving, remotes, focusX, focusZ, extraDots, tagViews);
    const eventWaypoint = worldEvents.collectMarkers(extraDots);
    const waypoint = activityWaypoint?.kind === 'sprint' || activityWaypoint?.kind === 'drift' ? activityWaypoint : (eventWaypoint ?? activityWaypoint);
    nameTags.update(tagViews, stage.camera, dt);

    const buildPreview = buildKind && player.mode.kind === 'on-foot'
      ? computeBuildPreview(buildKind, player.x, player.y, player.z, player.yaw, buildRotSteps, sim.world, sim.builds, sim.vehicles)
      : null;
    fx.syncLoot(sim.loot.items, sim.loot.chests, elapsed, sim.world.groundAt, stage.camera);
    fx.syncSupplyDrops(sim.supplyDrops.active, elapsed);
    fx.syncBuilds(sim.builds.pieces, buildPreview);
    fx.update(dt);
    const throwFrame = throwCtrl.step(sim, controls, buildKind, dt);
    throwableFx.sync(sim.throwables.projectiles, sim.throwables.clouds, throwFrame.preview, throwFrame.previewKind, elapsed, dt);
    pursuitOverlay.update(sim.police.tactics, sim.police.heat.level, sim.world.groundAt, heroVeh?.car.structure?.wheels ?? null, isDriving, elapsed, dt);

    const driveAud = driveAudio.step({
      isDriving, inGarage: garageSession.inGarage, heroVeh, lastCarInput,
      focusX, focusZ, focusYaw, rain: atmo.rain, wetness: atmo.wetness, shelter,
      police: sim.police, traffic: roadTraffic, axes: getListenerAxes(), elapsed, dt,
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
    streakCallout.update(dt); career.update(dt);
    lobbyBoard.update(net.state === 'online', {
      name: params.get('name') ?? 'Driver', kills: human.kills, streak: human.streak, bestStreak: human.bestStreak,
      cash: human.cash, bounties: sim.bounty.completed, driving: isDriving, paint: heroVeh?.paint ?? heroPaint,
      bestSprintSeconds: freeroamActivity.bestSprintSeconds(), bestJumpMetres: freeroamActivity.bestJumpMetres(),
      bestSpeedKmh: freeroamActivity.bestSpeedKmh(), bestDriftZoneScore: freeroamActivity.bestDriftZoneScore(),
      medalSummary: freeroamActivity.medalSummary(), career: career.state,
    }, remotes, focusX, focusZ);
    onFootHud.update(
      sim, buildKind, controls.locked, adsHeld && !isDriving && buildKind === null, dt,
      freeroamActivity.objectiveBanner(focusX, focusZ), (lastFrameBits & BTN.SPRINT) !== 0, throwFrame.cookHud,
      deathRecap.active,
    );
    damageNumbers.update(dt);
    fpsFrames += 1;
    fpsMs += frameMs;
    perfDue -= dt;
    if (perfDue <= 0) {
      perfDue = PERF_READOUT_SECONDS;
      const drawn = stage.drawnSize();
      hud.perf(fpsMs > 0 ? (1000 * fpsFrames) / fpsMs : 0, drawn.width, drawn.height);
      fpsFrames = 0;
      fpsMs = 0;
    }

    stage.render(dt);
    if (!sceneShown) {
      sceneShown = true;
      progress.finish();
      setTimeout(releaseBootGate, BOOT_ASSETS.deferredReleaseMs);
    }
  };

  requestAnimationFrame(frame);
}

void boot();
