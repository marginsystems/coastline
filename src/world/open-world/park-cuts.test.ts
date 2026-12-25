import assert from 'node:assert/strict';
import test from 'node:test';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { onParkGround, planParkGrounds } from '../../../sim/world/park-grounds.ts';
import { parkPaths } from '../../../sim/world/park-paths.ts';
import { PARK_CUT_GLSL, PARK_CUTS, parkCuts } from './park-cuts.ts';

const grounds = planParkGrounds(MALIBU, parkPaths(MALIBU)), { uParkCut, uParkHalf } = parkCuts(grounds);

function left(x: number, z: number): boolean {
  return uParkCut.value.every((cut, i) => {
    const half = uParkHalf.value[i], dx = x - cut.x, dz = z - cut.y;
    assert.ok(half);
    return Math.max(Math.abs(dx * cut.z - dz * cut.w) - half.x, Math.abs(dx * cut.w + dz * cut.z) - half.y) > 0;
  });
}

test('the grass is cut exactly where a park pad lies', () => {
  let cut = 0;
  for (const { x, z } of grounds) for (let u = -9; u <= 9; u += 0.37) for (let v = -9; v <= 9; v += 0.37) {
    assert.equal(left(x + u, z + v), !onParkGround(grounds, x + u, z + v), `${x + u}, ${z + v}`);
    if (!left(x + u, z + v)) cut++;
  }
  assert.ok(cut > 1000);
});

test('unused slots lie far outside the world and too many pads are refused', () => {
  assert.equal(uParkCut.value.length, PARK_CUTS.most);
  assert.ok(uParkCut.value.slice(grounds.length).every((cut) => cut.x === PARK_CUTS.away));
  assert.match(PARK_CUT_GLSL, /uParkCut\[16\]/);
  const [first] = grounds;
  assert.ok(first);
  assert.throws(() => parkCuts(Array.from({ length: PARK_CUTS.most + 1 }, () => first)));
});
