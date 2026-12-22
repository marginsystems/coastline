import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { HOUSE_PLANS, HOUSE_STYLES } from '../../../sim/world/neighborhoods.ts';
import { RESIDENCE_LOOKS, residenceGeometry } from './residence-models.ts';
import { SKIN } from './residence-draft.ts';

test('each house drawing covers the walls that stop bullets and cars', () => {
  for (const style of HOUSE_STYLES) for (const mirrored of [false, true]) {
    const geometry = residenceGeometry(style, mirrored);
    geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox ?? assert.fail(style), { masses } = HOUSE_PLANS[style];
    const u0 = Math.min(...masses.map((mass) => mass.u0)), u1 = Math.max(...masses.map((mass) => mass.u1));
    const [left, right] = mirrored ? [-u1, -u0] : [u0, u1];
    assert.ok(min.x <= left + 0.05 && max.x >= right - 0.05, `${style} width`);
    assert.ok(min.x > left - 2 && max.x < right + 2, `${style} overhang`);
    assert.ok(min.z <= Math.min(...masses.map(({ back }) => back)) + 0.05 && max.z >= Math.max(...masses.map(({ front }) => front)) - 0.05, `${style} depth`);
    assert.ok(max.y >= Math.max(...masses.map(({ height }) => height)) - 0.05, `${style} height`);
  }
});

test('every design has windows, its own silhouette and a modest triangle count', () => {
  const sizes = new Set<number>();
  for (const style of HOUSE_STYLES) {
    const geometry = residenceGeometry(style, false), skins = geometry.getAttribute('aSkin');
    let glass = 0;
    for (let i = 0; i < skins.count; i++) if (skins.getX(i) === SKIN.glass) glass++;
    assert.ok(glass >= 18, `${style} windows`);
    assert.ok(skins.count / 3 < 3000, `${style} uses ${skins.count / 3}`);
    sizes.add(skins.count);
    assert.ok(RESIDENCE_LOOKS[style].walls.length >= 6);
  }
  assert.equal(sizes.size, HOUSE_STYLES.length);
});

test('no two faces of a house share a plane, so walls never flicker', () => {
  const axes = ['x', 'y', 'z'] as const;
  for (const style of HOUSE_STYLES) {
    const position = residenceGeometry(style, false).getAttribute('position'), planes = new Map<string, THREE.Vector3[][]>();
    for (let i = 0; i < position.count; i += 3) {
      const corners = [0, 1, 2].map((k) => new THREE.Vector3(position.getX(i + k), position.getY(i + k), position.getZ(i + k)));
      const [a, b, c] = corners;
      assert.ok(a && b && c);
      const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize(), axis = axes.find((name) => Math.abs(normal[name]) > 0.9999);
      if (!axis) continue;
      const key = `${axis} ${Math.sign(normal[axis])} ${a[axis].toFixed(2)}`;
      planes.set(key, [...planes.get(key) ?? [], corners]);
    }
    for (const [key, faces] of planes) {
      const [u, v] = axes.filter((name) => name !== key[0]);
      assert.ok(u && v);
      const flat = faces.map((face) => new THREE.Triangle(...face.map((corner) => new THREE.Vector3(corner[u], corner[v], 0)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3]));
      const middle = new THREE.Vector3(), weights = new THREE.Vector3();
      for (const [i, face] of flat.entries()) for (const [k, other] of flat.entries()) {
        if (i === k || face.getArea() < 1e-4 || other.getArea() < 1e-4) continue;
        face.getMidpoint(middle);
        const at = other.getBarycoord(middle, weights);
        assert.ok(!at || Math.min(at.x, at.y, at.z) < 0.01, `${style} faces meet on ${key} at ${middle.x.toFixed(2)} ${middle.y.toFixed(2)}`);
      }
    }
  }
});

test('everything a house puts on the ground at bumper height is solid, and every solid is drawn', () => {
  const low = 0.45, high = 1.2, slack = 0.22, step = 0.12, doorway = 0.7;
  for (const style of HOUSE_STYLES) {
    const { masses, fittings, door, entry } = HOUSE_PLANS[style], position = residenceGeometry(style, false).getAttribute('position');
    const corners = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] as const, point = new THREE.Vector3(), drawn = new Set<number>();
    const solids = [...masses.filter(({ part }) => part !== 'upper' || style !== 'modern'), ...fittings];
    for (let i = 0; i < position.count; i += 3) {
      const [a, b, c] = corners;
      a.fromBufferAttribute(position, i);
      b.fromBufferAttribute(position, i + 1);
      c.fromBufferAttribute(position, i + 2);
      if (Math.max(a.y, b.y, c.y) < low || Math.min(a.y, b.y, c.y) > high) continue;
      const parts = Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / step);
      for (let p = 0; p <= parts; p++) for (let q = 0; q <= parts - p; q++) {
        point.set(0, 0, 0).addScaledVector(a, p / parts).addScaledVector(b, q / parts).addScaledVector(c, (parts - p - q) / parts);
        if (point.y < low || point.y > high) continue;
        const inside = solids.findIndex((solid) => point.x > solid.u0 - slack && point.x < solid.u1 + slack && point.z > solid.back - slack && point.z < solid.front + slack);
        assert.ok(inside >= 0 || (Math.abs(point.x - door) < 0.6 && point.z > entry - slack && point.z < entry + doorway), `${style} draws something hollow at ${point.x.toFixed(2)},${point.y.toFixed(2)},${point.z.toFixed(2)}`);
        for (const [k, { u0, u1, back, front }] of solids.entries()) if (point.x > u0 - slack && point.x < u1 + slack && point.z > back - slack && point.z < front + slack) drawn.add(k);
      }
    }
    assert.equal(drawn.size, solids.length, `${style} has an invisible wall`);
  }
});
