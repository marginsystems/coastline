import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runBootWorker } from './boot-worker.ts';

function startupWorker() {
  let stops = 0;
  const worker: Parameters<typeof runBootWorker>[0] = {
    onmessage: null,
    onerror: null,
    onmessageerror: null,
    postMessage() {},
    terminate() { stops++; },
  };
  return { worker, stops: () => stops };
}

test('a completed worker releases its thread and returns the transferred data', async () => {
  const { worker, stops } = startupWorker();
  const prepared = runBootWorker<Uint16Array>(worker, 'start');
  const data = new Uint16Array([1, 32]);
  assert.ok(worker.onmessage);
  Reflect.apply(worker.onmessage, worker, [new MessageEvent('message', { data })]);
  assert.equal(await prepared, data);
  assert.equal(stops(), 1);
});

test('blocked, broken and stalled workers settle and release resources before fallback', async () => {
  for (const failure of ['clone', 'load', 'transfer', 'stall']) {
    const { worker, stops } = startupWorker();
    if (failure === 'clone') worker.postMessage = () => { throw new Error('Cannot clone'); };
    const result = runBootWorker(worker, 'start', [], 10);
    if (failure === 'load') {
      assert.ok(worker.onerror);
      Reflect.apply(worker.onerror, worker, [new Event('error')]);
    }
    if (failure === 'transfer') {
      assert.ok(worker.onmessageerror);
      Reflect.apply(worker.onmessageerror, worker, [new MessageEvent('messageerror')]);
    }
    await assert.rejects(result, /Cannot clone|worker failed|transfer failed|timed out/);
    assert.equal(stops(), 1);
  }
});
