import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CLOSE, createTicketCache, judgeDrop, RECONNECT, reconnectDelayMs } from './reconnect.ts';

test('only a drop the server will repeat ends the retries', () => {
  for (const code of [1000, 1001, 1005, CLOSE.unknown, 4408]) assert.equal(judgeDrop(code), 'retry');
  for (const code of [CLOSE.replaced, CLOSE.version, CLOSE.protocol]) assert.equal(judgeDrop(code), 'stop');
  for (const code of [CLOSE.badTicket, CLOSE.expired]) assert.equal(judgeDrop(code), 'renew');
  for (const code of [CLOSE.full, CLOSE.rate]) assert.equal(judgeDrop(code), 'wait');
});

test('delays grow to a cap, jitter only shortens them and a busy server gets more room', () => {
  assert.equal(reconnectDelayMs(0, 'retry', 0), RECONNECT.firstDelayMs);
  assert.equal(reconnectDelayMs(2, 'retry', 0), RECONNECT.firstDelayMs * 4);
  assert.equal(reconnectDelayMs(500, 'retry', 0), RECONNECT.maxDelayMs);
  assert.equal(reconnectDelayMs(1, 'retry', 1), RECONNECT.firstDelayMs * 2 * (1 - RECONNECT.jitter));
  assert.equal(reconnectDelayMs(0, 'wait', 0), RECONNECT.busyDelayMs);
});

test('a ticket is reused until it nears its end, is refused, or was never issued', async () => {
  let now = 0;
  let issued = 0;
  let open = true;
  const cache = createTicketCache(async () => (open ? `t${++issued}` : null), () => now);
  assert.equal(await cache.get(), 't1');
  now = RECONNECT.ticketReuseMs - 1;
  assert.equal(await cache.get(), 't1');
  now += 1;
  assert.equal(await cache.get(), 't2');
  cache.forget();
  open = false;
  assert.equal(await cache.get(), null);
  open = true;
  assert.equal(await cache.get(), 't3');
});

test('leaving and rejoining while a ticket is on its way shares that ticket', async () => {
  let issued = 0;
  let release = (): void => undefined;
  const cache = createTicketCache(async () => {
    issued++;
    await new Promise<void>((resolve) => { release = resolve; });
    return 'ticket';
  }, () => 0);
  const first = cache.get();
  cache.forget();
  const second = cache.get();
  release();
  assert.deepEqual(await Promise.all([first, second]), ['ticket', 'ticket']);
  assert.equal(await cache.get(), 'ticket');
  assert.equal(issued, 1);
});
