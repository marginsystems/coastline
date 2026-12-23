import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { parseGarageCosmetics } from '../../sim/garage-cosmetics.ts';
import { PLAYER_VEHICLES, type PlayerVehicleId } from '../../sim/vehicle-catalog.ts';
import type { CarModelOptions, CarVisual } from './car-model.ts';
import { carModelOptionsFor, createHeroCarManager, isPromotableVehicleKind, streetCarModelOptionsFor } from './hero-car-manager.ts';

function stubCarVisual(name: string): CarVisual & {
  lastPaint: string | null;
  lastSpoiler: boolean;
  lastUnderglow: boolean;
  placed: [number, number, number] | null;
} {
  const root = new THREE.Group();
  root.name = name;
  const visual = {
    root,
    overlays: [],
    damage: { repair() {}, update() {}, bind() {} } as unknown as CarVisual['damage'],
    wheels: [],
    exhausts: [],
    debrisColours: [],
    lastPaint: null as string | null,
    lastSpoiler: false,
    lastUnderglow: false,
    placed: null as [number, number, number] | null,
    update() {},
    resetRide() {},
    place(x: number, z: number, yaw: number) {
      visual.placed = [x, z, yaw];
      root.position.set(x, root.position.y, z);
      root.rotation.y = yaw;
    },
    localToWorld(_x: number, _y: number, _z: number, out: THREE.Vector3) { return out; },
    hoodCameraWorld(out: THREE.Vector3) { return out; },
    updateDriverDoor() {},
    setPaint(id: string) { visual.lastPaint = id; },
    setUnderglow(_hex: number, active: boolean) { visual.lastUnderglow = active; },
    setRimFinish() {},
    setWindowTint() {},
    setHeadlightTint() {},
    setHeadlightsOff() {},
    setCarbonSpoiler(fitted: boolean) { visual.lastSpoiler = fitted; },
    setCoastFallback() {},
    setReflectionProbe() {},
    setDaylight() {},
    setEnvironmentLight() {},
    setWrecked() {},
  };
  return visual;
}

test('carModelOptionsFor maps each vehicle class URL, hood mount, and footprint scales accurately', () => {
  const coupeOpts = carModelOptionsFor('coupe');
  assert.equal(coupeOpts.url, PLAYER_VEHICLES.coupe.modelUrl);
  assert.equal(coupeOpts.footprintScaleX, 1);
  assert.equal(coupeOpts.footprintScaleZ, 1);
  assert.equal(coupeOpts.headlampYOffset, 0);

  const suvOpts = carModelOptionsFor('suv');
  assert.equal(suvOpts.url, PLAYER_VEHICLES.suv.modelUrl);
  assert.ok((suvOpts.footprintScaleX ?? 0) > 1.01);
  assert.ok((suvOpts.footprintScaleZ ?? 0) > 1.05);
  assert.ok((suvOpts.headlampYOffset ?? 0) > 0.2);

  const supercarOpts = carModelOptionsFor('supercar');
  assert.equal(supercarOpts.url, PLAYER_VEHICLES.supercar.modelUrl);
  assert.ok((supercarOpts.footprintScaleX ?? 0) > 1.05);
});

test('createHeroCarManager swaps scene roots cleanly, re-applies cosmetics, and drops stale async loads', async () => {
  const scene = new THREE.Scene();
  const coupe = stubCarVisual('coupe');
  scene.add(coupe.root);

  const created = new Map<PlayerVehicleId, ReturnType<typeof stubCarVisual>>();
  const resolvers = new Map<string, (v: CarVisual) => void>();
  const prepared: string[] = [];

  const mgr = createHeroCarManager({
    scene,
    initialCoupe: coupe,
    onPrepareRoot: (root) => prepared.push(root.name),
    loadModel: (_paint, _refl, opts: CarModelOptions) => new Promise((resolve) => {
      const id = (Object.keys(PLAYER_VEHICLES) as PlayerVehicleId[]).find((k) => PLAYER_VEHICLES[k].modelUrl === opts.url) ?? 'gt';
      const v = stubCarVisual(id);
      created.set(id, v);
      resolvers.set(id, resolve);
    }),
  });

  const cosmetics = { ...parseGarageCosmetics(null), paint: 'red' as const, underglow: 'cyan' as const };
  mgr.applyCosmetics(cosmetics, true, false);
  mgr.setCarbonSpoiler(true);

  const pGt = mgr.select('gt', () => ({ x: 10, y: 2, z: 30, yaw: 0.5 }));
  const pSuv = mgr.select('suv', () => ({ x: 12, y: 3, z: 35, yaw: 1.1 }));

  const suvStub = created.get('suv');
  const gtStub = created.get('gt');
  assert.ok(suvStub && gtStub);

  resolvers.get('suv')?.(suvStub);
  const resSuv = await pSuv;
  assert.equal(resSuv, suvStub);
  assert.equal(mgr.activeId, 'suv');
  assert.equal(mgr.current, suvStub);
  assert.equal(scene.children.includes(suvStub.root), true);
  assert.equal(scene.children.includes(coupe.root), false);
  assert.equal(suvStub.lastPaint, 'red');
  assert.equal(suvStub.lastSpoiler, true);
  assert.equal(suvStub.lastUnderglow, true);
  assert.deepEqual(suvStub.placed, [12, 35, 1.1]);
  assert.equal(suvStub.root.position.y, 3);

  resolvers.get('gt')?.(gtStub);
  const resGt = await pGt;
  assert.equal(resGt, null);
  assert.equal(mgr.activeId, 'suv');
  assert.equal(scene.children.includes(gtStub.root), false);
  assert.equal(scene.children.length, 1);
  assert.deepEqual(prepared.sort(), ['gt', 'suv']);

  await mgr.select('gt', () => ({ x: 20, y: 1, z: 40, yaw: 0.2 }));
  assert.equal(mgr.activeId, 'gt');
  assert.equal(scene.children.length, 1);
  assert.equal(scene.children.includes(gtStub.root), true);
});

test('createHeroCarManager keeps visible SpotLight and PointLight counts invariant across special swaps and hidden traffic drives', async () => {
  const scene = new THREE.Scene();
  const coupe = stubCarVisual('coupe');
  for (let i = 0; i < 2; i++) {
    const spot = new THREE.SpotLight(0xffffff, 10);
    coupe.root.add(spot, spot.target);
  }
  for (let i = 0; i < 3; i++) {
    coupe.root.add(new THREE.PointLight(0xffffff, 1));
  }
  scene.add(coupe.root);

  const visibleLights = () => {
    let spots = 0;
    let points = 0;
    const walk = (node: THREE.Object3D): void => {
      if (!node.visible) return;
      if (node instanceof THREE.SpotLight) spots += 1;
      else if (node instanceof THREE.PointLight) points += 1;
      for (const child of node.children) walk(child);
    };
    walk(scene);
    return { spots, points };
  };

  const mgr = createHeroCarManager({ scene, initialCoupe: coupe });
  assert.deepEqual(visibleLights(), { spots: 2, points: 3 });

  const jetPromise = mgr.select('jet', () => ({ x: 0, y: 0, z: 0, yaw: 0 }));
  assert.deepEqual(visibleLights(), { spots: 2, points: 3 });
  await jetPromise;
  assert.equal(mgr.activeId, 'jet');
  assert.deepEqual(visibleLights(), { spots: 2, points: 3 });

  const ufoPromise = mgr.select('ufo', () => ({ x: 5, y: 2, z: 5, yaw: 0 }));
  assert.equal(mgr.activeId, 'ufo', 'subsequent special vehicles attach synchronously once factory is cached');
  await ufoPromise;
  assert.deepEqual(visibleLights(), { spots: 2, points: 3 });

  mgr.setVisible(false);
  assert.deepEqual(visibleLights(), { spots: 2, points: 3 });

  mgr.setVisible(true);
  await mgr.select('coupe', () => ({ x: 10, y: 0, z: 10, yaw: 0 }));
  assert.deepEqual(visibleLights(), { spots: 2, points: 3 });
});

test('createHeroCarManager promotes hijacked sedan and cruiser visuals with street model options', async () => {
  assert.equal(isPromotableVehicleKind('sedan'), true);
  assert.equal(isPromotableVehicleKind('cruiser'), true);
  assert.equal(isPromotableVehicleKind('ambulance'), false);
  const sedanOpts = streetCarModelOptionsFor('sedan');
  const cruiserOpts = streetCarModelOptionsFor('cruiser');
  assert.equal(sedanOpts.url, 'models/traffic/sedan.glb');
  assert.equal(sedanOpts.lightbar, false);
  assert.equal(cruiserOpts.url, 'models/traffic/police.glb');
  assert.equal(cruiserOpts.lightbar, true);

  const scene = new THREE.Scene();
  const coupe = stubCarVisual('coupe');
  scene.add(coupe.root);
  const loadedUrls: string[] = [];
  const mgr = createHeroCarManager({
    scene,
    initialCoupe: coupe,
    loadModel: async (_paint, _refl, opts: CarModelOptions) => {
      loadedUrls.push(opts.url ?? '');
      return stubCarVisual(opts.lightbar ? 'cruiser' : 'sedan');
    },
  });
  const cosmetics = { ...parseGarageCosmetics(null), paint: 'red' as const, underglow: 'cyan' as const };
  mgr.applyCosmetics(cosmetics, true, false);
  const sedan = await mgr.select('sedan', () => ({ x: 3, y: 0, z: 9, yaw: 0.4 }));
  assert.ok(sedan);
  assert.equal(mgr.activeId, 'sedan');
  assert.equal((sedan as ReturnType<typeof stubCarVisual>).lastPaint, null);
  assert.equal((sedan as ReturnType<typeof stubCarVisual>).lastUnderglow, false);

  const cruiser = await mgr.select('cruiser', () => ({ x: 6, y: 0, z: 12, yaw: 0.8 }));
  assert.ok(cruiser);
  assert.equal(mgr.activeId, 'cruiser');
  assert.deepEqual(loadedUrls, ['models/traffic/sedan.glb', 'models/traffic/police.glb']);
});

test('a taken car is compiled with its lights off before it replaces the car on screen', async () => {
  const scene = new THREE.Scene();
  const coupe = stubCarVisual('coupe'), sedan = stubCarVisual('sedan');
  const lamp = new THREE.SpotLight(0xffffff, 10), unlit = new THREE.PointLight(0xffffff, 1);
  unlit.visible = false;
  sedan.root.add(lamp, unlit);
  scene.add(coupe.root);
  let compiled = (): void => undefined;
  const seen: { readonly root: THREE.Object3D; readonly lamp: boolean; readonly attached: boolean }[] = [];
  const mgr = createHeroCarManager({
    scene,
    initialCoupe: coupe,
    loadModel: async () => sedan,
    compile: (root) => {
      seen.push({ root, lamp: lamp.visible, attached: root.parent !== null });
      return new Promise<void>((resolve) => { compiled = resolve; });
    },
  });
  const swap = mgr.select('sedan', () => ({ x: 3, y: 0, z: 9, yaw: 0.4 }));
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(seen, [{ root: sedan.root, lamp: false, attached: false }]);
  assert.equal(mgr.activeId, 'coupe');
  assert.equal(coupe.root.visible, true);
  compiled();
  assert.equal(await swap, sedan);
  assert.equal(mgr.activeId, 'sedan');
  assert.equal(lamp.visible, true);
  assert.equal(unlit.visible, false);
});

test('a taken car still appears when compiling it fails', async (t) => {
  t.mock.method(console, 'error', () => undefined);
  const scene = new THREE.Scene(), coupe = stubCarVisual('coupe'), sedan = stubCarVisual('sedan');
  scene.add(coupe.root);
  const mgr = createHeroCarManager({ scene, initialCoupe: coupe, loadModel: async () => sedan, compile: () => Promise.reject(new Error('lost context')) });
  assert.equal(await mgr.select('sedan'), sedan);
  assert.equal(mgr.activeId, 'sedan');
});

test('a garage swap does not wait for compiling, because nothing else draws that car meanwhile', async () => {
  const scene = new THREE.Scene(), coupe = stubCarVisual('coupe'), gt = stubCarVisual('gt');
  scene.add(coupe.root);
  const mgr = createHeroCarManager({ scene, initialCoupe: coupe, loadModel: async () => gt, compile: () => new Promise<void>(() => undefined) });
  assert.equal(await mgr.select('gt'), gt);
  assert.equal(mgr.activeId, 'gt');
});
