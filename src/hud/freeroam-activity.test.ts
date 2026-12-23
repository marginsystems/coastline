import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SUPPLY_DROP } from '../../sim/supply-drops.ts';
import {
  ACTIVITY_MARKERS,
  farDropDot,
  formatDriftZoneProgress,
  formatNearMissToast,
  formatSpeedTrapMissToast,
  formatSprintStartToast,
  shouldAnnounceNearMissFeat,
  sprintGateTone,
  supplyDropWaypoint,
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

test('a supply drop is tagged in the world only when it is close enough to walk to', () => {
  const drop = { stage: 'landed', x: 100, y: 2, z: 0 } as const;
  assert.deepEqual(supplyDropWaypoint(drop, 0, 0), { kind: 'drop', label: 'DROP CHEST', x: 100, y: 2, z: 0 });
  assert.equal(supplyDropWaypoint({ ...drop, stage: 'falling' }, 0, 0)?.label, 'DROP');
  assert.equal(supplyDropWaypoint(drop, 101 + ACTIVITY_MARKERS.tagWithinMetres, 0), null);
  assert.equal(supplyDropWaypoint(null, 0, 0), null);
});

test('the supply drop being tracked keeps a minimap dot past the range that lists nearby drops', () => {
  const reach = SUPPLY_DROP.landedMapRangeMetres;
  const drop = { stage: 'landed', x: reach + 1, y: 2, z: 0 } as const;
  assert.deepEqual(farDropDot(drop, 0, 0), { x: reach + 1, z: 0, kind: 'drop', flash: true });
  assert.equal(farDropDot(drop, 1, 0), null);
  assert.equal(farDropDot({ ...drop, stage: 'falling' }, 0, 0), null);
  assert.equal(farDropDot(null, 0, 0), null);
});
