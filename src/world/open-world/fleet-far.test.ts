import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import { createChassis } from '../../../sim/chassis.ts';
import { FLEET_FAR, FleetTiers, farModelOf, farPieces, lensZoom, type TieredCar } from './fleet-far.ts';

const car = (z: number, extra: Partial<TieredCar> = {}): TieredCar => ({ x: 0, y: 0, z, ...extra });
const eyeAt = (z: number, lens: number = FLEET_FAR.lens): THREE.PerspectiveCamera => {
  const camera = new THREE.PerspectiveCamera(lens, 16 / 9, 0.1, 1000);
  camera.position.z = z;
  camera.updateMatrixWorld();
  return camera;
};
const split = (tiers: FleetTiers, cars: readonly TieredCar[], camera: THREE.Camera) => {
  const slots = Uint32Array.from(cars.keys()), near = tiers.nearFirst(cars, slots, cars.length, camera);
  return { near: [...slots.slice(0, near)], far: [...slots.slice(near)] };
};

test('every car with a light model has both files', () => {
  for (const [full, far] of Object.entries(FLEET_FAR.models)) {
    assert.equal(farModelOf(full), far);
    for (const url of [full, far]) assert.ok(existsSync(`public/${url}`), url);
  }
  assert.equal(farModelOf('models/traffic/ambulance.glb'), null);
});

test('near cars come first and each group keeps its order', () => {
  const cars = [car(90), car(10), car(60), car(30), car(120), car(20)];
  assert.deepEqual(split(new FleetTiers(cars.length), cars, eyeAt(0)), { near: [1, 3, 5], far: [0, 2, 4] });
});

test('only the shown slots are sorted', () => {
  const cars = [car(90), car(10), car(60), car(30)], slots = Uint32Array.from([0, 1, 2, 3]);
  assert.equal(new FleetTiers(cars.length).nearFirst(cars, slots, 2, eyeAt(0)), 1);
  assert.deepEqual([...slots], [1, 0, 2, 3]);
});

test('a parked car changes its model when only the camera moves', () => {
  const tiers = new FleetTiers(1), cars = [car(0)];
  assert.deepEqual(split(tiers, cars, eyeAt(-20)).near, [0]);
  assert.deepEqual(split(tiers, cars, eyeAt(-FLEET_FAR.beyond - 1)).far, [0]);
  assert.deepEqual(split(tiers, cars, eyeAt(-FLEET_FAR.within + 1)).near, [0]);
});

test('a car between the two distances keeps the model it has', () => {
  const tiers = new FleetTiers(2), key = {}, between = (FLEET_FAR.within + FLEET_FAR.beyond) / 2;
  const at = (z: number): readonly TieredCar[] => [car(5), car(z, { exhaust: { key } })];
  for (const z of [between, between + 1, between - 1]) assert.deepEqual(split(tiers, at(z), eyeAt(0)).far, []);
  assert.deepEqual(split(tiers, at(FLEET_FAR.beyond + 1), eyeAt(0)).far, [1]);
  for (const z of [between, between - 1, between + 1]) assert.deepEqual(split(tiers, at(z), eyeAt(0)).far, [1]);
  assert.deepEqual(split(tiers, [car(between, { exhaust: { key } }), car(5)], eyeAt(0)).far, [0]);
  assert.deepEqual(split(tiers, at(FLEET_FAR.within - 1), eyeAt(0)).far, []);
});

test('a parked car without a key keeps its model when the list shifts', () => {
  const tiers = new FleetTiers(2), between = (FLEET_FAR.within + FLEET_FAR.beyond) / 2, ahead = car(between + 18), behind = car(18 - between);
  assert.deepEqual(split(tiers, [ahead, behind], eyeAt(0)), { near: [1], far: [0] });
  assert.deepEqual(split(tiers, [behind, ahead], eyeAt(18)), { near: [0], far: [1] });
});

test('damaged cars and open doors keep the full model at any distance', () => {
  const [crushed, shattered, sound] = [createChassis('sedan'), createChassis('sedan'), createChassis('sedan')];
  crushed.crush.nose = 0.3;
  shattered.glass = true;
  const cars = [car(200, { structure: crushed }), car(200, { structure: shattered }), car(200, { driverDoor: 0.4 }), car(200, { passengerDoor: -0.4 }), car(200, { structure: sound })];
  assert.deepEqual(split(new FleetTiers(cars.length), cars, eyeAt(0)), { near: [0, 1, 2, 3], far: [4] });
});

test('a scope brings the full model back as far as it magnifies', () => {
  assert.ok(Math.abs(lensZoom(eyeAt(0)) - 1) < 1e-9);
  const zoomed = eyeAt(0, 16), reach = FLEET_FAR.beyond * lensZoom(zoomed);
  assert.ok(reach > FLEET_FAR.beyond * 4);
  assert.deepEqual(split(new FleetTiers(2), [car(reach - 1), car(reach + 1)], zoomed), { near: [0], far: [1] });
  assert.deepEqual(split(new FleetTiers(1), [car(reach - 1)], eyeAt(0)).far, [0]);
});

test('light parts take the materials of the full model, one piece for each', () => {
  const named = (name: string) => Object.assign(new THREE.MeshStandardMaterial(), { name });
  const paint = named('Paint'), tyre = named('Tyre'), scene = new THREE.Group();
  for (const [name, x] of [['Paint', -2], ['Paint', 2], ['Tyre', 0], ['Badge', 0]] as const) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), named(name));
    mesh.geometry.setAttribute('uv1', mesh.geometry.getAttribute('uv').clone());
    mesh.position.x = x;
    scene.add(mesh);
  }
  const pieces = farPieces(scene, new Map([['Paint', paint], ['Tyre', tyre]]));
  assert.deepEqual([...pieces.keys()], [paint, tyre]);
  const shell = pieces.get(paint);
  shell?.computeBoundingBox();
  assert.deepEqual([shell?.boundingBox?.min.x, shell?.boundingBox?.max.x], [-2.5, 2.5]);
  assert.deepEqual(Object.keys(shell?.attributes ?? {}).sort(), ['normal', 'position', 'uv']);
});

test('a light model whose parts do not merge is left out whole', (t) => {
  t.mock.method(console, 'error', () => undefined);
  const warned = t.mock.method(console, 'warn', () => undefined);
  const paint = Object.assign(new THREE.MeshStandardMaterial(), { name: 'Paint' }), tyre = Object.assign(new THREE.MeshStandardMaterial(), { name: 'Tyre' });
  const box = new THREE.BoxGeometry(1, 1, 1), scene = new THREE.Group();
  scene.add(new THREE.Mesh(box, tyre), new THREE.Mesh(box, paint), new THREE.Mesh(box.toNonIndexed(), paint));
  assert.equal(farPieces(scene, new Map([['Paint', paint], ['Tyre', tyre]])).size, 0);
  assert.equal(warned.mock.callCount(), 1);
});
