import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import type { OwaWorldBaseline } from '../net/owa-realtime.ts';
import type { ResidentDecision } from '../net/resident-wire.ts';
import { propLayout } from '../sim/world/prop-sync.ts';
import type { OwaCitizensPacket } from '../net/citizen-wire.ts';
import { createPickup } from '../sim/pickup.ts';
import { encodeCitizenTuple } from '../sim/world/citizen-sync.ts';
import { createWorld } from '../sim/world.ts';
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
    const frame = {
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
    };
    session.stepAndDraw(frame);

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
    const jam = {
      minute: 501, list: [],
      horns: [{ x: 130, z: 50, aggressive: true }, { x: 95, z: 50, aggressive: false }],
    };
    emit(jam);
    assert.equal(played.length, 1);
    session.stepAndDraw({ ...frame, elapsed: 4 });
    emit(jam);
    assert.deepEqual(played.map(p => p.sound), ['horn', 'horn-double', 'driver-0']);
    assert.ok((played[2]?.pan ?? 0) < -0.9);
    session.stepAndDraw({ ...frame, elapsed: 8 });
    emit(jam);
    assert.equal(played.length, 4);
    session.stepAndDraw({ ...frame, elapsed: 23 });
    emit({ ...jam, horns: [{ x: 109, z: 50, aggressive: true }] });
    assert.equal(played[5]?.sound, 'driver-4');
    session.dispose();
  } finally {
    (globalThis as { document?: unknown }).document = prevDoc;
  }
});

test('livingCity.collectWalkers makes phone pickup delivery yield to walking citizens', () => {
  const prevDoc = (globalThis as { document?: unknown }).document;
  (globalThis as { document?: unknown }).document = { createElement: () => fakeDomElement() };
  try {
    const malibu = buildWorld(MALIBU);
    const simWorld = createWorld(malibu);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    let onCitizensCb: ((packet: OwaCitizensPacket) => void) | null = null;
    const session = createLivingCitySession({
      openWorld: { world: malibu, activity: { trafficCars: [] } } as unknown as Parameters<typeof createLivingCitySession>[0]['openWorld'],
      stage: { scene, camera, compile: async () => undefined } as unknown as Parameters<typeof createLivingCitySession>[0]['stage'],
      hudRoot: fakeDomElement() as unknown as HTMLElement,
      atmosphere: { setClockAnchor: () => undefined } as unknown as Parameters<typeof createLivingCitySession>[0]['atmosphere'],
      net: {
        state: 'online' as const,
        onWorld: () => undefined,
        onEvent: () => undefined,
        onCitizens: (cb: (packet: OwaCitizensPacket) => void) => { onCitizensCb = cb; },
        sendEvent: () => true,
      } as unknown as Parameters<typeof createLivingCitySession>[0]['net'],
      audio: { play: () => undefined },
    });

    const vehicles: Parameters<typeof createPickup>[1] = [];
    const pickup = createPickup(simWorld, vehicles);
    const road = malibu.roads[0];
    assert.ok(road && road.samples[10]);
    const spot = road.samples[10];
    const requested = pickup.request({ x: spot.x, z: spot.z }, () => false, vehicles);
    assert.equal(requested, true);
    assert.ok(pickup.active);
    const car = pickup.active.car.car;
    car.speed = 4;
    car.forwardSpeed = 4;
    const aheadX = car.x + Math.sin(car.yaw) * 2;
    const aheadZ = car.z + Math.cos(car.yaw) * 2;

    assert.ok(onCitizensCb);
    const emit = onCitizensCb as (packet: OwaCitizensPacket) => void;
    emit({
      minute: 500,
      list: [encodeCitizenTuple({
        id: 7, phase: 'walking-to-work', x: aheadX, z: aheadZ, yaw: 0, speed: 1.4,
        paint: 0x3b4d6b, moodTag: 'calm', energy: 80, stress: 10, aggression: 5,
        inVehicle: false, braking: false, wrecked: false, walking: true, delayMinutes: 0,
      })],
    });

    const walkers = session.collectWalkers();
    assert.equal(walkers.length, 1);
    const state = pickup.step(1 / 60, walkers, vehicles);
    assert.equal(state, 'waiting');
    assert.ok((pickup.active.car.delivery?.brake ?? 0) > 0);
    session.dispose();
  } finally {
    (globalThis as { document?: unknown }).document = prevDoc;
  }
});

test('handlePlayerWalkerShot forwards knockdown impulse online and panicWalkersNear scatters online walkers', () => {
  const prevDoc = (globalThis as { document?: unknown }).document;
  (globalThis as { document?: unknown }).document = { createElement: () => fakeDomElement() };
  try {
    const malibu = buildWorld(MALIBU);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    let onCitizensCb: ((packet: OwaCitizensPacket) => void) | null = null;
    const sent: Record<string, unknown>[] = [];
    let canSend = true;
    const room: { join?(world: OwaWorldBaseline): void; decide?(result: ResidentDecision): void } = {};
    const session = createLivingCitySession({
      openWorld: { world: malibu, activity: { trafficCars: [] } } as unknown as Parameters<typeof createLivingCitySession>[0]['openWorld'],
      stage: { scene, camera, compile: async () => undefined } as unknown as Parameters<typeof createLivingCitySession>[0]['stage'],
      hudRoot: fakeDomElement() as unknown as HTMLElement,
      atmosphere: { setClockAnchor: () => undefined } as unknown as Parameters<typeof createLivingCitySession>[0]['atmosphere'],
      net: {
        state: 'online' as const,
        onWorld: (handler: (world: OwaWorldBaseline) => void) => { room.join = handler; },
        onResident: (handler: (result: ResidentDecision) => void) => { room.decide = handler; },
        onEvent: () => undefined,
        onCitizens: (cb: (packet: OwaCitizensPacket) => void) => { onCitizensCb = cb; },
        sendEvent: (evt: Record<string, unknown>) => { if (!canSend) return false; sent.push(evt); return true; },
      } as unknown as Parameters<typeof createLivingCitySession>[0]['net'],
      audio: { play: () => undefined },
    });

    assert.ok(onCitizensCb);
    const emit = onCitizensCb as (packet: OwaCitizensPacket) => void;
    const packet = {
      minute: 500,
      list: [
        encodeCitizenTuple({
          id: 71, phase: 'walking-to-work', x: 10, z: 20, yaw: 0, speed: 1.4,
          paint: 0x3b4d6b, moodTag: 'calm', energy: 80, stress: 10, aggression: 5,
          inVehicle: false, braking: false, wrecked: false, walking: true, delayMinutes: 0,
        }),
        encodeCitizenTuple({
          id: 72, phase: 'walking-to-work', x: 18, z: 20, yaw: 0, speed: 1.4,
          paint: 0x3b4d6b, moodTag: 'calm', energy: 80, stress: 10, aggression: 5,
          inVehicle: false, braking: false, wrecked: false, walking: true, delayMinutes: 0,
        }),
      ],
    };
    emit(packet);

    const hit = session.handlePlayerWalkerShot({ x: 4, y: 1.65, z: 20 }, { x: 1, y: 0, z: 0 }, 20, 90);
    assert.ok(hit && hit.killed);
    assert.equal(sent.length, 1);
    assert.equal(sent[0]?.['k'], 'cit');
    assert.equal(sent[0]?.['id'], 71);
    assert.ok(typeof sent[0]?.['ivx'] === 'number' && Math.hypot(Number(sent[0]?.['ivx'] ?? 0), Number(sent[0]?.['ivz'] ?? 0)) > 1.5);

    const scared = session.panicWalkersNear(10, 20, 28);
    assert.ok(scared >= 1);
    assert.equal(session.activity.sim.memories.size, 0);
    assert.ok(room.join && room.decide);
    room.join({ layout: propLayout(malibu), props: [], deaths: [{ id: 71, status: 'home', vx: 0, vz: 0 }] });
    emit(packet);
    const resident = session.handlePlayerWalkerShot({ x: 4, y: 1.65, z: 20 }, { x: 1, y: 0, z: 0 }, 20, 90, 'ar');
    assert.ok(resident?.relayed && resident.citizenId === 72);
    assert.equal(sent.at(-1)?.['k'], 'shot');
    assert.equal(sent.at(-1)?.['resident'], 72);
    room.decide({ id: 72, status: 'alive', vx: 0, vz: 0 });
    assert.deepEqual([...session.activity.sim.deceased], [[71, 'home']]);
    emit(packet);
    canSend = false;
    const failed = session.handlePlayerWalkerShot({ x: 4, y: 1.65, z: 20 }, { x: 1, y: 0, z: 0 }, 20, 90, 'ar');
    assert.equal(failed?.citizenId, 72);
    assert.equal(failed?.relayed, false);
    assert.equal(failed?.killed, false);
    assert.equal(failed?.headshot, false);
    assert.equal(failed?.damage, 0);
    assert.deepEqual([...session.activity.sim.deceased], [[71, 'home']]);
    room.join({ layout: propLayout(malibu), props: [], deaths: [] });
    assert.equal(session.activity.sim.deceased.size, 0);
    session.dispose();
  } finally {
    (globalThis as { document?: unknown }).document = prevDoc;
  }
});

test('citizens and drivers share one voice: a shocked walker is not talked over by an impatient driver', () => {
  const page = globalThis as { document?: unknown }, before = page.document;
  page.document = { createElement: () => fakeDomElement() };
  try {
    type Deps = Parameters<typeof createLivingCitySession>[0];
    let deliver: ((packet: OwaCitizensPacket) => void) | null = null;
    const heard: string[] = [];
    const session = createLivingCitySession({
      openWorld: { world: buildWorld(MALIBU), activity: { trafficCars: [] } } as unknown as Deps['openWorld'],
      stage: { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), compile: async () => undefined } as unknown as Deps['stage'],
      hudRoot: fakeDomElement() as unknown as HTMLElement,
      atmosphere: { setClockAnchor: () => undefined } as unknown as Deps['atmosphere'],
      net: {
        state: 'online' as const, onWorld: () => undefined, onEvent: () => undefined, sendEvent: () => true,
        onCitizens: (receive: (packet: OwaCitizensPacket) => void) => { deliver = receive; },
      } as unknown as Deps['net'],
      audio: { play: (sound) => { heard.push(sound); }, say: (url, _sound, onStart) => { heard.push(url); onStart(); } },
    });
    const emit = deliver as unknown as (packet: OwaCitizensPacket) => void;
    const crowd = [71, 72, 73, 74, 75, 76].map((id, i) => encodeCitizenTuple({
      id, phase: 'walking-to-work', x: 100 + i, z: 56, yaw: 0, speed: 1.4, paint: 0x3b4d6b, moodTag: 'calm', energy: 80, stress: 10, aggression: 5,
      inVehicle: false, braking: false, wrecked: false, walking: true, delayMinutes: 0,
    }));
    const horns = [{ x: 104, z: 50, aggressive: false }];
    const step = (elapsed: number) => session.stepAndDraw({
      worldTime: { totalMinutes: 800, minuteOfDay: 800, hour: 13, minute: 20, dayIndex: 0, dayOfWeek: 0, dayName: 'Mon', isWeekday: true, phase: 'day' },
      daylight: 1, elapsed, dt: 1 / 60, focusX: 100, focusZ: 50, heroX: 100, heroZ: 50, heroSpeed: 0, isDriving: true, remotes: [], rightX: 1, rightZ: 0,
    });
    emit({ minute: 800, list: crowd });
    step(1);
    heard.length = 0;
    step(5);
    emit({ minute: 800, list: crowd, horns });
    step(8);
    session.panicWalkersNear(100, 50);
    emit({ minute: 800, list: crowd, horns });
    const shouts = heard.filter((sound) => sound.startsWith('audio/npc/'));
    assert.equal(shouts.length, 1, heard.join(' '));
    assert.ok(heard.indexOf('horn-double') > heard.indexOf(shouts[0] ?? ''));
    assert.ok(heard.every((sound) => !sound.startsWith('driver-')));
    step(12);
    emit({ minute: 800, list: crowd, horns });
    assert.equal(heard.at(-1), 'driver-0');
    session.dispose();
  } finally {
    page.document = before;
  }
});
