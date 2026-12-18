import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { AnimationClip, QuaternionKeyframeTrack, Scene, Vector3, VectorKeyframeTrack } from 'three';
import { beginBoarding, stepVehicleTransition } from '../../sim/boarding.ts';
import { createPlayerState, type PlayerMode } from '../../sim/player.ts';
import { doorWorld, spawnVehicles } from '../../sim/vehicles.ts';
import { createWorld } from '../../sim/world.ts';
import { loadCharacterAssetsFromDisk, parseCharacterGlb } from '../../test/character-rig.ts';
import { buildCharacterAssets, CHARACTER_SPEC } from './character-assets.ts';
import { carLocalClipName, carLocalSeatSide } from './car-local-boarding.ts';
import { CharacterRig } from './character-view.ts';
import { groundProbeFor } from './ground-probe.ts';
import { mergeMotionLibraries, readMotionLibrary } from './motion-library.ts';

function boarding(side: 1 | -1, progress: number, cross = 0): PlayerMode {
  return {
    kind: 'entering-vehicle', vehicleId: 3, phase: 'board', progress, duration: 1, path: [], remaining: 0, held: 0,
    open: false, retreat: false, seat: { x: 0, y: 0, z: 0, yaw: 0 }, startYaw: 0, doorX: 0, doorY: 0, doorZ: 0, side, cross,
  };
}

test('the entry clip follows the door the player boards through, not the seat they end in', () => {
  assert.equal(carLocalClipName(boarding(1, 0.5), false), 'car_enter_driver');
  assert.equal(carLocalClipName(boarding(-1, 0.5), false), 'car_enter_passenger');
  assert.equal(carLocalClipName(boarding(-1, 0.5), true), 'car_enter_passenger');
  const exit: PlayerMode = { kind: 'exiting-vehicle', vehicleId: 3, progress: 0.2, duration: 1, exitX: 0, exitY: 0, exitZ: 0 };
  assert.equal(carLocalClipName(exit, false), 'car_exit_driver');
  assert.equal(carLocalClipName(exit, true), 'car_exit_passenger');
});

test('a passenger-door driver holds the passenger seat through the clip, then slides across to the driver seat', () => {
  for (let i = 0; i <= 10; i++) assert.equal(carLocalSeatSide(boarding(-1, i / 10), false), -1);
  let previous = -1;
  let biggestStep = 0;
  for (let i = 1; i <= 600; i++) {
    const now = carLocalSeatSide(boarding(-1, 1, i / 600), false);
    assert.ok(now >= previous - 1e-9);
    biggestStep = Math.max(biggestStep, now - previous);
    previous = now;
  }
  assert.equal(previous, 1);
  assert.ok(biggestStep < 0.01);
  for (let i = 0; i <= 10; i++) {
    assert.equal(carLocalSeatSide(boarding(1, i / 10), false), 1);
    assert.equal(carLocalSeatSide(boarding(-1, i / 10, i / 10), true), -1);
  }
});

test('passenger-door entry plays the mirrored clip and carries the hips to the driver seat without a frame jump', async () => {
  const baseAssets = await loadCharacterAssetsFromDisk();
  const localPath = 'public/local/models/motion-local.bin';
  let assets = baseAssets;
  const realClips = existsSync(localPath);
  if (realClips) {
    const base = readMotionLibrary(Uint8Array.from(readFileSync('public/' + CHARACTER_SPEC.motionUrl)).buffer);
    const local = readMotionLibrary(Uint8Array.from(readFileSync(localPath)).buffer, false);
    const [character, animations, weapons] = await Promise.all([
      parseCharacterGlb(CHARACTER_SPEC.url), parseCharacterGlb(CHARACTER_SPEC.ual2Url), parseCharacterGlb(CHARACTER_SPEC.weaponsUrl),
    ]);
    assets = buildCharacterAssets({ character, animations, weapons, items: null, parachute: null, motions: mergeMotionLibraries(base, local) });
  } else {
    const clips = new Map(baseAssets.clips);
    const times = new Float32Array([0, 1]);
    const hip = new VectorKeyframeTrack('DEF-hips.position', times, new Float32Array([-1.36, 0.91, -0.14, 0, 0.79, 0]));
    const still = new QuaternionKeyframeTrack('DEF-hips.quaternion', times, new Float32Array([0, 0, 0, 1, 0, 0, 0, 1]));
    clips.set('car_enter_passenger', new AnimationClip('car_enter_passenger', 1, [hip, still]));
    assets = { ...baseAssets, clips };
  }
  const world = createWorld();
  const ground = groundProbeFor(world);
  const [vehicle] = spawnVehicles(world.map.vehicleSpawns, world);
  assert.ok(vehicle);
  vehicle.car.x = 5.0;
  vehicle.car.z = 214;
  vehicle.car.yaw = 0;
  vehicle.air.y = world.groundAt(5.0, 214);
  vehicle.air.roll = 0;
  vehicle.air.pitch = 0;
  const rig = new CharacterRig(assets, new Scene());
  const hips = rig.root.getObjectByName('DEF-hips');
  assert.ok(hips);
  const door = doorWorld(vehicle, world, -1);
  const player = createPlayerState(door.x, door.y, door.z, Math.PI * 0.5);
  assert.ok(beginBoarding(1, player, vehicle, [vehicle], world, 0));
  const mode = (): PlayerMode => player.mode;
  const first = mode();
  assert.ok(first.kind === 'entering-vehicle' && first.side === -1);
  const step = () => rig.update({
    dt: 1 / 60, player, vehicle, weapon: null, activeHeal: null, hammerActive: false, hammerSwing: 0,
    reloading: false, ads: false, openingChest: false, consuming: false, steerAngle: 0, ground,
  });
  const prev = new Vector3();
  const now = new Vector3();
  let biggest = 0;
  let worstFrame = -1;
  let seated = false;
  for (let i = 0; i < 200; i++) {
    stepVehicleTransition(1, player, [vehicle], world, 1 / 60, []);
    step();
    rig.root.updateMatrixWorld(true);
    hips.getWorldPosition(now);
    const current = mode();
    if (current.kind === 'entering-vehicle' && current.progress >= 1) seated = true;
    if (seated && i > 0) {
      const jump = now.distanceTo(prev);
      if (jump > biggest) {
        biggest = jump;
        worstFrame = i;
      }
    }
    prev.copy(now);
    if (current.kind === 'driving' && i > 6 && seated) {
      let settle = 0;
      while (settle++ < 6) {
        step();
        rig.root.updateMatrixWorld(true);
        hips.getWorldPosition(now);
        biggest = Math.max(biggest, now.distanceTo(prev));
        prev.copy(now);
      }
      break;
    }
  }
  assert.equal(mode().kind, 'driving');
  if (realClips) assert.ok(biggest < 0.04, `hips jumped ${biggest.toFixed(3)} m at frame ${worstFrame} while crossing seats`);
  const local = now.clone().sub(new Vector3(vehicle.car.x, vehicle.air.y, vehicle.car.z));
  assert.ok(Math.abs(local.x - 0.42) < 0.08, `hips should end over the driver seat, local x=${local.x.toFixed(3)}`);
});
