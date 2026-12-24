import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HOUSE_PLANS, HOUSE_STYLES } from '../../../sim/world/neighborhoods.ts';
import { RESIDENCE_INTERIOR, RESIDENCE_LAYOUTS } from '../../../sim/world/residence-interiors.ts';
import type { ResPut } from './residence-interior-kits.ts';
import { residenceWindows } from './residence-models.ts';
import { placeUpstairs, stairBanister, UPSTAIRS, UPSTAIRS_ROOMS, upstairsStyle, type UpstairsPlace, type UpstairsStyle } from './residence-upstairs.ts';
import { ROOM_WINDOWS } from './residence-windows.ts';

interface Bounds { u0: number; u1: number; y0: number; y1: number; w0: number; w1: number }

const TINTS = { bed: 1, rug: 2, sofa: 3 }, LINING = RESIDENCE_INTERIOR.wall + 0.06, STAIR_EXIT = 0.6;
const STYLES = HOUSE_STYLES.flatMap((style) => upstairsStyle(style) ?? []);

function bounds(draw: (put: ResPut) => void): Bounds {
  const box = { u0: Infinity, u1: -Infinity, y0: Infinity, y1: -Infinity, w0: Infinity, w1: -Infinity };
  draw((_, u, y, w, sx, sy, sz, _color, extra) => {
    const yaw = typeof extra === 'object' ? extra.yaw ?? 0 : 0, cos = Math.abs(Math.cos(yaw)), sin = Math.abs(Math.sin(yaw)), du = (sx * cos + sz * sin) / 2, dw = (sx * sin + sz * cos) / 2;
    box.u0 = Math.min(box.u0, u - du); box.u1 = Math.max(box.u1, u + du);
    box.y0 = Math.min(box.y0, y - sy / 2); box.y1 = Math.max(box.y1, y + sy / 2);
    box.w0 = Math.min(box.w0, w - dw); box.w1 = Math.max(box.w1, w + dw);
  });
  return box;
}

function room(style: UpstairsStyle): { readonly inside: Bounds; readonly stair: Bounds; readonly storey: number } {
  const { secondFloorY, stair } = RESIDENCE_LAYOUTS[style], masses = HOUSE_PLANS[style].masses, mass = masses.find(({ part }) => part === (style === 'modern' ? 'upper' : 'main')) ?? assert.fail(style);
  if (secondFloorY === null || !stair) return assert.fail(style);
  const half = RESIDENCE_INTERIOR.stairWidth / 2 + 0.08;
  return {
    storey: secondFloorY,
    inside: { u0: mass.u0 + LINING, u1: mass.u1 - LINING, y0: secondFloorY, y1: mass.height - RESIDENCE_INTERIOR.slab, w0: mass.back + LINING, w1: mass.front - LINING },
    stair: { u0: stair.u - half, u1: stair.u + half, y0: secondFloorY, y1: secondFloorY + 2.2, w0: stair.back - STAIR_EXIT, w1: stair.front },
  };
}

const places = (style: UpstairsStyle): { readonly place: UpstairsPlace; readonly box: Bounds }[] => UPSTAIRS_ROOMS[style].map((place) => ({ place, box: bounds((put) => placeUpstairs(put, place, room(style).storey, TINTS, 3)) }));
const meet = (a: Bounds, b: Bounds, spare = 0): boolean => a.u0 < b.u1 + spare && a.u1 > b.u0 - spare && a.w0 < b.w1 + spare && a.w1 > b.w0 - spare && a.y0 < b.y1 && a.y1 > b.y0;
const name = (style: UpstairsStyle, { piece, u, w }: UpstairsPlace): string => `${style} ${piece} at ${u}, ${w}`;

test('every house with stairs has a furnished upper floor', () => {
  assert.deepEqual(STYLES, HOUSE_STYLES.filter((style) => RESIDENCE_LAYOUTS[style].stair));
  for (const style of STYLES) for (const piece of ['bed', 'wardrobe', 'desk', 'sofa', 'armchair', 'bookcase', 'lamp', 'plant', 'art'] as const) assert.ok(UPSTAIRS_ROOMS[style].some((place) => place.piece === piece), `${style} has no ${piece}`);
});

test('upstairs furniture stands on the floor, inside the walls and below the ceiling', () => {
  for (const style of STYLES) {
    const { inside, storey } = room(style);
    for (const { place, box } of places(style)) {
      assert.ok(box.u0 >= inside.u0 - 1e-6 && box.u1 <= inside.u1 + 1e-6 && box.w0 >= inside.w0 - 1e-6 && box.w1 <= inside.w1 + 1e-6, `${name(style, place)} goes through a wall: ${JSON.stringify(box)}`);
      assert.ok(box.y1 < inside.y1 - 0.2, `${name(style, place)} touches the ceiling`);
      if (place.piece !== 'art') assert.ok(Math.abs(box.y0 - storey - UPSTAIRS.floorTop) < 0.03, `${name(style, place)} starts at ${box.y0 - storey}`);
    }
  }
});

test('no two pieces upstairs stand in each other', () => {
  for (const style of STYLES) {
    const solid = places(style).filter(({ place }) => place.piece !== 'rug');
    for (const [i, a] of solid.entries()) for (const b of solid.slice(i + 1)) assert.ok(!meet(a.box, b.box), `${name(style, a.place)} is in ${name(style, b.place)}`);
  }
});

test('the stairwell, its exit and its banister stay clear', () => {
  for (const style of STYLES) {
    const { stair, storey } = room(style), rail = bounds((put) => stairBanister(put, storey, stair.u0, stair.u1, stair.w0 + STAIR_EXIT, stair.w1));
    assert.ok(rail.u1 > stair.u1 && rail.w1 > stair.w1 && rail.w0 > stair.w0 + STAIR_EXIT - 0.1, 'the banister closes the side and the front, not the exit');
    for (const { place, box } of places(style)) assert.ok(!meet(box, stair) && !meet(box, { ...rail, u0: stair.u0 }), `${name(style, place)} blocks the stairs`);
  }
});

test('a person can walk from the stairs to every piece', () => {
  const step = 0.1, body = 0.26;
  for (const style of STYLES) {
    const { inside, stair } = room(style), blocks = [...places(style).filter(({ place }) => place.piece !== 'rug' && place.piece !== 'art').map(({ box }) => box), { ...stair, w0: stair.w0 + STAIR_EXIT, u1: stair.u1 + 0.08, w1: stair.w1 + 0.08 }];
    const free = (u: number, w: number): boolean => u > inside.u0 + body && u < inside.u1 - body && w > inside.w0 + body && w < inside.w1 - body && !blocks.some((box) => u > box.u0 - body && u < box.u1 + body && w > box.w0 - body && w < box.w1 + body);
    const columns = Math.round((inside.u1 - inside.u0) / step), key = (i: number, k: number): number => k * (columns + 1) + i, point = (i: number, k: number): [number, number] => [inside.u0 + i * step, inside.w0 + k * step];
    const start: [number, number] = [Math.round(((stair.u0 + stair.u1) / 2 - inside.u0) / step), Math.round((stair.w0 + STAIR_EXIT - body - 0.05 - inside.w0) / step)];
    assert.ok(free(...point(...start)), `${style} stairs end in furniture`);
    const seen = new Set([key(...start)]), queue = [start], reached: [number, number][] = [];
    for (let next = queue.pop(); next; next = queue.pop()) {
      reached.push(point(...next));
      for (const [di, dk] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const i = next[0] + di, k = next[1] + dk;
        if (seen.has(key(i, k)) || !free(...point(i, k))) continue;
        seen.add(key(i, k));
        queue.push([i, k]);
      }
    }
    for (const { place, box } of places(style)) if (place.piece !== 'art') assert.ok(reached.some(([u, w]) => u > box.u0 - 0.55 && u < box.u1 + 0.55 && w > box.w0 - 0.55 && w < box.w1 + 0.55), `nobody can reach ${name(style, place)}`);
  }
});

test('pictures hang clear of windows and tall pieces never stand before one', () => {
  for (const style of STYLES) {
    const { storey } = room(style);
    for (const { place, box } of places(style)) for (const { face, u, y, w, width, height } of residenceWindows(style)) {
      if (y < storey || !['wardrobe', 'art', 'bookcase', 'television'].includes(place.piece)) continue;
      const side = face === 'left' || face === 'right', reach = 0.95;
      const glass = { u0: u - (side ? reach : width / 2), u1: u + (side ? reach : width / 2), y0: y - height / 2, y1: y + height / 2, w0: w - (side ? width / 2 : reach), w1: w + (side ? width / 2 : reach) };
      assert.ok(!meet(box, glass), `${name(style, place)} covers the ${face} window at ${u}, ${w}`);
    }
  }
});

test('no bed, side table or desk stands where the curtains of a window hang, on any wall', () => {
  const { room: beside, above, below } = ROOM_WINDOWS.curtain, reach = LINING + 0.2;
  for (const style of STYLES) {
    const { storey } = room(style), windows = residenceWindows(style).filter(({ y }) => y > storey);
    assert.ok(windows.length >= 5, style);
    for (const { place, box } of places(style)) for (const { face, u, y, w, width, height } of windows) {
      if (!['bed', 'bedside', 'desk'].includes(place.piece)) continue;
      const side = face === 'left' || face === 'right', half = width / 2 + beside;
      const drapes = { u0: u - (side ? reach : half), u1: u + (side ? reach : half), y0: y - height / 2 - below, y1: y + height / 2 + above, w0: w - (side ? half : reach), w1: w + (side ? half : reach) };
      assert.ok(!meet(box, drapes), `${name(style, place)} stands in the curtains of the ${face} window at ${u}, ${w}`);
    }
  }
});
