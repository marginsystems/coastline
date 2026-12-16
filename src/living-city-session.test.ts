import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import type { OwaCitizensPacket } from '../net/citizen-wire.ts';
import { MALIBU } from '../sim/world/malibu.ts';
import { buildWorld } from '../sim/world/world.ts';
import type { WorldTime } from '../sim/world/world-clock.ts';
import { computeHornSpatial, createLivingCitySession } from './living-city-session.ts';

function fakeDomElement() {
  const children: unknown[] = [];
  return {
    className: '',
    innerHTML: '',
    textContent: '',
    dataset: {} as Record<string, string>,
    style: { display: '', width: '' },
    classList: { toggle: () => undefined, add: () => undefined, remove: () => undefined },
    append(...nodes: unknown[]) { children.push(...nodes); },
    appendChild(child: unknown) { children.push(child); return child; },
    remove() {},
    querySelector: () => fakeDomElement(),
  };
}

test('computeHornSpatial attenuates volume with distance and raises urgency for aggressive drivers', () => {
  const calm = computeHornSpatial(10, 0, 0, 0, 1, 0, false);
  const aggro = computeHornSpatial(10, 0, 0, 0, 1, 0, true);
  assert.ok(calm && aggro);
  assert.ok(aggro.volume > calm.volume);
  assert.ok(aggro.rate > calm.rate);
  assert.ok(calm.pan > 0.9);
  assert.equal(computeHornSpatial(200, 0, 0, 0, 1, 0, true), null);
});

test('online citizens packet applies server doors and plays spatial horns relative to listener pose', () => {
  const prevDoc = (globalThis as { document?: unknown }).document;
  (globalThis as { document?: unknown }).document = { createElement: () => fakeDomElement() };
  try {
    const world = buildWorld(MALIBU);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    let onCitizensCb: ((packet: OwaCitizensPacket) => void) | null = null;
    const played: { sound: string; volume?: number; rate?: number; pan?: number }[] = [];
    const appliedDoors: { id: number; open: boolean; revision: number }[] = [];
    const openWorldStub = { world, activity: { trafficCars: [] } } as unknown as Parameters<typeof createLivingCitySession>[0]['openWorld'];
    const stageStub = { scene, camera, compile: async () => undefined } as unknown as Parameters<typeof createLivingCitySession>[0]['stage'];
    const atmoStub = { setClockAnchor: () => undefined } as unknown as Parameters<typeof createLivingCitySession>[0]['atmosphere'];

    const session = createLivingCitySession({
      openWorld: openWorldStub,
      stage: stageStub,
      hudRoot: fakeDomElement() as unknown as HTMLElement,
      atmosphere: atmoStub,
      net: {
        state: 'online' as const,
        onWorld: () => undefined,
        onEvent: () => undefined,
        onCitizens: (cb: (packet: OwaCitizensPacket) => void) => { onCitizensCb = cb; },
        sendEvent: () => true,
      } as unknown as Parameters<typeof createLivingCitySession>[0]['net'],
      audio: {
        play: (sound, volume, rate, pan) => { played.push({ sound, volume, rate, pan }); },
      },
      onServerDoor: (door) => { appliedDoors.push(door); },
    });

    assert.ok(onCitizensCb);
    const worldTime: WorldTime = {
      totalMinutes: 500,
      minuteOfDay: 500,
      hour: 8,
      minute: 20,
      dayIndex: 0,
      dayOfWeek: 0,
      dayName: 'Mon',
      isWeekday: true,
      phase: 'day',
    };
    session.stepAndDraw({
      worldTime,
      daylight: 1,
      elapsed: 1,
      dt: 1 / 60,
      focusX: 100,
      focusZ: 50,
      heroX: 100,
      heroZ: 50,
      heroSpeed: 0,
      isDriving: false,
      remotes: [],
      rightX: 1,
      rightZ: 0,
    });

    const emit = onCitizensCb as (packet: OwaCitizensPacket) => void;
    emit({
      minute: 500.5,
      list: [],
      doors: [{ id: 12, open: true, revision: 2 }],
      horns: [{ x: 112, z: 50, aggressive: true }, { x: 400, z: 400, aggressive: false }],
    });

    assert.deepEqual(appliedDoors, [{ id: 12, open: true, revision: 2 }]);
    assert.equal(played.length, 1);
    assert.equal(played[0]?.sound, 'horn');
    assert.ok((played[0]?.pan ?? 0) > 0.9);
    assert.ok((played[0]?.rate ?? 0) > 1.05);
    session.dispose();
  } finally {
    (globalThis as { document?: unknown }).document = prevDoc;
  }
});
