import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createWorld, malibuGroundAt, WORLD_PHYS } from '../../sim/world.ts';
import { createPlayerState } from '../../sim/player.ts';
import { shoreAt, sandSurfaceHeight } from '../../sim/world/world.ts';
import { roadSample } from '../../sim/world/roads.ts';
import { SHOPFRONT, shopPavingHeight } from '../../sim/world/shopfronts.ts';
import { curbHeightAt, streetEdgeCuts } from '../../sim/world/street-edge.ts';
import { clearGrass } from '../world/open-world/grass-verge.ts';
import { createRigVisibility, groundProbeFor, shoreFooting } from './ground-probe.ts';

test('a missing sidewalk box and an over-high crossing box both resolve to the rendered street profile', () => {
  const world = createWorld();
  const road = world.malibu.roads.find((r) => r.id === 'street-120');
  assert.ok(road);
  const junction = streetEdgeCuts(world.malibu).get(road)?.junctions.find(([s]) => s > 100 && s < road.length - 100);
  assert.ok(junction);
  const sample = (s: number, hit: number) => {
    const p = roadSample(road, Math.round(s / road.spacing));
    const x = p.x + p.nx * (road.halfWidth + 0.15), z = p.z + p.nz * (road.halfWidth + 0.15);
    const probe = groundProbeFor({ ...world, groundBelow: () => hit });
    const actual = probe(x, 0.7, z);
    assert.ok(actual !== null);
    return { actual, rendered: curbHeightAt(world.malibu, x, z) };
  };
  const curb = sample(60, 0);
  assert.equal(curb.actual, curb.rendered);
  assert.ok(curb.actual > 0.15);
  assert.ok(sample(junction[0], WORLD_PHYS.sidewalkCurbHeight).actual < 0.025);
  const lowered = sample(junction[0] + junction[1] - 0.5, WORLD_PHYS.sidewalkCurbHeight);
  assert.equal(lowered.actual, lowered.rendered);
  assert.ok(lowered.actual < 0.03);
  assert.equal(sample(60, 0.46).actual, 0.46);
});

test('the collision mesh beneath Main Street does not bury the soles or the boot shadows after leaving the coupe', () => {
  const world = createWorld();
  const probe = groundProbeFor({ ...world, groundBelow: () => -0.029 });
  for (const x of [-4.52, -4.24]) {
    const y = probe(x, 0.55, 217.69);
    assert.ok(y !== null && y >= 0 && y <= 0.012);
  }
});

test('a flat support ray leaves feet on the visible shore, without moving the controller or the pier', () => {
  const world = createWorld();
  const probe = groundProbeFor({ ...world, groundBelow: () => -0.03 });
  const x = 149, shore = shoreAt(world.malibu.map, x);
  const player = createPlayerState(x, -0.026, shore - 3);
  player.grounded = true;
  for (const [offset, expected] of [[-3, sandSurfaceHeight(world.malibu, x, shore - 3)], [0, -0.32], [2, -0.435], [4, -0.55]] as const) {
    player.z = shore + offset;
    const y = shoreFooting(world, player);
    assert.ok(y !== undefined && Math.abs(y - expected) < 1e-6);
    assert.equal(probe(x, 0.6, player.z), y);
    assert.equal(player.y, -0.026);
  }
  assert.equal(shoreFooting(world, { ...player, grounded: false }), undefined);
  assert.equal(shoreFooting(world, { ...player, grounded: false, swimming: true }), WORLD_PHYS.seaLevel - 0.55);
  assert.equal(shoreFooting(world, { ...player, y: 0.25 }), undefined);
  assert.equal(shoreFooting(world, { ...player, z: shore - 7 }), undefined);
  assert.equal(shoreFooting(world, { ...player, x: 700, z: shoreAt(world.malibu.map, 700) + 1 }), undefined);
  assert.equal(probe(700, 0.6, shoreAt(world.malibu.map, 700) + 1), -0.03);
});

test('rig visibility keeps nearby and in-frustum rigs active while culling distant off-screen rigs', () => {
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.3, 1000);
  camera.position.set(0, 2, 0);
  camera.lookAt(0, 2, -10);
  const vis = createRigVisibility();
  vis.prepare(camera, 0, 0, false);
  assert.equal(vis.isCulled({ x: 0, y: 0, z: -120 }), false);
  assert.equal(vis.isCulled({ x: 0, y: 0, z: 30 }), false);
  assert.equal(vis.isCulled({ x: 0, y: 0, z: 120 }), true);
  assert.equal(vis.isCulled({ x: 0, y: 0, z: 120, chute: 'open' }), false);
});

test('a rig just outside the view stays drawn while its long afternoon shadow reaches into frame', () => {
  const camera = new THREE.PerspectiveCamera(60, 1, 0.3, 1600);
  camera.position.set(0, 2, 0);
  camera.lookAt(0, 2, -10);
  const vis = createRigVisibility();
  vis.prepare(camera, 0, 0, false);
  const edge = Math.tan(Math.PI / 6) * 80;
  assert.equal(vis.isCulled({ x: edge + 8, y: 0, z: -80 }), false);
  assert.equal(vis.isCulled({ x: -edge - 8, y: 0, z: -80 }), true);
});

test('Point Dume Hospital apron and outer street curb align physics ground, foot probe, and verge grass clearance', () => {
  const world = createWorld();
  const hospital = Array.from(world.malibu.hospitals.values()).find((h) => h.name === 'Point Dume');
  assert.ok(hospital);

  const apronZ = hospital.z + 1.5;
  assert.equal(shopPavingHeight(world.malibu, hospital.x, apronZ), SHOPFRONT.apronTop);
  assert.equal(malibuGroundAt(world.malibu, hospital.x, apronZ), SHOPFRONT.apronTop);
  const probe = groundProbeFor({ ...world, groundBelow: () => -0.03 });
  assert.equal(probe(hospital.x, 0.7, apronZ), SHOPFRONT.apronTop);
  assert.equal(clearGrass(world.malibu, hospital.x, hospital.z + SHOPFRONT.apronDepth + 0.08), false);

  const curbLipZ = hospital.z + 8.5;
  const renderedCurb = curbHeightAt(world.malibu, hospital.x, curbLipZ);
  assert.ok(renderedCurb > 0.15);
  assert.equal(malibuGroundAt(world.malibu, hospital.x, curbLipZ), renderedCurb);
});
