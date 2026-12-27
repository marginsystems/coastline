import assert from 'node:assert/strict';
import { test } from 'node:test';
import { wrapAngle } from '../../../sim/math.ts';
import { buildCitizenWorld, type CitizenPhaseKind } from '../../../sim/world/citizens.ts';
import { insideHome } from '../../../sim/world/households.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld, pushOutOfBlocks } from '../../../sim/world/world.ts';
import { createCitizenDogs, DOG_WALK, dogOf } from './citizen-dogs.ts';
import { DOG_BREEDS } from './dog-mesh.ts';

const world = buildWorld(MALIBU), { citizens } = buildCitizenWorld(world), DT = 1 / 60;
const keeper = citizens.find((profile) => dogOf(profile) === 'lab');
assert.ok(keeper);

const open = (() => {
  for (let x = -500; x < 500; x += 9) {
    for (let z = -300; z < 300; z += 9) {
      let free = true;
      for (let a = -5; a <= 5 && free; a++) for (let b = -5; b <= 25 && free; b++) free = pushOutOfBlocks(world, x + a, z + b, 0.5, 0, 1) === null;
      if (free) return { x, z };
    }
  }
  throw new Error('No open ground');
})();

function outing() {
  const dogs = createCitizenDogs(citizens), id = keeper?.id ?? 0;
  const owner = { id, phase: 'at-leisure' as CitizenPhaseKind, x: open.x, z: open.z, yaw: 0, inVehicle: false };
  let time = 0;
  const walk = (seconds: number, speed: number, turn = 0, each?: () => void) => {
    for (let i = 0; i < seconds / DT; i++) {
      owner.yaw += turn * DT;
      owner.x += Math.sin(owner.yaw) * speed * DT;
      owner.z += Math.cos(owner.yaw) * speed * DT;
      dogs.step([owner], time += DT, DT, { world, vehicles: [], obstacles: [], heightAt: () => 0.16 });
      each?.();
    }
  };
  const dog = () => {
    const found = dogs.of(id);
    assert.ok(found);
    return found;
  };
  return { dogs, owner, walk, dog };
}

test('about a third of the citizens keep a dog, in every breed, and always the same one', () => {
  const kept = citizens.map(dogOf);
  const share = kept.filter(Boolean).length / kept.length;
  assert.ok(share > 0.24 && share < 0.36, String(share));
  for (const breed of DOG_BREEDS) assert.ok(kept.filter((mine) => mine === breed).length > 25, breed);
  assert.deepEqual(citizens.map(dogOf), kept);
});

test('a dog keeps to the left of its walking owner at the same pace, without snapping its heading', () => {
  const { walk, dog, owner } = outing();
  walk(3, 1.5);
  let yaw = dog().yaw, fastest = 0;
  walk(6, 1.5, 0.5, () => {
    const now = dog();
    fastest = Math.max(fastest, Math.abs(wrapAngle(now.yaw - yaw)) / DT);
    yaw = now.yaw;
    const x = now.x - owner.x, z = now.z - owner.z;
    assert.ok(Math.hypot(x, z) <= DOG_WALK.leash + 1e-6);
    assert.ok(x * Math.cos(owner.yaw) - z * Math.sin(owner.yaw) > 0.1);
    assert.ok(Math.abs(now.speed - 1.5) < 0.7, String(now.speed));
  });
  assert.ok(fastest <= DOG_WALK.turnRate + 1e-6, String(fastest));
  assert.ok(dog().stride > 8);
});

test('a dog sits when its owner stops and stands before it walks on', () => {
  const { walk, dog } = outing();
  walk(3, 1.5);
  assert.equal(dog().sit, 0);
  walk(7, 0);
  assert.ok(dog().sit > 0.95 && dog().speed < 0.05);
  walk(1.4, 1.5);
  assert.ok(dog().sit < 0.05 && dog().speed > 0.8, `${dog().sit} ${dog().speed}`);
});

test('a dog keeps up with an owner who runs', () => {
  const { walk, dog, owner } = outing();
  walk(4, 3.8);
  assert.ok(Math.hypot(dog().x - owner.x, dog().z - owner.z) < DOG_WALK.leash);
  assert.ok(dog().speed > 3.2);
});

test('dogs stay home for work, drives and people without one, and leave with their owner', () => {
  const { dogs, owner, walk } = outing();
  owner.phase = 'walking-to-work';
  walk(0.1, 1);
  assert.equal(dogs.of(owner.id), null);
  owner.phase = 'at-leisure';
  walk(0.1, 1);
  assert.ok(dogs.of(owner.id));
  owner.inVehicle = true;
  walk(0.1, 1);
  assert.equal(dogs.of(owner.id), null);
  const alone = citizens.findIndex((profile) => dogOf(profile) === null);
  dogs.step([{ ...owner, id: alone, inVehicle: false }], 0, DT, { world, vehicles: [], obstacles: [], heightAt: () => 0 });
  assert.equal(dogs.of(alone), null);
});

test('a dog steps out of the way of a car and of its owner', () => {
  const { walk, dog, owner, dogs } = outing();
  walk(2, 0);
  const box = { x: dog().x, z: dog().z, yaw: 0, halfWidth: 0.9, halfLength: 2.2, speed: 0, vx: 0, vz: 0 };
  dogs.step([owner], 3, DT, { world, vehicles: [box], obstacles: [], heightAt: () => 0 });
  assert.ok(Math.abs(dog().x - box.x) >= box.halfWidth || Math.abs(dog().z - box.z) >= box.halfLength);
});

test('a family pet sits on its own floor clear of furniture and leaves with the same owner', () => {
  const person = citizens.find((profile) => profile.familyRole && dogOf(profile));
  assert.ok(person);
  const lot = world.houseLots[person.homeLotIndex];
  assert.ok(lot);
  const owner = { id: person.id, x: person.homeInsideX, z: person.homeInsideZ, yaw: 0, phase: 'at-home' as const, inVehicle: false };
  const dogs = createCitizenDogs(citizens), ground = { world, vehicles: [], obstacles: [], heightAt: () => 0 };
  for (let frame = 0; frame < 180; frame++) dogs.step([owner], frame * DT, DT, ground);
  const pet = dogs.of(owner.id);
  assert.ok(pet?.home && pet.sit > 0.9);
  assert.ok(insideHome(lot, pet.x, pet.z, DOG_WALK.homeMargin));
  assert.equal(pet.y, person.homeFloorY);
  assert.equal(pushOutOfBlocks(world, pet.x, pet.z, DOG_WALK.radius, pet.y + DOG_WALK.floorLift, DOG_WALK.height), null);
  dogs.step([{ ...owner, ...open, phase: 'walking-to-leisure' }], 3, DT, ground);
  assert.equal(dogs.of(owner.id)?.home, false);
  assert.equal(dogs.of(owner.id)?.breed, pet.breed);
});

test('two dogs notice each other, answer in turn, strain against their leads and settle', () => {
  const [a, b] = citizens.filter(dogOf);
  assert.ok(a && b);
  const owners = [a, b].map(({ id }, i) => ({
    id, phase: 'at-leisure' as const, x: open.x + (i ? 2.5 : -2.5), z: open.z, yaw: i ? -Math.PI / 2 : Math.PI / 2, inVehicle: false,
  }));
  const dogs = createCitizenDogs(citizens), ground = { world, vehicles: [], obstacles: [], heightAt: () => 0 };
  const alerts: number[] = [];
  const vehicle = { ...open, yaw: 0, halfWidth: 0.9, halfLength: 2.2, speed: 0, vx: 0, vz: 0 };
  for (let frame = 0; frame < 60; frame++) {
    dogs.step(owners, frame * DT, DT, { ...ground, vehicles: [vehicle] });
    for (const owner of owners) assert.equal(dogs.of(owner.id)?.tension, 0);
  }
  for (let frame = 0; frame < 360; frame++) {
    dogs.step(owners, 1 + frame * DT, DT, ground);
    for (const owner of owners) {
      const pet = dogs.of(owner.id);
      assert.ok(pet);
      assert.ok(Math.hypot(pet.x - owner.x, pet.z - owner.z) <= DOG_WALK.leash + 1e-6);
      if (pet.alert && !alerts.includes(pet.owner)) alerts.push(pet.owner);
      if (frame === 90) assert.ok((pet.tension ?? 0) > 0.95);
      if (frame > 300) assert.ok(!pet.alert && (pet.tension ?? 0) < 0.01 && !pet.bark);
    }
  }
  assert.deepEqual(alerts, [a.id, b.id]);
});
