import assert from 'node:assert/strict';
import { test } from 'node:test';
import { WORLD_PHYS } from '../../sim/world.ts';
import { driveHudPresentation, vehicleAltitudeMetres } from './flight-hud.ts';

test('driveHudPresentation switches badge, meter labels, and hints cleanly across car, jet, ufo, and ocean duck', () => {
  const coupe = driveHudPresentation('coupe', 2, false, 0, false);
  assert.equal(coupe.mode, 'car');
  assert.equal(coupe.badgeCaption, 'GEAR');
  assert.equal(coupe.badgeValue, '3');
  assert.equal(coupe.rpmPercent, false);
  assert.equal(coupe.nitroTitle, 'Nitro');
  assert.ok(coupe.hints.includes('↑ · Phone'));

  const coupeReverse = driveHudPresentation('coupe', 0, true, 0, false);
  assert.equal(coupeReverse.badgeValue, 'R');

  const jetGround = driveHudPresentation('jet', 1, false, 0.2, false);
  assert.equal(jetGround.mode, 'jet');
  assert.equal(jetGround.badgeCaption, 'ALT');
  assert.equal(jetGround.badgeValue, 'GND');
  assert.equal(jetGround.rpmTitle, 'Thrust');
  assert.equal(jetGround.rpmPercent, true);
  assert.equal(jetGround.nitroTitle, 'Burner');
  assert.equal(jetGround.nitroFiringLabel, 'BURNER');
  assert.ok(jetGround.hints.some((h) => h.includes('Skydive')));

  const jetAir = driveHudPresentation('jet', 4, false, 78.4, false);
  assert.equal(jetAir.badgeValue, '78m');

  const ufoHover = driveHudPresentation('ufo', 2, false, 1.6, false);
  assert.equal(ufoHover.mode, 'ufo');
  assert.equal(ufoHover.badgeCaption, 'ALT');
  assert.equal(ufoHover.badgeValue, 'HOV');
  assert.equal(ufoHover.nitroTitle, 'Warp');
  assert.equal(ufoHover.nitroFiringLabel, 'WARP');
  assert.ok(ufoHover.hints.some((h) => h.includes('Hover Up')));

  const ufoHigh = driveHudPresentation('ufo', 5, false, 142.8, false);
  assert.equal(ufoHigh.badgeValue, '143m');

  const duckSea = driveHudPresentation('duck', 1, false, 0, true);
  assert.equal(duckSea.mode, 'duck-water');
  assert.equal(duckSea.badgeCaption, 'SEA');
  assert.equal(duckSea.badgeValue, 'FLO');
  assert.ok(duckSea.hints.some((h) => h.includes('Swim')));

  const duckSeaRev = driveHudPresentation('duck', 0, true, 0, true);
  assert.equal(duckSeaRev.badgeValue, 'REV');

  const duckRoad = driveHudPresentation('duck', 1, false, 0, false);
  assert.equal(duckRoad.mode, 'car');
  assert.equal(duckRoad.badgeCaption, 'GEAR');
  assert.equal(duckRoad.badgeValue, '2');
});

test('vehicleAltitudeMetres measures height above sea level when flying over deep ocean', () => {
  assert.equal(vehicleAltitudeMetres(50, 12), 38);
  assert.equal(vehicleAltitudeMetres(50, -18), 50 - WORLD_PHYS.seaLevel);
  assert.equal(vehicleAltitudeMetres(-5, 0), 0);
});
