import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Triangle, Vector3 } from 'three';
import { blockSolidsFor, roofTrimesh, type RoofPrism } from '../sim/world/building-colliders.ts';
import { buildingTrimObstacles } from '../sim/world/building-facade.ts';
import { GROCERY_STORE, type Rect } from '../sim/world/grocery-store.ts';
import { LATIGO_FRONTAGE } from '../sim/world/latigo-opening.ts';
import { MALIBU, type RampSpec } from '../sim/world/malibu.ts';
import { moundSurfaceHeight } from '../sim/world/mound-height.ts';
import { roadPointAt } from '../sim/world/roads.ts';
import { TOWN_TREE_SCALE, townTreeScale } from '../sim/world/street-scenery.ts';
import type { BuildingSolid } from '../sim/world/storefront.ts';
import { TOWN } from '../sim/world/town.ts';
import { TOWN_SUN } from '../sim/world/town-weather.ts';
import { interiorRoomFor } from '../sim/world/world-doors.ts';
import { buildWorld, sandInlandEdge, sandSurfaceHeight, shoreAt, type World } from '../sim/world/world.ts';
import { PANORAMA } from '../src/render/sky-panorama.ts';

const PROXY = {
  margin: 256,
  hillStep: 4,
  beachStep: 4,
  beachRows: 28,
  streetStep: 3,
  vergeY: -0.05,
  sidewalkY: -0.012,
  lotY: 0.018,
  floorY: 0.022,
  minWall: 0.11,
  minTrimDepth: 0.3,
  crownCentre: 0.72,
  precision: 1000,
} as const;

const ALBEDO = {
  tower: [0.27, 0.32, 0.37],
  office: [0.46, 0.47, 0.45],
  house: [0.59, 0.49, 0.37],
  shop: [0.52, 0.38, 0.29],
  roadside: [0.47, 0.36, 0.25],
  cafe: [0.58, 0.44, 0.31],
  garage: [0.32, 0.33, 0.34],
  warehouse: [0.33, 0.33, 0.3],
  roofs: [0.23, 0.16, 0.12],
  concrete: [0.31, 0.3, 0.27],
  paving: [0.38, 0.36, 0.33],
  asphalt: [0.09, 0.086, 0.081],
  ramps: [0.28, 0.25, 0.21],
  land: [0.14, 0.17, 0.075],
  sand: [0.59, 0.45, 0.29],
  hills: [0.21, 0.19, 0.12],
  sea: [0.021, 0.067, 0.079],
  pier: [0.25, 0.17, 0.1],
  trunk: [0.15, 0.1, 0.062],
  canopy: [0.064, 0.14, 0.04],
} as const;

type Surface = keyof typeof ALBEDO;
type Point = readonly [number, number, number];
type Box = readonly [x: number, y: number, z: number, width: number, height: number, depth: number, yaw: number];

interface Mesh {
  name: Surface;
  color: Point;
  positions: number[];
  indices: number[];
}

const metres = (n: number) => Math.round(n * PROXY.precision) / PROXY.precision;

function vertex(mesh: Mesh, x: number, y: number, z: number): void {
  mesh.positions.push(metres(x), metres(y), metres(z));
}

function grid(mesh: Mesh, cols: number, rows: number, at: (u: number, v: number) => Point): void {
  for (let row = 0; row <= rows; row++) {
    for (let col = 0; col <= cols; col++) {
      const i = mesh.positions.length / 3;
      vertex(mesh, ...at(col / cols, row / rows));
      if (row === rows || col === cols) continue;
      const j = i + cols + 1;
      mesh.indices.push(i, j, i + 1, i + 1, j, j + 1);
    }
  }
}

function pad(mesh: Mesh, { minX, maxX, minZ, maxZ }: Rect, y: number): void {
  grid(mesh, 1, 1, (u, v) => [minX + (maxX - minX) * u, y, minZ + (maxZ - minZ) * v]);
}

function relief(world: World, mesh: (name: Surface) => Mesh): void {
  const bounds = world.map.bounds;
  const minX = bounds.minX - PROXY.margin, maxX = bounds.maxX + PROXY.margin;
  const minZ = bounds.minZ - PROXY.margin, maxZ = bounds.maxZ + PROXY.margin;
  const cols = Math.ceil((maxX - minX) / PROXY.beachStep);
  const seaLevel = sandSurfaceHeight(world, 0, shoreAt(world.map, 0));
  pad(mesh('sea'), { minX, maxX, minZ, maxZ }, seaLevel);
  grid(mesh('land'), cols, 1, (u, v) => {
    const x = minX + (maxX - minX) * u;
    return [x, PROXY.vergeY, v === 0 ? minZ : sandInlandEdge(world, x)];
  });
  grid(mesh('sand'), cols, PROXY.beachRows, (u, v) => {
    const x = minX + (maxX - minX) * u, start = sandInlandEdge(world, x);
    const z = start + (shoreAt(world.map, x) - start) * v;
    return [x, sandSurfaceHeight(world, x, z), z];
  });
  for (const mound of world.mounds) {
    const across = 2 * Math.ceil(mound.rx / PROXY.hillStep), along = 2 * Math.ceil(mound.rz / PROXY.hillStep);
    grid(mesh('hills'), across, along, (u, v) => {
      const x = mound.x + (2 * u - 1) * mound.rx, z = mound.z + (2 * v - 1) * mound.rz;
      return [x, moundSurfaceHeight(mound, x, z) + PROXY.vergeY, z];
    });
  }
}

function streets(world: World, mesh: (name: Surface) => Mesh): void {
  for (const road of world.roads) {
    const strip = (name: Surface, halfWidth: number, y: number) => {
      grid(mesh(name), 1, Math.ceil(road.length / PROXY.streetStep), (u, v) => {
        const sample = roadPointAt(road, v * road.length);
        const across = (2 * u - 1) * halfWidth;
        return [sample.x + sample.nx * across, y, sample.z + sample.nz * across];
      });
    };
    if (road.kind === 'street') strip('paving', road.halfWidth + TOWN.sidewalkWidth, PROXY.sidewalkY);
    strip(road.kind === 'pier' ? 'pier' : 'asphalt', road.halfWidth, 0);
  }
  for (const lot of world.cityLots) {
    for (const { surface, rect } of lot.paved) pad(mesh(surface), rect, PROXY.lotY);
  }
  if (world.grocery) {
    pad(mesh('asphalt'), world.grocery.lot, world.grocery.lotY);
    pad(mesh('paving'), world.grocery.store.floor, GROCERY_STORE.floorY);
    pad(mesh('paving'), world.grocery.store.apron, GROCERY_STORE.floorY);
  }
}

function roofMesh(mesh: Mesh, roof: RoofPrism): void {
  const base = mesh.positions.length / 3;
  const { vertices, indices } = roofTrimesh(roof);
  for (const coordinate of vertices) mesh.positions.push(metres(coordinate));
  const inside = new Vector3(roof.x, roof.baseY + roof.rise / 2, roof.z);
  const tri = new Triangle(), normal = new Vector3();
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] ?? 0, b = indices[i + 1] ?? 0, c = indices[i + 2] ?? 0;
    tri.a.fromArray(vertices, 3 * a);
    tri.b.fromArray(vertices, 3 * b);
    tri.c.fromArray(vertices, 3 * c);
    tri.getNormal(normal);
    if (normal.lengthSq() === 0) continue;
    if (normal.dot(tri.a.sub(inside)) < 0) mesh.indices.push(base + a, base + c, base + b);
    else mesh.indices.push(base + a, base + b, base + c);
  }
}

function rampMesh(mesh: Mesh, { x, z, width, length, height, yaw }: Omit<RampSpec, 'id'>, baseY: number): void {
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  grid(mesh, 1, 1, (u, v) => {
    const across = (u - 0.5) * width, along = (v - 0.5) * length;
    return [x + across * cos + along * sin, baseY + v * height, z - across * sin + along * cos];
  });
}

function cuboid(mesh: Mesh, [x, y, z, width, height, depth, yaw]: Box): void {
  const cos = Math.cos(yaw), sin = Math.sin(yaw), base = mesh.positions.length / 3;
  for (const dy of [-height / 2, height / 2]) {
    for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      const u = dx * width / 2, v = dz * depth / 2;
      vertex(mesh, x + u * cos + v * sin, y + dy, z - u * sin + v * cos);
    }
  }
  for (const [a, b, c, d] of [[0, 1, 2, 3], [4, 7, 6, 5], [0, 4, 5, 1], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 4, 0]] as const) {
    mesh.indices.push(base + a, base + b, base + c, base + a, base + c, base + d);
  }
}

function crown(mesh: Mesh, x: number, y: number, z: number, tall: number, radius: number): void {
  const base = mesh.positions.length / 3;
  vertex(mesh, x, y + tall, z);
  vertex(mesh, x, y + tall * (2 * PROXY.crownCentre - 1), z);
  for (const [u, v] of [[1, 0], [0, 1], [-1, 0], [0, -1]] as const) {
    vertex(mesh, x + u * radius, y + tall * PROXY.crownCentre, z + v * radius);
  }
  for (let i = 0; i < 4; i++) {
    const a = base + 2 + i, b = base + 2 + (i + 1) % 4;
    mesh.indices.push(base, b, a, base + 1, a, b);
  }
}

export function streetProbeScene(world: World) {
  const groups = new Map<Surface, Mesh>();
  const boxes: Box[] = [];
  const mesh = (name: Surface): Mesh => {
    const found = groups.get(name);
    if (found) return found;
    const entry: Mesh = { name, color: ALBEDO[name], positions: [], indices: [] };
    groups.set(name, entry);
    return entry;
  };
  const add = (name: Surface, box: Box) => {
    const [, , , width, height, depth] = box;
    if (Math.min(width, depth) < PROXY.minWall || metres(height) <= 0) return;
    cuboid(mesh(name), box);
    boxes.push(box);
  };
  const axisBox = (name: Surface, { minX, maxX, minY, maxY, minZ, maxZ }: BuildingSolid) =>
    add(name, [(minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2, maxX - minX, maxY - minY, maxZ - minZ, 0]);

  relief(world, mesh);
  streets(world, mesh);
  for (const block of world.blocks) {
    const room = interiorRoomFor(world, block);
    for (const solid of blockSolidsFor(block, room, world.structures)) axisBox(block.kind, solid);
    if (block.openingLot) {
      const apron = LATIGO_FRONTAGE.lots[block.openingLot.use].apron;
      pad(mesh('paving'), { ...block, maxX: block.maxX + apron }, LATIGO_FRONTAGE.slabY);
    } else if (room) pad(mesh('paving'), block, PROXY.floorY);
  }
  for (const solid of world.structures.solids) {
    add('concrete', [solid.x, (solid.minY + solid.maxY) / 2, solid.z, solid.halfX * 2, solid.maxY - solid.minY, solid.halfZ * 2, solid.yaw]);
  }
  for (const { x, z, sine, cosine, bounds } of world.overpassSupports) {
    const h = TOWN.bridge.clearance;
    add('concrete', [x, h / 2, z, bounds.maxX - bounds.minX, h, bounds.maxZ - bounds.minZ, Math.atan2(sine, cosine)]);
  }
  for (const trim of buildingTrimObstacles(world)) {
    if (trim.halfLength * 2 < PROXY.minTrimDepth) continue;
    add('concrete', [trim.x, trim.y + trim.height / 2, trim.z, trim.halfWidth * 2, trim.height, trim.halfLength * 2, trim.yaw]);
  }
  for (const fixture of world.grocery?.store.fixtures ?? []) {
    if (fixture.kind !== 'wall' && fixture.kind !== 'cooler') continue;
    add('shop', [fixture.x, fixture.y + fixture.height / 2, fixture.z, fixture.width, fixture.height, fixture.depth, fixture.yaw]);
  }
  for (const { deck } of world.scenery.cafePatios) axisBox('pier', deck);
  for (const roof of world.structures.roofs) roofMesh(mesh('roofs'), roof);
  for (const ramp of world.structures.ramps) rampMesh(mesh('ramps'), ramp, ramp.baseY);
  for (const ramp of world.ramps) rampMesh(mesh('ramps'), ramp, 0);
  for (const tree of world.scenery.trees) {
    const { tall, across, index } = townTreeScale(tree);
    const shape = TOWN_TREE_SCALE.models[index];
    const height = tall * shape.trunkHeight, width = across * shape.trunkRadius * 2;
    add('trunk', [tree.x, tree.y + height / 2, tree.z, width, height, width, 0]);
    crown(mesh('canopy'), tree.x, tree.y, tree.z, tall, across * shape.canopy);
  }
  const { path, sunU, sunElevation, horizonScale } = PANORAMA;
  return {
    bounds: world.map.bounds,
    sun: TOWN_SUN,
    panorama: { path, sunU, sunElevation, horizonScale },
    meshes: [...groups.values()],
    boxes,
  };
}

if (fileURLToPath(import.meta.url) === resolve(process.argv[1] ?? '')) {
  const output = process.argv[2];
  if (!output) throw new Error('Pass a JSON output path for the Malibu probe scene');
  writeFileSync(output, JSON.stringify(streetProbeScene(buildWorld(MALIBU))));
}
