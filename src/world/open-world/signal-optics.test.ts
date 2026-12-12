import assert from 'node:assert/strict';
import { test } from 'node:test';
import { signalMap, SIGNAL_OPTICS } from './signal-optics.ts';

test('signal lenses keep a solid centre and only cast a feathered halo when lit', () => {
  const { pixels, radius, span } = SIGNAL_OPTICS;
  const at = (r: number) => 4 * ((pixels / 2) * pixels + Math.floor(pixels * (0.5 + r * radius / span))) + 3;
  for (const light of SIGNAL_OPTICS.colour.keys()) {
    const on = signalMap(light, true).image.data;
    const off = signalMap(light, false).image.data;
    assert.ok(on && off);
    assert.equal(off[at(0)], 255);
    assert.equal(on[at(0)], 255);
    assert.equal(off[at(1.2)], 0);
    assert.ok(Number(on[at(1.2)]) > Number(on[at(2)]));
    assert.equal(on[at(3)], 0);
  }
});
