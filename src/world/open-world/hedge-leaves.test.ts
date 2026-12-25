import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { buildHedgeLeaves, HEDGE_BARE_GLSL, HEDGE_LEAVES, HEDGE_VIEWER, hedgeSprigs, sprigGeometry } from './hedge-leaves.ts';
import { residenceMaterial } from './residence-material.ts';

const lots = buildWorld(MALIBU).houseLots, hedges = lots.flatMap((lot) => lot.hedges);
const near = (value: number, edge: number): boolean => Math.abs(value - edge) < 0.05;

test('leaves sit on the skin of the hedge, above the soil, and grow the same way every time', () => {
  for (const hedge of hedges.slice(0, 40)) {
    const { count, poses, tints } = hedgeSprigs(hedge);
    assert.ok(count > 0);
    assert.equal(tints.length, count * 3);
    for (let i = 0; i < count; i++) {
      const [x = 0, y = 0, z = 0] = poses.subarray(i * 16 + 12, i * 16 + 15);
      const inside = Math.min(x - hedge.minX, hedge.maxX - x, z - hedge.minZ, hedge.maxZ - z, y - HEDGE_LEAVES.soil, hedge.height - y);
      assert.ok(inside > -0.001, `${x}, ${y}, ${z}`);
      assert.ok(near(y, hedge.height) || near(x, hedge.minX) || near(x, hedge.maxX) || near(z, hedge.minZ) || near(z, hedge.maxZ));
    }
    assert.deepEqual(hedgeSprigs(hedge).poses, poses);
  }
});

test('leaves point away from the hedge, so none grow into it', () => {
  const geometry = sprigGeometry(), position = geometry.getAttribute('position');
  for (let i = 0; i < position.count; i++) assert.ok(position.getY(i) >= 0);
  assert.equal(position.count, HEDGE_LEAVES.leaves * 6);
});

test('only hedges near the viewer carry leaves, the nearest first, and never more than the limit', () => {
  const leaves = buildHedgeLeaves(lots, { value: 0 }), pose = new THREE.Matrix4();
  let fullest = 0;
  for (const lot of lots.filter((_, i) => i % 9 === 0)) {
    leaves.update(lot.x, lot.z);
    fullest = Math.max(fullest, leaves.mesh.count);
    assert.ok(leaves.mesh.count <= HEDGE_LEAVES.most);
    const beside = lot.hedges.filter((hedge) => Math.hypot(hedge.minX - lot.x, hedge.minZ - lot.z) < HEDGE_LEAVES.reach / 2);
    if (beside.length > 0) assert.ok(leaves.mesh.count >= Math.max(...beside.map((hedge) => hedgeSprigs(hedge).count)));
    for (let i = 0; i < leaves.mesh.count; i += 97) {
      leaves.mesh.getMatrixAt(i, pose);
      assert.ok(Math.hypot((pose.elements[12] ?? 0) - lot.x, (pose.elements[14] ?? 0) - lot.z) < HEDGE_LEAVES.reach + 45);
    }
  }
  assert.ok(fullest > 1000 && fullest < HEDGE_LEAVES.most);
  leaves.update(9000, 9000);
  assert.equal(leaves.mesh.visible, false);
});

test('a weaker machine draws fewer leaves, still spread over every side of the hedge', () => {
  const leaves = buildHedgeLeaves(lots, { value: 0 }), lot = lots.find(({ hedges: own }) => own.length > 0);
  assert.ok(lot);
  leaves.update(lot.x, lot.z);
  const full = leaves.mesh.count;
  leaves.update(lot.x, lot.z, 0.6);
  assert.ok(Math.abs(leaves.mesh.count / full - 0.6) < 0.01);
  const [hedge] = lot.hedges;
  assert.ok(hedge);
  const { count, poses } = hedgeSprigs(hedge), kept = Math.round(count * 0.6), sides = [0, 0, 0, 0];
  for (let i = 0; i < kept; i++) {
    const [x = 0, , z = 0] = poses.subarray(i * 16 + 12, i * 16 + 15);
    [near(x, hedge.minX), near(x, hedge.maxX), near(z, hedge.minZ), near(z, hedge.maxZ)].forEach((on, side) => { if (on) sides[side] = (sides[side] ?? 0) + 1; });
  }
  assert.ok(Math.min(...sides) > 0);
});

test('the hedge underneath darkens exactly where its leaves grow, measured from the player and not the camera', () => {
  const leaves = buildHedgeLeaves(lots, { value: 0 });
  leaves.update(12, -34);
  assert.deepEqual(HEDGE_VIEWER.value.toArray(), [12, -34]);
  for (const material of [leaves.mesh.material, residenceMaterial({ roofs: [0], accents: [0] })]) {
    assert.ok(material instanceof THREE.MeshStandardMaterial);
    const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
    Reflect.apply(material.onBeforeCompile, material, [shader, null]);
    assert.equal(Reflect.get(shader.uniforms, 'uHedgeViewer'), HEDGE_VIEWER);
    assert.ok(`${shader.vertexShader}${shader.fragmentShader}`.includes(HEDGE_BARE_GLSL));
    assert.doesNotMatch(shader.vertexShader, /distance\([^)]*cameraPosition/);
  }
});
