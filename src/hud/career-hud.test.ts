import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CAREER_REP,
  awardCareerRep,
  createCareerState,
  listCareerAccolades,
  rankInfoForRep,
  repForRank,
} from '../../sim/career-rep.ts';
import {
  CAREER_HUD,
  enqueueCareerAward,
  formatAccoladeProgress,
  formatAccoladeUnlockLine,
  formatRankBadge,
  formatRankProgress,
  formatRepGainLine,
} from './career-hud.ts';

test('formatRankBadge formats rank number and uppercase tier title across the ladder', () => {
  assert.equal(formatRankBadge(rankInfoForRep(0)), 'RANK 1 · COASTAL ROOKIE');
  assert.equal(formatRankBadge(rankInfoForRep(repForRank(7))), 'RANK 7 · PACIFIC DRIFTER');
  assert.equal(formatRankBadge(rankInfoForRep(repForRank(12))), 'RANK 12 · SUNSET ENFORCER');
  assert.equal(formatRankBadge(rankInfoForRep(repForRank(18))), 'RANK 18 · MALIBU APEX');
  assert.equal(formatRankBadge(rankInfoForRep(repForRank(25))), 'RANK 25 · COASTLINE LEGEND');
});

test('formatRepGainLine formats positive rep gains, reasons, and edge inputs cleanly', () => {
  assert.equal(formatRepGainLine(140, 'Bounty Claimed'), '+140 REP · BOUNTY CLAIMED');
  assert.equal(formatRepGainLine(1250, '  Sprint Finish  '), '+1,250 REP · SPRINT FINISH');
  assert.equal(formatRepGainLine(65, ''), '+65 REP');
  assert.equal(formatRepGainLine(-20, 'Penalty'), '+0 REP · PENALTY');
  assert.equal(formatRepGainLine(Number.NaN, 'Bonus'), '+0 REP · BONUS');
  assert.equal(CAREER_HUD.toastHoldSeconds, 4.2);
});

test('formatAccoladeProgress handles counts, metres, currency, and gold mastery', () => {
  const state = createCareerState();
  awardCareerRep(state, 500, 'Session', {
    kills: 12,
    bounties: 30,
    driftPoints: 12500,
    longestKillMetres: 62,
    cashEarned: 4200,
  });

  const views = listCareerAccolades(state);
  const byId = new Map(views.map((v) => [v.id, v]));

  const sharp = byId.get('sharpshooter');
  assert.ok(sharp);
  assert.equal(formatAccoladeProgress(sharp), '12 / 25 KILLS');

  const hunter = byId.get('bounty-hunter');
  assert.ok(hunter);
  assert.equal(formatAccoladeProgress(hunter), 'GOLD · 30 BOUNTIES');

  const drifter = byId.get('drift-king');
  assert.ok(drifter);
  assert.equal(formatAccoladeProgress(drifter), '12,500 / 50,000 DRIFT PTS');

  const sniper = byId.get('longshot-ace');
  assert.ok(sniper);
  assert.equal(formatAccoladeProgress(sniper), '62m / 90m');

  const roller = byId.get('high-roller');
  assert.ok(roller);
  assert.equal(formatAccoladeProgress(roller), '$4,200 / $15,000');

  awardCareerRep(state, 500, 'Mastery', {
    longestKillMetres: 152,
    cashEarned: 80000,
  });
  const updated = new Map(listCareerAccolades(state).map((v) => [v.id, v]));
  const goldSniper = updated.get('longshot-ace');
  const goldRoller = updated.get('high-roller');
  assert.ok(goldSniper);
  assert.ok(goldRoller);
  assert.equal(formatAccoladeProgress(goldSniper), 'GOLD · 152m');
  assert.equal(formatAccoladeProgress(goldRoller), 'GOLD · $84,200');
});

test('formatRankProgress and formatAccoladeUnlockLine summarize progression and milestones', () => {
  assert.equal(formatRankProgress(rankInfoForRep(100)), '100 / 200 REP');
  const maxed = rankInfoForRep(repForRank(CAREER_REP.maxRank) + 250);
  assert.equal(formatRankProgress(maxed), `${(repForRank(CAREER_REP.maxRank) + 250).toLocaleString('en-US')} REP · MAX RANK`);

  assert.equal(formatAccoladeUnlockLine([]), '');
  assert.equal(
    formatAccoladeUnlockLine([
      { id: 'sharpshooter', name: 'Sharpshooter', previousTier: 'none', tier: 'bronze', bonusRep: 50 },
    ]),
    'SHARPSHOOTER · BRONZE (+50)',
  );
  assert.equal(
    formatAccoladeUnlockLine([
      { id: 'sharpshooter', name: 'Sharpshooter', previousTier: 'none', tier: 'bronze', bonusRep: 50 },
      { id: 'high-roller', name: 'High Roller', previousTier: 'bronze', tier: 'silver', bonusRep: 125 },
    ]),
    'SHARPSHOOTER · BRONZE (+50)  +1 MORE',
  );
});

test('enqueueCareerAward enforces maxSize, rejects lower-priority overflow, and keeps latest equal-priority awards', () => {
  const rankUp = (label: string) => ({
    repGained: 200,
    bonusRep: 0,
    reason: label,
    prevRank: 1,
    rankInfo: rankInfoForRep(200),
    rankedUp: true,
    unlockedAccolades: [],
  });
  const accolade = (label: string) => ({
    repGained: 50,
    bonusRep: 50,
    reason: label,
    prevRank: 1,
    rankInfo: rankInfoForRep(50),
    rankedUp: false,
    unlockedAccolades: [{ id: 'sharpshooter' as const, name: 'Sharpshooter', previousTier: 'none' as const, tier: 'bronze' as const, bonusRep: 50 }],
  });
  const plain = (label: string) => ({
    repGained: 15,
    bonusRep: 0,
    reason: label,
    prevRank: 1,
    rankInfo: rankInfoForRep(15),
    rankedUp: false,
    unlockedAccolades: [],
  });

  const queue = [rankUp('R1'), rankUp('R2')];
  assert.equal(enqueueCareerAward(queue, plain('Plain'), 2), false);
  assert.equal(enqueueCareerAward(queue, accolade('Acc'), 2), false);
  assert.deepEqual(queue.map((q) => q.reason), ['R1', 'R2']);

  assert.equal(enqueueCareerAward(queue, rankUp('R3'), 2), true, 'equal-priority rank-up supersedes oldest entry to stay bounded');
  assert.equal(queue.length, 2);
  assert.deepEqual(queue.map((q) => q.reason), ['R2', 'R3']);

  const mixed = [accolade('A1'), plain('P1')];
  assert.equal(enqueueCareerAward(mixed, rankUp('R1'), 2), true);
  assert.equal(mixed.length, 2);
  assert.deepEqual(mixed.map((q) => q.reason), ['A1', 'R1']);
});
