import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPlayerState } from '../../sim/player.ts';
import type { RemoteActorView } from '../net-session.ts';
import { buildLobbyRecords, buildLobbyRows, formatLobbyFooter, LOBBY_BOARD } from './lobby-board.ts';

function makePeer(name: string, kills: number, x: number, z: number): RemoteActorView {
  return {
    id: 6000 + kills,
    owaId: `id-${name}`,
    name,
    player: createPlayerState(x, 0, z, 0),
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
    kills,
  };
}

test('buildLobbyRows sorts players by kills descending, flags Most Wanted rivals, and computes distances', () => {
  const self = { name: 'Me', kills: 2, streak: 2, bestStreak: 4, cash: 800, bounties: 1, driving: true, paint: 'silver' };
  const rows = buildLobbyRows(
    self,
    [makePeer('TopGun', LOBBY_BOARD.mostWantedKills + 1, 30, 40), makePeer('Rookie', 0, 10, 0)],
    0,
    0,
  );
  assert.equal(rows[0]?.name, 'TopGun');
  assert.equal(rows[0]?.mostWanted, true);
  assert.equal(rows[0]?.distanceMetres, 50);
  assert.equal(rows[1]?.name, 'Me');
  assert.equal(rows[1]?.isSelf, true);
  assert.equal(rows[2]?.name, 'Rookie');

  const crowd = Array.from({ length: LOBBY_BOARD.maxRows + 4 }, (_, i) => makePeer(`Rival${i}`, 10 + i, i * 10, 0));
  const capped = buildLobbyRows({ ...self, kills: 0 }, crowd, 0, 0);
  assert.equal(capped.length, LOBBY_BOARD.maxRows);
  assert.equal(capped.some((r) => r.isSelf), true, 'self row must always stay visible in large lobbies');

  const footer = formatLobbyFooter({
    ...self,
    bestSprintSeconds: 54.25,
    bestJumpMetres: 39,
    bestSpeedKmh: 214,
    bestDriftZoneScore: 4320,
    medalSummary: { bronze: 1, silver: 2, gold: 3, earned: 6, total: 12 },
  });
  assert.ok(footer.includes('SPRINT PB 54.3s'));
  assert.ok(footer.includes('JUMP 39m'));
  assert.ok(footer.includes('TRAP 214 KM/H'));
  const imperial = { ...self, bestSpeedKmh: 214, bestJumpMetres: 39, speedUnit: 'mph' } as const;
  assert.ok(formatLobbyFooter(imperial).includes('TRAP 133 MPH'));
  assert.ok(formatLobbyFooter(imperial).includes('JUMP 39m'));
  assert.equal(buildLobbyRecords(imperial).find((tile) => tile.label === 'SPEED TRAP')?.value, '133 MPH');
  assert.equal(buildLobbyRecords({ ...imperial, bestSpeedKmh: 0 }).find((tile) => tile.label === 'SPEED TRAP')?.value, '--');
  assert.ok(footer.includes('DZ 4,320'));
  assert.ok(footer.includes('MEDALS 6/12 (3G 2S 1B)'));

  const emptyRecs = buildLobbyRecords(self);
  assert.equal(emptyRecs.length, 4);
  assert.ok(emptyRecs.every((r) => !r.achieved && r.value === '--'));

  const filledRecs = buildLobbyRecords({ ...self, bestSprintSeconds: 54.25, bestJumpMetres: 39, bestSpeedKmh: 214, bestDriftZoneScore: 4320 });
  assert.deepEqual(
    filledRecs.map((r) => [r.label, r.value, r.achieved]),
    [
      ['SPRINT PB', '54.3s', true],
      ['BEST JUMP', '39m', true],
      ['SPEED TRAP', '214 KM/H', true],
      ['DRIFT ZONE', '4,320', true],
    ],
  );
});
