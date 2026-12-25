import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { roadPointAt } from '../../../sim/world/roads.ts';
import { townCrossings } from '../../../sim/world/town.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { PlanarReflection } from '../../render/reflection.ts';
import { buildRoads, ROAD_SURFACES } from './road-surfaces.ts';
import { STREET_EDGE } from './town-curbs.ts';

const canvas = new Proxy({}, {
  get: (_target, key) => {
    if (key === 'canvas') return {};
    if (key === 'measureText') return () => ({ width: 10 });
    if (key === 'createLinearGradient' || key === 'createRadialGradient' || key === 'createPattern') return () => ({ addColorStop: () => undefined });
    if (key === 'getImageData' || key === 'createImageData') {
      return (_x: number, _y: number, width = 4, height = 4) => ({ data: new Uint8ClampedArray(Math.max(1, width * height * 4)), width, height });
    }
    return () => undefined;
  },
  set: () => true,
});
const fakeElement = (): object => ({
  width: 1, height: 1, style: {}, getContext: () => canvas, toDataURL: () => '',
  addEventListener: () => undefined, removeEventListener: () => undefined, setAttribute: () => undefined,
});

function triangleCentroidsNearRoad(meshes: readonly THREE.Mesh[], px: number, pz: number, nx: number, nz: number, tx: number, tz: number, halfAlong: number, halfAcross: number): number[] {
  const laterals: number[] = [];
  for (const mesh of meshes) {
    const pos = mesh.geometry.getAttribute('position');
    const idx = mesh.geometry.index;
    if (!pos || !idx) continue;
    for (let i = 0; i < idx.count; i += 3) {
      const a = idx.getX(i), b = idx.getX(i + 1), c = idx.getX(i + 2);
      const cx = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3 - px;
      const cz = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3 - pz;
      const along = Math.abs(cx * tx + cz * tz);
      const across = cx * nx + cz * nz;
      if (along <= halfAlong && Math.abs(across) <= halfAcross) laterals.push(across);
    }
  }
  return laterals;
}

function meshesNamed(group: THREE.Object3D, name: string): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj.name === name) out.push(obj);
  });
  return out;
}

test('two-way town grid streets use paired double yellow centerlines with raised markers while keeping crossings and pier clear', () => {
  const prevDoc = (globalThis as { document?: unknown }).document;
  (globalThis as { document?: unknown }).document = { createElement: fakeElement, createElementNS: fakeElement };
  try {
    const world = buildWorld(MALIBU);
    const crossings = townCrossings(world);
    const roads = buildRoads(world, new PlanarReflection(1), crossings);
    const white = meshesNamed(roads.group, 'Malibu white lines');
    const yellow = meshesNamed(roads.group, 'Malibu yellow lines');
    const markerGroup = roads.group.getObjectByName('Raised pavement markers');
    assert.ok(white.length > 0 && yellow.length > 0 && markerGroup instanceof THREE.Group);

    const sidewalks = meshesNamed(roads.group, 'Malibu sidewalks and garage aprons');
    const curbs = meshesNamed(roads.group, 'Malibu rolled concrete curbs');
    const gutters = meshesNamed(roads.group, 'Malibu American concrete gutter pans');
    const asphalt = meshesNamed(roads.group, 'Malibu asphalt');
    assert.ok(sidewalks.length > 1 && curbs.length > 1 && gutters.length > 1 && asphalt.length > 1);
    for (const set of [sidewalks, curbs, gutters, asphalt]) {
      const sharedMat = set[0]?.material;
      assert.ok(sharedMat);
      for (const m of set) {
        assert.equal(m.material, sharedMat);
        assert.ok(m.geometry.boundingSphere && m.geometry.boundingSphere.radius > 0);
        assert.equal(m.receiveShadow, true);
      }
    }

    const markerPos: THREE.Vector3[] = [];
    const m = new THREE.Matrix4();
    for (const child of markerGroup.children) {
      if (!(child instanceof THREE.InstancedMesh)) continue;
      for (let i = 0; i < child.count; i++) {
        child.getMatrixAt(i, m);
        markerPos.push(new THREE.Vector3().setFromMatrixPosition(m));
      }
    }
    assert.ok(markerPos.length > 1000, `expected raised markers across highway, canyon and town streets, got ${markerPos.length}`);

    for (const roadId of ['avenue-0', 'street-320', 'harbor'] as const) {
      const road = world.roads.find((r) => r.id === roadId);
      assert.ok(road);
      const mid = roadPointAt(road, road.length * 0.43);
      const whiteCenter = triangleCentroidsNearRoad(white, mid.x, mid.z, mid.nx, mid.nz, mid.tx, mid.tz, 12, 1.0);
      assert.equal(whiteCenter.length, 0, `${roadId} must not have white centerline stripes`);
      const edgeLines = triangleCentroidsNearRoad(white, mid.x, mid.z, mid.nx, mid.nz, mid.tx, mid.tz, 12, road.halfWidth);
      assert.ok(edgeLines.length > 0 && edgeLines.every((l) => Math.abs(l) + ROAD_SURFACES.lineWidth / 2 < road.halfWidth - STREET_EDGE.gutterWidth), `${roadId} edge lines must stay on the asphalt, clear of the gutter and its drains`);
      const yellowCenter = triangleCentroidsNearRoad(yellow, mid.x, mid.z, mid.nx, mid.nz, mid.tx, mid.tz, 12, 1.0);
      assert.ok(yellowCenter.some((l) => l > ROAD_SURFACES.centreGap && l < ROAD_SURFACES.centreGap + ROAD_SURFACES.lineWidth), `${roadId} needs positive yellow stripe`);
      assert.ok(yellowCenter.some((l) => l < -ROAD_SURFACES.centreGap && l > -(ROAD_SURFACES.centreGap + ROAD_SURFACES.lineWidth)), `${roadId} needs negative yellow stripe`);
      assert.ok(yellowCenter.every((l) => Math.abs(l) >= ROAD_SURFACES.centreGap - 0.01), `${roadId} must preserve the recessed gap between yellow stripes`);
      const roadMarkers = markerPos.filter((p) => {
        const dx = p.x - mid.x, dz = p.z - mid.z;
        const along = Math.abs(dx * mid.tx + dz * mid.tz);
        const across = Math.abs(dx * mid.nx + dz * mid.nz);
        return along <= 30 && across <= ROAD_SURFACES.centreGap;
      });
      assert.ok(roadMarkers.length > 0, `${roadId} should place raised markers inside the center yellow gap`);
    }

    const crossing = crossings.find((c) => c.road.kind === 'street');
    assert.ok(crossing);
    const crossPt = roadPointAt(crossing.road, crossing.s);
    const yellowInCrossing = triangleCentroidsNearRoad(yellow, crossPt.x, crossPt.z, crossPt.nx, crossPt.nz, crossPt.tx, crossPt.tz, 1.2, 1.0);
    assert.equal(yellowInCrossing.length, 0, 'crosswalk band must stay clear of yellow centerlines');

    const pier = world.roads.find((r) => r.kind === 'pier');
    assert.ok(pier);
    const pierPt = roadPointAt(pier, pier.length * 0.5);
    assert.equal(triangleCentroidsNearRoad(yellow, pierPt.x, pierPt.z, pierPt.nx, pierPt.nz, pierPt.tx, pierPt.tz, 20, pier.halfWidth).length, 0);
  } finally {
    (globalThis as { document?: unknown }).document = prevDoc;
  }
});
