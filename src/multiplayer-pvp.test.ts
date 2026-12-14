import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeBuildPreview, createBuildState, placeBuildPiece } from '../sim/building.ts';
import { fireActorWeapon, type SimEvent } from '../sim/combat.ts';
import { createCoastlineSim } from '../sim/game.ts';
import { createPlayerState, placePlayerOnFoot } from '../sim/player.ts';
import { createRng } from '../sim/rng.ts';
import { createWorld } from '../sim/world.ts';
import {
  buildSig,
  checkRemoteShotHit,
  classifyRemoteHitFeedback,
  consumePredictedShield,
  formatPvpElimToast,
  incomingBlastDamage,
  incomingCarDamage,
  PVP_RULES,
  validateIncomingBuildBreak,
  validateIncomingHit,
  validateIncomingRam,
  type PredictedShieldEntry,
} from './multiplayer-pvp.ts';
import type { RemoteActorView } from './net-session.ts';

function makeRemote(x: number, y: number, z: number, overrides: Partial<RemoteActorView> = {}): RemoteActorView {
  const player = createPlayerState(x, y, z, Math.PI);
  return {
    id: 6001,
    owaId: 'peer-2',
    name: 'Rival',
    player,
    vehicleId: null,
    driving: false,
    speed: 0,
    paint: 'red',
    weapon: 'ar',
    crouched: false,
    ads: false,
    reloading: false,
    reloadProgress: 0,
    ragdoll: false,
    hammerActive: false,
    steer: 0,
    kills: 0,
    ...overrides,
  };
}

test('remote PvP hit detection scores headshots, car hits, range bounds, and Malibu building occlusion', () => {
  const world = createWorld();
  const foot = makeRemote(0, 0, 12);
  const headHit = checkRemoteShotHit({ x: 0, y: 1.62, z: 0 }, { x: 0, y: 0, z: 1 }, 40, 'ar', 'rare', [foot]);
  assert.ok(headHit);
  assert.equal(headHit.headshot, true);
  assert.equal(headHit.driving, false);
  assert.ok(headHit.damage > 30);

  const outOfRange = checkRemoteShotHit({ x: 0, y: 1.62, z: 0 }, { x: 0, y: 0, z: 1 }, 6, 'ar', 'rare', [foot]);
  assert.equal(outOfRange, null, 'targets beyond maxDist are excluded');

  const block = world.malibu.blocks[0];
  assert.ok(block);
  const bx = (block.minX + block.maxX) * 0.5;
  const origin = { x: bx, y: 1.5, z: block.minZ - 4 };
  const behindBuilding = makeRemote(bx, 0, block.maxZ + 4);
  const wallMaxDist = world.shotRayDist(origin, { x: 0, y: 0, z: 1 }, 60);
  assert.equal(checkRemoteShotHit(origin, { x: 0, y: 0, z: 1 }, wallMaxDist, 'ar', 'rare', [behindBuilding]), null, 'real Malibu building blocks remote hit');

  const driver = makeRemote(0, 0, 12, { driving: true, vehicleId: 6001, vehicleKind: 'coupe' });
  const carHit = checkRemoteShotHit({ x: 0, y: 0.7, z: 0 }, { x: 0, y: 0, z: 1 }, 40, 'ar', 'rare', [driver]);
  assert.ok(carHit);
  assert.equal(carHit.driving, true);
  assert.ok(carHit.damage >= 4);

  const highRay = { x: 0, y: 1.65, z: 0 };
  assert.equal(checkRemoteShotHit(highRay, { x: 0, y: 0, z: 1 }, 40, 'ar', 'rare', [driver]), null);
  const suvDriver = makeRemote(0, 0, 12, { driving: true, vehicleId: 6002, vehicleKind: 'suv' });
  const suvHighHit = checkRemoteShotHit(highRay, { x: 0, y: 0, z: 1 }, 40, 'ar', 'rare', [suvDriver]);
  assert.ok(suvHighHit !== null && suvHighHit.driving);
});

test('incoming hit and ram validation rejects forged/occluded damage, clamps weapon damage, and distinguishes build yaw', () => {
  const world = createWorld();
  const builds = createBuildState();
  const gy = world.groundAt(0, 220);
  const victim = createPlayerState(0, gy, 226, Math.PI);
  const sender = makeRemote(0, gy, 212);

  const valid = validateIncomingHit(sender, victim, { k: 'hit', to: 'me', d: 250, hs: 0, w: 'ar', fx: 0, fz: 212 }, world, builds);
  assert.ok(valid !== null && valid <= 30, 'valid LOS hit must be clamped to AR damage max');

  const forgedDrift = validateIncomingHit(sender, victim, { k: 'hit', to: 'me', d: 20, hs: 0, w: 'ar', fx: 50, fz: 212 }, world, builds);
  assert.equal(forgedDrift, null, 'forged origin far from synced sender is rejected');

  const wallPrev = computeBuildPreview('wall', 0, gy, 212, 0, 0, world, builds);
  assert.equal(wallPrev.valid, true);
  assert.ok(placeBuildPiece(builds, wallPrev, 1));
  const blocked = validateIncomingHit(sender, victim, { k: 'hit', to: 'me', d: 20, hs: 0, w: 'ar', fx: 0, fz: 212 }, world, builds);
  assert.equal(blocked, null, 'incoming hit blocked by wood wall is rejected');

  const onFootRam = validateIncomingRam(sender, victim, { k: 'ram', to: 'me', d: 50, vx: 5, vy: 5, vz: 5, fx: 0, fz: 212 });
  assert.equal(onFootRam, null, 'on-foot peer cannot forge a vehicle ram');

  const slowCar = makeRemote(0, gy, 222, { driving: true, speed: 3 });
  const slowRam = validateIncomingRam(slowCar, victim, { k: 'ram', to: 'me', d: 110, vx: 5, vy: 5, vz: 5, fx: 0, fz: 222 });
  assert.ok(slowRam !== null && slowRam <= 15, 'slow vehicle ram damage is clamped by sender speed');

  const carSender = makeRemote(0, gy, 222, { driving: true, speed: 12 });
  const fastRam = validateIncomingRam(carSender, victim, { k: 'ram', to: 'me', d: 50, vx: 5, vy: 5, vz: 5, fx: 0, fz: 222 });
  assert.ok(fastRam !== null && fastRam >= 40);

  const highLatencyCar = makeRemote(0, gy, 214, { driving: true, speed: 48, vehicleKind: 'supercar' });
  const laggedRam = validateIncomingRam(highLatencyCar, victim, { k: 'ram', to: 'me', d: 90, vx: 0, vy: 8, vz: 14, fx: 0, fz: 224 });
  assert.ok(laggedRam !== null && laggedRam === 90, 'fast vehicle ram under high-latency drift must be accepted');
  const forgedFarImpact = validateIncomingRam(highLatencyCar, victim, { k: 'ram', to: 'me', d: 90, vx: 0, vy: 8, vz: 14, fx: 0, fz: 195 });
  assert.equal(forgedFarImpact, null, 'ram whose impact point is far from victim must be rejected');

  const shotgunBurst = validateIncomingHit(sender, victim, { k: 'hit', to: 'me', d: 110, hs: 0, w: 'shotgun', fx: 0, fz: 212 }, world, createBuildState());
  assert.ok(shotgunBurst !== null && shotgunBurst >= 90, 'aggregated shotgun burst damage is preserved');

  assert.equal(validateIncomingBuildBreak(sender, { x: 0, y: gy, z: 216 }, world), true);
  assert.equal(validateIncomingBuildBreak(sender, { x: 0, y: gy, z: 600 }, world), false, 'far bbreak beyond range is rejected');
  assert.equal(validateIncomingBuildBreak(carSender, { x: 0, y: gy, z: 240 }, world), false, 'driving peer cannot forge bbreak beyond ram reach');

  assert.notEqual(buildSig('wall', 3.2, 0, 220, 0), buildSig('wall', 3.2, 0, 220, Math.PI * 0.5), 'perpendicular walls at same cell have distinct signatures');
});

test('remote player standing in front of a bot stops the bullet without double-damaging the bot behind', () => {
  const sim = createCoastlineSim({ seed: 4242, startInCar: false });
  const shooter = sim.primaryHuman();
  const botBehind = sim.bots[0];
  assert.ok(botBehind);
  const gy = sim.world.groundAt(0, 220);
  placePlayerOnFoot(shooter.player, 0, gy, 210, 0);
  placePlayerOnFoot(botBehind.player, 0, gy, 226, Math.PI);
  botBehind.player.hp = 100;
  botBehind.player.shield = 50;
  const frontRemote = makeRemote(0, gy, 218);
  const clip = (origin: { x: number; y: number; z: number }, dir: { x: number; y: number; z: number }, maxDist: number): number | null => {
    const hit = checkRemoteShotHit(origin, dir, maxDist, 'ar', 'rare', [frontRemote]);
    return hit ? hit.t : null;
  };
  const events: SimEvent[] = [];
  const fired = fireActorWeapon(
    shooter,
    [shooter, botBehind],
    true,
    0,
    sim.world,
    createRng(11),
    [],
    [],
    sim.loot,
    () => {},
    events,
    undefined,
    sim.builds,
    clip,
  );
  assert.equal(fired, true);
  assert.equal(botBehind.player.hp, 100, 'bot behind remote player must take zero damage');
  assert.equal(botBehind.player.shield, 50);
  const shot = events.find((e): e is Extract<SimEvent, { kind: 'shot' }> => e.kind === 'shot');
  assert.ok(shot);
  assert.equal(shot.impact, 'remote');
  const dist = Math.hypot(shot.tx - shot.ox, shot.ty - shot.oy, shot.tz - shot.oz);
  const resolved = checkRemoteShotHit(
    { x: shot.ox, y: shot.oy, z: shot.oz },
    { x: (shot.tx - shot.ox) / dist, y: (shot.ty - shot.oy) / dist, z: (shot.tz - shot.oz) / dist },
    dist + PVP_RULES.clipEps,
    shot.weapon,
    'rare',
    [frontRemote],
  );
  assert.ok(resolved && resolved.remote.owaId === 'peer-2');
});

test('incoming hits on a driver turn back into full car damage, capped per weapon, and car blasts fall off with distance', () => {
  const raw = 21;
  assert.ok(Math.abs(incomingCarDamage(Math.round(raw * PVP_RULES.carHitDamageShare), 'ar') - raw) <= 1);
  assert.ok(incomingCarDamage(250, 'ar') < 250);
  const near = createPlayerState(2, 0, 0);
  const far = createPlayerState(30, 0, 0);
  const high = createPlayerState(1, 12, 0);
  assert.ok(incomingBlastDamage(near, 0, 0, 0) > 0);
  assert.ok(incomingBlastDamage(near, 0, 0, 0) > incomingBlastDamage(createPlayerState(5, 0, 0), 0, 0, 0));
  assert.equal(incomingBlastDamage(far, 0, 0, 0), 0);
  assert.equal(incomingBlastDamage(high, 0, 0, 0), 0);
});

test('formatPvpElimToast highlights shield siphon only when rounded shield gain is positive and marks Most Wanted bounties', () => {
  assert.equal(formatPvpElimToast('Rival', 250, false, 25), '+$250  ·  +25 SH  ·  Eliminated Rival');
  assert.equal(formatPvpElimToast('Boss', 500, true, 12.4), '+$500  ·  +12 SH  ·  Most Wanted Eliminated Boss');
  assert.equal(formatPvpElimToast('Rival', 250, false, 0.2), '+$250  ·  Eliminated Rival');
  assert.equal(formatPvpElimToast('Rival', 250, false, 0), '+$250  ·  Eliminated Rival');
});

test('classifyRemoteHitFeedback distinguishes vehicle, headshot, shield, shieldBreak, and body hits', () => {
  assert.deepEqual(classifyRemoteHitFeedback(true, true, 50, 80), { tier: 'vehicle', shieldBroken: false });
  assert.deepEqual(classifyRemoteHitFeedback(false, true, 50, 60), { tier: 'head', shieldBroken: true });
  assert.deepEqual(classifyRemoteHitFeedback(false, true, 50, 30), { tier: 'head', shieldBroken: false });
  assert.deepEqual(classifyRemoteHitFeedback(false, false, 50, 50), { tier: 'shieldBreak', shieldBroken: true });
  assert.deepEqual(classifyRemoteHitFeedback(false, false, 50, 24), { tier: 'shield', shieldBroken: false });
  assert.deepEqual(classifyRemoteHitFeedback(false, false, 0, 24), { tier: 'body', shieldBroken: false });

  const cache = new Map<string, PredictedShieldEntry>();
  const s1 = consumePredictedShield(cache, 'p2', 50, 24, 1000);
  assert.deepEqual(classifyRemoteHitFeedback(false, false, s1, 24), { tier: 'shield', shieldBroken: false });
  const s2 = consumePredictedShield(cache, 'p2', 50, 24, 1090);
  assert.deepEqual(classifyRemoteHitFeedback(false, false, s2, 24), { tier: 'shield', shieldBroken: false });
  const s3 = consumePredictedShield(cache, 'p2', 26, 24, 1180);
  assert.deepEqual(classifyRemoteHitFeedback(false, false, s3, 24), { tier: 'shieldBreak', shieldBroken: true });
  const s4 = consumePredictedShield(cache, 'p2', 2, 24, 1270);
  assert.deepEqual(classifyRemoteHitFeedback(false, false, s4, 24), { tier: 'body', shieldBroken: false });
  const healed = consumePredictedShield(cache, 'p2', 25, 24, 1360);
  assert.deepEqual(classifyRemoteHitFeedback(false, false, healed, 24), { tier: 'shield', shieldBroken: false });
  const expired = consumePredictedShield(cache, 'p2', 50, 50, 1360 + PVP_RULES.shieldPredictWindowMs + 10);
  assert.deepEqual(classifyRemoteHitFeedback(false, false, expired, 50), { tier: 'shieldBreak', shieldBroken: true });
});
