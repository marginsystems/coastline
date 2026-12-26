import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pieceSpan } from '../../../sim/world/home-rooms.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { homePictures, homeViews } from './home-decor.ts';

interface OnWall { readonly what: string; readonly upright: boolean; readonly plane: number; readonly along: number; readonly width: number; readonly low: number; readonly high: number }

test('pictures and windows keep clear of doorways, furniture and each other', () => {
  [...buildWorld(MALIBU).homes.values()].forEach(({ inside, window }, index) => {
    const things: OnWall[] = homePictures(inside, index).map(({ cell, spot: { x, z, side }, y, width, height }) => {
      const upright = side === 'left' || side === 'right';
      return { what: cell, upright, plane: upright ? x : z, along: upright ? z : x, width: width + 0.07, low: y - height / 2, high: y + height / 2 };
    });
    for (const { wall, along, y, width, height, curtains } of homeViews(inside, 0)) {
      things.push({ what: 'window', upright: wall.face === 'left' || wall.face === 'right', plane: wall.surface, along, width: width + (curtains ? 0.56 : 0.15), low: y - height / 2 - 0.05, high: y + height / 2 + 0.08 });
    }
    const street = Math.max(...inside.rooms.map(({ z, depth }) => z + depth / 2));
    const clash = (thing: OnWall, along: number, width: number): boolean => Math.abs(thing.along - along) < (thing.width + width) / 2;
    for (const thing of things) {
      const where = `home ${index}: ${thing.what} at ${thing.plane.toFixed(2)}, ${thing.along.toFixed(2)}`;
      for (const other of things) if (other !== thing && other.upright === thing.upright && Math.abs(other.plane - thing.plane) < 0.02) assert.ok(!clash(thing, other.along, other.width), `${where} meets the ${other.what}`);
      for (const { x, z, width, across } of inside.openings) {
        if ((across === 'z') !== thing.upright || Math.abs((thing.upright ? x : z) - thing.plane) > 0.2) continue;
        assert.ok(!clash(thing, thing.upright ? z : x, width + 0.17), `${where} hangs in a doorway`);
      }
      if (!thing.upright && Math.abs(thing.plane - street) < 0.02) assert.ok(!clash(thing, window.x, window.width + 0.5), `${where} hangs behind the curtain`);
      for (const piece of inside.pieces) {
        const [across, deep] = pieceSpan(piece), reach = (thing.upright ? across : deep) / 2, off = Math.abs((thing.upright ? piece.x : piece.z) - thing.plane) - reach;
        const tall = piece.kind === 'kitchen' ? 2.3 : piece.kind === 'console' || piece.kind === 'dresser' || piece.kind === 'vanity' || piece.kind === 'bench' && piece.room === 'foyer' ? 2.2 : piece.height;
        if (off < 0.1 && tall > thing.low) assert.ok(!clash(thing, thing.upright ? piece.z : piece.x, thing.upright ? deep : across), `${where} is behind the ${piece.kind}`);
      }
    }
  });
});
