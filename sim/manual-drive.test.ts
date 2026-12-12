import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CAR, type CarState } from './car.ts';
import { createChassis, stepChassis, wheelAt } from './chassis.ts';
import { M } from './dmath.ts';
import { createCoastlineSim } from './game.ts';
import { BTN, type InputFrame } from './input.ts';
import {
  createManualDriveState,
  manualRpmFor,
  requestDownshift,
  requestUpshift,
  resetManualTransient,
  sampleVehicleTelemetry,
  stepManualDrive,
  toggleTransmissionMode,
  TRANSMISSION_TUNE,
} from './manual-drive.ts';

function approx(actual: number, expected: number, eps = 1e-4): void {
  assert.ok(Math.abs(actual - expected) <= eps, `expected ${actual} within ${eps} of ${expected}`);
}

test('toggleTransmissionMode flips AT and MT while syncing gear and clearing timers', () => {
  const state = createManualDriveState();
  assert.equal(state.mode, 'auto');
  assert.equal(state.gear, 0);

  state.shiftCooldown = 0.1;
  state.revMatchTimer = 0.2;
  state.lastShiftQuality = 'perfect';

  assert.equal(toggleTransmissionMode(state, 3), 'manual');
  assert.equal(state.mode, 'manual');
  assert.equal(state.gear, 3);
  assert.equal(state.shiftCooldown, 0);
  assert.equal(state.revMatchTimer, 0);
  assert.equal(state.lastShiftQuality, 'none');

  assert.equal(toggleTransmissionMode(state, 99), 'auto');
  assert.equal(state.mode, 'auto');
  assert.equal(state.gear, CAR.gearTopSpeeds.length - 1);

  assert.equal(toggleTransmissionMode(state, -4), 'manual');
  assert.equal(state.gear, 0);
});

test('requestUpshift enforces manual mode, cooldown, gear ceiling, and perfect shift window', () => {
  const state = createManualDriveState('auto');
  assert.deepEqual(requestUpshift(state, 0.9), { shifted: false, perfect: false });

  toggleTransmissionMode(state, 0);
  const perfectShift = requestUpshift(state, 0.9);
  assert.deepEqual(perfectShift, { shifted: true, perfect: true });
  assert.equal(state.gear, 1);
  assert.equal(state.lastShiftQuality, 'perfect');
  assert.ok(state.shiftCooldown > 0);

  const blockedCooldown = requestUpshift(state, 0.9);
  assert.deepEqual(blockedCooldown, { shifted: false, perfect: false });
  assert.equal(state.gear, 1);

  stepManualDrive(state, {
    speed: 18,
    forwardSpeed: 18,
    throttle: 1,
    brake: 0,
    handbrake: false,
    airborne: false,
    dt: TRANSMISSION_TUNE.shiftCooldownSeconds + 0.02,
  });

  const earlyShift = requestUpshift(state, 0.52);
  assert.deepEqual(earlyShift, { shifted: true, perfect: false });
  assert.equal(state.gear, 2);
  assert.equal(state.lastShiftQuality, 'none');

  state.gear = TRANSMISSION_TUNE.gearCount - 1;
  state.shiftCooldown = 0;
  assert.deepEqual(requestUpshift(state, 0.92), { shifted: false, perfect: false });
  assert.equal(state.gear, TRANSMISSION_TUNE.gearCount - 1);
});

test('requestDownshift guards against money-shift overrev and triggers rev-match blip', () => {
  const state = createManualDriveState('manual');
  assert.deepEqual(requestDownshift(state, 5), { shifted: false, overrevBlocked: false });

  state.gear = 2;
  const blocked = requestDownshift(state, 28);
  assert.deepEqual(blocked, { shifted: false, overrevBlocked: true });
  assert.equal(state.gear, 2);
  assert.equal(state.revMatchTimer, 0);

  const ok = requestDownshift(state, 16);
  assert.deepEqual(ok, { shifted: true, overrevBlocked: false });
  assert.equal(state.gear, 1);
  assert.equal(state.lastShiftQuality, 'rev-match');
  approx(state.revMatchTimer, TRANSMISSION_TUNE.revMatchDuration);

  const baseRpm = manualRpmFor(16, 1);
  const blipStep = stepManualDrive(state, {
    speed: 16,
    forwardSpeed: 16,
    throttle: 0.2,
    brake: 0.4,
    handbrake: false,
    airborne: false,
    dt: 0.04,
  });
  assert.equal(blipStep.overrideGear, 1);
  assert.equal(blipStep.revMatchBlip, true);
  assert.ok(blipStep.overrideRpm !== null && blipStep.overrideRpm > baseRpm + 0.05);

  const afterBlip = stepManualDrive(state, {
    speed: 16,
    forwardSpeed: 16,
    throttle: 0.2,
    brake: 0,
    handbrake: false,
    airborne: false,
    dt: TRANSMISSION_TUNE.revMatchDuration,
  });
  assert.equal(afterBlip.revMatchBlip, false);
  assert.ok(afterBlip.overrideRpm !== null);
  approx(afterBlip.overrideRpm, baseRpm);
});

test('stepManualDrive computes manual gear RPM, rev limiter cut, lugging, and auto pass-through', () => {
  const autoState = createManualDriveState('auto');
  const autoStep = stepManualDrive(autoState, {
    speed: 25,
    forwardSpeed: 25,
    throttle: 1,
    brake: 0,
    handbrake: false,
    airborne: false,
    dt: 1 / 60,
  });
  assert.equal(autoStep.overrideGear, null);
  assert.equal(autoStep.overrideRpm, null);
  assert.equal(autoStep.accelScale, 1);

  const manualState = createManualDriveState('manual');
  manualState.gear = 0;
  const overrevStep = stepManualDrive(manualState, {
    speed: 14,
    forwardSpeed: 14,
    throttle: 1,
    brake: 0,
    handbrake: false,
    airborne: false,
    dt: 1 / 60,
  });
  assert.equal(overrevStep.overrideGear, 0);
  assert.equal(overrevStep.overrideRpm, TRANSMISSION_TUNE.overrevLimiterRpm);
  assert.equal(overrevStep.accelScale, TRANSMISSION_TUNE.overrevAccelScale);

  manualState.gear = 4;
  const lugStep = stepManualDrive(manualState, {
    speed: 8,
    forwardSpeed: 8,
    throttle: 1,
    brake: 0,
    handbrake: false,
    airborne: false,
    dt: 1 / 60,
  });
  assert.equal(lugStep.overrideGear, 4);
  assert.ok(lugStep.accelScale < 1 && lugStep.accelScale >= TRANSMISSION_TUNE.lugAccelMin);
});

test('launch control stages at standstill with brake and throttle, then bursts on brake release', () => {
  const state = createManualDriveState('manual');
  let step = stepManualDrive(state, {
    speed: 0.4,
    forwardSpeed: 0.4,
    throttle: 1,
    brake: 1,
    handbrake: false,
    airborne: false,
    dt: 0.1,
  });
  assert.equal(step.launchStaging, true);
  assert.equal(step.launchFired, false);
  assert.equal(state.launchArmed, true);
  assert.equal(step.accelScale, TRANSMISSION_TUNE.launchStagingAccelScale);
  assert.ok(step.overrideRpm !== null && step.overrideRpm >= TRANSMISSION_TUNE.launchWindowMin && step.overrideRpm <= TRANSMISSION_TUNE.launchWindowMax);

  for (let i = 0; i < 6; i++) {
    step = stepManualDrive(state, {
      speed: 0.2,
      forwardSpeed: 0.2,
      throttle: 1,
      brake: 1,
      handbrake: false,
      airborne: false,
      dt: 0.1,
    });
  }
  assert.equal(step.launchStaging, true);
  assert.ok(step.launchCharge >= TRANSMISSION_TUNE.launchReadyCharge);
  assert.ok(step.overrideRpm !== null);
  approx(step.overrideRpm, TRANSMISSION_TUNE.launchStagingRpm);

  const launchStep = stepManualDrive(state, {
    speed: 0.2,
    forwardSpeed: 0.2,
    throttle: 1,
    brake: 0,
    handbrake: false,
    airborne: false,
    dt: 1 / 60,
  });
  assert.equal(launchStep.launchStaging, false);
  assert.equal(launchStep.launchFired, true);
  assert.equal(state.lastShiftQuality, 'launch');
  approx(state.launchBoostTimer, TRANSMISSION_TUNE.launchBoostDuration);
  approx(launchStep.accelScale, TRANSMISSION_TUNE.launchAccelBonus);

  const midBoost = stepManualDrive(state, {
    speed: 6,
    forwardSpeed: 6,
    throttle: 1,
    brake: 0,
    handbrake: false,
    airborne: false,
    dt: 0.5,
  });
  assert.equal(midBoost.launchFired, false);
  approx(midBoost.accelScale, TRANSMISSION_TUNE.launchAccelBonus);

  const afterBoost = stepManualDrive(state, {
    speed: 10,
    forwardSpeed: 10,
    throttle: 1,
    brake: 0,
    handbrake: false,
    airborne: false,
    dt: 0.8,
  });
  assert.equal(state.launchBoostTimer, 0);
  approx(afterBoost.accelScale, 1);
});

test('launch control never stages while rolling fast, airborne, or when aborted off throttle', () => {
  const state = createManualDriveState('auto');
  const moving = stepManualDrive(state, {
    speed: TRANSMISSION_TUNE.launchMaxSpeed + 0.5,
    forwardSpeed: TRANSMISSION_TUNE.launchMaxSpeed + 0.5,
    throttle: 1,
    brake: 1,
    handbrake: false,
    airborne: false,
    dt: 0.2,
  });
  assert.equal(moving.launchStaging, false);
  assert.equal(state.launchArmed, false);

  const airborne = stepManualDrive(state, {
    speed: 0,
    forwardSpeed: 0,
    throttle: 1,
    brake: 1,
    handbrake: false,
    airborne: true,
    dt: 0.2,
  });
  assert.equal(airborne.launchStaging, false);

  stepManualDrive(state, {
    speed: 0,
    forwardSpeed: 0,
    throttle: 1,
    brake: 0,
    handbrake: true,
    airborne: false,
    dt: 0.5,
  });
  assert.equal(state.launchArmed, true);

  const aborted = stepManualDrive(state, {
    speed: 0,
    forwardSpeed: 0,
    throttle: 0,
    brake: 0,
    handbrake: false,
    airborne: false,
    dt: 0.1,
  });
  assert.equal(aborted.launchFired, false);
  assert.equal(state.launchBoostTimer, 0);
  assert.equal(aborted.accelScale, 1);
});

test('sampleVehicleTelemetry maps 4-wheel chassis pressures, punctured flats, and slip degrees', () => {
  const bare = sampleVehicleTelemetry({ slip: 0, speed: 0, structure: undefined });
  assert.deepEqual(bare, { fl: 1, fr: 1, rl: 1, rr: 1, anyFlat: false, slipDeg: 0 });

  const chassis = createChassis('coupe');
  const fl = wheelAt(chassis, 1, 1);
  const fr = wheelAt(chassis, -1, 1);
  const rl = wheelAt(chassis, 1, -1);
  const rr = wheelAt(chassis, -1, -1);
  assert.ok(fl && fr && rl && rr);

  fr.pressure = 0.5;
  rl.punctured = true;

  const dummyCar: CarState = {
    x: 0, z: 0, yaw: 0, vx: 0, vz: 10, yawRate: 0, steer: 0, wheelAngle: 0, kick: 0, powerOverHold: 0,
    grip: 12, drifting: false, slip: -M.PI / 6, speed: 15, forwardSpeed: 15,
    boost: 0.5, boosting: false, boostCooldown: 0, boostRechargeTime: 0, gear: 1, rpm: 0.5, wheelSpin: 0,
    trackIndex: 0, lateral: 0, progress: 0, distance: 0, onRoad: true, wallContact: false, wallNx: 0, wallNz: 0,
    impact: 0, structure: chassis, impactNx: 0, impactNz: 0, damage: 0, longAccel: 0, latAccel: 0,
  };

  stepChassis(chassis, 15, 0.5, dummyCar, 0, true);
  const midSample = sampleVehicleTelemetry(dummyCar);
  approx(midSample.fl, 1);
  approx(midSample.fr, 0.5);
  assert.ok(midSample.rl > TRANSMISSION_TUNE.tyreFlatPressure && midSample.rl < TRANSMISSION_TUNE.tyreWarnPressure);
  approx(midSample.rr, 1);
  assert.equal(midSample.anyFlat, false);
  approx(midSample.slipDeg, 30, 0.05);

  stepChassis(chassis, 15, 1.0, dummyCar, 0, true);
  const flatSample = sampleVehicleTelemetry(dummyCar);
  assert.equal(flatSample.rl, 0);
  assert.equal(flatSample.anyFlat, true);

  const extremeSlip = sampleVehicleTelemetry({ slip: 2.2, speed: 24, structure: chassis });
  assert.equal(extremeSlip.slipDeg, TRANSMISSION_TUNE.slipMaxDeg);

  const stoppedSlip = sampleVehicleTelemetry({ slip: 0.6, speed: 0.4, structure: chassis });
  assert.equal(stoppedSlip.slipDeg, 0);
});

test('sim integration wires toggle-transmission, manual shift commands, overrev guard, and 2-step launch control', () => {
  const sim = createCoastlineSim({ seed: 19, startInCar: true });
  const human = sim.primaryHuman();
  const veh = sim.vehicles[0];
  assert.ok(veh);

  const stepWith = (frame: InputFrame) => sim.step(new Map([[1, frame]]));

  const modeEvts = stepWith({ b: 0, yaw: 0, pitch: 0, cmd: { kind: 'toggle-transmission' } });
  assert.equal(human.manualDrive.mode, 'manual');
  assert.ok(modeEvts.some((e) => e.kind === 'manual-shift' && e.action === 'mode' && e.mode === 'manual'));

  veh.car.rpm = 0.9;
  const upEvts = stepWith({ b: BTN.FWD, yaw: 0, pitch: 0, cmd: { kind: 'shift-up' } });
  assert.equal(human.manualDrive.gear, 1);
  assert.ok(upEvts.some((e) => e.kind === 'manual-shift' && e.action === 'perfect' && e.gear === 1));

  veh.car.vx = M.sin(veh.car.yaw) * 32;
  veh.car.vz = M.cos(veh.car.yaw) * 32;
  veh.car.speed = 32;
  veh.car.forwardSpeed = 32;
  human.manualDrive.shiftCooldown = 0;
  const blockedEvts = stepWith({ b: BTN.FWD, yaw: 0, pitch: 0, cmd: { kind: 'shift-down' } });
  assert.equal(human.manualDrive.gear, 1);
  assert.ok(blockedEvts.some((e) => e.kind === 'manual-shift' && e.action === 'blocked'));

  veh.car.vx = 0;
  veh.car.vz = 0;
  veh.car.speed = 0;
  veh.car.forwardSpeed = 0;
  resetManualTransient(human.manualDrive, 0);
  for (let i = 0; i < 40; i++) {
    stepWith({ b: BTN.FWD | BTN.BACK, yaw: 0, pitch: 0 });
  }
  assert.equal(human.manualDrive.launchArmed, true);
  assert.ok(human.manualDrive.launchCharge >= TRANSMISSION_TUNE.launchReadyCharge);
  assert.ok(veh.car.forwardSpeed >= -0.05, `staging should hold stationary without reversing, got ${veh.car.forwardSpeed}`);
  assert.ok(veh.car.rpm >= TRANSMISSION_TUNE.launchWindowMin);

  const launchEvts = stepWith({ b: BTN.FWD, yaw: 0, pitch: 0 });
  assert.ok(launchEvts.some((e) => e.kind === 'launch-control' && e.actorId === 1));
  assert.ok(human.manualDrive.launchBoostTimer > 0);

  stepWith({ b: BTN.INTERACT_P, yaw: 0, pitch: 0 });
  assert.equal(human.manualDrive.launchBoostTimer, 0);
  assert.equal(human.manualDrive.mode, 'manual', 'exiting vehicle clears transient boost while preserving MT preference');
});
