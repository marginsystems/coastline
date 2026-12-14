import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { townCrossings } from '../../../sim/world/town.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { buildStreetCorners, cornerCurve, planStreetCorners, STREET_CORNER } from './street-corners.ts';

const world = buildWorld(MALIBU), crossings = townCrossings(world), corners = planStreetCorners(world, crossings);

test('a crossroads gets four corners and a side street two', () => {
  const at = (a: string, b: string): number => corners.filter((corner) => [a, b].every((id) => corner.a.road.id === id || corner.b.road.id === id)).length;
  assert.equal(at('avenue-0', 'street--80'), 4);
  assert.equal(at('palm-canyon', 'heron'), 4);
  assert.equal(at('harbor', 'heron'), 4);
  assert.equal(at('overlook', 'heron'), 2);
  assert.equal(at('seaview', 'avenue-400'), 2);
});

test('every corner is a short turn that starts on one kerb and ends on the other', () => {
  for (const corner of corners) {
    assert.ok(Math.abs(corner.a.station - corner.a.from) < 18 && Math.abs(corner.b.station - corner.b.from) < 18, `${corner.a.road.id} ${corner.b.road.id}`);
    const curve = cornerCurve(corner, 0), first = curve[0], last = curve[curve.length - 1];
    assert.equal(curve.length, STREET_CORNER.segments + 1);
    assert.ok(first && last && Math.hypot(first[0] - last[0], first[1] - last[1]) < 22);
  }
});

test('corner surfaces face up', () => {
  const { asphalt, walks, curbs, gutters } = buildStreetCorners(world, crossings, 0.05);
  for (const part of [...asphalt, ...walks, ...curbs, ...gutters]) {
    const normal = part.getAttribute('normal');
    assert.ok(normal instanceof THREE.BufferAttribute);
    for (let i = 0; i < normal.count; i++) assert.ok(normal.getY(i) > -1e-6);
  }
});
