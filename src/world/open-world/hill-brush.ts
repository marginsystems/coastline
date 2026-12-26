import * as THREE from 'three';
import { moundSurfaceHeight } from '../../../sim/world/mound-height.ts';
import { onAnyRoad } from '../../../sim/world/roads.ts';
import type { MoundSpec } from '../../../sim/world/malibu.ts';
import type { Block, World } from '../../../sim/world/world.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { freezeStaticTransforms } from '../../three-kit/freeze-static.ts';
import { groundShineGlsl } from '../ground-shine.ts';
import { between, seededRandom, type Random } from '../random.ts';
import { filteredLeafAlpha } from '../../render/foliage-coverage.ts';
import { leafMap } from './brush-leaves.ts';
import { sprayAtlas } from './coastal-sprays.ts';
import { patchNoise } from './patch-noise.ts';
import { sectors } from './visibility.ts';

export const HILL_BRUSH = {
  seed: 4127,
  minHillHeight: 7,
  patchMetres: 58, clumpMetres: 15, patchShare: 0.66,
  edge: [0.37, 0.57],
  northBias: 0.2, slopeBias: 0.25, aspectSlope: [0.02, 0.12],
  rise: [0.8, 5],
  rock: [0.16, 0.36], rockLoss: 0.6,
  strayShare: 0.05, strayScale: 0.42,
  spacing: 2.8, backdropSpacing: 7.4, jitter: 0.95,
  radius: [0.9, 3.1], backdropRadius: [2.2, 4.8], small: 1.3,
  tall: [0.5, 0.82], sink: 0.16, lean: 0.55,
  roadMargin: 4, blockMargin: 5, step: 0.8,
  core: { sides: 6, rings: [[0.6, -0.12], [0.5, 0.34]], top: 0.56, bulge: 0.16, shade: [0.24, 0.4, 0.5] },
  sheets: [
    { count: 6, foot: [0.74, -0.14], head: [0.5, 0.7], width: 0.62, shade: [0.6, 0.94] },
    { count: 5, foot: [0.2, 0.06], head: [0.56, 0.9], width: 0.56, shade: [0.7, 1.02] },
    { count: 3, foot: [0.42, 0.34], head: [-0.24, 0.98], width: 0.54, shade: [0.76, 1.08] },
  ],
  sheet: { across: 1.1, tall: 0.84, lean: 0.27, aspect: 0.83, vary: 0.22, skew: 0.24, roll: 0.13, taper: 0.8, edgeOn: [0.12, 0.42], normalLift: 0.45, inset: 0.06, atlas: [0.25, 0.5] },
  sector: 130,
  thin: { near: 220, far: 900, keep: 0.42 },
  leafMetres: 0.9, coreGap: 0.45, sprayPerMetre: 1.15, lens: [0.9, 3],
  leafShade: [0.3, 1.5], leafMean: [0.105, 0.15, 0.034],
  bump: 0.75, upright: 0.35, roughness: 0.95, threshold: 0.29,
  tints: [[0.62, 0.62, 0.6], [0.8, 0.8, 0.72], [0.8, 0.78, 1.0], [0.98, 0.74, 0.8]],
  tintShares: [0.48, 0.84, 0.96, 1],
  tintVary: [0.78, 1.2],
} as const;

export interface BrushShrub {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
  readonly height: number;
  readonly turn: number;
  readonly tint: readonly [number, number, number];
  readonly tilt: readonly [number, number];
}

const smooth = (low: number, high: number, value: number): number => THREE.MathUtils.smoothstep(value, low, high);

export function brushCover(x: number, y: number, z: number, normal: { readonly x: number; readonly y: number; readonly z: number }): number {
  const look = HILL_BRUSH, slope = 1 - normal.y, across = Math.hypot(normal.x, normal.z);
  const north = across > 1e-4 ? -normal.z / across * smooth(...look.aspectSlope, slope) : 0;
  const field = patchNoise(x / look.patchMetres, z / look.patchMetres) * look.patchShare + patchNoise(x / look.clumpMetres + 53, z / look.clumpMetres + 31) * (1 - look.patchShare);
  return smooth(...look.edge, field + north * look.northBias + slope * look.slopeBias) * smooth(...look.rise, y);
}

export function brushCovered(geometry: THREE.BufferGeometry): void {
  const position = geometry.getAttribute('position'), normal = geometry.getAttribute('normal'), cover = new Float32Array(position.count);
  for (let i = 0; i < position.count; i++) {
    cover[i] = brushCover(position.getX(i), position.getY(i), position.getZ(i), { x: normal.getX(i), y: normal.getY(i), z: normal.getZ(i) });
  }
  geometry.setAttribute('brushCover', new THREE.BufferAttribute(cover, 1));
}

type Plot = Pick<Block, 'minX' | 'maxX' | 'minZ' | 'maxZ'>;

const touches = (plot: Plot, x: number, z: number, reachX: number, reachZ: number): boolean =>
  x > plot.minX - reachX && x < plot.maxX + reachX && z > plot.minZ - reachZ && z < plot.maxZ + reachZ;

export function shrubTint(random: Random): readonly [number, number, number] {
  const pick = random(), at = HILL_BRUSH.tintShares.findIndex((share) => pick < share), [r, g, b] = HILL_BRUSH.tints[at] ?? HILL_BRUSH.tints[0];
  const vary = between(random, ...HILL_BRUSH.tintVary);
  return [r * vary, g * vary, b * vary];
}

export function planHillBrush(world: World, mound: MoundSpec, neighbours: readonly MoundSpec[], foreground: boolean): BrushShrub[] {
  const look = HILL_BRUSH;
  if (mound.height < look.minHillHeight) return [];
  const random = seededRandom(look.seed + Math.round(mound.x * 31 + mound.z * 17));
  const spacing = foreground ? look.spacing : look.backdropSpacing, [least, most] = foreground ? look.radius : look.backdropRadius;
  const others = neighbours.filter((other) => other !== mound && Math.abs(other.x - mound.x) < other.rx + mound.rx && Math.abs(other.z - mound.z) < other.rz + mound.rz);
  const { blockMargin, roadMargin } = look;
  const plots: Plot[] = foreground ? [...world.blocks, ...world.houseLots.map((lot) => lot.yard)].filter((plot) => touches(plot, mound.x, mound.z, mound.rx + blockMargin, mound.rz + blockMargin)) : [];
  const shrubs: BrushShrub[] = [];
  for (let gx = -mound.rx; gx <= mound.rx; gx += spacing) for (let gz = -mound.rz; gz <= mound.rz; gz += spacing) {
    const x = mound.x + gx + (random() - 0.5) * spacing * look.jitter, z = mound.z + gz + (random() - 0.5) * spacing * look.jitter;
    const roll = random(), size = random(), turn = random() * Math.PI * 2, tint = shrubTint(random), tall = between(random, ...look.tall);
    if (((x - mound.x) / mound.rx) ** 2 + ((z - mound.z) / mound.rz) ** 2 >= 1) continue;
    const y = moundSurfaceHeight(mound, x, z);
    if (y <= look.rise[0]) continue;
    const east = moundSurfaceHeight(mound, x + look.step, z) - y, south = moundSurfaceHeight(mound, x, z + look.step) - y;
    const length = Math.hypot(east, look.step, south), normal = { x: -east / length, y: look.step / length, z: -south / length };
    const cover = brushCover(x, y, z, normal), chance = Math.max(look.strayShare, cover) * (1 - look.rockLoss * smooth(...look.rock, 1 - normal.y));
    if (roll >= chance || others.some((other) => moundSurfaceHeight(other, x, z) > y) || plots.some((plot) => touches(plot, x, z, blockMargin, blockMargin))) continue;
    if (foreground && onAnyRoad(world.index, x, z, roadMargin)) continue;
    const radius = (least + (most - least) * size ** look.small) * (look.strayScale + (1 - look.strayScale) * cover);
    shrubs.push({ x, y: y - radius * look.sink, z, radius, height: radius * tall, turn, tint, tilt: [normal.x * look.lean, normal.z * look.lean] });
  }
  return shrubs;
}

export function shrubShape(): THREE.BufferGeometry {
  const { core, sheets, sheet } = HILL_BRUSH, random = seededRandom(HILL_BRUSH.seed);
  const points: number[] = [], normals: number[] = [], uvs: number[] = [], leafy: number[] = [], shades: number[] = [], faces: number[] = [];
  const place = (at: THREE.Vector3, out: THREE.Vector3, u: number, v: number, leaf: number, shade: number): void => {
    points.push(at.x, at.y, at.z);
    out.normalize();
    normals.push(out.x, out.y, out.z);
    uvs.push(u, v);
    leafy.push(leaf);
    shades.push(shade);
  };
  core.rings.forEach(([reach, y], ring) => {
    for (let s = 0; s < core.sides; s++) {
      const angle = s / core.sides * Math.PI * 2, r = reach * (1 + (random() - 0.5) * 2 * core.bulge), at = new THREE.Vector3(Math.cos(angle) * r, y, Math.sin(angle) * r);
      place(at, at.clone(), 0, 0, 0, core.shade[ring === 0 ? 0 : 1]);
    }
  });
  const cap = core.sides * core.rings.length;
  place(new THREE.Vector3(0, core.top, 0), new THREE.Vector3(0, 1, 0), 0, 0, 0, core.shade[2]);
  for (let s = 0; s < core.sides; s++) {
    const next = (s + 1) % core.sides, above = s + core.sides, aboveNext = next + core.sides;
    faces.push(s, above, next, next, above, aboveNext, above, cap, aboveNext);
  }
  for (const { count, foot, head, width, shade } of sheets) for (let i = 0; i < count; i++) {
    const angle = (i + random() * 0.5) / count * Math.PI * 2, c = Math.cos(angle), s = Math.sin(angle), skew = (random() - 0.5) * sheet.skew, roll = (random() - 0.5) * 2 * sheet.roll;
    const first = points.length / 3, flip = i % 2 ? 1 : -1, grown = 1 + (random() - 0.5) * 2 * sheet.vary;
    for (const [v, [reach, high]] of [foot, head].entries()) for (const side of [-1, 1]) {
      const out = v ? reach * grown : reach, across = side * width * (v ? sheet.taper : 1) + skew * v, at = new THREE.Vector3(c * out - s * across, (v ? high * grown : high) + across * roll, s * out + c * across);
      place(at, new THREE.Vector3(at.x, sheet.normalLift + Math.max(0, at.y), at.z), 0.5 + side * flip * 0.5, v, 1, shade[v] ?? 1);
    }
    faces.push(first, first + 2, first + 1, first + 1, first + 2, first + 3);
  }
  const shape = new THREE.BufferGeometry();
  shape.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  shape.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  shape.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  shape.setAttribute('leafy', new THREE.Float32BufferAttribute(leafy, 1));
  shape.setAttribute('shade', new THREE.Float32BufferAttribute(shades, 1));
  shape.setIndex(faces);
  return shape;
}

const glsl = (value: number): string => Number.isInteger(value) ? `${value}.0` : `${value}`;
const pair = (values: readonly number[]): string => values.map(glsl).join(', ');

export function brushMaterial(): THREE.MeshStandardMaterial {
  const look = HILL_BRUSH, leaves = { value: leafMap() };
  const material = new THREE.MeshStandardMaterial({ map: sprayAtlas(), roughness: look.roughness, side: THREE.DoubleSide, alphaTest: look.threshold, alphaToCoverage: true });
  material.customProgramCacheKey = () => 'malibu-hill-brush';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uBrushLeaf = leaves;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute float leafy;
attribute float shade;
varying vec3 vBrush;
varying vec3 vBrushOut;
varying vec2 vBrushLook;
flat varying float vBrushKind;`)
      .replace('#include <uv_vertex>', `#include <uv_vertex>
#ifdef USE_MAP
vec2 brushMetres = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));
float brushLong = length(brushMetres * vec2(${pair([look.sheet.lean, look.sheet.tall])}));
float brushSprays = max(1.0, floor(brushMetres.x * ${glsl(look.sheet.across)} / (brushLong * ${glsl(look.sheet.aspect)}) + 0.5));
vMapUv *= vec2(brushSprays, 1.0) * vec2(${pair(look.sheet.atlas)});
vBrushKind = mod(float(gl_InstanceID), 2.0);
#endif`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vBrush = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
vBrushOut = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);
vBrushLook = vec2(leafy, shade);`);
    shader.fragmentShader = filteredLeafAlpha(shader.fragmentShader)
      .replace('#include <common>', '#include <common>\nuniform sampler2D uBrushLeaf;\nvarying vec3 vBrush;\nvarying vec3 vBrushOut;\nvarying vec2 vBrushLook;\nflat varying float vBrushKind;')
      .replace('#include <map_fragment>', `vec3 brushOut = normalize(vBrushOut);
vec3 brushAt = vBrush / ${glsl(look.leafMetres)};
vec3 brushShare = brushOut * brushOut;
vec4 brushLeaf = texture2D(uBrushLeaf, brushAt.xz) * brushShare.y + texture2D(uBrushLeaf, brushAt.zy) * brushShare.x + texture2D(uBrushLeaf, brushAt.xy) * brushShare.z;
vec4 brushSpray = vec4(${pair(look.leafMean)}, 1.0) * vec4(vec3(mix(${pair(look.leafShade)}, brushLeaf.r)), 1.0);
#ifdef USE_MAP
vec2 brushCells = vec2(${pair(look.sheet.atlas)});
vec2 brushFlat = (vBrush.xz + vBrush.yy * vec2(0.6, 0.8)) * ${glsl(look.sprayPerMetre)};
vec2 brushTile = vBrushLook.x > 0.5 ? vMapUv / brushCells : brushFlat;
vec2 brushSpot = vec2(vBrushKind, mod(floor(brushTile.x) + floor(brushTile.y), 2.0)) + ${glsl(look.sheet.inset)} + fract(brushTile) * ${glsl(1 - 2 * look.sheet.inset)};
vec2 brushDx = vBrushLook.x > 0.5 ? dFdx(vMapUv) : dFdx(brushFlat) * brushCells;
vec2 brushDy = vBrushLook.x > 0.5 ? dFdy(vMapUv) : dFdy(brushFlat) * brushCells;
vec4 brushTwig = textureGrad(map, brushSpot * brushCells, brushDx, brushDy);
vec3 brushFace = normalize(cross(dFdx(vBrush), dFdy(vBrush)));
brushTwig.a *= vBrushLook.x > 0.5 ? smoothstep(${pair(look.sheet.edgeOn)}, abs(dot(brushFace, normalize(cameraPosition - vBrush)))) : 1.0;
brushSpray = vBrushLook.x > 0.5 ? brushTwig : vec4(mix(brushSpray.rgb * ${glsl(look.coreGap)}, brushTwig.rgb, brushTwig.a), 1.0);
float brushLens = smoothstep(${pair(look.lens)}, distance(cameraPosition, vBrush));
if (brushLens < fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))))) discard;
#endif
diffuseColor *= vec4(brushSpray.rgb * vBrushLook.y, brushSpray.a);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
vec2 brushTilt = (brushLeaf.gb * 2.0 - 1.0) * ${glsl(look.bump)};
vec3 brushNormal = normalize(brushOut + vec3(brushTilt.x, ${glsl(look.upright)}, brushTilt.y));
normal = normalize((viewMatrix * vec4(brushNormal, 0.0)).xyz);`)
      .replace('#include <lights_fragment_end>', groundShineGlsl(undefined, 'loose'));
  };
  return material;
}

export function drawnShare(metres: number): number {
  const { near, far, keep } = HILL_BRUSH.thin;
  return 1 - (1 - keep) * smooth(near, far, metres);
}

export function buildHillBrush(shrubs: readonly BrushShrub[]): THREE.Group {
  const group = new THREE.Group();
  group.name = 'Malibu hill brush';
  if (!shrubs.length) return group;
  const shape = shrubShape(), material = brushMaterial(), eye = new THREE.Vector3();
  const matrix = new THREE.Matrix4(), seat = new THREE.Vector3(), size = new THREE.Vector3(), spin = new THREE.Quaternion(), lean = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), tint = new THREE.Color();
  for (const cell of sectors(shrubs, HILL_BRUSH.sector)) {
    const batch = new THREE.InstancedMesh(shape, material, cell.length);
    [...cell].sort((a, b) => b.radius - a.radius).forEach((shrub, i) => {
      lean.setFromUnitVectors(up, seat.set(shrub.tilt[0], 1, shrub.tilt[1]).normalize());
      matrix.compose(seat.set(shrub.x, shrub.y, shrub.z), lean.multiply(spin.setFromAxisAngle(up, shrub.turn)), size.set(shrub.radius, shrub.height, shrub.radius));
      batch.setMatrixAt(i, matrix);
      batch.setColorAt(i, tint.setRGB(...shrub.tint));
    });
    batch.name = 'Hill brush';
    batch.computeBoundingSphere();
    batch.receiveShadow = true;
    batch.castShadow = false;
    batch.layers.set(UNREFLECTED_LAYER);
    const { center, radius } = batch.boundingSphere ?? new THREE.Sphere();
    batch.onBeforeRender = (_, __, camera) => {
      const away = eye.setFromMatrixPosition(camera.matrixWorld).distanceTo(center) - radius;
      batch.count = Math.ceil(cell.length * drawnShare(away));
    };
    freezeStaticTransforms(batch);
    group.add(batch);
  }
  return group;
}
