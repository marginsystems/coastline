import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TRANSMISSION_TUNE } from '../../sim/manual-drive.ts';
import {
  DRIVE_TELEMETRY,
  formatSlipChip,
  formatTelemetryStatus,
  formatTransmissionLabel,
  formatTyreSummary,
  tyreStateOf,
} from './drive-telemetry.ts';

test('tyreStateOf classifies healthy, low, and flat pressure bands cleanly', () => {
  assert.equal(tyreStateOf(1), 'ok');
  assert.equal(tyreStateOf(DRIVE_TELEMETRY.tyreWarnPressure + 0.01), 'ok');
  assert.equal(tyreStateOf(DRIVE_TELEMETRY.tyreWarnPressure), 'low');
  assert.equal(tyreStateOf(0.4), 'low');
  assert.equal(tyreStateOf(DRIVE_TELEMETRY.tyreFlatPressure + 0.01), 'low');
  assert.equal(tyreStateOf(DRIVE_TELEMETRY.tyreFlatPressure), 'flat');
  assert.equal(tyreStateOf(0), 'flat');
  assert.equal(tyreStateOf(-0.2), 'flat');
  assert.equal(tyreStateOf(Number.NaN), 'ok');
});

test('formatTransmissionLabel and formatSlipChip format badges and drift angle threshold', () => {
  assert.equal(formatTransmissionLabel('auto'), 'AT');
  assert.equal(formatTransmissionLabel('manual'), 'MT');

  assert.equal(formatSlipChip(0), '');
  assert.equal(formatSlipChip(4), '');
  assert.equal(formatSlipChip(Number.NaN), '');
  assert.equal(formatSlipChip(4.6), '5° SLIP');
  assert.equal(formatSlipChip(28.2), '28° SLIP');
  assert.equal(formatSlipChip(75), '75° SLIP');
});

test('formatTelemetryStatus prioritizes 2-step, launch ready, boost, rev-match, and manual shift cues', () => {
  const base = {
    mode: 'manual' as const,
    gear: 2,
    rpm: 0.6,
    reversing: false,
    revMatchBlip: false,
    launchStaging: false,
    launchCharge: 0,
    launchBoostActive: false,
  };

  assert.deepEqual(formatTelemetryStatus(base), { label: '', tone: 'idle' });

  assert.deepEqual(formatTelemetryStatus({ ...base, rpm: 0.9 }), { label: 'SHIFT', tone: 'shift' });
  assert.deepEqual(formatTelemetryStatus({ ...base, rpm: 0.9, gear: TRANSMISSION_TUNE.gearCount - 1 }), { label: '', tone: 'idle' });
  assert.deepEqual(formatTelemetryStatus({ ...base, rpm: 0.9, reversing: true }), { label: '', tone: 'idle' });
  assert.deepEqual(formatTelemetryStatus({ ...base, mode: 'auto', rpm: 0.92 }), { label: '', tone: 'idle' });

  assert.deepEqual(formatTelemetryStatus({ ...base, rpm: 0.92, revMatchBlip: true }), { label: 'REV-MATCH', tone: 'rev-match' });
  assert.deepEqual(formatTelemetryStatus({ ...base, launchBoostActive: true, revMatchBlip: true }), { label: 'LAUNCH', tone: 'launch' });
  assert.deepEqual(formatTelemetryStatus({ ...base, launchStaging: true, launchCharge: 0.15 }), { label: '2-STEP', tone: 'staging' });
  assert.deepEqual(formatTelemetryStatus({ ...base, launchStaging: true, launchCharge: 0.65 }), { label: 'LAUNCH READY', tone: 'launch' });
});

test('formatTyreSummary reports OK, LOW, and FLAT across all four wheels', () => {
  assert.deepEqual(
    formatTyreSummary({ fl: 1, fr: 1, rl: 1, rr: 1, anyFlat: false, slipDeg: 0 }),
    { label: 'OK', state: 'ok' },
  );
  assert.deepEqual(
    formatTyreSummary({ fl: 1, fr: 0.5, rl: 1, rr: 1, anyFlat: false, slipDeg: 12 }),
    { label: 'LOW', state: 'low' },
  );
  assert.deepEqual(
    formatTyreSummary({ fl: 1, fr: 0.5, rl: 0, rr: 1, anyFlat: true, slipDeg: 18 }),
    { label: 'FLAT', state: 'flat' },
  );
});
