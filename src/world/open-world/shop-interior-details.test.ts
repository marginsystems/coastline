import assert from 'node:assert/strict';
import { test } from 'node:test';
import { COMMERCIAL_INTERIOR, type ShopRoom } from '../../../sim/world/commercial-interiors.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { FITTING } from './fitting-shapes.ts';
import { followGround, nearestRooms, type BatchedRoom } from './interior-batches.ts';
import type { FittingBucket } from './interior-put.ts';
import { furnishShopDetails } from './shop-interior-details.ts';
import { buildLobbyRoomBoxes, buildShopRoomBoxes, type KitBox } from './shop-interior-kits.ts';
import { SHOP_INTERIOR_VIEW } from './shop-interior-views.ts';

const { shops, lobbies } = buildWorld(MALIBU).commercialInteriors;

interface Part { readonly bucket: FittingBucket; readonly u: number; readonly y: number; readonly v: number; readonly across: number; readonly deep: number; readonly tall: number }

function parts(room: ShopRoom): Part[] {
  const placed: Part[] = [];
  furnishShopDetails(room, (bucket, u, y, v, w, h, size, _color, extra) => {
    const d = bucket === 'ring' ? size * FITTING.ring.tube * 2 : size;
    const yaw = typeof extra === 'object' ? extra.yaw ?? 0 : 0, pitch = typeof extra === 'object' ? extra.pitch ?? 0 : 0;
    const deep = Math.abs(Math.cos(pitch)) * d + Math.abs(Math.sin(pitch)) * h, tall = Math.abs(Math.cos(pitch)) * h + Math.abs(Math.sin(pitch)) * d;
    const cos = Math.abs(Math.cos(yaw)), sin = Math.abs(Math.sin(yaw));
    placed.push({ bucket, u, y, v, across: (cos * w + sin * deep) / 2, deep: (sin * w + cos * deep) / 2, tall: tall / 2 });
  }, Math.max(0.6, room.uMax - room.uMin - 0.04), -room.depth + 0.08);
  return placed;
}

test('everything in a shop stays between its walls, floor and ceiling', () => {
  for (const room of shops) {
    for (const { bucket, u, y, v, across, deep, tall } of parts(room)) {
      const where = `${room.unit.type} ${(room.uMax - room.uMin).toFixed(1)}x${room.depth.toFixed(1)} ${bucket} at ${u.toFixed(2)}, ${y.toFixed(2)}, ${v.toFixed(2)}`;
      assert.ok(u - across > room.uMin - 0.02 && u + across < room.uMax + 0.02, where);
      assert.ok(v - deep > -room.depth - 0.03 && v + deep < 0, where);
      assert.ok(y - tall > room.floorY - 0.03 && y + tall < room.height, where);
    }
  }
});

test('the way in from the door and the spot where staff stand stay clear', () => {
  for (const room of shops) {
    if (room.depth < 4.4) continue;
    const mid = (room.uMin + room.uMax) / 2, staff = -room.depth * 0.45;
    for (const { bucket, u, y, v, across, deep, tall } of parts(room)) {
      if (y - tall > 2 || y + tall < room.floorY + 0.08) continue;
      const where = `${room.unit.type} ${bucket} at ${u.toFixed(2)}, ${v.toFixed(2)} door ${room.doorU.toFixed(2)} width ${(room.uMax - room.uMin).toFixed(1)}`;
      if (v + deep > -1.6) assert.ok(Math.abs(u - room.doorU) - across > room.doorWidth / 2 - 0.05, where);
      assert.ok(Math.abs(u - mid) - across > 0.3 || Math.abs(v - staff) - deep > 0.3, `staff: ${where}`);
    }
  }
});

test('every kind of shop is stocked, and the busiest corner of town fits the drawing limits', () => {
  const kinds = new Map<string, number>();
  const rooms: BatchedRoom[] = shops.map((room) => {
    const mid = (room.uMin + room.uMax) / 2, back = -(COMMERCIAL_INTERIOR.wall + room.depth) / 2, sin = Math.sin(room.yaw), cos = Math.cos(room.yaw);
    return { cx: room.x + mid * cos + back * sin, cz: room.z - mid * sin + back * cos, build: () => { const boxes: KitBox[] = []; buildShopRoomBoxes(room, boxes); return boxes; } };
  });
  for (const lobby of lobbies) {
    if (!lobby.hasOwnLobby) continue;
    const mid = (lobby.uMin + lobby.uMax) / 2, back = -(COMMERCIAL_INTERIOR.wall + lobby.depth) / 2, sin = Math.sin(lobby.yaw), cos = Math.cos(lobby.yaw);
    rooms.push({ cx: lobby.faceX + mid * cos + back * sin, cz: lobby.faceZ - mid * sin + back * cos, build: () => { const boxes: KitBox[] = []; buildLobbyRoomBoxes(lobby, boxes); return boxes; } });
  }
  for (const room of shops) if (room.depth > 5 && room.uMax - room.uMin > 5) kinds.set(room.unit.type, Math.min(kinds.get(room.unit.type) ?? Infinity, parts(room).length));
  assert.equal(kinds.size, 15);
  for (const [kind, count] of kinds) assert.ok(count > 40, `${kind} ${count}`);
  const counted = rooms.map((room) => {
    const counts = new Map<FittingBucket, number>();
    for (const { bucket } of followGround(room.build())) counts.set(bucket, (counts.get(bucket) ?? 0) + 1);
    return { ...room, counts };
  });
  const byRoom = new Map<BatchedRoom, ReadonlyMap<FittingBucket, number>>(counted.map((room) => [room, room.counts])), peak = new Map<FittingBucket, number>();
  for (const { cx, cz } of rooms) {
    const total = new Map<FittingBucket, number>();
    for (const room of nearestRooms(counted, cx, cz, SHOP_INTERIOR_VIEW.roomReach)) for (const [bucket, count] of byRoom.get(room) ?? []) total.set(bucket, (total.get(bucket) ?? 0) + count);
    for (const [bucket, count] of total) peak.set(bucket, Math.max(peak.get(bucket) ?? 0, count));
  }
  if (process.env.SHOW_PEAK) console.log(JSON.stringify([...peak]));
  for (const [bucket, count] of peak) assert.ok(count < SHOP_INTERIOR_VIEW.capacity[bucket], `${bucket} ${count}`);
});
