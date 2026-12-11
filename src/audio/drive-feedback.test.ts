import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDriveFeedbackTracker, DRIFT_MILESTONES, type DriveFeedbackSnapshot } from './drive-feedback.ts';

function snap(over: Partial<DriveFeedbackSnapshot> = {}): DriveFeedbackSnapshot {
  return {
    driving: true,
    alive: true,
    inGarage: false,
    boost: 1,
    boosting: false,
    boostCooldown: 0,
    driftActive: false,
    driftPoints: 0,
    ...over,
  };
}

test('drive feedback tracker fires nitro-ready once after cooldown/refill and suppresses boot or re-entry cues', () => {
  let nitroCues = 0;
  const milestones: number[] = [];
  const tracker = createDriveFeedbackTracker({
    onNitroReady: () => { nitroCues += 1; },
    onDriftMilestone: (m) => { milestones.push(m.tier); },
  });

  tracker.update(snap({ boost: 0.5, boostCooldown: 0 }));
  tracker.update(snap({ boost: 0.8, boostCooldown: 0 }));
  assert.equal(nitroCues, 0, 'starting ready must not chime');

  tracker.update(snap({ boost: 0.4, boosting: true, boostCooldown: 0 }));
  tracker.update(snap({ boost: 0.0, boosting: false, boostCooldown: 1.5 }));
  tracker.update(snap({ boost: 0.12, boosting: false, boostCooldown: 0 }));
  assert.equal(nitroCues, 0, 'below boostMinToFire must not chime yet');
  tracker.update(snap({ boost: 0.26, boosting: false, boostCooldown: 0 }));
  assert.equal(nitroCues, 1, 'crossing back to ready chimes once');
  tracker.update(snap({ boost: 0.5, boosting: false, boostCooldown: 0 }));
  assert.equal(nitroCues, 1, 'staying ready does not repeat chime');

  tracker.update(snap({ boost: 0.0, boosting: false, boostCooldown: 1.0 }));
  tracker.update(snap({ driving: false, boost: 1.0, boostCooldown: 0 }));
  tracker.update(snap({ driving: true, boost: 1.0, boostCooldown: 0 }));
  tracker.update(snap({ driving: true, boost: 1.0, boostCooldown: 0 }));
  assert.equal(nitroCues, 1, 're-entering coupe with full nitro does not fire stale cue');

  tracker.update(snap({ driftActive: true, driftPoints: 1200 }));
  assert.deepEqual(milestones, []);
  tracker.update(snap({ driftActive: true, driftPoints: DRIFT_MILESTONES[0]?.points ?? 1500 }));
  tracker.update(snap({ driftActive: true, driftPoints: 2200 }));
  tracker.update(snap({ driftActive: true, driftPoints: DRIFT_MILESTONES[1]?.points ?? 4000 }));
  tracker.update(snap({ driftActive: true, driftPoints: DRIFT_MILESTONES[2]?.points ?? 8500 }));
  assert.deepEqual(milestones, [1, 2, 3]);

  tracker.update(snap({ driftActive: false, driftPoints: 0 }));
  tracker.update(snap({ driftActive: true, driftPoints: 1600 }));
  assert.deepEqual(milestones, [1, 2, 3, 1], 'new drift chain resets milestones cleanly');
});

test('drive feedback tracker fires chassis-critical once below 25% with repair hysteresis and zero-hp guard', () => {
  let warnings = 0;
  const tracker = createDriveFeedbackTracker({
    onNitroReady: () => {},
    onDriftMilestone: () => {},
    onChassisCritical: () => { warnings += 1; },
  });

  tracker.update(snap({ chassisHealth: 1 }));
  tracker.update(snap({ chassisHealth: 0.4 }));
  assert.equal(warnings, 0);
  tracker.update(snap({ chassisHealth: 0.24 }));
  assert.equal(warnings, 1, 'crossing into critical range fires warning once');
  tracker.update(snap({ chassisHealth: 0.12 }));
  assert.equal(warnings, 1, 'remaining critical does not spam warning');
  tracker.update(snap({ chassisHealth: 0.3 }));
  tracker.update(snap({ chassisHealth: 0.2 }));
  assert.equal(warnings, 1, 'hysteresis prevents re-trigger below recovery share');
  tracker.update(snap({ chassisHealth: 1.0 }));
  tracker.update(snap({ chassisHealth: 0.2 }));
  assert.equal(warnings, 2, 're-arms cleanly after garage repair');

  tracker.update(snap({ chassisHealth: 1.0 }));
  tracker.update(snap({ chassisHealth: 0 }));
  assert.equal(warnings, 2, 'instant destruction at 0 health does not fire warning');

  tracker.update(snap({ driving: false, chassisHealth: 0.15 }));
  tracker.update(snap({ driving: true, chassisHealth: 0.15 }));
  tracker.update(snap({ driving: true, chassisHealth: 0.15 }));
  assert.equal(warnings, 2, 'entering an already critical coupe does not spam warning');
});
