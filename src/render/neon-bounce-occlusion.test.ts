import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildBlockGrid, isInsideBlock, raycastOppositeBlock, segmentVisible, type Mass } from './neon-bounce-occlusion.ts';

const tower: Mass = { minX: 10, maxX: 20, minZ: -5, maxZ: 5, height: 12 };
const grid = buildBlockGrid([tower]);

test('a segment through a block is blocked and one beside or above it is clear', () => {
  assert.equal(segmentVisible(grid, 0, 2, 0, 30, 2, 0), false);
  assert.equal(segmentVisible(grid, 0, 2, 10, 30, 2, 10), true);
  assert.equal(segmentVisible(grid, 0, 14, 0, 30, 14, 0), true);
});

test('points inside a block are inside and points on the street are not', () => {
  assert.equal(isInsideBlock(grid, 15, 3, 0), true);
  assert.equal(isInsideBlock(grid, 15, 13, 0), false);
  assert.equal(isInsideBlock(grid, 5, 3, 0), false);
});

test('the opposite facade ray finds the near wall and its outward normal', () => {
  const hit = raycastOppositeBlock(grid, 0, 3, 0, 1, 0, 40, 2.5);
  assert.ok(hit);
  assert.equal(hit.dist, 10);
  assert.equal(hit.nx, -1);
  assert.equal(hit.nz, 0);
  assert.equal(hit.height, 12);
  assert.equal(raycastOppositeBlock(grid, 0, 3, 0, -1, 0, 40, 2.5), null);
  assert.equal(raycastOppositeBlock(grid, 0, 3, 0, 1, 0, 8, 2.5), null);
});
