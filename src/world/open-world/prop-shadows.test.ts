import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { knockLoose, looseBox } from '../../../sim/world/loose-props.ts';
import { buildWorld, stepBreakableProps } from '../../../sim/world/world.ts';
import { groundLift } from '../ground-layers.ts';
import { propShadows } from './prop-shadows.ts';

test('one contact follows a tipped post off a raised curb and leaves no ghost when the camera returns', () => {
  const world = buildWorld(MALIBU);
  const bin = world.scenery.obstacles.find((item) => item.kind === 'bin' && Math.hypot(item.x - 13.56, item.z - 163.58) < 0.01);
  assert.ok(bin && bin.y > 0.055);
  const prop = world.scenery.sidewalk.street.meters.find((p) => Math.hypot(p.x + 6.54, p.z - 165) < 0.01)?.prop;
  assert.ok(prop);
  const { mesh, update } = propShadows(world, new THREE.Texture());
  const matrix = new THREE.Matrix4();
  function matches(x: number, y: number, z: number) {
    let count = 0;
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, matrix);
      const pos = new THREE.Vector3().setFromMatrixPosition(matrix);
      if (Math.hypot(pos.x - x, pos.z - z) < 0.001 && Math.abs(pos.y - y - groundLift('contact')) < 0.0001) count++;
    }
    return count;
  }
  update(prop.x, prop.z);
  assert.equal(matches(prop.x, prop.y, prop.z), 1);
  assert.equal(matches(bin.x, bin.y, bin.z), 1);
  const revision = mesh.instanceMatrix.version;
  update(prop.x, prop.z);
  assert.equal(mesh.instanceMatrix.version, revision);
  for (const v of [5, 3]) {
    world.looseMotions.set(prop, knockLoose(prop, v, 0, -1, 0, v, world.looseMotions.get(prop)));
    for (let i = 0; i < 240; i++) stepBreakableProps(world, 1 / 60);
    const { centre, bounds } = looseBox(prop, world.looseMotions.get(prop));
    update(prop.x, prop.z);
    assert.equal(matches(centre.x, bounds.minY, centre.z), 1);
    update(450, 350);
    assert.equal(matches(centre.x, bounds.minY, centre.z), 0);
    update(prop.x, prop.z);
    assert.equal(matches(prop.x, prop.y, prop.z), 0);
    assert.equal(matches(centre.x, bounds.minY, centre.z), 1);
  }
});
