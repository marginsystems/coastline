import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Box3, Vector3 } from 'three';
import { createCar } from '../../sim/car.ts';
import { DT } from '../../sim/clock.ts';
import { createDriftZoneState } from '../../sim/drift-zones.ts';
import { collideCar } from '../../sim/world/drive.ts';
import { looseBox, looseResting } from '../../sim/world/loose-props.ts';
import { MALIBU } from '../../sim/world/malibu.ts';
import { VEHICLES } from '../../sim/world/vehicle-contact.ts';
import { buildWorld, pushOutOfBlocks, stepBreakableProps } from '../../sim/world/world.ts';
import { createDriftZoneVisuals } from './drift-zone-visuals.ts';

test('timing posts have solid steel bodies and the illuminated bands stay on each fallen post', () => {
  const world = buildWorld(MALIBU);
  const { zones } = createDriftZoneState({ groundAt: () => 0 });
  const visuals = createDriftZoneVisuals(zones, world);
  const units = visuals.group.children.filter(c => c.name === 'Drift timing post');
  const props = world.scenery.sidewalk.timing.flatMap(zone => [...zone.a, ...zone.b]);
  assert.equal(units.length, zones.length * 4);
  assert.equal(visuals.overlays.length, units.length + zones.length * 2);
  assert.equal(props.length, units.length);
  visuals.group.updateMatrixWorld(true);
  for (const [i, prop] of props.entries()) {
    const unit = units[i];
    assert.ok(unit);
    const bounds = new Box3().setFromObject(unit, true);
    assert.ok(Math.abs(bounds.min.y - prop.y) < 0.001 && Math.abs(bounds.max.y - prop.y - prop.height) < 0.001);
    assert.ok(pushOutOfBlocks(world, prop.x, prop.z, 0.2, prop.y, 1.72));
    assert.equal(pushOutOfBlocks(world, prop.x, prop.z, 0.2, prop.y, 1.72, undefined, prop), null);
    const car = createCar(world.loopTrack);
    for (let angle = 0; angle < 64; angle++) {
      const yaw = prop.yaw + (i % 2 === 0 ? -1 : 1) * Math.PI / 2 + angle * Math.PI / 32;
      const dx = Math.sin(yaw), dz = Math.cos(yaw);
      const x = prop.x - dx * 2.29, z = prop.z - dz * 2.29;
      const hit = pushOutOfBlocks(world, x, z, 2.5, prop.y, VEHICLES.coupe.height, { ...VEHICLES.coupe, yaw });
      if (hit?.loose !== prop || hit.nx * dx + hit.nz * dz > -0.8) continue;
      Object.assign(car, { x, z, yaw, vx: dx * 4, vz: dz * 4 });
      collideCar(car, world, prop.y);
      break;
    }
    assert.ok(world.looseMotions.get(prop)?.topples, [prop.x, prop.z].join(', '));
  }
  for (let i = 0; i < 360; i++) stepBreakableProps(world, DT);
  visuals.update(null, 'A', [], 2);
  visuals.group.updateMatrixWorld(true);
  for (const [i, prop] of props.entries()) {
    const unit = units[i], motion = world.looseMotions.get(prop);
    assert.ok(unit && motion && looseResting(motion));
    const { centre } = looseBox(prop, motion);
    const mid = new Vector3(0, prop.height / 2, 0).applyMatrix4(unit.matrixWorld);
    assert.ok(mid.distanceTo(new Vector3(centre.x, centre.y, centre.z)) < 0.001);
    assert.ok(Math.abs(new Box3().setFromObject(unit, true).min.y - (motion.grade ?? prop.y)) < 0.012);
    assert.equal(pushOutOfBlocks(world, prop.x, prop.z, 0.2, prop.y + 0.6, 1.1), null);
    assert.ok(pushOutOfBlocks(world, centre.x, centre.z, 0.2, 0, 1.72));
  }
});
