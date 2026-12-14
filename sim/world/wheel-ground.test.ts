import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCar, type CarInput } from '../car.ts';
import { createChassis } from '../chassis.ts';
import { DT } from '../clock.ts';
import { createAir, placeCar, stepFreeCar, type Air } from './drive.ts';
import { MALIBU } from './malibu.ts';
import { roadSample, type Road } from './roads.ts';
import { TOWN } from './town.ts';
import { carGroundAt, sampleCurbs, WHEEL_GROUND, type WheelHeights } from './wheel-ground.ts';
import { VEHICLES, type VehicleKind } from './vehicle-contact.ts';
import { buildWorld, groundHeight, stepBreakableProps } from './world.ts';

const world = buildWorld(MALIBU);
const CRUISE: CarInput = { throttle: 0.3, brake: 0, steer: 0, handbrake: false, boost: false };

function street(): Road {
  const road = world.roads.find((candidate) => candidate.id === 'street-120');
  assert.ok(road);
  return road;
}

function frame(s: number, lateral: number) {
  const road = street();
  const sample = roadSample(road, Math.round(s / road.spacing));
  return { x: sample.x + sample.nx * lateral, z: sample.z + sample.nz * lateral, yaw: Math.atan2(sample.tx, sample.tz), nx: sample.nx, nz: sample.nz, road };
}

function launch(lateral: number, angle: number, speed: number, along = 60) {
  const start = frame(along, lateral);
  const car = createCar(world.loopTrack);
  const air = createAir();
  const towardRight = Math.sign(Math.sin(start.yaw) * start.nz - Math.cos(start.yaw) * start.nx) || 1;
  placeCar(car, air, start.x, start.z, start.yaw - towardRight * angle);
  Object.assign(car, { vx: Math.sin(car.yaw) * speed, vz: Math.cos(car.yaw) * speed, speed, forwardSpeed: speed });
  return { car, air };
}

test('each wheel samples its own curb height so a car astride the curb rolls toward the road', () => {
  const road = street();
  const { x, z, yaw } = frame(60, road.halfWidth + 0.2);
  const heights: WheelHeights = [0, 0, 0, 0];
  sampleCurbs(world, x, z, yaw, heights);
  const [frontLeft, frontRight, rearLeft, rearRight] = heights;
  assert.ok(Math.abs(frontLeft - frontRight) > 0.1 || Math.abs(rearLeft - rearRight) > 0.1);
  assert.ok(Math.abs(frontLeft - rearLeft) < 0.02 && Math.abs(frontRight - rearRight) < 0.02);
  assert.ok(Math.max(...heights) <= TOWN.curbHeight + 1e-6);
  assert.equal(carGroundAt(world, x, z), TOWN.curbHeight);
  const onWalk = frame(60, road.halfWidth + 2);
  assert.ok(carGroundAt(world, onWalk.x, onWalk.z) > 0.1);
  assert.equal(groundHeight(world, onWalk.x, onWalk.z), 0);
});

test('mounting a curb lifts, pitches and rolls the body and jolts the car', () => {
  const road = street();
  const openCurb = 426;
  const { car, air } = launch(road.halfWidth - 3, 0.5, 12, openCurb);
  let peakLift = 0, nosePitch = 0, peakRoll = 0, strike = 0, scrubbed = false;
  for (let i = 0; i < 120; i++) {
    const before = car.speed;
    stepFreeCar(car, air, CRUISE, world, DT);
    peakLift = Math.max(peakLift, air.curb);
    nosePitch = Math.min(nosePitch, air.curbPitch);
    peakRoll = Math.max(peakRoll, Math.abs(air.roll));
    if (air.curbStrike > 0) {
      strike = Math.max(strike, air.curbStrike);
      scrubbed ||= car.speed < before;
    }
    assert.equal(air.airborne, false);
  }
  assert.ok(peakLift > 0.1, `lift ${peakLift}`);
  assert.ok(nosePitch < -0.02, `pitch ${nosePitch}`);
  assert.ok(peakRoll > 0.02, `roll ${peakRoll}`);
  assert.ok(strike > 1.5, `strike ${strike}`);
  assert.ok(scrubbed);
  assert.ok(Math.abs(air.y - air.curb - groundHeight(world, car.x, car.z)) < 1e-9);
});

test('dropping off the curb thumps the suspension and settles the body back on the road', () => {
  const road = street();
  const { car, air } = launch(road.halfWidth + 2, -0.5, 10);
  stepFreeCar(car, air, CRUISE, world, DT);
  air.curb = air.wheels.reduce((sum, height) => sum + height, 0) / 4;
  let thump = 0;
  for (let i = 0; i < 150; i++) {
    stepFreeCar(car, air, CRUISE, world, DT);
    thump = Math.max(thump, air.landed);
  }
  assert.ok(thump > 1, `thump ${thump}`);
  assert.ok(air.curb < 0.01, `curb ${air.curb}`);
  assert.equal(air.airborne, false);
});

test('clipping the curb at speed never launches the car', () => {
  const road = street();
  for (const speed of [25, 40]) {
    const { car, air } = launch(road.halfWidth - 2.2, 0.12, speed);
    let dropped = 0;
    for (let i = 0; i < 90; i++) {
      stepFreeCar(car, air, { ...CRUISE, steer: i < 20 ? 0 : 0.6 }, world, DT);
      assert.equal(air.airborne, false, `speed ${speed} tick ${i}`);
      dropped = Math.max(dropped, air.landed);
      assert.ok(air.curb <= WHEEL_GROUND.maxLift);
    }
    assert.ok(air.y < 0.5);
    assert.ok(dropped <= Math.sqrt(2 * WHEEL_GROUND.thumpGravity * TOWN.curbHeight), `drop ${dropped}`);
  }
});

function run(): string {
  const track = buildWorld(MALIBU);
  const road = street();
  const { car, air } = launch(road.halfWidth - 3, 0.5, 14);
  const trace: number[] = [];
  for (let i = 0; i < 240; i++) {
    stepFreeCar(car, air, { ...CRUISE, steer: i > 100 ? -0.4 : 0 }, track, DT);
    stepBreakableProps(track, DT);
    trace.push(car.x, car.z, air.y, air.pitch, air.roll, car.impact);
  }
  return snapshot(air, trace);
}

function snapshot(air: Air, trace: readonly number[]): string {
  return `${trace.join(',')}|${air.wheels.join(',')}`;
}

test('two identical curb runs produce identical traces', () => {
  assert.equal(run(), run());
});

const KINDS: readonly VehicleKind[] = ['coupe', 'gt', 'suv', 'supercar', 'sedan', 'cruiser', 'ambulance'];
const OPEN_CURB = 426;
const bare = { ...world, obstacleCells: new Map(), lampCells: new Map(), blockCells: new Map() };

function crossCurb(kind: VehicleKind, speed: number, angle: number, slide: number) {
  const { car, air } = launch(street().halfWidth - (slide ? 1.7 : 3), angle, speed, OPEN_CURB);
  car.structure = createChassis(kind);
  const course = car.yaw;
  car.yaw += slide;
  const before = { x: car.x, z: car.z };
  let strikes = 0, kept = 1, lift = 0, impact = 0, grounded = true, yawKick = 0;
  for (let i = 0; i < 240; i++) {
    const entry = Math.hypot(car.vx, car.vz);
    const spin = car.yawRate;
    stepFreeCar(car, air, { ...CRUISE, handbrake: slide !== 0 && speed > 10 }, bare, DT);
    if (air.curbStrike > 0) {
      strikes++;
      kept *= Math.hypot(car.vx, car.vz) / entry;
      yawKick = Math.max(yawKick, Math.abs(car.yawRate - spin));
    }
    lift = Math.max(lift, air.curb);
    impact = Math.max(impact, car.impact);
    grounded &&= !air.airborne;
    if (Math.hypot(car.x - before.x, car.z - before.z) > 9) break;
  }
  const along = (car.x - before.x) * Math.sin(course) + (car.z - before.z) * Math.cos(course);
  return { car, strikes, kept, lift, impact, grounded, along, yawKick };
}

test('curbs never damage a car or bend a wheel, head-on, shallow or sideways in a drift, at any speed', () => {
  for (const kind of KINDS) {
    const top = VEHICLES[kind].boostTopSpeed;
    for (const speed of [6, 14, 25, 40, top]) {
      for (const [angle, slide] of [[Math.PI / 2, 0], [0.5, 0], [Math.PI / 2, Math.PI / 2], [1, -1.2]] as const) {
        const label = JSON.stringify({ kind, speed, angle, slide });
        const { car, strikes, kept, lift, impact, grounded, yawKick } = crossCurb(kind, speed, angle, slide);
        assert.ok(strikes > 0, `${label} never met the curb`);
        assert.equal(car.damage, 0, `${label} took damage ${car.damage}`);
        assert.equal(impact, 0, `${label} felt a crash of ${impact}`);
        assert.ok(car.structure?.wheels.every((wheel) => wheel.toe === 0 && !wheel.punctured), `${label} bent a wheel`);
        assert.equal(car.structure?.hitCount, 0, label);
        assert.ok(grounded, `${label} was launched`);
        assert.ok(lift > 0.03 && lift < WHEEL_GROUND.maxLift, `${label} lift ${lift}`);
        assert.ok(kept > (slide ? 0.8 : 0.9), `${label} kept ${kept}`);
        assert.ok(yawKick < 1, `${label} tripped by ${yawKick}`);
      }
    }
  }
});
