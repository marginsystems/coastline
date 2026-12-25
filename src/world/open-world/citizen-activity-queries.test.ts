import assert from 'node:assert/strict';
import { test } from 'node:test';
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
    shoot: (damage: number, height: number = SHOT.body) => {
      let at: { x: number; z: number } = { x: SHOT.x, z: SHOT.z };
      activity.offerWalkers((pose) => { at = { x: pose.x, z: pose.z }; }, 0, SHOT.x, SHOT.z);
      return activity.shootCitizenWalker({ x: at.x - 6, y: height, z: at.z }, { x: 1, y: 0, z: 0 }, SHOT.range, damage, SHOT.minute);
    },
    secondsDown: () => {
      let seconds = 0;
      while (lying() && seconds < 60) { step(); seconds += SHOT.tick; }
      return seconds;
    },
    dispose: () => activity.dispose(),
  };
}

test('a shot that empties the health of a townsperson knocks them out as long as a car does', () => {
  const walker = walkerInTheStreet();
  assert.equal(walker.shoot(100)?.killed, true);
  assert.ok(Math.abs(walker.secondsDown() - CITIZEN_RIG.walkerKnockoutSeconds) < 0.2);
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
  assert.ok(Math.abs(walker.secondsDown() - CITIZEN_RIG.walkerKnockoutSeconds) < 0.2);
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
      assert.ok(down > CITIZEN_RIG.walkerKnockoutSeconds - 0.5, `down for ${down} s`);
      return longest;
    },
  };
}

test('a townsperson gets up where they lie and walks on from there', () => {
  const town = townAtNoon();
  const walker = [...town.activity.sim.active.values()].find((a) => !a.inVehicle && a.phase.startsWith('walking') && Math.hypot(a.x - TOWN.x, a.z - TOWN.z) < TOWN.reach);
  assert.ok(walker);
  assert.equal(town.shootAt(walker.id)?.citizenId, walker.id);
  const longest = town.longestStep(walker.id);
  assert.ok(longest < TOWN.stride, `jumped ${longest.toFixed(2)} m`);
  town.activity.dispose();
});

test('a driver who climbed out and was shot gets up where they lie', () => {
  const town = townAtNoon();
  const { sim } = town.activity;
  const car = [...sim.active.values()].find((a) => a.inVehicle && !a.wrecked && Math.hypot(a.x - TOWN.x, a.z - TOWN.z) < TOWN.reach);
  assert.ok(car);
  const hit = town.activity.shootCitizenVehicle({ x: car.x - 6, y: 0.7, z: car.z }, { x: 1, y: 0, z: 0 }, 12, 1000, TOWN.noon);
  assert.equal(hit?.destroyed, true);
  const key = sim.registry.citizens.length;
  assert.equal(town.shootAt(key)?.killed, true);
  const longest = town.longestStep(key);
  assert.ok(longest < TOWN.stride, `jumped ${longest.toFixed(2)} m`);
  town.activity.dispose();
});
