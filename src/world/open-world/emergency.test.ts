import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createCharacterSurface } from '../../character/character-surface.ts';
import { createCoastlineSim } from '../../../sim/game.ts';
import type { CharacterRigPool } from '../../character/character-view.ts';
import { emergencyView, interpolateStreetPose } from './emergency.ts';
import type { FleetCar } from './fleet-view.ts';

test('CharacterSurface.resync preserves cop uniform dark navy and black materials across updates', () => {
  const group = new THREE.Group();
  const makePart = (name: string, matName: string) => {
    const mesh = new THREE.SkinnedMesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ name: matName, color: 0xffffff }));
    mesh.name = name;
    group.add(mesh);
    return mesh;
  };
  const shirt = makePart('Shirt', 'Shirting');
  const trousers = makePart('Trousers', 'Denim');
  const boots = makePart('Footwear', 'Leather');
  const surface = createCharacterSurface(group);

  (shirt.material as THREE.MeshStandardMaterial).color.setHex(0x132637);
  (trousers.material as THREE.MeshStandardMaterial).color.setHex(0x0c1624);
  (boots.material as THREE.MeshStandardMaterial).color.setHex(0x100e0e);
  surface.resync();
  surface.update(0, 1 / 60, true);
  surface.update(0.3, 0.5, false);
  surface.update(0, 1.0, true);

  assert.equal((shirt.material as THREE.MeshStandardMaterial).color.getHex(), 0x132637);
  assert.equal((trousers.material as THREE.MeshStandardMaterial).color.getHex(), 0x0c1624);
  assert.equal((boots.material as THREE.MeshStandardMaterial).color.getHex(), 0x100e0e);
});

test('interpolateStreetPose blends position, pitch, roll, and shortest-arc yaw smoothly across alpha', () => {
  const prev = { x: 10, y: 0.2, z: -20, yaw: Math.PI - 0.1, pitch: -0.04, roll: 0.08 };
  const curr = { x: 14, y: 0.4, z: -12, yaw: -Math.PI + 0.1, pitch: 0.04, roll: -0.08 };
  const mid = interpolateStreetPose(prev, curr, 0.5);
  assert.ok(Math.abs(mid.x - 12) < 1e-6);
  assert.ok(Math.abs(mid.y - 0.3) < 1e-6);
  assert.ok(Math.abs(mid.z - -16) < 1e-6);
  assert.ok(Math.abs(Math.abs(mid.yaw) - Math.PI) < 1e-6);
  assert.ok(Math.abs(mid.pitch) < 1e-6);
  assert.ok(Math.abs(mid.roll) < 1e-6);
  const start = interpolateStreetPose(prev, curr, -0.5);
  assert.equal(start.x, prev.x);
  const end = interpolateStreetPose(prev, curr, 1.5);
  assert.equal(end.x, curr.x);
});

test('a cruiser sent home is drawn at home at once instead of streaking across the map for a frame', () => {
  const wreck = { x: 2, y: 0, z: 175, yaw: 0, pitch: 0, roll: 0 };
  const home = { x: 640, y: 3, z: -90, yaw: 1, pitch: 0, roll: 0 };
  assert.deepEqual(interpolateStreetPose(wreck, home, 0.5), home);
});

test('emergencyView skips promotedVehicleId and propagates explicit wheel steer to FleetCar', () => {
  const sim = createCoastlineSim({ seed: 1, initialMode: 'freeroam' });
  sim.street.refresh(true);
  const dummyRoot = new THREE.Group();
  const pool: CharacterRigPool = {
    getOrCreate() {
      return {
        root: dummyRoot,
        refreshAppearance() {},
        update() {},
        dispose() {},
      } as unknown as ReturnType<CharacterRigPool['getOrCreate']>;
    },
  } as unknown as CharacterRigPool;
  const view = emergencyView(new THREE.Scene(), pool);
  const cruiser = sim.street.fleet.find((v) => v.kind === 'cruiser');
  assert.ok(cruiser);
  cruiser.driverId = 1;
  cruiser.car.wheelAngle = 0.34;
  cruiser.car.boosting = true;
  const active = new Set<number>();
  const traffic: FleetCar[] = [];
  const police: FleetCar[] = [];
  const ground = () => 0;

  view.render(sim, active, traffic, police, ground, 1 / 60, 1, 1);
  const unpromoted = police.find((c) => Math.abs(c.x - cruiser.car.x) < 1e-4 && Math.abs(c.z - cruiser.car.z) < 1e-4);
  assert.ok(unpromoted);
  assert.equal(unpromoted.steer, 0.34);
  assert.equal(unpromoted.boosting, true);

  police.length = 0;
  traffic.length = 0;
  view.render(sim, active, traffic, police, ground, 1 / 60, 1, 1, undefined, cruiser.id);
  const afterPromote = police.find((c) => Math.abs(c.x - cruiser.car.x) < 1e-4 && Math.abs(c.z - cruiser.car.z) < 1e-4);
  assert.equal(afterPromote, undefined);

  const driver = { x: cruiser.car.x, z: cruiser.car.z + 5, yaw: 0 };
  const hero = { ...driver, id: -1, z: driver.z + 12, yaw: 0.49, y: 0, pitch: 0, roll: 0 };
  police.length = 0;
  view.render(sim, active, traffic, police, ground, 1 / 60, 1, 0.5, hero, undefined, undefined, undefined, driver);
  const aligned = police.find((c) => Math.abs(c.x - driver.x) < 1e-4 && Math.abs(c.z - cruiser.car.z) < 1e-4);
  assert.ok(aligned);
  assert.equal(aligned.steer, 0.34);
  assert.equal(aligned.yaw, cruiser.car.yaw);
  assert.equal(cruiser.car.z, driver.z - 5);
});
