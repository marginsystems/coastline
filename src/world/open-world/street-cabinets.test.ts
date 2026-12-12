import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SIDEWALK } from '../../../sim/world/street-dimensions.ts';
import { collectionBox, lightCabinet, newspaperBox } from './street-cabinets.ts';

test('curbside cabinets fit their seated collision bodies including handles and hinges', () => {
  for (const [make, [w, h, d]] of [[collectionBox, SIDEWALK.mailbox], [lightCabinet, SIDEWALK.utility], [newspaperBox, SIDEWALK.newsbox]] as const) {
    const geometry = make();
    geometry.computeBoundingBox();
    const box = geometry.boundingBox;
    assert.ok(box);
    assert.ok(Math.abs(box.min.y) < 0.002);
    assert.ok(box.max.y <= h + 0.001);
    assert.ok(Math.max(-box.min.x, box.max.x) <= w + 0.001);
    assert.ok(Math.max(-box.min.z, box.max.z) <= d + 0.001);
    assert.equal(geometry.getAttribute('color').count, geometry.getAttribute('uv').count);
  }
});
