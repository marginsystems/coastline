import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEATH_RECAP,
  buildDeathRecap,
  clearDamageLedger,
  computeKillCamPose,
  createDamageLedger,
  createKillCamState,
  pruneDamageLedger,
  recordIncomingDamage,
  resetKillCam,
  stepKillCam,
  triggerKillCam,
  type IncomingHitSample,
} from './death-recap.ts';

function sample(overrides: Partial<IncomingHitSample> = {}): IncomingHitSample {
  return {
    attackerId: 1,
    attackerKey: 'bot-1',
    attackerName: 'PierSniper',
    attackerRole: 'Marksman',
    source: 'bot',
    weapon: 'Assault Rifle',
    damage: 25,
    shieldDamage: 0,
    hpDamage: 25,
    headshot: false,
    distanceMetres: 32,
    fromX: 30,
    fromY: 2,
    fromZ: 10,
    time: 10,
    ...overrides,
  };
}

test('multi-attacker attribution pins lethal killer first even with lower total damage and computes exact shares', () => {
  const ledger = createDamageLedger();

  recordIncomingDamage(ledger, sample({
    attackerId: 1,
    attackerKey: 'bot-1',
    attackerName: 'SunsetAce',
    attackerRole: 'Enforcer',
    weapon: 'Assault Rifle',
    damage: 50,
    shieldDamage: 50,
    hpDamage: 0,
    headshot: false,
    time: 10.0,
  }));
  recordIncomingDamage(ledger, sample({
    attackerId: 1,
    attackerKey: 'bot-1',
    attackerName: 'SunsetAce',
    attackerRole: 'Enforcer',
    weapon: 'Assault Rifle',
    damage: 65,
    shieldDamage: 0,
    hpDamage: 65,
    headshot: true,
    time: 11.2,
  }));

  recordIncomingDamage(ledger, sample({
    attackerId: 2,
    attackerKey: 'player-2',
    attackerName: 'MalibuKing',
    attackerRank: 19,
    source: 'player',
    weapon: 'SMG',
    damage: 20,
    shieldDamage: 0,
    hpDamage: 20,
    headshot: false,
    distanceMetres: 14,
    fromX: 12,
    fromY: 1,
    fromZ: 4,
    time: 12.1,
  }));

  recordIncomingDamage(ledger, sample({
    attackerId: 3,
    attackerKey: 'bot-3',
    attackerName: 'TopangaFox',
    attackerRole: 'Rusher',
    weapon: 'Pump Shotgun',
    damage: 15,
    shieldDamage: 0,
    hpDamage: 15,
    headshot: true,
    distanceMetres: 7,
    fromX: 5,
    fromY: 1,
    fromZ: -4,
    time: 12.4,
  }));

  const recap = buildDeathRecap(
    ledger,
    {
      killerId: 3,
      killerKey: 'bot-3',
      killerName: 'TopangaFox',
      source: 'bot',
      weapon: 'Pump Shotgun',
      headshot: true,
      killerPos: { x: 5, y: 1, z: -4 },
    },
    { x: 0, y: 1, z: 0 },
    12.5,
  );

  assert.equal(recap.killerKey, 'bot-3');
  assert.equal(recap.killerName, 'TopangaFox');
  assert.equal(recap.killerRole, 'Rusher');
  assert.equal(recap.lethalWeapon, 'Pump Shotgun');
  assert.equal(recap.lethalHeadshot, true);
  assert.equal(recap.lethalDistanceMetres, 7);
  assert.equal(recap.totalDamageTaken, 150);
  assert.equal(recap.totalHits, 4);
  assert.equal(recap.totalHeadshots, 2);
  assert.equal(recap.attackers.length, 3);

  assert.equal(recap.attackers[0]?.attackerKey, 'bot-3');
  assert.equal(recap.attackers[0]?.lethal, true);
  assert.equal(recap.attackers[0]?.totalDamage, 15);
  assert.equal(recap.attackers[1]?.attackerKey, 'bot-1');
  assert.equal(recap.attackers[1]?.lethal, false);
  assert.equal(recap.attackers[1]?.totalDamage, 115);
  assert.equal(recap.attackers[1]?.shieldDamage, 50);
  assert.equal(recap.attackers[1]?.hpDamage, 65);
  assert.equal(recap.attackers[1]?.hits, 2);
  assert.equal(recap.attackers[1]?.headshots, 1);
  assert.equal(recap.attackers[2]?.attackerKey, 'player-2');
  assert.equal(recap.attackers[2]?.attackerRank, 19);

  const shareSum = recap.attackers.reduce((acc, a) => acc + a.share, 0);
  assert.ok(Math.abs(shareSum - 1) < 1e-9);
  assert.ok(Math.abs((recap.attackers[0]?.share ?? 0) - 0.1) < 1e-9);
});

test('rolling 8 second window prunes stale hits and stale attackers cleanly', () => {
  const ledger = createDamageLedger();

  recordIncomingDamage(ledger, sample({
    attackerKey: 'bot-old',
    attackerName: 'LatigoKid',
    damage: 45,
    shieldDamage: 45,
    hpDamage: 0,
    time: 2.0,
  }));
  recordIncomingDamage(ledger, sample({
    attackerKey: 'bot-span',
    attackerName: 'CoastViper',
    damage: 30,
    shieldDamage: 10,
    hpDamage: 20,
    headshot: true,
    time: 3.0,
  }));
  recordIncomingDamage(ledger, sample({
    attackerKey: 'bot-span',
    attackerName: 'CoastViper',
    damage: 40,
    shieldDamage: 0,
    hpDamage: 40,
    headshot: false,
    time: 9.5,
  }));

  pruneDamageLedger(ledger, 12.0);
  assert.equal(ledger.entries.length, 1);
  assert.equal(ledger.entries[0]?.attackerKey, 'bot-span');
  assert.equal(ledger.entries[0]?.totalDamage, 40);
  assert.equal(ledger.entries[0]?.shieldDamage, 0);
  assert.equal(ledger.entries[0]?.hpDamage, 40);
  assert.equal(ledger.entries[0]?.hits, 1);
  assert.equal(ledger.entries[0]?.headshots, 0);

  const recap = buildDeathRecap(
    ledger,
    { killerKey: 'bot-span', source: 'bot' },
    { x: 0, y: 0, z: 0 },
    12.0,
  );
  assert.equal(recap.totalDamageTaken, 40);
  assert.equal(recap.totalHits, 1);
  assert.equal(recap.totalHeadshots, 0);
  assert.equal(recap.lethalHeadshot, false);

  clearDamageLedger(ledger);
  assert.equal(ledger.entries.length, 0);
  assert.equal(ledger.hitLog.length, 0);
});

test('enforces strict maxEntries and maxHitLog bounds while preserving burst totals', () => {
  const ledger = createDamageLedger();

  for (let i = 0; i < 16; i++) {
    recordIncomingDamage(ledger, sample({
      attackerId: 10,
      attackerKey: 'bot-smg',
      attackerName: 'WaveRider',
      weapon: 'SMG',
      damage: 10,
      shieldDamage: i < 5 ? 10 : 0,
      hpDamage: i < 5 ? 0 : 10,
      headshot: i % 4 === 0,
      time: 20 + i * 0.1,
    }));
  }

  assert.equal(ledger.hitLog.length, DEATH_RECAP.maxHitLog);
  assert.equal(ledger.entries.length, 1);
  assert.equal(ledger.entries[0]?.totalDamage, 160);
  assert.equal(ledger.entries[0]?.shieldDamage, 50);
  assert.equal(ledger.entries[0]?.hpDamage, 110);
  assert.equal(ledger.entries[0]?.hits, 16);
  assert.equal(ledger.entries[0]?.headshots, 4);

  for (let i = 1; i <= 9; i++) {
    recordIncomingDamage(ledger, sample({
      attackerId: i,
      attackerKey: `rival-${i}`,
      attackerName: `Rival ${i}`,
      damage: 10 + i * 5,
      shieldDamage: 0,
      hpDamage: 10 + i * 5,
      time: 23 + i * 0.1,
    }));
  }

  assert.ok(ledger.entries.length <= DEATH_RECAP.maxEntries);
  assert.ok(ledger.hitLog.length <= DEATH_RECAP.maxHitLog);

  const recap = buildDeathRecap(
    ledger,
    {
      killerKey: 'surprise-finisher',
      killerName: 'MalibuGhost',
      source: 'bot',
      weapon: 'Sniper Rifle',
      damage: 12,
      hpDamage: 12,
      headshot: true,
    },
    { x: 0, y: 0, z: 0 },
    24.5,
  );

  assert.equal(recap.attackers.length, DEATH_RECAP.maxEntries);
  assert.equal(recap.attackers[0]?.attackerKey, 'surprise-finisher');
  assert.equal(recap.attackers[0]?.lethal, true);
});

test('handles instant one-shot, storm, vehicle, and NaN or negative inputs gracefully', () => {
  const ledger = createDamageLedger();

  assert.equal(recordIncomingDamage(ledger, sample({ damage: 0, shieldDamage: 0, hpDamage: 0 })), false);
  assert.equal(recordIncomingDamage(ledger, sample({ damage: -25, shieldDamage: Number.NaN, hpDamage: -5 })), false);
  assert.equal(ledger.entries.length, 0);

  const oneShot = buildDeathRecap(
    ledger,
    {
      killerKey: 'pvp-99',
      killerName: 'CoastAce',
      killerRank: 24,
      source: 'player',
      weapon: 'Sniper Rifle',
      damage: 150,
      shieldDamage: 50,
      hpDamage: 100,
      headshot: true,
      killerPos: { x: 60, y: 8, z: 80 },
    },
    { x: 0, y: 0, z: 0 },
    30,
  );

  assert.equal(oneShot.attackers.length, 1);
  assert.equal(oneShot.totalDamageTaken, 150);
  assert.equal(oneShot.attackers[0]?.shieldDamage, 50);
  assert.equal(oneShot.attackers[0]?.hpDamage, 100);
  assert.equal(oneShot.attackers[0]?.share, 1);
  assert.equal(oneShot.lethalHeadshot, true);
  assert.ok(oneShot.lethalDistanceMetres !== null && oneShot.lethalDistanceMetres > 99);

  const stormRecap = buildDeathRecap(
    ledger,
    { source: 'storm', damage: Number.NaN },
    { x: Number.NaN, y: 4, z: Number.POSITIVE_INFINITY },
    40,
  );
  assert.equal(stormRecap.killerName, 'The Storm');
  assert.equal(stormRecap.lethalWeapon, 'Storm');
  assert.equal(stormRecap.totalDamageTaken, 0);
  assert.equal(stormRecap.attackers[0]?.share, 0);
  assert.deepEqual(stormRecap.victimPos, { x: 0, y: 4, z: 0 });
  assert.equal(stormRecap.killerPos, null);

  assert.equal(recordIncomingDamage(ledger, sample({
    attackerKey: 'split-test',
    damage: 40,
    shieldDamage: 0,
    hpDamage: 0,
    time: 41,
  })), true);
  assert.equal(ledger.entries[0]?.hpDamage, 40);
  assert.equal(ledger.entries[0]?.shieldDamage, 0);
});

test('kill-cam transitions smoothly through freeze, focus, settled, live tracking, and reset', () => {
  const ledger = createDamageLedger();
  const recap = buildDeathRecap(
    ledger,
    {
      killerKey: 'bot-sniper',
      killerName: 'PierSniper',
      killerRole: 'Marksman',
      source: 'bot',
      weapon: 'Sniper Rifle',
      damage: 150,
      shieldDamage: 50,
      hpDamage: 100,
      headshot: true,
      killerPos: { x: 0, y: 2, z: 40 },
    },
    { x: 0, y: 2, z: 0 },
    50,
  );

  const cam = createKillCamState();
  assert.equal(cam.phase, 'inactive');
  assert.equal(cam.summary === null, true);

  triggerKillCam(cam, recap, 3.5);
  assert.equal(cam.phase, 'freeze');
  assert.equal(cam.timeScale, DEATH_RECAP.freezeTimeScale);
  assert.equal(cam.canManualRespawn, false);
  assert.equal(cam.respawnRemaining, 3.5);

  const afterFreezeStep = stepKillCam(cam, 0.25, { x: 10, y: 2, z: 40 });
  assert.equal(afterFreezeStep.phase, 'freeze');
  assert.equal(afterFreezeStep.timeScale, DEATH_RECAP.freezeTimeScale);
  assert.ok(afterFreezeStep.focusBlend > 0 && afterFreezeStep.focusBlend < DEATH_RECAP.freezeFocusLead);
  assert.equal(afterFreezeStep.canManualRespawn, false);
  assert.ok((afterFreezeStep.summary?.killerPos?.x ?? 0) > 0 && (afterFreezeStep.summary?.killerPos?.x ?? 10) < 10);

  stepKillCam(cam, 0.5, { x: 10, y: 2, z: 40 });
  assert.equal(cam.phase, 'focus');
  assert.ok(cam.timeScale > DEATH_RECAP.freezeTimeScale);
  assert.ok(cam.focusBlend > DEATH_RECAP.freezeFocusLead && cam.focusBlend < 1);
  assert.ok(cam.zoomFov < DEATH_RECAP.baseFov && cam.zoomFov > DEATH_RECAP.cameraFov);
  assert.equal(cam.canManualRespawn, false);

  stepKillCam(cam, 0.3, { x: 10, y: 2, z: 40 });
  assert.equal(cam.phase, 'focus');
  assert.equal(cam.canManualRespawn, true);

  const settled = stepKillCam(cam, 1.2, { x: 10, y: 2, z: 40 });
  assert.equal(settled.phase, 'settled');
  assert.equal(settled.focusBlend, 1);
  assert.equal(settled.timeScale, 1);
  assert.equal(settled.zoomFov, DEATH_RECAP.cameraFov);
  assert.ok(Math.abs((settled.summary?.killerPos?.x ?? 0) - 10) < 0.05);

  const pose = computeKillCamPose(cam, { x: 0, y: 2, z: 0 }, Math.PI);
  assert.equal(pose.active, true);
  assert.equal(pose.trackingKiller, true);
  assert.equal(pose.fov, DEATH_RECAP.cameraFov);
  assert.ok(Number.isFinite(pose.eye.x) && Number.isFinite(pose.eye.y) && Number.isFinite(pose.eye.z));
  assert.ok(Number.isFinite(pose.target.x) && Number.isFinite(pose.target.y) && Number.isFinite(pose.target.z));
  assert.ok(Math.abs(pose.target.z - 40) < 0.5);
  assert.ok(Math.abs(pose.target.y - (2 + DEATH_RECAP.cameraFocusHeight)) < 0.01);

  resetKillCam(cam);
  assert.equal(cam.phase, 'inactive');
  assert.equal(cam.summary, null);
  assert.equal(cam.timeScale, 1);
  assert.equal(cam.canManualRespawn, false);
  const inactivePose = computeKillCamPose(cam, { x: 0, y: 2, z: 0 }, 0);
  assert.equal(inactivePose.active, false);
});

test('computeKillCamPose handles null killer, killer equal to victim, and NaN inputs without NaN', () => {
  const ledger = createDamageLedger();
  const stormRecap = buildDeathRecap(
    ledger,
    { source: 'storm', damage: 20 },
    { x: 12, y: 3, z: -8 },
    60,
  );
  const cam = createKillCamState();
  triggerKillCam(cam, stormRecap, 4.0);
  stepKillCam(cam, 1.0);

  const nullKillerPose = computeKillCamPose(cam, { x: 12, y: 3, z: -8 }, 0.6);
  assert.equal(nullKillerPose.active, true);
  assert.equal(nullKillerPose.trackingKiller, false);
  assert.ok(Number.isFinite(nullKillerPose.eye.x) && Number.isFinite(nullKillerPose.eye.y) && Number.isFinite(nullKillerPose.eye.z));
  assert.equal(nullKillerPose.target.x, 12);
  assert.equal(nullKillerPose.target.z, -8);

  const selfRecap = buildDeathRecap(
    ledger,
    {
      source: 'explosion',
      weapon: 'Frag Grenade',
      damage: 110,
      killerPos: { x: 12, y: 3, z: -8 },
    },
    { x: 12, y: 3, z: -8 },
    62,
  );
  triggerKillCam(cam, selfRecap, 3.0);
  stepKillCam(cam, 1.8);

  const samePosPose = computeKillCamPose(cam, { x: 12, y: 3, z: -8 }, Number.NaN);
  assert.equal(samePosPose.active, true);
  assert.equal(samePosPose.trackingKiller, false);
  assert.ok(Number.isFinite(samePosPose.eye.x) && Number.isFinite(samePosPose.eye.y) && Number.isFinite(samePosPose.eye.z));
  assert.ok(Math.hypot(samePosPose.eye.x - samePosPose.target.x, samePosPose.eye.z - samePosPose.target.z) > 3);
});

test('selects highest-damage primary weapon, matches killerId fallback, and expires burst overflow', () => {
  const ledger = createDamageLedger();

  recordIncomingDamage(ledger, sample({
    attackerId: 7,
    attackerKey: 'custom-bot-7',
    attackerName: 'HarborWolf',
    weapon: 'Assault Rifle',
    damage: 60,
    shieldDamage: 50,
    hpDamage: 10,
    time: 100,
  }));
  recordIncomingDamage(ledger, sample({
    attackerId: 7,
    attackerKey: 'custom-bot-7',
    attackerName: 'HarborWolf',
    weapon: 'SMG',
    damage: 25,
    shieldDamage: 0,
    hpDamage: 25,
    time: 101,
  }));

  const recap = buildDeathRecap(
    ledger,
    { killerId: 7, source: 'bot', killerPos: null },
    { x: 0, y: 0, z: 0 },
    102,
  );

  assert.equal(recap.killerKey, 'custom-bot-7');
  assert.equal(recap.attackers.length, 1);
  assert.equal(recap.attackers[0]?.primaryWeapon, 'Assault Rifle');
  assert.equal(recap.lethalWeapon, 'SMG');
  assert.equal(recap.totalDamageTaken, 85);

  const cam = createKillCamState();
  triggerKillCam(cam, { ...recap, killerPos: null }, 2.5);
  const acquired = stepKillCam(cam, 0.2, { x: 18, y: 3, z: -9 });
  assert.deepEqual(acquired.summary?.killerPos, { x: 18, y: 3, z: -9 });

  const burstLedger = createDamageLedger();
  for (let i = 0; i < 15; i++) {
    recordIncomingDamage(burstLedger, sample({
      attackerId: 9,
      attackerKey: 'burst-9',
      attackerName: 'CanyonRun',
      damage: 10,
      hpDamage: 10,
      time: 200 + i * 0.1,
    }));
  }
  recordIncomingDamage(burstLedger, sample({
    attackerId: 9,
    attackerKey: 'burst-9',
    attackerName: 'CanyonRun',
    damage: 35,
    hpDamage: 35,
    time: 207.5,
  }));
  pruneDamageLedger(burstLedger, 208.05);
  assert.equal(burstLedger.entries.length, 1);
  assert.equal(burstLedger.entries[0]?.hits, 15);
  assert.equal(burstLedger.entries[0]?.totalDamage, 175);
  pruneDamageLedger(burstLedger, 209.5);
  assert.equal(burstLedger.entries.length, 1);
  assert.equal(burstLedger.entries[0]?.totalDamage, 35);
  assert.equal(burstLedger.entries[0]?.hits, 1);
});
