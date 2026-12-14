import { PIXEL_STRIPE } from '../../render/pixel-stripe.ts';
import * as THREE from 'three';
import { lerp } from '../../../sim/math.ts';
import { APRON_BACK, apronFrame, apronHalfWidth, GARAGE_SITE } from '../../../sim/world/garage-site.ts';
import { arcDistance, STREET_EDGE_PROFILE, streetEdgeCuts, streetEdgeProfile, type EdgePoint, type StreetGap } from '../../../sim/world/street-edge.ts';
import { roadIndexAt, roadPointAt, roadSample, type Road } from '../../../sim/world/roads.ts';
import { junctionsOf } from '../../../sim/world/street-meetings.ts';
import { STREET_CROSSING, TOWN, type Crossing } from '../../../sim/world/town.ts';
import { WORLD, type Garage, type World } from '../../../sim/world/world.ts';
import { between, seededRandom } from '../random.ts';
import { surfaceMaps } from '../surfaces.ts';
import { coveredGaps, otherRoadsCover } from './road-junctions.ts';

export const STREET_EDGE = {
  ...STREET_EDGE_PROFILE,
  gradeY: GARAGE_SITE.gradeY,
  driveHalfWidth: GARAGE_SITE.driveHalfWidth,
  apronShoulders: 0.32,
  apronMouthShade: 0.94,
  tileMetres: 2.5,
  curbScanMetres: 2,
  curbTint: 0xf4f2ed,
  concreteRoughness: [0.79, 0.99],
  endDepth: 0.3,
  endShade: 0.94,
  sidewalkTint: 0xf2f1ec,
  sidewalkTintWet: 0xbcbab7,
  curbTintWet: 0xbfbdb8,
  curbSectionSamples: [3, 6],
  curbShade: [0.85, 1.04],
  sectionBevel: 0.027,
  jointRecess: 0.014,
  jointShade: 0.74,
  straightError: 0.00015,
  profileError: 0.00008,
  walkJointMetres: 1.85,
  walkAcrossJointMetres: 1.95,
  gutterJointMetres: 3.0,
  jointWidth: 0.015,
  curbNormal: 0.45,
  walkNormal: 0.44,
  curbAggregateFloor: 0.15,
  gutterWidth: 0.56,
  gutterCrease: 0.12,
  gutterLipLift: 0.004,
} as const;

const STREET_FOOTPRINT = { key: 'sidewalks', width: (other: Road): number => other.kind === 'street' ? TOWN.sidewalkWidth : 0 } as const;

export { garageApronDistance, garageWall } from '../../../sim/world/garage-site.ts';

export type { StreetGap } from '../../../sim/world/street-edge.ts';

export interface StreetDrive {
  readonly garage: Garage;
  readonly side: number;
  readonly at: number;
}

export interface StreetGaps {
  readonly junctions: readonly StreetGap[];
  readonly crossings: readonly StreetGap[];
  readonly drives: readonly StreetDrive[];
  readonly left: readonly StreetGap[];
  readonly right: readonly StreetGap[];
}

const streetGapCache = new WeakMap<World, WeakMap<readonly Crossing[], Map<Road, StreetGaps>>>();

export function streetGaps(world: World, road: Road, crossings: readonly Crossing[]): StreetGaps {
  let byCrossings = streetGapCache.get(world);
  if (!byCrossings) {
    byCrossings = new WeakMap();
    streetGapCache.set(world, byCrossings);
  }
  let byRoad = byCrossings.get(crossings);
  if (!byRoad) {
    byRoad = new Map();
    byCrossings.set(crossings, byRoad);
  }
  const cached = byRoad.get(road);
  if (cached) return cached;
  const edges = streetEdgeCuts(world).get(road), junctions = edges?.junctions ?? junctionsOf(world.roads, road).map(({ at }): StreetGap => [at, road.halfWidth + TOWN.sidewalkWidth]);
  const drives = world.garages.flatMap((garage) => {
    const spec = world.map.garages.find((candidate) => candidate.id === garage.id);
    return spec?.road === road.id ? [{ garage, side: spec.side, at: roadSample(road, roadIndexAt(road, spec.at)).s }] : [];
  });
  const cuts = crossings.filter((crossing) => crossing.road === road).map(({ s }): StreetGap => [s, STREET_CROSSING.halfWidth]);
  const others = otherRoadsCover(world.roads, road, STREET_FOOTPRINT);
  const band = (side: number): StreetGap[] => road.kind === 'street' ? coveredGaps(road, others, side * road.halfWidth, side * (road.halfWidth + TOWN.sidewalkWidth)) : [];
  const result: StreetGaps = { junctions, crossings: cuts, drives, left: [...edges?.walkBreaks[-1] ?? [], ...band(-1)], right: [...edges?.walkBreaks[1] ?? [], ...band(1)] };
  byRoad.set(road, result);
  return result;
}

export const sideJunctions = (gaps: StreetGaps, side: number): readonly StreetGap[] => side > 0 ? gaps.right : gaps.left;
export { streetEdgeProfile };

export function edgeGeometry(positions: number[], uvs: number[], shades: number[], indices: number[]): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(shades, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

interface ConcreteRow {
  readonly distance: number;
  readonly profile: readonly EdgePoint[];
  readonly shade: number;
  readonly start: boolean;
}

function needsCurbRow(road: Road, rows: readonly (readonly EdgePoint[])[], i: number, junctions: readonly StreetGap[]): boolean {
  const before = roadSample(road, i - 1), at = roadSample(road, i), after = roadSample(road, i + 1);
  if (Math.hypot(at.x - (before.x + after.x) / 2, at.z - (before.z + after.z) / 2) > STREET_EDGE.straightError) return true;
  if (Math.abs(before.tx - after.tx) + Math.abs(before.tz - after.tz) > STREET_EDGE.straightError) return true;
  if (junctions.some(([s, half]) => Math.abs(arcDistance(road, at.s, s) - half) <= road.spacing)) return true;
  const left = rows[i - 1], mid = rows[i], right = rows[i + 1];
  return mid?.some((point, k) => {
    const a = left?.[k], b = right?.[k];
    return !a || !b || Math.abs(point[1] - (a[1] + b[1]) / 2) > STREET_EDGE.profileError;
  }) ?? true;
}

function curbSections(road: Road, side: number, rows: readonly (readonly EdgePoint[])[], junctions: readonly StreetGap[]): ConcreteRow[] {
  const first = roadSample(road, 0);
  const random = seededRandom(Math.imul(Math.round(first.x), 67) ^ Math.imul(Math.round(first.z), 293) ^ side);
  const sections: ConcreteRow[] = [];
  for (let from = 0; from < rows.length - 1;) {
    const span = Math.floor(between(random, STREET_EDGE.curbSectionSamples[0], STREET_EDGE.curbSectionSamples[1] + 1));
    const to = Math.min(rows.length - 1, from + span);
    const shade = between(random, ...STREET_EDGE.curbShade);
    for (let i = from; i <= to; i++) {
      const profile = rows[i];
      if (!profile) continue;
      const distance = i * road.spacing;
      const end = i === from || i === to;
      if (end) {
        const lip = profile.map(([out, y, tone], k): EdgePoint => {
          const exposed = k > 0 && k < profile.length - 1;
          return [out, y - (exposed ? STREET_EDGE.jointRecess : 0), tone * (exposed ? STREET_EDGE.jointShade : 1)];
        });
        const adjacent = rows[i === from ? i + 1 : i - 1] ?? profile;
        const ratio = STREET_EDGE.sectionBevel / road.spacing;
        const bevel = profile.map(([out, y, tone], k): EdgePoint => [out, lerp(y, adjacent[k]?.[1] ?? y, ratio), tone]);
        const joint = { distance, profile: lip, shade, start: i === from };
        const crown = { distance: distance + (i === from ? STREET_EDGE.sectionBevel : -STREET_EDGE.sectionBevel), profile: bevel, shade, start: false };
        if (i === from) sections.push(joint, crown);
        else sections.push(crown, joint);
      } else if (needsCurbRow(road, rows, i, junctions)) sections.push({ distance, profile, shade, start: false });
    }
    from = to;
  }
  return sections;
}

function streetRibbon(road: Road, side: number, rows: readonly ConcreteRow[], junctions: readonly StreetGap[], capped = false): THREE.BufferGeometry {
  const positions: number[] = [], uvs: number[] = [], shades: number[] = [], indices: number[] = [];
  const stride = rows[0]?.profile.length ?? 0;
  const invSpacing = 1 / road.spacing;
  const ends: { readonly row: number; readonly start: boolean }[] = [];
  let running = false;
  const stop = (row: number): void => {
    if (running) ends.push({ row, start: false });
    running = false;
  };
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row) continue;
    const s = row.distance;
    const station = s * invSpacing;
    const nearest = Math.round(station);
    const sample = Math.abs(station - nearest) < 1e-6 ? roadSample(road, nearest) : roadPointAt(road, s);
    let across = 0;
    let previous: EdgePoint | undefined;
    for (const point of row.profile) {
      const [out, height, shade] = point;
      across += previous ? Math.hypot(out - previous[0], height - previous[1]) : out;
      previous = point;
      const lateral = side * (road.halfWidth + out);
      positions.push(sample.x + sample.nx * lateral, height, sample.z + sample.nz * lateral);
      uvs.push(across / STREET_EDGE.tileMetres, s / STREET_EDGE.tileMetres);
      shades.push(shade * row.shade, shade * row.shade, shade * row.shade);
    }
    const next = rows[i + 1];
    if (!next) stop(i);
    if (!next || next.start) continue;
    const mid = (Math.floor((s + next.distance) / 2 * invSpacing) + 0.5) * road.spacing;
    if (junctions.some(([at, half]) => arcDistance(road, at, mid) < half)) {
      stop(i);
      continue;
    }
    if (!running) ends.push({ row: i, start: true });
    running = true;
    for (let col = 0; col + 1 < stride; col++) {
      const a = i * stride + col, b = a + 1, c = a + stride, d = c + 1;
      if (side > 0) indices.push(a, c, b, b, c, d);
      else indices.push(a, b, c, b, d, c);
    }
  }
  if (capped && !road.closed) for (const end of ends) capEnd(end, side, stride, { positions, uvs, shades, indices });
  return edgeGeometry(positions, uvs, shades, indices);
}

interface EdgeBuffers {
  readonly positions: number[];
  readonly uvs: number[];
  readonly shades: number[];
  readonly indices: number[];
}

function slabMiddle(v: number): number {
  const slab = STREET_EDGE.walkJointMetres / STREET_EDGE.tileMetres;
  return (Math.floor(v / slab) + 0.4) * slab;
}

function capEnd({ row, start }: { readonly row: number; readonly start: boolean }, side: number, stride: number, { positions, uvs, shades, indices }: EdgeBuffers): void {
  for (let col = 0; col + 1 < stride; col++) {
    const base = positions.length / 3;
    for (const from of [row * stride + col, row * stride + col + 1]) {
      const x = positions[from * 3] ?? 0, y = positions[from * 3 + 1] ?? 0, z = positions[from * 3 + 2] ?? 0;
      const u = uvs[from * 2] ?? 0, v = slabMiddle(uvs[from * 2 + 1] ?? 0), shade = (shades[from * 3] ?? 1) * STREET_EDGE.endShade;
      positions.push(x, y, z, x, -STREET_EDGE.endDepth, z);
      uvs.push(u, v, u, v + (y + STREET_EDGE.endDepth) / STREET_EDGE.tileMetres);
      shades.push(shade, shade, shade, shade, shade, shade);
    }
    if ((side > 0) === start) indices.push(base, base + 2, base + 1, base + 2, base + 3, base + 1);
    else indices.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
  }
}

export function gutterPan(y: number): readonly EdgePoint[] {
  const gutterY = y + STREET_EDGE.gutterLipLift;
  return [
    [-STREET_EDGE.gutterWidth, gutterY, 0.72],
    [-STREET_EDGE.gutterWidth + 0.06, gutterY, 0.94],
    [-STREET_EDGE.gutterCrease, gutterY, 0.88],
    [0.01, gutterY, 0.52],
  ];
}

export function streetPavement(road: Road, side: number, y: number, junctions: readonly StreetGap[], crossings: readonly StreetGap[], drives: readonly StreetGap[]): { curb: THREE.BufferGeometry; walk: THREE.BufferGeometry; gutter: THREE.BufferGeometry } {
  const count = road.samples.length + (road.closed ? 1 : 0);
  const rows = Array.from({ length: count }, (_, i) => streetEdgeProfile(road, i * road.spacing, y, junctions, crossings, drives));
  const gutterProfile = gutterPan(y);
  const gutterRows: ConcreteRow[] = Array.from({ length: count }, (_, i) => ({
    distance: i * road.spacing,
    profile: gutterProfile,
    shade: 0.96 + Math.sin(i * 1.7 + side) * 0.04,
    start: false,
  }));
  return {
    curb: streetRibbon(road, side, curbSections(road, side, rows.map(({ curb }) => curb), junctions), junctions, true),
    walk: streetRibbon(road, side, rows.map(({ walk }, i) => ({ distance: i * road.spacing, profile: walk, shade: 1, start: false })), junctions, true),
    gutter: streetRibbon(road, side, gutterRows, [...junctions, ...crossings, ...drives]),
  };
}

export function garageApron(garage: Garage, road: Road, at: number, side: number): THREE.BufferGeometry {
  const positions: number[] = [], uvs: number[] = [], shades: number[] = [], indices: number[] = [];
  const { sine: forward, cosine: depth, back, shear } = apronFrame(garage);
  const sidewalk = road.kind === 'street' ? TOWN.sidewalkWidth : 0;
  const mouthAlong = WORLD.garagePadRadius - sidewalk;
  for (const along of [APRON_BACK, 0, mouthAlong]) {
    const width = apronHalfWidth(along);
    for (const fraction of [-1, -1 + STREET_EDGE.apronShoulders / width, 1 - STREET_EDGE.apronShoulders / width, 1]) {
      const across = fraction * width;
      const edge = Math.abs(fraction) === 1;
      const y = edge ? STREET_EDGE.gradeY : STREET_EDGE.apronY;
      if (along === mouthAlong) {
        const mouth = roadPointAt(road, at + side * across);
        const setback = side * (road.halfWidth + sidewalk);
        positions.push(mouth.x + mouth.nx * setback, STREET_EDGE.apronY, mouth.z + mouth.nz * setback);
      } else {
        const reach = along === APRON_BACK ? back + across * shear : along;
        positions.push(garage.x + forward * reach + depth * across, y, garage.z + depth * reach - forward * across);
      }
      uvs.push(across / STREET_EDGE.tileMetres, along / STREET_EDGE.tileMetres);
      const shade = (edge ? 0.76 : 1) * (along === mouthAlong ? STREET_EDGE.apronMouthShade : 1);
      shades.push(shade, shade, shade);
    }
  }
  for (let row = 0; row < 2; row++) for (let col = 0; col < 3; col++) {
    const a = row * 4 + col;
    indices.push(a, a + 4, a + 1, a + 1, a + 4, a + 5);
  }
  return edgeGeometry(positions, uvs, shades, indices);
}

const SOILING = {
  grit: 0.16,
  tideMark: 0.095,
  deposit: 0.18,
} as const;

export function streetConcrete(curb: boolean, wetness: THREE.IUniform<number>, gutter = false): THREE.MeshStandardMaterial {
  const relief = curb ? STREET_EDGE.curbNormal : STREET_EDGE.walkNormal;
  const material = new THREE.MeshStandardMaterial({
    ...surfaceMaps(curb ? 'kerb' : 'sidewalk', curb ? STREET_EDGE.tileMetres / STREET_EDGE.curbScanMetres : 1), vertexColors: true, roughness: 0.96, normalScale: new THREE.Vector2(relief, relief),
    color: curb ? STREET_EDGE.curbTint : STREET_EDGE.sidewalkTint,
  });
  const dry = material.color;
  const damp = new THREE.Color(curb ? STREET_EDGE.curbTintWet : STREET_EDGE.sidewalkTintWet);
  const wetTint = new THREE.Color(damp.r / dry.r, damp.g / dry.g, damp.b / dry.b);
  material.customProgramCacheKey = () => curb ? 'malibu-concrete-curb' : gutter ? 'malibu-concrete-gutter' : 'malibu-concrete-walk';
  const slabShader = curb
    ? 'float recess = 0.0;\nvec3 slabTint = vec3(1.0);'
    : gutter
      ? `float along = vMapUv.y * ${STREET_EDGE.tileMetres.toFixed(3)};
float across = vMapUv.x * ${STREET_EDGE.tileMetres.toFixed(3)};
float period = ${STREET_EDGE.gutterJointMetres.toFixed(3)};
float joint = abs(mod(along + period * 0.5, period) - period * 0.5);
float pixel = max(fwidth(along), 0.001);
float recess = stripeCoverage(joint, ${STREET_EDGE.jointWidth.toFixed(3)}, pixel) * (1.0 - smoothstep(0.06, 0.28, pixel));
float creaseStain = 1.0 - smoothstep(0.03, 0.22, abs(across + 0.11));
float residue = 1.0 - smoothstep(0.0, 0.11, joint);
vec3 slabTint = vec3(1.0 - creaseStain * 0.28 - residue * ${SOILING.deposit} * (1.0 - smoothstep(0.06, 0.28, pixel)));`
      : `float along = vMapUv.y * ${STREET_EDGE.tileMetres.toFixed(3)};
float across = vMapUv.x * ${STREET_EDGE.tileMetres.toFixed(3)};
float period = ${STREET_EDGE.walkJointMetres.toFixed(3)};
float acrossPeriod = ${STREET_EDGE.walkAcrossJointMetres.toFixed(3)};
float jointAlong = abs(mod(along + period * 0.5, period) - period * 0.5);
float jointAcross = abs(mod(across + acrossPeriod * 0.5, acrossPeriod) - acrossPeriod * 0.5);
float pixelAlong = max(fwidth(along), 0.001);
float pixelAcross = max(fwidth(across), 0.001);
float width = ${STREET_EDGE.jointWidth.toFixed(3)};
float recessAlong = stripeCoverage(jointAlong, width, pixelAlong) * (1.0 - smoothstep(0.06, 0.28, pixelAlong));
float interiorWalk = smoothstep(0.45, 0.72, across) * (1.0 - smoothstep(3.45, 3.80, across));
float recessAcross = stripeCoverage(jointAcross, width * 0.92, pixelAcross) * (1.0 - smoothstep(0.06, 0.28, pixelAcross)) * interiorWalk;
float recess = max(recessAlong, recessAcross);
vec2 slabId = vec2(floor(along / period), floor(across / acrossPeriod));
float slabRand = slabHash(slabId);
float slabWarm = slabHash(slabId + vec2(19.0, 7.0));
vec3 slabTint = mix(vec3(1.04, 1.0, 0.936), vec3(0.94, 0.97, 1.025), slabWarm) * mix(0.85, 1.09, slabRand);
float walkEdge = min(jointAlong, mix(0.32, jointAcross, interiorWalk));
float grime = 1.0 - smoothstep(0.0, ${SOILING.tideMark}, walkEdge);
float walkFootprint = max(pixelAlong, pixelAcross);
float debris = sampledDiffuseColor.r * 2.7 + slabRand * 0.23;
float walkFade = 1.0 - smoothstep(0.04, 0.24, walkFootprint);
slabTint *= 1.0 - grime * clamp(1.0 - debris, 0.16, 0.50) * walkFade;
slabTint *= 1.0 + (clamp(debris, 0.0, 1.0) - 0.52) * ${SOILING.grit} * walkFade;`;
  const wetGloss = gutter ? '0.30' : '0.24';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uPavementWet = wetness;
    shader.uniforms.uPavementTint = { value: wetTint };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uPavementWet;\nuniform vec3 uPavementTint;\nfloat slabHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }\n${PIXEL_STRIPE}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
${curb ? `diffuseColor.rgb = mix(diffuseColor.rgb, diffuse * ${STREET_EDGE.curbAggregateFloor.toFixed(3)}, 0.24);` : ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
${slabShader}
diffuseColor.rgb *= slabTint * mix(vec3(1.0), uPavementTint, uPavementWet) * (1.0 - recess * 0.44);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\nroughnessFactor = clamp(mix(${STREET_EDGE.concreteRoughness.join(', ')}, roughnessFactor) * (1.0 - uPavementWet * ${wetGloss}) + recess * 0.08, 0.0, 1.0);`);
  };
  return material;
}

export function driveCuts(world: World, road: Road, side: number, gaps: StreetGaps): StreetGap[] {
  return [
    ...gaps.drives.filter((drive) => drive.side === side).map(({ at }): StreetGap => [at, STREET_EDGE.driveHalfWidth]),
    ...(world.grocery?.drives ?? []).filter((drive) => drive.road === road.id && drive.side === side).map(({ s, halfWidth }): StreetGap => [s, halfWidth]),
  ];
}
