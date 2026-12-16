import assert from 'node:assert/strict';
import test from 'node:test';
import { DT } from '../clock.ts';
import { fireActorWeapon, type SimEvent } from '../combat.ts';
import { createInventory, pickupWeapon } from '../inventory.ts';
import { createLootState } from '../loot.ts';
import { createPlayerState, placePlayerOnFoot } from '../player.ts';
import { createRng } from '../rng.ts';
import { createWorld } from '../world.ts';
import {
  blastInteriorProps,
  createInteriorPropRegistry,
  nudgeInteriorProps,
  nudgeInteriorPropsByVehicle,
  rayHitInteriorProp,
  stepInteriorProps,
} from './interior-props.ts';

test('deterministic interior props populate garages, warehouses, office floors, shops, and residences', () => {
  const world = createWorld();
  const reg = world.malibu.interiorProps;
  assert.ok(reg.defs.length > 500, `expected >500 interior props, got ${reg.defs.length}`);

  const counts = new Map<string, number>();
  for (const def of reg.defs) {
    counts.set(def.kind, (counts.get(def.kind) ?? 0) + 1);
  }
  assert.ok((counts.get('fuel-drum') ?? 0) >= 4, 'garages/warehouses/abandoned must have fuel drums');
  assert.ok((counts.get('propane-tank') ?? 0) >= 10, 'garages and houses must have propane tanks');
  assert.ok((counts.get('server-node') ?? 0) >= 200, 'multi-story office server rooms must have explosive server nodes');
  assert.ok((counts.get('office-chair') ?? 0) >= 200, 'office floors must have movable office chairs');
  assert.ok((counts.get('barstool') ?? 0) >= 20, 'cafes and break rooms must have barstools');
  assert.ok((counts.get('crate') ?? 0) >= 10, 'shops/garages/warehouses must have crates');
  assert.ok((counts.get('vase') ?? 0) >= 20, 'shops and homes must have fragile vases');
  assert.equal(reg.activeIds.size, 0, 'all props start sleeping at zero per-frame cost');
});

test('walking nudge moves movable interior props, respects walls, and settles back to sleep', () => {
  const world = createWorld();
  const reg = world.malibu.interiorProps;
  const chairDef = reg.defs.find((d) => d.kind === 'office-chair');
  assert.ok(chairDef, 'expected an office-chair prop');
  const st = reg.states[chairDef.id];
  assert.ok(st);
  const startX = st.x;
  const startZ = st.z;
  const startVersion = reg.version;

  const idleNudge = nudgeInteriorProps(reg, startX - 0.35, chairDef.floorY, startZ, 0, 0, 0.38, 1.75);
  assert.equal(idleNudge, false, 'stationary player must not launch adjacent props');

  const nudged = nudgeInteriorProps(reg, startX - 0.35, chairDef.floorY, startZ, 4.5, 0, 0.38, 1.75);
  assert.equal(nudged, true);
  assert.ok(reg.version > startVersion);
  assert.ok(reg.activeIds.has(chairDef.id));

  const events: SimEvent[] = [];
  for (let i = 0; i < 240; i++) {
    stepInteriorProps(reg, world.pushCircleOut, DT, events);
  }
  const movedDist = Math.hypot(st.x - startX, st.z - startZ);
  assert.ok(movedDist > 0.25 && movedDist < 6.0, `expected chair to move 0.25..6m without teleporting, moved ${movedDist.toFixed(3)}m`);
  assert.ok(Math.abs(st.y - chairDef.floorY) < 0.01, `expected chair on floorY ${chairDef.floorY}, got ${st.y}`);
  assert.equal(reg.activeIds.has(chairDef.id), false, 'settled prop must return to sleep');
});

test('gunfire shatters fragile interior props and removes them from further ray hits', () => {
  const world = createWorld();
  const reg = world.malibu.interiorProps;
  const vaseDef = reg.defs.find((d) => d.kind === 'vase');
  assert.ok(vaseDef, 'expected a fragile vase prop');
  const st = reg.states[vaseDef.id];
  assert.ok(st);

  const player = createPlayerState(0, 0, 0);
  const inv = createInventory();
  pickupWeapon(inv, 'ar', 'rare', 30, false);
  inv.activeSlot = 1;
  const eyeOffset = 1.52;
  const targetY = st.y + vaseDef.halfY;
  let shooterX = st.x;
  let shooterZ = st.z;
  let aimDirX = 1;
  let aimDirZ = 0;
  for (let a = 0; a < 8; a++) {
    const ang = (a / 8) * Math.PI * 2;
    const candX = st.x + Math.cos(ang) * 1.25;
    const candZ = st.z + Math.sin(ang) * 1.25;
    const toX = st.x - candX;
    const toZ = st.z - candZ;
    const dy0 = targetY - (vaseDef.floorY + eyeOffset);
    const len = Math.hypot(Math.hypot(toX, toZ), dy0);
    const wd = world.shotRayDist(
      { x: candX, y: vaseDef.floorY + eyeOffset, z: candZ },
      { x: toX / len, y: dy0 / len, z: toZ / len },
      len + 0.2,
    );
    if (wd > len - 0.15) {
      shooterX = candX;
      shooterZ = candZ;
      aimDirX = toX / Math.hypot(toX, toZ);
      aimDirZ = toZ / Math.hypot(toX, toZ);
      break;
    }
  }
  placePlayerOnFoot(player, shooterX, vaseDef.floorY, shooterZ, Math.atan2(aimDirX, aimDirZ), false);
  const dy = targetY - (player.y + eyeOffset);
  player.pitch = Math.atan2(dy, 1.25);

  const preHit = rayHitInteriorProp(
    reg,
    { x: shooterX, y: player.y + eyeOffset, z: shooterZ },
    { x: aimDirX * Math.cos(player.pitch), y: Math.sin(player.pitch), z: aimDirZ * Math.cos(player.pitch) },
    10,
  );
  assert.equal(preHit?.id, vaseDef.id);

  const events: SimEvent[] = [];
  const fired = fireActorWeapon(
    { id: 1, name: 'Tester', player, inv },
    [],
    true,
    0,
    world,
    createRng(7),
    [],
    [],
    createLootState([], [], createRng(1)),
    () => undefined,
    events,
  );
  assert.equal(fired, true);
  const propHit = events.find((e) => e.kind === 'interior-prop-hit' && e.propId === vaseDef.id);
  assert.ok(propHit && propHit.kind === 'interior-prop-hit', 'expected interior-prop-hit event');
  assert.equal(propHit.shattered, true);
  assert.equal(st.broken, true);

  const postHit = rayHitInteriorProp(
    reg,
    { x: shooterX, y: player.y + eyeOffset, z: shooterZ },
    { x: aimDirX * Math.cos(player.pitch), y: Math.sin(player.pitch), z: aimDirZ * Math.cos(player.pitch) },
    10,
  );
  assert.notEqual(postHit?.id, vaseDef.id, 'shattered fragile prop must not intercept later shots');
});

test('shooting a garage fuel drum explodes it, damages nearby actors, throws movable props, and chain-ignites adjacent drums', () => {
  const world = createWorld();
  const reg = world.malibu.interiorProps;
  const drums = reg.defs.filter((d) => d.kind === 'fuel-drum');
  assert.ok(drums.length >= 2);
  let pairA = drums[0];
  let pairB = drums[1];
  for (const a of drums) {
    const close = drums.find((b) => b.id !== a.id && Math.hypot(b.spawnX - a.spawnX, b.spawnZ - a.spawnZ) < 3.0);
    if (close) {
      pairA = a;
      pairB = close;
      break;
    }
  }
  assert.ok(pairA && pairB);
  assert.ok(Math.hypot(pairB.spawnX - pairA.spawnX, pairB.spawnZ - pairA.spawnZ) < 3.0);

  const nearMovable = reg.defs.find(
    (d) => d.behavior === 'movable' && Math.hypot(d.spawnX - pairA.spawnX, d.spawnZ - pairA.spawnZ) < 6.0,
  );
  assert.ok(nearMovable, 'expected a movable prop inside blast radius of the fuel drum');

  const shooterPlayer = createPlayerState(0, 0, 0);
  const shooterInv = createInventory();
  pickupWeapon(shooterInv, 'sniper', 'epic', 5, false);
  shooterInv.activeSlot = 1;
  const stA = reg.states[pairA.id];
  assert.ok(stA);
  const dx = pairA.spawnX - pairB.spawnX;
  const dz = pairA.spawnZ - pairB.spawnZ;
  const len = Math.hypot(dx, dz) || 1;
  const nx = dx / len;
  const nz = dz / len;
  const sx = pairA.spawnX + nx * 1.4;
  const sz = pairA.spawnZ + nz * 1.4;
  placePlayerOnFoot(shooterPlayer, sx, pairA.floorY, sz, Math.atan2(-nx, -nz), false);
  const dy = (pairA.floorY + pairA.halfY) - (shooterPlayer.y + 1.52);
  shooterPlayer.pitch = Math.atan2(dy, 1.4);

  const bystander = createPlayerState(0, 0, 0);
  placePlayerOnFoot(bystander, pairA.spawnX - nz * 2.0, pairA.floorY, pairA.spawnZ + nx * 2.0, 0, false);
  const bystanderTarget = { id: 2, name: 'Bystander', player: bystander, inv: createInventory() };
  const healthBefore = bystander.hp + bystander.shield;

  const events: SimEvent[] = [];
  const fired = fireActorWeapon(
    { id: 1, name: 'Shooter', player: shooterPlayer, inv: shooterInv },
    [bystanderTarget],
    true,
    0,
    world,
    createRng(11),
    [],
    [],
    createLootState([], [], createRng(1)),
    () => undefined,
    events,
  );
  assert.equal(fired, true);
  assert.equal(stA.exploded, true, 'fuel drum must detonate on sniper hit');
  assert.ok(events.some((e) => e.kind === 'interior-prop-explode' && e.propId === pairA.id));
  const damageTaken = healthBefore - (bystander.hp + bystander.shield);
  assert.ok(damageTaken >= 30 && damageTaken <= 60, `expected quadratic radial blast damage 30..60 at 2m, got ${damageTaken}`);

  const stB = reg.states[pairB.id];
  assert.ok(stB);
  assert.ok(stB.fuse > 0, `adjacent drum must be chain-ignited with fuse > 0, got ${stB.fuse}`);

  const movableSt = reg.states[nearMovable.id];
  assert.ok(movableSt);
  const movStartX = movableSt.x;
  const movStartZ = movableSt.z;

  const chainEvents: SimEvent[] = [];
  let chainExploded = false;
  for (let i = 0; i < 60; i++) {
    stepInteriorProps(reg, world.pushCircleOut, DT, chainEvents, (blast) => {
      if (blast.propId === pairB.id) chainExploded = true;
    });
  }
  assert.equal(stB.exploded, true, 'chain-ignited drum must explode after fuse');
  assert.equal(chainExploded, true, 'onExplode callback must fire for chain explosion');
  assert.ok(chainEvents.some((e) => e.kind === 'interior-prop-explode' && e.propId === pairB.id));
  assert.ok(Math.hypot(movableSt.x - movStartX, movableSt.z - movStartZ) > 0.35, 'blast must throw nearby movable prop');
});

test('blastInteriorProps ignites office server-node battery racks and launches office chairs', () => {
  const world = createWorld();
  const reg = world.malibu.interiorProps;
  const serverNode = reg.defs.find((d) => d.kind === 'server-node');
  assert.ok(serverNode, 'expected server-node prop inside office server room');
  const affected = blastInteriorProps(reg, serverNode.spawnX, serverNode.spawnY + 0.5, serverNode.spawnZ, 6.5, 11, 90, 1);
  assert.ok(affected >= 2, `expected blast to affect >=2 server room props, got ${affected}`);
  const st = reg.states[serverNode.id];
  assert.ok(st && st.fuse > 0);
});

test('nudgeInteriorPropsByVehicle moves crates, shatters fragile props, and ignites explosive drums on hard ram', () => {
  const world = createWorld();
  const reg = world.malibu.interiorProps;
  const crate = reg.defs.find((d) => d.behavior === 'movable');
  const vase = reg.defs.find((d) => d.behavior === 'fragile');
  const drum = reg.defs.find((d) => d.behavior === 'explosive');
  assert.ok(crate && vase && drum);

  const crateSt = reg.states[crate.id];
  const vaseSt = reg.states[vase.id];
  const drumSt = reg.states[drum.id];
  assert.ok(crateSt && vaseSt && drumSt);

  const hitCrate = nudgeInteriorPropsByVehicle(reg, crate.spawnX - 1.0, crate.floorY, crate.spawnZ, 5.0, 0, 1.6, 1.5, 1);
  assert.equal(hitCrate, true);
  assert.ok(crateSt.vx > 2.0 && crateSt.active);

  const creepCrate = reg.defs.find((d) => d.behavior === 'movable' && d.id !== crate.id);
  assert.ok(creepCrate);
  const creepSt = reg.states[creepCrate.id];
  assert.ok(creepSt);
  assert.equal(nudgeInteriorPropsByVehicle(reg, creepCrate.spawnX - 1.5, creepCrate.floorY, creepCrate.spawnZ, 0.5, 0, 1.6, 1.5, 1), true);
  assert.ok(creepSt.vx > 0.3 && creepSt.vx < 1.5, `creep-speed contact must nudge gently, got vx=${creepSt.vx}`);

  const hitVase = nudgeInteriorPropsByVehicle(reg, vase.spawnX - 1.0, vase.floorY, vase.spawnZ, 4.0, 0, 1.6, 1.5, 1);
  assert.equal(hitVase, true);
  assert.equal(vaseSt.broken, true);
  assert.equal(vaseSt.integrity, 0);

  const uncrewed = nudgeInteriorPropsByVehicle(reg, drum.spawnX - 1.0, drum.floorY, drum.spawnZ, 8.0, 0, 1.6, 1.5, null);
  assert.equal(uncrewed, true);
  assert.equal(drumSt.fuse, 0, 'unoccupied vehicle must not ignite explosive drums with synthetic attacker');

  const hitDrum = nudgeInteriorPropsByVehicle(reg, drum.spawnX - 1.0, drum.floorY, drum.spawnZ, 8.0, 0, 1.6, 1.5, 2);
  assert.equal(hitDrum, true);
  assert.ok(drumSt.fuse > 0 && drumSt.fuse <= 0.14);
  assert.equal(drumSt.attackerId, 2);
});

test('prop-to-prop collisions transfer momentum, wake sleeping neighbors, shatter fragile props, and respect floor separation', () => {
  const reg = createInteriorPropRegistry([
    { kind: 'crate', x: 0, floorY: 0, z: 0, yaw: 0 },
    { kind: 'crate', x: 0.68, floorY: 0, z: 0, yaw: 0 },
    { kind: 'vase', x: 1.32, floorY: 0, z: 0, yaw: 0 },
    { kind: 'crate', x: 0.68, floorY: 3.4, z: 0, yaw: 0 },
  ]);
  const a = reg.states[0];
  const b = reg.states[1];
  const vase = reg.states[2];
  const upper = reg.states[3];
  assert.ok(a && b && vase && upper);

  a.vx = 6.0;
  a.active = true;
  a.revision = 1;
  reg.activeIds.add(0);
  reg.touchedIds.add(0);

  const events: SimEvent[] = [];
  for (let i = 0; i < 12; i++) {
    stepInteriorProps(reg, () => null, DT, events);
  }
  assert.ok(b.x > 0.72, `expected crate B to be knocked forward, got x=${b.x}`);
  assert.ok(b.revision >= 1 && reg.touchedIds.has(1), 'woken neighbor must bump sync revision');
  assert.equal(vase.broken, true, 'hard prop-to-prop impact must shatter fragile vase');
  assert.equal(upper.active, false, 'upper-floor prop must not collide with ground-floor props');
  assert.equal(upper.x, 0.68);
});
