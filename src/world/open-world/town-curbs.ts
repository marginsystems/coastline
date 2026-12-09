import { PIXEL_STRIPE } from '../../render/pixel-stripe.ts';
import * as THREE from 'three';
import { lerp, smoothstep } from '../../../sim/math.ts';
import { roadIndexAt, roadPointAt, roadSample, type Road } from '../../../sim/world/roads.ts';
import { STREET_CROSSING, TOWN, type Crossing } from '../../../sim/world/town.ts';
import { WORLD, type Garage, type World } from '../../../sim/world/world.ts';
import { between, seededRandom } from '../random.ts';
import { surfaceMaps } from '../surfaces.ts';

export const STREET_EDGE = {
  gradeY: -0.034,
  toeBelowRoad: 0.014,
  loweredLip: 0.019,
  gutterLean: 0.025,
  rollRadius: 0.052,
  topLength: 0.084,
  backfall: 0.024,
  grassShoulder: 0.36,
  landingMetres: 1.26,
  driveHalfWidth: 5.6,
  driveTaper: 2.8,
  drivewayLanding: 0.025,
  apronY: 0.024,
  apronShoulders: 0.32,
  apronMouthShade: 0.94,
  apronDoorWidth: 5.05,
  apronWallOverlap: 0.08,
  tileMetres: 2.5,
  curbScanMetres: 2,
  curbTint: 0xf4f2ed,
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
  walkJointMetres: 3.2,
  jointWidth: 0.013,
  curbNormal: 0.45,
  walkNormal: 0.42,
  curbAggregateFloor: 0.15,
} as const;

export type StreetGap = readonly [at: number, halfWidth: number];

export interface StreetDrive {
  readonly garage: Garage;
  readonly side: number;
  readonly at: number;
}

export interface StreetGaps {
  readonly junctions: readonly StreetGap[];
  readonly crossings: readonly StreetGap[];
  readonly drives: readonly StreetDrive[];
}

export function streetGaps(world: World, road: Road, crossings: readonly Crossing[]): StreetGaps {
  const layout = world.map.roads.find((candidate) => candidate.id === road.id);
  const shared = (x: number, z: number): boolean => world.map.roads.filter((other) => other.points.some(([px, pz]) => px === x && pz === z)).length > 1;
  const junctions = (layout?.points ?? []).flatMap(([x, z], index): StreetGap[] => {
    const at = road.controlAt[index];
    return shared(x, z) && at !== undefined ? [[at, road.halfWidth + TOWN.sidewalkWidth]] : [];
  });
  const drives = world.garages.flatMap((garage) => {
    const spec = world.map.garages.find((candidate) => candidate.id === garage.id);
    return spec?.road === road.id ? [{ garage, side: spec.side, at: roadSample(road, roadIndexAt(road, spec.at)).s }] : [];
  });
  const cuts = crossings.filter((crossing) => crossing.road === road).map(({ s }): StreetGap => [s, STREET_CROSSING.halfWidth]);
  return { junctions, crossings: cuts, drives };
}
type EdgePoint = readonly [out: number, y: number, shade: number];

function arcDistance(road: Road, a: number, b: number): number {
  const d = Math.abs(a - b);
  return road.closed ? Math.min(d, road.length - d) : d;
}

function dropAt(road: Road, s: number, cuts: readonly StreetGap[], taper: number): number {
  let drop = 0;
  for (const [at, width] of cuts) drop = Math.max(drop, 1 - smoothstep(width, width + taper, arcDistance(road, at, s)));
  return drop;
}

export function streetEdgeProfile(road: Road, s: number, y: number, junctions: readonly StreetGap[], crossings: readonly StreetGap[], drives: readonly StreetGap[]): { curb: readonly EdgePoint[]; walk: readonly EdgePoint[] } {
  const junction = dropAt(road, s, junctions, STREET_CROSSING.taper);
  const crossing = Math.max(junction, dropAt(road, s, crossings, STREET_CROSSING.taper));
  const drive = dropAt(road, s, drives, STREET_EDGE.driveTaper);
  const drop = Math.max(crossing, drive);
  const crest = lerp(TOWN.curbHeight, y + STREET_EDGE.loweredLip, drop);
  const toe = y - STREET_EDGE.toeBelowRoad;
  const landing = lerp(lerp(STREET_CROSSING.walkY, crest, crossing), STREET_EDGE.drivewayLanding, drive);
  const slopeEnd = lerp(STREET_CROSSING.walkY, STREET_EDGE.drivewayLanding, drive);
  const back = lerp(TOWN.curbHeight - STREET_EDGE.backfall, STREET_EDGE.drivewayLanding, drive);
  const verge = lerp(STREET_EDGE.gradeY, STREET_EDGE.apronY, drive);
  return {
    curb: [
      [0, toe, 0.66],
      [STREET_EDGE.gutterLean, lerp(toe, crest, 0.66), 0.83],
      [STREET_EDGE.rollRadius, lerp(toe, crest, 0.92), 0.96],
      [STREET_EDGE.topLength, crest, 1],
      [TOWN.curbWidth, crest, 0.95],
    ],
    walk: [
      [TOWN.curbWidth, crest, 0.96],
      [STREET_CROSSING.landingEnd, landing, 1],
      [STREET_CROSSING.landingEnd + STREET_EDGE.landingMetres, slopeEnd, 0.99],
      [TOWN.sidewalkWidth - STREET_EDGE.grassShoulder, back, 0.94],
      [TOWN.sidewalkWidth, verge, 0.76 + drive * 0.18],
    ],
  };
}

function edgeGeometry(positions: number[], uvs: number[], shades: number[], indices: number[]): THREE.BufferGeometry {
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

function streetRibbon(road: Road, side: number, rows: readonly ConcreteRow[], junctions: readonly StreetGap[]): THREE.BufferGeometry {
  const positions: number[] = [], uvs: number[] = [], shades: number[] = [], indices: number[] = [];
  const stride = rows[0]?.profile.length ?? 0;
  for (const [i, row] of rows.entries()) {
    const s = row.distance;
    const sample = roadPointAt(road, s);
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
    if (!next || next.start) continue;
    const mid = (s + next.distance) / 2;
    if (junctions.some(([at, half]) => arcDistance(road, at, mid) < half)) continue;
    for (let col = 0; col + 1 < stride; col++) {
      const a = i * stride + col, b = a + 1, c = a + stride, d = c + 1;
      if (side > 0) indices.push(a, c, b, b, c, d);
      else indices.push(a, b, c, b, d, c);
    }
  }
  return edgeGeometry(positions, uvs, shades, indices);
}

export function streetPavement(road: Road, side: number, y: number, junctions: readonly StreetGap[], crossings: readonly StreetGap[], drives: readonly StreetGap[]): { curb: THREE.BufferGeometry; walk: THREE.BufferGeometry } {
  const count = road.samples.length + (road.closed ? 1 : 0);
  const rows = Array.from({ length: count }, (_, i) => streetEdgeProfile(road, i * road.spacing, y, junctions, crossings, drives));
  return {
    curb: streetRibbon(road, side, curbSections(road, side, rows.map(({ curb }) => curb), junctions), junctions),
    walk: streetRibbon(road, side, rows.map(({ walk }, i) => ({ distance: i * road.spacing, profile: walk, shade: 1, start: false })), junctions),
  };
}

export function garageWall(garage: Garage): { x: number; z: number; yaw: number; span: number; depth: number } {
  const { minX, maxX, minZ, maxZ } = garage.building;
  const sx = Math.sin(garage.yaw), cz = Math.cos(garage.yaw);
  const crosswise = Math.abs(sx) > Math.abs(cz);
  const yaw = crosswise ? Math.sign(sx) * Math.PI / 2 : cz < 0 ? Math.PI : 0;
  return {
    x: crosswise ? (sx > 0 ? maxX : minX) : (minX + maxX) / 2,
    z: crosswise ? (minZ + maxZ) / 2 : cz > 0 ? maxZ : minZ,
    yaw,
    span: crosswise ? maxZ - minZ : maxX - minX,
    depth: crosswise ? maxX - minX : maxZ - minZ,
  };
}

interface ApronFrame { readonly sine: number; readonly cosine: number; readonly back: number; readonly shear: number }
const apronFrames = new WeakMap<Garage, ApronFrame>();

function apronFrame(garage: Garage): ApronFrame {
  const cached = apronFrames.get(garage);
  if (cached) return cached;
  const wall = garageWall(garage);
  const normalX = Math.sin(wall.yaw), normalZ = Math.cos(wall.yaw);
  const turn = garage.yaw - wall.yaw;
  const cosine = Math.cos(turn);
  const normalGap = (wall.x - garage.x) * normalX + (wall.z - garage.z) * normalZ;
  const frame = {
    sine: Math.sin(garage.yaw),
    cosine: Math.cos(garage.yaw),
    back: (normalGap - STREET_EDGE.apronWallOverlap) / cosine,
    shear: Math.sin(turn) / cosine,
  };
  apronFrames.set(garage, frame);
  return frame;
}

const APRON_FRONT = WORLD.garagePadRadius - TOWN.sidewalkWidth;
const APRON_BACK = -WORLD.garageBack - STREET_EDGE.apronWallOverlap;

function apronHalfWidth(along: number): number {
  return lerp(STREET_EDGE.apronDoorWidth, STREET_EDGE.driveHalfWidth, smoothstep(APRON_BACK, APRON_FRONT, along));
}

export function garageApronDistance(garage: Garage, x: number, z: number): number {
  const { sine, cosine, back, shear } = apronFrame(garage);
  const dx = x - garage.x, dz = z - garage.z;
  const along = dx * sine + dz * cosine;
  const across = dx * cosine - dz * sine;
  return Math.hypot(Math.max(0, Math.abs(across) - apronHalfWidth(along)), Math.max(0, along - APRON_FRONT, back + across * shear - along));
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

export function streetConcrete(curb: boolean, wetness: THREE.IUniform<number>): THREE.MeshStandardMaterial {
  const relief = curb ? STREET_EDGE.curbNormal : STREET_EDGE.walkNormal;
  const material = new THREE.MeshStandardMaterial({
    ...surfaceMaps(curb ? 'kerb' : 'sidewalk', curb ? STREET_EDGE.tileMetres / STREET_EDGE.curbScanMetres : 1), vertexColors: true, roughness: 0.96, normalScale: new THREE.Vector2(relief, relief),
    color: curb ? STREET_EDGE.curbTint : STREET_EDGE.sidewalkTint,
  });
  const dry = material.color;
  const damp = new THREE.Color(curb ? STREET_EDGE.curbTintWet : STREET_EDGE.sidewalkTintWet);
  const wetTint = new THREE.Color(damp.r / dry.r, damp.g / dry.g, damp.b / dry.b);
  material.customProgramCacheKey = () => curb ? 'malibu-concrete-curb' : 'malibu-concrete-walk';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uPavementWet = wetness;
    shader.uniforms.uPavementTint = { value: wetTint };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uPavementWet;\nuniform vec3 uPavementTint;\n${PIXEL_STRIPE}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
${curb ? `diffuseColor.rgb = mix(diffuseColor.rgb, diffuse * ${STREET_EDGE.curbAggregateFloor.toFixed(3)}, 0.24);` : ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
${curb ? 'float recess = 0.0;' : `float along = vMapUv.y * ${STREET_EDGE.tileMetres.toFixed(3)};
float period = ${STREET_EDGE.walkJointMetres.toFixed(3)};
float joint = abs(mod(along + period * 0.5, period) - period * 0.5);
float pixel = max(fwidth(along), 0.001);
float width = ${STREET_EDGE.jointWidth.toFixed(3)};
float recess = stripeCoverage(joint, width, pixel) * (1.0 - smoothstep(0.06, 0.28, pixel));`}
diffuseColor.rgb *= mix(vec3(1.0), uPavementTint, uPavementWet) * (1.0 - recess * 0.37);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor *= 1.0 - uPavementWet * 0.24;');
  };
  return material;
}
