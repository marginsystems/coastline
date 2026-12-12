import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createChassis, wheelAt } from '../chassis.ts';
import { M } from '../dmath.ts';
import { createRng } from '../rng.ts';
import { createCar } from '../car.ts';
import { createWorld } from '../world.ts';
import { createPolice, stepPolice } from './police.ts';
import {
  checkSpikeStripHit,
  computeFlankTarget,
  computeStealthEvadeScale,
  createPursuitTactics,
  dispatchToneFor,
  formatDispatchCallout,
  PURSUIT_TACTICS,
  resetPursuitTactics,
  stepPursuitTactics,
  type PursuitTacticEvent,
  type RoadblockState,
} from './pursuit-tactics.ts';

function makeRoadblock(overrides: Partial<RoadblockState> = {}): RoadblockState {
  return {
    id: 1,
    x: 0,
    z: 100,
    yaw: 0,
    roadName: 'Pacific Coast Hwy',
    halfWidth: PURSUIT_TACTICS.roadblockHalfWidth,
    spikeOffset: 0,
    spikeHalfLength: PURSUIT_TACTICS.spikeHalfLength,
    spikeHalfWidth: PURSUIT_TACTICS.spikeHalfWidth,
    age: 0,
    lifetime: PURSUIT_TACTICS.roadblockLifetime,
    spikeStripActive: true,
    announced: true,
    ...overrides,
  };
}

test('computeFlankTarget trails directly behind at Heat 1 and flanks rear quarter for odd chasers at Heat 2+', () => {
  const heat1Odd = computeFlankTarget(0, -15, 1, 0, 0, 0, 24, 1);
  assert.equal(heat1Odd.flanking, false);
  assert.equal(heat1Odd.side, 0);
  assert.equal(heat1Odd.x, 0);
  assert.ok(heat1Odd.z < 0);

  const heat2Even = computeFlankTarget(0, -15, 0, 0, 0, 0, 24, 2);
  assert.equal(heat2Even.flanking, false);
  assert.equal(heat2Even.side, 0);
  assert.equal(heat2Even.x, 0);

  const heat2OddLeft = computeFlankTarget(4, -18, 1, 0, 0, 0, 24, 2);
  assert.equal(heat2OddLeft.flanking, true);
  assert.equal(heat2OddLeft.side, 1);
  assert.ok(heat2OddLeft.x >= PURSUIT_TACTICS.pitContactLateral);
  assert.ok(heat2OddLeft.z < 0);

  const heat2OddRight = computeFlankTarget(-4, -18, 1, 0, 0, 0, 24, 2);
  assert.equal(heat2OddRight.flanking, true);
  assert.equal(heat2OddRight.side, -1);
  assert.ok(heat2OddRight.x <= -PURSUIT_TACTICS.pitContactLateral);

  const centeredOdd1 = computeFlankTarget(0, -18, 1, 0, 0, 0, 24, 3);
  const centeredOdd3 = computeFlankTarget(0, -18, 3, 0, 0, 0, 24, 3);
  assert.equal(centeredOdd1.side, -centeredOdd3.side);

  const stationary = computeFlankTarget(3, -10, 1, 0, 0, 0, 1, 3);
  assert.equal(stationary.flanking, false);
  assert.equal(stationary.side, 0);
});

test('computeStealthEvadeScale rewards cover and dark headlights at low speed up to 2.2x', () => {
  const exposed = computeStealthEvadeScale(0, false, 0);
  assert.equal(exposed.scale, 1);
  assert.equal(exposed.stealthActive, false);

  const darkOnly = computeStealthEvadeScale(0, true, 1);
  assert.ok(darkOnly.scale > 1.3 && darkOnly.scale < PURSUIT_TACTICS.stealthMaxScale);
  assert.equal(darkOnly.stealthActive, true);

  const coverOnly = computeStealthEvadeScale(1, false, 1);
  assert.ok(coverOnly.scale > 1.4 && coverOnly.scale < PURSUIT_TACTICS.stealthMaxScale);
  assert.equal(coverOnly.stealthActive, true);

  const fullStealth = computeStealthEvadeScale(1, true, 0);
  assert.ok(Math.abs(fullStealth.scale - PURSUIT_TACTICS.stealthMaxScale) < 1e-9);
  assert.equal(fullStealth.stealthActive, true);

  const speeding = computeStealthEvadeScale(1, true, 24);
  assert.equal(speeding.scale, 1);
  assert.equal(speeding.stealthActive, false);
});

test('checkSpikeStripHit identifies exact punctured tyres and maps cleanly to sim chassis wheels', () => {
  const rb = makeRoadblock();

  const fullSweep = checkSpikeStripHit(rb, 0, 96, 0, 104, 0);
  assert.equal(fullSweep.hit, true);
  assert.equal(fullSweep.roadblockId, 1);
  assert.equal(fullSweep.frontLeft, true);
  assert.equal(fullSweep.frontRight, true);
  assert.equal(fullSweep.rearLeft, true);
  assert.equal(fullSweep.rearRight, true);

  const frontOnly = checkSpikeStripHit(rb, 0, 97.5, 0, 99.1, 0);
  assert.equal(frontOnly.hit, true);
  assert.equal(frontOnly.frontLeft, true);
  assert.equal(frontOnly.frontRight, true);
  assert.equal(frontOnly.rearLeft, false);
  assert.equal(frontOnly.rearRight, false);

  const rightClip = checkSpikeStripHit(rb, 3.4, 96, 3.4, 104, 0);
  assert.equal(rightClip.hit, true);
  assert.equal(rightClip.frontLeft, false);
  assert.equal(rightClip.rearLeft, false);
  assert.equal(rightClip.frontRight, true);
  assert.equal(rightClip.rearRight, true);

  const chassis = createChassis('coupe');
  const frWheel = wheelAt(chassis, -1, 1);
  const rrWheel = wheelAt(chassis, -1, -1);
  const flWheel = wheelAt(chassis, 1, 1);
  assert.ok(frWheel && rrWheel && flWheel);
  if (rightClip.frontRight) frWheel.punctured = true;
  if (rightClip.rearRight) rrWheel.punctured = true;
  if (rightClip.frontLeft) flWheel.punctured = true;
  assert.equal(frWheel.punctured, true);
  assert.equal(rrWheel.punctured, true);
  assert.equal(flWheel.punctured, false);

  const shoulderMiss = checkSpikeStripHit(rb, 4.8, 96, 4.8, 104, 0);
  assert.equal(shoulderMiss.hit, false);

  const rotatedYaw = M.PI / 3;
  const fx = M.sin(rotatedYaw);
  const fz = M.cos(rotatedYaw);
  const rotatedRb = makeRoadblock({ id: 2, x: 50, z: 50, yaw: rotatedYaw });
  const rotatedHit = checkSpikeStripHit(rotatedRb, 50 - fx * 6, 50 - fz * 6, 50 + fx * 6, 50 + fz * 6, rotatedYaw);
  assert.equal(rotatedHit.hit, true);
  assert.equal(rotatedHit.frontLeft, true);
  assert.equal(rotatedHit.rearRight, true);

  const spent = makeRoadblock({ spikeStripActive: false });
  assert.equal(checkSpikeStripHit(spent, 0, 96, 0, 104, 0).hit, false);
});

test('stepPursuitTactics spawns roadblocks at Heat 3+, marks spike strips spent on hit, and despawns behind player', () => {
  const state = createPursuitTactics();

  const heat2 = stepPursuitTactics(state, {
    dt: 0.5,
    heatLevel: 2,
    playerX: 0,
    playerZ: 0,
    playerYaw: 0,
    playerSpeed: 28,
    spotted: true,
    shelter: 0,
    headlightsOff: false,
    roadName: 'Pacific Coast Hwy',
    aheadRoadPoint: { x: 0, z: 120, yaw: 0 },
  });
  assert.equal(state.roadblocks.length, 0);
  assert.equal(heat2.events.includes('roadblock-ahead'), false);

  const spawn1 = stepPursuitTactics(state, {
    dt: 0.5,
    heatLevel: 3,
    playerX: 0,
    playerZ: 0,
    playerYaw: 0,
    playerSpeed: 30,
    spotted: true,
    shelter: 0,
    headlightsOff: false,
    roadName: 'Pacific Coast Hwy',
    aheadRoadPoint: { x: 0, z: 120, yaw: 0 },
  });
  assert.equal(state.roadblocks.length, 1);
  assert.ok(spawn1.events.includes('roadblock-ahead'));
  assert.ok(spawn1.dispatchLine !== null && spawn1.dispatchLine.includes('Pacific Coast Hwy'));
  assert.equal(state.roadblocks[0]?.spikeStripActive, true);

  const strike = stepPursuitTactics(state, {
    dt: 0.25,
    heatLevel: 3,
    playerPrevX: 0,
    playerPrevZ: 115,
    playerX: 0,
    playerZ: 125,
    playerYaw: 0,
    playerSpeed: 32,
    spotted: true,
    shelter: 0,
    headlightsOff: false,
    roadName: 'Pacific Coast Hwy',
    aheadRoadPoint: { x: 0, z: 320, yaw: 0 },
  });
  assert.ok(strike.spikeHit !== null && strike.spikeHit.hit);
  assert.ok(strike.events.includes('spike-hit'));
  assert.equal(state.roadblocks[0]?.spikeStripActive, false);

  const repeatCross = stepPursuitTactics(state, {
    dt: 0.25,
    heatLevel: 3,
    playerPrevX: 0,
    playerPrevZ: 115,
    playerX: 0,
    playerZ: 125,
    playerYaw: 0,
    playerSpeed: 32,
    spotted: true,
    shelter: 0,
    headlightsOff: false,
    roadName: 'Pacific Coast Hwy',
    aheadRoadPoint: null,
  });
  assert.equal(repeatCross.spikeHit, null);

  state.roadblockCooldown = 0;
  stepPursuitTactics(state, {
    dt: 0.5,
    heatLevel: 3,
    playerX: 0,
    playerZ: 140,
    playerYaw: 0,
    playerSpeed: 30,
    spotted: true,
    shelter: 0,
    headlightsOff: false,
    roadName: 'Pacific Coast Hwy',
    aheadRoadPoint: { x: 0, z: 340, yaw: 0 },
  });
  assert.equal(state.roadblocks.length, PURSUIT_TACTICS.maxRoadblocks);

  state.roadblockCooldown = 0;
  stepPursuitTactics(state, {
    dt: 0.5,
    heatLevel: 3,
    playerX: 0,
    playerZ: 160,
    playerYaw: 0,
    playerSpeed: 30,
    spotted: true,
    shelter: 0,
    headlightsOff: false,
    roadName: 'Pacific Coast Hwy',
    aheadRoadPoint: { x: 0, z: 540, yaw: 0 },
  });
  assert.equal(state.roadblocks.length, PURSUIT_TACTICS.maxRoadblocks);

  stepPursuitTactics(state, {
    dt: 0.5,
    heatLevel: 3,
    playerX: 0,
    playerZ: 300,
    playerYaw: 0,
    playerSpeed: 30,
    spotted: true,
    shelter: 0,
    headlightsOff: false,
    roadName: 'Pacific Coast Hwy',
    aheadRoadPoint: null,
  });
  assert.equal(state.roadblocks.length, 1);
  assert.equal(state.roadblocks[0]?.z, 340);
});

test('stepPursuitTactics tracks LKP when out of sight, expands radius, emits stealth-evade, and decays', () => {
  const state = createPursuitTactics();

  stepPursuitTactics(state, {
    dt: 0.5,
    heatLevel: 2,
    playerX: 40,
    playerZ: 80,
    playerYaw: 0,
    playerSpeed: 22,
    spotted: true,
    shelter: 0,
    headlightsOff: false,
    roadName: 'Latigo Canyon',
    aheadRoadPoint: null,
  });
  assert.equal(state.lkp.active, false);

  const lost = stepPursuitTactics(state, {
    dt: 1,
    heatLevel: 2,
    playerX: 140,
    playerZ: 200,
    playerYaw: 0,
    playerSpeed: 1,
    spotted: false,
    shelter: 0.9,
    headlightsOff: true,
    roadName: 'Latigo Canyon',
    aheadRoadPoint: null,
  });
  assert.equal(state.lkp.active, true);
  assert.equal(state.lkp.x, 40);
  assert.equal(state.lkp.z, 80);
  assert.ok(state.lkp.radius > PURSUIT_TACTICS.lkpInitialRadius);
  assert.ok(lost.events.includes('lkp-lost'));
  assert.ok(lost.events.includes('stealth-evade'));
  assert.equal(lost.stealthActive, true);
  assert.ok(Math.abs(lost.evadeScale - PURSUIT_TACTICS.stealthMaxScale) < 1e-9);

  const initialRadius = state.lkp.radius;
  stepPursuitTactics(state, {
    dt: 4,
    heatLevel: 2,
    playerX: 140,
    playerZ: 200,
    playerYaw: 0,
    playerSpeed: 1,
    spotted: false,
    shelter: 0.9,
    headlightsOff: true,
    roadName: 'Latigo Canyon',
    aheadRoadPoint: null,
  });
  assert.ok(state.lkp.radius > initialRadius);

  stepPursuitTactics(state, {
    dt: PURSUIT_TACTICS.lkpDecaySeconds,
    heatLevel: 2,
    playerX: 140,
    playerZ: 200,
    playerYaw: 0,
    playerSpeed: 1,
    spotted: false,
    shelter: 0.9,
    headlightsOff: true,
    roadName: 'Latigo Canyon',
    aheadRoadPoint: null,
  });
  assert.equal(state.lkp.active, false);
});

test('stepPursuitTactics activates chopper at Heat 4-5, locks searchlight in open, and suppresses lock under shelter', () => {
  const state = createPursuitTactics();
  const rng = createRng(42);

  stepPursuitTactics(state, {
    dt: 0.5,
    heatLevel: 3,
    playerX: 10,
    playerZ: 20,
    playerYaw: 0,
    playerSpeed: 26,
    spotted: true,
    shelter: 0,
    headlightsOff: false,
    roadName: 'Malibu Pier',
    aheadRoadPoint: null,
    rng: rng.next,
  });
  assert.equal(state.chopper.active, false);

  const inbound = stepPursuitTactics(state, {
    dt: 0.5,
    heatLevel: 4,
    playerX: 10,
    playerZ: 20,
    playerYaw: 0,
    playerSpeed: 26,
    spotted: true,
    shelter: 0,
    headlightsOff: false,
    roadName: 'Malibu Pier',
    aheadRoadPoint: null,
    nearestCopDistance: 18,
    rng: rng.next,
  });
  assert.equal(state.chopper.active, true);
  assert.equal(state.chopper.locked, true);
  assert.equal(inbound.chopperSpotted, true);
  assert.ok(inbound.events.includes('chopper-inbound'));
  assert.ok(inbound.events.includes('pit-engage'));

  const rotorBefore = state.chopper.rotorAngle;
  const orbitBefore = state.chopper.orbitAngle;
  const second = stepPursuitTactics(state, {
    dt: 0.5,
    heatLevel: 4,
    playerX: 10,
    playerZ: 33,
    playerYaw: 0,
    playerSpeed: 26,
    spotted: true,
    shelter: 0,
    headlightsOff: false,
    roadName: 'Malibu Pier',
    aheadRoadPoint: null,
    rng: rng.next,
  });
  assert.equal(second.events.includes('chopper-inbound'), false);
  assert.ok(state.chopper.rotorAngle > rotorBefore);
  assert.ok(state.chopper.orbitAngle > orbitBefore);

  const sheltered = stepPursuitTactics(state, {
    dt: 0.5,
    heatLevel: 5,
    playerX: 10,
    playerZ: 33,
    playerYaw: 0,
    playerSpeed: 1,
    spotted: false,
    shelter: 0.7,
    headlightsOff: true,
    roadName: 'Malibu Pier',
    aheadRoadPoint: null,
    rng: rng.next,
  });
  assert.equal(state.chopper.active, true);
  assert.equal(state.chopper.locked, false);
  assert.equal(sheltered.chopperSpotted, false);
  assert.equal(sheltered.stealthActive, true);
  assert.ok(sheltered.evadeScale > 1.8);

  stepPursuitTactics(state, {
    dt: 0.5,
    heatLevel: 0,
    playerX: 10,
    playerZ: 33,
    playerYaw: 0,
    playerSpeed: 0,
    spotted: false,
    shelter: 0,
    headlightsOff: false,
    roadName: 'Malibu Pier',
    aheadRoadPoint: null,
  });
  assert.equal(state.chopper.active, false);
  assert.equal(state.roadblocks.length, 0);
  assert.equal(state.lkp.active, false);
});

test('formatDispatchCallout formats every event and resetPursuitTactics restores clean defaults', () => {
  const allEvents: readonly PursuitTacticEvent[] = [
    'roadblock-ahead',
    'spike-hit',
    'chopper-inbound',
    'stealth-evade',
    'lkp-lost',
    'pit-engage',
  ];
  for (const event of allEvents) {
    const line = formatDispatchCallout(event, 'Kanan Dume Rd', 4);
    assert.ok(line.length > 10);
    assert.ok(line.includes('Kanan Dume Rd'));
    const fallback = formatDispatchCallout(event, '   ', 3);
    assert.ok(fallback.includes('Coast Highway'));
  }

  const state = createPursuitTactics();
  stepPursuitTactics(state, {
    dt: 0.5,
    heatLevel: 4,
    playerX: 0,
    playerZ: 0,
    playerYaw: 0,
    playerSpeed: 20,
    spotted: true,
    shelter: 0,
    headlightsOff: false,
    roadName: 'Civic Center Way',
    aheadRoadPoint: { x: 0, z: 120, yaw: 0 },
  });
  assert.equal(state.roadblocks.length, 1);
  assert.equal(state.chopper.active, true);
  resetPursuitTactics(state);
  assert.equal(state.roadblocks.length, 0);
  assert.equal(state.chopper.active, false);
  assert.equal(state.lkp.active, false);
  assert.equal(state.dispatchLine, null);
  assert.equal(state.dispatchTone, null);
  assert.equal(state.nextRoadblockId, 1);
});

test('onFoot walking across a spike strip does not trigger spike-hit and dispatchToneFor maps all events', () => {
  assert.equal(dispatchToneFor('spike-hit'), 'alert');
  assert.equal(dispatchToneFor('roadblock-ahead'), 'alert');
  assert.equal(dispatchToneFor('pit-engage'), 'alert');
  assert.equal(dispatchToneFor('chopper-inbound'), 'chopper');
  assert.equal(dispatchToneFor('stealth-evade'), 'stealth');
  assert.equal(dispatchToneFor('lkp-lost'), 'info');

  const state = createPursuitTactics();
  stepPursuitTactics(state, {
    dt: 0.1, heatLevel: 3, playerX: 0, playerZ: 0, playerYaw: 0, playerSpeed: 18,
    spotted: true, shelter: 0, headlightsOff: false, roadName: 'PCH',
    aheadRoadPoint: { x: 0, z: 80, yaw: 0 },
  });
  assert.equal(state.roadblocks.length, 1);
  const footRes = stepPursuitTactics(state, {
    dt: 0.1, heatLevel: 3, playerPrevX: 0, playerPrevZ: 78, playerX: 0, playerZ: 82, playerYaw: 0, playerSpeed: 4,
    spotted: true, shelter: 0, headlightsOff: false, roadName: 'PCH', aheadRoadPoint: null, onFoot: true,
  });
  assert.equal(footRes.spikeHit, null);
  assert.equal(state.roadblocks[0]?.spikeStripActive, true);
});

test('stepPolice wires roadblock spike puncture onto chassis wheels, stealth evasion bonus, and chopper spotting', () => {
  const world = createWorld().malibu;
  const police = createPolice(world);
  const car = createCar(world.loopTrack);
  car.structure = createChassis('coupe');
  const road = world.roads[0];
  assert.ok(road);
  const s0 = road.samples[10];
  assert.ok(s0);
  car.x = s0.x;
  car.z = s0.z;
  car.yaw = Math.atan2(s0.tx, s0.tz);
  car.speed = 20;
  police.heat.level = 3;
  police.heat.points = 12;

  police.tactics.roadblocks.push({
    id: 1, x: car.x + Math.sin(car.yaw) * 4, z: car.z + Math.cos(car.yaw) * 4, yaw: car.yaw,
    roadName: road.name, halfWidth: 5, spikeOffset: 0, spikeHalfLength: 3.1, spikeHalfWidth: 0.42,
    age: 0, lifetime: 55, spikeStripActive: true, announced: true,
  });
  police.tactics.hasPlayerPos = true;
  police.tactics.lastPlayerX = car.x;
  police.tactics.lastPlayerZ = car.z;

  car.x += Math.sin(car.yaw) * 8;
  car.z += Math.cos(car.yaw) * 8;
  const evts = stepPolice(police, world, car, 0.1, () => 0.5, 0, false, undefined, { shelter: 0, headlightsOff: false });
  assert.ok(evts.some((e) => e.kind === 'spike-hit' && e.count >= 2), 'crossing active spike strip should puncture tyres');
  assert.ok(evts.some((e) => e.kind === 'dispatch' && e.tone === 'alert'), 'spike-hit should emit alert dispatch callout');
  assert.ok(car.structure.wheels.some((w) => w.punctured), 'car chassis wheels should be punctured');

  police.cops.length = 0;
  police.heat.evadeSeconds = 0;
  car.speed = 0;
  stepPolice(police, world, car, 1.0, () => 0.5, 0, false, undefined, { shelter: 0.9, headlightsOff: true });
  assert.ok(police.heat.evadeSeconds > 1.5, `stealth shelter + lights off should boost evasion speed, got ${police.heat.evadeSeconds}`);
  assert.equal(police.tactics.stealthActive, true);
});
