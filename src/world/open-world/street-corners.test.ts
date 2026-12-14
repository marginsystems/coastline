import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { townCrossings } from '../../../sim/world/town.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { roadPointAt } from '../../../sim/world/roads.ts';
import { sideJunctions, streetGaps, streetPavement } from './town-curbs.ts';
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

test('the straight kerb and sidewalk start exactly where the corner ends', () => {
  const pavements = new Map<string, ReturnType<typeof streetPavement>>(), point = new THREE.Vector3(), triangle = new THREE.Triangle();
  const covers = (geometry: THREE.BufferGeometry, x: number, z: number): boolean => {
    const index = geometry.getIndex() ?? assert.fail(), position = geometry.getAttribute('position');
    for (let i = 0; i < index.count; i += 3) {
      if (Math.abs(position.getX(index.getX(i)) - x) > 8 || Math.abs(position.getZ(index.getX(i)) - z) > 8) continue;
      triangle.setFromAttributeAndIndices(position, index.getX(i), index.getX(i + 1), index.getX(i + 2));
      for (const corner of [triangle.a, triangle.b, triangle.c]) corner.y = 0;
      if (triangle.getArea() > 1e-9 && triangle.containsPoint(point.set(x, 0, z))) return true;
    }
    return false;
  };
  for (const corner of corners) for (const { road, side, station, from } of [corner.a, corner.b]) {
    const key = `${road.id} ${side}`, gaps = streetGaps(world, road, crossings);
    const pavement = pavements.get(key) ?? streetPavement(road, side, 0.05, sideJunctions(gaps, side), gaps.crossings, []);
    pavements.set(key, pavement);
    const at = roadPointAt(road, station + Math.sign(station - from) * road.spacing * 0.4);
    for (const [part, out] of [['curb', 0.16], ['walk', 2]] as const) {
      const lateral = side * (road.halfWidth + out);
      assert.ok(covers(pavement[part], at.x + at.nx * lateral, at.z + at.nz * lateral), `${key} ${part} at ${station}`);
    }
  }
});
