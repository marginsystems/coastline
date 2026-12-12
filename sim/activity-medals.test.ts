import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  MEDAL_RULES,
  awardActivityMedal,
  countMedals,
  medalLabel,
  parseMedalRecords,
  serializeMedalRecords,
  sprintMedalFor,
  starsToMedal,
  validMedalActivityIds,
} from './activity-medals.ts';

test('sprintMedalFor and starsToMedal classify bronze, silver, and gold cleanly', () => {
  assert.equal(sprintMedalFor(62, 65), 'gold');
  assert.equal(sprintMedalFor(65, 65), 'gold');
  assert.equal(sprintMedalFor(72, 65), 'silver');
  assert.equal(sprintMedalFor(90, 65), 'bronze');
  assert.equal(sprintMedalFor(0, 65), 'none');
  assert.equal(starsToMedal(0), 'none');
  assert.equal(starsToMedal(1), 'bronze');
  assert.equal(starsToMedal(2), 'silver');
  assert.equal(starsToMedal(3), 'gold');
  assert.equal(medalLabel('gold'), 'GOLD');
  assert.equal(medalLabel('none'), '');
});

test('awardActivityMedal pays cumulative first-time bonuses and ignores downgrades or repeats', () => {
  const first = awardActivityMedal({}, 'trap-main-strip', 'bronze');
  assert.equal(first.upgraded, true);
  assert.equal(first.bonusCash, MEDAL_RULES.bronzeBonusCash);

  const repeat = awardActivityMedal(first.records, 'trap-main-strip', 'bronze');
  assert.equal(repeat.upgraded, false);
  assert.equal(repeat.bonusCash, 0);

  const jumpToGold = awardActivityMedal(first.records, 'trap-main-strip', 'gold');
  assert.equal(jumpToGold.upgraded, true);
  assert.equal(jumpToGold.bonusCash, MEDAL_RULES.silverBonusCash + MEDAL_RULES.goldBonusCash);

  const downgrade = awardActivityMedal(jumpToGold.records, 'trap-main-strip', 'silver');
  assert.equal(downgrade.upgraded, false);
  assert.equal(downgrade.next, 'gold');

  const directGold = awardActivityMedal({}, 'sprint:downtown-circuit', 'gold');
  assert.equal(
    directGold.bonusCash,
    MEDAL_RULES.bronzeBonusCash + MEDAL_RULES.silverBonusCash + MEDAL_RULES.goldBonusCash,
  );
});

test('parseMedalRecords validates known activity IDs and countMedals tallies mastery', () => {
  const ids = validMedalActivityIds();
  assert.equal(ids.length, 12);
  const raw = serializeMedalRecords({
    'sprint:downtown-circuit': 'gold',
    'trap-main-strip': 'silver',
    'dz-surfrider-sweep': 'bronze',
    'unknown-bogus-id': 'gold',
  });
  const parsed = parseMedalRecords(raw);
  assert.equal(parsed['unknown-bogus-id'], undefined);
  assert.deepEqual(countMedals(parsed), { bronze: 1, silver: 1, gold: 1, earned: 3, total: 12 });
  assert.deepEqual(parseMedalRecords('not-json'), {});
  assert.deepEqual(parseMedalRecords(JSON.stringify({ version: 99, medals: {} })), {});
});
