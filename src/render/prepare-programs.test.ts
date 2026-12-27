import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PREPARATION, preparePrograms } from './prepare-programs.ts';

test('slow parallel compilation stays responsive past the old frame limit and warms ready shaders first', async () => {
  let time = 0, uploads = 0;
  const prepared: unknown[] = [];
  const progress: number[] = [];
  const program = (at: number) => ({
    isReady: () => time >= at,
    getUniforms() {
      assert.ok(time >= at);
      return at;
    },
  });
  const late = program(18_000);
  await preparePrograms([late, program(10_000), program(4000), late], {
    now: () => time,
    yieldStep: async () => { time += 10; },
    prepareLights: uniforms => prepared.push(uniforms),
    report: share => progress.push(share),
    uploadUntil: deadline => {
      assert.equal(deadline, time + PREPARATION.textureMs);
      uploads++;
    },
  });
  assert.deepEqual(prepared, [4000, 10_000, 18_000]);
  assert.equal(uploads, 1801);
  assert.equal(progress.at(-1), 1);
  assert.deepEqual(progress, progress.slice().sort((a, b) => a - b));
});

test('a stuck completion query falls back to bounded uniform setup and still yields between expensive programs', async () => {
  let time = 0, count = 0, yields = 0;
  const stuck = () => ({
    isReady: () => false,
    getUniforms: () => {
      assert.ok(time >= PREPARATION.stallMs);
      time += PREPARATION.textureMs;
      return {};
    },
  });
  await preparePrograms([stuck(), stuck()], {
    now: () => time,
    yieldStep: async () => { time += PREPARATION.stallMs; yields++; },
    report: () => {},
    uploadUntil: () => assert.equal(count, 0),
    prepareLights: () => { count++; },
  });
  assert.equal(count, 2);
  assert.equal(yields, 2);
});

test('a driver without a parallel compile API needs no polling or redundant frames', async () => {
  let done = 0;
  const work = {
    now: () => 0,
    yieldStep: async () => assert.fail('should finish immediately'),
    prepareLights: () => { done++; },
    uploadUntil: () => {},
    report: (share: number) => assert.equal(share, 1),
  };
  await preparePrograms([], work);
  await preparePrograms([{ getUniforms: () => ({}) }], work);
  assert.equal(done, 1);
});

test('polling rotates past pending shaders without scanning the full queue in one frame', async () => {
  let frame = 0, checks = 0;
  const count = PREPARATION.pendingPolls * 3;
  const warmed: number[] = [];
  const reports: number[] = [];
  const shaders = Array.from({ length: count }, (_, index) => ({
    isReady() {
      if (!frame) checks++;
      return frame >= 3 || index === count - 1;
    },
    getUniforms: () => index,
  }));
  await preparePrograms(shaders, {
    now: () => frame * 16,
    yieldStep: async () => { frame++; },
    prepareLights: id => warmed.push(Number(id)),
    uploadUntil: () => {},
    report: (share, done, total) => {
      assert.equal(done, warmed.length);
      assert.equal(total, count);
      assert.equal(share, done / total);
      reports.push(done);
    },
  });
  assert.equal(checks, PREPARATION.pendingPolls);
  assert.deepEqual(reports, [0, 0, 1, count]);
  assert.equal(warmed[0], count - 1);
  assert.equal(new Set(warmed).size, count);
});
