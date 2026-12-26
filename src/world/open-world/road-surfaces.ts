import { pierReceiver } from '../../render/pier-lights.ts';
import { PACIFIC_LAYER } from '../../render/pacific-reflection.ts';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { pierDeckMaterial } from './pier-deck.ts';
import { roadPointAt, roadSample, type Road } from '../../../sim/world/roads.ts';
import { TOWN, townBridge, type Crossing } from '../../../sim/world/town.ts';
import { shoreAt, type World } from '../../../sim/world/world.ts';
import type { PlanarReflection } from '../../render/reflection.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { groundLift, onGround, type GroundLayer } from '../ground-layers.ts';
import { createRoadSurface, ROAD, roadPaint } from '../road-material.ts';
import { surfaceUrl, tiledTexture } from '../surfaces.ts';
import { buildRoadMarkers, planRoadMarkers, type RoadMarker } from './road-markers.ts';
import { ROAD_SECTORS, splitGeometryBySector } from './road-sectors.ts';
import { sidewalkTraces } from './sidewalk-traces.ts';
import { buildStreetCorners } from './street-corners.ts';
import { coveredGaps, otherRoadsCover, trimJunctions, trimJunctionsAsync, zipRun, type TrimmedRibbon } from './road-junctions.ts';
import { driveCuts, garageApron, sideJunctions, streetConcrete, STREET_EDGE, streetGaps, streetPavement, type StreetGap, type StreetGaps } from './town-curbs.ts';

export const ROAD_SURFACES = {
  laneMetres: 3.6,
  shoulderMetres: 7,
  lineWidth: 0.16,
  lineInset: 0.35,
  gutterLineInset: STREET_EDGE.gutterWidth + 0.06,
  centreGap: 0.07,
  dashMetres: 6,
  dashKeep: 3,
  centreYellow: 0xe0b548,
  whiteLine: 0xdcded8,
  whiteRoughness: 0.62,
  yellowRoughness: 0.66,
  crossingGap: 3.1,
  pierTint: 0x7b634d,
  pierRoughness: 0.9,
  pilingEveryMetres: 6,
  fascia: [0.21, 0.38],
  deckThickness: 0.055,
  bearer: [0.27, 0.31],
  tie: [0.15, 0.23],
  braceDip: 1.22,
  braceRun: 1.85,
  pilingDepth: 6,
  pilingMetres: 0.5,
  pilingInset: 0.4,
  pilingSides: 10,
  pilingShoreReach: 10,
  sliceMs: 8,
} as const;

interface Strip {
  readonly lateral: number;
  readonly y: number;
  readonly u: number;
}

export function roadStrip(road: Road, a: Strip, b: Strip, vScale: number, include: (s: number) => boolean = () => true): THREE.BufferGeometry {
  const positions: number[] = [], uvs: number[] = [], across: number[] = [], indices: number[] = [];
  const count = road.samples.length + (road.closed ? 1 : 0);
  const span = b.lateral - a.lateral;
  for (let i = 0; i < count; i++) {
    const sample = roadSample(road, i);
    const s = i * road.spacing;
    for (const [edge, toward] of [[a, span], [b, -span]] as const) {
      positions.push(sample.x + sample.nx * edge.lateral, edge.y, sample.z + sample.nz * edge.lateral);
      uvs.push(edge.u, s * vScale);
      across.push(sample.nx * toward, sample.nz * toward);
    }
    if (i === count - 1 || !include(s)) continue;
    const k = i * 2;
    if (b.lateral >= a.lateral) indices.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    else indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('aPaintAcross', new THREE.Float32BufferAttribute(across, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function ribbonGeometry(ribbon: TrimmedRibbon, y: number, tileMetres: number, profile: readonly [number, number, number] | null): THREE.BufferGeometry {
  const positions: number[] = [], uvs: number[] = [];
  for (const run of ribbon.runs) {
    const aPoints = new Set(run.a);
    for (const triangle of zipRun(run)) {
      for (const point of triangle) {
        const lateral = aPoints.has(point) ? run.aLateral : run.bLateral;
        positions.push(point.x, y, point.z);
        uvs.push(lateral / tileMetres, point.s / tileMetres);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  if (profile) {
    const values = new Float32Array(positions.length);
    for (let i = 0; i < values.length; i += 3) values.set(profile, i);
    geometry.setAttribute('aRoadProfile', new THREE.BufferAttribute(values, 3));
  }
  geometry.computeVertexNormals();
  return geometry;
}

export interface RoadSurfaces {
  resetRibbons(): void;
  readonly group: THREE.Group;
  readonly overlays: THREE.Object3D[];
  readonly road: ReturnType<typeof createRoadSurface>;
}

export interface RoadBuffers<T = THREE.BufferGeometry> {
  readonly asphalt: T[];
  readonly deck: T[];
  readonly paint: T[];
  readonly walks: T[];
  readonly streetWalks: T[];
  readonly curbs: T[];
  readonly gutters: T[];
  readonly yellow: T[];
  readonly markers: RoadMarker[];
}

interface PavingCuts {
  readonly gaps: StreetGaps;
  readonly left: readonly StreetGap[];
  readonly right: readonly StreetGap[];
}

export interface PavingPlan {
  readonly roads: readonly Road[];
  readonly cuts: readonly PavingCuts[];
}

function pavingCuts(world: World, road: Road, crossings: readonly Crossing[]): PavingCuts {
  const gaps = streetGaps(world, road, crossings);
  return { gaps, left: driveCuts(world, road, -1, gaps), right: driveCuts(world, road, 1, gaps) };
}

export function planPaving(world: World, crossings: readonly Crossing[]): PavingPlan {
  return { roads: world.roads, cuts: world.roads.map((road) => pavingCuts(world, road, crossings)) };
}

function appendRoadGeometry(roads: readonly Road[], road: Road, index: number, ribbon: TrimmedRibbon | undefined, cuts: PavingCuts, buffers: RoadBuffers, y: number, line: number): void {
  const look = ROAD_SURFACES;
  const hw = road.halfWidth;
  if (road.kind === 'pier') {
    if (ribbon) buffers.deck.push(ribbonGeometry(ribbon, y, hw * 2, null));
    return;
  }
  if (ribbon) buffers.asphalt.push(ribbonGeometry(ribbon, y, ROAD.tileMetres, [hw * TOWN.loopLateral, hw - look.lineInset, index]));
  const inner = hw - (road.kind === 'street' ? look.gutterLineInset : look.lineInset) - look.lineWidth;
  const { gaps } = cuts;
  const breaks = gaps.junctions;
  const crossingCuts = gaps.crossings.map(([s]) => [s, look.crossingGap] as const);
  const paintGaps = [...breaks, ...crossingCuts];
  const others = otherRoadsCover(roads, road);
  const clear = (from: number, to: number): ((s: number) => boolean) => {
    const cuts = [...paintGaps, ...coveredGaps(road, others, from, to)];
    return (s) => !cuts.some(([at, span]) => {
      const difference = Math.abs(at - s);
      return (road.closed ? Math.min(difference, road.length - difference) : difference) < span;
    });
  };
  for (const side of [1, -1]) buffers.paint.push(roadStrip(road, { lateral: side * inner, y: line, u: 0 }, { lateral: side * (inner + look.lineWidth), y: line, u: 1 }, 1, clear(side * inner, side * (inner + look.lineWidth))));
  const centre = clear(-look.centreGap - look.lineWidth, look.centreGap + look.lineWidth);
  for (const side of [-1, 1]) buffers.yellow.push(roadStrip(road, { lateral: side * look.centreGap, y: line, u: 0 }, { lateral: side * (look.centreGap + look.lineWidth), y: line, u: 1 }, 1, centre));
  buffers.markers.push(...planRoadMarkers(road, line, centre));
  const drives = gaps.drives;
  buffers.walks.push(...drives.map(({ garage, at, side }) => garageApron(garage, road, at, side)));
  if (road.kind !== 'street') return;
  const curbCrossings = gaps.crossings;
  for (const side of [1, -1]) {
    const edge = streetPavement(road, side, y, sideJunctions(gaps, side), curbCrossings, side < 0 ? cuts.left : cuts.right);
    buffers.walks.push(edge.walk);
    buffers.streetWalks.push(edge.walk);
    buffers.curbs.push(edge.curb);
    buffers.gutters.push(edge.gutter);
  }
}

function appendCorners(world: World, crossings: readonly Crossing[], buffers: RoadBuffers, y: number): void {
  const corners = buildStreetCorners(world, crossings, y);
  buffers.asphalt.push(...corners.asphalt);
  buffers.walks.push(...corners.walks);
  buffers.curbs.push(...corners.curbs);
  buffers.gutters.push(...corners.gutters);
}

function buildSectorMeshes(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  name: string,
  layer: GroundLayer,
  layerMode: 'unreflected' | 'probe-skip',
): THREE.Mesh[] {
  const parts = splitGeometryBySector(geometry, ROAD_SECTORS.cellMetres);
  if (parts.length > 1 || parts[0] !== geometry) geometry.dispose();
  return parts.map((part) => {
    const mesh = onGround(new THREE.Mesh(part, material), layer);
    mesh.name = name;
    mesh.receiveShadow = true;
    if (layerMode === 'unreflected') mesh.layers.set(UNREFLECTED_LAYER);
    else mesh.layers.enable(UNREFLECTED_LAYER);
    return mesh;
  });
}

function finalizeRoadSurfaces(world: World, surface: ReturnType<typeof createRoadSurface>, buffers: RoadBuffers): RoadSurfaces {
  const look = ROAD_SURFACES;
  const group = new THREE.Group();
  group.name = 'Malibu roads';
  const overlays: THREE.Object3D[] = [];
  const { asphalt, deck, paint, walks, streetWalks, curbs, gutters, yellow, markers } = buffers;
  const roads = buildSectorMeshes(mergeGeometries(asphalt), surface.material, 'Malibu asphalt', 'pavement', 'unreflected');
  const lines = buildSectorMeshes(mergeGeometries(paint), roadPaint(look.whiteLine, look.whiteRoughness, false, surface), 'Malibu white lines', 'paint', 'unreflected');
  const yellowLines = buildSectorMeshes(mergeGeometries(yellow), roadPaint(look.centreYellow, look.yellowRoughness, false, surface), 'Malibu yellow lines', 'paint', 'unreflected');
  overlays.push(...lines, ...yellowLines);
  const sidewalks = buildSectorMeshes(mergeGeometries(walks), streetConcrete(false, surface.wetness), 'Malibu sidewalks and garage aprons', 'pavement', 'probe-skip');
  const wood = new THREE.MeshStandardMaterial({ map: tiledTexture(surfaceUrl('bark', 'diff'), true, 1, 1), normalMap: tiledTexture(surfaceUrl('bark', 'nor_gl'), false, 1, 1), color: look.pierTint, roughness: look.pierRoughness });
  const pierDeck = onGround(new THREE.Mesh(mergeGeometries(deck), pierReceiver(pierDeckMaterial())), 'pavement');
  pierDeck.name = 'Malibu pier deck';
  pierDeck.receiveShadow = true;
  const curbFaces = buildSectorMeshes(mergeGeometries(curbs), streetConcrete(true, surface.wetness), 'Malibu rolled concrete curbs', 'pavement', 'probe-skip');
  const gutterPans = buildSectorMeshes(mergeGeometries(gutters), streetConcrete(false, surface.wetness, true), 'Malibu American concrete gutter pans', 'lot', 'unreflected');
  const traceSource = sidewalkTraces(streetWalks);
  const traceMat = Array.isArray(traceSource.material) ? traceSource.material[0] : traceSource.material;
  const traces = traceMat
    ? buildSectorMeshes(traceSource.geometry, traceMat, traceSource.name, 'marks', 'unreflected')
    : [];
  overlays.push(...traces, ...gutterPans);
  group.add(...roads, ...lines, ...yellowLines, ...sidewalks, ...curbFaces, ...gutterPans, pierDeck, ...traces, buildRoadMarkers(markers));
  const pier = world.roads.find((road) => road.kind === 'pier');
  if (pier) {
    const pilings: THREE.BufferGeometry[] = [];
    for (let s = 0; s < pier.length; s += look.pilingEveryMetres) {
      const sample = roadPointAt(pier, s);
      if (sample.z < shoreAt(world.map, sample.x) - look.pilingShoreReach) continue;
      const length = Math.min(pier.length - s, look.pilingEveryMetres);
      const along = roadPointAt(pier, s + length / 2);
      const angle = Math.atan2(along.tx, along.tz);
      const [width, depth] = look.fascia;
      const under = look.deckThickness;
      const skirt = new THREE.BoxGeometry(pier.halfWidth * 2, under, length);
      const triangles = skirt.getIndex();
      if (!triangles) throw new Error('Pier soffit requires indexed faces');
      const shell = skirt.groups.filter((g) => g.materialIndex !== 2)
        .flatMap((g) => Array.from(triangles.array.slice(g.start, g.start + g.count)));
      skirt.clearGroups();
      skirt.setIndex(shell);
      pilings.push(skirt.rotateY(angle).translate(along.x, -under / 2, along.z));
      const [beam, web] = look.bearer;
      pilings.push(new THREE.BoxGeometry(pier.halfWidth * 2, beam, web).rotateY(angle)
        .translate(sample.x, -under - depth - beam / 2, sample.z));
      for (const side of [1, -1]) {
        for (const offset of [pier.halfWidth - width / 2, pier.halfWidth / 2]) {
          pilings.push(new THREE.BoxGeometry(width, depth, length).rotateY(angle)
            .translate(along.x + side * along.nx * offset, -under - depth / 2, along.z + side * along.nz * offset));
        }
        const lateral = side * (pier.halfWidth - look.pilingInset);
        const reach = Math.hypot(look.braceDip, look.braceRun);
        for (const end of [-1, 1]) {
          if (s + end * look.braceRun > pier.length) continue;
          const brace = roadPointAt(pier, s + end * look.braceRun / 2);
          pilings.push(new THREE.BoxGeometry(look.tie[0], look.tie[1], reach)
            .rotateX(-end * Math.atan2(look.braceDip, look.braceRun)).rotateY(angle)
            .translate(brace.x + brace.nx * lateral, -under - depth - look.braceDip / 2, brace.z + brace.nz * lateral));
        }
        pilings.push(new THREE.CylinderGeometry(look.pilingMetres / 2, look.pilingMetres / 2, look.pilingDepth, look.pilingSides, 1, true).translate(sample.x + sample.nx * lateral, -look.pilingDepth / 2, sample.z + sample.nz * lateral));
      }
    }
    if (pilings.length > 0) {
      const piling = new THREE.Mesh(mergeGeometries(pilings), pierReceiver(wood));
      piling.name = 'Malibu pier pilings';
      piling.castShadow = true;
      piling.receiveShadow = true;
      piling.layers.set(UNREFLECTED_LAYER);
      piling.layers.enable(PACIFIC_LAYER);
      group.add(piling);
    }
  }
  return { group, overlays, road: surface, resetRibbons() {} };
}

function emptyRoadBuffers(): RoadBuffers {
  return { asphalt: [], deck: [], paint: [], walks: [], streetWalks: [], curbs: [], gutters: [], yellow: [], markers: [] };
}

export function paveRoads({ roads, cuts }: PavingPlan): RoadBuffers {
  const buffers = emptyRoadBuffers();
  const y = groundLift('pavement'), line = y + groundLift('paint');
  const ribbons = trimJunctions(roads);
  roads.forEach((road, index) => {
    const cut = cuts[index];
    if (!cut) throw new Error('Missing road paving cuts');
    appendRoadGeometry(roads, road, index, ribbons[index], cut, buffers, y, line);
  });
  return buffers;
}

function assembleRoads(world: World, reflection: PlanarReflection, crossings: readonly Crossing[], buffers: RoadBuffers): RoadSurfaces {
  const look = ROAD_SURFACES;
  const surface = createRoadSurface(reflection, look.laneMetres, look.shoulderMetres, 1, true, townBridge(world));
  appendCorners(world, crossings, buffers, groundLift('pavement'));
  return finalizeRoadSurfaces(world, surface, buffers);
}

export function buildRoads(world: World, reflection: PlanarReflection, crossings: readonly Crossing[]): RoadSurfaces {
  return assembleRoads(world, reflection, crossings, paveRoads(planPaving(world, crossings)));
}

export async function buildRoadsAsync(
  world: World,
  reflection: PlanarReflection,
  crossings: readonly Crossing[],
  yieldStep: () => Promise<void>,
  prepared: RoadBuffers | null = null,
): Promise<RoadSurfaces> {
  if (prepared) return assembleRoads(world, reflection, crossings, prepared);
  const buffers = emptyRoadBuffers();
  const y = groundLift('pavement'), line = y + groundLift('paint');
  const ribbons = await trimJunctionsAsync(world.roads, yieldStep);
  let sliceEnd = performance.now() + ROAD_SURFACES.sliceMs;
  for (let index = 0; index < world.roads.length; index++) {
    const road = world.roads[index];
    if (road) appendRoadGeometry(world.roads, road, index, ribbons[index], pavingCuts(world, road, crossings), buffers, y, line);
    if (performance.now() >= sliceEnd && index + 1 < world.roads.length) {
      await yieldStep();
      sliceEnd = performance.now() + ROAD_SURFACES.sliceMs;
    }
  }
  await yieldStep();
  return assembleRoads(world, reflection, crossings, buffers);
}
