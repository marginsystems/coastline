import './styles/driving-lab.css';
import { buildCitizenWorldInSlices } from '../sim/world/citizens.ts';
import { createCitizenSimFromRegistry, type CitizenSim } from '../sim/world/citizen-state.ts';
import { townCrossings } from '../sim/world/town.ts';
import { placeCar } from '../sim/world/drive.ts';
import { loadDrivingLab, mountLabMenu } from './hud/driving-lab.ts';
import './styles/hud.css';
import './styles/speech-caption.css';
import './styles/dashboard.css';
import './styles/onfoot.css';
import './styles/combat-hud.css';
import './styles/damage-numbers.css';
import './styles/garage-studio.css';
import './styles/tactical-hud.css';
import './styles/gunplay-hud.css';
import './styles/sprint-hud.css';
import './styles/menu.css';
import './styles/narrow-window.css';
import './styles/touch.css';
import * as THREE from 'three';
import { addCharacterSamples, addEncounterSamples } from './boot-samples.ts';
import { createWindshieldBurst } from './fx/windshield.ts';
import { rankInfoForRep } from '../sim/career-rep.ts';
import { createCoastlineSim } from '../sim/game.ts';
import { createRapierPhysicsInSlices } from '../sim/physics.ts';
import { isPlayerVehicleId, vehicleMaxHp, type PlayerVehicleId } from '../sim/vehicle-catalog.ts';
import { propLayout } from '../sim/world/prop-sync.ts';
import { pushOutOfBlocks } from '../sim/world/world.ts';
import { createAudio, MIX } from './audio/audio.ts';
import { createCoastalAmbience } from './audio/coastal-ambience.ts';
import { createCombatSfx } from './audio/combat-sfx.ts';
import { createDriveAcousticsTracker } from './audio/drive-acoustics.ts';
import { createDriveFeedbackTracker } from './audio/drive-feedback.ts';
import { createFootMotionTracker, FOOT_MOTION_TUNE } from './audio/foot-motion-sfx.ts';
import { createRadioSession } from './audio/radio-session.ts';
import { createReloadAudio } from './audio/reload-audio.ts';
import { createSfxVariator } from './audio/sfx-variation.ts';
import type { ShotSound } from './audio/sounds.ts';
import { loadDeferredPoliceFleet, preloadBootVehicles, primeSceneForCompile, resolveInitialBootVehicle, startBootAssets } from './boot-assets.ts';
import { armBootGate, awaitPeople } from './boot-gate.ts';
import { createBootProgress, createSliceYielder, yieldBootTask } from './boot-progress.ts';
import { createHybridCamera } from './camera/hybrid-camera.ts';
import { createLazyDeathRecapSession } from './lazy-death-recap.ts';
import { createDriveAudioCoordinator } from './drive-audio-frame.ts';
import { createFrameLoop, type MainLoopState } from './frame-loop.ts';
import { createRainlineCarFx } from './fx/rainline-car-fx.ts';
import { createRemoteCosmeticsFx } from './fx/remote-cosmetics-fx.ts';
import { createThrowableFx } from './fx/throwable-fx.ts';
import { createVehicleWreckFx } from './fx/vehicle-wreck-fx.ts';
import { createWorldFx } from './fx/world-fx.ts';
import { createCareerSession } from './hud/career-session.ts';
import { createCombatIndicators } from './hud/combat-indicators.ts';
import { createDamageNumbers } from './hud/damage-numbers.ts';
import { createFreeroamActivity } from './hud/freeroam-activity.ts';
import type { GameSettings } from './hud/game-settings.ts';
import { createLobbyBoard } from './hud/lobby-board.ts';
import { createNameTags } from './hud/name-tags.ts';
import { createOnFootHud } from './hud/onfoot-hud.ts';
import { createLazyPhone } from './hud/lazy-phone.ts';
import { createPursuitOverlay } from './hud/pursuit-hud.ts';
import { createRainlineHud } from './hud/rainline-hud.ts';
import { createStreakCallout, killConfirmBadge } from './hud/streak-callout.ts';
import { createTouchControls, createTouchTarget } from './hud/touch-controls.ts';
import { TOUCH } from './hud/touch-text.ts';
import { createControls } from './input.ts';
import { localAssets } from './local-assets.ts';
import { mountResidentChat } from './resident-chat.ts';
import { createLivingCitySession } from './living-city-session.ts';
import { wireMakerCredit } from './maker-credit.ts';
import { createMultiplayerPvp } from './multiplayer-pvp.ts';
import { createNetSession, formatPeerChangeFeed } from './net-session.ts';
import { createGarageSession } from './open-world/garage-session.ts';
import { createArcadeScores, findScoreSender } from './portal/arcade.ts';
import { element } from './page.ts';
import { createRemoteVehicleFleet } from './remote-vehicle-fleet.ts';
import { createAtmosphereController, shouldPreloadNeon, shouldPreloadNightPhoto } from './render/atmosphere-control.ts';
import { receiveBuildingSun } from './render/building-sun.ts';
import { FULL_QUALITY } from './render/quality.ts';
import { preloadSkyPanorama } from './render/sky-panorama.ts';
import { createStage } from './render/stage.ts';
import { probeEnvironmentKey, VehicleProbe } from './render/vehicle-probe.ts';
import { canCaptureGameplayPointer, installRuntimeKeys } from './runtime-keys.ts';
import { dispatchSimEvents } from './sim-events.ts';
import { createThrowableController } from './throwable-controller.ts';
import { installSpringVariables } from './ui-spring.ts';
import { createLazyWorldEventsSession } from './lazy-world-events.ts';
import { createWorldSync } from './world-sync.ts';
import { createHeroCarManager } from './world/hero-car-manager.ts';
import { installQaBridge, type QaCameraOverride } from './qa-bridge.ts';
import { fetchModelEarly, PEOPLE_MODEL } from './world/model-loader.ts';
import { venueInfo } from './world/venue.ts';

const CAMERA_RADIUS = 0.7;

const BOOT_MILESTONES = {
  layout: 0.1,
  venueWeight: 0.42,
  assets: 0.35,
  physics: 0.38,
  graphics: 0.42,
  reflections: 0.96,
  firstFrame: 0.99,
} as const;

async function boot(): Promise<void> {
  armBootGate();
  wireMakerCredit(document.querySelector<HTMLAnchorElement>('#maker'), Reflect.get(window, 'OWA'));
  installSpringVariables(document.documentElement.style);
  const progress = createBootProgress();
  const bootVehicle = resolveInitialBootVehicle();
  preloadSkyPanorama();
  preloadBootVehicles(bootVehicle.id);
  void localAssets();
  const venueModule = import('./world/open-world/venue-async.ts');
  const pause = createSliceYielder(undefined, yieldBootTask);
  const canvas = element('#game', HTMLCanvasElement);
  const hudRoot = element('#hud', HTMLDivElement);
  const params = new URLSearchParams(window.location.search);
  const labStart = { x: -66, z: 117.65, yaw: Math.PI / 2 } as const;
  const lab = params.get('aiLab') === '1' ? loadDrivingLab(params.get('policy') === 'direct') : undefined;
  const playerName = params.get('name') ?? 'Driver';
  const stage = createStage(canvas);
  stage.renderer.toneMapping = THREE.AgXToneMapping;
  progress.setTarget(BOOT_MILESTONES.layout, 'Loading Malibu', 'Mapping the coastline');
  await progress.yieldFrame();
  const initialPaint = bootVehicle.paint;
  const wrecks = createVehicleWreckFx(stage.scene);
  const assets = startBootAssets(stage, initialPaint, bootVehicle.id);
  const { buildOpenWorldVenueAsync } = await venueModule;
  const openWorld = await buildOpenWorldVenueAsync(venueInfo('world'), stage, true, assets.townTrees, async (fraction, label, detail) => {
    progress.setTarget(fraction * BOOT_MILESTONES.venueWeight, label, detail);
    await pause();
  }, () => assets.surfaceScans, {
    neon: shouldPreloadNeon(params),
    night: shouldPreloadNightPhoto(params),
    vehicle: assets.carVisual,
  });
  progress.setTarget(BOOT_MILESTONES.assets, 'Preparing vehicles', 'Loading cars, characters and shadows');
  await progress.yieldFrame();
  const [RAPIER, carVisual, rigPool, parkedFleet] = await Promise.all([assets.rapier, assets.carVisual, assets.rigPool, assets.parkedFleet, assets.buildingSun]);
  const venue = openWorld.venue;
  stage.scene.add(venue.group);
  const atmosphere = createAtmosphereController(stage, params);
  window.addEventListener('pagehide', () => atmosphere.dispose(), { once: true });
  const carFx = createRainlineCarFx(stage);
  const fx = createWorldFx(rigPool.assets.weapons, rigPool.assets.items, (object) => stage.compile(object));
  const throwableFx = createThrowableFx();
  const remoteCosmeticsFx = createRemoteCosmeticsFx();
  carVisual.setCoastFallback?.(true);
  carVisual.setPaint?.(initialPaint);
  for (const group of [carVisual.root, parkedFleet?.group]) if (group) receiveBuildingSun(group, true);
  stage.scene.add(fx.group, throwableFx.group, remoteCosmeticsFx.group, carVisual.root);
  const compileNextFrame = async (root: THREE.Object3D): Promise<void> => {
    await progress.yieldFrame();
    await stage.compile(root);
  };
  const heroCar = createHeroCarManager({ scene: stage.scene, initialCoupe: carVisual, initialId: bootVehicle.id, initialPaint, onPrepareRoot: root => receiveBuildingSun(root, true), compile: compileNextFrame });
  const remoteVehicles = createRemoteVehicleFleet({ scene: stage.scene, onPrepareRoot: root => receiveBuildingSun(root, true), compile: compileNextFrame });
  if (parkedFleet) stage.scene.add(parkedFleet.group);
  const vehicleProbe = new VehicleProbe(stage.renderer, stage.scene, venue.group, venue.sky.dome, new THREE.PMREMGenerator(stage.renderer));
  progress.setTarget(BOOT_MILESTONES.physics, 'Starting traffic', 'Setting up driving physics');
  await pause();
  const sim = createCoastlineSim({ seed: 4242, traffic: openWorld.activity.cars, malibu: openWorld.world, initialMode: 'freeroam', startInCar: true });
  if (bootVehicle.id !== 'coupe') sim.setVehicleClass(1, bootVehicle.id);
  const initialVeh = sim.vehicles[0];
  if (lab && initialVeh) {
    const human = sim.primaryHuman().player;
    placeCar(initialVeh.car, initialVeh.air, labStart.x, labStart.z, labStart.yaw);
    initialVeh.air.y = sim.world.groundAt(initialVeh.car.x, initialVeh.car.z);
    human.x = initialVeh.car.x;
    human.z = initialVeh.car.z;
    human.yaw = initialVeh.car.yaw;
  }
  if (initialVeh) initialVeh.paint = initialPaint;
  const state: MainLoopState = {
    elapsed: 0,
    heroPaint: initialPaint,
    buildKind: null,
    buildRotSteps: 0,
    heroVehicleId: initialVeh?.id ?? 1,
    lastHeroVeh: initialVeh ?? null,
    prevCar: {
      x: initialVeh?.car.x ?? 0, y: initialVeh?.air.y ?? 0, z: initialVeh?.car.z ?? 0,
      yaw: initialVeh?.car.yaw ?? 0, pitch: initialVeh?.air.pitch ?? 0, roll: initialVeh?.air.roll ?? 0,
    },
    latestRemotes: [],
    copFleet: null,
  };
  loadDeferredPoliceFleet(stage, (fleet) => { state.copFleet = fleet; });

  await pause();
  const hud = createRainlineHud(hudRoot);
  const audio = createAudio();
  const driveAudio = createDriveAudioCoordinator(audio);
  const combatSfx = createCombatSfx(), reloadAudio = createReloadAudio(), coastalAmbience = createCoastalAmbience();
  const onFootHud = createOnFootHud(hudRoot, {
    onHeartbeat: (intensity) => combatSfx.playHeartbeat(intensity),
    onHealComplete: () => combatSfx.playHealComplete(),
  }, stage.camera);
  await pause();
  const combatIndicators = createCombatIndicators(hudRoot);
  const pursuitOverlay = createPursuitOverlay(stage.scene, hudRoot);
  const lobbyBoard = createLobbyBoard(hudRoot);
  const streakCallout = createStreakCallout(hudRoot);
  const damageNumbers = createDamageNumbers(stage.camera);
  const nameTags = createNameTags();
  hudRoot.append(nameTags.element);
  const sfx = createSfxVariator();
  let canLockGameplay = (): boolean => {
    const p = sim.primaryHuman().player;
    return canCaptureGameplayPointer({
      modeKind: p.mode.kind,
      alive: p.alive,
      menuOpen: hud.menu.isOpen,
      mapOpen: false,
      inGarage: false,
      phoneOpen: false,
      touch: TOUCH,
    });
  };
  const controls = createControls(
    window,
    canvas,
    () => {
      const { player } = sim.primaryHuman();
      return player.alive && !player.ragdoll && player.mode.kind === 'on-foot';
    },
    () => state.buildKind !== null && sim.primaryHuman().player.mode.kind === 'on-foot',
    () => sim.primaryHuman().player.mode.kind === 'entering-vehicle',
    () => canLockGameplay(),
  );
  controls.yaw = sim.primaryHuman().player.yaw;
  const touch = TOUCH ? createTouchControls(createTouchTarget(window, canvas, controls.look)) : null;
  if (touch) hudRoot.prepend(touch.element);
  let joinShiftApplied = false;
  const net = createNetSession(params.get('server'), playerName, (label, online) => onFootHud.setMultiplayerStatus(lab ? 'AI Lab · Settings' : label, online), (playerId) => {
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
    state.prevCar = { x: hv.car.x, y: hv.air.y, z: hv.car.z, yaw: hv.car.yaw, pitch: hv.air.pitch, roll: hv.air.roll };
  }, (name, joined) => onFootHud.pushFeed(formatPeerChangeFeed(name, joined), 'feat'), propLayout(sim.world.malibu), !!lab);
  mountLabMenu(hud.menu, lab, () => net.disconnect());
  onFootHud.onToggleMultiplayer(() => lab ? hud.menu.open() : net.toggle());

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

  await pause();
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

  const playVaried = (group: string, pool: readonly ShotSound[], cooldown: number, baseVolume: number): boolean => {
    const shot = sfx.pick(group, pool, state.elapsed, cooldown, baseVolume);
    if (!shot) return false;
    audio.play(shot.sound, shot.volume, shot.rate);
    return true;
  };

  const { tuneRadio, skipRadio } = createRadioSession(hud, audio, playVaried);
  const activeVehicle = () => {
    const m = sim.primaryHuman().player.mode;
    if (m.kind === 'driving' || m.kind === 'entering-vehicle' || m.kind === 'exiting-vehicle') {
      return sim.vehicles.find((v) => v.id === m.vehicleId) ?? sim.vehicles[0] ?? null;
    }
    return sim.vehicles.find((v) => v.id === state.heroVehicleId) ?? sim.vehicles[0] ?? null;
  };

  const sendFeat = (text: string): void => { net.sendEvent({ k: 'feat', text }); };
  const career = createCareerSession({ hudRoot, audio, combatSfx, streakCallout, onFeat: sendFeat });
  const equipHeroVehicleClass = (vehicleId: PlayerVehicleId): void => {
    sim.setVehicleClass(1, vehicleId);
    void heroCar.select(
      vehicleId,
      () => {
        const cur = activeVehicle();
        return cur ? { x: cur.car.x, y: cur.air.y, z: cur.car.z, yaw: cur.car.yaw } : null;
      },
      (visual, loadedId) => {
        if (isPlayerVehicleId(loadedId)) sim.setVehicleClass(1, loadedId);
        const cur = activeVehicle();
        visual.setPaint?.(cur?.paint ?? state.heroPaint);
        if (cur) state.prevCar = { x: cur.car.x, y: cur.air.y, z: cur.car.z, yaw: cur.car.yaw, pitch: cur.air.pitch, roll: cur.air.roll };
      },
    ).then((loaded) => {
      if (!loaded && heroCar.desiredId === heroCar.activeId && isPlayerVehicleId(heroCar.activeId)) {
        sim.setVehicleClass(1, heroCar.activeId);
      }
    });
  };
  await pause();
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
    onPerformanceUpgrades: (u) => sim.setGarageUpgrades(1, u),
    onCashChange: (cash) => { sim.primaryHuman().cash = cash; },
    onCosmetics: (c, glow, dark) => {
      state.heroPaint = c.paint;
      const hv = activeVehicle();
      if (hv) hv.paint = c.paint;
      heroCar.applyCosmetics(c, glow, dark);
    },
    onTuneSelect: (id) => hud.setTune(id),
    getTune: () => hud.tune,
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

  sim.primaryHuman().cash = garageSession.cash;
  controls.queueCommand({ kind: 'tune', tuneId: hud.tune });
  const arcadeScores = createArcadeScores(lab || params.get('qa') === '1' ? null : findScoreSender(window));
  const freeroamActivity = createFreeroamActivity({
    sim, garageSession, hud, hudRoot, audio, combatSfx, onFeat: sendFeat, onCareerAward: career.award, onSprintFinished: arcadeScores.sprint,
  });
  stage.scene.add(freeroamActivity.visuals.group);
  const getListenerAxes = () => { const e = stage.camera.matrixWorld.elements; return { rightX: e[0] ?? 1, rightZ: e[2] ?? 0 }; };
  const worldEvents = createLazyWorldEventsSession({
    sim, scene: stage.scene, hudRoot, garageSession, hud, onFootHud, audio, combatSfx, fx, wrecks,
    damageNumbers, cameraRig, getListenerAxes, onCareerAward: career.award, onFeat: sendFeat,
  });
  let audioUnlocked = false;
  const unlockAudio = (event: Event): void => {
    if (audioUnlocked || !event.isTrusted) return;
    audioUnlocked = true;
    audio.unlock(); driveAudio.unlock(); reloadAudio.unlock(); combatSfx.unlock(); coastalAmbience.unlock();
    audio.music('radio');
  };
  window.addEventListener(TOUCH ? 'pointerup' : 'pointerdown', unlockAudio, { passive: true });
  window.addEventListener('keydown', unlockAudio, { passive: true });

  const throwCtrl = createThrowableController(combatSfx);
  const deathRecap = createLazyDeathRecapSession({ sim, hudRoot, controls, getRemotes: () => state.latestRemotes });
  const phone = createLazyPhone(hudRoot, sim, stage.camera, hud, lobbyBoard, {
    onClickSound: () => audio.play('ui-click', MIX.uiClick),
    onRepairSound: () => combatSfx.playGarageRepair(),
    onCashSpent: (cost) => { garageSession.adjustCash(-cost); },
    onVehicleRepaired: (veh) => { if (veh.id === activeVehicle()?.id) { heroCar.repair(); carFx.clear(); } },
    onToggleCadCutaway: () => { heroCar.setCadCutaway(!heroCar.cadCutaway); return heroCar.cadCutaway; },
    isCadCutawayOn: () => heroCar.cadCutaway,
    onClose: (reacquireLock) => {
      if (reacquireLock && canLockGameplay() && typeof canvas.requestPointerLock === 'function') {
        void Promise.resolve(canvas.requestPointerLock()).catch(() => undefined);
      }
    },
  });
  canLockGameplay = (): boolean => {
    const p = sim.primaryHuman().player;
    return canCaptureGameplayPointer({
      modeKind: p.mode.kind,
      alive: p.alive,
      menuOpen: hud.menu.isOpen,
      mapOpen: garageSession.mapOpen,
      inGarage: garageSession.inGarage,
      phoneOpen: phone.open,
      touch: TOUCH,
    });
  };
  let composingMessage = (): boolean => false;
  installRuntimeKeys({
    composingMessage: () => composingMessage(),
    win: window, canvas, sim, controls, hud, audio, cameraRig, stage, garageSession, lobbyBoard, freeroamActivity, activeVehicle, phone,
    tuneRadio, skipRadio, syncAudioSetting, throwables: throwCtrl, canManualRespawn: () => deathRecap.canManualRespawn,
    getBuildKind: () => state.buildKind, setBuildKind: (next) => { state.buildKind = next; },
    getBuildRotSteps: () => state.buildRotSteps, setBuildRotSteps: (next) => { state.buildRotSteps = next; },
  });

  await pause();
  rigPool.getOrCreate(1);
  await pause();
  const initialAtmo = primeSceneForCompile(stage, openWorld, atmosphere, hud.menu.settings, carVisual, sim, fx);
  awaitPeople(fetchModelEarly(PEOPLE_MODEL));
  progress.setTarget(BOOT_MILESTONES.graphics, 'Preparing graphics', 'Lighting the streets');
  await progress.yieldFrame();
  const glass = createWindshieldBurst(stage.scene, sim.world.groundAt);
  const reflections = initialVeh ? vehicleProbe.prime() : null;
  if (reflections) heroCar.setReflectionProbe(reflections);
  const resources = new Set<THREE.Material | THREE.Skeleton>();
  const samples = new THREE.Group();
  samples.visible = false;
  const releaseSamples = addEncounterSamples(samples, rigPool.assets);
  let citizens: CitizenSim;
  try {
    addCharacterSamples(samples, rigPool.assets, resources);
    stage.scene.add(samples);
    const graphics = stage.compileInSlices(stage.scene, progress.yieldFrame, (fraction, detail) => {
      const range = BOOT_MILESTONES.reflections - BOOT_MILESTONES.graphics;
      progress.setTarget(BOOT_MILESTONES.graphics + fraction * range, 'Preparing graphics', detail);
    });
    const yieldSetup = createSliceYielder(undefined, yieldBootTask);
    const physics = createRapierPhysicsInSlices(RAPIER, openWorld.world, yieldSetup);
    const population = buildCitizenWorldInSlices(openWorld.world, yieldSetup);
    const [ready, compiled, routes] = await Promise.allSettled([physics, graphics, population]);
    if (compiled.status === 'rejected') console.error(compiled.reason);
    if (ready.status === 'rejected') throw ready.reason;
    if (routes.status === 'rejected') {
      ready.value.dispose();
      throw routes.reason;
    }
    citizens = createCitizenSimFromRegistry(routes.value, townCrossings(openWorld.world));
    sim.world.phys = ready.value;
  } finally {
    samples.removeFromParent();
    releaseSamples();
    for (const resource of resources) resource.dispose();
  }
  progress.setTarget(BOOT_MILESTONES.reflections, 'Setting up reflections', 'Capturing the view around your car');
  stage.primeNextFrame();
  if (initialVeh) {
    stage.camera.position.set(initialVeh.car.x, initialVeh.air.y + 1.5, initialVeh.car.z);
    venue.sky.update(stage.camera, 0);
    heroCar.setEnvironmentLight(stage.scene.environmentIntensity);
    heroCar.setDaylight(openWorld.daylight());
    const initialProbe = await vehicleProbe.captureAll(
      initialVeh.car.x,
      initialVeh.air.y,
      initialVeh.car.z,
      0,
      stage.reflection.strength,
      probeEnvironmentKey(openWorld.daylight(), initialAtmo.rain, initialAtmo.sunset),
      pause,
    );
    if (initialProbe) heroCar.setReflectionProbe(initialProbe);
  }

  progress.setTarget(BOOT_MILESTONES.firstFrame, 'Entering Malibu', 'Drawing the first frame');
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
    dispatchEvents: processEvents, getRemotes: () => state.latestRemotes, getListenerAxes, onStreak: handleStreak,
  });
  const worldSync = createWorldSync(sim.world.malibu, net);
  const livingCity = createLivingCitySession({
    openWorld, stage, hudRoot, atmosphere, net, audio, sim, lab, citizens,
    dispatchEvents: processEvents,
    drivenVehicleId: () => {
      const mode = sim.primaryHuman().player.mode;
      return mode.kind === 'driving' ? mode.vehicleId : null;
    },
    onServerDoor: (door) => { worldSync.applyServerProp({ c: 'door', i: door.id, open: door.open, revision: door.revision }, false); },
  });
  window.addEventListener('pagehide', () => livingCity.dispose(), { once: true });
  const chat = mountResidentChat(hudRoot, sim, livingCity.activity, garageSession,
    () => hud.menu.isOpen || phone.open || lobbyBoard.open || garageSession.mapOpen || garageSession.inGarage || state.buildKind !== null,
    () => hud.audio);
  composingMessage = () => chat.composingMessage;
  hud.onAudio(({ muted, volume }) => { if (muted || !volume) chat.stopReply(); });
  const eventSink = {
    sim, fx, rigPool, controls, audio, combatSfx, reloadAudio, hud, onFootHud, damageNumbers, combatIndicators, garageSession, cameraRig, wrecks, throwableFx,
    activity: openWorld.activity, breakFacadeGlass: openWorld.breakFacadeGlass, shatterInteriorGlass: openWorld.shatterInteriorGlass, pvp, getRemotes: () => state.latestRemotes, getListenerAxes, playVaried,
    onAdrenalineDuck: (s: number) => coastalAmbience.triggerAdrenalineDuck(s),
    onClearBuild() { state.buildKind = null; },
    onVehicleReset() { heroCar.resetRide(); stage.resetShutter(); },
    onStreak: handleStreak,
    onKillConfirm: (v: string, w: string, d?: number) => { streakCallout.show(killConfirmBadge(v, w, d)); freeroamActivity.recordKill(); },
    onDriftBanked: (pts: number) => { freeroamActivity.recordDriftPoints(pts); arcadeScores.drift(pts); },
    onFeat: sendFeat,
    onPoliceDispatch: pursuitOverlay.showDispatch,
    onCareerAward: career.award,
    onIncomingDamage: deathRecap.recordDamage,
    onPlayerKilled: deathRecap.onPlayerKilled,
    onShotConvoy: worldEvents.handlePlayerShot,
    onShotCitizenVehicle: livingCity.handlePlayerVehicleShot,
    onShotCitizenWalker: livingCity.handlePlayerWalkerShot,
    onGunfire: (x: number, z: number) => { livingCity.panicWalkersNear(x, z); },
    onHorn: livingCity.hearHorn,
    onThrowableConvoy: worldEvents.handleThrowableDetonate,
  };
  net.onEvent((fromId, fromName, evt) => evt.k === 'prop' ? worldSync.handleEvent(evt, net.lastReported(fromId)) : pvp.handleRemoteEvent(fromId, fromName, evt, state.latestRemotes));
  net.onWorld((world) => worldSync.handleBaseline(world));

  let qaCameraOverride: QaCameraOverride | null = null;
  const qaBridge = params.get('qa') === '1'
    ? installQaBridge({
      sim, stage, state, openWorld, livingCity, heroCar, rigPool, atmosphere,
      activeVehicle, equipVehicle: equipHeroVehicleClass,
      setCameraOverride: (next) => { qaCameraOverride = next; },
    })
    : null;

  const startLoop = createFrameLoop({
    glass,
    state, stage, hudRoot, playerName, openWorld, sim, rigPool, parkedFleet, atmosphere,
    carFx, fx, throwableFx, remoteCosmeticsFx, wrecks, heroCar, remoteVehicles, vehicleProbe,
    touch, hud, audio, driveAudio, coastalAmbience, onFootHud, combatIndicators, pursuitOverlay,
    lobbyBoard, streakCallout, damageNumbers, nameTags, controls, net, cameraRig, footMotion,
    career, garageSession, freeroamActivity, worldEvents, throwCtrl, deathRecap, phone,
    driveAcoustics, driveFeedback, pvp, worldSync, livingCity, progress, activeVehicle,
    getListenerAxes, processEvents,
    getQaCameraOverride: qaBridge ? () => qaCameraOverride : undefined,
    onFrameMs: qaBridge ? (ms) => qaBridge.recordFrameMs(ms) : undefined,
  });
  startLoop();
}

void boot();
