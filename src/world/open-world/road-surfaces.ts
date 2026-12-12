import { streetSections } from './street-sections.ts';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { pierDeckMaterial } from './pier-deck.ts';
import { roadPointAt, roadSample, type Road } from '../../../sim/world/roads.ts';
import { TOWN, type Crossing } from '../../../sim/world/town.ts';
import { shoreAt, type World } from '../../../sim/world/world.ts';
import type { PlanarReflection } from '../../render/reflection.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { groundLift, onGround } from '../ground-layers.ts';
import { createRoadSurface, ROAD, roadPaint } from '../road-material.ts';
import { surfaceUrl, tiledTexture } from '../surfaces.ts';
import { buildRoadMarkers, planRoadMarkers, type RoadMarker } from './road-markers.ts';
import { sidewalkTraces } from './sidewalk-traces.ts';
import { coveredGaps, otherRoadsCover, trimJunctions, zipRun, type TrimmedRibbon } from './road-junctions.ts';
import { garageApron, sideJunctions, STREET_EDGE, streetConcrete, streetGaps, streetPavement } from './town-curbs.ts';

export const ROAD_SURFACES = {
  laneMetres: 3.6,
  shoulderMetres: 7,
  lineWidth: 0.16,
  lineInset: 0.35,
  centreGap: 0.15,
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

export function ribbonGeometry(ribbon: TrimmedRibbon, y: number, tileMetres: number, profile: readonly [number, number] | null): THREE.BufferGeometry {
  const positions: number[] = [], uvs: number[] = [];
  for (const run of ribbon.runs) {
    for (const triangle of zipRun(run)) {
      for (const point of triangle) {
        const lateral = run.a.includes(point) ? run.aLateral : run.bLateral;
        positions.push(point.x, y, point.z);
        uvs.push(lateral / tileMetres, point.s / tileMetres);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  if (profile) {
    const values = new Float32Array(positions.length / 3 * 2);
    for (let i = 0; i < values.length; i += 2) values.set(profile, i);
    geometry.setAttribute('aRoadProfile', new THREE.BufferAttribute(values, 2));
  }
  geometry.computeVertexNormals();
  return geometry;
}

export interface RoadSurfaces {
  readonly group: THREE.Group;
  readonly overlays: THREE.Object3D[];
  readonly road: ReturnType<typeof createRoadSurface>;
}

export function buildRoads(world: World, reflection: PlanarReflection, crossings: readonly Crossing[]): RoadSurfaces {
  const look = ROAD_SURFACES;
  const group = new THREE.Group();
  group.name = 'Malibu roads';
  const overlays: THREE.Object3D[] = [];
  const surface = createRoadSurface(reflection, look.laneMetres, look.shoulderMetres, 1, true);
  const asphalt: THREE.BufferGeometry[] = [], deck: THREE.BufferGeometry[] = [], paint: THREE.BufferGeometry[] = [], walks: THREE.BufferGeometry[] = [];
  const streetWalks: THREE.BufferGeometry[] = [];
  const curbs: THREE.BufferGeometry[] = [], gutters: THREE.BufferGeometry[] = [], yellow: THREE.BufferGeometry[] = [];
  const markers: RoadMarker[] = [];
  const y = groundLift('pavement'), line = y + groundLift('paint');
  const ribbons = trimJunctions(world.roads);
  world.roads.forEach((road, index) => {
    const hw = road.halfWidth;
    const ribbon = ribbons[index];
    if (road.kind === 'pier') {
      if (ribbon) deck.push(ribbonGeometry(ribbon, y, hw * 2, null));
      return;
    }
    if (ribbon) asphalt.push(ribbonGeometry(ribbon, y, ROAD.tileMetres, [hw * TOWN.loopLateral, hw - look.lineInset]));
    const inner = hw - look.lineInset - look.lineWidth;
    const nearby = crossings.filter((crossing) => crossing.road === road);
    const gaps = streetGaps(world, road, crossings);
    const breaks = gaps.junctions;
    const crossingCuts = nearby.map((crossing) => [crossing.s, look.crossingGap] as const);
    const paintGaps = [...breaks, ...crossingCuts];
    const others = otherRoadsCover(world.roads, road);
    const clear = (from: number, to: number): ((s: number) => boolean) => {
      const cuts = [...paintGaps, ...coveredGaps(road, others, from, to)];
      return (s) => !cuts.some(([at, span]) => {
        const difference = Math.abs(at - s);
        return (road.closed ? Math.min(difference, road.length - difference) : difference) < span;
      });
    };
    for (const side of [1, -1]) paint.push(roadStrip(road, { lateral: side * inner, y: line, u: 0 }, { lateral: side * (inner + look.lineWidth), y: line, u: 1 }, 1, clear(side * inner, side * (inner + look.lineWidth))));
    if (road.kind === 'highway' || road.kind === 'canyon') {
      const centre = clear(-look.centreGap - look.lineWidth, look.centreGap + look.lineWidth);
      for (const side of [-1, 1]) yellow.push(roadStrip(road, { lateral: side * look.centreGap, y: line, u: 0 }, { lateral: side * (look.centreGap + look.lineWidth), y: line, u: 1 }, 1, centre));
      markers.push(...planRoadMarkers(road, line, centre));
    } else {
      const centre = clear(-look.lineWidth / 2, look.lineWidth / 2);
      paint.push(roadStrip(road, { lateral: -look.lineWidth / 2, y: line, u: 0 }, { lateral: look.lineWidth / 2, y: line, u: 1 }, 1, (s) => centre(s) && Math.floor(s / look.dashMetres) % look.dashKeep === 0));
    }
    const drives = gaps.drives;
    walks.push(...drives.map(({ garage, at, side }) => garageApron(garage, road, at, side)));
    if (road.kind !== 'street') return;
    const curbCrossings = gaps.crossings;
    for (const side of [1, -1]) {
      const driveCuts = [
        ...drives.filter((drive) => drive.side === side).map(({ at }) => [at, STREET_EDGE.driveHalfWidth] as const),
        ...(world.grocery?.drives ?? []).filter((drive) => drive.road === road.id && drive.side === side).map(({ s, halfWidth }) => [s, halfWidth] as const),
      ];
      const edge = streetPavement(road, side, y, sideJunctions(gaps, side), curbCrossings, driveCuts);
      walks.push(edge.walk);
      streetWalks.push(edge.walk);
      curbs.push(edge.curb);
      gutters.push(edge.gutter);
    }
  });
  const roads = onGround(new THREE.Mesh(mergeGeometries(asphalt), surface.material), 'pavement');
  roads.name = 'Malibu asphalt';
  roads.receiveShadow = true;
  roads.layers.set(UNREFLECTED_LAYER);
  const lines = onGround(new THREE.Mesh(mergeGeometries(paint), roadPaint(look.whiteLine, look.whiteRoughness)), 'paint');
  lines.name = 'Malibu white lines';
  lines.receiveShadow = true;
  const yellowLines = onGround(new THREE.Mesh(mergeGeometries(yellow), roadPaint(look.centreYellow, look.yellowRoughness)), 'paint');
  yellowLines.name = 'Malibu yellow lines';
  yellowLines.receiveShadow = true;
  const stripeSections = [...streetSections(lines), ...streetSections(yellowLines)];
  overlays.push(...stripeSections);
  const sidewalks = onGround(new THREE.Mesh(mergeGeometries(walks), streetConcrete(false, surface.wetness)), 'pavement');
  sidewalks.name = 'Malibu sidewalks and garage aprons';
  sidewalks.receiveShadow = true;
  const wood = new THREE.MeshStandardMaterial({ map: tiledTexture(surfaceUrl('bark', 'diff'), true, 1, 1), normalMap: tiledTexture(surfaceUrl('bark', 'nor_gl'), false, 1, 1), color: look.pierTint, roughness: look.pierRoughness });
  const pierDeck = onGround(new THREE.Mesh(mergeGeometries(deck), pierDeckMaterial()), 'pavement');
  pierDeck.name = 'Malibu pier deck';
  pierDeck.receiveShadow = true;
  const curbFaces = onGround(new THREE.Mesh(mergeGeometries(curbs), streetConcrete(true, surface.wetness)), 'pavement');
  curbFaces.name = 'Malibu rolled concrete curbs';
  curbFaces.receiveShadow = true;
  const gutterPans = onGround(new THREE.Mesh(mergeGeometries(gutters), streetConcrete(false, surface.wetness, true)), 'lot');
  gutterPans.name = 'Malibu American concrete gutter pans';
  gutterPans.receiveShadow = true;
  const traces = onGround(sidewalkTraces(streetWalks), 'marks');
  const drainage = streetSections(gutterPans);
  overlays.push(traces, ...drainage);
  group.add(...streetSections(roads), ...stripeSections, ...streetSections(sidewalks), ...streetSections(curbFaces),
    ...drainage, pierDeck, traces, buildRoadMarkers(markers));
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
      const piling = new THREE.Mesh(mergeGeometries(pilings), wood);
      piling.name = 'Malibu pier pilings';
      piling.layers.set(UNREFLECTED_LAYER);
      group.add(piling);
    }
  }
  return { group, overlays, road: surface };
}
