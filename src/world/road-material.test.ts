import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TAR_SNAKES } from './road-material.ts';

test('sealed seams run in the lanes and never wander onto the centre line', () => {
  const { seamSpacing, drift, bend, jag, halfWidth, widthSpread } = TAR_SNAKES, centrePaint = 0.4;
  assert.ok(seamSpacing / 2 - (drift + bend + jag) / 2 - halfWidth * widthSpread[1] > centrePaint);
});
