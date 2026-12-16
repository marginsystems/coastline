import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CAD_DRIVETRAIN, computeCadDrivetrainStep } from './cad-drivetrain.ts';

test('CAD drivetrain gears spin faster at high RPM and scale by pulley and final drive ratios', () => {
  const idle = computeCadDrivetrainStep(0, 0, [0, 0, 0, 0], false, false, 0, 0, 0.1);
  const rev = computeCadDrivetrainStep(1, 20, [0.05, -0.04, 0.03, -0.02], true, false, 0, 0.1, 0.1);

  assert.ok(idle.crankDelta > 0);
  assert.ok(rev.crankDelta > idle.crankDelta * 4);
  assert.ok(Math.abs(rev.altDelta - rev.crankDelta * CAD_DRIVETRAIN.altPulleyRatio) < 1e-6);
  assert.ok(Math.abs(rev.fanDelta - rev.crankDelta * CAD_DRIVETRAIN.coolingFanRatio) < 1e-6);
  assert.ok(Math.abs(rev.driveshaftDelta - rev.rearAxleDelta * CAD_DRIVETRAIN.finalDriveRatio) < 1e-6);
  assert.ok(rev.exhaustGlow > idle.exhaustGlow);
  assert.ok(rev.suspTilt[0] < 0);
  assert.ok(rev.suspTilt[1] < 0);
  assert.ok(rev.suspTilt[2] < 0);
  assert.ok(rev.suspTilt[3] < 0);
});

test('CAD drivetrain clamps extreme suspension travel and sputters when wrecked', () => {
  const healthy = computeCadDrivetrainStep(0.8, 10, [1.5, -1.5, 0, 0], false, false, 0.2, 0.2, 0.05);
  const wrecked = computeCadDrivetrainStep(0.8, 0, [0, 0, 0, 0], false, true, 0.2, 0.2, 0.05);

  assert.equal(healthy.suspTilt[0], -CAD_DRIVETRAIN.suspMaxTiltRad);
  assert.equal(healthy.suspTilt[1], -CAD_DRIVETRAIN.suspMaxTiltRad);
  assert.ok(wrecked.crankDelta < healthy.crankDelta * 0.4);
  assert.ok(wrecked.exhaustGlow > 0.2);
});
