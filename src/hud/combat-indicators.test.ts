import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { COMBAT_IND, computeDamageBearing, createCombatIndicators, keepClearOf, projectWaypoint } from './combat-indicators.ts';

test('computeDamageBearing returns signed screen-relative angles for ahead, right, left, and behind', () => {
  const ahead = computeDamageBearing(0, 0, 0, 0, 10);
  assert.ok(Math.abs(ahead) < 1e-6);

  const right = computeDamageBearing(0, 0, 0, -10, 0);
  assert.ok(Math.abs(right - Math.PI * 0.5) < 1e-6);

  const left = computeDamageBearing(0, 0, 0, 10, 0);
  assert.ok(Math.abs(left + Math.PI * 0.5) < 1e-6);

  const behind = computeDamageBearing(0, 0, 0, 0, -10);
  assert.ok(Math.abs(Math.abs(behind) - Math.PI) < 1e-6);
});

test('projectWaypoint pins visible targets inside viewport and clamps off-screen/behind targets cleanly to padded edges', () => {
  const cam = new THREE.PerspectiveCamera(60, 1280 / 720, 0.1, 1000);
  cam.position.set(0, 2, 0);
  cam.lookAt(0, 2, 10);
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();

  const front = projectWaypoint(0, 0, 30, cam, 1280, 720);
  assert.equal(front.offscreen, false);
  assert.ok(Math.abs(front.x - 640) < 5);

  const behind = projectWaypoint(0, 0, -30, cam, 1280, 720);
  assert.equal(behind.offscreen, true);
  assert.ok(behind.x >= COMBAT_IND.edgePadPx && behind.x <= 1280 - COMBAT_IND.edgePadPx);
  assert.ok(behind.y >= COMBAT_IND.topPadPx && behind.y <= 720 - COMBAT_IND.bottomPadPx);

  const upperLeft = projectWaypoint(40, 20, 4, cam, 1280, 720);
  assert.equal(upperLeft.offscreen, true);
  assert.ok(upperLeft.x >= COMBAT_IND.edgePadPx);
  assert.ok(upperLeft.y >= COMBAT_IND.minimapClearY, 'left-edge waypoint clears circular minimap');

  const exactSideRight = projectWaypoint(-10, 2 - COMBAT_IND.waypointHeight, 0, cam, 1280, 720);
  assert.equal(exactSideRight.offscreen, true);
  assert.ok(Number.isFinite(exactSideRight.x) && Number.isFinite(exactSideRight.y) && Number.isFinite(exactSideRight.angleDeg));
  assert.ok(Math.abs(exactSideRight.x - (1280 - COMBAT_IND.edgePadPx)) < 1, 'target at exact 90deg right camera plane pins to right edge without NaN');

  const nearPlaneRight = projectWaypoint(-10, 2 - COMBAT_IND.waypointHeight, 0.02, cam, 1280, 720);
  assert.equal(nearPlaneRight.offscreen, true);
  assert.ok(Math.abs(nearPlaneRight.x - (1280 - COMBAT_IND.edgePadPx)) < 1, 'target inside [-0.05, 0] near-plane band must not flip to left edge');

  const deadBehind = projectWaypoint(0, 2 - COMBAT_IND.waypointHeight, -20, cam, 1280, 720);
  assert.equal(deadBehind.offscreen, true);
  assert.ok(Number.isFinite(deadBehind.x) && Number.isFinite(deadBehind.y));
  assert.ok(Math.abs(deadBehind.y - (720 - COMBAT_IND.bottomPadPx)) < 1, 'target dead-center behind pins cleanly to bottom edge');
});

test('an edge pin slides clear of the arcade tab and glides back as it moves away', () => {
  const chip = { left: 8, top: 245, right: 38, bottom: 275 };
  const width = 1470;
  const level = keepClearOf(COMBAT_IND.edgePadPx, 260, 70, 13, chip, width);
  assert.ok(level - 70 >= chip.right + COMBAT_IND.clearGapPx - 1e-9);
  assert.equal(keepClearOf(COMBAT_IND.edgePadPx, 500, 70, 13, chip, width), COMBAT_IND.edgePadPx);
  assert.equal(keepClearOf(400, 260, 70, 13, chip, width), 400);
  let previous = keepClearOf(COMBAT_IND.edgePadPx, 120, 70, 13, chip, width);
  for (let y = 121; y <= 400; y++) {
    const x = keepClearOf(COMBAT_IND.edgePadPx, y, 70, 13, chip, width);
    assert.ok(Math.abs(x - previous) < 3, `no jump at ${y}px`);
    previous = x;
  }
  const right = { left: width - 38, top: 245, right: width - 8, bottom: 275 };
  assert.ok(keepClearOf(width - COMBAT_IND.edgePadPx, 260, 70, 13, right, width) + 70 <= right.left - COMBAT_IND.clearGapPx + 1e-9);
});

interface FakeElement {
  className: string;
  textContent: string;
  dataset: Record<string, string>;
  style: Record<string, string>;
  parentElement: FakeElement | null;
  children: FakeElement[];
  offsetWidth: number;
  offsetHeight: number;
  classList: {
    add(name: string): void;
    remove(name: string): void;
    toggle(name: string, force?: boolean): void;
  };
  contains(node: unknown): boolean;
  append(...nodes: unknown[]): void;
  getBoundingClientRect(): { left: number; top: number; right: number; bottom: number; width: number; height: number };
}

function makeFakeElement(readRect: () => { left: number; top: number; right: number; bottom: number; width: number; height: number }): FakeElement {
  const classes = new Set<string>();
  const el: FakeElement = {
    className: '',
    textContent: '',
    dataset: {},
    style: {},
    parentElement: null,
    children: [],
    offsetWidth: 120,
    offsetHeight: 26,
    classList: {
      add(name: string) { classes.add(name); },
      remove(name: string) { classes.delete(name); },
      toggle(name: string, force?: boolean) { if (force) classes.add(name); else classes.delete(name); },
    },
    contains(node: unknown): boolean {
      if (node === el) return true;
      for (const child of el.children) {
        if (child.contains(node)) return true;
      }
      return false;
    },
    append(...nodes: unknown[]) {
      for (const node of nodes) {
        if (node && typeof node === 'object' && 'parentElement' in node) {
          const child = node as FakeElement;
          el.children.push(child);
          child.parentElement = el;
        }
      }
    },
    getBoundingClientRect() {
      return readRect();
    },
  };
  return el;
}

test('createCombatIndicators tracks nested arcade chip mounts, sibling layout shifts, and scrolls without polling layout in update', (t) => {
  let chipReads = 0;
  let chipRect = { left: 8, top: 345, right: 80, bottom: 375, width: 72, height: 30 };
  const makeEl = (): FakeElement => makeFakeElement(() => {
    chipReads += 1;
    return chipRect;
  });
  const body = makeEl();
  const root = makeEl();
  const nestedHost = makeEl();
  const siblingBanner = makeEl();
  nestedHost.append(siblingBanner);
  body.append(root, nestedHost);
  let chipEl: FakeElement | null = null;
  const mutationCallbacks: { target: unknown; cb: (records: { target: unknown }[]) => void; opts: { subtree?: boolean; attributes?: boolean } }[] = [];
  const resizeCallbacks: ((entries: { target: unknown; contentRect: { width: number; height: number }; borderBoxSize?: { inlineSize: number; blockSize: number }[] }[]) => void)[] = [];
  const observedByResize = new Set<unknown>();
  const windowListeners = new Map<string, ((event?: unknown) => void)[]>();

  class MockResizeObserver {
    constructor(cb: (entries: { target: unknown; contentRect: { width: number; height: number }; borderBoxSize?: { inlineSize: number; blockSize: number }[] }[]) => void) {
      resizeCallbacks.push(cb);
    }
    observe(target: unknown) { observedByResize.add(target); }
    unobserve(target: unknown) { observedByResize.delete(target); }
    disconnect() { observedByResize.clear(); }
  }
  class MockMutationObserver {
    private readonly cb: (records: { target: unknown }[]) => void;
    constructor(cb: (records: { target: unknown }[]) => void) { this.cb = cb; }
    observe(target: unknown, opts: { subtree?: boolean; attributes?: boolean }) {
      mutationCallbacks.push({ target, cb: this.cb, opts });
    }
    disconnect() {}
  }

  const saved = {
    document: Object.getOwnPropertyDescriptor(globalThis, 'document'),
    window: Object.getOwnPropertyDescriptor(globalThis, 'window'),
    ResizeObserver: Object.getOwnPropertyDescriptor(globalThis, 'ResizeObserver'),
    MutationObserver: Object.getOwnPropertyDescriptor(globalThis, 'MutationObserver'),
    requestAnimationFrame: Object.getOwnPropertyDescriptor(globalThis, 'requestAnimationFrame'),
  };
  Object.defineProperty(globalThis, 'document', {
    value: {
      body,
      createElement: () => makeEl(),
      getElementById: (id: string) => (id === COMBAT_IND.arcadeChipId ? chipEl : null),
    },
    configurable: true,
  });
  Object.defineProperty(globalThis, 'window', {
    value: {
      innerWidth: 1280,
      innerHeight: 720,
      addEventListener(type: string, fn: (event?: unknown) => void) {
        const list = windowListeners.get(type) ?? [];
        list.push(fn);
        windowListeners.set(type, list);
      },
    },
    configurable: true,
  });
  Object.defineProperty(globalThis, 'ResizeObserver', { value: MockResizeObserver, configurable: true });
  Object.defineProperty(globalThis, 'MutationObserver', { value: MockMutationObserver, configurable: true });
  Object.defineProperty(globalThis, 'requestAnimationFrame', { value: (fn: () => void) => { fn(); return 1; }, configurable: true });
  t.after(() => {
    for (const [key, desc] of Object.entries(saved)) {
      if (desc) Object.defineProperty(globalThis, key, desc);
      else Reflect.deleteProperty(globalThis, key);
    }
  });

  const indicators = createCombatIndicators(root as unknown as HTMLElement);
  const bodyObserver = mutationCallbacks.find((entry) => entry.opts.subtree === true);
  assert.ok(bodyObserver, 'body MutationObserver must watch subtree for nested chip mounts');

  const wpEl = (indicators.element as unknown as FakeElement).children.find((child) => child.className === 'of-waypoint');
  assert.ok(wpEl);
  const resizeCb = resizeCallbacks[0];
  assert.ok(resizeCb);
  resizeCb([{ target: wpEl, contentRect: { width: 120, height: 26 }, borderBoxSize: [{ inlineSize: 120, blockSize: 26 }] }]);

  const cam = new THREE.PerspectiveCamera(60, 1280 / 720, 0.1, 1000);
  cam.position.set(0, 2, 0);
  cam.lookAt(0, 2, 10);
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();

  const leftTarget = { kind: 'gps' as const, label: 'Malibu', x: 10, y: 2 - COMBAT_IND.waypointHeight, z: 0 };
  const readsBeforeUpdates = chipReads;
  for (let i = 0; i < 30; i++) {
    indicators.update(0, 0, 0, cam, leftTarget, 0.1);
  }
  assert.equal(chipReads, readsBeforeUpdates, 'update loop must not poll layout reads');
  assert.equal(wpEl.style['transform'], 'translate(78px, 360px) translate(-50%, -50%)');

  chipEl = makeEl();
  nestedHost.append(chipEl);
  bodyObserver.cb([{ target: nestedHost }]);
  assert.equal(chipReads, 1);
  assert.equal(observedByResize.has(siblingBanner), true, 'sibling of chip must be observed for layout shifts');
  assert.equal(observedByResize.has(root), false, 'HUD root containing wrap must not be observed as a chip sibling');

  indicators.update(0, 0, 0, cam, leftTarget, 0.1);
  assert.equal(wpEl.style['transform'], 'translate(148px, 360px) translate(-50%, -50%)', 'waypoint clears newly mounted chip');

  chipRect = { left: 8, top: 540, right: 80, bottom: 570, width: 72, height: 30 };
  resizeCb([{ target: siblingBanner, contentRect: { width: 100, height: 180 } }]);
  assert.equal(chipReads, 2);
  indicators.update(0, 0, 0, cam, leftTarget, 0.1);
  assert.equal(wpEl.style['transform'], 'translate(78px, 360px) translate(-50%, -50%)', 'sibling resize refreshes chip position');

  chipRect = { left: 8, top: 345, right: 80, bottom: 375, width: 72, height: 30 };
  for (const fn of windowListeners.get('scroll') ?? []) fn();
  assert.equal(chipReads, 3);
  indicators.update(0, 0, 0, cam, leftTarget, 0.1);
  assert.equal(wpEl.style['transform'], 'translate(148px, 360px) translate(-50%, -50%)');

  const ancestorAttrObserver = mutationCallbacks.find((entry) => entry.opts.attributes === true && entry.target === nestedHost);
  assert.ok(ancestorAttrObserver, 'ancestor style/class mutations must refresh chip position');
  chipRect = { left: 8, top: 540, right: 80, bottom: 570, width: 72, height: 30 };
  ancestorAttrObserver.cb([{ target: nestedHost }]);
  assert.equal(chipReads, 4);
  indicators.update(0, 0, 0, cam, leftTarget, 0.1);
  assert.equal(wpEl.style['transform'], 'translate(78px, 360px) translate(-50%, -50%)');
});

test('createCombatIndicators initializes chip and pill geometry immediately when ResizeObserver is unavailable', (t) => {
  let chipReads = 0;
  let chipRect = { left: 8, top: 345, right: 80, bottom: 375, width: 72, height: 30 };
  const makeEl = (): FakeElement => makeFakeElement(() => {
    chipReads += 1;
    return chipRect;
  });
  const body = makeEl();
  const root = makeEl();
  const chipEl = makeEl();
  body.append(root, chipEl);
  const windowListeners = new Map<string, ((event?: unknown) => void)[]>();

  const saved = {
    document: Object.getOwnPropertyDescriptor(globalThis, 'document'),
    window: Object.getOwnPropertyDescriptor(globalThis, 'window'),
    ResizeObserver: Object.getOwnPropertyDescriptor(globalThis, 'ResizeObserver'),
    MutationObserver: Object.getOwnPropertyDescriptor(globalThis, 'MutationObserver'),
    requestAnimationFrame: Object.getOwnPropertyDescriptor(globalThis, 'requestAnimationFrame'),
  };
  Object.defineProperty(globalThis, 'document', {
    value: {
      body,
      createElement: () => makeEl(),
      getElementById: (id: string) => (id === COMBAT_IND.arcadeChipId ? chipEl : null),
    },
    configurable: true,
  });
  Object.defineProperty(globalThis, 'window', {
    value: {
      innerWidth: 1280,
      innerHeight: 720,
      addEventListener(type: string, fn: (event?: unknown) => void) {
        const list = windowListeners.get(type) ?? [];
        list.push(fn);
        windowListeners.set(type, list);
      },
    },
    configurable: true,
  });
  Object.defineProperty(globalThis, 'ResizeObserver', { value: undefined, configurable: true });
  Object.defineProperty(globalThis, 'MutationObserver', { value: undefined, configurable: true });
  Object.defineProperty(globalThis, 'requestAnimationFrame', { value: (fn: () => void) => { fn(); return 1; }, configurable: true });
  t.after(() => {
    for (const [key, desc] of Object.entries(saved)) {
      if (desc) Object.defineProperty(globalThis, key, desc);
      else Reflect.deleteProperty(globalThis, key);
    }
  });

  const indicators = createCombatIndicators(root as unknown as HTMLElement);
  assert.equal(chipReads, 1, 'initial fallback setup measures existing chip before any resize or scroll');

  const wpEl = (indicators.element as unknown as FakeElement).children.find((child) => child.className === 'of-waypoint');
  assert.ok(wpEl);
  const cam = new THREE.PerspectiveCamera(60, 1280 / 720, 0.1, 1000);
  cam.position.set(0, 2, 0);
  cam.lookAt(0, 2, 10);
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();

  const leftTarget = { kind: 'gps' as const, label: 'Malibu', x: 10, y: 2 - COMBAT_IND.waypointHeight, z: 0 };
  indicators.update(0, 0, 0, cam, leftTarget, 0.1);
  assert.equal(wpEl.style['transform'], 'translate(148px, 360px) translate(-50%, -50%)', 'first update clears chip before any resize or scroll');

  chipRect = { left: 8, top: 540, right: 80, bottom: 570, width: 72, height: 30 };
  for (const fn of windowListeners.get('scroll') ?? []) fn();
  indicators.update(0, 0, 0, cam, leftTarget, 0.1);
  assert.equal(wpEl.style['transform'], 'translate(78px, 360px) translate(-50%, -50%)', 'fallback scroll refreshes chip geometry');
});
