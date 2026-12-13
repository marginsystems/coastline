import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { buildWorld } from '../../../sim/world/world.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { knockLoose, looseShapes, stepLooseMotion } from '../../../sim/world/loose-props.ts';
import { townCrossings, signalAt, SIGNAL_CYCLE, TOWN } from '../../../sim/world/town.ts';
import { pedestrianIndicator } from './town-crossing-paint.ts';
import { propInstances } from './prop-instances.ts';
import { crossingBatch, walkTiles } from './walk-head.ts';

test('the two faces share each crossing phase and keep the countdown independent of the blink', () => {
  const world = buildWorld(MALIBU);
  const points = townCrossings(world);
  const signal = crossingBatch(world, points, propInstances(world), new THREE.MeshBasicMaterial());
  const tiles = signal.mesh.geometry.getAttribute('aWalkTiles');
  const states = new Set<number>();
  for (let t = 0; t < SIGNAL_CYCLE; t += 0.12) {
    points.forEach((point, i) => {
      const state = pedestrianIndicator(signalAt(t, point.offset));
      signal.show(i, state);
      const [lamp, digit] = walkTiles(state);
      assert.equal(lamp, state.walk ? 2 : state.stop ? 1 : 0);
      assert.equal(digit, state.countdown ? 2 + state.countdown : 0);
      states.add(digit);
      for (const row of [2 * i, 2 * i + 1]) {
        assert.equal(tiles.getX(row), lamp);
        assert.equal(tiles.getY(row), digit);
      }
    });
  }
  assert.equal(states.size, 1 + TOWN.clearSeconds);
});

test('each signal, button and visor moves with the correct instance and rests on its foot and upper hardware', () => {
  const world = buildWorld(MALIBU);
  const points = townCrossings(world);
  const props = propInstances(world);
  const { mesh } = crossingBatch(world, points, props, new THREE.MeshBasicMaterial());
  const geometry = mesh.geometry;
  assert.ok(geometry.getAttribute('position').count / 3 < 2400);
  const transform = new THREE.Matrix4();
  const v = new THREE.Vector3();
  const pos = geometry.getAttribute('position');
  for (const [row, owner] of world.scenery.sidewalk.signals.flat().entries()) {
    const point = points[Math.floor(row / 2)];
    assert.ok(point);
    mesh.getMatrixAt(row, transform);
    v.set(0, 0, 1).transformDirection(transform);
    assert.ok((point.x - owner.x) * v.x + (point.z - owner.z) * v.z > point.road.halfWidth);
    const panels = geometry.getAttribute('aWalkPanel');
    const normals = geometry.getAttribute('normal');
    const counts = new Map<number, number>();
    for (let i = 0; i < panels.count; i++) {
      const channel = panels.getX(i);
      if (!channel) continue;
      v.fromBufferAttribute(normals, i).transformDirection(transform);
      const toStreet = (point.x - owner.x) * v.x + (point.z - owner.z) * v.z;
      assert.ok(Math.sign(channel) * toStreet > point.road.halfWidth, 'LEDs face the crossing and instructions face the sidewalk');
      counts.set(channel, (counts.get(channel) ?? 0) + 1);
    }
    assert.deepEqual(counts, new Map([[1, 6], [2, 6], [-1, 6]]));
    const head = looseShapes(owner)[4];
    assert.ok(head);
    v.set(0.177, 1.93, 0).applyMatrix4(transform);
    assert.ok(v.distanceTo(head.centre) < 0.002);
    for (const angle of [0, 0.49, 1.6, 3.14, 4.5]) {
      const x = Math.sin(angle), z = Math.cos(angle);
      const m = knockLoose(owner, 11 * x, 11 * z, -x, -z, 11);
      world.looseMotions.set(owner, m);
      for (let frame = 0; frame < 240; frame++) {
        stepLooseMotion(owner, m, 1 / 60);
        const boxes = looseShapes(owner, m);
        assert.ok(boxes.every(b => b.bounds.minY >= -1e-6));
      }
      props.update();
      mesh.getMatrixAt(row, transform);
      const resting = looseShapes(owner, m);
      assert.ok(resting.filter(b => b.bounds.minY < 0.001).length >= 2);
      let low = Infinity;
      for (let j = 0; j < pos.count; j++) low = Math.min(low, v.fromBufferAttribute(pos, j).applyMatrix4(transform).y);
      assert.ok(low >= -0.005 && low <= 0.009, String(low));
    }
  }
});
