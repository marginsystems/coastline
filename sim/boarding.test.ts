import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BTN } from './input.ts';
import { beginBoarding, BOARDING, stepVehicleTransition } from './boarding.ts';
import type { SimEvent } from './combat.ts';
import { guidedRoute } from './door-route.ts';
import { createPlayerState, MOVE } from './player.ts';
import { carLocalToWorld, doorWorld, driverDoorWorld, driverSeatWorld, spawnVehicles } from './vehicles.ts';
import { createWorld } from './world.ts';

test('exiting onto an elevated roof preserves m.exitY instead of dropping through the vehicle to ground', () => {
  const world = createWorld();
  const vehicles = spawnVehicles(world.map.vehicleSpawns, world);
  const car = vehicles[0];
  assert.ok(car);
  const ground = world.groundAt(car.car.x, car.car.z);
  const roofY = ground + 1.5;

  const p = createPlayerState(car.car.x, ground, car.car.z, car.car.yaw);
  p.mode = {
    kind: 'exiting-vehicle',
    vehicleId: car.id,
    progress: 0.98,
    duration: MOVE.exitSeconds,
    exitX: car.car.x,
    exitY: roofY,
    exitZ: car.car.z,
  };
  const events: SimEvent[] = [];
  stepVehicleTransition(1, p, vehicles, world, 0.1, events);
  assert.equal(p.mode.kind, 'on-foot');
  assert.ok(p.y >= roofY - 1e-4, `expected roof exit elevation ${roofY}, got ${p.y}`);
  assert.ok(events.some((e) => e.kind === 'exit-vehicle'));
});

test('entering a vehicle aborts cleanly to on-foot if another driver claims it mid-approach', () => {
  const world = createWorld();
  const vehicles = spawnVehicles(world.map.vehicleSpawns, world);
  const car = vehicles[0];
  assert.ok(car);
  car.driverId = 2;
  car.reservedBy = 1;

  const p = createPlayerState(car.car.x + 2, world.groundAt(car.car.x + 2, car.car.z), car.car.z, 0);
  p.mode = {
    kind: 'entering-vehicle',
    vehicleId: car.id,
    phase: 'approach',
    progress: 0.3,
    duration: 0.4,
    retreat: false, seat: { ...driverSeatWorld(car), yaw: car.car.yaw },
    path: [], remaining: 0, open: false, held: 0,
    startYaw: 0,
    doorX: car.car.x + 1.5,
    doorY: p.y,
    doorZ: car.car.z,
    side: 1, cross: 0,
  };
  const events: SimEvent[] = [];
  stepVehicleTransition(1, p, vehicles, world, 1 / 60, events);
  assert.equal(p.mode.kind, 'on-foot');
  assert.equal(car.driverId, 2);
  assert.equal(car.reservedBy, null);
  assert.equal(events.length, 0);
});

test('exiting a vehicle resets stale sky or ground pitch to horizon level', () => {
  const world = createWorld();
  const vehicles = spawnVehicles(world.map.vehicleSpawns, world);
  const car = vehicles[0];
  assert.ok(car);
  const ground = world.groundAt(car.car.x, car.car.z);

  const p = createPlayerState(car.car.x, ground, car.car.z, car.car.yaw);
  p.pitch = 1.2;
  p.mode = {
    kind: 'exiting-vehicle',
    vehicleId: car.id,
    progress: 0.95,
    duration: MOVE.exitSeconds,
    exitX: car.car.x + 1.6,
    exitY: ground,
    exitZ: car.car.z,
  };
  const events: SimEvent[] = [];
  stepVehicleTransition(1, p, vehicles, world, 0.1, events);
  assert.equal(p.mode.kind, 'on-foot');
  assert.equal(p.pitch, MOVE.exitPitch);
  assert.ok(events.some((e) => e.kind === 'exit-vehicle'));
});

test('driver-side exit waits for door swing before stepping out and arcs aft behind the open door blade', () => {
  const world = createWorld();
  const vehicles = spawnVehicles(world.map.vehicleSpawns, world);
  const car = vehicles[0];
  assert.ok(car);
  car.car.yaw = 0;
  const seat = driverSeatWorld(car);
  const ground = world.groundAt(car.car.x + 1.68, car.car.z - 0.1);
  const p = createPlayerState(seat.x, seat.y, seat.z, car.car.yaw);
  p.mode = {
    kind: 'exiting-vehicle',
    vehicleId: car.id,
    progress: 0,
    duration: MOVE.exitSeconds,
    exitX: car.car.x + 1.68,
    exitY: ground,
    exitZ: car.car.z - 0.1,
  };
  const events: SimEvent[] = [];
  stepVehicleTransition(1, p, vehicles, world, MOVE.exitSeconds * 0.2, events);
  assert.ok(Math.hypot(p.x - seat.x, p.z - seat.z) < 1e-4, 'driver stays inside cabin while door swings open');

  p.mode = {
    kind: 'exiting-vehicle',
    vehicleId: car.id,
    progress: BOARDING.exitSlideStart + (1 - BOARDING.exitSlideStart) * 0.5 - 0.01,
    duration: MOVE.exitSeconds,
    exitX: car.car.x + 1.68,
    exitY: ground,
    exitZ: car.car.z - 0.1,
  };
  stepVehicleTransition(1, p, vehicles, world, MOVE.exitSeconds * 0.01, events);
  const straightMidZ = (seat.z + (car.car.z - 0.1)) * 0.5;
  assert.ok(p.z < straightMidZ - 0.2, `expected aft door-clearance arc below ${straightMidZ}, got ${p.z}`);

  const pRoof = createPlayerState(seat.x, seat.y, seat.z, car.car.yaw);
  pRoof.mode = {
    kind: 'exiting-vehicle',
    vehicleId: car.id,
    progress: 0,
    duration: MOVE.exitSeconds,
    exitX: car.car.x,
    exitY: ground + 1.5,
    exitZ: car.car.z,
  };
  stepVehicleTransition(1, pRoof, vehicles, world, MOVE.exitSeconds * 0.18, events);
  assert.ok(pRoof.y > seat.y + 0.05, 'roof exit starts lifting immediately without waiting for driver door swing');
});

test('runs around the bodywork at a bounded pace from either end or side of a rotated car', () => {
  const world = createWorld();
  const [v] = spawnVehicles(world.map.vehicleSpawns, world);
  assert.ok(v);
  const flat = { ...world, groundAt: () => 0, blockedAt: () => null, isDeepWater: () => false };
  v.car.yaw = 0.74;
  v.air.y = 0;
  let fastest = 0;
  for (let i = 0; i < 8; i++) {
    const start = carLocalToWorld(v.car, 0, Math.cos(i * Math.PI / 4) * 3, 0, Math.sin(i * Math.PI / 4) * 3.9);
    const p = createPlayerState(start.x, 0, start.z, 0);
    const events: SimEvent[] = [];
    v.driverId = null;
    assert.ok(beginBoarding(1, p, v, [v], flat, 0));
    for (let tick = 0; tick < 1200 && p.mode.kind === 'entering-vehicle'; tick++) {
      const { x, z } = p;
      const walking = p.mode.phase === 'approach';
      stepVehicleTransition(1, p, [v], flat, 1 / 120, events);
      if (!walking) continue;
      fastest = Math.max(fastest, Math.hypot(p.x - x, p.z - z) * 120);
      const dx = p.x - v.car.x, dz = p.z - v.car.z;
      const c = Math.cos(v.car.yaw), s = Math.sin(v.car.yaw);
      assert.ok(Math.abs(dx * c - dz * s) > 1.3 || Math.abs(dx * s + dz * c) > 2.6);
      assert.ok(Math.hypot(p.x - x, p.z - z) <= MOVE.approachSpeed / 120 + 1e-6);
      if (p.mode.phase === 'board') {
        const door = doorWorld(v, flat, p.mode.side);
        assert.ok(Math.hypot(p.x - door.x, p.z - door.z) < 0.01);
      }
    }
    assert.equal(v.driverId, 1);
    assert.equal(events.length, 1);
  }
  assert.ok(fastest > 4.8);
});

test('release and re-press, direction change, or a newly blocked path cancels guidance and releases the seat', () => {
  const world = createWorld();
  const [v] = spawnVehicles(world.map.vehicleSpawns, world);
  assert.ok(v);
  const start = carLocalToWorld(v.car, 0, -2, 0, 0);
  const flat = { ...world, groundAt: () => 0, isDeepWater: () => false };
  const box = { minX: start.x - 1, minY: 0, minZ: start.z - 1, maxX: start.x + 1, maxY: 2, maxZ: start.z + 1 };
  for (const buttons of [[BTN.FWD, BTN.RIGHT], [BTN.FWD, 0, BTN.FWD], [BTN.FWD, BTN.JUMP_P], [BTN.FWD, -1]]) {
    const p = createPlayerState(start.x, 0, start.z, 0);
    flat.blockedAt = () => null;
    assert.ok(beginBoarding(1, p, v, [v], flat, BTN.FWD));
    for (const b of buttons) {
      assert.equal(p.mode.kind, 'entering-vehicle');
      if (b === -1) flat.blockedAt = () => box;
      stepVehicleTransition(1, p, [v], flat, 1 / 120, [], { b: Math.max(0, b), yaw: 1, pitch: 0 });
    }
    assert.equal(p.mode.kind, 'on-foot');
    assert.equal(v.reservedBy, null);
    assert.equal(p.vx, 0);
  }
});

test('an already-open door skips the handle reach and starts the seat motion immediately', () => {
  const world = createWorld();
  const [v] = spawnVehicles(world.map.vehicleSpawns, world);
  assert.ok(v);
  const door = driverDoorWorld(v, world);
  const p = createPlayerState(door.x, door.y, door.z, v.car.yaw - Math.PI / 2);
  v.doorHold = 1;
  assert.ok(beginBoarding(1, p, v, [v], world, 0));
  stepVehicleTransition(1, p, [v], world, 1 / 60, []);
  assert.ok(p.mode.kind === 'entering-vehicle' && p.mode.phase === 'board');
  assert.ok(p.mode.duration < MOVE.boardSeconds);
  stepVehicleTransition(1, p, [v], world, 0.12, []);
  assert.ok(Math.hypot(p.x - door.x, p.z - door.z) > 0.02);
});

test('losing the car or moving during the seat motion reverses through the doorway without a jump', () => {
  const world = createWorld();
  const [v] = spawnVehicles(world.map.vehicleSpawns, world);
  assert.ok(v);
  const door = driverDoorWorld(v, world);
  for (const wreck of [true, false]) {
    v.hp = 100;
    v.doorHold = 0;
    const p = createPlayerState(door.x, door.y, door.z, v.car.yaw - Math.PI / 2);
    assert.ok(beginBoarding(1, p, v, [v], world, 0));
    const events: SimEvent[] = [];
    for (let i = 0; i < 140; i++) stepVehicleTransition(1, p, [v], world, 1 / 120, events);
    assert.ok(Math.hypot(p.x - door.x, p.z - door.z) > 0.65);
    if (wreck) v.hp = 0;
    for (let i = 0; i < 120 && p.mode.kind === 'entering-vehicle'; i++) {
      const { x, z } = p;
      const b = !wreck && !i ? BTN.LEFT : 0;
      stepVehicleTransition(1, p, [v], world, 1 / 120, events, { b, yaw: 0, pitch: 0 });
      assert.ok(Math.hypot(p.x - x, p.z - z) < 0.03);
    }
    assert.equal(p.mode.kind, 'on-foot');
    assert.equal(v.reservedBy, null);
    assert.equal(v.driverId, null);
    assert.equal(events.length, 0);
    assert.ok(Math.hypot(p.x - door.x, p.z - door.z) < 0.001);
  }
});

test('boarding approach finishes cleanly even when remaining distance rounds down to zero before the final waypoint', () => {
  const world = createWorld();
  const [v] = spawnVehicles(world.map.vehicleSpawns, world);
  assert.ok(v);
  const door = driverDoorWorld(v, world);
  const p = createPlayerState(door.x + 0.08, door.y, door.z, v.car.yaw - Math.PI / 2);
  v.reservedBy = 1;
  p.mode = {
    kind: 'entering-vehicle',
    vehicleId: v.id,
    phase: 'approach',
    progress: 0.99,
    duration: 0.2,
    retreat: false,
    seat: { ...driverSeatWorld(v), yaw: v.car.yaw },
    path: [{ x: door.x, z: door.z }],
    remaining: 0,
    open: false,
    held: 0,
    startYaw: p.yaw,
    doorX: door.x,
    doorY: door.y,
    doorZ: door.z,
    side: 1, cross: 0,
  };
  const events: SimEvent[] = [];
  for (let i = 0; i < 30 && p.mode.kind === 'entering-vehicle' && p.mode.phase === 'approach'; i++) {
    stepVehicleTransition(1, p, [v], world, 1 / 60, events);
  }
  assert.ok(p.mode.kind === 'entering-vehicle' && p.mode.phase === 'board');
});

test('guidedRoute avoids redundant edge checks on dense unreachable graphs', () => {
  const start = { x: 0, z: 0 };
  const goal = { x: 0, z: 5 };
  const nodes = [goal];
  for (let i = 0; i < 12; i++) nodes.push({ x: (i % 2 ? 2 : -2) * (1 + i * 0.1), z: i * 0.4 });
  let calls = 0;
  const route = guidedRoute(start, goal, nodes, (a, b) => {
    calls++;
    return a !== goal && b !== goal;
  });
  assert.equal(route, null);
  assert.ok(calls <= 60, `expected bounded memoized checks, got ${calls}`);
});

test('boarding approach tracks a slowly moving car instead of cancelling past 12cm drift', () => {
  const world = createWorld();
  const [v] = spawnVehicles(world.map.vehicleSpawns, world);
  assert.ok(v);
  const flat = { ...world, groundAt: () => 0, blockedAt: () => null, isDeepWater: () => false };
  v.car.yaw = 0;
  v.air.y = 0;
  v.car.vx = 0;
  v.car.vz = 2.4;
  v.car.speed = 2.4;
  v.car.forwardSpeed = 2.4;
  const startDoor = driverDoorWorld(v, flat);
  const p = createPlayerState(startDoor.x + 1.8, 0, startDoor.z, 0);
  const events: SimEvent[] = [];
  assert.equal(beginBoarding(1, p, v, [v], flat, 0, events), true);
  assert.equal(p.mode.kind, 'entering-vehicle');
  let drifted = 0;
  for (let tick = 0; tick < 360 && p.mode.kind === 'entering-vehicle'; tick++) {
    if (p.mode.phase === 'approach' && tick < 20) {
      v.car.z += 0.03;
      drifted += 0.03;
    }
    stepVehicleTransition(1, p, [v], flat, 1 / 60, events);
  }
  assert.ok(drifted > 0.5, `expected significant car drift during approach, got ${drifted.toFixed(2)}`);
  assert.equal(p.mode.kind, 'driving');
  assert.equal(v.driverId, 1);
  assert.equal(events.length, 1);
});

test('staged carjacking keeps driver seated on approach, pulls driver out during eject, then seats player', () => {
  const world = createWorld();
  const [v] = spawnVehicles(world.map.vehicleSpawns, world);
  assert.ok(v);
  const flat = { ...world, groundAt: () => 0, blockedAt: () => null, isDeepWater: () => false };
  v.car.yaw = 0;
  v.air.y = 0;
  const door = driverDoorWorld(v, flat);
  const seat = driverSeatWorld(v);
  const p = createPlayerState(door.x + 1.5, 0, door.z, 0);
  const occ = {
    kind: 'citizen' as const, sourceId: 91, seed: 42,
    x: seat.x, y: seat.y, z: seat.z, yaw: 0, progress: 0, committed: false,
  };
  let ejectStarts = 0;
  let ejectCompletes = 0;
  let sawEjectPhase = false;
  let sawBoardWithOpenDoor = false;
  const hooks = {
    onEjectStart() { ejectStarts++; },
    onEjectComplete() { ejectCompletes++; },
  };
  const events: SimEvent[] = [];
  assert.equal(beginBoarding(1, p, v, [v], flat, 0, events, occ), true);
  assert.equal(ejectStarts, 0);
  assert.equal(ejectCompletes, 0);

  for (let tick = 0; tick < 360 && p.mode.kind === 'entering-vehicle'; tick++) {
    stepVehicleTransition(1, p, [v], flat, 1 / 60, events, undefined, hooks);
    if (p.mode.kind === 'entering-vehicle' && p.mode.phase === 'eject') {
      sawEjectPhase = true;
      assert.equal(ejectStarts, 1);
      assert.equal(ejectCompletes, 0);
    }
    if (p.mode.kind === 'entering-vehicle' && p.mode.phase === 'board') {
      sawBoardWithOpenDoor = p.mode.open;
      assert.equal(ejectCompletes, 1);
    }
  }
  assert.equal(sawEjectPhase, true);
  assert.equal(sawBoardWithOpenDoor, true);
  assert.equal(ejectStarts, 1);
  assert.equal(ejectCompletes, 1);
  assert.equal(occ.committed, true);
  assert.ok(Math.hypot(occ.x - seat.x, occ.z - seat.z) > 1.5, 'occupant must be pulled clear of seat');
  assert.equal(p.mode.kind, 'driving');
  assert.equal(v.driverId, 1);
});

test('boards through whichever door is closer and always finishes in the driver seat', () => {
  const world = createWorld();
  const [v] = spawnVehicles(world.map.vehicleSpawns, world);
  assert.ok(v);
  const flat = { ...world, groundAt: () => 0, blockedAt: () => null, isDeepWater: () => false };
  v.car.yaw = 0.4;
  v.air.y = 0;
  for (const side of [1, -1] as const) {
    v.driverId = null;
    v.reservedBy = null;
    const start = carLocalToWorld(v.car, 0, side * 2.8, 0, -0.6);
    const p = createPlayerState(start.x, 0, start.z, 0);
    const events: SimEvent[] = [];
    assert.ok(beginBoarding(1, p, v, [v], flat, 0));
    assert.ok(p.mode.kind === 'entering-vehicle');
    assert.equal(p.mode.side, side);
    let boardYaw: number | null = null;
    let crossTicks = 0;
    for (let tick = 0; tick < 1200 && p.mode.kind === 'entering-vehicle'; tick++) {
      const { x, z } = p;
      stepVehicleTransition(1, p, [v], flat, 1 / 120, events);
      assert.ok(Math.hypot(p.x - x, p.z - z) < 0.06);
      if (boardYaw === null && p.mode.kind === 'entering-vehicle' && p.mode.phase === 'board') boardYaw = p.yaw;
      if (p.mode.kind === 'entering-vehicle' && p.mode.cross > 0) crossTicks++;
    }
    assert.ok(side > 0 ? crossTicks === 0 : crossTicks >= BOARDING.crossSeatSeconds * 120 - 2);
    assert.ok(boardYaw !== null);
    const inward = v.car.yaw - side * Math.PI / 2;
    assert.ok(Math.abs(Math.atan2(Math.sin(boardYaw - inward), Math.cos(boardYaw - inward))) < 0.05);
    assert.equal(p.mode.kind, 'driving');
    assert.equal(v.driverId, 1);
    const seat = driverSeatWorld(v);
    assert.ok(Math.hypot(p.x - seat.x, p.z - seat.z) < 0.01);
    assert.equal(events.filter((e) => e.kind === 'enter-vehicle').length, 1);
  }
});

test('a blocked driver door sends the player around to the passenger door', () => {
  const world = createWorld();
  const [v] = spawnVehicles(world.map.vehicleSpawns, world);
  assert.ok(v);
  v.car.yaw = -0.3;
  v.air.y = 0;
  const c = Math.cos(v.car.yaw), s = Math.sin(v.car.yaw);
  const wall = { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 2, maxZ: 0 };
  const flat = {
    ...world, groundAt: () => 0, isDeepWater: () => false,
    blockedAt: (x: number, _y: number, z: number) => {
      const dx = x - v.car.x, dz = z - v.car.z;
      const lateral = dx * c - dz * s, forward = dz * c + dx * s;
      return lateral > 1.15 && lateral < 4 && Math.abs(forward) < 3.5 ? wall : null;
    },
  };
  const start = carLocalToWorld(v.car, 0, 0.6, 0, 4.2);
  const p = createPlayerState(start.x, 0, start.z, 0);
  assert.ok(beginBoarding(1, p, v, [v], flat, 0));
  assert.ok(p.mode.kind === 'entering-vehicle');
  assert.equal(p.mode.side, -1);
  for (let tick = 0; tick < 1200 && p.mode.kind === 'entering-vehicle'; tick++) stepVehicleTransition(1, p, [v], flat, 1 / 120, []);
  assert.equal(p.mode.kind, 'driving');
  assert.equal(v.driverId, 1);
});

test('moving away mid-slide backs out across the seats and through the passenger door without a jump', () => {
  const world = createWorld();
  const [v] = spawnVehicles(world.map.vehicleSpawns, world);
  assert.ok(v);
  const flat = { ...world, groundAt: () => 0, blockedAt: () => null, isDeepWater: () => false };
  v.car.yaw = 1.1;
  v.air.y = 0;
  const start = carLocalToWorld(v.car, 0, -2.8, 0, -0.6);
  const p = createPlayerState(start.x, 0, start.z, 0);
  assert.ok(beginBoarding(1, p, v, [v], flat, 0));
  for (let tick = 0; tick < 1200; tick++) {
    stepVehicleTransition(1, p, [v], flat, 1 / 120, []);
    if (p.mode.kind === 'entering-vehicle' && p.mode.cross > 0.5) break;
  }
  assert.ok(p.mode.kind === 'entering-vehicle' && p.mode.cross > 0.5);
  const events: SimEvent[] = [];
  for (let tick = 0; tick < 600 && p.mode.kind === 'entering-vehicle'; tick++) {
    const { x, z } = p;
    stepVehicleTransition(1, p, [v], flat, 1 / 120, events, { b: tick === 0 ? BTN.LEFT : 0, yaw: 0, pitch: 0 });
    assert.ok(Math.hypot(p.x - x, p.z - z) < 0.06);
  }
  assert.equal(p.mode.kind, 'on-foot');
  assert.equal(v.driverId, null);
  assert.equal(v.reservedBy, null);
  assert.equal(events.length, 0);
  const door = doorWorld(v, flat, -1);
  assert.ok(Math.hypot(p.x - door.x, p.z - door.z) < 0.001);
});
