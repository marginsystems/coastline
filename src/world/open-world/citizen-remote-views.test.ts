import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildCitizenWorld } from '../../../sim/world/citizens.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import {
  applyRemoteCitizenVehicleImpulse,
  stepEvictedCitizenDrivers,
  stepRemoteCitizenRenders,
  upsertRemoteCitizenRender,
  type EvictedCitizenDriver,
  type EvictedDriverConfig,
  type RemoteCitizenRender,
} from './citizen-remote-views.ts';

const world = buildWorld(MALIBU);
const registry = buildCitizenWorld(world);
const evCfg: EvictedDriverConfig = {
  kerbSide: -1.65,
  stepBack: -0.35,
  pauseSeconds: 0.7,
  walkSpeed: 1.38,
  walkSeconds: 14,
  lifetimeSeconds: 24,
};

test('upsertRemoteCitizenRender spawns evicted driver on wreck and expires stale remote entries', () => {
  const remotes = new Map<number, RemoteCitizenRender>();
  const vehIds = new Set<number>();
  const knownWrecked = new Set<number>();
  const evicted = new Map<number, EvictedCitizenDriver>();

  upsertRemoteCitizenRender(remotes, knownWrecked, evicted, registry, evCfg, {
    id: 0, phase: 'driving-to-work', x: 10, z: 20, yaw: 0, speed: 0, paint: 0xffffff,
    moodTag: 'stressed', energy: 80, stress: 50, aggression: 40,
    inVehicle: true, braking: true, wrecked: true, walking: false, delayMinutes: 10,
    vx: 0, vz: 0, steer: 0, yawRate: 0,
  }, 1.0);

  assert.equal(evicted.size, 1);
  stepEvictedCitizenDrivers(evicted, evCfg, 1.0);
  const driver = evicted.get(0);
  assert.ok(driver && driver.walking);

  stepRemoteCitizenRenders(remotes, vehIds, 3.5, 5.0, 0.1);
  assert.equal(remotes.size, 0);
});

test('remote NPC vehicles predict curved turns and apply frame-0 collision impulse without stale snapshot snap-back', () => {
  const remotes = new Map<number, RemoteCitizenRender>();
  const vehIds = new Set<number>([3]);
  const knownWrecked = new Set<number>();
  const evicted = new Map<number, EvictedCitizenDriver>();

  upsertRemoteCitizenRender(remotes, knownWrecked, evicted, registry, evCfg, {
    id: 3, phase: 'driving-to-work', x: 0, z: 0, yaw: 0, speed: 10, paint: 0x334455,
    moodTag: 'calm', energy: 90, stress: 10, aggression: 10,
    inVehicle: true, braking: false, wrecked: false, walking: false, delayMinutes: 0,
    vx: 0, vz: 10, steer: 0.28, yawRate: 0.55,
  }, 1.0);

  stepRemoteCitizenRenders(remotes, vehIds, 3.5, 1.05, 0.05);
  const r = remotes.get(3);
  assert.ok(r && r.yaw > 0.02 && r.steer > 0.2);

  assert.equal(applyRemoteCitizenVehicleImpulse(remotes, 3, 7, 0, 1.8), true);
  upsertRemoteCitizenRender(remotes, knownWrecked, evicted, registry, evCfg, {
    id: 3, phase: 'driving-to-work', x: 0, z: 0.5, yaw: 0.02, speed: 10, paint: 0x334455,
    moodTag: 'calm', energy: 90, stress: 10, aggression: 10,
    inVehicle: true, braking: false, wrecked: false, walking: false, delayMinutes: 0,
    vx: 0, vz: 10, steer: 0.28, yawRate: 0.55,
  }, 1.08);
  assert.ok(r.vehicle.vx > 5, 'stale pre-crash snapshot during grace window must be rejected before touching vehicle.vx');
  stepRemoteCitizenRenders(remotes, vehIds, 3.5, 1.1, 0.02);
  assert.ok(r.vx > 4.5, 'stepped remote vehicle must preserve local crash knockback during grace window');
});

test('a delayed citizen packet cannot coast through a queue for a full second', () => {
  const remotes = new Map<number, RemoteCitizenRender>();
  const ids = new Set([3]);
  upsertRemoteCitizenRender(remotes, new Set(), new Map(), registry, evCfg, {
    id: 3, phase: 'driving-to-work', x: 0, z: 0, yaw: 0, speed: 10, paint: 0,
    moodTag: 'calm', energy: 90, stress: 10, aggression: 10, inVehicle: true,
    braking: false, wrecked: false, walking: false, delayMinutes: 0, vx: 0, vz: 10, steer: 0, yawRate: 0,
  }, 0);
  for (let i = 1; i <= 20; i++) stepRemoteCitizenRenders(remotes, ids, 3.5, i / 20, 0.05);
  const car = remotes.get(3);
  assert.ok(car && car.z > 0.5 && car.z <= 1.31);
});
