import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';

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
const element = (): object => ({
  width: 1, height: 1, style: {}, getContext: () => canvas, toDataURL: () => '',
  addEventListener: () => undefined, removeEventListener: () => undefined, setAttribute: () => undefined,
});
Object.assign(globalThis, { document: { createElement: element, createElementNS: element }, self: globalThis, window: globalThis });
process.on('unhandledRejection', () => undefined);
Object.assign(console, { warn: () => undefined, error: () => undefined });

const GROUND_BUILDERS = [
  'venue.ts', 'meadow-field.ts', 'venue-structures.ts', 'park-walks.ts', 'garden-trail.ts', 'garden-border.ts', 'palm-beds.ts', 'road-surfaces.ts', 'town-pavement.ts', 'town-streets.ts', 'red-curbs.ts', 'road-shoulders.ts', 'sand-drifts.ts', 'latigo-frontage.ts',
  'town-garages.ts', 'lush-grass.ts', 'grass-verge.ts', 'roadside-blooms.ts', 'setback-planting.ts', 'wall-bed.ts', 'town-planting.ts', 'beachfront.ts', 'town-buildings.ts', 'storefronts.ts', 'hill-outcrops.ts',
  'fallen-logs.ts', 'street-props.ts', 'delineators.ts', 'kelp-wrack.ts', 'town-viaduct.ts', 'trash-barrels.ts', 'beach-signs.ts',
  'city-lots.ts', 'city-lot-life.ts', 'grocery-lot.ts', 'grocery-store.ts', 'grocery-interior.ts', 'market-cart.ts', 'market-entrance.ts', 'prop-shadows.ts', 'gutter-life.ts', 'neon-street.ts', 'residences.ts', 'yard-life.ts', 'yard-borders.ts', 'lawn-blades.ts',
];
const GUARD_SURFACES = [
  'Malibu asphalt', 'Malibu white lines', 'Malibu yellow lines', 'Malibu sidewalks and garage aprons', 'Malibu red curb paint',
  'Malibu crossing paint', 'Malibu beach sand', 'Sand blown off the beach', 'Roadside aloe', 'Coastal shrub beds', 'Malibu grass field', 'Compacted park trail', 'Main Street garden walk', 'Main Street fescue and poppies', 'Mulch under Main Street palms', 'Malibu dirt road shoulders', 'Malibu pier deck', 'Malibu kelp wrack',
  'Pavement repair', 'Pavement tar', 'Pavement pothole', 'Pavement seam', 'Gutter runoff', 'Malibu neon spill', 'Mown front and back lawns', 'House drives and garden paths', 'Back yard pools', 'Back yard patios', 'Back yard gravel and mulch', 'City lot markings', 'City lot light pools',
];
const MOVING_SURFACES = ['fleet-view.ts', 'fleet-lamps.ts', 'pedestrian-view.ts'];

let built: Promise<THREE.Group> | undefined;
const sharedGround = (): Promise<THREE.Group> => built ??= malibuGround();

async function malibuGround(): Promise<THREE.Group> {
  const { buildWorld } = await import('../../../sim/world/world.ts');
  const { MALIBU } = await import('../../../sim/world/malibu.ts');
  const { townBridge, townCrossings } = await import('../../../sim/world/town.ts');
  const { PlanarReflection } = await import('../../render/reflection.ts');
  const venue = await import('./venue.ts');
  const world = buildWorld(MALIBU);
  const crossings = townCrossings(world);
  const ground = venue.buildGround(world);
  const shade = (await import('./prop-shadows.ts')).propShadows(world);
  shade.update(-7, 165);
  const gutters = (await import('./gutter-life.ts')).createGutterLife(world.scenery.sidewalk.street.drains);
  gutters.update(1, -2.7, 220, 0.68, 0.87);
  assert.ok(gutters.pools.count > 0);
  const grass = (await import('./lush-grass.ts')).buildLushGrass(world);
  const { townWeather } = await import('../../../sim/world/town-weather.ts');
  grass.update(-2.7, 220, 1, 1, townWeather(1), 576);
  const { planShopStreet } = await import('../../../sim/world/shopfronts.ts');
  const neon = (await import('./neon-street.ts')).buildNeonStreet(planShopStreet(world).units);
  neon.setNight(1, 0.0008);
  const shrubs = (await import('./coastal-shrubs.ts')).buildCoastalShrubs(world);
  shrubs.update(-2.7, 220, 1);
  const lotLife = (await import('./city-lot-life.ts')).buildCityLotLife(world);
  lotLife.update(-2.7, 220, 0);
  const bridge = townBridge(world);
  assert.ok(bridge);
  const streets = (await import('./town-streets.ts')).buildTownStreets(world, crossings, bridge);
  assert.equal(streets.shelter(bridge.x, 1, bridge.z), 1);
  assert.equal(streets.shelter(bridge.x, 7, bridge.z), 0);
  const pieces: THREE.Object3D[] = [
    lotLife.group, shrubs.group, neon.group,
    shade.mesh, gutters.pools,
    ground.group,
    (await import('./road-surfaces.ts')).buildRoads(world, new PlanarReflection(1), crossings).group,
    venue.buildHills(world, [], null).group,
    venue.buildRamps(world).group,
    streets.group,
    (await import('./red-curbs.ts')).buildRedCurbs(world, crossings).group,
    (await import('./road-shoulders.ts')).buildRoadShoulders(world),
    (await import('./latigo-frontage.ts')).buildLatigoFrontage(world).group,
    (await import('./town-garages.ts')).buildGarages(world).group,
    grass.group,
    (await import('./town-planting.ts')).buildTownPlanting(world).group,
    (await import('./beachfront.ts')).buildBeachfront(world, ground.sandHeight).group,
    (await import('./town-buildings.ts')).buildTownBuildings(world).group,
    (await import('./residences.ts')).buildResidences(world).group,
    (await import('./storefronts.ts')).buildStorefronts(world.storefronts).group,
    (await import('./hill-outcrops.ts')).buildHillOutcrops(world),
    (await import('./fallen-logs.ts')).buildFallenLogs(world).group,
    (await import('./street-props.ts')).buildHydrants(world).group,
    (await import('./delineators.ts')).buildDelineators(world),
    (await import('./trash-barrels.ts')).buildTrashBarrels(world, ground.sandHeight).group,
    (await import('./beach-signs.ts')).buildBeachSigns(world).group,
    (await import('./grocery-view.ts')).buildGrocery(world).group,
  ];
  const mulch = (await import('./palm-beds.ts')).palmBeds(world);
  assert.ok(mulch);
  pieces.push(mulch);
  const wear = (await import('./town-pavement.ts')).buildPavementWear(world.pavement, { value: 0 });
  const placed = new Map<THREE.InstancedMesh, Map<string, THREE.Matrix4>>();
  const matrix = new THREE.Matrix4();
  const far = 1e5;
  for (const defect of world.pavement.defects) {
    wear.update(defect.x + far, defect.z + far);
    wear.update(defect.x, defect.z);
    for (const child of wear.group.children) {
      if (!(child instanceof THREE.InstancedMesh)) continue;
      const seen = placed.get(child) ?? new Map<string, THREE.Matrix4>();
      placed.set(child, seen);
      for (let i = 0; i < child.count; i++) {
        child.getMatrixAt(i, matrix);
        seen.set(matrix.elements.map((value) => value.toFixed(3)).join(','), matrix.clone());
      }
    }
  }
  for (const [mesh, seen] of placed) {
    const every = new THREE.InstancedMesh(mesh.geometry, mesh.material, seen.size);
    every.name = mesh.name;
    every.userData = mesh.userData;
    every.renderOrder = mesh.renderOrder;
    [...seen.values()].forEach((at, i) => every.setMatrixAt(i, at));
    pieces.push(every);
  }
  const group = new THREE.Group();
  group.add(...pieces);
  return group;
}

test('Pacific water uses the beach texture and pier dimensions while the mirror excludes its own surface', async () => {
  const { PACIFIC_LAYER } = await import('../../render/pacific-reflection.ts');
  const { REFLECTED_LAYER, UNREFLECTED_LAYER } = await import('../../render/reflection.ts');
  const { OPEN_WORLD_LOOK } = await import('./venue-structures.ts');
  const { ROAD_SURFACES } = await import('./road-surfaces.ts');
  const ground = await sharedGround();
  const sea = ground.getObjectByName('Pacific water to the horizon');
  const beach = ground.getObjectByName('Malibu beach sand');
  const timber = ground.getObjectByName('Malibu pier pilings');
  assert.ok(sea instanceof THREE.Mesh && sea.material instanceof THREE.MeshPhysicalMaterial);
  assert.ok(beach instanceof THREE.Mesh && beach.material instanceof THREE.MeshPhysicalMaterial);
  assert.ok(timber instanceof THREE.Mesh && timber.castShadow);
  assert.ok(sea.receiveShadow && sea.material.depthWrite && sea.renderOrder > beach.renderOrder);
  assert.equal(sea.material.blending, THREE.CustomBlending);
  assert.ok(sea.layers.isEnabled(UNREFLECTED_LAYER));
  assert.ok(!sea.layers.isEnabled(PACIFIC_LAYER) && !sea.layers.isEnabled(REFLECTED_LAYER));
  for (const object of [beach, timber]) {
    assert.ok(object.layers.isEnabled(PACIFIC_LAYER) && !object.layers.isEnabled(REFLECTED_LAYER));
  }
  const { vertexShader, fragmentShader } = THREE.ShaderLib.physical;
  const uniforms: Record<string, THREE.IUniform> = {};
  sea.material.onBeforeCompile({ uniforms, vertexShader, fragmentShader } as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
  assert.ok(beach.material.map);
  assert.equal(uniforms.uSeaBed?.value, beach.material.map);
  assert.equal(uniforms.uBedScale?.value, 1 / OPEN_WORLD_LOOK.sandTileMetres);
  assert.equal(uniforms.uPierSpan?.value.z, ROAD_SURFACES.pilingEveryMetres);
  assert.equal(uniforms.uPierSpan?.value.w, ROAD_SURFACES.pilingInset);
  assert.equal(uniforms.uPacificStrength?.value, 0);
});

test('no two Malibu ground surfaces fight for depth', async () => {
  const { groundOverlaps, layerMismatches, scanGround, summarizeOverlaps } = await import('../ground-overlap.ts');
  const ground = await sharedGround();
  const scan = scanGround(ground);
  const names = new Set(scan.surfaces.map((surface) => surface.name.split(' < ')[0]));
  for (const name of GUARD_SURFACES) assert.ok(names.has(name), `the guard never scanned ${name}`);
  assert.deepEqual(layerMismatches(ground), []);
  assert.deepEqual(summarizeOverlaps(groundOverlaps(scan)), []);
});

test('every ground surface follows the hills once the scene is contoured', async () => {
  const { contourScene } = await import('../../render/contour.ts');
  const { reliefAt } = await import('../../../sim/world/relief.ts');
  const { groundLayerOf } = await import('../ground-layers.ts');
  const ground = await sharedGround();
  contourScene([ground]);
  const strays = new Map<string, number>(), corners = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] as const;
  const [a, b, c] = corners;
  ground.traverse((object) => {
    if (!(object instanceof THREE.Mesh) || object instanceof THREE.InstancedMesh || !groundLayerOf(object)) return;
    const position = object.geometry.getAttribute('position'), index = object.geometry.getIndex(), total = index?.count ?? position.count;
    for (let i = 0; i + 2 < total; i += 3) {
      corners.forEach((corner, k) => corner.fromBufferAttribute(position, index ? index.getX(i + k) : i + k).applyMatrix4(object.matrixWorld));
      if (Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) < 3) continue;
      const drawn = (reliefAt(a.x, a.z) + reliefAt(b.x, b.z) + reliefAt(c.x, c.z)) / 3;
      const stray = Math.abs(drawn - reliefAt((a.x + b.x + c.x) / 3, (a.z + b.z + c.z) / 3));
      if (stray > 0.04) strays.set(object.name, Math.max(stray, strays.get(object.name) ?? 0));
    }
  });
  assert.deepEqual([...strays], []);
});

test('every open-world module that lays ground is built by the depth guard', () => {
  const guarded = new Set([...GROUND_BUILDERS, ...MOVING_SURFACES]);
  for (const name of readdirSync('src/world/open-world').filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))) {
    const source = readFileSync(`src/world/open-world/${name}`, 'utf8');
    if (/\bonGround\(|\bgroundLift\(|\bgroundOffset\(/.test(source)) assert.ok(guarded.has(name), `${name} lays ground but the depth guard does not build it`);
  }
});

test('every Malibu junction is trimmed exactly and leaves no hole in the road', async () => {
  const { buildWorld } = await import('../../../sim/world/world.ts');
  const { MALIBU } = await import('../../../sim/world/malibu.ts');
  const { roadSample } = await import('../../../sim/world/roads.ts');
  const { trimJunctions, zipRun } = await import('./road-junctions.ts');
  const world = buildWorld(MALIBU);
  const trimmed = trimJunctions(world.roads);
  assert.deepEqual(trimmed.filter((ribbon) => !ribbon.exact).map((ribbon) => ribbon.road.id), []);
  const cell = 8, cells = new Map<string, number[][]>();
  for (const ribbon of trimmed) {
    for (const [p, q, r] of ribbon.runs.flatMap(zipRun)) {
      const triangle = [p.x, p.z, q.x, q.z, r.x, r.z];
      for (let cx = Math.floor(Math.min(p.x, q.x, r.x) / cell); cx <= Math.floor(Math.max(p.x, q.x, r.x) / cell); cx++) {
        for (let cz = Math.floor(Math.min(p.z, q.z, r.z) / cell); cz <= Math.floor(Math.max(p.z, q.z, r.z) / cell); cz++) {
          const key = cx + ',' + cz;
          cells.set(key, [...(cells.get(key) ?? []), triangle]);
        }
      }
    }
  }
  const covered = (x: number, z: number): boolean => (cells.get(Math.floor(x / cell) + ',' + Math.floor(z / cell)) ?? []).some(([ax = 0, az = 0, bx = 0, bz = 0, cx = 0, cz = 0]) => {
    const slack = -1e-6;
    const d1 = (bx - ax) * (z - az) - (bz - az) * (x - ax), d2 = (cx - bx) * (z - bz) - (cz - bz) * (x - bx), d3 = (ax - cx) * (z - cz) - (az - cz) * (x - cx);
    return (d1 >= slack && d2 >= slack && d3 >= slack) || (d1 <= -slack && d2 <= -slack && d3 <= -slack);
  });
  const holes: string[] = [];
  for (const road of world.roads) {
    const count = road.samples.length - (road.closed ? 0 : 1);
    for (let i = 0; i < count; i++) {
      const a = roadSample(road, i), b = roadSample(road, i + 1);
      for (const t of [0.25, 0.75]) {
        for (const across of [-0.95, -0.5, 0, 0.5, 0.95]) {
          const lateral = across * road.halfWidth;
          const x = a.x + a.nx * lateral + (b.x + b.nx * lateral - a.x - a.nx * lateral) * t;
          const z = a.z + a.nz * lateral + (b.z + b.nz * lateral - a.z - a.nz * lateral) * t;
          if (!covered(x, z)) holes.push(road.id + ' ' + x.toFixed(2) + ',' + z.toFixed(2));
        }
      }
    }
  }
  assert.deepEqual(holes.slice(0, 20), []);
});

test('Latigo access paths and the coffee patio keep the dry ground shine on their own copies of the paving', async () => {
  const { groundShineGlsl } = await import('../ground-shine.ts');
  const found = new Map<string, number>();
  (await sharedGround()).traverse((object) => {
    if (!(object instanceof THREE.Mesh) || !['Latigo access path', 'Latigo Coffee patio'].includes(object.name)) return;
    assert.ok(object.material instanceof THREE.MeshStandardMaterial);
    const { vertexShader, fragmentShader } = THREE.ShaderLib.standard, shader = { vertexShader, fragmentShader, uniforms: {} };
    object.material.onBeforeCompile(shader as THREE.WebGLProgramParametersWithUniforms, null as unknown as THREE.WebGLRenderer);
    assert.ok(shader.fragmentShader.includes(groundShineGlsl()), object.name);
    found.set(object.name, (found.get(object.name) ?? 0) + 1);
  });
  assert.equal(found.size, 2);
});
