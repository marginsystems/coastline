import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bakeStreetLightInSlices, streetIrradiance, streetLight } from './street-light.ts';

test('sunward walls return warm light, shaded walls cool light and open sky stays clear', async () => {
  const wall = { minX: -8, minZ: -16, maxX: 8, maxZ: 16, height: 36 };
  const { texture, bounds } = streetIrradiance([wall]);
  const { data, width } = texture.image;
  assert.ok(data);
  const at = (x: number, channel: number) => {
    const col = Math.floor((x - bounds.x) * width / bounds.z);
    const row = Math.floor(-bounds.y * texture.image.height / bounds.w);
    return data[(row * width + col) * 4 + channel] ?? -1;
  };
  assert.ok(at(9, 0) > at(20, 0));
  assert.ok(at(20, 0) > at(45, 0));
  assert.ok(at(9, 1) > at(9, 2));
  assert.ok(at(-9, 1) < at(-9, 2));
  assert.equal(at(-70, 0), 0);
  assert.ok(at(9, 3) > at(45, 3));
  await bakeStreetLightInSlices([wall]);
  const baked = streetLight.uStreetSky.value;
  assert.ok(baked);
  assert.deepEqual(baked.image.data, data);
  assert.deepEqual(streetLight.uStreetExtent.value, bounds);
  baked.dispose();
  streetLight.uStreetSky.value = null;
  texture.dispose();
});
