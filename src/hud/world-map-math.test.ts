import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createWorld } from '../../sim/world.ts';
import {
  WORLD_MAP,
  buildMapPois,
  clampMapCenter,
  describeCustomPin,
  estimateEtaSeconds,
  findClosestPoi,
  fitMapRoute,
  formatDriveEta,
  formatMapDistance,
  mapPixelToWorld,
  matchesMapFilter,
  playerMapHeadingRadians,
  worldToMapPixel,
  type MapViewState,
} from './world-map-math.ts';

test('route overview keeps the player, pin and detours clear of map controls across aspect ratios', () => {
  const route = [[-1420, 120], [1440, -150], [0, 300]] as const;
  const frame = { x: 60, z: -710, pinX: 220, pinZ: 880, route };
  const points = [[frame.x, frame.z], [frame.pinX, frame.pinZ], ...route] as const;
  for (const [width, height, bottom] of [[840, 678, 36], [350, 425, 0], [590, 240, 0]] as const) {
    const view = { centerX: 840, centerZ: -450, zoom: 4, width, height, worldSpanX: 3220, worldSpanZ: 1900 };
    const insets = { left: 48, top: 48, bottom };
    const fit = fitMapRoute(view, frame, insets);
    assert.ok(fit);
    const pad = WORLD_MAP.routePaddingPx - 1e-6;
    for (const [wx, wz] of points) {
      const { x, y } = worldToMapPixel(wx, wz, fit);
      assert.ok(x >= insets.left + pad && x <= width - pad);
      assert.ok(y >= insets.top + pad && y <= height - bottom - pad);
    }
    assert.deepEqual(fitMapRoute(fit, frame, insets), fit);
  }
});

test('route overview caps local zoom and needs a pin, even when the player is on the target', () => {
  const view = { centerX: 0, centerZ: 0, zoom: 1, width: 480, height: 320, worldSpanX: 3220, worldSpanZ: 1900 };
  const frame = { x: 700, z: 760, pinX: 700, pinZ: 760, route: null };
  const insets = { left: 48, top: 48, bottom: 0 };
  const fit = fitMapRoute(view, frame, insets);
  assert.ok(fit);
  assert.equal(fit.zoom, WORLD_MAP.maxZoom);
  const point = worldToMapPixel(frame.x, frame.z, fit);
  assert.ok(Math.abs(point.x - 264) < 1e-6 && Math.abs(point.y - 184) < 1e-6);
  assert.equal(fitMapRoute(view, { ...frame, pinX: null, pinZ: null }, insets), null);
});

test('drive time rounds into minutes without dangling zeros', () => {
  const speed = WORLD_MAP.driveEtaSpeedMps;
  assert.equal(formatDriveEta(speed * 59), '59 sec');
  assert.equal(formatDriveEta(speed * 59.6), '1 min');
  assert.equal(formatDriveEta(speed * 124), '2 min 4 sec');
});

test('worldToMapPixel and mapPixelToWorld invert cleanly across zoom levels and offsets', () => {
  const view: MapViewState = {
    centerX: 140,
    centerZ: -85,
    zoom: 2.4,
    width: 800,
    height: 600,
    worldSpanX: 2400,
    worldSpanZ: 1800,
  };
  for (const [wx, wz] of [[140, -85], [0, 0], [-420, 310], [680, 740]] as const) {
    const px = worldToMapPixel(wx, wz, view);
    const back = mapPixelToWorld(px.x, px.y, view);
    assert.ok(Math.abs(back.x - wx) < 1e-6);
    assert.ok(Math.abs(back.z - wz) < 1e-6);
  }
  const clamped = clampMapCenter(99999, -99999, { minX: -1000, maxX: 1000, minZ: -800, maxZ: 800 });
  assert.ok(clamped.x <= 1200 && clamped.z >= -1000);
});

test('playerMapHeadingRadians aligns arrow tip with cardinal world headings', () => {
  const tipAfterRotate = (yaw: number): readonly [number, number] => {
    const a = playerMapHeadingRadians(yaw);
    return [Math.sin(a), -Math.cos(a)];
  };
  const [sx, sy] = tipAfterRotate(0);
  assert.ok(Math.abs(sx) < 1e-6 && Math.abs(sy - 1) < 1e-6, 'yaw=0 faces +Z (down)');
  const [ex, ey] = tipAfterRotate(Math.PI / 2);
  assert.ok(Math.abs(ex - 1) < 1e-6 && Math.abs(ey) < 1e-6, 'yaw=+PI/2 faces +X (right)');
  const [nx, ny] = tipAfterRotate(Math.PI);
  assert.ok(Math.abs(nx) < 1e-6 && Math.abs(ny + 1) < 1e-6, 'yaw=PI faces -Z (up)');
  const [wx, wy] = tipAfterRotate(-Math.PI / 2);
  assert.ok(Math.abs(wx + 1) < 1e-6 && Math.abs(wy) < 1e-6, 'yaw=-PI/2 faces -X (left)');
});

test('buildMapPois populates garages, hospitals, landmarks, and events with snap and filter matching', () => {
  const world = createWorld();
  const pois = buildMapPois(world.malibu);
  assert.ok(pois.some((p) => p.kind === 'garage'), 'includes Malibu garages');
  assert.ok(pois.some((p) => p.kind === 'hospital'), 'includes staffed Malibu hospitals');
  assert.ok(pois.some((p) => p.id === 'pier' && p.kind === 'landmark'), 'includes Malibu Pier');
  assert.ok(pois.some((p) => p.kind === 'drift') && pois.some((p) => p.kind === 'radar'), 'includes drift zones and speed traps');

  const pier = pois.find((p) => p.id === 'pier');
  assert.ok(pier);
  assert.equal(findClosestPoi(pois, pier.x + 8, pier.z - 6, 15)?.id, 'pier');
  assert.equal(findClosestPoi(pois, pier.x + 90, pier.z + 90, 15), null);

  assert.equal(matchesMapFilter('garage', 'garages'), true);
  assert.equal(matchesMapFilter('hospital', 'garages'), true);
  assert.equal(matchesMapFilter('drift', 'garages'), false);
  assert.equal(matchesMapFilter('drift', 'activities'), true);
  assert.equal(formatMapDistance(0), '0 m');
  assert.equal(formatMapDistance(42), '40 m');
  assert.equal(formatMapDistance(1460), '1.5 km');
  assert.ok(estimateEtaSeconds(260) >= 8 && estimateEtaSeconds(260) <= 12);
  assert.ok(describeCustomPin(world.malibu, 0, 220).startsWith('Pin · '));
});
