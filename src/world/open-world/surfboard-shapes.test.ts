import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SIDEWALK } from '../../../sim/world/street-dimensions.ts';
import { SURF_RACK_PROPS } from '../../../sim/world/malibu-surf-props.ts';
import { boardRow, surfboardGeometry } from './surfboard-shapes.ts';

test('Low Tide has distinct sets of boards supported inside the rack', () => {
  assert.notEqual(boardRow(-13.55, 168.02), boardRow(-13.55, 162.02));
  const geo = surfboardGeometry();
  geo.computeBoundingBox();
  const b = geo.boundingBox;
  assert.ok(b && b.min.y > 0 && b.max.y <= SIDEWALK.rackHeight);
  assert.ok(Math.max(-b.min.x, b.max.x) < SURF_RACK_PROPS.halfWidth);
  assert.ok(Math.max(-b.min.z, b.max.z) < SURF_RACK_PROPS.halfDepth);
});
