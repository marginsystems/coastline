import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLazyPhone } from './lazy-phone.ts';
import type { PhoneController } from './phone.ts';

function stubEnv(opts: { mode?: 'freeroam' | 'br'; menuOpen?: boolean; boardOpen?: boolean; alive?: boolean } = {}) {
  const sim = {
    mode: opts.mode ?? 'freeroam',
    primaryHuman: () => ({
      player: {
        mode: { kind: 'on-foot' },
        alive: opts.alive ?? true,
        ragdoll: null,
        recovery: 0,
        swimming: false,
        mantle: null,
      },
    }),
  } as unknown as Parameters<typeof createLazyPhone>[1];
  const hud = { menu: { isOpen: opts.menuOpen ?? false } } as unknown as Parameters<typeof createLazyPhone>[3];
  const board = { open: opts.boardOpen ?? false } as unknown as Parameters<typeof createLazyPhone>[4];
  return { sim, hud, board };
}

test('createLazyPhone does not swallow ArrowUp when phone is unavailable', () => {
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

  const { sim, hud, board } = stubEnv({ mode: 'br' });
  let loadInvocations = 0;
  createLazyPhone(
    {} as HTMLElement,
    sim,
    {} as Parameters<typeof createLazyPhone>[2],
    hud,
    board,
    {},
    {
      ready: new Promise<void>(() => undefined),
      win,
      load: async () => {
        loadInvocations++;
        return () => ({ open: false, openMenu() {}, step() {}, showPickup() {} });
      },
    },
  );

  let prevented = false;
  let stopped = false;
  listeners[0]?.({
    code: 'ArrowUp',
    repeat: false,
    target: null,
    preventDefault() { prevented = true; },
    stopImmediatePropagation() { stopped = true; },
  } as unknown as KeyboardEvent);

  assert.equal(prevented, false);
  assert.equal(stopped, false);
  assert.equal(loadInvocations, 0);
});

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

  const { sim, hud, board } = stubEnv();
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
    sim,
    {} as Parameters<typeof createLazyPhone>[2],
    hud,
    board,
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

test('createLazyPhone skips opening if phone becomes unavailable before chunk finishes loading', async () => {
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

  const { sim, hud, board } = stubEnv();
  let openCalls = 0;
  let resolveLoad: (factory: () => PhoneController) => void = () => undefined;

  createLazyPhone(
    {} as HTMLElement,
    sim,
    {} as Parameters<typeof createLazyPhone>[2],
    hud,
    board,
    {},
    {
      ready: new Promise<void>(() => undefined),
      win,
      load: () => new Promise((r) => { resolveLoad = r; }),
    },
  );

  listeners[0]?.({
    code: 'ArrowUp',
    repeat: false,
    target: null,
    preventDefault() {},
    stopImmediatePropagation() {},
  } as unknown as KeyboardEvent);

  (hud.menu as { isOpen: boolean }).isOpen = true;
  resolveLoad(() => ({
    open: false,
    openMenu() { openCalls++; },
    step() {},
    showPickup() {},
  }));
  await Promise.resolve();
  await Promise.resolve();

  assert.equal(openCalls, 0);
});
