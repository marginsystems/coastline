import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CAREER_ACCOLADES,
  CAREER_REP,
  accoladeTierForValue,
  awardCareerRep,
  createCareerState,
  driftBankRep,
  listCareerAccolades,
  parseCareerState,
  rankInfoForRep,
  repForRank,
  serializeCareerState,
} from './career-rep.ts';

test('repForRank follows the quadratic curve strictly monotonically up to maxRank', () => {
  assert.equal(repForRank(1), 0);
  assert.equal(repForRank(0), 0);
  assert.equal(repForRank(-4), 0);
  assert.equal(repForRank(Number.NaN), 0);
  assert.equal(repForRank(2), CAREER_REP.baseRankRep);
  assert.equal(
    repForRank(3),
    CAREER_REP.baseRankRep + CAREER_REP.baseRankRep + CAREER_REP.rankStepRep + CAREER_REP.rankCurveRep,
  );

  let prev = repForRank(1);
  for (let r = 2; r <= CAREER_REP.maxRank; r++) {
    const current = repForRank(r);
    const step = r - 2;
    const expectedDelta =
      CAREER_REP.baseRankRep + step * CAREER_REP.rankStepRep + step * step * CAREER_REP.rankCurveRep;
    assert.equal(current - prev, expectedDelta);
    assert.ok(current > prev);
    prev = current;
  }

  assert.equal(repForRank(CAREER_REP.maxRank + 1), repForRank(CAREER_REP.maxRank));
  assert.equal(repForRank(99), repForRank(CAREER_REP.maxRank));
});

test('rankInfoForRep maps boundaries, all five tiers, mid-rank progress, and maxRank cap', () => {
  const start = rankInfoForRep(0);
  assert.equal(start.rank, 1);
  assert.equal(start.tier, 'rookie');
  assert.equal(start.title, 'Coastal Rookie');
  assert.equal(start.currentRankRep, 0);
  assert.equal(start.nextRankRep, repForRank(2));
  assert.equal(start.progress, 0);
  assert.equal(start.maxRank, CAREER_REP.maxRank);

  const negative = rankInfoForRep(-250);
  assert.equal(negative.rank, 1);
  assert.equal(negative.rep, 0);

  const halfway = rankInfoForRep(Math.floor(repForRank(2) / 2));
  assert.equal(halfway.rank, 1);
  assert.ok(Math.abs(halfway.progress - 0.5) < 0.001);

  const justBelowRank2 = rankInfoForRep(repForRank(2) - 1);
  assert.equal(justBelowRank2.rank, 1);
  assert.ok(justBelowRank2.progress > 0.99 && justBelowRank2.progress < 1);

  const exactRank2 = rankInfoForRep(repForRank(2));
  assert.equal(exactRank2.rank, 2);
  assert.equal(exactRank2.progress, 0);

  const expectedTierBoundaries: readonly [number, string, string][] = [
    [1, 'rookie', 'Coastal Rookie'],
    [5, 'rookie', 'Coastal Rookie'],
    [6, 'drifter', 'Pacific Drifter'],
    [10, 'drifter', 'Pacific Drifter'],
    [11, 'enforcer', 'Sunset Enforcer'],
    [15, 'enforcer', 'Sunset Enforcer'],
    [16, 'apex', 'Malibu Apex'],
    [20, 'apex', 'Malibu Apex'],
    [21, 'legend', 'Coastline Legend'],
    [25, 'legend', 'Coastline Legend'],
  ];
  for (const [rank, tier, title] of expectedTierBoundaries) {
    const info = rankInfoForRep(repForRank(rank));
    assert.equal(info.rank, rank);
    assert.equal(info.tier, tier);
    assert.equal(info.title, title);
  }

  const maxExact = rankInfoForRep(repForRank(CAREER_REP.maxRank));
  assert.equal(maxExact.rank, CAREER_REP.maxRank);
  assert.equal(maxExact.progress, 1);
  assert.equal(maxExact.currentRankRep, maxExact.nextRankRep);

  const overflow = rankInfoForRep(repForRank(CAREER_REP.maxRank) + 50000);
  assert.equal(overflow.rank, CAREER_REP.maxRank);
  assert.equal(overflow.progress, 1);
  assert.equal(overflow.rep, repForRank(CAREER_REP.maxRank) + 50000);
});

test('awardCareerRep detects single and multi-rank jumps and clamps invalid deltas', () => {
  const state = createCareerState();

  const small = awardCareerRep(state, 100, 'Elimination');
  assert.equal(small.rankedUp, false);
  assert.equal(small.prevRank, 1);
  assert.equal(small.rankInfo.rank, 1);
  assert.equal(small.repGained, 100);
  assert.equal(small.bonusRep, 0);
  assert.equal(state.rep, 100);

  const singleUp = awardCareerRep(state, 150, 'Bounty Claimed');
  assert.equal(singleUp.rankedUp, true);
  assert.equal(singleUp.prevRank, 1);
  assert.equal(singleUp.rankInfo.rank, 2);
  assert.equal(state.rep, 250);

  const multiUp = awardCareerRep(state, repForRank(6) - state.rep + 40, 'Tournament Win');
  assert.equal(multiUp.rankedUp, true);
  assert.equal(multiUp.prevRank, 2);
  assert.equal(multiUp.rankInfo.rank, 6);
  assert.equal(multiUp.rankInfo.tier, 'drifter');

  const repBeforeBad = state.rep;
  const bad = awardCareerRep(state, -500, 'Ignored');
  assert.equal(bad.repGained, 0);
  assert.equal(bad.rankedUp, false);
  assert.equal(state.rep, repBeforeBad);
});

test('awardCareerRep updates longestKillMetres via Math.max and other stats additively', () => {
  const state = createCareerState();

  awardCareerRep(state, CAREER_REP.awards.kill, 'Elimination', {
    kills: 1,
    headshots: 1,
    longestKillMetres: 48,
    cashEarned: 350,
  });
  assert.equal(state.stats.kills, 1);
  assert.equal(state.stats.headshots, 1);
  assert.equal(state.stats.longestKillMetres, 48);
  assert.equal(state.stats.cashEarned, 350);

  awardCareerRep(state, CAREER_REP.awards.kill, 'Close Elim', {
    kills: 2,
    longestKillMetres: 24,
    bounties: 1,
    escapes: 1,
    copTakedowns: 2,
    driftPoints: 4500,
    sprints: 1,
    contracts: 1,
    cashEarned: 650,
  });
  assert.equal(state.stats.kills, 3);
  assert.equal(state.stats.longestKillMetres, 48);
  assert.equal(state.stats.bounties, 1);
  assert.equal(state.stats.escapes, 1);
  assert.equal(state.stats.copTakedowns, 2);
  assert.equal(state.stats.driftPoints, 4500);
  assert.equal(state.stats.sprints, 1);
  assert.equal(state.stats.contracts, 1);
  assert.equal(state.stats.cashEarned, 1000);

  awardCareerRep(state, CAREER_REP.awards.kill, 'Longshot', {
    kills: 1,
    longestKillMetres: 112.5,
  });
  assert.equal(state.stats.kills, 4);
  assert.equal(state.stats.longestKillMetres, 112.5);
});

test('accolades progress from none to bronze to silver to gold with exact bonus rep', () => {
  const state = createCareerState();

  const beforeBronze = awardCareerRep(state, 50, 'Kills', { kills: 4 });
  assert.equal(beforeBronze.unlockedAccolades.length, 0);
  assert.equal(beforeBronze.bonusRep, 0);
  assert.equal(state.accolades.sharpshooter, 'none');

  const hitBronze = awardCareerRep(state, 65, 'Elimination', { kills: 1 });
  assert.equal(hitBronze.unlockedAccolades.length, 1);
  assert.equal(hitBronze.unlockedAccolades[0]?.id, 'sharpshooter');
  assert.equal(hitBronze.unlockedAccolades[0]?.previousTier, 'none');
  assert.equal(hitBronze.unlockedAccolades[0]?.tier, 'bronze');
  assert.equal(hitBronze.unlockedAccolades[0]?.bonusRep, CAREER_REP.accoladeBonus.bronze);
  assert.equal(hitBronze.bonusRep, CAREER_REP.accoladeBonus.bronze);
  assert.equal(hitBronze.repGained, 65 + CAREER_REP.accoladeBonus.bronze);
  assert.equal(state.accolades.sharpshooter, 'bronze');

  const repeatBronze = awardCareerRep(state, 65, 'Elimination', { kills: 3 });
  assert.equal(repeatBronze.unlockedAccolades.length, 0);
  assert.equal(repeatBronze.bonusRep, 0);

  const hitSilver = awardCareerRep(state, 65, 'Elimination', { kills: 17 });
  assert.equal(hitSilver.unlockedAccolades.length, 1);
  assert.equal(hitSilver.unlockedAccolades[0]?.tier, 'silver');
  assert.equal(hitSilver.bonusRep, CAREER_REP.accoladeBonus.silver);
  assert.equal(state.accolades.sharpshooter, 'silver');

  const hitGold = awardCareerRep(state, 65, 'Elimination', { kills: 50 });
  assert.equal(hitGold.unlockedAccolades.length, 1);
  assert.equal(hitGold.unlockedAccolades[0]?.tier, 'gold');
  assert.equal(hitGold.bonusRep, CAREER_REP.accoladeBonus.gold);
  assert.equal(state.accolades.sharpshooter, 'gold');

  const beyondGold = awardCareerRep(state, 65, 'Elimination', { kills: 25 });
  assert.equal(beyondGold.unlockedAccolades.length, 0);
  assert.equal(beyondGold.bonusRep, 0);

  const instantGold = awardCareerRep(state, 100, 'Longshot', { longestKillMetres: 150 });
  assert.equal(instantGold.unlockedAccolades.length, 1);
  assert.equal(instantGold.unlockedAccolades[0]?.id, 'longshot-ace');
  assert.equal(instantGold.unlockedAccolades[0]?.tier, 'gold');
  const fullCascade =
    CAREER_REP.accoladeBonus.bronze + CAREER_REP.accoladeBonus.silver + CAREER_REP.accoladeBonus.gold;
  assert.equal(instantGold.bonusRep, fullCascade);
  assert.equal(instantGold.repGained, 100 + fullCascade);

  const bonusRankState = createCareerState();
  awardCareerRep(bonusRankState, repForRank(2) - 40, 'Setup');
  const unlockedRankUp = awardCareerRep(bonusRankState, 0, 'Milestone Push', {
    bounties: 2,
    escapes: 2,
  });
  assert.equal(unlockedRankUp.unlockedAccolades.length, 2);
  assert.equal(unlockedRankUp.bonusRep, CAREER_REP.accoladeBonus.bronze * 2);
  assert.equal(unlockedRankUp.repGained, CAREER_REP.accoladeBonus.bronze * 2);
  assert.equal(unlockedRankUp.rankedUp, true);
  assert.equal(unlockedRankUp.prevRank, 1);
  assert.equal(unlockedRankUp.rankInfo.rank, 2);
});

test('listCareerAccolades summarizes all eight milestones accurately', () => {
  assert.equal(CAREER_ACCOLADES.length, 8);
  const state = createCareerState();
  awardCareerRep(state, 200, 'Session', {
    kills: 10,
    bounties: 30,
    driftPoints: 25000,
    longestKillMetres: 60,
    cashEarned: 1250,
  });

  const list = listCareerAccolades(state);
  assert.equal(list.length, 8);

  const sharp = list.find((entry) => entry.id === 'sharpshooter');
  assert.equal(sharp?.tier, 'bronze');
  assert.equal(sharp?.value, 10);
  assert.equal(sharp?.nextTarget, 25);
  assert.ok(sharp && Math.abs(sharp.progress - 0.4) < 0.001);

  const hunter = list.find((entry) => entry.id === 'bounty-hunter');
  assert.equal(hunter?.tier, 'gold');
  assert.equal(hunter?.nextTarget, null);
  assert.equal(hunter?.progress, 1);

  const roller = list.find((entry) => entry.id === 'high-roller');
  assert.equal(roller?.tier, 'none');
  assert.equal(roller?.nextTarget, 2500);
  assert.ok(roller && Math.abs(roller.progress - 0.5) < 0.001);

  assert.equal(accoladeTierForValue(0, [5, 25, 75]), 'none');
  assert.equal(accoladeTierForValue(5, [5, 25, 75]), 'bronze');
  assert.equal(accoladeTierForValue(25, [5, 25, 75]), 'silver');
  assert.equal(accoladeTierForValue(75, [5, 25, 75]), 'gold');
  assert.equal(driftBankRep(4200), 100);
  assert.equal(driftBankRep(50000), CAREER_REP.awards.driftMaxPerBank);
});

test('parseCareerState and serializeCareerState roundtrip cleanly and survive malformed input', () => {
  const original = createCareerState();
  awardCareerRep(original, 420, 'Contracts', {
    kills: 28,
    headshots: 9,
    longestKillMetres: 96.5,
    bounties: 3,
    escapes: 2,
    copTakedowns: 5,
    driftPoints: 52000,
    sprints: 5,
    contracts: 11,
    cashEarned: 18400,
  });

  const raw = serializeCareerState(original);
  const restored = parseCareerState(raw);
  assert.deepEqual(restored, original);

  const emptyExpected = createCareerState();
  assert.deepEqual(parseCareerState(null), emptyExpected);
  assert.deepEqual(parseCareerState(''), emptyExpected);
  assert.deepEqual(parseCareerState('{bad json'), emptyExpected);
  assert.deepEqual(parseCareerState('[]'), emptyExpected);
  assert.deepEqual(parseCareerState('null'), emptyExpected);
  assert.deepEqual(parseCareerState(JSON.stringify({ version: 99, rep: 9000 })), emptyExpected);

  const recovered = parseCareerState(
    JSON.stringify({
      version: CAREER_REP.version,
      rep: 640.8,
      stats: {
        kills: 30,
        headshots: -4,
        longestKillMetres: 142,
        bounties: 'corrupt',
        cashEarned: 15000,
      },
      accolades: {
        sharpshooter: 'none',
        'longshot-ace': 'bogus',
      },
    }),
  );
  assert.equal(recovered.rep, 640);
  assert.equal(recovered.stats.kills, 30);
  assert.equal(recovered.stats.headshots, 0);
  assert.equal(recovered.stats.bounties, 0);
  assert.equal(recovered.stats.longestKillMetres, 142);
  assert.equal(recovered.accolades.sharpshooter, 'silver');
  assert.equal(recovered.accolades['longshot-ace'], 'gold');
  assert.equal(recovered.accolades['high-roller'], 'silver');
  assert.equal(recovered.accolades['bounty-hunter'], 'none');
});
