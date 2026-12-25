import assert from 'node:assert/strict';
import test from 'node:test';
import { GARAGE_WALLS, garageWallPieces, type GaragePiece } from './garage-walls.ts';

const span = 16, depth = 18, height = 8, pieces = garageWallPieces(span, depth, height);
const box = ({ u, y, v, size: [across, tall, deep] }: GaragePiece) => ({ u0: u - across / 2, u1: u + across / 2, y0: y - tall / 2, y1: y + tall / 2, v0: v - deep / 2, v1: v + deep / 2 });
const onRoof = (piece: GaragePiece): boolean => box(piece).y0 >= height;

test('nothing on the walls reaches into the room', () => {
  const skin = GARAGE_WALLS.skin + 1e-9;
  for (const piece of pieces.filter((each) => !onRoof(each))) {
    const { u0, u1, v0, v1 } = box(piece);
    assert.ok(u1 <= -span / 2 + skin || u0 >= span / 2 - skin || v1 <= -depth + skin || v0 >= -skin, JSON.stringify(piece));
  }
});

test('only the door canopy stands further out than the sills', () => {
  const far = pieces.filter((each) => !onRoof(each)).filter((piece) => {
    const { u0, u1, v0, v1 } = box(piece), out = Math.max(-span / 2 - u0, u1 - span / 2, -depth - v0, v1);
    return out > GARAGE_WALLS.sill.proud + 1e-9;
  });
  assert.deepEqual(far.map(({ size }) => size[0]), [GARAGE_WALLS.door.canopy[0]]);
});

test('both sides and the back have glazed windows and the back has a door', () => {
  const glass = pieces.filter(({ batch }) => batch === 'glass');
  assert.equal(glass.filter(({ u }) => u < -span / 2 + 0.1).length, 3);
  assert.equal(glass.filter(({ u }) => u > span / 2 - 0.1).length, 3);
  assert.equal(glass.filter(({ v }) => v < -depth + 0.1).length, 3);
  assert.equal(pieces.filter(({ size, v }) => size[1] === GARAGE_WALLS.door.height && v < -depth + 0.1).length, 1);
});

test('no two visible faces of the same wall share a plane and overlap', () => {
  const left = pieces.filter((each) => !onRoof(each) && each.u < -span / 2 + 0.1).map(box);
  for (const [i, a] of left.entries()) for (const b of left.slice(i + 1)) {
    const over = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 0.002 && Math.min(a.v1, b.v1) - Math.max(a.v0, b.v0) > 0.002;
    assert.ok(!over || Math.abs(a.u0 - b.u0) > 0.002, `${JSON.stringify(a)} ${JSON.stringify(b)}`);
  }
});
