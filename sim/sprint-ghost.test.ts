import assert from 'node:assert/strict';
import { test } from 'node:test';
import { wrapAngle } from './math.ts';
import {
  buildSprintFinishSummary,
  computeGateSplitDelta,
  createGhostRecorder,
  finalizeGhostRecording,
  formatSplitDelta,
  formatSprintClock,
  parseSprintGhosts,
  recordGhostSample,
  sampleGhostPose,
  serializeSprintGhosts,
  SPRINT_GHOST,
  type SprintGhostRecording,
} from './sprint-ghost.ts';

test('ghost recorder enforces sample cadence, ignores invalid inputs, and respects maxSamples cap', () => {
  const recorder = createGhostRecorder('downtown-circuit');
  assert.equal(recorder.samples.length, 0);

  recordGhostSample(recorder, -0.5, 0, 0, 0, 0);
  recordGhostSample(recorder, Number.NaN, 0, 0, 0, 0);
  recordGhostSample(recorder, 0, Number.POSITIVE_INFINITY, 0, 0, 0);
  assert.equal(recorder.samples.length, 0, 'invalid or negative timestamps must be ignored');

  recordGhostSample(recorder, 0, 10, 2, 120, 0.25);
  assert.equal(recorder.samples.length, 1, 'first valid sample is captured immediately');

  recordGhostSample(recorder, 0.04, 11, 2, 118, 0.25);
  recordGhostSample(recorder, 0.09, 12, 2, 116, 0.25);
  assert.equal(recorder.samples.length, 1, 'samples inside sampleIntervalSeconds are throttled');

  for (let step = 1; step <= 10; step++) {
    recordGhostSample(recorder, step * SPRINT_GHOST.sampleIntervalSeconds, 10 + step, 2, 120 - step * 2, 0.25);
  }
  assert.equal(recorder.samples.length, 11, 'exact 0.1s multiples including 0.3 and 0.6 are all captured');

  recordGhostSample(recorder, 0.5, 99, 2, 99, 0);
  assert.equal(recorder.samples.length, 11, 'non-monotonic timestamps are rejected');

  const capped = createGhostRecorder('latigo-canyon-touge');
  for (let i = 0; i < SPRINT_GHOST.maxSamples + 250; i++) {
    recordGhostSample(capped, i * SPRINT_GHOST.sampleIntervalSeconds, i * 0.5, 1, i, 0);
  }
  assert.equal(capped.samples.length, SPRINT_GHOST.maxSamples);

  const finalized = finalizeGhostRecording(capped, SPRINT_GHOST.maxReasonableSeconds);
  assert.ok(finalized);
  assert.equal(finalized.samples.length, SPRINT_GHOST.maxSamples);
});

test('finalizeGhostRecording validates duration bounds, minimum samples, and isolates returned samples', () => {
  const shortRec = createGhostRecorder('downtown-circuit');
  recordGhostSample(shortRec, 0, 0, 0, 0, 0);
  assert.equal(finalizeGhostRecording(shortRec, 30), null, 'single sample cannot produce a ghost recording');

  recordGhostSample(shortRec, 1, 5, 0, 10, 0.5);
  assert.equal(
    finalizeGhostRecording(shortRec, SPRINT_GHOST.minReasonableSeconds - 0.1),
    null,
    'runs faster than minReasonableSeconds are rejected',
  );
  assert.equal(
    finalizeGhostRecording(shortRec, SPRINT_GHOST.maxReasonableSeconds + 0.1),
    null,
    'runs slower than maxReasonableSeconds are rejected',
  );
  assert.equal(finalizeGhostRecording(shortRec, Number.NaN), null);

  const emptyCourse = createGhostRecorder('');
  recordGhostSample(emptyCourse, 0, 0, 0, 0, 0);
  recordGhostSample(emptyCourse, 1, 1, 0, 1, 0);
  assert.equal(finalizeGhostRecording(emptyCourse, 25), null);

  const good = finalizeGhostRecording(shortRec, 25);
  assert.ok(good);
  assert.equal(good.courseId, 'downtown-circuit');
  assert.equal(good.totalSeconds, 25);
  assert.equal(good.samples.length, 2);

  recordGhostSample(shortRec, 2, 15, 0, 20, 1.0);
  assert.equal(good.samples.length, 2, 'mutating recorder after finalize must not alter recording');
});

test('sampleGhostPose binary-searches accurately, clamps ends, rejects out-of-range, and wraps yaw across PI', () => {
  assert.equal(sampleGhostPose(null, 5), null);
  assert.equal(sampleGhostPose(undefined, 5), null);

  const recorder = createGhostRecorder('coast-harbor-run');
  for (let i = 0; i <= 200; i++) {
    const t = i * 0.1;
    recordGhostSample(recorder, t, t * 10, 1 + t * 0.2, -t * 5, 0.1 * Math.sin(t));
  }
  const recording = finalizeGhostRecording(recorder, 20.5);
  assert.ok(recording);

  assert.equal(sampleGhostPose(recording, -0.01), null);
  assert.equal(sampleGhostPose(recording, 20.51), null);
  assert.equal(sampleGhostPose(recording, Number.NaN), null);

  const mid = sampleGhostPose(recording, 12.35);
  assert.ok(mid);
  assert.ok(Math.abs(mid.x - 123.5) < 1e-6);
  assert.ok(Math.abs(mid.y - (1 + 12.35 * 0.2)) < 1e-6);
  assert.ok(Math.abs(mid.z - -61.75) < 1e-6);

  const tailHold = sampleGhostPose(recording, 20.4);
  assert.ok(tailHold);
  assert.ok(Math.abs(tailHold.x - 200) < 1e-6);

  const wrapForward: SprintGhostRecording = {
    courseId: 'downtown-circuit',
    totalSeconds: 20,
    samples: [
      { t: 0, x: 0, y: 0, z: 0, yaw: 3.0 },
      { t: 2, x: 20, y: 4, z: -10, yaw: -3.0 },
    ],
  };

  const q1 = sampleGhostPose(wrapForward, 0.5);
  const q2 = sampleGhostPose(wrapForward, 1.0);
  const q3 = sampleGhostPose(wrapForward, 1.5);
  assert.ok(q1 && q2 && q3);

  const expectedSpan = wrapAngle(-3.0 - 3.0);
  assert.ok(expectedSpan > 0 && expectedSpan < 0.3, 'shortest arc from +3.0 to -3.0 crosses +PI');
  assert.ok(Math.abs(wrapAngle(q1.yaw - wrapAngle(3.0 + expectedSpan * 0.25))) < 1e-6);
  assert.ok(Math.abs(Math.abs(q2.yaw) - Math.PI) < 1e-6, 'midpoint between +3.0 and -3.0 sits at PI');
  assert.ok(Math.abs(wrapAngle(q3.yaw - wrapAngle(3.0 + expectedSpan * 0.75))) < 1e-6);
  assert.ok(q1.yaw > 3.0, 'first quarter advances past +3.0 toward +PI');
  assert.ok(q3.yaw < -3.0, 'third quarter emerges past -PI toward -3.0');
  assert.ok(Math.abs(q2.x - 10) < 1e-6 && Math.abs(q2.y - 2) < 1e-6 && Math.abs(q2.z - -5) < 1e-6);

  const wrapReverse: SprintGhostRecording = {
    courseId: 'downtown-circuit',
    totalSeconds: 20,
    samples: [
      { t: 0, x: 0, y: 0, z: 0, yaw: -3.0 },
      { t: 2, x: 0, y: 0, z: 20, yaw: 3.0 },
    ],
  };
  const revMid = sampleGhostPose(wrapReverse, 1.0);
  const revQ1 = sampleGhostPose(wrapReverse, 0.5);
  assert.ok(revMid && revQ1);
  assert.ok(Math.abs(Math.abs(revMid.yaw) - Math.PI) < 1e-6);
  assert.ok(revQ1.yaw < -3.0, 'reverse wrap moves toward -PI rather than across 0');
});

test('computeGateSplitDelta compares against PB when available and proportional par otherwise, and formats deltas', () => {
  const bestSplits = [8.2, 16.5, 25.0, 34.4];

  const aheadPb = computeGateSplitDelta(15.66, 1, 4, bestSplits, 40);
  assert.equal(aheadPb.reference, 'pb');
  assert.equal(aheadPb.ahead, true);
  assert.ok(Math.abs(aheadPb.deltaSeconds - -0.84) < 1e-6);
  assert.equal(formatSplitDelta(aheadPb.deltaSeconds), '-0.84s');

  const behindPb = computeGateSplitDelta(26.25, 2, 4, bestSplits, 40);
  assert.equal(behindPb.reference, 'pb');
  assert.equal(behindPb.ahead, false);
  assert.ok(Math.abs(behindPb.deltaSeconds - 1.25) < 1e-6);
  assert.equal(formatSplitDelta(behindPb.deltaSeconds), '+1.25s');

  const parAhead = computeGateSplitDelta(18.5, 1, 4, undefined, 40);
  assert.equal(parAhead.reference, 'par');
  assert.equal(parAhead.ahead, true);
  assert.ok(Math.abs(parAhead.deltaSeconds - -1.5) < 1e-6);
  assert.equal(formatSplitDelta(parAhead.deltaSeconds), '-1.50s');

  const parBehind = computeGateSplitDelta(31.2, 2, 4, [8.2], 40);
  assert.equal(parBehind.reference, 'par');
  assert.equal(parBehind.ahead, false);
  assert.ok(Math.abs(parBehind.deltaSeconds - 1.2) < 1e-6);
  assert.equal(formatSplitDelta(parBehind.deltaSeconds), '+1.20s');

  assert.equal(formatSplitDelta(0), '+0.00s');
  assert.equal(formatSplitDelta(-0.001), '+0.00s');
  assert.equal(formatSplitDelta(Number.NaN), '+0.00s');
  assert.equal(formatSprintClock(65.42), '1:05.42');
  assert.equal(formatSprintClock(9.05), '0:09.05');

  const summary = buildSprintFinishSummary(
    'Malibu Downtown Circuit',
    58.4,
    65,
    61.2,
    true,
    true,
    850,
    [14.2, 29.1, 58.4],
    [15.0, 28.8, 61.2],
  );
  assert.equal(summary.splits.length, 3);
  assert.ok(summary.splits[0] && Math.abs((summary.splits[0].delta ?? 0) - -0.8) < 1e-6);
  assert.ok(summary.splits[1] && Math.abs((summary.splits[1].delta ?? 0) - 0.3) < 1e-6);
  assert.ok(summary.splits[2] && Math.abs((summary.splits[2].delta ?? 0) - -2.8) < 1e-6);

  const firstRunSummary = buildSprintFinishSummary(
    'Latigo Canyon Touge',
    92.0,
    95,
    null,
    true,
    true,
    850,
    [30.5, 61.0, 92.0],
    undefined,
  );
  assert.equal(firstRunSummary.splits[0]?.delta, null);
});

test('serializeSprintGhosts and parseSprintGhosts roundtrip with quantized accuracy and reject malformed payloads', () => {
  const recA = createGhostRecorder('downtown-circuit');
  const recB = createGhostRecorder('latigo-canyon-touge');

  for (let i = 0; i <= 50; i++) {
    const t = i * 0.4;
    recordGhostSample(
      recA,
      t,
      -420.37 + i * 11.13,
      2.18 + Math.sin(i * 0.2) * 0.65,
      195.84 - i * 6.42,
      wrapAngle(-3.12 + i * 0.14),
    );
  }
  recordGhostSample(recB, 0, -50.12, 5.44, -80.23, -1.57);
  recordGhostSample(recB, 42.36, 0.04, 1.02, 440.18, 3.13);

  const ghostA = finalizeGhostRecording(recA, 22.47);
  const ghostB = finalizeGhostRecording(recB, 42.36);
  assert.ok(ghostA && ghostB);

  const encoded = serializeSprintGhosts({
    'downtown-circuit': ghostA,
    'latigo-canyon-touge': ghostB,
  });

  const parsedJson = JSON.parse(encoded) as Record<string, { t: number; d: number[] }>;
  assert.equal(parsedJson['downtown-circuit']?.d.length, ghostA.samples.length * 5);
  assert.equal(parsedJson['latigo-canyon-touge']?.d.length, ghostB.samples.length * 5);

  const restored = parseSprintGhosts(encoded);
  const restoredA = restored['downtown-circuit'];
  const restoredB = restored['latigo-canyon-touge'];
  assert.ok(restoredA && restoredB);
  assert.equal(restoredA.samples.length, ghostA.samples.length);
  assert.ok(Math.abs(restoredA.totalSeconds - ghostA.totalSeconds) <= 0.5 / SPRINT_GHOST.timeScale + 1e-9);

  for (let i = 0; i < ghostA.samples.length; i++) {
    const orig = ghostA.samples[i];
    const dec = restoredA.samples[i];
    assert.ok(orig && dec);
    assert.ok(Math.abs(dec.t - orig.t) <= 0.5 / SPRINT_GHOST.timeScale + 1e-9);
    assert.ok(Math.abs(dec.x - orig.x) <= 0.5 / SPRINT_GHOST.posScale + 1e-9);
    assert.ok(Math.abs(dec.y - orig.y) <= 0.5 / SPRINT_GHOST.posScale + 1e-9);
    assert.ok(Math.abs(dec.z - orig.z) <= 0.5 / SPRINT_GHOST.posScale + 1e-9);
    assert.ok(Math.abs(wrapAngle(dec.yaw - orig.yaw)) <= 0.5 / SPRINT_GHOST.yawScale + 1e-9);
  }

  assert.deepEqual(parseSprintGhosts(null), {});
  assert.deepEqual(parseSprintGhosts(''), {});
  assert.deepEqual(parseSprintGhosts('{not valid json'), {});
  assert.deepEqual(parseSprintGhosts('[1,2,3]'), {});
  assert.deepEqual(parseSprintGhosts('42'), {});

  const mixedPayload = JSON.stringify({
    'valid-course': { t: 2500, d: [0, 0, 20, 40, 0, 2500, 200, 20, 400, 157] },
    'flat-array-course': [0, 0, 20, 40, 0, 2000, 100, 20, 200, -157],
    'bad-stride': { t: 2500, d: [0, 0, 20, 40, 0, 100, 20] },
    'bad-duration': { t: 500, d: [0, 0, 0, 0, 0, 500, 10, 0, 10, 0] },
    'bad-order': { t: 2500, d: [200, 0, 0, 0, 0, 100, 10, 0, 10, 0] },
    'bad-types': { t: 2500, d: [0, 'x', 0, 0, 0, 100, 10, 0, 10, 0] },
    'too-short': { t: 2500, d: [0, 0, 0, 0, 0] },
  });
  const cleaned = parseSprintGhosts(mixedPayload);
  assert.deepEqual(Object.keys(cleaned), ['valid-course', 'flat-array-course']);
  assert.equal(cleaned['valid-course']?.samples.length, 2);
  assert.equal(cleaned['flat-array-course']?.totalSeconds, 20);
});
