import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createCar, IDLE_INPUT } from '../../sim/car.ts';
import { createChassis } from '../../sim/chassis.ts';
import { createPlayerState } from '../../sim/player.ts';
import { buildTrack, COAST_HIGHWAY } from '../../sim/track.ts';
import { SPECIAL_VEHICLE_IDS } from '../../sim/vehicle-catalog.ts';
import type { RemoteActorView } from '../net-session.ts';
import { createRemoteVehicleFleet, type LocalParkedVehicle } from '../remote-vehicle-fleet.ts';
import { createHeroCarManager } from './hero-car-manager.ts';
import { createSpecialVehicleVisual } from './special-vehicles.ts';

test('procedural special vehicles build valid CarVisuals with working flames, wheels, and jet gear retraction', () => {
  const offsets = new Float32Array(4);
  const track = buildTrack(COAST_HIGHWAY);
  for (const kind of SPECIAL_VEHICLE_IDS) {
    const visual = createSpecialVehicleVisual(kind);
    assert.equal(visual.root.name, `special-${kind}`);
    let lightCount = 0;
    visual.root.traverse((obj) => {
      if (obj instanceof THREE.Light) lightCount += 1;
    });
    assert.equal(lightCount, 0, `${kind} must add zero THREE.Lights so scene shaders never recompile on summon`);
    assert.ok(visual.wheels.length >= 3);
    assert.ok(visual.exhausts.length >= 1);
    const car = createCar(track);
    car.structure = createChassis(kind);
    car.forwardSpeed = 35;
    car.speed = 35;
    car.boosting = true;
    visual.place(10, 20, 0.5);
    visual.setDaylight?.(0.2);
    visual.update(car, { ...IDLE_INPUT, throttle: 1, boost: true }, 30, 1 / 60, {
      grounded: kind !== 'jet',
      landingSpeed: 0,
      sport: false,
      offsets,
      kind,
    });
    const out = new THREE.Vector3();
    visual.hoodCameraWorld(out, false);
    assert.ok(Number.isFinite(out.x) && Number.isFinite(out.y) && Number.isFinite(out.z));
    visual.setWrecked?.(true);
    visual.setWrecked?.(false);
  }
});

test('HeroCarManager and RemoteVehicleFleet support Jet and meme rides synchronously without GLB fetches', async () => {
  const scene = new THREE.Scene();
  const coupe = createSpecialVehicleVisual('cart');
  scene.add(coupe.root);
  let glbLoads = 0;
  const mgr = createHeroCarManager({
    scene,
    initialCoupe: coupe,
    loadModel: async () => {
      glbLoads++;
      return coupe;
    },
  });

  const jetVis = await mgr.select('jet', () => ({ x: 5, y: 12, z: 30, yaw: 0.4 }));
  assert.ok(jetVis);
  assert.equal(mgr.activeId, 'jet');
  assert.equal(glbLoads, 0);

  const duckVis = await mgr.select('duck', () => ({ x: 8, y: 0, z: 40, yaw: 1.0 }));
  assert.ok(duckVis);
  assert.equal(mgr.activeId, 'duck');
  assert.equal(glbLoads, 0);

  const fleetScene = new THREE.Scene();
  const fleet = createRemoteVehicleFleet({
    scene: fleetScene,
    loadFleet: async () => {
      throw new Error('procedural special vehicles must not trigger GLB fleet load');
    },
  });
  assert.equal(fleet.handles('jet'), true);
  assert.equal(fleet.handles('ufo'), true);
  assert.equal(fleet.handles('duck'), true);
  assert.equal(fleet.handles('banana'), true);
  assert.equal(fleet.handles('cart'), true);
  assert.equal(fleet.handles('couch'), true);

  const parkedJet: LocalParkedVehicle = {
    id: 30001,
    kind: 'jet',
    paint: 'white',
    hp: 460,
    driverId: null,
    car: { x: 20, z: 40, yaw: 0, speed: 0, boosting: false },
    air: { y: 0, pitch: 0, roll: 0, airborne: false },
  };
  const cam = new THREE.PerspectiveCamera();
  fleet.update([], 1, cam, undefined, [parkedJet], null);
  assert.equal(fleetScene.children.length, 1);
  assert.equal(fleetScene.children[0]?.visible, true);

  const remotePlayer = createPlayerState(0, 40, 0, 0);
  remotePlayer.pitch = -0.1;
  const remoteJet: RemoteActorView = {
    id: 50,
    owaId: 'ace-50',
    name: 'Ace',
    paint: 'white',
    vehicleKind: 'jet',
    driving: true,
    vehicleId: null,
    speed: 95,
    steer: 0,
    weapon: null,
    crouched: false,
    ads: false,
    reloading: false,
    reloadProgress: 0,
    ragdoll: false,
    hammerActive: false,
    kills: 0,
    player: remotePlayer,
  };
  fleet.update([remoteJet], 1.1, cam, undefined, [], null);
  remotePlayer.yaw = 0.25;
  fleet.update([remoteJet], 1.25, cam, undefined, [], null);
  assert.ok(Math.abs(fleetScene.children[0]?.rotation.z ?? 0) > 0.05, 'turning remote Jet banks its wings');

  fleet.update([], 2, cam, undefined, [], null);
  assert.equal(fleetScene.children[0]?.visible, false);
  fleet.dispose();
});
