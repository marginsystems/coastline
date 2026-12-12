import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createGutterLife, dripHeight } from './gutter-life.ts';
import { trappedLiner } from './wind-litter.ts';
import { standingWater } from '../road-water.ts';

const drain = { x: 5.86, y: 0.008, z: 221, yaw: 0 };

test('drips accelerate to the pool, linger after rain and both effects disappear on drying or leaving', () => {
  const life = createGutterLife([drain]);
  const water = life.pools, drops = life.group.getObjectByName('Drops');
  assert.ok(water instanceof THREE.InstancedMesh && drops instanceof THREE.InstancedMesh);
  assert.ok(dripHeight(0.1) - dripHeight(0.15) > dripHeight(0) - dripHeight(0.05));
  assert.ok(dripHeight(0.4) > 0 && dripHeight(0.4) === dripHeight(1));
  let seconds = 0;
  const count = (rain: number, retained: number, x = 0) => {
    let falls = 0;
    for (let i = 0; i < 120; i++) {
      seconds += 1 / 30;
      life.update(seconds, x, 220, rain, retained);
      falls += Number(drops.visible);
    }
    return falls;
  };
  assert.equal(count(0, 0), 0);
  assert.equal(water.visible, false);
  const storm = standingWater(0, 1, 10);
  assert.ok(count(1, storm) > 1);
  assert.ok(water.visible);
  assert.ok(count(0, standingWater(storm, 0, 16)) > 0);
  assert.ok(water.visible);
  assert.equal(count(1, storm, 200), 0);
  assert.equal(water.count, 0);
  assert.equal(count(0, standingWater(storm, 0, 500)), 0);
  assert.equal(water.visible, false);
  life.dispose();
});

test('a nearby pedestrian sends the mouse into the drain until it is safe', () => {
  const life = createGutterLife([drain]);
  const mouse = life.group.getObjectByName('Field mouse');
  assert.ok(mouse);
  let t = 0;
  const step = (x: number, rain = 0) => life.update(t += 1 / 30, x, drain.z, rain, rain);
  for (let i = 0; i < 45; i++) step(0);
  assert.ok(mouse.visible);
  step(4);
  assert.ok(mouse.visible);
  for (let i = 0; i < 36; i++) step(4);
  assert.equal(mouse.visible, false);
  for (let i = 0; i < 210; i++) step(0, 1);
  assert.equal(mouse.visible, false);
  for (let i = 0; i < 195; i++) step(0);
  assert.ok(mouse.visible);
  step(160);
  assert.equal(mouse.visible, false);
  life.dispose();
});

test('wind raises the loose edge of the liner, rain weighs it down and the snag stays fixed', () => {
  function motion(wet: number) {
    const liner = trappedLiner();
    const film = liner.root.children[0];
    assert.ok(film instanceof THREE.Mesh);
    const p = film.geometry.getAttribute('position');
    const pin = p.getY(0);
    const edge: number[] = [];
    for (let i = 0; i < 180; i++) {
      liner.update(drain, i / 30, 1 / 30, wet, 4);
      assert.equal(p.getY(0), pin);
      assert.ok(p.getY(p.count - 1) > 0);
      edge.push(p.getY(p.count - 1));
    }
    return Math.max(...edge);
  }
  assert.ok(motion(0) > 2 * motion(1));
});
