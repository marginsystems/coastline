import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeRemoteLoadout, encodeRemoteLoadout } from '../net/mp-sync-codecs.ts';
import { rankInfoForRep, repForRank } from '../sim/career-rep.ts';
import { COSMETIC_CATALOG, emptyGarageCosmetics, type GarageCosmetics } from '../sim/garage-cosmetics.ts';
import {
  buildLocalRemoteLoadout,
  computeRemoteHeadlightColor,
  computeRemoteRimTint,
  computeRemoteUnderglowVisual,
  computeRemoteWindowTint,
  formatRemoteRankBadge,
} from './mp-loadout-sync.ts';

test('buildLocalRemoteLoadout maps garage cosmetics, toggles, and career rank cleanly through wire codecs', () => {
  const cosmetics: GarageCosmetics = {
    paint: 'sunset',
    underglow: 'cyan',
    rimFinish: 'gold',
    windowTint: 'limo',
    headlightTint: 'xenon',
    owned: ['sunset', 'underglow', 'gold', 'limo', 'xenon'],
  };
  const rank12 = rankInfoForRep(repForRank(12));
  const built = buildLocalRemoteLoadout(cosmetics, true, false, rank12);
  assert.deepEqual(built, {
    paint: 'sunset',
    underglow: 'cyan',
    underglowOn: true,
    rimFinish: 'gold',
    windowTint: 'limo',
    headlightTint: 'xenon',
    headlightsOff: false,
    careerRank: 12,
    careerTier: 'enforcer',
  });

  const wire = encodeRemoteLoadout(built);
  assert.equal(wire, 'v1|cyan|1|gold|limo|xenon|0|12|enforcer');
  assert.deepEqual(decodeRemoteLoadout(wire, built.paint), built);
});

test('buildLocalRemoteLoadout handles stock off underglow, missing career info, and out-of-range ranks', () => {
  const stock = emptyGarageCosmetics();
  const builtStock = buildLocalRemoteLoadout(stock, true, true, null);
  assert.equal(builtStock.underglow, 'off');
  assert.equal(builtStock.underglowOn, false);
  assert.equal(builtStock.headlightsOff, true);
  assert.equal(builtStock.careerRank, 1);
  assert.equal(builtStock.careerTier, 'rookie');

  const highRank = buildLocalRemoteLoadout(stock, false, false, { rank: 99, tier: 'rookie' });
  assert.equal(highRank.careerRank, 25);
  assert.equal(highRank.careerTier, 'legend');

  const lowRank = buildLocalRemoteLoadout(stock, false, false, { rank: -4, tier: 'legend' });
  assert.equal(lowRank.careerRank, 1);
  assert.equal(lowRank.careerTier, 'rookie');
});

test('formatRemoteRankBadge formats compact rank badges across all career tiers and clamps invalid ranks', () => {
  assert.equal(formatRemoteRankBadge(1, 'rookie'), 'R1 · ROOKIE');
  assert.equal(formatRemoteRankBadge(8, 'drifter'), 'R8 · DRIFTER');
  assert.equal(formatRemoteRankBadge(12, 'enforcer'), 'R12 · ENFORCER');
  assert.equal(formatRemoteRankBadge(19, 'apex'), 'R19 · APEX');
  assert.equal(formatRemoteRankBadge(25, 'legend'), 'R25 · LEGEND');

  assert.equal(formatRemoteRankBadge(12), 'R12 · ENFORCER');
  assert.equal(formatRemoteRankBadge(25), 'R25 · LEGEND');
  assert.equal(formatRemoteRankBadge(0), 'R1 · ROOKIE');
  assert.equal(formatRemoteRankBadge(99), 'R25 · LEGEND');
  assert.equal(formatRemoteRankBadge(Number.NaN), 'R1 · ROOKIE');
});

test('computeRemoteUnderglowVisual resolves exact hex and active flag from cosmetic catalog', () => {
  for (const item of COSMETIC_CATALOG.underglow) {
    const activeVis = computeRemoteUnderglowVisual({ underglow: item.id, underglowOn: true });
    assert.equal(activeVis.hex, item.colour);
    assert.equal(activeVis.active, item.id !== 'off');

    const mutedVis = computeRemoteUnderglowVisual({ underglow: item.id, underglowOn: false });
    assert.equal(mutedVis.hex, item.colour);
    assert.equal(mutedVis.active, false);
  }
});

test('computeRemoteRimTint resolves exact colour, metalness, and roughness for every rim finish', () => {
  for (const item of COSMETIC_CATALOG.rimFinish) {
    assert.deepEqual(computeRemoteRimTint({ rimFinish: item.id }), {
      hex: item.colour,
      metalness: item.metalness,
      roughness: item.roughness,
    });
  }
});

test('computeRemoteWindowTint resolves exact colour and opacity for every window tint', () => {
  for (const item of COSMETIC_CATALOG.windowTint) {
    assert.deepEqual(computeRemoteWindowTint({ windowTint: item.id }), {
      hex: item.colour,
      opacity: item.opacity,
    });
  }
});

test('computeRemoteHeadlightColor resolves exact colour, rgb, and headlightsOff state', () => {
  for (const item of COSMETIC_CATALOG.headlightTint) {
    assert.deepEqual(computeRemoteHeadlightColor({ headlightTint: item.id, headlightsOff: false }), {
      hex: item.colour,
      rgb: item.rgb,
      off: false,
    });
    assert.deepEqual(computeRemoteHeadlightColor({ headlightTint: item.id, headlightsOff: true }), {
      hex: item.colour,
      rgb: item.rgb,
      off: true,
    });
  }
});
