import assert from 'node:assert/strict';
import test from 'node:test';
import { YARD_SHAPES } from '../../../sim/world/yard-life.ts';
import { outdoorForm } from './park-forms.ts';
import { yardForm } from './yard-forms.ts';

for (const kind of ['playground', 'picnic'] as const) {
  test(`the ${kind} fits its ground, stands on it and stays light`, () => {
    const geometry = outdoorForm(kind), box = geometry.boundingBox, [width, length] = YARD_SHAPES[kind].plot;
    assert.ok(box);
    assert.ok(Math.max(-box.min.x, box.max.x) <= width / 2 + 0.01, `${box.min.x} to ${box.max.x}`);
    assert.ok(Math.max(-box.min.z, box.max.z) <= length / 2 + 0.01, `${box.min.z} to ${box.max.z}`);
    assert.ok(box.min.y > -0.05 && box.max.y < 3);
    assert.ok(geometry.getAttribute('position').count / 3 < 4000, `${geometry.getAttribute('position').count / 3}`);
  });

  test(`every solid of the ${kind} has something drawn in it, up to its top`, () => {
    const at = outdoorForm(kind).getAttribute('position');
    for (const solid of YARD_SHAPES[kind].solids) {
      let top = 0;
      for (let i = 0; i < at.count; i++) {
        if (Math.abs(at.getX(i) - solid.x) < solid.width / 2 + 0.12 && Math.abs(at.getZ(i) - solid.z) < solid.length / 2 + 0.12) top = Math.max(top, at.getY(i));
      }
      assert.ok(top > solid.height - 0.2, `${solid.x}, ${solid.z}: drawn to ${top}, solid to ${solid.height}`);
    }
  });
}

test('garden pieces still come from the garden forms', () => {
  assert.equal(outdoorForm('grill').getAttribute('position').count, yardForm('grill').getAttribute('position').count);
});
