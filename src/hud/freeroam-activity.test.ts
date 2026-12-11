import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  formatDriftZoneProgress,
  formatNearMissToast,
  formatSpeedTrapMissToast,
  formatSprintStartToast,
  shouldAnnounceNearMissFeat,
  sprintGateTone,
} from './freeroam-activity.ts';

test('formatDriftZoneProgress shows next star target across all star tiers', () => {
  const zone = { target1: 1200, target2: 2400, target3: 4000 };
  assert.equal(formatDriftZoneProgress(zone, 0), '0 / 1,200 PTS (★)');
  assert.equal(formatDriftZoneProgress(zone, 850.4), '850 / 1,200 PTS (★)');
  assert.equal(formatDriftZoneProgress(zone, 1850), '1,850 / 2,400 PTS (★ → ★★)');
  assert.equal(formatDriftZoneProgress(zone, 3100), '3,100 / 4,000 PTS (★★ → ★★★)');
  assert.equal(formatDriftZoneProgress(zone, 4650), '4,650 PTS · ★★★');
});

test('formatSprintStartToast and sprintGateTone reflect par time and PB split pace', () => {
  assert.equal(
    formatSprintStartToast('Malibu Downtown Circuit', 9, 65),
    'Malibu Downtown Circuit  ·  9 Gates  ·  Par 65s',
  );
  assert.equal(sprintGateTone(-0.4), 'best');
  assert.equal(sprintGateTone(0), 'good');
  assert.equal(sprintGateTone(1.2), 'good');
  assert.equal(sprintGateTone(null), 'good');
  assert.equal(formatNearMissToast(5, 154, 150), 'NEAR MISS ×5  ·  154 km/h  ·  +$150');
  assert.equal(
    formatSpeedTrapMissToast('Main Street Strip', 106, 115),
    'SPEED TRAP  ·  Main Street Strip  ·  106 / 115 km/h needed for ★',
  );
  assert.equal(shouldAnnounceNearMissFeat(3, 4), false);
  assert.equal(shouldAnnounceNearMissFeat(4, 5), true);
  assert.equal(shouldAnnounceNearMissFeat(5, 5), false);
});
