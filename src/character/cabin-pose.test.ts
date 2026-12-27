import { existsSync, readFileSync } from 'node:fs';
import { beginBoarding, stepVehicleTransition } from '../../sim/boarding.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AnimationClip, QuaternionKeyframeTrack, Scene, SkinnedMesh, Vector3, VectorKeyframeTrack } from 'three';
import { createPlayerState, MOVE } from '../../sim/player.ts';
import { driverDoorWorld, driverSeatWorld, findSafeExitSpot, seatWorld, spawnVehicles } from '../../sim/vehicles.ts';
import { vehicleSeatLayout } from '../../sim/vehicle-catalog.ts';
import { createWorld } from '../../sim/world.ts';
import { loadCharacterAssetsFromDisk, parseCharacterGlb } from '../../test/character-rig.ts';
import { buildCharacterAssets, CHARACTER_SPEC } from './character-assets.ts';
import { canUseCarLocalBoarding, carLocalClipPhase, carLocalSeatedFit } from './car-local-boarding.ts';
import { groundProbeFor } from './ground-probe.ts';
import { mergeMotionLibraries, readMotionLibrary } from './motion-library.ts';
import { CharacterRig } from './character-view.ts';

test('the seated rig fits the cushion, pedal box and steering wheel even on a turned car', async () => {
  const rig = new CharacterRig(await loadCharacterAssetsFromDisk(), new Scene());
  const world = createWorld();
  const [vehicle] = spawnVehicles(world.map.vehicleSpawns, world);
  assert.ok(vehicle);
  vehicle.car.yaw = -1.85;
  const seat = driverSeatWorld(vehicle);
  const player = createPlayerState(seat.x, seat.y, seat.z, vehicle.car.yaw);
  player.mode = { kind: 'driving', vehicleId: vehicle.id };
  for (let i = 0; i < 30; i++) {
    rig.update({
      dt: 1 / 22, player, vehicle, weapon: null, hammerActive: false, hammerSwing: 0,
      activeHeal: null, reloading: false, ads: false, openingChest: false, consuming: false, steerAngle: 0, ground: null,
    });
    if (i === 0 || i === 29) {
      const hair = rig.root.getObjectByName('Hair_short01');
      assert.ok(hair instanceof SkinnedMesh);
      rig.root.updateMatrixWorld(true);
      const v = new Vector3();
      for (let j = 0; j < hair.geometry.getAttribute('position').count; j++) {
        hair.getVertexPosition(j, v).applyMatrix4(hair.matrixWorld);
        assert.ok(v.y < vehicle.air.y + 1.24, String(v.y - vehicle.air.y));
      }
    }
  }
  const local = (name: string) => {
    const bone = rig.root.getObjectByName('DEF-' + name);
    assert.ok(bone);
    const point = bone.getWorldPosition(new Vector3());
    point.sub(new Vector3(vehicle.car.x, vehicle.air.y, vehicle.car.z));
    return point.applyAxisAngle(new Vector3(0, 1, 0), -vehicle.car.yaw);
  };
  assert.ok(local('hips').distanceTo(new Vector3(0.42, 0.47, -0.22)) < 0.04);
  for (const side of ['L', 'R']) {
    const ankle = local('foot' + side);
    assert.ok(ankle.y > 0.32 && ankle.y < 0.39 && ankle.z > 0.3);
    const grip = local('hand' + side);
    assert.ok(grip.distanceTo(new Vector3(side === 'L' ? 0.52 : 0.21, 0.745, 0.175)) < 0.1);
  }
});

test('switching the player into street cars and a tall SUV moves the hips and hands to each cabin', async () => {
  const rig = new CharacterRig(await loadCharacterAssetsFromDisk(), new Scene());
  const world = createWorld();
  const [vehicle] = spawnVehicles(world.map.vehicleSpawns, world);
  assert.ok(vehicle);
  vehicle.car.yaw = 0;
  const player = createPlayerState(0, 0, 0);
  player.mode = { kind: 'driving', vehicleId: vehicle.id };
  const origin = new Vector3(vehicle.car.x, vehicle.air.y, vehicle.car.z);
  for (const [kind, hip, left, right] of [
    ['sedan', [0.38, 0.51, 0.065], [0.495, 0.775, 0.305], [0.185, 0.775, 0.305]],
    ['suv', [0.41, 0.755, 0.165], [0.56, 1.08, 0.44], [0.22, 1.08, 0.44]],
    ['cruiser', [0.38, 0.51, 0.028], [0.495, 0.775, 0.268], [0.185, 0.775, 0.268]],
  ] as const) {
    vehicle.kind = kind;
    rig.update({
      dt: 1 / 60, player, vehicle, weapon: null, hammerActive: false, hammerSwing: 0,
      activeHeal: null, reloading: false, ads: false, openingChest: false, consuming: false, steerAngle: 0, ground: null,
    });
    for (const [name, target] of [['hips', hip], ['handL', left], ['handR', right]] as const) {
      const bone = rig.root.getObjectByName('DEF-' + name);
      assert.ok(bone);
      const point = bone.getWorldPosition(new Vector3()).sub(origin);
      assert.ok(point.distanceTo(new Vector3(...target)) < 0.05, kind + ' ' + name + ' ' + point.toArray());
    }
  }
});

test('tilted street cars align both simulated seats with the seated pelvis along the cabin floor', async () => {
  const rig = new CharacterRig(await loadCharacterAssetsFromDisk(), new Scene());
  const world = createWorld();
  const [vehicle] = spawnVehicles(world.map.vehicleSpawns, world);
  assert.ok(vehicle);
  vehicle.car.yaw = 1.21;
  vehicle.air.pitch = -0.31;
  vehicle.air.roll = 0.24;
  const player = createPlayerState(0, 0, 0);
  player.mode = { kind: 'driving', vehicleId: vehicle.id };
  const hips = rig.root.getObjectByName('DEF-hips');
  assert.ok(hips);
  for (const kind of ['sedan', 'cruiser', 'ambulance'] as const) for (const side of [1, -1] as const) {
    vehicle.kind = kind;
    const root = seatWorld(vehicle, side), layout = vehicleSeatLayout(kind);
    rig.update({
      dt: 1 / 60, player, vehicle, passenger: side < 0, weapon: null, hammerActive: false, hammerSwing: 0,
      activeHeal: null, reloading: false, ads: false, openingChest: false, consuming: false, steerAngle: 0, ground: null,
    });
    const origin = new Vector3(root.x, root.y, root.z);
    assert.ok(rig.root.position.distanceTo(origin) < 1e-6);
    const local = hips.getWorldPosition(new Vector3()).sub(origin).applyQuaternion(rig.root.quaternion.clone().invert());
    assert.ok(local.distanceTo(new Vector3(0, layout.hipHeight - layout.seatY, 0)) < 1e-4, kind + ' ' + local.toArray());
  }
});

test('the outer shoe clears a raised curb even when the exit point itself is on the road', async () => {
  const rig = new CharacterRig(await loadCharacterAssetsFromDisk(), new Scene());
  const world = createWorld();
  const [vehicle] = spawnVehicles(world.map.vehicleSpawns, world);
  assert.ok(vehicle);
  vehicle.car.yaw = 0;
  const seat = driverSeatWorld(vehicle), x = vehicle.car.x, z = vehicle.car.z;
  const player = createPlayerState(seat.x, seat.y, seat.z);
  const ground = (px: number) => vehicle.air.y + (px > x + 1.55 ? 0.16 : 0);
  const shoes = rig.root.getObjectByName('Footwear'), point = new Vector3();
  assert.ok(shoes instanceof SkinnedMesh);
  player.mode = { kind: 'exiting-vehicle', vehicleId: vehicle.id, progress: 0, duration: 1, exitX: x + 1.52, exitZ: z - 0.5, exitY: vehicle.air.y };
  const feet = ['DEF-footL', 'DEF-footR'].map(name => {
    const ankle = rig.root.getObjectByName(name);
    assert.ok(ankle);
    return { ankle, previous: new Vector3() };
  });
  const dt = 1 / 60;
  for (let i = 0; i < 60; i++) {
    stepVehicleTransition(1, player, [vehicle], world, dt, []);
    rig.update({
      dt, player, vehicle, weapon: null, hammerActive: false, hammerSwing: 0, activeHeal: null,
      reloading: false, ads: false, openingChest: false, consuming: false, steerAngle: 0, ground,
    });
    rig.root.updateMatrixWorld(true);
    for (const { ankle, previous } of feet) {
      ankle.getWorldPosition(point);
      if (i === 59) assert.ok(previous.distanceTo(point) < 0.035, ankle.name + ' ' + previous.distanceTo(point));
      previous.copy(point);
    }
    for (let j = 0; j < shoes.geometry.getAttribute('position').count; j++) {
      shoes.getVertexPosition(j, point).applyMatrix4(shoes.matrixWorld);
      assert.ok(point.y >= ground(point.x) - 0.005, i + ' ' + point.toArray());
    }
  }
  assert.equal(player.mode.kind, 'on-foot');
});

test('leaving a parked coupe plants the driver’s first step directly on the Main Street curb', async () => {
  const world = createWorld();
  const [vehicle] = spawnVehicles(world.map.vehicleSpawns, world);
  assert.ok(vehicle);
  Object.assign(vehicle.car, { x: -4.25, z: 188, yaw: Math.PI });
  const seat = driverSeatWorld(vehicle);
  const parking = findSafeExitSpot(vehicle, world, MOVE.standHeight);
  const exit = { x: vehicle.car.x - 1.68, y: vehicle.air.y, z: vehicle.car.z + 0.57 };
  assert.ok(parking.x > exit.x + 0.15);
  const ground = groundProbeFor(world);
  const top = ground(exit.x - 0.14, 0.55, exit.z);
  assert.ok(top !== null && top > exit.y + 0.14);
  const assets = await loadCharacterAssetsFromDisk();
  for (const hz of [22, 60]) {
    const rig = new CharacterRig(assets, new Scene());
    const player = createPlayerState(seat.x, seat.y, seat.z, vehicle.car.yaw);
    player.mode = { kind: 'driving', vehicleId: vehicle.id };
    const shoes = rig.root.getObjectByName('Footwear'), ankle = rig.root.getObjectByName('DEF-footL');
    assert.ok(shoes instanceof SkinnedMesh && ankle);
    const point = new Vector3(), plant = new Vector3();
    for (let i = -10; i < hz * (MOVE.exitSeconds + 0.2); i++) {
      if (i === 0) {
        player.mode = {
          kind: 'exiting-vehicle', vehicleId: vehicle.id, duration: MOVE.exitSeconds,
          progress: 0, exitX: exit.x, exitY: exit.y, exitZ: exit.z,
        };
      }
      if (i >= 0) stepVehicleTransition(1, player, [vehicle], world, 1 / hz, []);
      rig.update({
        dt: 1 / hz, player, vehicle, weapon: null, activeHeal: null, hammerActive: false, hammerSwing: 0,
        reloading: false, ads: false, openingChest: false, consuming: false, steerAngle: 0, ground,
      });
      if (i < hz * MOVE.exitSeconds * 0.5) continue;
      rig.root.updateMatrixWorld(true);
      for (let j = 0; j < shoes.geometry.getAttribute('position').count; j++) {
        shoes.getVertexPosition(j, point).applyMatrix4(shoes.matrixWorld);
        if (point.y > 0.21) continue;
        const y = ground(point.x, 0.55, point.z);
        assert.ok(y !== null && point.y >= y - 0.003, [hz, i, point.y, y].join(' '));
      }
      if (i < hz * MOVE.exitSeconds * 0.775) continue;
      ankle.getWorldPosition(point);
      if (!plant.lengthSq()) plant.copy(point);
      assert.ok(point.y > top + 0.08 && point.y < top + 0.103);
      assert.ok(plant.distanceTo(point) < 0.014, [hz, i, plant.distanceTo(point)].join(' '));
    }
  }
});

test('car exit and entry keep both feet tucked close to the hips without wide splits or frog knees', async () => {
  const assets = await loadCharacterAssetsFromDisk();
  const world = createWorld();
  const [vehicle] = spawnVehicles(world.map.vehicleSpawns, world);
  assert.ok(vehicle);
  vehicle.car.yaw = 0;
  vehicle.air.y = 0;
  const flat = { ...world, groundAt: () => 0, blockedAt: () => null, isDeepWater: () => false };
  const seat = driverSeatWorld(vehicle);
  const door = driverDoorWorld(vehicle, flat);
  const rig = new CharacterRig(assets, new Scene());
  const footL = rig.root.getObjectByName('DEF-footL');
  const footR = rig.root.getObjectByName('DEF-footR');
  const shinL = rig.root.getObjectByName('DEF-shinL');
  const hips = rig.root.getObjectByName('DEF-hips');
  assert.ok(footL && footR && shinL && hips);
  const a = new Vector3(), b = new Vector3(), h = new Vector3(), k = new Vector3();

  const player = createPlayerState(seat.x, 0, seat.z, 0);
  player.mode = { kind: 'exiting-vehicle', vehicleId: vehicle.id, progress: 0, duration: MOVE.exitSeconds, exitX: door.x, exitY: 0, exitZ: door.z };
  let maxExitSpan = 0;
  for (let i = 0; i < 75 && player.mode.kind === 'exiting-vehicle'; i++) {
    stepVehicleTransition(1, player, [vehicle], flat, 1 / 60, []);
    rig.update({ dt: 1 / 60, player, vehicle, weapon: null, activeHeal: null, hammerActive: false, hammerSwing: 0, reloading: false, ads: false, openingChest: false, consuming: false, steerAngle: 0, ground: () => 0 });
    rig.root.updateMatrixWorld(true);
    footL.getWorldPosition(a);
    footR.getWorldPosition(b);
    hips.getWorldPosition(h);
    shinL.getWorldPosition(k);
    maxExitSpan = Math.max(maxExitSpan, Math.hypot(a.x - b.x, a.z - b.z));
    assert.ok(k.y < h.y + 0.26, `exit knee too high ${k.y - h.y}`);
  }
  assert.ok(maxExitSpan < 0.72, `exit foot spread too wide ${maxExitSpan}`);

  vehicle.driverId = null;
  vehicle.doorHold = 1;
  const entrant = createPlayerState(door.x, 0, door.z, -Math.PI * 0.5);
  assert.ok(beginBoarding(1, entrant, vehicle, [vehicle], flat, 0));
  let maxEnterSpan = 0;
  for (let i = 0; i < 120 && entrant.mode.kind === 'entering-vehicle'; i++) {
    stepVehicleTransition(1, entrant, [vehicle], flat, 1 / 60, []);
    rig.update({ dt: 1 / 60, player: entrant, vehicle, weapon: null, activeHeal: null, hammerActive: false, hammerSwing: 0, reloading: false, ads: false, openingChest: false, consuming: false, steerAngle: 0, ground: () => 0 });
    rig.root.updateMatrixWorld(true);
    footL.getWorldPosition(a);
    footR.getWorldPosition(b);
    hips.getWorldPosition(h);
    shinL.getWorldPosition(k);
    maxEnterSpan = Math.max(maxEnterSpan, Math.hypot(a.x - b.x, a.z - b.z));
    assert.ok(k.y < h.y + 0.16, `entry knee too high ${k.y - h.y}`);
  }
  assert.ok(maxEnterSpan < 0.56, `entry foot spread too wide ${maxEnterSpan}`);
});

test('entering and exiting beside or half-on the Main Street curb keeps shoes above curb and hips upright', async () => {
  const assets = await loadCharacterAssetsFromDisk();
  const world = createWorld();
  const ground = groundProbeFor(world);
  const pt = new Vector3();
  for (const [carX, carRoll] of [[5.0, 0], [5.65, -0.09]] as const) {
    const [vehicle] = spawnVehicles(world.map.vehicleSpawns, world);
    assert.ok(vehicle);
    vehicle.car.x = carX;
    vehicle.car.z = 214;
    vehicle.car.yaw = 0;
    vehicle.air.y = world.groundAt(carX, 214);
    vehicle.air.roll = carRoll;
    vehicle.air.pitch = 0;

    const door = driverDoorWorld(vehicle, world);
    assert.ok(door.y > 0.14, `expected curb door height at x=${carX}, got ${door.y}`);
    const rig = new CharacterRig(assets, new Scene());
    const shoes = rig.root.getObjectByName('Footwear');
    const hips = rig.root.getObjectByName('DEF-hips');
    assert.ok(shoes instanceof SkinnedMesh && hips);

    const entrant = createPlayerState(door.x, door.y, door.z, -Math.PI * 0.5);
    assert.ok(beginBoarding(1, entrant, vehicle, [vehicle], world, 0));
    for (let i = 0; i < 120 && entrant.mode.kind === 'entering-vehicle'; i++) {
      stepVehicleTransition(1, entrant, [vehicle], world, 1 / 60, []);
      rig.update({
        dt: 1 / 60, player: entrant, vehicle, weapon: null, activeHeal: null, hammerActive: false, hammerSwing: 0,
        reloading: false, ads: false, openingChest: false, consuming: false, steerAngle: 0, ground,
      });
      rig.root.updateMatrixWorld(true);
      for (let j = 0; j < shoes.geometry.getAttribute('position').count; j++) {
        shoes.getVertexPosition(j, pt).applyMatrix4(shoes.matrixWorld);
        const gy = ground(pt.x, vehicle.air.y + 0.55, pt.z);
        assert.ok(gy !== null);
        assert.ok(pt.y >= gy - 0.005, `enter sink x=${carX} f=${i}: ${pt.y - gy}`);
      }
    }
    assert.equal(entrant.mode.kind, 'driving');

    const exitSpot = findSafeExitSpot(vehicle, world, MOVE.standHeight);
    assert.ok(exitSpot.y > 0.14, `expected curb exit height at x=${carX}, got ${exitSpot.y}`);
    entrant.mode = {
      kind: 'exiting-vehicle', vehicleId: vehicle.id, progress: 0, duration: MOVE.exitSeconds,
      exitX: exitSpot.x, exitY: exitSpot.y, exitZ: exitSpot.z,
    };
    for (let i = 0; i < 95; i++) {
      stepVehicleTransition(1, entrant, [vehicle], world, 1 / 60, []);
      rig.update({
        dt: 1 / 60, player: entrant, vehicle, weapon: null, activeHeal: null, hammerActive: false, hammerSwing: 0,
        reloading: false, ads: false, openingChest: false, consuming: false, steerAngle: 0, ground,
      });
      rig.root.updateMatrixWorld(true);
      for (let j = 0; j < shoes.geometry.getAttribute('position').count; j++) {
        shoes.getVertexPosition(j, pt).applyMatrix4(shoes.matrixWorld);
        const gy = ground(pt.x, vehicle.air.y + 0.55, pt.z);
        assert.ok(gy !== null);
        assert.ok(pt.y >= gy - 0.005, `exit sink x=${carX} f=${i}: ${pt.y - gy}`);
      }
    }
    assert.equal(entrant.mode.kind, 'on-foot');
    const endGround = ground(exitSpot.x, vehicle.air.y + 0.55, exitSpot.z);
    assert.ok(endGround !== null);
    assert.ok(hips.getWorldPosition(pt).y - endGround > 0.85, `hips squatted on curb: ${pt.y - endGround}`);
  }
});

test('car-local boarding playback keeps knees smooth, roof clear, and soles above curbs', async () => {
  const baseAssets = await loadCharacterAssetsFromDisk();
  const world = createWorld();
  const ground = groundProbeFor(world);
  const [vehicle] = spawnVehicles(world.map.vehicleSpawns, world);
  assert.ok(vehicle);
  vehicle.car.x = 5.0;
  vehicle.car.z = 214;
  vehicle.car.yaw = 0;
  vehicle.air.y = world.groundAt(5.0, 214);
  vehicle.air.roll = -0.05;
  vehicle.air.pitch = 0;

  const enterMode: Extract<ReturnType<typeof createPlayerState>['mode'], { kind: 'entering-vehicle' }> = {
    kind: 'entering-vehicle', vehicleId: vehicle.id, phase: 'board', progress: 0, duration: MOVE.boardSeconds,
    path: [], remaining: 0, held: 0, open: false, retreat: false, seat: { ...driverSeatWorld(vehicle), yaw: 0 },
    startYaw: -Math.PI * 0.5, doorX: 6.52, doorY: 0.16, doorZ: 213.43, side: 1, cross: 0,
  };
  assert.equal(canUseCarLocalBoarding(enterMode, vehicle, false, (n) => n === 'car_enter_driver'), true);
  assert.equal(canUseCarLocalBoarding(enterMode, vehicle, false, () => false), false);
  assert.equal(carLocalClipPhase(enterMode), 0);
  assert.equal(carLocalSeatedFit(enterMode), 0);
  enterMode.progress = 1;
  assert.equal(carLocalClipPhase(enterMode), 1);
  assert.equal(carLocalSeatedFit(enterMode), 1);

  const localPath = 'public/local/models/motion-local.bin';
  let assets = baseAssets;
  if (existsSync(localPath)) {
    const base = readMotionLibrary(Uint8Array.from(readFileSync('public/' + CHARACTER_SPEC.motionUrl)).buffer);
    const local = readMotionLibrary(Uint8Array.from(readFileSync(localPath)).buffer, false);
    const [character, animations, weapons] = await Promise.all([
      parseCharacterGlb(CHARACTER_SPEC.url), parseCharacterGlb(CHARACTER_SPEC.ual2Url), parseCharacterGlb(CHARACTER_SPEC.weaponsUrl),
    ]);
    assets = buildCharacterAssets({ character, animations, weapons, items: null, parachute: null, motions: mergeMotionLibraries(base, local) });
  } else {
    const syntheticClips = new Map(baseAssets.clips);
    const times = new Float32Array([0, 1]);
    const enterHip = new VectorKeyframeTrack('DEF-hips.position', times, new Float32Array([1.36, 0.91, -0.14, 0, 0.79, 0]));
    const exitHip = new VectorKeyframeTrack('DEF-hips.position', times, new Float32Array([0, 0.79, 0, 1.44, 0.92, -0.05]));
    const idQ = new QuaternionKeyframeTrack('DEF-hips.quaternion', times, new Float32Array([0, 0, 0, 1, 0, 0, 0, 1]));
    syntheticClips.set('car_enter_driver', new AnimationClip('car_enter_driver', 1, [enterHip, idQ]));
    syntheticClips.set('car_exit_driver', new AnimationClip('car_exit_driver', 1, [exitHip, idQ]));
    assets = { ...baseAssets, clips: syntheticClips };
  }

  const rig = new CharacterRig(assets, new Scene());
  const shoes = rig.root.getObjectByName('Footwear');
  const hair = rig.root.getObjectByName('Hair_short01');
  const kneeL = rig.root.getObjectByName('DEF-shinL');
  const kneeR = rig.root.getObjectByName('DEF-shinR');
  assert.ok(shoes instanceof SkinnedMesh && hair instanceof SkinnedMesh && kneeL && kneeR);
  const pt = new Vector3();

  const door = driverDoorWorld(vehicle, world);
  const player = createPlayerState(door.x, door.y, door.z, -Math.PI * 0.5);
  assert.ok(beginBoarding(1, player, vehicle, [vehicle], world, 0));
  for (let i = 0; i < 120 && player.mode.kind === 'entering-vehicle'; i++) {
    stepVehicleTransition(1, player, [vehicle], world, 1 / 60, []);
    rig.update({
      dt: 1 / 60, player, vehicle, weapon: null, activeHeal: null, hammerActive: false, hammerSwing: 0,
      reloading: false, ads: false, openingChest: false, consuming: false, steerAngle: 0, ground,
    });
    rig.root.updateMatrixWorld(true);
    for (let j = 0; j < shoes.geometry.getAttribute('position').count; j++) {
      shoes.getVertexPosition(j, pt).applyMatrix4(shoes.matrixWorld);
      const gy = ground(pt.x, vehicle.air.y + 0.55, pt.z);
      assert.ok(gy !== null);
      assert.ok(pt.y >= gy - 0.005, `car-local enter sink f=${i}: ${pt.y - gy}`);
    }
  }
  assert.equal(player.mode.kind, 'driving');
  for (let i = 0; i < 6; i++) {
    rig.update({
      dt: 1 / 60, player, vehicle, weapon: null, activeHeal: null, hammerActive: false, hammerSwing: 0,
      reloading: false, ads: false, openingChest: false, consuming: false, steerAngle: 0, ground,
    });
  }
  const prevKL = kneeL.getWorldPosition(new Vector3());
  const prevKR = kneeR.getWorldPosition(new Vector3());
  const exitSpot = findSafeExitSpot(vehicle, world, MOVE.standHeight);
  player.mode = {
    kind: 'exiting-vehicle', vehicleId: vehicle.id, progress: 0, duration: MOVE.exitSeconds,
    exitX: exitSpot.x, exitY: exitSpot.y, exitZ: exitSpot.z,
  };
  for (let i = 0; i < 90; i++) {
    stepVehicleTransition(1, player, [vehicle], world, 1 / 60, []);
    rig.update({
      dt: 1 / 60, player, vehicle, weapon: null, activeHeal: null, hammerActive: false, hammerSwing: 0,
      reloading: false, ads: false, openingChest: false, consuming: false, steerAngle: 0, ground,
    });
    rig.root.updateMatrixWorld(true);
    if (i === 0 && existsSync(localPath)) {
      const jump = Math.max(kneeL.getWorldPosition(pt).distanceTo(prevKL), kneeR.getWorldPosition(new Vector3()).distanceTo(prevKR));
      assert.ok(jump < 0.06, `drive->exit knee jump too large: ${jump}`);
    }
    for (let j = 0; j < shoes.geometry.getAttribute('position').count; j++) {
      shoes.getVertexPosition(j, pt).applyMatrix4(shoes.matrixWorld);
      const gy = ground(pt.x, vehicle.air.y + 0.55, pt.z);
      assert.ok(gy !== null);
      assert.ok(pt.y >= gy - 0.005, `car-local exit sink f=${i}: ${pt.y - gy}`);
    }
  }
  assert.equal(player.mode.kind, 'on-foot');
});

test('driving rig locks driver hips inside the cabin even when player pose lags laterally outside during sharp turns', async () => {
  const rig = new CharacterRig(await loadCharacterAssetsFromDisk(), new Scene());
  const world = createWorld();
  const [vehicle] = spawnVehicles(world.map.vehicleSpawns, world);
  assert.ok(vehicle);
  vehicle.car.yaw = 0.85;
  vehicle.air.roll = 0.08;
  vehicle.air.pitch = -0.04;
  const seat = driverSeatWorld(vehicle);
  const player = createPlayerState(seat.x + 1.4, seat.y, seat.z - 0.6, vehicle.car.yaw - 0.7);
  player.mode = { kind: 'driving', vehicleId: vehicle.id };
  rig.update({
    dt: 1 / 20, player, vehicle, weapon: null, hammerActive: false, hammerSwing: 0,
    activeHeal: null, reloading: false, ads: false, openingChest: false, consuming: false, steerAngle: 0.4, ground: null,
  });
  rig.root.updateMatrixWorld(true);
  const hips = rig.root.getObjectByName('DEF-hips');
  assert.ok(hips);
  const local = hips.getWorldPosition(new Vector3()).sub(new Vector3(vehicle.car.x, vehicle.air.y, vehicle.car.z));
  local.applyAxisAngle(new Vector3(0, 1, 0), -vehicle.car.yaw);
  assert.ok(Math.abs(local.x - 0.42) < 0.05, `driver hips drifted laterally outside cabin: local.x=${local.x.toFixed(3)}`);
});
