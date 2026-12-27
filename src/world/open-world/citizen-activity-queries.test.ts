import assert from 'node:assert/strict';
import { test } from 'node:test';
import { vehicleSeatLayout } from '../../../sim/vehicle-catalog.ts';
import { encodeCitizenTuple } from '../../../sim/world/citizen-sync.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { buildCitizenActivity } from './citizen-activity.ts';
import { CITIZEN_RIG } from './citizen-vehicle-state.ts';

const world = buildWorld(MALIBU);
const SHOT = { minute: 500, x: 30, z: 40, range: 20, tick: 0.05, body: 1.0, head: 1.68 } as const;

function walkerInTheStreet() {
  const activity = buildCitizenActivity(world, async () => {});
  activity.setOnline(true);
  let elapsed = 1;
  const report = () => activity.applyServerSnapshot(SHOT.minute, [encodeCitizenTuple({
    id: 44, phase: 'walking-to-work', x: SHOT.x, z: SHOT.z, yaw: 0, speed: 0,
    paint: 0x3b4d6b, moodTag: 'calm', energy: 80, stress: 10, aggression: 5,
    inVehicle: false, braking: false, wrecked: false, walking: false, delayMinutes: 0,
  })], elapsed);
  const lying = () => {
    let fallen = 0;
    activity.offerWalkers((pose) => { fallen = Math.max(fallen, pose.fallen ?? 0); }, 0, SHOT.x, SHOT.z);
    return fallen > 0;
  };
  const step = () => {
    elapsed += SHOT.tick;
    report();
    activity.step(SHOT.minute, elapsed, SHOT.tick, SHOT.x, SHOT.z, [], 0);
  };
  report();
  return {
    shoot: (damage: number, height: number = SHOT.body, fatal = false) => {
      let at: { x: number; z: number } = { x: SHOT.x, z: SHOT.z };
      activity.offerWalkers((pose) => { at = { x: pose.x, z: pose.z }; }, 0, SHOT.x, SHOT.z);
      return activity.shootCitizenWalker({ x: at.x - 6, y: height, z: at.z }, { x: 1, y: 0, z: 0 }, SHOT.range, damage, SHOT.minute, fatal);
    },
    secondsDown: () => {
      let seconds = 0;
      while (lying() && seconds < 60) { step(); seconds += SHOT.tick; }
      return seconds;
    },
    dispose: () => activity.dispose(),
  };
}

test('room results reconcile predicted hits, suppress offscreen joins and leave solo history intact', () => {
  const activity = buildCitizenActivity(world, async () => {});
  activity.sim.deceased.set(41, 'home');
  activity.setOnline(true);
  const row = encodeCitizenTuple({
    id: 44, phase: 'walking-to-work', x: SHOT.x, z: SHOT.z, yaw: 0, speed: 0,
    paint: 0x3b4d6b, moodTag: 'calm', energy: 80, stress: 10, aggression: 5,
    inVehicle: false, braking: false, wrecked: false, walking: false, delayMinutes: 0,
  });
  activity.applyServerSnapshot(500, [row], 1);
  const hit = activity.shootCitizenWalker({ x: SHOT.x - 2, y: 1, z: SHOT.z }, { x: 1, y: 0, z: 0 }, 3, 10, 500, true);
  assert.ok(hit?.killed);
  activity.reconcileResident({ id: 44, status: 'alive', vx: 0, vz: 0 });
  activity.applyServerSnapshot(500, [row], 1.1);
  assert.ok(activity.nearestHudInfo(SHOT.x, SHOT.z));
  activity.applyServerSnapshot(500, [], 2);
  activity.reconcileResident({ id: 44, status: 'work-park', vx: 0, vz: 0 });
  activity.applyServerSnapshot(500, [row], 3);
  assert.equal(activity.nearestHudInfo(SHOT.x, SHOT.z), null);
  activity.setOnline(false, true);
  assert.equal(activity.sim.deceased.get(44), 'work-park');
  activity.setOnline(false);
  assert.deepEqual([...activity.sim.deceased], [[41, 'home']]);
  activity.dispose();
});

test('a prone resident can be shot once at the fallen body', () => {
  const walker = walkerInTheStreet();
  assert.equal(walker.shoot(50)?.killed, false);
  assert.equal(walker.shoot(20, SHOT.head, true), null);
  assert.equal(walker.shoot(20, 0.35, true)?.killed, true);
  assert.equal(walker.shoot(20, 0.35, true), null);
  walker.dispose();
});

test('a driver hit through glass coasts to a stop without spawning a live walker', () => {
  const activity = buildCitizenActivity(world, async () => {});
  activity.setOnline(true);
  const row = (wrecked: boolean) => encodeCitizenTuple({
    id: 44, phase: 'driving-to-work', x: SHOT.x, z: SHOT.z, yaw: 0, speed: wrecked ? 0 : 8,
    paint: 0x3b4d6b, moodTag: 'calm', energy: 80, stress: 10, aggression: 5,
    inVehicle: true, braking: wrecked, wrecked, walking: false, delayMinutes: 0,
  });
  activity.applyServerSnapshot(SHOT.minute, [row(false)], 1);
  const seat = vehicleSeatLayout('sedan');
  const shoot = () => activity.shootCitizenWalker(
    { x: SHOT.x + seat.seatX, y: seat.hipHeight + 0.64, z: SHOT.z + 6 }, { x: 0, y: 0, z: -1 }, 20, 15, SHOT.minute, true,
  );
  const hit = shoot();
  assert.ok(hit?.seated && hit.killed && hit.headshot);
  assert.equal(activity.sim.deceased.get(44), 'none');
  activity.applyServerSnapshot(SHOT.minute, [row(false)], 1.1);
  activity.applyServerSnapshot(SHOT.minute, [row(true)], 1.2);
  activity.step(SHOT.minute, 1.3, 0.1, SHOT.x, SHOT.z, [], 0);
  const shown: string[] = [];
  activity.offerWalkers((pose, _, style) => shown.push(style + '/' + pose.action?.kind), 0, SHOT.x, SHOT.z);
  assert.deepEqual(shown, ['driver/slump']);
  assert.equal(shoot(), null);
  assert.equal(activity.nearestHudInfo(SHOT.x, SHOT.z), null);
  activity.dispose();
});

test('a fatal shot keeps the resident dead through repeated snapshots and after the body clears', () => {
  const walker = walkerInTheStreet();
  assert.equal(walker.shoot(100)?.killed, true);
  assert.ok(Math.abs(walker.secondsDown() - CITIZEN_RIG.bodySeconds) < 0.2);
  assert.equal(walker.shoot(100), null);
  walker.dispose();
});

test('a shot that only knocks a townsperson over still lets them up quickly', () => {
  const walker = walkerInTheStreet();
  assert.equal(walker.shoot(50)?.killed, false);
  assert.ok(Math.abs(walker.secondsDown() - CITIZEN_RIG.walkerFallSeconds) < 0.2);
  walker.dispose();
});

test('the last shot counts even when the townsperson has only just got up', () => {
  const walker = walkerInTheStreet();
  assert.equal(walker.shoot(60)?.killed, false);
  walker.secondsDown();
  assert.equal(walker.shoot(60)?.killed, true);
  assert.ok(Math.abs(walker.secondsDown() - CITIZEN_RIG.bodySeconds) < 0.2);
  assert.equal(walker.shoot(100), null);
  walker.dispose();
});

const TOWN = { noon: 735, x: 14, z: 248, reach: 160, tick: 1 / 30, warmUp: 3, watch: 14, stride: 0.5 } as const;

function townAtNoon() {
  const activity = buildCitizenActivity(world, async () => {});
  let minute: number = TOWN.noon, elapsed = 0;
  const step = () => {
    elapsed += TOWN.tick;
    minute += TOWN.tick / 60;
    activity.step(minute, elapsed, TOWN.tick, TOWN.x, TOWN.z, [], 1);
  };
  const drawn = (key: number) => {
    let spot: { readonly x: number; readonly y: number; readonly z: number; readonly fallen: number } | null = null;
    activity.offerWalkers((pose, _seed, style, id) => {
      if (id === key && style === 'street') spot = { x: pose.x, y: pose.y, z: pose.z, fallen: pose.fallen ?? 0 };
    }, 0, TOWN.x, TOWN.z);
    return spot as { readonly x: number; readonly y: number; readonly z: number; readonly fallen: number } | null;
  };
  for (let i = 0; i < TOWN.warmUp / TOWN.tick; i++) step();
  return {
    activity, step, drawn,
    shootAt: (key: number) => {
      const at = drawn(key);
      assert.ok(at);
      return activity.shootCitizenWalker({ x: at.x - 3, y: at.y + 1, z: at.z }, { x: 1, y: 0, z: 0 }, 8, 100, minute);
    },
    longestStep: (key: number) => {
      let longest = 0, down = 0, last = drawn(key);
      for (let i = 0; i < TOWN.watch / TOWN.tick; i++) {
        step();
        const now = drawn(key);
        assert.ok(now && last, 'they stay in sight');
        longest = Math.max(longest, Math.hypot(now.x - last.x, now.z - last.z));
        if (now.fallen > 0) down += TOWN.tick;
        last = now;
      }
      assert.ok(down > TOWN.watch - TOWN.tick, `down for ${down} s`);
      return longest;
    },
  };
}

test('a fallen townsperson stays down past the old knockout timer', () => {
  const town = townAtNoon();
  const walker = [...town.activity.sim.active.values()].find((a) => !a.inVehicle && a.phase.startsWith('walking') && Math.hypot(a.x - TOWN.x, a.z - TOWN.z) < TOWN.reach);
  assert.ok(walker);
  assert.equal(town.shootAt(walker.id)?.citizenId, walker.id);
  const longest = town.longestStep(walker.id);
  assert.ok(longest < TOWN.stride, `jumped ${longest.toFixed(2)} m`);
  town.activity.dispose();
});

test('a driver who climbed out and was shot stays down beside the wreck', () => {
  const town = townAtNoon();
  const { sim } = town.activity;
  const car = [...sim.active.values()].find((a) => a.inVehicle && !a.wrecked && Math.hypot(a.x - TOWN.x, a.z - TOWN.z) < TOWN.reach);
  assert.ok(car);
  const hit = town.activity.shootCitizenVehicle({ x: car.x - 6, y: 0.7, z: car.z }, { x: 1, y: 0, z: 0 }, 12, 1000, TOWN.noon);
  assert.equal(hit?.destroyed, true);
  const key = sim.registry.citizens.length + car.id;
  assert.equal(town.shootAt(key)?.killed, true);
  const longest = town.longestStep(key);
  assert.ok(longest < TOWN.stride, `jumped ${longest.toFixed(2)} m`);
  town.activity.dispose();
});

test('an indoor victim stays on that floor, leaves the speaker list and cannot be revived by car resets', () => {
  const activity = buildCitizenActivity(world, async () => {});
  activity.setOnline(true);
  const row = encodeCitizenTuple({
    id: 119, phase: 'at-home', x: 10, z: 20, yaw: 0, speed: 0,
    paint: 0, moodTag: 'calm', energy: 80, stress: 10, aggression: 5,
    inVehicle: false, braking: false, wrecked: false, walking: false, delayMinutes: 0,
  });
  activity.applyServerSnapshot(500, [row], 1);
  assert.ok(activity.speakersNear(10, 20, 5, true).some((s) => s.id === 119));
  const shot = (limit: number) => activity.shootCitizenWalker({ x: 8, y: 1.25, z: 20 }, { x: 1, y: 0, z: 0 }, limit, 20, 500, true);
  assert.equal(shot(1), null);
  assert.equal(shot(3)?.killed, true);
  activity.resetTaken();
  activity.applyServerSnapshot(501, [row], 2);
  activity.step(501, 2, 0.5, 10, 20, []);
  let ground = 0;
  activity.offerWalkers((pose) => { ground = pose.fall?.groundY ?? 0; }, 0);
  assert.equal(ground, activity.sim.registry.citizens[119]?.homeFloorY);
  assert.equal(activity.speakersNear(10, 20, 5, true).length, 0);
  assert.equal(activity.sim.deceased.get(119), 'home');
  assert.equal(shot(3), null);
  activity.setOnline(false, true);
  assert.equal(activity.sim.deceased.has(119), true);
  activity.setOnline(false);
  assert.equal(activity.sim.deceased.has(119), false);
  activity.dispose();
});
