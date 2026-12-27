import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { HOUSE_PLANS, HOUSE_STYLES } from '../../../sim/world/neighborhoods.ts';
import { RESIDENCE_INTERIOR, RESIDENCE_LAYOUTS } from '../../../sim/world/residence-interiors.ts';
import { RESIDENCE_LOOKS, SERVICE, residenceGeometry } from './residence-models.ts';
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

test('front trim leaves standing room across every entrance', () => {
  for (const style of HOUSE_STYLES) for (const mirrored of [false, true]) {
    const { door } = RESIDENCE_LAYOUTS[style];
    const x = mirrored ? -door.u : door.u;
    const passage = new THREE.Box3(
      new THREE.Vector3(x - 0.425, door.step + 0.02, door.front - 0.16),
      new THREE.Vector3(x + 0.425, door.step + 1.91, door.front + 1.4),
    );
    const position = residenceGeometry(style, mirrored).getAttribute('position');
    const face = new THREE.Triangle();
    for (let i = 0; i < position.count; i += 3) {
      face.setFromAttributeAndIndices(position, i, i + 1, i + 2);
      assert.ok(!passage.intersectsTriangle(face), style);
    }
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

interface Glass { readonly normal: THREE.Vector3; readonly corners: readonly THREE.Vector3[]; readonly centre: THREE.Vector3; readonly span: number }

function glassOf(geometry: THREE.BufferGeometry): Glass[] {
  const position = geometry.getAttribute('position'), normals = geometry.getAttribute('normal'), skins = geometry.getAttribute('aSkin'), found: Glass[] = [];
  for (let i = 0; i < position.count; i += 6) {
    if (skins.getX(i) !== SKIN.glass) continue;
    const box = new THREE.Box3().setFromPoints([0, 1, 2, 3, 4, 5].map((k) => new THREE.Vector3().fromBufferAttribute(position, i + k)));
    const { min, max } = box, normal = new THREE.Vector3().fromBufferAttribute(normals, i), side = Math.abs(normal.x) > 0.5;
    const corners = [min.y, max.y].flatMap((y) => [0, 1].map((end) => side ? new THREE.Vector3(max.x, y, end ? max.z : min.z) : new THREE.Vector3(end ? max.x : min.x, y, max.z)));
    found.push({ normal, corners, centre: box.getCenter(new THREE.Vector3()), span: side ? max.z - min.z : max.x - min.x });
  }
  return found;
}

test('every window lies fully on the wall behind it, never past a sloping roof', () => {
  const backing = 0.2;
  for (const style of HOUSE_STYLES) {
    const geometry = residenceGeometry(style, false), position = geometry.getAttribute('position'), normals = geometry.getAttribute('normal'), skins = geometry.getAttribute('aSkin');
    const walls: { normal: THREE.Vector3; triangle: THREE.Triangle }[] = [];
    for (let i = 0; i < position.count; i += 3) {
      if (skins.getX(i) === SKIN.glass) continue;
      walls.push({ normal: new THREE.Vector3().fromBufferAttribute(normals, i), triangle: new THREE.Triangle().setFromAttributeAndIndices(position, i, i + 1, i + 2) });
    }
    const onto = new THREE.Vector3(), plane = new THREE.Plane();
    for (const { normal, corners, centre } of glassOf(geometry)) for (const corner of corners) {
      const held = walls.some((wall) => {
        if (wall.normal.dot(normal) < 0.999) return false;
        const away = wall.triangle.getPlane(plane).distanceToPoint(corner);
        return away > 0 && away < backing && wall.triangle.containsPoint(plane.projectPoint(corner, onto));
      });
      assert.ok(held, `${style} window at ${centre.x.toFixed(1)}, ${centre.y.toFixed(1)}, ${centre.z.toFixed(1)} hangs over the edge of its wall`);
    }
  }
});

test('no side or back wall in open view is left without a window', () => {
  const step = 0.2, passage = 0.9, blank = 9;
  for (const style of HOUSE_STYLES) {
    const { masses } = HOUSE_PLANS[style], glass = glassOf(residenceGeometry(style, false));
    for (const mass of masses) for (const face of ['back', 'left', 'right'] as const) {
      const x = face === 'left' ? -1 : face === 'right' ? 1 : 0, z = x ? 0 : -1, plane = face === 'back' ? mass.back : x < 0 ? mass.u0 : mass.u1;
      const [from, to] = x ? [mass.back, mass.front] : [mass.u0, mass.u1];
      let open = 0;
      for (let along = from + step / 2; along < to; along += step) for (let y = step / 2; y < mass.height; y += step) {
        const u = x ? plane + x * passage : along, w = x ? along : plane + z * passage;
        if (!masses.some((other) => other !== mass && u > other.u0 && u < other.u1 && w > other.back && w < other.front && y < other.height)) open += step * step;
      }
      if (open < blank) continue;
      const seen = glass.some(({ normal, centre }) => normal.x * x + normal.z * z > 0.9 && Math.abs((x ? centre.x : centre.z) - plane) < 0.2 && (x ? centre.z : centre.x) > from && (x ? centre.z : centre.x) < to);
      assert.ok(seen, `${style} ${mass.part} ${face} wall is blank over ${open.toFixed(0)} m2`);
    }
  }
});

test('windows on one wall keep apart', () => {
  for (const style of HOUSE_STYLES) {
    const glass = glassOf(residenceGeometry(style, false));
    for (const [i, a] of glass.entries()) for (const b of glass.slice(i + 1)) {
      if (a.normal.dot(b.normal) < 0.9 || Math.abs(b.centre.clone().sub(a.centre).dot(a.normal)) > 0.15) continue;
      const heights = [a, b].map(({ corners }) => corners.map(({ y }) => y)), rise = Math.abs(a.centre.y - b.centre.y) - heights.reduce((sum, ys) => sum + (Math.max(...ys) - Math.min(...ys)) / 2, 0);
      const side = Math.abs(a.normal.x) > 0.5, across = Math.abs(side ? a.centre.z - b.centre.z : a.centre.x - b.centre.x) - (a.span + b.span) / 2;
      assert.ok(Math.max(rise, across) > 0.15, `${style} windows touch at ${a.centre.x.toFixed(1)}, ${a.centre.y.toFixed(1)}, ${a.centre.z.toFixed(1)}`);
    }
  }
});

test('no window is buried in another part of the house', () => {
  for (const style of HOUSE_STYLES) for (const { normal, centre } of glassOf(residenceGeometry(style, false))) {
    const seen = centre.clone().addScaledVector(normal, 0.3);
    const inside = HOUSE_PLANS[style].masses.find(({ part, u0, u1, back, front, height }) => seen.x > u0 && seen.x < u1 && seen.z > back && seen.z < front && seen.y < height && (style !== 'modern' || part !== 'upper' || seen.y > 3.1));
    assert.equal(inside, undefined, `${style} window at ${centre.x.toFixed(1)}, ${centre.y.toFixed(1)}, ${centre.z.toFixed(1)} is behind the ${inside?.part}`);
  }
});

test('the electricity meter and its cable keep clear of the garage windows', () => {
  const sill = 0.144, grey = new THREE.Color(SERVICE.meter.tint);
  for (const style of HOUSE_STYLES) {
    if (style === 'apartments') continue;
    const geometry = residenceGeometry(style, false), position = geometry.getAttribute('position'), colours = geometry.getAttribute('color'), meter = new THREE.Box3();
    for (let i = 0; i < position.count; i++) if (Math.abs(colours.getX(i) - grey.r) + Math.abs(colours.getY(i) - grey.g) + Math.abs(colours.getZ(i) - grey.b) < 1e-3) meter.expandByPoint(new THREE.Vector3().fromBufferAttribute(position, i));
    assert.ok(!meter.isEmpty(), `${style} meter`);
    for (const { normal, centre, span } of glassOf(geometry)) {
      if (normal.x < 0.9 || Math.abs(centre.x - meter.min.x) > 0.2) continue;
      const gap = Math.max(meter.min.z - centre.z, centre.z - meter.max.z) - span / 2 - sill;
      assert.ok(gap > 0.08, `${style} window trim is ${gap.toFixed(3)} m from the meter`);
    }
  }
});

test('no roof or parapet reaches into a room, only chimneys that rise from the ground', () => {
  const lining = RESIDENCE_INTERIOR.wall + 0.09, headroom = 0.12, storeyFloor = 0.08, corner = new THREE.Vector3();
  for (const style of HOUSE_STYLES) {
    const position = residenceGeometry(style, false).getAttribute('position'), { secondFloorY, apartments } = RESIDENCE_LAYOUTS[style];
    const rooms = HOUSE_PLANS[style].masses.flatMap(({ part, u0, u1, back, front, height }) => {
      if (style === 'spanish' && part === 'upper') return [];
      const ceiling = apartments ? 2.95 : height - RESIDENCE_INTERIOR.slab, storey = secondFloorY !== null && (part === 'main' || part === 'upper');
      const levels: [number, number][] = style === 'modern' && part === 'main' ? [[0.2, ceiling]] : style === 'modern' && storey ? [[secondFloorY + storeyFloor, ceiling]] : storey ? [[0.2, secondFloorY - RESIDENCE_INTERIOR.slab], [secondFloorY + storeyFloor, ceiling]] : [[0.2, ceiling]];
      return levels.map(([low, high]) => ({ part, box: new THREE.Box3(new THREE.Vector3(u0 + lining, low, back + lining), new THREE.Vector3(u1 - lining, high - headroom, front - lining)) }));
    });
    for (let i = 0; i < position.count; i += 3) {
      const points = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(position, i + k)), [a, b, c] = points;
      if (!a || !b || !c || Math.min(a.y, b.y, c.y) < 0.3) continue;
      const triangle = new THREE.Triangle(a, b, c), found = rooms.find(({ box }) => box.intersectsTriangle(triangle));
      assert.ok(!found, `${style} has an outside part in its ${found?.part} room near ${triangle.getMidpoint(corner).toArray().map((value) => value.toFixed(2)).join(', ')}`);
    }
  }
});
