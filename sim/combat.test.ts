import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { BOUNTY_RULES } from './bounties.ts';
import { applyCombatDamage, COMBAT_RULES, computeShotSpread, fireActorWeapon, pelletSpreadOffset, rayHitsCylinder, vehicleRayLimit, type SimEvent } from './combat.ts';
import { createCoastlineSim, SIM_RULES } from './game.ts';
import { BTN, type InputFrame } from './input.ts';
import { activeWeapon, giveFreeroamLoadout, selectHotbar } from './inventory.ts';
import { placePlayerOnFoot } from './player.ts';
import { createRng } from './rng.ts';
import { strikeTargetWithVehicle } from './vehicle-impacts.ts';
import { WEAPONS } from './weapons.ts';
import { townWeather } from './world/town-weather.ts';

test('bullets damage and explode vehicles, traffic hits launch ragdoll, auto-reload fires, and sun shadows stay stable', () => {
  const w0 = townWeather(0);
  const w1 = townWeather(180);
  assert.equal(w0.angle, w1.angle);
  assert.equal(w0.day, w1.day);

  const sim = createCoastlineSim({ seed: 4242, startInCar: false });
  const h = sim.primaryHuman();
  const coupe = sim.vehicles[0];
  assert.ok(coupe);
  h.player.x = coupe.car.x;
  h.player.z = coupe.car.z - 6;
  h.player.y = sim.world.groundAt(h.player.x, h.player.z);
  h.player.yaw = 0;
  h.player.pitch = -0.1;

  const slot = activeWeapon(h.inv);
  assert.ok(slot);
  slot.mag = 1;

  const frames = new Map<number, InputFrame>();
  frames.set(1, { b: BTN.ACTIVE | BTN.FIRE | BTN.FIRE_P, yaw: 0, pitch: -0.1 });
  const evts = sim.step(frames);
  assert.ok(evts.some((e) => e.kind === 'shot' && e.impact === 'vehicle'));
  assert.ok(evts.some((e) => e.kind === 'vehicle-hit'), 'expected vehicle-hit when shooting coupe');
  assert.ok(evts.some((e) => e.kind === 'reload'), 'expected auto-reload when firing last round');
  assert.ok(coupe.hp < 350);

  coupe.hp = 10;
  h.inv.reloading = 0;
  slot.mag = 5;
  h.inv.cooldown = 0;
  const blastEvts = sim.step(frames);
  assert.ok(blastEvts.some((e) => e.kind === 'vehicle-explode'), 'expected vehicle-explode at 0 hp');
  assert.ok(h.player.ragdoll !== null, 'expected nearby player ragdolled by explosion');

  h.player.ragdoll = null;
  h.player.hp = 100;
  h.player.shield = 50;
  const hitEvts = sim.hitActorFromTraffic(1, h.player.x - 1, h.player.z, 12, 0, 12);
  assert.ok(hitEvts.some((e) => e.kind === 'player-damaged'), 'expected player-damaged from traffic impact');
  assert.ok(h.player.ragdoll !== null, 'expected ragdoll launch from traffic car hit');
  assert.ok(h.player.shield < 50 || h.player.hp < 100);
});

test('a direct rifle hit kills shielded local bots and officers once but preserves human and Battle Royale shields', () => {
  for (const kind of ['bounty', 'officer', 'human', 'br'] as const) {
    const sim = createCoastlineSim({ seed: 4242, startInCar: false, initialMode: kind === 'br' ? 'br' : 'freeroam' });
    sim.brElapsed = SIM_RULES.brGraceSeconds;
    sim.street.refresh(kind === 'officer');
    const target = kind === 'officer' ? [...sim.street.patrols.units.values()][0]?.officers[0]
      : kind === 'human' ? sim.addHuman(2, 'Guest') : sim.bots[0];
    assert.ok(target);
    const shooter = sim.primaryHuman();
    giveFreeroamLoadout(shooter.inv);
    placePlayerOnFoot(shooter.player, 0.65, 70, 0, 0);
    placePlayerOnFoot(target.player, 0, 70, 6, Math.PI);
    target.player.hp = target.player.shield = 100;
    if (kind === 'bounty') sim.bounty.targetBotId = target.id;
    const events = sim.step(new Map([[1, { b: BTN.ACTIVE | BTN.FIRE | BTN.FIRE_P | BTN.ADS, yaw: 0, pitch: -0.1 }]]));
    const hit = events.find((event) => event.kind === 'hit' && event.targetId === target.id);
    const fatal = kind === 'officer' || kind === 'bounty';
    assert.ok(hit?.kind === 'hit' && hit.shieldHit && !hit.headshot, kind);
    assert.equal(hit.kill, fatal, kind);
    assert.equal(hit.shieldBroken, fatal, kind);
    assert.equal(target.player.alive, !fatal, kind);
    assert.equal(shooter.kills, Number(fatal), kind);
    assert.equal(events.filter((event) => event.kind === 'kill' && event.victimId === target.id).length, Number(fatal), kind);
    if (kind === 'bounty') {
      assert.equal(sim.fallenLocals.get(target.id), target.name);
      assert.ok(events.some((event) => event.kind === 'bounty-claimed' && event.reward === BOUNTY_RULES.reward));
    }
  }
});

test('shot events distinguish a solid impact from reaching maximum range', () => {
  const sim = createCoastlineSim({ seed: 4242, startInCar: false });
  const shooter = sim.primaryHuman();
  placePlayerOnFoot(shooter.player, 0, 70, 0, 0);
  shooter.player.pitch = 0.5;
  const shoot = () => {
    shooter.inv.cooldown = 0;
    const events: SimEvent[] = [];
    assert.ok(fireActorWeapon(shooter, [], true, 0, sim.world, createRng(42), [], [], sim.loot, () => {}, events));
    const shot = events.find((event) => event.kind === 'shot');
    assert.ok(shot);
    return shot;
  };
  assert.equal(shoot().impact, 'range');
  sim.world.dynamicColliders = [{ minX: -1, maxX: 1, minY: 70, maxY: 76, minZ: 3, maxZ: 4 }];
  assert.equal(shoot().impact, 'world');
});

test('built cover passes its exact stopping distance to traffic even when classified as world', () => {
  const sim = createCoastlineSim({ seed: 4242, startInCar: false });
  const shooter = sim.primaryHuman();
  placePlayerOnFoot(shooter.player, 0, 70, 0, 0);
  sim.builds.pieces.push({ id: 1, kind: 'wall', x: 0, y: 70, z: 3, yaw: 0, hp: 200, maxHp: 200, ownerId: 2 });
  const events: SimEvent[] = [];
  assert.ok(fireActorWeapon(shooter, [], true, 0, sim.world, createRng(42), [], [], sim.loot, () => {}, events, undefined, sim.builds));
  const shot = events.find(e => e.kind === 'shot');
  assert.ok(shot && shot.vehicleLimit !== undefined && events.some(e => e.kind === 'build-hit'));
  assert.equal(shot.impact, 'world');
  assert.ok(Math.abs(shot.vehicleLimit - Math.hypot(shot.tx - shot.ox, shot.ty - shot.oy, shot.tz - shot.oz)) < 0.001);
});

test('each accepted trigger pull emits one firing cue with every projectile endpoint', () => {
  const sim = createCoastlineSim({ seed: 4242, startInCar: false });
  const shooter = sim.primaryHuman();
  placePlayerOnFoot(shooter.player, 0, 70, 0, 0);
  giveFreeroamLoadout(shooter.inv);
  const rng = createRng(42);
  for (const [hotbar, weapon] of [[1, 'ar'], [2, 'shotgun']] as const) {
    selectHotbar(shooter.inv, hotbar);
    const slot = activeWeapon(shooter.inv);
    assert.ok(slot);
    assert.equal(slot.id, weapon);
    const ammo = slot.mag;
    shooter.inv.cooldown = 0;
    const events: SimEvent[] = [];
    const fire = (): boolean => fireActorWeapon(shooter, [], true, 0, sim.world, rng, [], [], sim.loot, () => {}, events);
    assert.equal(fire(), true);
    assert.equal(fire(), false);
    assert.equal(slot.mag, ammo - 1);
    const cues = events.filter((event) => event.kind === 'weapon-fired');
    assert.equal(cues.length, 1);
    assert.equal(cues[0]?.weapon, weapon);
    assert.equal(events.filter((event) => event.kind === 'shot').length, WEAPONS[weapon].pellets);
  }
});

test('a direct shot breaks a storefront after the pellet group while nearer cover protects it', async () => {
  await RAPIER.init();
  for (const physics of [false, true]) {
    const sim = createCoastlineSim({ seed: 4242, startInCar: false, RAPIER: physics ? RAPIER : null });
    const world = sim.world;
    try {
      const shooter = sim.primaryHuman();
      const target = sim.addHuman(2, 'Behind the pane');
      const rng = createRng(42);
      const shoot = (): SimEvent[] => {
        shooter.inv.cooldown = 0;
        const events: SimEvent[] = [];
        assert.ok(fireActorWeapon(shooter, [target], true, 0, world, rng, [], [], sim.loot, () => {}, events));
        return events;
      };
      assert.equal(world.malibu.storefronts.size, 2);
      for (const shop of world.malibu.storefronts.values()) {
        const { x, z, nx, nz } = shop;
        const yaw = Math.atan2(-nx, -nz);
        placePlayerOnFoot(shooter.player, x + nx * 4, 0, z + nz * 4, yaw);
        placePlayerOnFoot(target.player, x - nx * 3, 0, z - nz * 3, yaw);
        target.player.hp = 100;
        target.player.shield = 0;
        giveFreeroamLoadout(shooter.inv);
        assert.ok(selectHotbar(shooter.inv, 2));

        const cx = x + nx * 2, cz = z + nz * 2;
        world.dynamicColliders = [{ minX: cx - 0.5, maxX: cx + 0.5, minY: 0, maxY: 2.5, minZ: cz - 0.5, maxZ: cz + 0.5 }];
        assert.ok(shoot().every((event) => event.kind !== 'shot' || !event.hitStorefront));
        assert.equal(shop.impact, null, 'nearer cover shields the pane');

        world.dynamicColliders = [];
        const paneShots = shoot().filter((event) => event.kind === 'shot');
        assert.ok(paneShots.length > 1);
        assert.ok(paneShots.every((event) => event.impact === 'world'));
        assert.ok(paneShots.every((event) => event.hitStorefront));
        assert.ok(shop.impact, 'a direct hit breaks the pane');
        assert.equal(target.player.hp, 100);
        assert.equal(world.blockedAt(x, 0, z, 1.7), null, 'the opening admits the player');

        selectHotbar(shooter.inv, 1);
        assert.ok(shoot().some((event) => event.kind === 'hit' && event.targetId === 2));
        assert.ok(target.player.hp < 100);
      }
    } finally {
      world.phys?.dispose();
    }
  }
});

test('applyCombatDamage records kill distance when shooter coordinates are provided', () => {
  const sim = createCoastlineSim({ seed: 4242, startInCar: false });
  const victim = sim.addHuman(2, 'Target');
  placePlayerOnFoot(victim.player, 30, 0, 40, 0);
  victim.player.hp = 20;
  victim.player.shield = 0;
  const events: SimEvent[] = [];
  const res = applyCombatDamage(1, 'Driver', victim, 50, 'Sniper Rifle', false, sim.vehicles, sim.loot, () => {}, events, 0, 0);
  assert.equal(res.killed, true);
  const killEvt = events.find((e) => e.kind === 'kill');
  assert.ok(killEvt && killEvt.kind === 'kill');
  assert.equal(killEvt.distanceMetres, 50);
});

test('rayHitsCylinder registers high-ground top-cap headshots, straight-down shots, upward shots, and misses cleanly above head', () => {
  const r = COMBAT_RULES.hitRadius;
  const h = 1.78;
  const invSqrt2 = 1 / Math.sqrt(2);

  const highGround = rayHitsCylinder({ x: 0, y: 4, z: -2.5 }, { x: 0, y: -invSqrt2, z: invSqrt2 }, 20, 0, 0, 0, h, r);
  assert.ok(highGround, 'angled high-ground shot through top cap must register');
  assert.equal(highGround.zone, 'head');

  const straightDown = rayHitsCylinder({ x: 0.1, y: 6, z: 0 }, { x: 0, y: -1, z: 0 }, 20, 0, 0, 0, h, r);
  assert.ok(straightDown, 'vertical shot straight down onto head must register');
  assert.equal(straightDown.zone, 'head');
  assert.ok(Math.abs(straightDown.t - (6 - h)) < 1e-6);

  const upward = rayHitsCylinder({ x: 0, y: -2, z: -1.5 }, { x: 0, y: invSqrt2, z: invSqrt2 }, 20, 0, 0, 0, h, r);
  assert.ok(upward, 'upward shot piercing bottom cap must register');
  assert.equal(upward.zone, 'legs');

  const missAbove = rayHitsCylinder({ x: 0, y: 5, z: -2.5 }, { x: 0, y: -invSqrt2, z: invSqrt2 }, 20, 0, 0, 0, h, r);
  assert.equal(missAbove, null, 'shot passing cleanly over head must miss');

  const body = rayHitsCylinder({ x: 0, y: 1.1, z: -5 }, { x: 0, y: 0, z: 1 }, 20, 0, 0, 0, h, r);
  assert.ok(body);
  assert.equal(body.zone, 'body');
});

test('lethal high-speed vehicle impacts preserve launch ragdoll momentum instead of clamping down to bullet knockback', () => {
  const sim = createCoastlineSim({ seed: 4242, startInCar: false });
  const victim = sim.addHuman(2, 'Pedestrian');
  placePlayerOnFoot(victim.player, 10, 0, 220, 0);
  victim.player.hp = 20;
  victim.player.shield = 0;

  const events: SimEvent[] = [];
  const struck = strikeTargetWithVehicle(1, 'Driver', 'Malibu Coupe', victim, 8, 220, 24, 0, 24, sim.vehicles, sim.loot, () => {}, events);
  assert.equal(struck, true);
  assert.equal(victim.player.alive, false);
  assert.ok(victim.player.ragdoll !== null);
  assert.ok(Math.hypot(victim.player.vx, victim.player.vz) > 16, `expected high-speed car launch preserved, got vx=${victim.player.vx}`);
  assert.ok(victim.player.vy > COMBAT_RULES.deathRagdollLift, `expected vertical car launch preserved, got vy=${victim.player.vy}`);
  assert.ok(victim.player.ragdoll.timer >= COMBAT_RULES.deathRagdollDuration);

  const midAirVictim = sim.addHuman(3, 'Juggled');
  placePlayerOnFoot(midAirVictim.player, 10, 0, 220, 0);
  midAirVictim.player.hp = 100;
  midAirVictim.player.shield = 0;
  strikeTargetWithVehicle(1, 'Driver', 'Malibu Coupe', midAirVictim, 8, 220, 6, 0, 6, sim.vehicles, sim.loot, () => {}, events);
  assert.equal(midAirVictim.player.alive, true);
  assert.ok(midAirVictim.player.ragdoll !== null && midAirVictim.player.vy > 0);

  applyCombatDamage(1, 'Shooter', midAirVictim, 120, 'Assault Rifle', false, sim.vehicles, sim.loot, () => {}, events, 10, 230);
  assert.equal(midAirVictim.player.alive, false);
  assert.ok(Math.abs(midAirVictim.player.vx) < 0.01, `expected gunfire death launch along shooter axis, got vx=${midAirVictim.player.vx}`);
  assert.ok(midAirVictim.player.vz < -COMBAT_RULES.deathRagdollSpeed + 0.01, `expected gunfire death launch away from shooter, got vz=${midAirVictim.player.vz}`);
  assert.ok(Math.abs(midAirVictim.player.vy - COMBAT_RULES.deathRagdollLift) < 0.01);
});

test('computeShotSpread reflects crouch tightening and air penalty, and pelletSpreadOffset distributes buckshot evenly', () => {
  const standAr = computeShotSpread('ar', 0.01, 0, false, false, false, true);
  const crouchAr = computeShotSpread('ar', 0.01, 0, false, true, false, true);
  const slideAr = computeShotSpread('ar', 0.01, 5, false, true, true, true);
  const airAr = computeShotSpread('ar', 0.01, 0, false, false, false, false);
  assert.ok(crouchAr < standAr, 'crouching stationary must tighten AR spread');
  assert.ok(airAr > standAr, 'jumping must widen AR spread');
  assert.ok(slideAr > crouchAr, 'sliding must not apply stationary crouch tightening');

  const standSg = computeShotSpread('shotgun', 0, 0, false, false, false, true);
  const crouchSg = computeShotSpread('shotgun', 0, 0, false, true, false, true);
  assert.equal(crouchSg, standSg, 'shotgun spread stays consistent while crouched');

  const rng = createRng(99);
  const spread = 0.06;
  const center = pelletSpreadOffset(0, WEAPONS.shotgun.pellets, spread, rng);
  assert.ok(Math.hypot(center.yaw, center.pitch) <= spread * COMBAT_RULES.shotgunCenterShare + 1e-6);

  const ringAngles: number[] = [];
  for (let i = 1; i < WEAPONS.shotgun.pellets; i++) {
    const off = pelletSpreadOffset(i, WEAPONS.shotgun.pellets, spread, rng);
    const r = Math.hypot(off.yaw, off.pitch);
    assert.ok(r >= spread * COMBAT_RULES.shotgunRingMin - 1e-6 && r <= spread + 1e-6);
    ringAngles.push(Math.atan2(off.pitch, off.yaw));
  }
  const quads = new Set(ringAngles.map((a) => Math.floor(((a + Math.PI) / (Math.PI * 2)) * 4) % 4));
  assert.equal(quads.size, 4, 'buckshot ring pellets must cover all four quadrants');
});

test('destroying a Malibu police cruiser with gunfire awards Cruiser Takedown cash and escalates wanted heat', () => {
  const sim = createCoastlineSim({ seed: 4242, startInCar: false });
  const h = sim.primaryHuman();
  const cop = sim.police.cops[0];
  assert.ok(cop);
  const coupe = sim.vehicles[0];
  assert.ok(coupe);
  h.player.x = coupe.car.x;
  h.player.z = coupe.car.z - 12;
  h.player.y = sim.world.groundAt(h.player.x, h.player.z);
  h.player.yaw = 0;
  h.player.pitch = -0.1;
  cop.x = h.player.x;
  cop.z = h.player.z + 6;
  cop.yaw = 0;
  cop.mode = 'patrol';
  cop.health = 0.6;
  selectHotbar(h.inv, 2);
  h.inv.cooldown = 0;

  const cashBefore = h.cash;
  const frames = new Map<number, InputFrame>();
  frames.set(1, { b: BTN.ACTIVE | BTN.FIRE | BTN.FIRE_P, yaw: 0, pitch: -0.1 });
  const evts = sim.step(frames);
  assert.ok(evts.some((e) => e.kind === 'cop-wrecked'), 'expected cop-wrecked event on shotgun blast');
  const payouts = evts.flatMap((e) => e.kind === 'cash' && e.actorId === 1 ? [e] : []);
  assert.deepEqual(payouts.filter((e) => e.reason === 'Cruiser Takedown').map((e) => e.delta), [BOUNTY_RULES.copTakedownReward]);
  const seatedOfficers = 2;
  assert.equal(h.kills, seatedOfficers, 'officers inside the destroyed cruiser count as eliminations');
  assert.equal(payouts.length, 1 + seatedOfficers);
  assert.equal(h.cash, cashBefore + payouts.reduce((sum, e) => sum + e.delta, 0));
  assert.ok(sim.police.heat.level >= 1, 'destroying a cruiser on foot must trigger police heat');
});

test('an ordinary grounded elimination stops movement without launching the body', () => {
  const sim = createCoastlineSim({ seed: 42, startInCar: false });
  const h = sim.primaryHuman();
  const p = h.player;
  p.vx = 4;
  p.vz = 2;
  p.sliding = true;
  p.grounded = true;
  const { x, z } = p;
  applyCombatDamage(2, 'Opponent', h, 300, 'AR', false, sim.vehicles, sim.loot, () => {}, [], x - 4, z - 3);
  assert.equal(p.alive, false);
  assert.equal(p.ragdoll, null);
  assert.equal(p.sliding, false);
  for (let i = 0; i < sim.tickHz; i++) sim.step(new Map());
  assert.deepEqual([p.x, p.z, p.vx, p.vy, p.vz], [x, z, 0, 0, 0]);
});

test('traffic can resolve a surface tie but never extend range or steal a nearer player hit', () => {
  assert.equal(vehicleRayLimit(20, 50, false), 20);
  assert.equal(vehicleRayLimit(20, 50, true), 20 + COMBAT_RULES.vehicleTolerance);
  assert.equal(vehicleRayLimit(49.99, 50, true), 50);
  assert.equal(vehicleRayLimit(50, 50, false), 50);
});
