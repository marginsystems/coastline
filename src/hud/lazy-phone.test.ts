import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLazyPhone } from './lazy-phone.ts';
import type { PhoneController } from './phone.ts';

test('createLazyPhone opens on ArrowUp without dropping the keypress and delegates after load', async () => {
  const listeners: ((e: KeyboardEvent) => void)[] = [];
  const win = {
    addEventListener(_type: string, fn: EventListenerOrEventListenerObject) {
      if (typeof fn === 'function') listeners.push(fn as (e: KeyboardEvent) => void);
    },
    removeEventListener(_type: string, fn: EventListenerOrEventListenerObject) {
      const idx = listeners.indexOf(fn as (e: KeyboardEvent) => void);
      if (idx >= 0) listeners.splice(idx, 1);
    },
  } as unknown as Pick<Window, 'addEventListener' | 'removeEventListener'>;

  let openCalls = 0;
  let stepCalls = 0;
  let showCalls = 0;
  let isOpen = false;
  let resolveReady: () => void = () => undefined;
  const ready = new Promise<void>((r) => { resolveReady = r; });
  let resolveLoad: (factory: () => PhoneController) => void = () => undefined;
  let loadInvocations = 0;

  const phone = createLazyPhone(
    {} as HTMLElement,
    {} as Parameters<typeof createLazyPhone>[1],
    {} as Parameters<typeof createLazyPhone>[2],
    {} as Parameters<typeof createLazyPhone>[3],
    {} as Parameters<typeof createLazyPhone>[4],
    {},
    {
      ready,
      win,
      load: () => {
        loadInvocations++;
        return new Promise((r) => { resolveLoad = r; });
      },
    },
  );

  assert.equal(phone.open, false);
  phone.step([]);
  phone.showPickup();
  assert.equal(loadInvocations, 0);

  let prevented = false;
  let stopped = false;
  listeners[0]?.({
    code: 'ArrowUp',
    repeat: false,
    target: null,
    preventDefault() { prevented = true; },
    stopImmediatePropagation() { stopped = true; },
  } as unknown as KeyboardEvent);

  assert.equal(prevented, true);
  assert.equal(stopped, true);
  assert.equal(loadInvocations, 1);

  resolveLoad(() => ({
    get open() { return isOpen; },
    openMenu() { openCalls++; isOpen = true; },
    step() { stepCalls++; },
    showPickup() { showCalls++; },
  }));
  await Promise.resolve();
  await Promise.resolve();

  assert.equal(listeners.length, 0);
  assert.equal(openCalls, 1);
  assert.equal(phone.open, true);
  phone.step([]);
  phone.showPickup();
  assert.equal(stepCalls, 1);
  assert.equal(showCalls, 1);
  resolveReady();
});
