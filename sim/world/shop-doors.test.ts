import assert from 'node:assert/strict';
import { test } from 'node:test';
import { closedShopDoor, SHOP_DOOR, shopDoorSlide, stepShopDoor } from './shop-doors.ts';

const run = (state: ReturnType<typeof closedShopDoor>, distance: number, seconds: number): void => {
  for (let t = 0; t < seconds; t += 1 / 60) stepShopDoor(state, distance, 1 / 60);
};

test('a sliding door opens fully when someone walks up and stays shut otherwise', () => {
  const idle = closedShopDoor();
  run(idle, SHOP_DOOR.openRadius + 2, 3);
  assert.equal(idle.open, 0);
  const door = closedShopDoor();
  run(door, 1, SHOP_DOOR.openSeconds + 0.05);
  assert.equal(door.open, 1);
});

test('the door waits before closing, then closes after the visitor leaves', () => {
  const door = closedShopDoor();
  run(door, 1, 1);
  run(door, SHOP_DOOR.closeRadius + 1, SHOP_DOOR.holdSeconds * 0.8);
  assert.equal(door.open, 1);
  run(door, SHOP_DOOR.closeRadius + 1, SHOP_DOOR.holdSeconds * 0.2 + SHOP_DOOR.closeSeconds + 0.1);
  assert.equal(door.open, 0);
});

test('the sensor has hysteresis so standing on the edge does not chatter', () => {
  const door = closedShopDoor();
  run(door, 1, 1);
  const between = (SHOP_DOOR.openRadius + SHOP_DOOR.closeRadius) / 2;
  run(door, between, 5);
  assert.equal(door.open, 1);
  const fresh = closedShopDoor();
  run(fresh, between, 1);
  assert.equal(fresh.open, 0);
});

test('the slide eases in and out and stays inside the doorway', () => {
  assert.equal(shopDoorSlide(0), 0);
  assert.equal(shopDoorSlide(1), 1);
  assert.ok(shopDoorSlide(0.25) < 0.25 && shopDoorSlide(0.75) > 0.75);
});
