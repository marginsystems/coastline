import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCoastlineSim } from '../sim/game.ts';
import { MOVE } from '../sim/player.ts';
import {
  compassBearing,
  dispatchSimEvents,
  formatDriftBankedToast,
  formatDriftFailedToast,
  formatSupplyDropToast,
  type SimEventSink,
} from './sim-events.ts';

test('compassBearing matches Malibu north=-Z orientation and formatSupplyDropToast includes distance, direction, and payout', () => {
  assert.equal(compassBearing(0, -100), 'N');
  assert.equal(compassBearing(100, -100), 'NE');
  assert.equal(compassBearing(100, 0), 'E');
  assert.equal(compassBearing(0, 100), 'S');
  assert.equal(compassBearing(-100, 0), 'W');
  assert.equal(compassBearing(-100, -100), 'NW');

  assert.equal(formatSupplyDropToast('launched', 0, 200, 0, 0), 'Supply Drop incoming  ·  200m N');
  assert.equal(formatSupplyDropToast('landed', 0, 0, 100, 0), 'Supply Drop landed  ·  100m E  ·  $250');
});

test('drift banked and failed formatters surface NEW BEST above threshold and suppress tiny scrapes', () => {
  assert.equal(formatDriftBankedToast(240, 60, true), '+240  ·  +$60');
  assert.equal(formatDriftBankedToast(1800, 450, true), '+1,800  ·  NEW BEST  ·  +$450');
  assert.equal(formatDriftBankedToast(1200, 0, false), '+1,200');
  assert.equal(formatDriftFailedToast(45), null);
  assert.equal(formatDriftFailedToast(1450), 'Drift lost  ·  -1,450 PTS');
});

test('dispatchSimEvents snaps chase camera after vehicle-reset and resets aim pitch/freelook on exit-vehicle', () => {
  const sim = createCoastlineSim({ seed: 7 });
  const veh = sim.vehicles[0];
  assert.ok(veh);
  const human = sim.primaryHuman();
  human.player.yaw = 0.85;
  human.player.pitch = MOVE.exitPitch;

  let snappedCar: unknown = null;
  let resetRideCount = 0;
  let doorPlayed = false;
  const toasts: string[] = [];
  const sounds: string[] = [];
  const controls = { yaw: 0, pitch: 1.1, freeLookYaw: 0.4, freeLookPitch: -0.3 };

  const sink = {
    sim,
    controls,
    audio: { play(name: string) { sounds.push(name); } },
    combatSfx: { playDoor() { doorPlayed = true; } },
    hud: { toast(msg: string) { toasts.push(msg); } },
    cameraRig: { snapCar(car: unknown) { snappedCar = car; } },
    onVehicleReset() { resetRideCount++; },
  } as unknown as SimEventSink;

  dispatchSimEvents(
    [
      { kind: 'vehicle-reset', actorId: 1, vehicleId: veh.id },
      { kind: 'exit-vehicle', actorId: 1, vehicleId: veh.id },
    ],
    sink,
  );

  assert.equal(snappedCar, veh.car);
  assert.equal(resetRideCount, 1);
  assert.ok(sounds.includes('ui-click'));
  assert.ok(toasts.includes('Coupe reset to road'));
  assert.equal(doorPlayed, true);
  assert.equal(controls.yaw, human.player.yaw);
  assert.equal(controls.pitch, MOVE.exitPitch);
  assert.equal(controls.freeLookYaw, 0);
  assert.equal(controls.freeLookPitch, 0);
});

test('traffic damage uses the car identity across different impact positions', () => {
  const trafficCars = [{ x: 0, y: 0, z: 8 }, { x: 2, y: 0, z: 9 }];
  const impacts = [{ index: 0, x: 0.4 }, { index: 0, x: 0.6 }, { index: 1, x: 0.6 }];
  const labels: string[] = [];
  const sink = {
    sim: createCoastlineSim({ seed: 7 }),
    rigPool: { getOrCreate: () => ({ muzzleWorld() {} }) },
    activity: { trafficCars, shootTraffic: () => ({ ...impacts.shift(), y: 1, z: 8, destroyed: false }) },
    fx: { spawnTracer() {}, spawnImpactSparks() {} },
    combatSfx: { playVehicleHit() {} },
    damageNumbers: {
      spawn(key: string, _x: number, _y: number, _z: number, _damage: number, _tier: string, anchor: unknown) {
        assert.equal(anchor, trafficCars[labels.length < 2 ? 0 : 1]);
        labels.push(key);
      },
    },
  } as unknown as SimEventSink;
  const shot = {
    kind: 'shot', actorId: 1, weapon: 'shotgun', ox: 0, oy: 1, oz: 0, tx: 0, ty: 1, tz: 30,
    hitActorId: null, headshot: false, impact: 'range', hitStorefront: false,
  } as const;
  dispatchSimEvents([shot, shot, shot], sink);
  assert.deepEqual(labels, ['traffic-0', 'traffic-0', 'traffic-1']);
});
