import assert from 'node:assert/strict';
import { test } from 'node:test';
import { WRECK_FX, wreckShake } from './vehicle-wreck-fx.ts';

test('blast camera shake peaks at the car and fades to nothing at range', () => {
  assert.equal(wreckShake(0), WRECK_FX.shakePeak);
  assert.ok(wreckShake(10) > wreckShake(30));
  assert.ok(wreckShake(30) > 0);
  assert.equal(wreckShake(WRECK_FX.shakeRange), 0);
  assert.equal(wreckShake(WRECK_FX.shakeRange * 2), 0);
});
