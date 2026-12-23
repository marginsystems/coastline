import assert from 'node:assert/strict';
import test from 'node:test';
import { WORLD_EVENTS, type WorldEventMarker } from '../sim/world-events.ts';
import {
  EVENT_WAYPOINT,
  computeConvoyRamDamage,
  CONVOY_COMBAT,
  rayHitsConvoy,
  throwableHitsConvoy,
  worldEventMapDot,
  worldEventWaypoint,
} from './world-events-combat.ts';

function activeConvoy(overrides: Partial<WorldEventMarker> = {}): WorldEventMarker {
  return {
    kind: 'armored-convoy',
    phase: 'active',
    title: WORLD_EVENTS.convoy.title,
    subtitle: WORLD_EVENTS.convoy.subtitle,
    x: 0,
    z: 20,
    radius: WORLD_EVENTS.convoy.interceptRadius,
    progress: 0.25,
    timeRemaining: 75,
    contested: false,
    convoyYaw: 0,
    convoyHpRatio: 0.75,
    convoyStalled: false,
    ...overrides,
  };
}

test('rayHitsConvoy intersects rotated convoy hull and ignores misses or inactive phases', () => {
  const convoy = activeConvoy();
  const hit = rayHitsConvoy({ x: 0, y: 1.2, z: 0 }, { x: 0, y: 0, z: 1 }, 60, convoy, 0);
  assert.ok(hit);
  assert.ok(Math.abs(hit.z - (20 - CONVOY_COMBAT.halfLength)) < 1e-4);

  const clipped = rayHitsConvoy({ x: 0, y: 1.2, z: 0 }, { x: 0, y: 0, z: 1 }, 10, convoy, 0);
  assert.equal(clipped, null);

  const miss = rayHitsConvoy({ x: 4, y: 1.2, z: 0 }, { x: 0, y: 0, z: 1 }, 60, convoy, 0);
  assert.equal(miss, null);

  const rotated = activeConvoy({ convoyYaw: Math.PI * 0.5 });
  const sideHit = rayHitsConvoy({ x: 2.8, y: 1.2, z: 0 }, { x: 0, y: 0, z: 1 }, 60, rotated, 0);
  assert.ok(sideHit);
  assert.ok(Math.abs(sideHit.z - (20 - CONVOY_COMBAT.halfWidth)) < 1e-4);

  const announced = activeConvoy({ phase: 'announce' });
  assert.equal(rayHitsConvoy({ x: 0, y: 1.2, z: 0 }, { x: 0, y: 0, z: 1 }, 60, announced, 0), null);
});

test('throwableHitsConvoy scores frag armor damage and EMP convoy stalls', () => {
  const convoy = activeConvoy({ x: 10, z: 30 });

  const frag = throwableHitsConvoy('frag', 10, 0.8, 30, 9.5, convoy, 0);
  assert.ok(frag.damage > 150);
  assert.equal(frag.empStallSeconds, 0);

  const emp = throwableHitsConvoy('emp', 14, 0.5, 30, 11.5, convoy, 0);
  assert.equal(emp.damage, CONVOY_COMBAT.empHullDamage);
  assert.equal(emp.empStallSeconds, WORLD_EVENTS.convoy.stallSeconds);

  const smoke = throwableHitsConvoy('smoke', 10, 0.8, 30, 7.2, convoy, 0);
  assert.equal(smoke.damage, 0);
  assert.equal(smoke.empStallSeconds, 0);

  const far = throwableHitsConvoy('frag', 40, 0.8, 30, 9.5, convoy, 0);
  assert.equal(far.damage, 0);
});

test('computeConvoyRamDamage enforces speed and contact radius thresholds', () => {
  const convoy = activeConvoy({ x: 0, z: 0 });
  assert.equal(computeConvoyRamDamage(2, 0, 5, convoy), 0);
  assert.equal(computeConvoyRamDamage(10, 0, 25, convoy), 0);
  const ram = computeConvoyRamDamage(2.5, 0, 20, convoy);
  assert.ok(ram >= CONVOY_COMBAT.ramMinDamage && ram <= CONVOY_COMBAT.ramMaxDamage);
});

test('worldEventMapDot and worldEventWaypoint expose pinned event markers during announce and active phases', () => {
  const announced = activeConvoy({ phase: 'announce', kind: 'king-of-the-pier', x: 700, z: 740 });
  const dot = worldEventMapDot(announced);
  assert.deepEqual(dot, { x: 700, z: 740, kind: 'event', flash: true, pinToRim: true });

  const wpAnnounce = worldEventWaypoint(announced, 2.5, 40);
  assert.equal(wpAnnounce?.kind, 'event');
  assert.equal(wpAnnounce?.label, 'SOON · PIER EVENT');
  assert.equal(wpAnnounce?.y, 2.5);

  const wpActive = worldEventWaypoint(activeConvoy(), 1.2, EVENT_WAYPOINT.withinMetres);
  assert.equal(wpActive?.label, 'CONVOY');
  assert.equal(worldEventMapDot(null), null);
  assert.equal(worldEventWaypoint(null, 0, 0), null);
  assert.equal(worldEventWaypoint(activeConvoy(), 1.2, EVENT_WAYPOINT.withinMetres + 1), null);
});
