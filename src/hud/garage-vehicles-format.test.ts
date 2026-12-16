import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultVehicleCollection, PLAYER_VEHICLE_IDS, type VehicleCollectionState } from '../../sim/vehicle-catalog.ts';
import { formatCollectionSummary, formatVehicleCard, formatVehicleCards } from './garage-vehicles-format.ts';

test('formatVehicleCards returns all showroom vehicles with accurate rank-locked, cant-afford, buy, owned, and equipped states', () => {
  const fresh = defaultVehicleCollection();
  const rookieCards = formatVehicleCards(fresh, 1500, 1);
  assert.deepEqual(rookieCards.map((c) => c.id), PLAYER_VEHICLE_IDS);

  const coupe = rookieCards.find((c) => c.id === 'coupe');
  const gt4rs = rookieCards.find((c) => c.id === 'gt4rs');
  const gt = rookieCards.find((c) => c.id === 'gt');
  const suv = rookieCards.find((c) => c.id === 'suv');
  const supercar = rookieCards.find((c) => c.id === 'supercar');
  assert.ok(coupe && gt4rs && gt && suv && supercar);

  assert.equal(gt4rs.status, 'equipped');
  assert.equal(gt4rs.actionLabel, 'Equipped');
  assert.equal(gt4rs.metaLabel, 'IN BAY');
  assert.equal(gt4rs.disabled, true);

  assert.equal(coupe.status, 'owned');
  assert.equal(coupe.actionLabel, 'Equip');
  assert.equal(coupe.disabled, false);

  assert.equal(gt.status, 'rank-locked');
  assert.equal(gt.actionLabel, 'Rank 3');
  assert.equal(gt.metaLabel, 'RANK 3 · $2,800');
  assert.equal(gt.disabled, true);

  assert.equal(suv.status, 'rank-locked');
  assert.equal(suv.actionLabel, 'Rank 5');
  assert.equal(suv.disabled, true);

  assert.equal(supercar.status, 'rank-locked');
  assert.equal(supercar.actionLabel, 'Rank 8');
  assert.equal(supercar.disabled, true);

  const rankedShortCash = formatVehicleCard(fresh, 'gt', 2000, 3);
  assert.equal(rankedShortCash.status, 'cant-afford');
  assert.equal(rankedShortCash.actionLabel, 'Need $800');
  assert.equal(rankedShortCash.disabled, true);

  const rankedCanBuy = formatVehicleCard(fresh, 'gt', 2800, 3);
  assert.equal(rankedCanBuy.status, 'buy');
  assert.equal(rankedCanBuy.actionLabel, 'Buy $2,800');
  assert.equal(rankedCanBuy.disabled, false);

  const ownedCollection: VehicleCollectionState = { owned: ['coupe', 'gt4rs', 'vantage', 'gts911', 'gt', 'suv'], active: 'suv' };
  const ownedCards = formatVehicleCards(ownedCollection, 9000, 10);
  const ownedCoupe = ownedCards.find((c) => c.id === 'coupe');
  const ownedGt = ownedCards.find((c) => c.id === 'gt');
  const activeSuv = ownedCards.find((c) => c.id === 'suv');
  const buySupercar = ownedCards.find((c) => c.id === 'supercar');
  assert.ok(ownedCoupe && ownedGt && activeSuv && buySupercar);

  assert.equal(ownedCoupe.status, 'owned');
  assert.equal(ownedCoupe.actionLabel, 'Equip');
  assert.equal(ownedCoupe.disabled, false);

  assert.equal(ownedGt.status, 'owned');
  assert.equal(ownedGt.actionLabel, 'Equip');
  assert.equal(ownedGt.disabled, false);

  assert.equal(activeSuv.status, 'equipped');
  assert.equal(activeSuv.actionLabel, 'Equipped');
  assert.equal(activeSuv.disabled, true);

  assert.equal(buySupercar.status, 'buy');
  assert.equal(buySupercar.actionLabel, 'Buy $7,800');
  assert.equal(buySupercar.disabled, false);

  assert.equal(formatCollectionSummary(fresh), '4 / 7 OWNED');
  assert.equal(formatCollectionSummary(ownedCollection), '6 / 7 OWNED');
});

test('formatVehicleCard handles invalid NaN or negative cash and rank safely', () => {
  const fresh = defaultVehicleCollection();
  const card = formatVehicleCard(fresh, 'supercar', Number.NaN, -3);
  assert.equal(card.status, 'rank-locked');
  assert.equal(card.disabled, true);

  const cashShort = formatVehicleCard(fresh, 'gt', -250, 9);
  assert.equal(cashShort.status, 'cant-afford');
  assert.equal(cashShort.actionLabel, 'Need $2,800');
  assert.equal(cashShort.disabled, true);
});
