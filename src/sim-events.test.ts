import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCoastlineSim } from '../sim/game.ts';
import { MOVE } from '../sim/player.ts';
import {
  compassBearing,
  dispatchSimEvents,
  formatDriftBankedToast,
  formatDriftFailedToast,
  formatSupplyDropToast,
  type SimEventSink,
} from './sim-events.ts';

test('compassBearing matches Malibu north=-Z orientation and formatSupplyDropToast includes distance, direction, and payout', () => {
  assert.equal(compassBearing(0, -100), 'N');
  assert.equal(compassBearing(100, -100), 'NE');
  assert.equal(compassBearing(100, 0), 'E');
  assert.equal(compassBearing(0, 100), 'S');
  assert.equal(compassBearing(-100, 0), 'W');
  assert.equal(compassBearing(-100, -100), 'NW');

  assert.equal(formatSupplyDropToast('launched', 0, 200, 0, 0), 'Supply Drop incoming  ·  200m N');
  assert.equal(formatSupplyDropToast('landed', 0, 0, 100, 0), 'Supply Drop landed  ·  100m E  ·  $250');
});

test('drift banked and failed formatters surface NEW BEST above threshold and suppress tiny scrapes', () => {
  assert.equal(formatDriftBankedToast(240, 60, true), '+240  ·  +$60');
  assert.equal(formatDriftBankedToast(1800, 450, true), '+1,800  ·  NEW BEST  ·  +$450');
  assert.equal(formatDriftBankedToast(1200, 0, false), '+1,200');
  assert.equal(formatDriftFailedToast(45), null);
  assert.equal(formatDriftFailedToast(1450), 'Drift lost  ·  -1,450 PTS');
});

test('dispatchSimEvents snaps chase camera after vehicle-reset and resets aim pitch/freelook on exit-vehicle', () => {
  const sim = createCoastlineSim({ seed: 7 });
  const veh = sim.vehicles[0];
  assert.ok(veh);
  const human = sim.primaryHuman();
  human.player.yaw = 0.85;
  human.player.pitch = MOVE.exitPitch;

  let snappedCar: unknown = null;
  let resetRideCount = 0;
  const doorCalls: boolean[] = [];
  const toasts: string[] = [];
  const sounds: string[] = [];
  const controls = { yaw: 0, pitch: 1.1, freeLookYaw: 0.4, freeLookPitch: -0.3 };

  const sink = {
    sim,
    controls,
    audio: { play(name: string) { sounds.push(name); } },
    combatSfx: { playDoor(open: boolean) { doorCalls.push(open); } },
    hud: { toast(msg: string) { toasts.push(msg); } },
    cameraRig: { snapCar(car: unknown) { snappedCar = car; } },
    onClearBuild() {},
    onVehicleReset() { resetRideCount++; },
  } as unknown as SimEventSink;

  dispatchSimEvents(
    [
      { kind: 'vehicle-reset', actorId: 1, vehicleId: veh.id },
      { kind: 'enter-vehicle', actorId: 1, vehicleId: veh.id },
      { kind: 'exit-vehicle', actorId: 1, vehicleId: veh.id },
    ],
    sink,
  );

  assert.equal(snappedCar, veh.car);
  assert.equal(resetRideCount, 1);
  assert.ok(sounds.includes('ui-click'));
  assert.ok(sounds.includes('engine-start'));
  assert.ok(toasts.includes('Coupe reset to road'));
  assert.deepEqual(doorCalls, [false, true]);
  assert.equal(controls.yaw, human.player.yaw);
  assert.equal(controls.pitch, MOVE.exitPitch);
  assert.equal(controls.freeLookYaw, 0);
  assert.equal(controls.freeLookPitch, 0);
});

test('traffic damage uses the car identity across different impact positions', () => {
  const trafficCars = [{ x: 0, y: 0, z: 8 }, { x: 2, y: 0, z: 9 }];
  const impacts = [{ index: 0, x: 0.4 }, { index: 0, x: 0.6 }, { index: 1, x: 0.6 }];
  const labels: string[] = [];
  const sink = {
    sim: createCoastlineSim({ seed: 7 }),
    rigPool: { getOrCreate: () => ({ muzzleWorld() {} }) },
    activity: { trafficCars, shootTraffic: () => ({ ...impacts.shift(), y: 1, z: 8, destroyed: false }) },
    fx: { spawnTracer() {}, spawnImpactSparks() {} },
    combatSfx: { playVehicleHit() {} },
    damageNumbers: {
      spawn(key: string, _x: number, _y: number, _z: number, _damage: number, _tier: string, anchor: unknown) {
        assert.equal(anchor, trafficCars[labels.length < 2 ? 0 : 1]);
        labels.push(key);
      },
    },
  } as unknown as SimEventSink;
  const shot = {
    kind: 'shot', actorId: 1, weapon: 'shotgun', ox: 0, oy: 1, oz: 0, tx: 0, ty: 1, tz: 30,
    hitActorId: null, headshot: false, impact: 'range', hitStorefront: false,
  } as const;
  dispatchSimEvents([shot, shot, shot], sink);
  assert.deepEqual(labels, ['traffic-0', 'traffic-0', 'traffic-1']);
});

test('dispatchSimEvents ejects shell casings, intercepts ocean splashes at sea level, and routes shield vs flesh hit impacts', () => {
  const sim = createCoastlineSim({ seed: 7 });
  const shells: string[] = [];
  const surfaces: string[] = [];
  const impactSounds: string[] = [];
  const tracerEnds: number[] = [];
  const relayed: { readonly ty: number | undefined; readonly imp: string | undefined }[] = [];

  let oceanX = 0;
  let oceanZ = 0;
  for (let z = 200; z <= 950; z += 25) {
    if (sim.world.isDeepWater(0, z)) {
      oceanX = 0;
      oceanZ = z;
      break;
    }
  }
  assert.ok(oceanZ > 0, 'expected Malibu Pacific Ocean coordinate');

  const sink = {
    sim,
    rigPool: {
      getOrCreate: () => ({
        muzzleWorld(out: { set(x: number, y: number, z: number): void }) {
          out.set(oceanX, 2, oceanZ - 10);
        },
        kickGun() {},
      }),
    },
    activity: { trafficCars: [], shootTraffic: () => null },
    fx: {
      spawnMuzzleFlash() {},
      spawnShellCasing(_x: number, _y: number, _z: number, _dx: number, _dz: number, _gy: number, weapon?: string) {
        shells.push(weapon ?? 'ar');
      },
      spawnTracer(_ox: number, _oy: number, _oz: number, _tx: number, ty: number) {
        tracerEnds.push(ty);
      },
      spawnSurfaceImpact(_x: number, _y: number, _z: number, _dx: number, _dy: number, _dz: number, surface: string) {
        surfaces.push(surface);
      },
      spawnImpactSparks() {},
    },
    cameraRig: { kickFov() {} },
    onFootHud: { kickCrosshair() {}, flashHit() {} },
    damageNumbers: { spawn() {} },
    combatSfx: {
      playShot() {},
      playShellClink() {},
      playBulletImpact(surface: string) { impactSounds.push(surface); },
      playHit() {},
      playShieldBreak() {},
    },
    breakFacadeGlass: () => null,
    pvp: {
      relayLocalEvent(_evt: unknown, _tx?: number, ty?: number, _tz?: number, imp?: string) {
        relayed.push({ ty, imp });
      },
    },
  } as unknown as SimEventSink;

  dispatchSimEvents(
    [
      { kind: 'weapon-fired', actorId: 1, weapon: 'shotgun', ox: oceanX, oy: 2, oz: oceanZ - 10 },
      {
        kind: 'shot', actorId: 1, weapon: 'shotgun',
        ox: oceanX, oy: 1.68, oz: oceanZ - 10, tx: oceanX, ty: -2.32, tz: oceanZ + 10,
        hitActorId: null, headshot: false, impact: 'world', hitStorefront: false,
      },
      { kind: 'hit', shooterId: 1, targetId: 99, damage: 25, headshot: false, shieldHit: true, shieldBroken: true, kill: false, x: 0, y: 1, z: 5 },
      { kind: 'hit', shooterId: 1, targetId: 99, damage: 35, headshot: true, shieldHit: false, shieldBroken: false, kill: false, x: 0, y: 1, z: 5 },
    ],
    sink,
  );

  assert.deepEqual(shells, ['shotgun']);
  assert.ok(Math.abs((tracerEnds[0] ?? 0) - (-0.32)) < 1e-4, `expected water-surface tracer end, got ${tracerEnds[0]}`);
  assert.ok(Math.abs((relayed[0]?.ty ?? 0) - (-0.32)) < 1e-4 && relayed[0]?.imp === 'w');
  assert.deepEqual(surfaces, ['water', 'shield', 'flesh']);
  assert.deepEqual(impactSounds, ['water']);
});

test('dispatchSimEvents forwards low-ammo cues, directional damage flinch, and enemy vehicle gunfire dents + cabin shake', () => {
  const sim = createCoastlineSim({ seed: 7 });
  const veh = sim.vehicles[0];
  assert.ok(veh);
  const me = sim.primaryHuman().player;
  me.mode = { kind: 'driving', vehicleId: veh.id };

  const shotArgs: { readonly weapon: string; readonly low: number; readonly empty: boolean }[] = [];
  const flinches: { readonly dmg: number; readonly broke: boolean }[] = [];
  const vehicleShots: { readonly id: number; readonly dmg: number }[] = [];
  const carShakes: number[] = [];
  let vehHitSfx = 0;

  const sink = {
    sim,
    rigPool: { getOrCreate: () => ({ muzzleWorld() {}, kickGun() {} }) },
    fx: { spawnMuzzleFlash() {}, spawnShellCasing() {} },
    cameraRig: {
      kickFov() {},
      shakeCar(amount: number) { carShakes.push(amount); },
      flinch(_fx: number | undefined, _fz: number | undefined, _px: number, _pz: number, _yaw: number, dmg: number, broke: boolean) {
        flinches.push({ dmg, broke });
      },
    },
    onFootHud: { kickCrosshair() {}, flashDamaged() {} },
    combatIndicators: { pushDamage() {} },
    combatSfx: {
      playShot(weapon: string, _dist: number, low = 0, empty = false) { shotArgs.push({ weapon, low, empty }); },
      playPlayerHit() {},
      playShieldBreak() {},
      playVehicleHit() { vehHitSfx++; },
    },
    onVehicleShot(id: number, _x: number, _z: number, dmg: number) { vehicleShots.push({ id, dmg }); },
  } as unknown as SimEventSink;

  dispatchSimEvents(
    [
      { kind: 'weapon-fired', actorId: 1, weapon: 'ar', ox: 0, oy: 1, oz: 0, magRemaining: 0, magCapacity: 30 },
      { kind: 'player-damaged', targetId: 1, damage: 32, shieldBroken: true, fromX: me.x - 12, fromZ: me.z },
      { kind: 'vehicle-hit', shooterId: 99, vehicleId: veh.id, copId: null, damage: 28, x: veh.car.x + 0.85, y: veh.air.y + 0.8, z: veh.car.z, destroyed: false },
    ],
    sink,
  );

  assert.deepEqual(shotArgs, [{ weapon: 'ar', low: 1, empty: true }]);
  assert.deepEqual(flinches, [{ dmg: 32, broke: true }]);
  assert.deepEqual(vehicleShots, [{ id: veh.id, dmg: 28 }]);
  assert.equal(vehHitSfx, 1);
  assert.equal(carShakes.length, 1);
  assert.ok((carShakes[0] ?? 0) >= 0.08);
});

test('dispatchSimEvents stereo-pans bot fire, triggers near-miss bullet whiz, and ducks audio on shield break', () => {
  const sim = createCoastlineSim({ seed: 7, startInCar: false });
  const me = sim.primaryHuman().player;
  me.x = 0;
  me.y = 0;
  me.z = 0;
  me.yaw = 0;

  const shotPans: number[] = [];
  const whizzes: { readonly prox: number; readonly pan: number; readonly supersonic: boolean }[] = [];
  const ducks: number[] = [];

  const sink = {
    sim,
    rigPool: { getOrCreate: () => ({ muzzleWorld() {}, kickGun() {} }) },
    activity: { trafficCars: [], shootTraffic: () => null },
    fx: { spawnMuzzleFlash() {}, spawnTracer() {}, spawnSurfaceImpact() {}, spawnImpactSparks() {} },
    cameraRig: { kickFov() {}, flinch() {} },
    onFootHud: { kickCrosshair() {}, flashDamaged() {} },
    combatIndicators: { pushDamage() {} },
    breakFacadeGlass: () => null,
    getListenerAxes: () => ({ rightX: 1, rightZ: 0 }),
    onAdrenalineDuck(strength: number) { ducks.push(strength); },
    combatSfx: {
      playShot(_w: string, _dist: number, _low = 0, _empty = false, pan = 0) { shotPans.push(pan); },
      playBulletWhiz(prox: number, pan: number, supersonic: boolean) { whizzes.push({ prox, pan, supersonic }); },
      playBulletImpact() {},
      playPlayerHit() {},
      playShieldBreak() {},
      triggerAdrenalineDuck(strength: number) { ducks.push(strength); },
    },
  } as unknown as SimEventSink;

  dispatchSimEvents(
    [
      { kind: 'weapon-fired', actorId: 100, weapon: 'sniper', ox: 18, oy: 1.5, oz: -10 },
      {
        kind: 'shot', actorId: 100, weapon: 'sniper',
        ox: 1.4, oy: 1.55, oz: -20, tx: 1.4, ty: 1.55, tz: 20,
        hitActorId: null, headshot: false, impact: 'range', hitStorefront: false,
      },
      { kind: 'player-damaged', targetId: 1, damage: 50, shieldBroken: true, fromX: 18, fromZ: 0 },
    ],
    sink,
  );

  assert.equal(shotPans.length, 1);
  assert.ok((shotPans[0] ?? 0) > 0.5, `bot shot to listener right should pan positive, got ${shotPans[0]}`);
  assert.equal(whizzes.length, 1);
  assert.ok((whizzes[0]?.prox ?? 0) > 0.4 && (whizzes[0]?.pan ?? 0) > 0.2 && whizzes[0]?.supersonic);
  assert.equal(ducks.length, 2, 'shield break triggers adrenaline duck on both combat SFX and coastal ambience');
});

test('dispatchSimEvents prevents double kill chimes, routes shield hitmarkers, and manages reload foley lifecycle', () => {
  const sim = createCoastlineSim({ seed: 7, startInCar: false });
  const hitChimes: { readonly head: boolean; readonly kill: boolean }[] = [];
  const markerTiers: string[] = [];
  const reloadCalls: string[] = [];

  const sink = {
    sim,
    fx: { spawnSurfaceImpact() {}, spawnImpactSparks() {} },
    damageNumbers: { spawn() {} },
    cameraRig: { kickFov() {} },
    hud: { toast() {} },
    audio: { play() {} },
    onClearBuild() {},
    onFootHud: {
      flashHit(tier: string) { markerTiers.push(tier); },
      pushFeed() {},
    },
    combatSfx: {
      playHit(head: boolean, kill: boolean) { hitChimes.push({ head, kill }); },
      playShieldBreak() { reloadCalls.push('fallback-break'); },
      playDoor() {},
    },
    reloadAudio: {
      unlock() {},
      setVolume() {},
      startReload(w: string) { reloadCalls.push(`start:${w}`); },
      playShellInsert() { reloadCalls.push('shell'); },
      cancelReload() { reloadCalls.push('cancel'); },
      playActiveReload(p: boolean) { reloadCalls.push(p ? 'active:perfect' : 'active:jam'); },
      playShieldHit(b: boolean) { reloadCalls.push(b ? 'shield:break' : 'shield:hit'); },
    },
  } as unknown as SimEventSink;

  dispatchSimEvents(
    [
      { kind: 'hit', shooterId: 1, targetId: 100, damage: 21, headshot: false, shieldHit: true, shieldBroken: false, kill: false, x: 0, y: 1, z: 6 },
      { kind: 'hit', shooterId: 1, targetId: 100, damage: 21, headshot: false, shieldHit: true, shieldBroken: true, kill: false, x: 0, y: 1, z: 6 },
      { kind: 'hit', shooterId: 1, targetId: 100, damage: 85, headshot: true, shieldHit: false, shieldBroken: false, kill: true, x: 0, y: 1.5, z: 6 },
      { kind: 'kill', killerId: 1, killerName: 'Driver', victimId: 100, victimName: 'Surfer99', weapon: 'Sniper Rifle', distanceMetres: 12 },
      { kind: 'reload', actorId: 1, weapon: 'ar', duration: 2.0 },
      { kind: 'active-reload', actorId: 1, perfect: true },
      { kind: 'reload-shell', actorId: 1 },
      { kind: 'enter-vehicle', actorId: 1, vehicleId: 1 },
    ],
    sink,
  );

  assert.deepEqual(markerTiers, ['shield', 'shieldBreak', 'kill']);
  assert.equal(hitChimes.filter((c) => c.kill).length, 1, 'kill chime fires once per kill');
  assert.deepEqual(reloadCalls, ['shield:hit', 'shield:break', 'start:ar', 'cancel', 'active:perfect', 'shell', 'cancel']);
});

test('dispatchSimEvents routes police-dispatch banner + radio and spike-hit impact shake + toast', () => {
  const sim = createCoastlineSim({ seed: 7 });
  const dispatches: { readonly line: string; readonly tone: string }[] = [];
  const radios: string[] = [];
  const sounds: string[] = [];
  const toasts: string[] = [];
  const shakes: number[] = [];

  const sink = {
    sim,
    audio: { play(name: string) { sounds.push(name); } },
    hud: { toast(msg: string) { toasts.push(msg); } },
    cameraRig: { shakeCar(amount: number) { shakes.push(amount); } },
    playVaried(group: string) { radios.push(group); return true; },
    onPoliceDispatch(line: string, tone: string) { dispatches.push({ line, tone }); },
  } as unknown as SimEventSink;

  dispatchSimEvents(
    [
      { kind: 'police-dispatch', line: 'AIR-1 · Chopper inbound over PCH', tone: 'chopper' },
      { kind: 'police-dispatch', line: 'SCANNER · Suspect running dark', tone: 'stealth' },
      { kind: 'spike-hit', count: 2 },
    ],
    sink,
  );

  assert.deepEqual(dispatches, [
    { line: 'AIR-1 · Chopper inbound over PCH', tone: 'chopper' },
    { line: 'SCANNER · Suspect running dark', tone: 'stealth' },
  ]);
  assert.deepEqual(radios, ['police-radio']);
  assert.deepEqual(sounds, ['impact']);
  assert.equal(shakes.length, 1);
  assert.ok(toasts.includes('SPIKE STRIP  ·  2 TYRES PUNCTURED'));
});

test('dispatchSimEvents routes manual-shift and launch-control audio, camera shake, and toasts', () => {
  const sim = createCoastlineSim({ seed: 7 });
  const sounds: string[] = [];
  const toasts: string[] = [];
  const shakes: number[] = [];

  const sink = {
    sim,
    audio: { play(name: string) { sounds.push(name); } },
    hud: { toast(msg: string) { toasts.push(msg); } },
    cameraRig: { shakeCar(amount: number) { shakes.push(amount); } },
  } as unknown as SimEventSink;

  dispatchSimEvents(
    [
      { kind: 'manual-shift', actorId: 1, action: 'mode', gear: 0, mode: 'manual' },
      { kind: 'manual-shift', actorId: 1, action: 'perfect', gear: 2, mode: 'manual' },
      { kind: 'manual-shift', actorId: 1, action: 'blocked', gear: 2, mode: 'manual' },
      { kind: 'launch-control', actorId: 1 },
    ],
    sink,
  );

  assert.deepEqual(sounds, ['ui-click', 'score-bank', 'ui-click', 'score-bank']);
  assert.equal(shakes.length, 1);
  assert.ok(toasts.includes('Transmission  ·  MANUAL [Z/X Shift]'));
  assert.ok(toasts.includes('PERFECT SHIFT  ·  GEAR 3'));
  assert.ok(toasts.includes('OVERREV GUARD  ·  Too fast for downshift'));
  assert.ok(toasts.includes('2-STEP LAUNCH CONTROL'));
});

test('dispatchSimEvents awards combined headshot/longshot kill REP plus bounty, escape, drift, and shift REP', () => {
  const sim = createCoastlineSim({ seed: 7 });
  const awards: { readonly rep: number; readonly reason: string; readonly stats?: Record<string, number> }[] = [];

  const sink = {
    sim,
    audio: { play() {} },
    hud: { toast() {}, driftBanked() {} },
    onFootHud: { flashHit() {}, pushFeed() {} },
    damageNumbers: { spawn() {} },
    fx: { spawnSurfaceImpact() {}, spawnImpactSparks() {} },
    cameraRig: { kickFov() {}, shakeCar() {} },
    garageSession: { bankDrift: () => 250, cash: 500, flash() {}, adjustCash: () => 500 },
    combatSfx: { playHit() {}, playPursuitEscaped() {}, playBountyClaimed() {} },
    onCareerAward(rep: number, reason: string, stats?: Record<string, number>) {
      awards.push({ rep, reason, stats });
    },
  } as unknown as SimEventSink;

  dispatchSimEvents(
    [
      { kind: 'hit', shooterId: 1, targetId: 100, damage: 90, headshot: true, shieldHit: false, shieldBroken: false, kill: true, x: 0, y: 1.5, z: 60 },
      { kind: 'kill', killerId: 1, killerName: 'Driver', victimId: 100, victimName: 'PierSniper', weapon: 'Sniper Rifle', distanceMetres: 64 },
      { kind: 'bounty-claimed', actorId: 1, targetName: 'PierSniper', reward: 400 },
      { kind: 'escaped', level: 3, reward: 400 },
      { kind: 'drift-banked', actorId: 1, points: 3200, best: true },
      { kind: 'manual-shift', actorId: 1, action: 'perfect', gear: 2, mode: 'manual' },
      { kind: 'launch-control', actorId: 1 },
    ],
    sink,
  );

  assert.equal(awards.length, 6);
  assert.equal(awards[0]?.rep, 135);
  assert.equal(awards[0]?.reason, 'Headshot Longshot');
  assert.equal(awards[0]?.stats?.['headshots'], 1);
  assert.equal(awards[0]?.stats?.['longestKillMetres'], 64);
  assert.equal(awards[1]?.rep, 140);
  assert.equal(awards[2]?.rep, 165);
  assert.equal(awards[3]?.rep, 75);
  assert.equal(awards[4]?.rep, 10);
  assert.equal(awards[5]?.rep, 15);
});

test('dispatchSimEvents routes citizen walker shots to flesh impacts, damage numbers, hitmarkers, and hit SFX', () => {
  const sim = createCoastlineSim({ seed: 4242, startInCar: false });
  const surfaceImpacts: { surface: string; heavy: boolean }[] = [];
  const numbers: { key: string; dmg: number; tier: string }[] = [];
  const flashes: string[] = [];
  const hits: { head: boolean; kill: boolean }[] = [];
  let vehicleQueried = false;

  const sink = {
    sim,
    rigPool: { getOrCreate: () => ({ muzzleWorld: (out: { set: (x: number, y: number, z: number) => void }) => out.set(0, 1.4, 0) }) },
    fx: {
      spawnTracer() {},
      spawnSurfaceImpact(_x: number, _y: number, _z: number, _dx: number, _dy: number, _dz: number, surface: string, heavy: boolean) {
        surfaceImpacts.push({ surface, heavy });
      },
      spawnImpactSparks() {},
    },
    damageNumbers: {
      spawn(key: string, _x: number, _y: number, _z: number, dmg: number, tier: string) {
        numbers.push({ key, dmg, tier });
      },
    },
    onFootHud: { flashHit(kind: string) { flashes.push(kind); } },
    combatSfx: { playHit(head: boolean, kill: boolean) { hits.push({ head, kill }); } },
    activity: { shootTraffic: () => null },
    onShotCitizenWalker: () => ({ citizenId: 42, x: 0, y: 1.65, z: 10, distance: 10, damage: 36, headshot: true, killed: false }),
    onShotCitizenVehicle: () => {
      vehicleQueried = true;
      return null;
    },
  } as unknown as SimEventSink;

  dispatchSimEvents(
    [{ kind: 'shot', actorId: 1, weapon: 'ar', ox: 0, oy: 1.4, oz: 0, tx: 0, ty: 1.4, tz: 40, impact: 'world', headshot: false, hitActorId: null, hitStorefront: false }],
    sink,
  );

  assert.equal(vehicleQueried, false);
  assert.deepEqual(surfaceImpacts, [{ surface: 'flesh', heavy: true }]);
  assert.deepEqual(numbers, [{ key: 'citizen-42', dmg: 36, tier: 'head' }]);
  assert.deepEqual(flashes, ['head']);
  assert.deepEqual(hits, [{ head: true, kill: false }]);
});

test('dispatchSimEvents escalates wanted on citizen shootings and triggers gunfire panic callbacks', () => {
  const sim = createCoastlineSim({ seed: 4242, startInCar: false });
  sim.police.cops.length = 0;
  const wantedFlashes: string[] = [];
  const gunfireSpots: { x: number; z: number }[] = [];
  const sounds: string[] = [];
  let citizenVehicleResult: { x: number; y: number; z: number; distance: number; destroyed: boolean; damage: number; parked: boolean } | null = null;
  let walkerResult: { citizenId: number; x: number; y: number; z: number; distance: number; damage: number; headshot: boolean; killed: boolean } | null = null;

  const sink = {
    sim,
    rigPool: { getOrCreate: () => ({ muzzleWorld: (out: { set: (x: number, y: number, z: number) => void }) => out.set(5, 1.4, 12), kickGun() {} }) },
    fx: { spawnTracer() {}, spawnMuzzleFlash() {}, spawnImpactSparks() {} },
    wrecks: { blast() {} },
    damageNumbers: { spawn() {} },
    onFootHud: { flashHit() {}, kickCrosshair() {} },
    combatSfx: { playHit() {}, playVehicleHit() {}, playShot() {}, playExplosion() {} },
    audio: { play(id: string) { sounds.push(id); } },
    playVaried() { return true; },
    cameraRig: { shakeCar() {}, kickFov() {}, shake() {} },
    garageSession: { flash(msg: string) { wantedFlashes.push(msg); } },
    activity: { shootTraffic: () => null },
    onShotCitizenWalker: () => walkerResult,
    onShotCitizenVehicle: () => citizenVehicleResult,
    onGunfire: (x: number, z: number) => { gunfireSpots.push({ x, z }); },
  } as unknown as SimEventSink;

  dispatchSimEvents(
    [{ kind: 'weapon-fired', actorId: 1, weapon: 'ar', ox: 5, oy: 1.4, oz: 12 }],
    sink,
  );
  assert.deepEqual(gunfireSpots, [{ x: 5, z: 12 }]);
  assert.equal(sim.police.heat.level, 0);

  citizenVehicleResult = { x: 8, y: 0.7, z: 22, distance: 10, destroyed: false, damage: 24, parked: true };
  dispatchSimEvents(
    [{ kind: 'shot', actorId: 1, weapon: 'ar', ox: 5, oy: 1.4, oz: 12, tx: 8, ty: 0.7, tz: 22, impact: 'world', headshot: false, hitActorId: null, hitStorefront: false }],
    sink,
  );
  assert.equal(sim.police.heat.level, 0);
  assert.equal(gunfireSpots.length, 2);

  citizenVehicleResult = { x: 8, y: 0.7, z: 22, distance: 10, destroyed: true, damage: 50, parked: true };
  dispatchSimEvents(
    [{ kind: 'shot', actorId: 1, weapon: 'ar', ox: 5, oy: 1.4, oz: 12, tx: 8, ty: 0.7, tz: 22, impact: 'world', headshot: false, hitActorId: null, hitStorefront: false }],
    sink,
  );
  assert.ok(sim.police.heat.level >= 1);
  assert.ok(wantedFlashes.some((m) => m.includes('WANTED')));
  assert.ok(sounds.includes('wanted-up'));

  const ptsBeforeWalker = sim.police.heat.points;
  citizenVehicleResult = null;
  walkerResult = { citizenId: 19, x: 5, y: 1.5, z: 18, distance: 6, damage: 100, headshot: true, killed: true };
  dispatchSimEvents(
    [{ kind: 'shot', actorId: 1, weapon: 'ar', ox: 5, oy: 1.4, oz: 12, tx: 5, ty: 1.5, tz: 18, impact: 'world', headshot: false, hitActorId: null, hitStorefront: false }],
    sink,
  );
  assert.ok(sim.police.heat.points > ptsBeforeWalker);
  assert.deepEqual(gunfireSpots.at(-1), { x: 5, z: 18 });
});

test('dispatchSimEvents preserves active pointer lock when entering a vehicle', () => {
  const sim = createCoastlineSim({ seed: 7 });
  const veh = sim.vehicles[0];
  assert.ok(veh);
  let exitLockCalls = 0;
  const hadDoc = 'document' in globalThis;
  const prevDoc = (globalThis as { document?: unknown }).document;
  (globalThis as { document?: unknown }).document = {
    exitPointerLock() { exitLockCalls++; },
  };
  try {
    const sink = {
      sim,
      audio: { play() {} },
      combatSfx: { playDoor() {} },
      onClearBuild() {},
    } as unknown as SimEventSink;
    dispatchSimEvents([{ kind: 'enter-vehicle', actorId: 1, vehicleId: veh.id }], sink);
    assert.equal(exitLockCalls, 0, 'entering a vehicle must keep pointer lock active');
  } finally {
    if (hadDoc) (globalThis as { document?: unknown }).document = prevDoc;
    else delete (globalThis as { document?: unknown }).document;
  }
});
