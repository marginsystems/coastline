import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildDeathRecap,
  createDamageLedger,
  createKillCamState,
  recordIncomingDamage,
  stepKillCam,
  triggerKillCam,
} from '../../sim/death-recap.ts';
import {
  DEATH_RECAP_UI,
  formatCombatFeedBadge,
  formatDeathRecapView,
} from './death-recap-format.ts';

test('formatDeathRecapView returns hidden empty view when kill cam is inactive', () => {
  const cam = createKillCamState();
  const view = formatDeathRecapView(cam, 'freeroam');
  assert.equal(view.visible, false);
  assert.equal(view.phase, 'inactive');
  assert.equal(view.letterboxActive, false);
  assert.equal(view.attackers.length, 0);
  assert.equal(view.headline, '');
});

test('formatDeathRecapView formats combat elimination with hit split, badges, phase status, and respawn CTA', () => {
  const ledger = createDamageLedger();
  recordIncomingDamage(ledger, {
    attackerId: 1,
    attackerKey: 'player-1',
    attackerName: 'MalibuAce',
    attackerRank: 18,
    source: 'player',
    weapon: 'Sniper Rifle',
    damage: 100,
    shieldDamage: 50,
    hpDamage: 50,
    headshot: true,
    distanceMetres: 48,
    fromX: 48,
    fromY: 4,
    fromZ: 0,
    time: 10,
  });
  recordIncomingDamage(ledger, {
    attackerId: 2,
    attackerKey: 'bot-2',
    attackerName: 'CoastViper',
    attackerRole: 'Rusher',
    source: 'bot',
    weapon: 'SMG',
    damage: 25,
    shieldDamage: 0,
    hpDamage: 25,
    headshot: false,
    distanceMetres: 14,
    time: 10.4,
  });
  recordIncomingDamage(ledger, {
    attackerId: 2,
    attackerKey: 'bot-2',
    attackerName: 'CoastViper',
    attackerRole: 'Rusher',
    source: 'bot',
    weapon: 'SMG',
    damage: 25,
    shieldDamage: 0,
    hpDamage: 25,
    headshot: false,
    distanceMetres: 14,
    time: 10.8,
  });

  const recap = buildDeathRecap(
    ledger,
    {
      killerKey: 'player-1',
      killerName: 'MalibuAce',
      killerRank: 18,
      source: 'player',
      weapon: 'Sniper Rifle',
      headshot: true,
      distanceMetres: 48,
      killerPos: { x: 48, y: 4, z: 0 },
    },
    { x: 0, y: 0, z: 0 },
    11,
  );

  const cam = createKillCamState();
  triggerKillCam(cam, recap, 4.2);

  const freezeView = formatDeathRecapView(cam, 'freeroam');
  assert.equal(freezeView.visible, true);
  assert.equal(freezeView.accentTone, 'crimson');
  assert.equal(freezeView.letterboxActive, true);
  assert.equal(freezeView.headline, 'ELIMINATED BY MALIBUACE');
  assert.equal(freezeView.killerBadge, 'PVP · RANK 18');
  assert.equal(freezeView.weaponTag, 'SNIPER RIFLE');
  assert.equal(freezeView.headshotPill, 'HEADSHOT');
  assert.equal(freezeView.distanceTag, '48m');
  assert.equal(freezeView.hitSplitLabel, '3 HITS · 1 HEADSHOT · 50 SH / 100 HP');
  assert.equal(freezeView.killCamStatus, 'KILL CAM · FREEZE');
  assert.equal(freezeView.respawnCta, 'RESPAWNING IN 4.2s');
  assert.equal(freezeView.canManualRespawn, false);
  assert.equal(freezeView.attackers.length, 2);
  assert.equal(freezeView.attackers[0]?.tag, 'LETHAL');
  assert.equal(freezeView.attackers[0]?.shieldWidthPct, '33.3%');
  assert.equal(freezeView.attackers[0]?.hpWidthPct, '33.3%');
  assert.equal(freezeView.attackers[1]?.tag, 'RUSHER');
  assert.equal(freezeView.attackers[1]?.detailLabel, '2 HITS · 14m');

  stepKillCam(cam, 1.0);
  const focusView = formatDeathRecapView(cam, 'freeroam');
  assert.equal(focusView.phase, 'focus');
  assert.equal(focusView.letterboxActive, true);
  assert.equal(focusView.killCamStatus, 'TRACKING KILLER');
  assert.equal(focusView.canManualRespawn, true);
  assert.equal(focusView.respawnCta, 'RESPAWNING IN 3.2s · [N] INSTANT RESPAWN');

  const brView = formatDeathRecapView(cam, 'br');
  assert.equal(brView.respawnCta, 'ELIMINATED · [R] SPECTATE / REDEPLOY');

  stepKillCam(cam, 1.2);
  const settledView = formatDeathRecapView(cam, 'freeroam');
  assert.equal(settledView.phase, 'settled');
  assert.equal(settledView.letterboxActive, false);
  assert.equal(settledView.killCamStatus, 'TRACKING KILLER');
});

test('formatDeathRecapView handles police busted, storm wasted, and caps visible attackers at 4 with overflow', () => {
  const ledger = createDamageLedger();
  for (let i = 1; i <= 6; i++) {
    recordIncomingDamage(ledger, {
      attackerId: i,
      attackerKey: `cop-${i}`,
      attackerName: `Unit ${i}`,
      attackerRole: 'Interceptor',
      source: 'police',
      weapon: 'Carbine',
      damage: 25,
      shieldDamage: 0,
      hpDamage: 25,
      headshot: false,
      time: 20 + i * 0.2,
    });
  }

  const policeRecap = buildDeathRecap(
    ledger,
    { killerKey: 'cop-1', killerName: 'Unit 1', source: 'police', killerRole: 'Interceptor' },
    { x: 0, y: 0, z: 0 },
    22,
  );
  const cam = createKillCamState();
  triggerKillCam(cam, policeRecap, 3.0);

  const bustedView = formatDeathRecapView(cam, 'freeroam');
  assert.equal(bustedView.headline, 'BUSTED');
  assert.equal(bustedView.accentTone, 'police');
  assert.equal(bustedView.killerBadge, 'LAPD · INTERCEPTOR');
  assert.equal(bustedView.attackers.length, DEATH_RECAP_UI.maxVisibleAttackers);
  assert.equal(bustedView.overflowCount, 2);
  assert.equal(bustedView.overflowLabel, '+2 MORE');

  const empty = createDamageLedger();
  const stormRecap = buildDeathRecap(
    empty,
    { source: 'storm', damage: 20 },
    { x: 0, y: 0, z: 0 },
    30,
  );
  triggerKillCam(cam, stormRecap, 3.0);
  stepKillCam(cam, 0.8);
  const stormView = formatDeathRecapView(cam, 'freeroam');
  assert.equal(stormView.headline, 'WASTED');
  assert.equal(stormView.accentTone, 'storm');
  assert.equal(stormView.killerBadge, 'STORM ZONE');
  assert.equal(stormView.killCamStatus, 'KILL CAM · PULLBACK');
  assert.equal(stormView.headshotPill, '');
  assert.equal(stormView.distanceTag, '');
});

test('formatCombatFeedBadge formats enriched combat feed tags cleanly across optional inputs', () => {
  assert.equal(
    formatCombatFeedBadge('Sniper Rifle', true, 64, 'Marksman'),
    'MARKSMAN · SNIPER RIFLE · HEADSHOT · 64m',
  );
  assert.equal(
    formatCombatFeedBadge('Assault Rifle', false, 28.4),
    'ASSAULT RIFLE · 28m',
  );
  assert.equal(
    formatCombatFeedBadge('Pump Shotgun', true),
    'PUMP SHOTGUN · HEADSHOT',
  );
  assert.equal(
    formatCombatFeedBadge('Storm', false, 0.2),
    'STORM',
  );
  assert.equal(
    formatCombatFeedBadge('  ', false, Number.NaN, '  '),
    '',
  );
});
