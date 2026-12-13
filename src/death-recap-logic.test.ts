import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBotTacticalState } from '../sim/bot-tactics.ts';
import type { DeathRecapSummary } from '../sim/death-recap.ts';
import { createPlayerState } from '../sim/player.ts';
import type { RemoteActorView } from './net-session.ts';
import { formatEnrichedKillFeedLine, lookupLiveKillerPosition, resolveSimAttacker } from './death-recap-logic.ts';

function makeMockSim() {
  const botPlayer = createPlayerState(10, 0, 20);
  const humanPlayer = createPlayerState(0, 0, 0);
  return {
    bots: [
      {
        id: 2,
        name: 'Viper',
        player: botPlayer,
        tactics: { ...createBotTacticalState(2), archetype: 'marksman' as const },
      },
    ],
    humans: new Map([[1, { id: 1, player: humanPlayer }]]),
    police: {
      cops: [
        { id: 10, x: 4, z: 6, mode: 'chase' as const },
      ],
    },
    world: {
      groundAt: () => 0.2,
    },
  };
}

function makeRemote(owaId: string, name: string, x: number, y: number, z: number): RemoteActorView {
  return {
    id: 6001,
    owaId,
    name,
    player: createPlayerState(x, y, z),
    vehicleId: null,
    driving: false,
    speed: 0,
    paint: 'cobalt',
    weapon: 'ar',
    crouched: false,
    ads: false,
    reloading: false,
    reloadProgress: 0,
    ragdoll: false,
    hammerActive: false,
    steer: 0,
    kills: 2,
  };
}

test('resolveSimAttacker resolves bot archetype role and live coordinates', () => {
  const sim = makeMockSim();
  const resolved = resolveSimAttacker(sim as never, 2, 'Viper', 'Sniper Rifle', []);
  assert.equal(resolved.source, 'bot');
  assert.equal(resolved.attackerKey, 'bot:2');
  assert.equal(resolved.attackerRole, 'MARKSMAN');
  assert.deepEqual(resolved.livePos, { x: 10, y: 0, z: 20 });
});

test('resolveSimAttacker resolves PvP rival, police cruiser, and storm cleanly', () => {
  const sim = makeMockSim();
  const remote = makeRemote('owa-99', 'CoastAce', 30, 1.5, -12);
  const pvp = resolveSimAttacker(sim as never, 0, 'CoastAce', 'Assault Rifle', [remote]);
  assert.equal(pvp.source, 'player');
  assert.equal(pvp.attackerKey, 'pvp:owa-99');
  assert.equal(pvp.attackerRole, 'PVP RIVAL');
  assert.deepEqual(pvp.livePos, { x: 30, y: 1.5, z: -12 });

  const cop = resolveSimAttacker(sim as never, 0, 'Malibu Police', 'Cruiser', []);
  assert.equal(cop.source, 'police');
  assert.equal(cop.attackerRole, 'LAPD');
  assert.deepEqual(cop.livePos, { x: 4, y: 0.2, z: 6 });

  const storm = resolveSimAttacker(sim as never, 0, 'The Storm', 'Storm', []);
  assert.equal(storm.source, 'storm');
  assert.equal(storm.livePos, null);

  const officerRival = makeRemote('owa-officer', 'OfficerMalibu', 12, 0, -4);
  const pvpOfficer = resolveSimAttacker(sim as never, 0, 'OfficerMalibu', 'SMG', [officerRival]);
  assert.equal(pvpOfficer.source, 'player');
  assert.equal(pvpOfficer.attackerKey, 'pvp:owa-officer');
  assert.equal(pvpOfficer.attackerRole, 'PVP RIVAL');
  assert.deepEqual(pvpOfficer.livePos, { x: 12, y: 0, z: -4 });

  const wsRemote: RemoteActorView = { ...makeRemote('unused', 'DirectWsRival', 9, 1, 14), id: 5002, owaId: null };
  const resolvedWs = resolveSimAttacker(sim as never, 5002, 'DirectWsRival', 'Shotgun', [wsRemote]);
  assert.equal(resolvedWs.source, 'player');
  assert.equal(resolvedWs.attackerKey, 'remote:5002');
  assert.deepEqual(resolvedWs.livePos, { x: 9, y: 1, z: 14 });
});

test('lookupLiveKillerPosition follows moving bot and remote PvP player', () => {
  const sim = makeMockSim();
  const remote = makeRemote('owa-7', 'Rival7', 42, 0.5, 18);
  const botSummary: DeathRecapSummary = {
    killerKey: 'bot:2',
    killerName: 'Viper',
    killerSource: 'bot',
    lethalWeapon: 'Sniper Rifle',
    lethalHeadshot: true,
    lethalDistanceMetres: 48,
    totalDamageTaken: 150,
    totalHits: 2,
    totalHeadshots: 1,
    attackers: [],
    killerPos: { x: 0, y: 0, z: 0 },
    victimPos: { x: 0, y: 0, z: 0 },
    capturedAt: 10,
  };
  const firstBot = sim.bots[0];
  if (firstBot) {
    firstBot.player.x = 18;
    firstBot.player.z = 26;
  }
  assert.deepEqual(lookupLiveKillerPosition(sim as never, botSummary, [remote]), { x: 18, y: 0, z: 26 });

  const pvpSummary: DeathRecapSummary = { ...botSummary, killerKey: 'pvp:owa-7', killerName: 'Rival7', killerSource: 'player' };
  assert.deepEqual(lookupLiveKillerPosition(sim as never, pvpSummary, [remote]), { x: 42, y: 0.5, z: 18 });
});

test('formatEnrichedKillFeedLine combines role, weapon, headshot, and distance', () => {
  const line = formatEnrichedKillFeedLine('Viper', 'Driver', 'Sniper Rifle', true, 64, 'SNIPER');
  assert.equal(line, 'Viper eliminated Driver (SNIPER · SNIPER RIFLE · HEADSHOT · 64m)');
});
