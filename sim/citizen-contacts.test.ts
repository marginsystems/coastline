import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  appendCitizenVehiclePoses,
  CITIZEN_CONTACT,
  computeCitizenCrashDamage,
  resolveCitizenVehicleContacts,
  resolveStreetContacts,
  type CitizenVehicleCollider,
  type CitizenVehicleImpact,
} from './citizen-contacts.ts';
import type { VehiclePose } from './physics.ts';
import { spawnVehicles } from './vehicles.ts';
import { createWorld } from './world.ts';
import { obbOverlap, VEHICLES } from './world/vehicle-contact.ts';

test('resolveCitizenVehicleContacts separates overlapping player car out of NPC sedan, exchanges momentum, and reports impact', () => {
  const world = createWorld();
  const [hero] = spawnVehicles([{ kind: 'coupe', x: 0, z: 0, yaw: 0, paint: 'silver' }], world);
  assert.ok(hero);
  hero.car.x = 0;
  hero.car.z = 10;
  hero.car.yaw = 0;
  hero.car.vx = 0;
  hero.car.vz = 15;
  hero.car.speed = 15;
  hero.car.forwardSpeed = 15;
  hero.air.y = 0;

  const npc: CitizenVehicleCollider = {
    id: 7,
    x: 0,
    z: 14,
    yaw: 0,
    vx: 0,
    vz: 0,
    speed: 0,
    wrecked: false,
  };
  const impacts: CitizenVehicleImpact[] = [];
  resolveCitizenVehicleContacts([hero], [npc], (imp) => impacts.push(imp));

  const specHero = VEHICLES[hero.kind];
  const specSedan = VEHICLES.sedan;
  const remaining = obbOverlap(
    hero.car.x, hero.car.z, hero.car.yaw, specHero.halfWidth, specHero.halfLength,
    npc.x, npc.z, npc.yaw, specSedan.halfWidth, specSedan.halfLength,
  );
  assert.equal(remaining, null, 'player vehicle must be completely pushed out of the NPC sedan OBB');
  assert.ok(hero.car.vz < 10, `expected player car to lose momentum on impact, got vz=${hero.car.vz.toFixed(2)}`);
  assert.ok(npc.vz > 5, `expected NPC sedan to gain forward momentum, got vz=${npc.vz.toFixed(2)}`);
  assert.ok(hero.car.impact > 3, `expected chassis strike impact, got ${hero.car.impact.toFixed(2)}`);
  assert.equal(impacts.length, 1);
  assert.equal(impacts[0]?.citizenId, 7);
  assert.ok((impacts[0]?.closingSpeed ?? 0) >= 14.5);
});

test('resolveCitizenVehicleContacts exchanges two-way momentum and off-center spin with movable NPC sedans', () => {
  const world = createWorld();
  const [hero] = spawnVehicles([{ kind: 'coupe', x: 0, z: 0, yaw: 0, paint: 'silver' }], world);
  assert.ok(hero);
  hero.car.x = 0.6;
  hero.car.z = 10;
  hero.car.yaw = 0;
  hero.car.vx = 0;
  hero.car.vz = 16;
  hero.car.speed = 16;
  hero.car.forwardSpeed = 16;
  hero.air.y = 0;

  const npc: CitizenVehicleCollider = {
    id: 12,
    x: 0,
    z: 14.1,
    yaw: 0,
    vx: 0,
    vz: 0,
    speed: 0,
    wrecked: false,
    movable: true,
  };
  const impacts: CitizenVehicleImpact[] = [];
  resolveCitizenVehicleContacts([hero], [npc], (imp) => impacts.push(imp));
  const specHero = VEHICLES[hero.kind];
  const specSedan = VEHICLES.sedan;
  const remaining = obbOverlap(
    hero.car.x, hero.car.z, hero.car.yaw, specHero.halfWidth, specHero.halfLength,
    npc.x, npc.z, npc.yaw, specSedan.halfWidth, specSedan.halfLength,
  );
  assert.equal(remaining, null);
  assert.equal(impacts.length, 1);
  const imp = impacts[0];
  assert.ok(imp && imp.npcDvz > 5, `expected movable NPC to get knocked forward, got npcDvz=${imp?.npcDvz}`);
  assert.ok(Math.abs(imp.npcDyawRate) > 0.2, `expected off-center spin torque, got ${imp.npcDyawRate}`);
  assert.ok(hero.car.vz < 12, `expected player car to lose momentum on crash, got vz=${hero.car.vz}`);
});

test('computeCitizenCrashDamage returns zero for mild traffic bumps and capped damage for severe crashes', () => {
  assert.equal(computeCitizenCrashDamage(2), 0);
  assert.equal(computeCitizenCrashDamage(8.5), 0);
  assert.equal(computeCitizenCrashDamage(CITIZEN_CONTACT.severeCrashSpeed - 0.1), 0);
  const mediumCrash = computeCitizenCrashDamage(16);
  assert.ok(mediumCrash > 0 && mediumCrash < CITIZEN_CONTACT.maxCrashDamage);
  assert.equal(computeCitizenCrashDamage(90), CITIZEN_CONTACT.maxCrashDamage);
});

test('appendCitizenVehiclePoses adds all nearby NPC sedans from a Map of humans with stable pose IDs', () => {
  const poses: VehiclePose[] = [];
  const colliders: CitizenVehicleCollider[] = [
    { id: 4, x: 10, z: 20, yaw: 0.5, vx: 3, vz: 4, speed: 5, wrecked: false },
    { id: 5, x: -12, z: 15, yaw: 1.2, vx: 1, vz: 2, speed: 2.2, wrecked: false },
    { id: 9, x: 120, z: 120, yaw: 0, vx: 0, vz: 0, speed: 0, wrecked: false },
  ];
  const humans = new Map([[1, { player: { x: 0, z: 0 } }]]);
  appendCitizenVehiclePoses(poses, colliders, humans, [], () => 0.1);
  assert.equal(poses.length, 2);
  assert.equal(poses[0]?.id, CITIZEN_CONTACT.poseIdBase + 4);
  assert.equal(poses[1]?.id, CITIZEN_CONTACT.poseIdBase + 5);
  assert.equal(poses[0]?.kind, 'sedan');
  assert.equal(poses[0]?.y, 0.1);
});

test('ramming a parked citizen car wakes it via onWakeParked, removes the static collider, and transfers momentum and spin', () => {
  const world = createWorld();
  const [hero] = spawnVehicles([{ kind: 'gt4rs', x: 0.7, z: 10, yaw: 0, paint: 'silver' }], world);
  assert.ok(hero);
  hero.car.x = 0.7;
  hero.car.z = 10;
  hero.car.yaw = 0;
  hero.car.vx = 0;
  hero.car.vz = 22;
  hero.car.speed = 22;
  hero.car.forwardSpeed = 22;
  hero.air.y = 0;

  const colliders: CitizenVehicleCollider[] = [{
    id: -1005,
    x: 0,
    z: 14.1,
    yaw: 0,
    vx: 0,
    vz: 0,
    speed: 0,
    wrecked: false,
    movable: true,
    parked: true,
    paint: 0x3b82f6,
  }];
  let woken: { readonly id: number; readonly vz: number; readonly yawRate: number } | null = null;
  resolveCitizenVehicleContacts([hero], colliders, undefined, (col, imp) => {
    woken = { id: col.id, vz: col.vz, yawRate: imp.npcDyawRate };
    return true;
  });
  assert.ok(woken !== null, 'expected parked driveway car to wake up on impact');
  assert.equal(colliders.length, 0, 'promoted parked collider must be removed immediately');
  assert.ok((woken as { readonly vz: number }).vz > 8, 'promoted parked car must receive strong forward impulse');
  assert.ok(Math.abs((woken as { readonly yawRate: number }).yawRate) > 0.4, 'off-center hit must spin the promoted car');
});

test('a cruiser pushes an ambulance into a parked sedan in the same street step', () => {
  const world = createWorld();
  const [cop, ems] = spawnVehicles([
    { kind: 'cruiser', x: 0, z: 0, yaw: 0, paint: 'white' },
    { kind: 'ambulance', x: 0, z: 5, yaw: 0, paint: 'white' },
  ], world);
  assert.ok(cop && ems);
  Object.assign(cop.car, { x: 0, z: 0, yaw: 0, vz: 20, vx: 0 });
  Object.assign(ems.car, { x: 0, z: 5, yaw: 0, vz: 0, vx: 0 });
  cop.air.y = ems.air.y = 0;
  const parked = { id: -1004, x: 0, z: 10.11, yaw: 0, vx: 0, vz: 0, speed: 0, parked: true, wrecked: false };
  const colliders = [parked];
  let wakes = 0;
  resolveStreetContacts([ems, cop], { colliders }, () => { wakes++; return true; });
  assert.equal(wakes, 1);
  assert.equal(colliders.length, 0);
  assert.ok(parked.vz > 1 && ems.car.vz > 1 && cop.car.vz < 20);
});

test('a gentle offset street impact transfers motion and rotation without damage', () => {
  const [a, b] = spawnVehicles([
    { kind: 'cruiser', x: 0, z: 0, yaw: 0, paint: 'white' },
    { kind: 'cruiser', x: 0.6, z: 4.7, yaw: 0, paint: 'white' },
  ], createWorld());
  assert.ok(a && b);
  a.air.y = b.air.y = 0;
  a.car.vz = 2.8;
  resolveStreetContacts([a, b]);
  assert.ok(b.car.vz > 0);
  assert.ok(a.car.yawRate * b.car.yawRate > 0);
  assert.equal(a.car.damage + b.car.damage, 0);
});

test('declined wakes, room parking and local responders each report the impact once', () => {
  const [v] = spawnVehicles([{ kind: 'ambulance', x: 0, z: 0, yaw: 0, paint: 'white' }], createWorld());
  assert.ok(v);
  for (const [parked, roomParking] of [[true, false], [true, true], [false, false]] as const) {
    Object.assign(v.car, { x: 0, z: 0, yaw: 0, vx: 0, vz: 12 });
    v.air.y = 0;
    const colliders = [{ id: 3, x: 0, z: 5, yaw: 0, vx: 0, vz: 0, speed: 0, parked, wrecked: false }];
    let reports = 0;
    resolveStreetContacts([v], { colliders, roomParking, onImpact: () => { reports++; } },
      () => false, undefined, undefined, () => true);
    assert.equal(reports, 1);
    assert.equal(colliders.length, 1);
  }
});

test('only the local driver chain publishes solved cruisers, ambulances, moving and parked cars', () => {
  const world = createWorld();
  const vehicles = spawnVehicles((['coupe', 'cruiser', 'ambulance'] as const).map((kind, i) =>
    ({ kind, x: 0, z: i * 4, yaw: 0, paint: 'silver' as const })), world);
  const [hero, police] = vehicles;
  assert.ok(hero && police);
  for (const v of vehicles) v.air.y = 0;
  hero.driverId = 1;
  hero.car.speed = hero.car.vz = 25;
  const colliders = [12.5, 16.5, 100, 102].map((z, id) => ({
    id, x: 0, z, yaw: 0, vx: 0, vz: 0, speed: 0, parked: id === 1, wrecked: false,
  }));
  const rows: number[][] = [];
  resolveStreetContacts(vehicles, { colliders, roomParking: true, onContactFrame: row => rows.push(row) },
    undefined, undefined, undefined, v => v !== hero, 1, v => v === police ? [2, 7] : [3, 0]);
  assert.deepEqual(rows.map(row => row[0]), [2, 3, 0, 4]);
  assert.ok(rows.every(row => (row[6] ?? 0) > 0));
  assert.ok(hero.car.vz < 25);
  assert.equal(colliders[2]?.z, 100);
});
