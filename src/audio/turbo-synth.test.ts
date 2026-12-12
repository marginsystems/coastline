import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatTurboPsi, stepTurboState, TURBO_SYNTH } from './turbo-synth.ts';

test('stepTurboState spools up under throttle and boost, scales higher when upgraded, and decays off-throttle', () => {
  let stock = 0;
  let upgraded = 0;
  let stockState = stepTurboState(0, { active: true, rpm: 0.85, throttle: 1, boosting: false, reversing: false, upgraded: false, dt: 0.1 });
  let upgState = stepTurboState(0, { active: true, rpm: 0.85, throttle: 1, boosting: false, reversing: false, upgraded: true, dt: 0.1 });
  for (let i = 0; i < 12; i++) {
    stockState = stepTurboState(stock, { active: true, rpm: 0.88, throttle: 1, boosting: false, reversing: false, upgraded: false, dt: 0.1 });
    upgState = stepTurboState(upgraded, { active: true, rpm: 0.88, throttle: 1, boosting: false, reversing: false, upgraded: true, dt: 0.1 });
    stock = stockState.spool;
    upgraded = upgState.spool;
  }
  assert.ok(stockState.gain > 0 && stockState.freqHz > TURBO_SYNTH.baseFreqHz);
  assert.ok(upgState.psi > stockState.psi && upgState.gain > stockState.gain);

  const redline = stepTurboState(stock, { active: true, rpm: 0.98, throttle: 1, boosting: true, reversing: false, upgraded: true, dt: 0.05 });
  assert.equal(redline.redline, true);
  assert.ok(redline.freqHz > stockState.freqHz);

  const offThrottle = stepTurboState(stock, { active: true, rpm: 0.7, throttle: 0, boosting: false, reversing: false, upgraded: false, dt: 0.1 });
  assert.ok(offThrottle.spool < stock);

  const parked = stepTurboState(stock, { active: false, rpm: 0.8, throttle: 1, boosting: false, reversing: false, upgraded: false, dt: 0.1 });
  assert.equal(parked.gain, 0);
  assert.equal(parked.psi, 0);
});

test('formatTurboPsi hides idle vacuum and renders positive boost PSI cleanly', () => {
  assert.equal(formatTurboPsi(0), '');
  assert.equal(formatTurboPsi(2.4), '');
  assert.equal(formatTurboPsi(12.6), '+13 PSI');
});
