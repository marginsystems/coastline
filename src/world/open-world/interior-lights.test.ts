import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildInteriorLightRig } from './interior-lights.ts';

test('interior light rig isolates same-floor lamps across 3m storeys and supports high-bay halls', () => {
  const rig = buildInteriorLightRig([
    { x: 10, y: 2.82, z: 20, floorY: 0.12, color: 0xffe4b8, intensity: 1 },
    { x: 13, y: 2.82, z: 20, floorY: 0.12, color: 0xeaf6ff, intensity: 0.9 },
    { x: 14, y: 5.8, z: 20, floorY: 3.1, color: 0xfff0d4, intensity: 1 },
    { x: 50, y: 14.2, z: 50, floorY: 0.04, color: 0xf4f9ff, intensity: 1 },
  ]);

  assert.equal(rig.lights.length, 2);
  assert.equal(rig.anchorCount, 4);
  assert.equal(rig.lights[0]?.visible, true);
  assert.equal(rig.lights[1]?.visible, true);
  assert.equal(rig.lights[0]?.intensity, 0);
  assert.equal(rig.lights[1]?.intensity, 0);

  for (let i = 0; i < 20; i++) rig.update(10.5, 0.12, 20, true);
  assert.ok((rig.lights[0]?.intensity ?? 0) > 6);
  assert.ok((rig.lights[1]?.intensity ?? 0) > 4);
  assert.ok(Math.abs((rig.lights[0]?.position.y ?? 0) - 2.64) < 0.1);
  assert.equal(rig.lights[0]?.visible, true);
  assert.equal(rig.lights[1]?.visible, true);

  for (let i = 0; i < 30; i++) rig.update(10.2, 3.1, 20, true);
  assert.ok((rig.lights[0]?.intensity ?? 0) > 5);
  assert.ok(Math.abs((rig.lights[0]?.position.x ?? 0) - 14) < 0.2);
  assert.ok(Math.abs((rig.lights[0]?.position.y ?? 0) - 5.62) < 0.2);
  assert.equal(rig.lights[1]?.intensity, 0);
  assert.equal(rig.lights[1]?.visible, true);

  for (let i = 0; i < 30; i++) rig.update(50, 0.04, 50, true);
  assert.ok((rig.lights[0]?.intensity ?? 0) > 6);
  assert.ok((rig.lights[0]?.position.y ?? 0) <= 4.3);

  for (let i = 0; i < 40; i++) rig.update(120, 0, 120, false);
  assert.equal(rig.lights[0]?.intensity, 0);
  assert.equal(rig.lights[1]?.intensity, 0);
  assert.equal(rig.lights[0]?.visible, true);
  assert.equal(rig.lights[1]?.visible, true);

  rig.setNight(0);
  for (let i = 0; i < 30; i++) rig.update(10.5, 0.12, 20, true);
  const dayIntensity = rig.lights[0]?.intensity ?? 0;
  rig.setNight(1);
  for (let i = 0; i < 30; i++) rig.update(10.5, 0.12, 20, true);
  const nightIntensity = rig.lights[0]?.intensity ?? 0;
  assert.ok(nightIntensity > dayIntensity * 1.15, `expected Neon Night boost > 1.15x day (${dayIntensity} -> ${nightIntensity})`);
  assert.equal(rig.lights[0]?.visible, true);
  assert.equal(rig.lights[1]?.visible, true);

  rig.dispose();
});
