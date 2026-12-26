import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildInteriorLightRig, lightsRoom, type InteriorLampAnchor } from './interior-lights.ts';
import { buildShopRoomBoxes, type KitBox } from './shop-interior-kits.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';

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

test('screens, neon and machine lights glow without lighting the whole room', () => {
  assert.equal(lightsRoom(1.2, 0.22), true);
  assert.equal(lightsRoom(0.14, 0.14), true);
  assert.equal(lightsRoom(0.5, 0.03), false);
  assert.equal(lightsRoom(0.03, 0.58), false);
  const shops = buildWorld(MALIBU).commercialInteriors.shops;
  for (const type of ['laundromat', 'pharmacy', 'bakery'] as const) {
    const room = shops.find((shop) => shop.unit.type === type);
    assert.ok(room, type);
    const boxes: KitBox[] = [], lamps: InteriorLampAnchor[] = [];
    buildShopRoomBoxes(room, boxes, lamps);
    assert.ok(lamps.length > 0, type);
    assert.ok(boxes.filter((box) => box.bucket === 'lamps').length > lamps.length, type);
    assert.ok(lamps.every((lamp) => lamp.y > room.floorY + room.height * 0.6), type);
  }
});

test('a room is lit near its lamps and only on their own floor', () => {
  const rig = buildInteriorLightRig([{ x: 10, y: 2.82, z: 20, floorY: 0.12, color: 0xffe4b8, intensity: 1 }]);
  assert.equal(rig.roomLight(12, 0.12, 21), 1);
  const edge = rig.roomLight(19, 0.12, 20);
  assert.ok(edge > 0 && edge < 1);
  assert.equal(rig.roomLight(22, 0.12, 20), 0);
  assert.equal(rig.roomLight(10, 3.1, 20), 0);
});
