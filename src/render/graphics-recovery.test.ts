import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  crashedLately,
  NoGraphicsError,
  openGraphics,
  RECOVERY,
  recoverGraphics,
  showGraphicsRecoveryNotice,
  whenGraphicsReturn,
} from './graphics-recovery.ts';

function player(storage = true) {
  const canvas = new EventTarget(), kept = new Map<string, string>(), opened = 1_000_000, later: (() => void)[] = [];
  let now = opened, loads = 0, stuck = 0;
  const page = {
    now: () => now,
    age: () => now - opened,
    read: (key: string) => kept.get(key) ?? null,
    reload: () => { loads++; },
    write: (key: string, value: string) => { if (storage) kept.set(key, value); return storage; },
    later: (run: () => void) => { later.push(run); },
  };
  recoverGraphics(canvas, () => { stuck++; }, page);
  const lose = (): boolean => {
    const lost = new Event('webglcontextlost', { cancelable: true });
    canvas.dispatchEvent(lost);
    return lost.defaultPrevented;
  };
  return {
    page, lose, loads: () => loads, stuck: () => stuck, wait: (time: number) => { now += time; }, runOut: () => { for (const run of later.splice(0)) run(); },
    crash() {
      const caught = lose();
      canvas.dispatchEvent(new Event('webglcontextrestored'));
      return caught;
    },
  };
}

test('when graphics come back after context loss the page reloads cleanly once', () => {
  const { crash, loads, runOut } = player();
  assert.equal(crash(), true);
  runOut();
  assert.equal(loads(), 1);
});

test('a context that never restores reloads after the patience timeout', () => {
  const { lose, loads, runOut } = player();
  lose();
  assert.equal(loads(), 0);
  runOut();
  assert.equal(loads(), 1);
});

test('repeated context losses stop reloading inside the cooldown window', () => {
  const { crash, wait, loads, stuck } = player();
  crash();
  wait(RECOVERY.apart / 4);
  crash();
  assert.deepEqual([loads(), stuck()], [1, 1]);
  wait(RECOVERY.apart);
  crash();
  assert.deepEqual([loads(), stuck()], [2, 1]);
});

test('a page without storage only reloads once it has stayed alive past the cooldown', () => {
  const { crash, wait, loads, stuck } = player(false);
  crash();
  assert.deepEqual([loads(), stuck()], [0, 1]);
  wait(RECOVERY.apart);
  crash();
  assert.equal(loads(), 1);
});

test('a recent graphics restart is remembered for the cooldown window', () => {
  const { page, crash, wait } = player();
  assert.equal(crashedLately(page), false);
  crash();
  assert.equal(crashedLately(page), true);
  wait(RECOVERY.rememberedMs);
  assert.equal(crashedLately(page), false);
});

test('whenGraphicsReturn polls until a WebGL2 context is available again', () => {
  const asked: number[] = [], answers = [false, false, true], later: (() => void)[] = [];
  let starts = 0;
  whenGraphicsReturn(() => { starts++; }, () => answers.shift() ?? true, (run, ms) => { asked.push(ms); later.push(run); });
  for (let i = 0; i < 5; i++) later.shift()?.();
  assert.deepEqual([asked, starts], [[RECOVERY.askMs, RECOVERY.askMs, RECOVERY.askMs], 1]);
});

test('openGraphics wraps missing WebGL failures in NoGraphicsError', () => {
  assert.equal(openGraphics(() => 'card'), 'card');
  assert.throws(() => openGraphics(() => { throw new Error('Error creating WebGL context.'); }), NoGraphicsError);
});

test('showGraphicsRecoveryNotice mounts one reload banner and invokes reload on click', () => {
  const byId = new Map<string, ReturnType<typeof makeEl>>();
  const makeEl = (tag: string) => {
    const listeners = new Map<string, (() => void)[]>();
    const el = {
      tag,
      id: '',
      type: '',
      textContent: '',
      style: {} as Record<string, string>,
      children: [] as unknown[],
      setAttribute() {},
      append(...nodes: unknown[]) {
        for (const node of nodes) {
          el.children.push(node);
          if (node && typeof node === 'object' && 'id' in node && typeof node.id === 'string' && node.id) {
            byId.set(node.id, node as ReturnType<typeof makeEl>);
          }
        }
      },
      addEventListener(type: string, fn: () => void) {
        const list = listeners.get(type) ?? [];
        list.push(fn);
        listeners.set(type, list);
      },
      click() {
        for (const fn of listeners.get('click') ?? []) fn();
      },
    };
    return el;
  };
  const body = makeEl('body');
  const fakeDoc = {
    body,
    createElement: makeEl,
    getElementById: (id: string) => byId.get(id) ?? null,
  } as unknown as Document;

  let reloads = 0;
  const first = showGraphicsRecoveryNotice(fakeDoc, () => { reloads += 1; });
  const second = showGraphicsRecoveryNotice(fakeDoc, () => { reloads += 1; });
  assert.ok(first);
  assert.equal(first, second);
  assert.equal(body.children.length, 1);
  const card = (first as unknown as ReturnType<typeof makeEl>).children[0] as ReturnType<typeof makeEl>;
  const button = card.children[1] as ReturnType<typeof makeEl>;
  button.click();
  assert.equal(reloads, 1);
});
