import assert from 'node:assert/strict';
import { test } from 'node:test';
import { M } from './dmath.ts';
import {
  computeThrowVelocity,
  createThrowableState,
  fragDamageFalloff,
  isSegmentBlockedBySmoke,
  sampleThrowArc,
  spawnThrowable,
  stepThrowables,
  THROWABLE_DEFS,
  THROWABLE_KINDS,
  THROWABLE_SIM,
  type ThrowableWorldQuery,
} from './throwables.ts';

function flatWorld(groundY = 0): ThrowableWorldQuery {
  return {
    groundAt: () => groundY,
    pushCircleOut: () => null,
    shotRayDist: (_origin, _dir, maxDist) => maxDist,
  };
}

test('throwable definitions and simulation constants expose all three tactical kinds', () => {
  assert.deepEqual(THROWABLE_KINDS, ['frag', 'smoke', 'emp']);
  assert.equal(THROWABLE_DEFS.frag.fuse, 2.8);
  assert.equal(THROWABLE_DEFS.frag.maxActorDamage, 115);
  assert.equal(THROWABLE_DEFS.smoke.cloudRadius, 7.2);
  assert.equal(THROWABLE_DEFS.smoke.cloudDuration, 12.5);
  assert.equal(THROWABLE_DEFS.emp.empRadius, 11.5);
  assert.equal(THROWABLE_DEFS.emp.vehicleStallSeconds, 5.5);
  assert.equal(THROWABLE_SIM.gravity, 18.5);
  assert.equal(THROWABLE_SIM.maxActive, 24);
  assert.equal(THROWABLE_SIM.maxClouds, 10);
});

test('computeThrowVelocity is deterministic, respects yaw/pitch orientation, and inherits carry momentum', () => {
  const forward = computeThrowVelocity(0, 0, 'frag');
  assert.ok(Math.abs(forward.x) < 1e-9);
  assert.ok(Math.abs(forward.y - THROWABLE_DEFS.frag.upwardLift) < 1e-9);
  assert.ok(Math.abs(forward.z - THROWABLE_DEFS.frag.throwSpeed) < 1e-9);

  const right = computeThrowVelocity(M.PI * 0.5, 0, 'smoke');
  assert.ok(Math.abs(right.x - THROWABLE_DEFS.smoke.throwSpeed) < 1e-6);
  assert.ok(Math.abs(right.z) < 1e-6);

  const carried = computeThrowVelocity(0, 0.3, 'emp', 10, -4);
  const still = computeThrowVelocity(0, 0.3, 'emp', 0, 0);
  assert.ok(Math.abs((carried.x - still.x) - 10 * THROWABLE_SIM.carrySpeedShare) < 1e-9);
  assert.ok(Math.abs((carried.z - still.z) - -4 * THROWABLE_SIM.carrySpeedShare) < 1e-9);
  assert.equal(carried.y, still.y);
  assert.ok(carried.y > THROWABLE_DEFS.emp.upwardLift);

  const repeat = computeThrowVelocity(0, 0.3, 'emp', 10, -4);
  assert.deepEqual(carried, repeat);
});

test('sampleThrowArc computes ground landing, clips against walls, and reports open air arcs', () => {
  const world = flatWorld(0);
  const origin = { x: 0, y: 1.5, z: 0 };
  const groundArc = sampleThrowArc(origin, 0, -0.1, 'frag', world);
  assert.equal(groundArc.hitSurface, true);
  assert.ok(groundArc.points.length >= 2 && groundArc.points.length <= THROWABLE_SIM.arcSteps + 1);
  assert.deepEqual(groundArc.points[0], origin);
  assert.ok(Math.abs(groundArc.landing.y) < 1e-6);
  assert.ok(groundArc.landing.z > 4);

  const wallWorld: ThrowableWorldQuery = {
    groundAt: () => 0,
    pushCircleOut: () => null,
    shotRayDist: (o, d, maxDist) => {
      if (d.z > 1e-4 && o.z < 5 && o.z + d.z * maxDist >= 5) {
        return (5 - o.z) / d.z;
      }
      return maxDist;
    },
  };
  const wallArc = sampleThrowArc(origin, 0, 0.1, 'emp', wallWorld);
  assert.equal(wallArc.hitSurface, true);
  assert.ok(Math.abs(wallArc.landing.z - 5) < 0.05);

  const pushWallWorld: ThrowableWorldQuery = {
    groundAt: () => 0,
    pushCircleOut: (_x, z, r) => {
      if (z + r > 4) {
        const depth = z + r - 4;
        return { x: 0, z: -depth, nx: 0, nz: -1, depth };
      }
      return null;
    },
    shotRayDist: (_o, _d, maxDist) => maxDist,
  };
  const pushArc = sampleThrowArc(origin, 0, 0.15, 'smoke', pushWallWorld);
  assert.equal(pushArc.hitSurface, true);
  assert.ok(pushArc.landing.z <= 4 + 1e-6);

  const skyArc = sampleThrowArc({ x: 0, y: 10, z: 0 }, 0, 1.35, 'frag', world);
  assert.equal(skyArc.hitSurface, false);
  assert.equal(skyArc.points.length, THROWABLE_SIM.arcSteps + 1);
});

test('spawnThrowable enforces minCookFuse and maxActive ring cap', () => {
  const state = createThrowableState();
  const cooked = spawnThrowable(state, 1, 'Alpha', 'frag', { x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 5 }, 10);
  assert.equal(cooked.fuse, THROWABLE_SIM.minCookFuse);

  const halfCooked = spawnThrowable(state, 1, 'Alpha', 'smoke', { x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 5 }, 0.6);
  assert.ok(Math.abs(halfCooked.fuse - (THROWABLE_DEFS.smoke.fuse - 0.6)) < 1e-9);

  for (let i = 0; i < THROWABLE_SIM.maxActive + 8; i++) {
    spawnThrowable(state, 2, 'Bravo', 'emp', { x: i, y: 1, z: 0 }, { x: 0, y: 1, z: 2 });
  }
  assert.equal(state.projectiles.length, THROWABLE_SIM.maxActive);
  assert.equal(state.projectiles[0]?.id, 11);
});

test('stepThrowables integrates gravity, bounces on ground and walls, and settles', () => {
  const world = flatWorld(0);
  const state = createThrowableState();
  const p = spawnThrowable(state, 1, 'Alpha', 'frag', { x: 0, y: 2.0, z: 0 }, { x: 0, y: 0, z: 8 });
  assert.deepEqual(stepThrowables(state, world, 0), []);

  let groundBounces = 0;
  for (let i = 0; i < 120; i++) {
    const evs = stepThrowables(state, world, 1 / 60);
    for (const ev of evs) {
      if (ev.kind === 'throwable-bounce' && ev.surface === 'ground') groundBounces++;
    }
  }
  assert.ok(groundBounces >= 1);
  assert.ok(p.bounces >= 1);
  assert.ok(p.y >= THROWABLE_SIM.radius - 1e-6);
  assert.equal(p.settled, true);
  assert.equal(p.vx, 0);
  assert.equal(p.vy, 0);
  assert.equal(p.vz, 0);

  const wallWorld: ThrowableWorldQuery = {
    groundAt: () => 0,
    pushCircleOut: (_x, z, r) => {
      if (z + r > 3) {
        const depth = z + r - 3;
        return { x: 0, z: -depth, nx: 0, nz: -1, depth };
      }
      return null;
    },
    shotRayDist: (_o, _d, maxDist) => maxDist,
  };
  const wallState = createThrowableState();
  const wp = spawnThrowable(wallState, 7, 'Echo', 'emp', { x: 0, y: 1.5, z: 1.5 }, { x: 4, y: 1, z: 14 });
  let wallBounces = 0;
  for (let i = 0; i < 30; i++) {
    const evs = stepThrowables(wallState, wallWorld, 1 / 60);
    for (const ev of evs) {
      if (ev.kind === 'throwable-bounce' && ev.surface === 'wall') wallBounces++;
    }
  }
  assert.ok(wallBounces >= 1);
  assert.ok(wp.vz < 0);
  assert.ok(wp.z <= 3 - THROWABLE_SIM.radius + 1e-5);
});

test('stepThrowables detonates grenades, spawns smoke clouds, ticks cloud lifetime, and caps maxClouds', () => {
  const world = flatWorld(0);
  const state = createThrowableState();
  spawnThrowable(state, 1, 'Alpha', 'frag', { x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 0 }, 2.4);
  spawnThrowable(state, 2, 'Bravo', 'smoke', { x: 5, y: 1, z: 0 }, { x: 0, y: 0, z: 0 }, 1.2);
  spawnThrowable(state, 3, 'Charlie', 'emp', { x: -5, y: 1, z: 0 }, { x: 0, y: 0, z: 0 }, 1.5);

  const evs = stepThrowables(state, world, 0.5);
  const detonations = evs.filter((e) => e.kind === 'throwable-detonate');
  assert.equal(detonations.length, 3);
  assert.equal(state.projectiles.length, 0);
  assert.equal(state.clouds.length, 1);

  const cloud = state.clouds[0];
  assert.ok(cloud);
  assert.equal(cloud.radius, THROWABLE_DEFS.smoke.cloudRadius);
  assert.equal(cloud.remaining, THROWABLE_DEFS.smoke.cloudDuration);

  stepThrowables(state, world, 5);
  assert.ok(Math.abs((state.clouds[0]?.remaining ?? 0) - (THROWABLE_DEFS.smoke.cloudDuration - 5)) < 1e-6);

  stepThrowables(state, world, THROWABLE_DEFS.smoke.cloudDuration);
  assert.equal(state.clouds.length, 0);

  for (let i = 0; i < THROWABLE_SIM.maxClouds + 4; i++) {
    spawnThrowable(state, 2, 'Bravo', 'smoke', { x: i * 10, y: 1, z: 0 }, { x: 0, y: 0, z: 0 }, THROWABLE_DEFS.smoke.fuse);
  }
  stepThrowables(state, world, 0.4);
  assert.equal(state.clouds.length, THROWABLE_SIM.maxClouds);
});

test('fragDamageFalloff yields smooth quadratic falloff and zero beyond blast radius', () => {
  const max = THROWABLE_DEFS.frag.maxActorDamage;
  const r = THROWABLE_DEFS.frag.blastRadius;
  assert.equal(fragDamageFalloff(0, r, max), max);
  assert.equal(fragDamageFalloff(-2, r, max), max);
  assert.ok(Math.abs(fragDamageFalloff(r * 0.5, r, max) - max * 0.25) < 1e-9);
  assert.ok(fragDamageFalloff(r * 0.25, r, max) > fragDamageFalloff(r * 0.5, r, max));
  assert.ok(fragDamageFalloff(r * 0.5, r, max) > fragDamageFalloff(r * 0.75, r, max));
  assert.equal(fragDamageFalloff(r, r, max), 0);
  assert.equal(fragDamageFalloff(r + 1, r, max), 0);
  assert.equal(fragDamageFalloff(1, 0, max), 0);
  assert.equal(fragDamageFalloff(1, r, 0), 0);
});

test('isSegmentBlockedBySmoke detects line-of-sight intersections and ignores misses or expired clouds', () => {
  const activeCloud = {
    id: 1,
    ownerId: 1,
    x: 0,
    y: 1,
    z: 10,
    radius: 5,
    remaining: 8,
    duration: 12.5,
  };
  const expiredCloud = { ...activeCloud, id: 2, remaining: 0 };

  assert.equal(isSegmentBlockedBySmoke(0, 1.5, 0, 0, 1.5, 20, [activeCloud]), true);
  assert.equal(isSegmentBlockedBySmoke(0, 1.5, 10, 0, 1.5, 30, [activeCloud]), true);
  assert.equal(isSegmentBlockedBySmoke(0, 1.5, 10, 0, 1.5, 10, [activeCloud]), true);
  assert.equal(isSegmentBlockedBySmoke(0, 1.5, 0, 0, 1.5, 0, [activeCloud]), false);
  assert.equal(isSegmentBlockedBySmoke(8, 1.5, 0, 8, 1.5, 20, [activeCloud]), false);
  assert.equal(isSegmentBlockedBySmoke(0, 1.5, 0, 0, 1.5, 4, [activeCloud]), false);
  assert.equal(isSegmentBlockedBySmoke(0, 1.5, 16, 0, 1.5, 24, [activeCloud]), false);
  assert.equal(isSegmentBlockedBySmoke(0, 1.5, 0, 0, 1.5, 20, [expiredCloud]), false);
  assert.equal(isSegmentBlockedBySmoke(0, 1.5, 0, 0, 1.5, 20, []), false);
});

test('visualOnly throwables fly along the arc and expire without detonating or spawning smoke', () => {
  const world = flatWorld();
  const state = createThrowableState();
  spawnThrowable(state, 5002, 'Remote', 'frag', { x: 0, y: 1.5, z: 0 }, { x: 0, y: 2, z: 8 }, 2.3, true);
  spawnThrowable(state, 5002, 'Remote', 'smoke', { x: 4, y: 1.5, z: 0 }, { x: 0, y: 1, z: 4 }, 1.2, true);

  const mid = stepThrowables(state, world, 0.2);
  assert.equal(state.projectiles.length, 2);
  assert.equal(mid.some((e) => e.kind === 'throwable-detonate'), false);

  const end = stepThrowables(state, world, 1.0);
  assert.equal(state.projectiles.length, 0);
  assert.equal(state.clouds.length, 0);
  assert.equal(end.some((e) => e.kind === 'throwable-detonate'), false);
});
