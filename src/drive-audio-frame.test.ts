import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PLAYER_VEHICLES, SPECIAL_VEHICLES } from '../sim/vehicle-catalog.ts';
import { enginePitchForVehicle } from './drive-audio-frame.ts';

test('enginePitchForVehicle resolves distinct pitch scales for garage and special rides', () => {
  assert.equal(enginePitchForVehicle('coupe'), PLAYER_VEHICLES.coupe.enginePitchScale);
  assert.equal(enginePitchForVehicle('supercar'), PLAYER_VEHICLES.supercar.enginePitchScale);
  assert.equal(enginePitchForVehicle('jet'), SPECIAL_VEHICLES.jet.enginePitchScale);
  assert.equal(enginePitchForVehicle('ufo'), SPECIAL_VEHICLES.ufo.enginePitchScale);
  assert.equal(enginePitchForVehicle('cart'), SPECIAL_VEHICLES.cart.enginePitchScale);
  assert.equal(enginePitchForVehicle('banana'), SPECIAL_VEHICLES.banana.enginePitchScale);
  assert.equal(enginePitchForVehicle('duck'), SPECIAL_VEHICLES.duck.enginePitchScale);
  assert.equal(enginePitchForVehicle('couch'), SPECIAL_VEHICLES.couch.enginePitchScale);
  assert.ok(enginePitchForVehicle('ufo') > enginePitchForVehicle('jet'));
  assert.ok(enginePitchForVehicle('jet') > enginePitchForVehicle('coupe'));
  assert.ok(enginePitchForVehicle('duck') < enginePitchForVehicle('coupe'));
  assert.equal(enginePitchForVehicle('sedan'), 1);
  assert.equal(enginePitchForVehicle(null), 1);
  assert.equal(enginePitchForVehicle(undefined), 1);
});
