import assert from 'node:assert/strict';
import { test } from 'node:test';
import { doorSlide, doorWanted, GROCERY_STORE, planStore, stepDoor } from './grocery-store.ts';

test('the sliding doors open for someone walking up and close once they leave', () => {
  const store = planStore();
  const { x, z } = store.door;
  assert.equal(doorWanted(store, x, z + 12), false);
  assert.equal(doorWanted(store, x, z + 3), true);
  assert.equal(doorWanted(store, x + 1, z - 2), true);
  let open = 0;
  const slides: number[] = [];
  for (let i = 0; i < 30; i++) {
    open = stepDoor(open, doorWanted(store, x, z + 2), 1 / 60);
    slides.push(doorSlide(open));
  }
  assert.ok(open > 0 && open < 1, 'the doors take more than half a second to open fully');
  for (let i = 0; i < 60; i++) open = stepDoor(open, true, 1 / 60);
  assert.equal(open, 1);
  assert.ok(Math.abs(doorSlide(open) - GROCERY_STORE.door.halfWidth) < 1e-9, 'an open leaf clears its half of the doorway');
  for (let i = 1; i < slides.length; i++) assert.ok((slides[i] ?? 0) >= (slides[i - 1] ?? 0), 'the slide never jumps back');
  assert.ok(slides.every((slide, i) => i === 0 || slide - (slides[i - 1] ?? 0) < 0.12), 'the leaves glide rather than snap');
  for (let i = 0; i < 120; i++) open = stepDoor(open, doorWanted(store, x, z + 20), 1 / 60);
  assert.equal(open, 0);
});

test('the doorway is the only gap in the storefront and the glass beside it is solid', () => {
  const store = planStore();
  const { door, frontZ } = store;
  const front = store.fixtures.filter((fixture) => (fixture.kind === 'wall' || fixture.kind === 'glass') && Math.abs(fixture.z - (frontZ - GROCERY_STORE.wall / 2)) < 1e-6);
  const blocks = (x: number, y: number): boolean => front.some((fixture) => Math.abs(x - fixture.x) <= fixture.width / 2 && y >= fixture.y && y <= fixture.y + fixture.height);
  for (let x = store.footprint.minX + 0.1; x < store.footprint.maxX; x += 0.25) {
    if (Math.abs(Math.abs(x - door.x) - door.halfWidth) < 0.05) continue;
    const inDoor = Math.abs(x - door.x) < door.halfWidth;
    assert.equal(blocks(x, 1), !inDoor, `front at x ${x.toFixed(2)}`);
    assert.ok(blocks(x, door.height + 0.2), `the transom closes the front above the door at ${x.toFixed(2)}`);
  }
  assert.ok(front.some((fixture) => fixture.kind === 'glass' && fixture.height >= GROCERY_STORE.glass.height - 1e-9));
});

test('the interior keeps clear aisles between shelving and leaves a walk from the door to the tills', () => {
  const store = planStore();
  const solids = store.fixtures.filter((fixture) => fixture.kind !== 'wall' && fixture.kind !== 'glass' && fixture.kind !== 'kerb');
  for (const [i, a] of solids.entries()) {
    for (const b of solids.slice(i + 1)) {
      const apart = Math.abs(a.x - b.x) >= (a.width + b.width) / 2 - 1e-6 || Math.abs(a.z - b.z) >= (a.depth + b.depth) / 2 - 1e-6;
      assert.ok(apart, `${a.kind} at ${a.x},${a.z} overlaps ${b.kind} at ${b.x},${b.z}`);
    }
  }
  const inside = store.fixtures.filter((fixture) => fixture.z < store.frontZ - GROCERY_STORE.wall && fixture.kind !== 'wall');
  const { door } = store;
  for (let z = store.frontZ - 1; z > store.floor.minZ + 4; z -= 0.5) {
    const blocked = inside.some((fixture) => Math.abs(door.x - fixture.x) < fixture.width / 2 + 0.5 && Math.abs(z - fixture.z) < fixture.depth / 2);
    if (z > GROCERY_STORE.shelving.maxZ + 1) assert.ok(!blocked, `the walk in from the door is blocked at z ${z}`);
  }
  assert.ok(store.lights.length > 20);
});
