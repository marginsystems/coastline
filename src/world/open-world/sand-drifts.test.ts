import assert from 'node:assert/strict';
import test from 'node:test';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { houseLotAt } from '../../../sim/world/neighborhoods.ts';
import { onAnyRoad } from '../../../sim/world/roads.ts';
import { townCrossings } from '../../../sim/world/town.ts';
import { buildWorld, sandInlandEdge, sandStartAt } from '../../../sim/world/world.ts';
import { driftGeometry, fieldDrifts, roadDrifts, SAND_DRIFTS } from './sand-drifts.ts';

const world = buildWorld(MALIBU), onRoad = roadDrifts(world), onField = fieldDrifts(world);

test('sand blows off the beach onto the coast road and no further than its edge line', () => {
  const sections = onRoad.flat(), { reach, swing } = SAND_DRIFTS.road;
  assert.ok(sections.length * SAND_DRIFTS.stepMetres > 1000, `${sections.length} sections`);
  for (const { fromX, fromZ, toX, toZ } of sections) {
    assert.ok(fromZ > sandStartAt(world, fromX) - 2 * SAND_DRIFTS.verge, `${fromX},${fromZ} starts on sand`);
    assert.ok(Math.hypot(toX - fromX, toZ - fromZ) <= reach * (1 + swing) + 1e-6);
  }
});

test('crosswalks stay swept clear of sand', () => {
  const { crossingHalf } = SAND_DRIFTS;
  for (const { x, z, tx, tz, road } of townCrossings(world)) for (const { toX, toZ } of onRoad.flat()) {
    const along = Math.abs((toX - x) * tx + (toZ - z) * tz), across = Math.hypot(toX - x, toZ - z);
    assert.ok(across > road.halfWidth * 2 || along > crossingHalf - 1, `${toX},${toZ}`);
  }
});

test('where no road parts them, sand thins out over the grass', () => {
  assert.ok(onField.length > 0);
  for (const { fromX, fromZ, toZ } of onField.flat()) {
    assert.ok(Math.abs(fromZ - sandInlandEdge(world, fromX) - SAND_DRIFTS.tuck) < 1e-6);
    assert.ok(toZ <= fromZ);
    assert.equal(onAnyRoad(world.index, fromX, toZ), null);
  }
});

test('no sand is drawn through a yard or a building', () => {
  for (const { fromX, fromZ, toX, toZ } of [...onRoad, ...onField].flat()) for (let t = 0; t <= 1; t += 0.05) {
    const x = fromX + (toX - fromX) * t, z = fromZ + (toZ - fromZ) * t;
    assert.ok(!houseLotAt(world.houseLots, x, z), `yard at ${x},${z}`);
    assert.ok(!world.blocks.some(({ minX, maxX, minZ, maxZ }) => x > minX && x < maxX && z > minZ && z < maxZ), `building at ${x},${z}`);
  }
});

test('every drift narrows to nothing at both ends and faces up', () => {
  for (const drift of [...onRoad, ...onField]) for (const end of [drift[0], drift[drift.length - 1]]) {
    assert.ok(end && Math.hypot(end.toX - end.fromX, end.toZ - end.fromZ) < 1e-6);
  }
  const geometry = driftGeometry([...onRoad, ...onField], 7), at = geometry.getAttribute('position'), index = geometry.getIndex();
  assert.ok(index);
  for (let i = 0; i < index.count; i += 3) {
    const [a, b, c] = [index.getX(i), index.getX(i + 1), index.getX(i + 2)] as const;
    const up = (at.getZ(b) - at.getZ(a)) * (at.getX(c) - at.getX(a)) - (at.getX(b) - at.getX(a)) * (at.getZ(c) - at.getZ(a));
    assert.ok(up > -1e-3, `triangle ${i / 3} faces down`);
  }
});
