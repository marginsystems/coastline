import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { DT } from './clock.ts';
import { rayHitsVehicleOBB } from './combat.ts';
import { computeCoupeSpecs, COUPE_SPEC_TUNE } from './garage-cosmetics.ts';
import { createRapierPhysics, RAPIER_KCC } from './physics.ts';
import { CAR_TUNES } from './tuning.ts';
import {
  applyVehicleClassTune,
  canPurchaseVehicle,
  computeVehicleSpecs,
  defaultVehicleCollection,
  isPlayerVehicleId,
  parseVehicleCollection,
  PLAYER_VEHICLE_IDS,
  PLAYER_VEHICLES,
  previewVehicleSpecs,
  purchaseOrSelectVehicle,
  serializeVehicleCollection,
  VEHICLE_COLLECTION,
  VEHICLE_SPEC_SCALE,
  vehicleExitDoorLocal,
  type VehicleCollectionState,
} from './vehicle-catalog.ts';
import { fleetPoses, vehicleSurfaces } from './vehicle-surfaces.ts';
import {
  driverDoorWorld,
  findSafeExitSpot,
  findVehicleExitSpot,
  spawnVehicles,
  stepVehicle,
  swapVehicleClass,
  type ExitWorldQuery,
} from './vehicles.ts';
import { cityGrip, placeCar } from './world/drive.ts';
import { GARAGE_UPGRADES } from './world/garage-upgrades.ts';
import { roadSample } from './world/roads.ts';
import { VEHICLES } from './world/vehicle-contact.ts';
import { createWorld } from './world.ts';

function openRoadSpot(world: ReturnType<typeof createWorld>): { readonly x: number; readonly y: number; readonly z: number } {
  for (const road of world.malibu.roads) {
    if (road.kind !== 'highway') continue;
    for (let i = 10; i < road.samples.length - 10; i += 8) {
      const sample = roadSample(road, i);
      const y = world.groundAt(sample.x, sample.z);
      if (Math.abs(y) > 0.04) continue;
      let clear = true;
      for (const ox of [-4.5, 0, 4.5]) {
        for (const oz of [-4.5, 0, 4.5]) {
          const gy = world.groundAt(sample.x + ox, sample.z + oz);
          if (Math.abs(gy - y) > 0.04 || world.blockedAt(sample.x + ox, gy + 0.1, sample.z + oz, 2.2) !== null) {
            clear = false;
            break;
          }
        }
        if (!clear) break;
      }
      if (clear) return { x: sample.x, y, z: sample.z };
    }
  }
  const fallback = world.map.vehicleSpawns[0];
  assert.ok(fallback);
  return { x: fallback.x, y: world.groundAt(fallback.x, fallback.z), z: fallback.z };
}

function walkCapsuleTowards(
  phys: ReturnType<typeof createRapierPhysics>,
  startX: number,
  y: number,
  startZ: number,
  stepX: number,
  stepZ: number,
  steps: number,
): { readonly x: number; readonly z: number } {
  let x = startX;
  let z = startZ;
  for (let i = 0; i < steps; i++) {
    phys.sync(x, y, z, RAPIER_KCC.standHeight);
    const moved = phys.move(stepX, 0, stepZ);
    x += moved.x;
    z += moved.z;
  }
  return { x, z };
}

test('catalog definitions, persistence roundtrip, and tamper rejection work deterministically', () => {
  assert.deepEqual(PLAYER_VEHICLE_IDS, ['coupe', 'gt4rs', 'vantage', 'gts911', 'gt', 'suv', 'supercar']);
  assert.equal(VEHICLE_COLLECTION.storageKey, 'coastline:garage-vehicles:v1');
  assert.equal(VEHICLE_COLLECTION.version, 1);

  assert.equal(PLAYER_VEHICLES.coupe.name, 'Kaldera GT-5');
  assert.equal(PLAYER_VEHICLES.gt4rs.name, 'Weissach GT4 RS');
  assert.equal(PLAYER_VEHICLES.vantage.name, 'Solara V12 GT');
  assert.equal(PLAYER_VEHICLES.gts911.name, 'Apex 991 GTS');
  assert.equal(PLAYER_VEHICLES.gt.name, 'Apex 930 Turbo');
  assert.equal(PLAYER_VEHICLES.suv.name, 'Malibu SRT-8 4x4');
  assert.equal(PLAYER_VEHICLES.supercar.name, 'Monza 458 GT');
  assert.equal(PLAYER_VEHICLES.coupe.modelUrl, 'models/car.glb');
  assert.equal(PLAYER_VEHICLES.gt4rs.modelUrl, 'models/vehicles/gt4rs.glb');
  assert.equal(PLAYER_VEHICLES.vantage.modelUrl, 'models/vehicles/vantage.glb');
  assert.equal(PLAYER_VEHICLES.gts911.modelUrl, 'models/vehicles/gts911.glb');
  assert.equal(PLAYER_VEHICLES.gt.modelUrl, 'models/vehicles/gt.glb');
  assert.equal(PLAYER_VEHICLES.suv.modelUrl, 'models/vehicles/suv.glb');
  assert.equal(PLAYER_VEHICLES.supercar.modelUrl, 'models/vehicles/supercar.glb');

  assert.equal(isPlayerVehicleId('supercar'), true);
  assert.equal(isPlayerVehicleId('gt4rs'), true);
  assert.equal(isPlayerVehicleId('vantage'), true);
  assert.equal(isPlayerVehicleId('gts911'), true);
  assert.equal(isPlayerVehicleId('ambulance'), false);
  assert.equal(isPlayerVehicleId(42), false);

  const fresh = defaultVehicleCollection();
  assert.deepEqual(fresh, { owned: ['coupe', 'gt4rs', 'vantage', 'gts911'], active: 'gt4rs' });

  const custom: VehicleCollectionState = { owned: ['coupe', 'gt4rs', 'vantage', 'gts911', 'gt', 'supercar'], active: 'supercar' };
  const raw = serializeVehicleCollection(custom);
  assert.deepEqual(parseVehicleCollection(raw), custom);

  assert.deepEqual(parseVehicleCollection(null), fresh);
  assert.deepEqual(parseVehicleCollection('corrupted-json'), fresh);
  assert.deepEqual(parseVehicleCollection(JSON.stringify({ version: 99, owned: ['supercar'], active: 'supercar' })), fresh);

  const tampered = parseVehicleCollection(JSON.stringify({
    version: 1,
    owned: ['gt', 'gt', 'bogus'],
    active: 'supercar',
  }));
  assert.deepEqual(tampered, { owned: ['coupe', 'gt4rs', 'vantage', 'gts911', 'gt'], active: 'gt4rs' });
});

test('canPurchaseVehicle and purchaseOrSelectVehicle enforce rank gates, cash balances, and ownership switches', () => {
  const fresh = defaultVehicleCollection();

  const ownedCheck = canPurchaseVehicle(fresh, 'coupe', 0, 1);
  assert.equal(ownedCheck.ok, false);
  assert.equal(ownedCheck.reason, 'owned');

  const rankLocked = canPurchaseVehicle(fresh, 'gt', 5000, 2);
  assert.equal(rankLocked.ok, false);
  assert.equal(rankLocked.reason, 'rank');
  assert.equal(rankLocked.minRank, 3);

  const deniedRank = purchaseOrSelectVehicle(fresh, 'gt', 5000, 2);
  assert.equal(deniedRank.action, 'locked');
  assert.equal(deniedRank.cost, 0);
  assert.deepEqual(deniedRank.next, fresh);

  const cashLocked = canPurchaseVehicle(fresh, 'gt', 2799, 3);
  assert.equal(cashLocked.ok, false);
  assert.equal(cashLocked.reason, 'cash');

  const deniedCash = purchaseOrSelectVehicle(fresh, 'gt', 2799, 3);
  assert.equal(deniedCash.action, 'locked');
  assert.equal(deniedCash.cost, 0);

  const boughtGt = purchaseOrSelectVehicle(fresh, 'gt', 2800, 3);
  assert.equal(boughtGt.action, 'bought');
  assert.equal(boughtGt.cost, 2800);
  assert.deepEqual(boughtGt.next, { owned: ['coupe', 'gt4rs', 'vantage', 'gts911', 'gt'], active: 'gt' });

  const equipCoupe = purchaseOrSelectVehicle(boughtGt.next, 'coupe', 0, 1);
  assert.equal(equipCoupe.action, 'equipped');
  assert.equal(equipCoupe.cost, 0);
  assert.equal(equipCoupe.next.active, 'coupe');

  const reEquipGt = purchaseOrSelectVehicle(equipCoupe.next, 'gt', 0, 1);
  assert.equal(reEquipGt.action, 'equipped');
  assert.equal(reEquipGt.cost, 0);
  assert.equal(reEquipGt.next.active, 'gt');

  const boughtSuper = purchaseOrSelectVehicle(reEquipGt.next, 'supercar', 9000, 8);
  assert.equal(boughtSuper.action, 'bought');
  assert.equal(boughtSuper.cost, 7800);
  assert.deepEqual(boughtSuper.next, { owned: ['coupe', 'gt4rs', 'vantage', 'gts911', 'gt', 'supercar'], active: 'supercar' });

  const invalidCash = canPurchaseVehicle(fresh, 'gt', Number.NaN, Number.NaN);
  assert.equal(invalidCash.ok, false);
  assert.equal(invalidCash.reason, 'rank');
});

test('computeVehicleSpecs and applyVehicleClassTune differentiate all 4 classes within 0-100 bounds', () => {
  const coupeSpecs = computeVehicleSpecs('coupe', CAR_TUNES.street, []);
  assert.deepEqual(coupeSpecs, computeCoupeSpecs(CAR_TUNES.street, []));

  const gtSpecs = computeVehicleSpecs('gt', CAR_TUNES.street, []);
  const suvSpecs = computeVehicleSpecs('suv', CAR_TUNES.street, []);
  const superSpecs = computeVehicleSpecs('supercar', CAR_TUNES.street, []);

  for (const specs of [coupeSpecs, gtSpecs, suvSpecs, superSpecs]) {
    for (const value of Object.values(specs)) {
      assert.equal(Number.isInteger(value), true);
      assert.ok(value >= 0 && value <= 100);
    }
  }

  assert.ok(superSpecs.topSpeed > gtSpecs.topSpeed && gtSpecs.topSpeed > coupeSpecs.topSpeed && coupeSpecs.topSpeed > suvSpecs.topSpeed);
  assert.ok(superSpecs.accel > gtSpecs.accel && gtSpecs.accel > coupeSpecs.accel && coupeSpecs.accel > suvSpecs.accel);
  assert.ok(superSpecs.grip > gtSpecs.grip && gtSpecs.grip > coupeSpecs.grip && coupeSpecs.grip > suvSpecs.grip);
  assert.ok(gtSpecs.brakes > superSpecs.brakes && superSpecs.brakes > coupeSpecs.brakes && coupeSpecs.brakes > suvSpecs.brakes);
  assert.ok(suvSpecs.armor > gtSpecs.armor && suvSpecs.armor > coupeSpecs.armor && suvSpecs.armor > superSpecs.armor);
  for (const id of PLAYER_VEHICLE_IDS) {
    const specs = computeVehicleSpecs(id, CAR_TUNES.street, []);
    const expectedTop = COUPE_SPEC_TUNE.topSpeedBase
      + Math.round((VEHICLES[id].topSpeed - VEHICLES.coupe.topSpeed) * VEHICLE_SPEC_SCALE.topSpeedPerMps);
    assert.equal(specs.topSpeed, expectedTop);
  }

  const preview = previewVehicleSpecs('coupe', 'supercar', CAR_TUNES.street, []);
  assert.deepEqual(preview.current, coupeSpecs);
  assert.deepEqual(preview.preview, superSpecs);

  const allUpgrades = GARAGE_UPGRADES.map((u) => u.id);
  for (const id of PLAYER_VEHICLE_IDS) {
    const maxed = computeVehicleSpecs(id, CAR_TUNES.grip, allUpgrades);
    for (const value of Object.values(maxed)) {
      assert.equal(Number.isInteger(value), true);
      assert.ok(value >= 0 && value <= 100);
    }
  }

  assert.equal(applyVehicleClassTune(CAR_TUNES.street, 'coupe'), CAR_TUNES.street);
  const superTune = applyVehicleClassTune(CAR_TUNES.street, 'supercar');
  const gtTune = applyVehicleClassTune(CAR_TUNES.street, 'gt');
  const suvTune = applyVehicleClassTune(CAR_TUNES.street, 'suv');
  assert.ok(superTune.accelScale > gtTune.accelScale && gtTune.accelScale > CAR_TUNES.street.accelScale);
  assert.ok(gtTune.gripScale > CAR_TUNES.street.gripScale);
  assert.ok((gtTune.brakeScale ?? 1) > 1 && (suvTune.brakeScale ?? 1) < 1);
});

test('cityGrip gives SUV superior sand and grass traction and gives every street kind its own spec', () => {
  const coupeSand = cityGrip('sand', 0, false, 'coupe');
  const suvSand = cityGrip('sand', 0, false, 'suv');
  const superSand = cityGrip('sand', 0, false, 'supercar');
  assert.ok(suvSand.tyreAcceleration > coupeSand.tyreAcceleration * 1.35);
  assert.ok(suvSand.rollingAcceleration < coupeSand.rollingAcceleration);
  assert.equal(suvSand.wheelbase, VEHICLES.suv.wheelbase);
  assert.equal(superSand.wheelbase, VEHICLES.supercar.wheelbase);

  const coupeGrass = cityGrip('grass', 0.5, false, 'coupe');
  const suvGrass = cityGrip('grass', 0.5, false, 'suv');
  assert.ok(suvGrass.tyreAcceleration > coupeGrass.tyreAcceleration * 1.3);
  assert.ok(suvGrass.rollingAcceleration < coupeGrass.rollingAcceleration);

  const coupeRoad = cityGrip('road', 0, false, 'coupe');
  const sedanRoad = cityGrip('road', 0, false, 'sedan');
  const cruiserRoad = cityGrip('road', 0, false, 'cruiser');
  const ambulanceRoad = cityGrip('road', 0, false, 'ambulance');
  assert.notDeepEqual(sedanRoad, coupeRoad);
  assert.notDeepEqual(cruiserRoad, coupeRoad);
  assert.notDeepEqual(ambulanceRoad, coupeRoad);
  assert.equal(sedanRoad.topSpeed, VEHICLES.sedan.topSpeed);
  assert.equal(cruiserRoad.topSpeed, VEHICLES.cruiser.topSpeed);
  assert.equal(ambulanceRoad.topSpeed, VEHICLES.ambulance.topSpeed);
});

test('swapVehicleClass updates kind, chassis, HP scaling, and ground elevation cleanly', () => {
  const world = createWorld();
  const [vehicle] = spawnVehicles(world.map.vehicleSpawns.slice(0, 1), world);
  const [coupe] = spawnVehicles(world.map.vehicleSpawns.slice(0, 1), world);
  assert.ok(vehicle && coupe);

  vehicle.hp = 350;
  vehicle.air.y += 4;
  vehicle.air.airborne = true;
  swapVehicleClass(vehicle, 'suv', world);
  assert.equal(vehicle.kind, 'suv');
  assert.equal(vehicle.car.structure?.kind, 'suv');
  assert.equal(vehicle.hp, PLAYER_VEHICLES.suv.maxHp);
  assert.equal(vehicle.air.airborne, false);
  assert.ok(Math.abs(vehicle.air.y - world.groundAt(vehicle.car.x, vehicle.car.z)) < 1e-5);

  vehicle.hp = 260;
  swapVehicleClass(vehicle, 'supercar', world);
  assert.equal(vehicle.kind, 'supercar');
  assert.equal(vehicle.car.structure?.kind, 'supercar');
  assert.equal(vehicle.hp, Math.round(PLAYER_VEHICLES.supercar.maxHp * 0.5));

  vehicle.driverId = 1;
  coupe.driverId = 2;
  vehicle.tune = applyVehicleClassTune(CAR_TUNES.street, 'supercar');
  coupe.tune = applyVehicleClassTune(CAR_TUNES.street, 'coupe');
  for (let i = 0; i < 180; i++) {
    stepVehicle(vehicle, { throttle: 1, brake: 0, steer: 0, handbrake: false, boost: false }, world, DT);
    stepVehicle(coupe, { throttle: 1, brake: 0, steer: 0, handbrake: false, boost: false }, world, DT);
  }
  assert.ok(vehicle.car.speed > 12, `supercar should accelerate briskly over 1.5s, got ${vehicle.car.speed.toFixed(2)} m/s`);
  assert.ok(
    vehicle.car.speed > coupe.car.speed + 1.0,
    `supercar (${vehicle.car.speed.toFixed(2)} m/s) must out-accelerate coupe (${coupe.car.speed.toFixed(2)} m/s)`,
  );
});

test('Rapier KCC blocks walking into front, rear, left, and right sides of every player vehicle class', async () => {
  await RAPIER.init();
  const world = createWorld();
  const phys = createRapierPhysics(RAPIER, world.malibu);
  const spot = openRoadSpot(world);

  for (const kind of PLAYER_VEHICLE_IDS) {
    const spec = VEHICLES[kind];
    phys.syncVehicles([{ id: 1, kind, x: spot.x, y: spot.y, z: spot.z, yaw: 0 }], null);

    const minZ = spec.halfLength + RAPIER_KCC.capsuleRadius;
    const minX = spec.halfWidth + RAPIER_KCC.capsuleRadius;

    const frontStop = walkCapsuleTowards(phys, spot.x, spot.y, spot.z + spec.halfLength + 2.0, 0, -0.1, 45);
    assert.ok(
      frontStop.z >= spot.z + minZ - 0.02 && frontStop.z < spot.z + minZ + 0.5,
      `${kind} front bumper must block outside ${minZ.toFixed(3)}m, stopped at ${(frontStop.z - spot.z).toFixed(3)}m`,
    );

    const rearStop = walkCapsuleTowards(phys, spot.x, spot.y, spot.z - spec.halfLength - 2.0, 0, 0.1, 45);
    assert.ok(
      rearStop.z <= spot.z - minZ + 0.02 && rearStop.z > spot.z - minZ - 0.5,
      `${kind} rear bumper must block outside -${minZ.toFixed(3)}m, stopped at ${(rearStop.z - spot.z).toFixed(3)}m`,
    );

    const leftStop = walkCapsuleTowards(phys, spot.x + spec.halfWidth + 2.0, spot.y, spot.z, -0.1, 0, 45);
    assert.ok(
      leftStop.x >= spot.x + minX - 0.02 && leftStop.x < spot.x + minX + 0.5,
      `${kind} left flank must block outside ${minX.toFixed(3)}m, stopped at ${(leftStop.x - spot.x).toFixed(3)}m`,
    );

    const rightStop = walkCapsuleTowards(phys, spot.x - spec.halfWidth - 2.0, spot.y, spot.z, 0.1, 0, 45);
    assert.ok(
      rightStop.x <= spot.x - minX + 0.02 && rightStop.x > spot.x - minX - 0.5,
      `${kind} right flank must block outside -${minX.toFixed(3)}m, stopped at ${(rightStop.x - spot.x).toFixed(3)}m`,
    );
  }

  phys.dispose();
});

test('Rapier vehicle collider resizes immediately when swapping ID 1 from coupe to SUV', async () => {
  await RAPIER.init();
  const world = createWorld();
  const phys = createRapierPhysics(RAPIER, world.malibu);
  const spot = openRoadSpot(world);
  const [vehicle] = spawnVehicles([{ x: spot.x, z: spot.z, yaw: 0, kind: 'coupe', paint: 'silver' }], world);
  assert.ok(vehicle);

  phys.syncVehicles([{ id: vehicle.id, kind: vehicle.kind, x: spot.x, y: spot.y, z: spot.z, yaw: 0 }], null);

  const coupeFront = walkCapsuleTowards(phys, spot.x, spot.y, spot.z + 4.5, 0, -0.1, 45);
  const coupeSide = walkCapsuleTowards(phys, spot.x + 3.5, spot.y, spot.z, -0.1, 0, 45);
  const coupeMinZ = VEHICLES.coupe.halfLength + RAPIER_KCC.capsuleRadius;
  const coupeMinX = VEHICLES.coupe.halfWidth + RAPIER_KCC.capsuleRadius;
  const suvMinZ = VEHICLES.suv.halfLength + RAPIER_KCC.capsuleRadius;
  const suvMinX = VEHICLES.suv.halfWidth + RAPIER_KCC.capsuleRadius;

  assert.ok(coupeFront.z >= spot.z + coupeMinZ - 0.02 && coupeFront.z < spot.z + suvMinZ - 0.05);
  assert.ok(coupeSide.x >= spot.x + coupeMinX - 0.02 && coupeSide.x < spot.x + suvMinX - 0.04);

  const highRayBefore = phys.ray({ x: spot.x, y: spot.y + 1.65, z: spot.z + 5 }, { x: 0, y: 0, z: -1 }, 10);
  assert.equal(highRayBefore, null, 'coupe roof must not block a ray at y=1.65m');

  swapVehicleClass(vehicle, 'suv', world);
  phys.syncVehicles([{ id: vehicle.id, kind: vehicle.kind, x: spot.x, y: spot.y, z: spot.z, yaw: 0 }], null);

  const suvFront = walkCapsuleTowards(phys, spot.x, spot.y, spot.z + 4.5, 0, -0.1, 45);
  const suvSide = walkCapsuleTowards(phys, spot.x + 3.5, spot.y, spot.z, -0.1, 0, 45);

  assert.ok(
    suvFront.z >= spot.z + suvMinZ - 0.02,
    `swapped SUV front must block outside ${suvMinZ.toFixed(3)}m, got ${(suvFront.z - spot.z).toFixed(3)}m`,
  );
  assert.ok(
    suvSide.x >= spot.x + suvMinX - 0.02,
    `swapped SUV side must block outside ${suvMinX.toFixed(3)}m, got ${(suvSide.x - spot.x).toFixed(3)}m`,
  );
  assert.ok(suvFront.z > coupeFront.z + 0.10, 'SUV front bumper must extend further than coupe');
  assert.ok(suvSide.x > coupeSide.x + 0.06, 'SUV side body must extend wider than coupe');

  const highRayAfter = phys.ray({ x: spot.x, y: spot.y + 1.65, z: spot.z + 5 }, { x: 0, y: 0, z: -1 }, 10);
  assert.ok(highRayAfter !== null && highRayAfter.t > 0 && highRayAfter.t < 5, 'SUV cabin collider must immediately intercept ray at y=1.65m');
  const hoodRayAfter = phys.ray({ x: spot.x, y: spot.y + 1.05, z: spot.z + 5 }, { x: 0, y: 0, z: -1 }, 10);
  assert.ok(hoodRayAfter !== null && Math.abs(hoodRayAfter.t - (5 - VEHICLES.suv.halfLength)) < 0.05, 'SUV hood deck collider must intercept ray at exact front bumper');

  phys.dispose();
});

test('vehicleSurfaces and rayHitsVehicleOBB match exact dimensions for every player class', () => {
  const world = createWorld();

  for (const kind of PLAYER_VEHICLE_IDS) {
    const spec = VEHICLES[kind];
    const [v] = spawnVehicles([{ x: 20, z: 40, yaw: 0, kind, paint: 'silver' }], world);
    assert.ok(v);
    placeCar(v.car, v.air, 20, 40, 0);
    v.air.y = 0;

    const parts = vehicleSurfaces(fleetPoses([v]));
    assert.ok(parts.length >= 2);
    const base = parts[parts.length - 1];
    const cabin = parts[0];
    assert.ok(base && cabin);
    assert.ok(Math.abs(base.minX - (20 - spec.halfWidth)) < 1e-6);
    assert.ok(Math.abs(base.maxX - (20 + spec.halfWidth)) < 1e-6);
    assert.ok(Math.abs(base.minY - 0) < 1e-6);
    assert.ok(Math.abs(base.minZ - (40 - spec.halfLength)) < 1e-6);
    assert.ok(Math.abs(base.maxZ - (40 + spec.halfLength)) < 1e-6);
    assert.ok(cabin.maxY >= spec.height - 0.08 && cabin.maxY <= spec.height + 0.02);

    const hh = spec.height * 0.5;
    const frontHit = rayHitsVehicleOBB({ x: 20, y: hh, z: 50 }, { x: 0, y: 0, z: -1 }, 20, 20, 0, 40, 0, spec.halfWidth, hh, spec.halfLength);
    assert.ok(frontHit !== null && Math.abs(frontHit - (10 - spec.halfLength)) < 1e-5);

    const sideHit = rayHitsVehicleOBB({ x: 30, y: hh, z: 40 }, { x: -1, y: 0, z: 0 }, 20, 20, 0, 40, 0, spec.halfWidth, hh, spec.halfLength);
    assert.ok(sideHit !== null && Math.abs(sideHit - (10 - spec.halfWidth)) < 1e-5);

    const nearRoofHit = rayHitsVehicleOBB({ x: 20, y: spec.height - 0.03, z: 50 }, { x: 0, y: 0, z: -1 }, 20, 20, 0, 40, 0, spec.halfWidth, hh, spec.halfLength);
    assert.ok(nearRoofHit !== null && Math.abs(nearRoofHit - (10 - spec.halfLength)) < 1e-5);

    const overRoofMiss = rayHitsVehicleOBB({ x: 20, y: spec.height + 0.03, z: 50 }, { x: 0, y: 0, z: -1 }, 20, 20, 0, 40, 0, spec.halfWidth, hh, spec.halfLength);
    assert.equal(overRoofMiss, null);

    const pastSideMiss = rayHitsVehicleOBB({ x: 20 + spec.halfWidth + 0.03, y: hh, z: 50 }, { x: 0, y: 0, z: -1 }, 20, 20, 0, 40, 0, spec.halfWidth, hh, spec.halfLength);
    assert.equal(pastSideMiss, null);
  }
});

test('driverDoorWorld and findVehicleExitSpot place exiting players strictly outside vehicle OBB for all 4 classes', () => {
  const world = createWorld();
  const openQuery: ExitWorldQuery = {
    groundAt: () => 0,
    isDeepWater: () => false,
    blockedAt: () => null,
    pushCircleOut: () => null,
  };

  for (const kind of PLAYER_VEHICLE_IDS) {
    const spec = VEHICLES[kind];
    const layout = vehicleExitDoorLocal(kind);
    assert.ok(layout.doorX >= spec.halfWidth + RAPIER_KCC.capsuleRadius + 0.15);

    const [v] = spawnVehicles([{ x: 0, z: 0, yaw: 0, kind, paint: 'silver' }], world);
    assert.ok(v);

    for (const yaw of [0, 0.72]) {
      placeCar(v.car, v.air, 0, 0, yaw);
      v.air.y = 0;
      const c = Math.cos(yaw);
      const s = Math.sin(yaw);

      const toLocal = (pt: { readonly x: number; readonly z: number }) => ({
        lx: pt.x * c - pt.z * s,
        lz: pt.x * s + pt.z * c,
      });

      const doorLocal = toLocal(driverDoorWorld(v, world));
      assert.ok(
        Math.abs(doorLocal.lx) >= spec.halfWidth + RAPIER_KCC.capsuleRadius,
        `${kind} driverDoorWorld must clear hull+capsule radius`,
      );

      const exit = findVehicleExitSpot(v, openQuery, RAPIER_KCC.standHeight);
      const exitSame = findSafeExitSpot(v, openQuery, RAPIER_KCC.standHeight);
      assert.deepEqual(exit, exitSame);
      const exitLocal = toLocal(exit);
      const outsideSide = Math.abs(exitLocal.lx) >= spec.halfWidth + RAPIER_KCC.capsuleRadius;
      const outsideEnd = Math.abs(exitLocal.lz) >= spec.halfLength + RAPIER_KCC.capsuleRadius;
      assert.ok(outsideSide || outsideEnd, `${kind} default exit must sit outside OBB + capsule radius`);

      const sidesBlocked: ExitWorldQuery = {
        groundAt: () => 0,
        isDeepWater: () => false,
        blockedAt: (x, _y, z) => {
          const loc = toLocal({ x, z });
          return Math.abs(loc.lx) > 0.5 ? { minX: -10, minY: 0, minZ: -10, maxX: 10, maxY: 3, maxZ: 10 } : null;
        },
        pushCircleOut: () => null,
      };
      const rearExit = toLocal(findVehicleExitSpot(v, sidesBlocked, RAPIER_KCC.standHeight));
      assert.ok(
        Math.abs(rearExit.lz) >= spec.halfLength + RAPIER_KCC.capsuleRadius + 0.4,
        `${kind} rear fallback exit must sit well clear behind bumper`,
      );
    }
  }
});
