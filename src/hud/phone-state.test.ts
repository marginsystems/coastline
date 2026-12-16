import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPhoneMenuState, PHONE_HOME_ITEMS, stepPhoneKey } from './phone-state.ts';

test('up-arrow phone opens on ArrowUp and KeyN, navigates home and vehicle catalog, and closes cleanly', () => {
  const state = createPhoneMenuState();
  assert.equal(stepPhoneKey(state, 'ArrowUp', false).consumed, false);

  const opened = stepPhoneKey(state, 'ArrowUp', true);
  assert.deepEqual(opened, { consumed: true, kind: 'opened' });
  assert.equal(state.open, true);
  assert.equal(state.screen, 'home');
  assert.equal(state.homeIndex, 0);

  assert.deepEqual(stepPhoneKey(state, 'Enter', true), { consumed: true, kind: 'service', service: 'valet' });

  stepPhoneKey(state, 'ArrowDown', true);
  assert.equal(state.homeIndex, 1);
  assert.deepEqual(stepPhoneKey(state, 'Enter', true), { consumed: true, kind: 'screen' });
  assert.equal(state.screen, 'vehicles');
  assert.equal(state.vehicleIndex, 0);

  assert.deepEqual(stepPhoneKey(state, 'Enter', true), { consumed: true, kind: 'summon', vehicle: 'jet' });

  stepPhoneKey(state, 'ArrowDown', true);
  assert.deepEqual(stepPhoneKey(state, 'Enter', true), { consumed: true, kind: 'summon', vehicle: 'ufo' });

  stepPhoneKey(state, 'ArrowDown', true);
  assert.deepEqual(stepPhoneKey(state, 'Enter', true), { consumed: true, kind: 'summon', vehicle: 'cart' });

  stepPhoneKey(state, 'ArrowDown', true);
  assert.deepEqual(stepPhoneKey(state, 'Enter', true), { consumed: true, kind: 'summon', vehicle: 'banana' });

  stepPhoneKey(state, 'ArrowDown', true);
  assert.deepEqual(stepPhoneKey(state, 'Enter', true), { consumed: true, kind: 'summon', vehicle: 'duck' });

  stepPhoneKey(state, 'ArrowDown', true);
  assert.deepEqual(stepPhoneKey(state, 'Enter', true), { consumed: true, kind: 'summon', vehicle: 'couch' });

  assert.deepEqual(stepPhoneKey(state, 'Backspace', true), { consumed: true, kind: 'screen' });
  assert.equal(state.screen, 'home');

  stepPhoneKey(state, 'ArrowDown', true);
  assert.deepEqual(stepPhoneKey(state, 'Enter', true), { consumed: true, kind: 'service', service: 'mechanic' });

  stepPhoneKey(state, 'ArrowDown', true);
  assert.deepEqual(stepPhoneKey(state, 'Enter', true), { consumed: true, kind: 'service', service: 'insurance' });

  stepPhoneKey(state, 'ArrowDown', true);
  assert.deepEqual(stepPhoneKey(state, 'Enter', true), { consumed: true, kind: 'service', service: 'fixer' });

  stepPhoneKey(state, 'ArrowDown', true);
  assert.deepEqual(stepPhoneKey(state, 'Enter', true), { consumed: true, kind: 'service', service: 'paramedic' });

  stepPhoneKey(state, 'ArrowDown', true);
  assert.equal(state.homeIndex, 0, 'selection wraps around home items');
  assert.equal(PHONE_HOME_ITEMS.length, 6);

  assert.deepEqual(stepPhoneKey(state, 'Escape', true), { consumed: true, kind: 'closed' });
  assert.equal(state.open, false);

  assert.deepEqual(stepPhoneKey(state, 'KeyN', true), { consumed: true, kind: 'opened' });
  assert.deepEqual(stepPhoneKey(state, 'KeyN', true), { consumed: true, kind: 'closed' });
});
