import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HOME, homeSolids } from './home-layout.ts';
import { HOME_PIECES, HOME_ROOMS, pieceSpan, type HomePiece } from './home-rooms.ts';
import { MALIBU } from './malibu.ts';
import { buildWorld } from './world.ts';

const homes = [...buildWorld(MALIBU).homes.values()];
const BODY = { radius: 0.34, step: 0.1, knee: 0.3, head: 1.8 } as const;

interface Area { readonly x0: number; readonly x1: number; readonly z0: number; readonly z1: number }
const meets = (a: Area, b: Area): boolean => a.x0 < b.x1 && b.x0 < a.x1 && a.z0 < b.z1 && b.z0 < a.z1;
const area = (piece: HomePiece, margin = 0): Area => {
  const [across, deep] = pieceSpan(piece);
  return { x0: piece.x - across / 2 - margin, x1: piece.x + across / 2 + margin, z0: piece.z - deep / 2 - margin, z1: piece.z + deep / 2 + margin };
};
const name = (index: number, piece: HomePiece): string => `home ${index}: ${piece.kind} in the ${piece.room}`;

test('every piece of furniture stands in its own room and leaves the others alone', () => {
  assert.equal(homes.length, 24);
  homes.forEach(({ inside: { rooms, pieces } }, index) => {
    for (const piece of pieces) {
      const room = rooms.find((other) => other.name === piece.room), spot = area(piece);
      assert.ok(room && piece.width >= 0.3, name(index, piece));
      assert.ok(spot.x0 > room.x - room.width / 2 && spot.x1 < room.x + room.width / 2 && spot.z0 > room.z - room.depth / 2 && spot.z1 < room.z + room.depth / 2, `${name(index, piece)} leaves the room`);
      for (const other of pieces) if (other !== piece) {
        assert.ok(!meets(spot, area(other)), `${name(index, piece)} runs into the ${other.kind}`);
        assert.ok(other.room !== piece.room || !meets(area(piece, HOME_PIECES[piece.kind].reach), area(other)), `${name(index, piece)} has no room for its chairs beside the ${other.kind}`);
      }
    }
  });
});

test('nothing stands in a doorway or in front of the picture window', () => {
  homes.forEach(({ inside: { openings, pieces }, entry, window, depth }, index) => {
    const front = depth / 2 - HOME.wall;
    const ways: Area[] = openings.map(({ x, z, width, across }) => across === 'x'
      ? { x0: x - width / 2, x1: x + width / 2, z0: z - 0.6, z1: z + 0.6 }
      : { x0: x - 0.6, x1: x + 0.6, z0: z - width / 2, z1: z + width / 2 });
    ways.push({ x0: entry.x - 0.7, x1: entry.x + 0.7, z0: front - 1.5, z1: front }, { x0: window.x - window.width / 2, x1: window.x + window.width / 2, z0: front - 0.4, z1: front });
    for (const piece of pieces) for (const way of ways) assert.ok(!meets(area(piece), way), `${name(index, piece)} is in the way at ${way.x0.toFixed(1)}, ${way.z0.toFixed(1)}`);
  });
});

test('someone can walk from the front door into all nine rooms', () => {
  homes.forEach((plan, index) => {
    const local = homeSolids({ ...plan, x: 0, z: 0, yaw: 0 }).filter(({ minY, maxY }) => maxY > BODY.knee && minY < BODY.head);
    const across = Math.ceil(plan.width / BODY.step), deep = Math.ceil(plan.depth / BODY.step), reached = new Uint8Array(across * deep);
    const at = (i: number, k: number): readonly [number, number] => [(i + 0.5) * BODY.step - plan.width / 2, (k + 0.5) * BODY.step - plan.depth / 2];
    const free = (i: number, k: number): boolean => {
      const [x, z] = at(i, k);
      return !local.some(({ minX, maxX, minZ, maxZ }) => Math.hypot(x - Math.min(Math.max(x, minX), maxX), z - Math.min(Math.max(z, minZ), maxZ)) < BODY.radius);
    };
    const start = [Math.floor((plan.entry.x + plan.width / 2) / BODY.step), Math.floor((plan.depth - 1.4) / BODY.step)] as const, queue: (readonly [number, number])[] = [start];
    for (let next = queue.pop(); next; next = queue.pop()) {
      const [i, k] = next, cell = k * across + i;
      if (i < 0 || k < 0 || i >= across || k >= deep || reached[cell] || !free(i, k)) continue;
      reached[cell] = 1;
      queue.push([i + 1, k], [i - 1, k], [i, k + 1], [i, k - 1]);
    }
    for (const room of plan.inside.rooms) {
      let cells = 0;
      reached.forEach((yes, cell) => {
        const [x, z] = at(cell % across, Math.floor(cell / across));
        if (yes && Math.abs(x - room.x) < room.width / 2 && Math.abs(z - room.z) < room.depth / 2) cells++;
      });
      const share = cells * BODY.step ** 2 / (room.width * room.depth);
      assert.ok(share > 0.2, `home ${index}: only ${(share * 100).toFixed(0)}% of the ${room.name} can be reached`);
    }
  });
});

test('doorways are high and wide enough for a standing person', () => {
  for (const { inside: { openings } } of homes) for (const { width, top } of openings) assert.ok(width >= 1 && top >= 2.1 && top < HOME.ceiling);
  assert.ok(HOME_ROOMS.door.width > BODY.radius * 3);
});
