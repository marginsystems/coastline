import * as THREE from 'three';
import { boundsTouch, type Bounds, type HouseLot } from '../../../sim/world/neighborhoods.ts';
import { receiveBuildingSun } from '../../render/building-sun.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { groundLift } from '../ground-layers.ts';
import { between, seededRandom } from '../random.ts';
import { surfaceUrl, tiledTexture } from '../surfaces.ts';
import { LAWN_GROUND, LAWN_SCALAR_GLSL, mowing, turnedShareGlsl, turnedTurfGlsl } from './lawn-ground.ts';
import type { Spot } from './polygon-cut.ts';

export const LAWN_BLADES = {
  pitch: 0.27,
  jitter: 0.8,
  reach: 14,
  thinFrom: 3.5,
  shrinkMetres: 1.6,
  refreshMetres: 2,
  growMetres: 24,
  forgetMetres: 60,
  squareCells: 30,
  squaresPerFrame: 3,
  most: 5600,
  lawnEdge: 0.08,
  pavedEdge: 0.13,
  blades: 54,
  spread: 0.19,
  height: [0.04, 0.084],
  width: [0.007, 0.012],
  lean: 1.05,
  tuft: [0.75, 1.25],
  tone: [0.86, 1.18],
  shade: [0.86, 2.15],
  fresh: [0.91, 1.12, 0.78],
  sink: 0.004,
  widen: 0.16,
  sway: 0.16,
  swayRate: 1.7,
  swayDrift: [0.62, 0.41],
  blur: 7,
  normalTilt: 0.22,
  roughness: 0.96,
  shine: 0.25,
  qualitySpread: 97,
  stride: 6,
  seed: 5381,
} as const;

const L = LAWN_BLADES;

export interface Ring {
  readonly ring: readonly Spot[];
  readonly bounds: Bounds;
}

export function ringed(ring: readonly Spot[]): Ring {
  const xs = ring.map(([x]) => x), zs = ring.map(([, z]) => z);
  return { ring, bounds: { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) } };
}

export function insideBy({ ring }: Ring, x: number, z: number): number {
  let left = Infinity, right = Infinity;
  ring.forEach(([ax, az], i) => {
    const [bx, bz] = ring[(i + 1) % ring.length] ?? [ax, az], long = Math.hypot(bx - ax, bz - az);
    if (long < 1e-6) return;
    const away = ((bx - ax) * (z - az) - (bz - az) * (x - ax)) / long;
    left = Math.min(left, away);
    right = Math.min(right, -away);
  });
  return Math.max(left, right);
}

const covers = (area: Ring, x: number, z: number, margin: number): boolean => {
  const { minX, maxX, minZ, maxZ } = area.bounds;
  return x > minX + margin && x < maxX - margin && z > minZ + margin && z < maxZ - margin && insideBy(area, x, z) > margin;
};

export interface Square {
  readonly lawn: Ring;
  readonly a: number;
  readonly b: number;
  readonly bounds: Bounds;
}

const cellSpan = (low: number, high: number, square: number): readonly [number, number] =>
  [Math.max(Math.floor(low / L.pitch), square * L.squareCells), Math.min(Math.floor(high / L.pitch), (square + 1) * L.squareCells - 1)];

export function lawnSquares(lawn: Ring): Square[] {
  const { minX, maxX, minZ, maxZ } = lawn.bounds, wide = L.pitch * L.squareCells, squares: Square[] = [];
  for (let a = Math.floor(minX / wide); a <= Math.floor(maxX / wide); a++) {
    for (let b = Math.floor(minZ / wide); b <= Math.floor(maxZ / wide); b++) {
      squares.push({ lawn, a, b, bounds: { minX: Math.max(minX, a * wide), maxX: Math.min(maxX, (a + 1) * wide), minZ: Math.max(minZ, b * wide), maxZ: Math.min(maxZ, (b + 1) * wide) } });
    }
  }
  return squares;
}

export function lawnTufts({ lawn, a, b, bounds }: Square, paved: readonly Ring[]): Float32Array {
  const tufts: number[] = [], near = paved.filter((area) => boundsTouch(area.bounds, bounds, L.pavedEdge));
  const [i0, i1] = cellSpan(lawn.bounds.minX, lawn.bounds.maxX, a), [j0, j1] = cellSpan(lawn.bounds.minZ, lawn.bounds.maxZ, b);
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    const random = seededRandom(Math.imul(i, 73856093) ^ Math.imul(j, 19349663) ^ L.seed);
    const x = (i + 0.5 + (random() - 0.5) * L.jitter) * L.pitch, z = (j + 0.5 + (random() - 0.5) * L.jitter) * L.pitch;
    if (!covers(lawn, x, z, L.lawnEdge) || near.some((area) => covers(area, x, z, -L.pavedEdge))) continue;
    tufts.push(x, z, random() * Math.PI * 2, between(random, ...L.tuft), between(random, ...L.tone), random());
  }
  return new Float32Array(tufts);
}

export function tuftGeometry(): THREE.BufferGeometry {
  const random = seededRandom(L.seed), positions: number[] = [], normals: number[] = [], colours: number[] = [], across: number[] = [];
  const face = new THREE.Vector3(), [dark, light] = L.shade;
  for (let blade = 0; blade < L.blades; blade++) {
    const angle = random() * Math.PI * 2, out = Math.sqrt(random()) * L.spread, x = Math.cos(angle) * out, z = Math.sin(angle) * out;
    const turn = random() * Math.PI * 2, height = between(random, ...L.height), half = between(random, ...L.width) / 2, tip = light * between(random, 0.82, 1.1);
    const wideX = Math.cos(turn) * half, wideZ = Math.sin(turn) * half, bend = height * L.lean * random();
    face.set(Math.sin(turn) * L.normalTilt, 1, -Math.cos(turn) * L.normalTilt).normalize();
    positions.push(x, 0, z, x, 0, z, x + Math.sin(turn) * bend, height, z - Math.cos(turn) * bend);
    across.push(-wideX, -wideZ, wideX, wideZ, 0, 0);
    for (const tone of [dark, dark, tip]) {
      normals.push(face.x, face.y, face.z);
      colours.push(tone, tone, tone);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  geometry.setAttribute('across', new THREE.Float32BufferAttribute(across, 2));
  return geometry;
}

const glsl = (value: number): string => value.toFixed(4);
const vector = (values: readonly number[]): string => `vec${values.length}(${values.map(glsl).join(', ')})`;

function bladeMaterial(time: THREE.IUniform<number>, viewer: THREE.IUniform<THREE.Vector2>): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: L.roughness });
  material.customProgramCacheKey = () => 'lawn-blades';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uLawnSeconds: time, uLawnViewer: viewer, uLawnTurf: { value: tiledTexture(surfaceUrl('grass', 'diff'), true, 1, 1) } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec2 across;
attribute vec4 mow;
attribute float rank;
uniform float uLawnSeconds;
uniform highp vec2 uLawnViewer;
varying highp vec2 vLawnRoot;
varying highp vec3 vLawnTurned;
varying vec3 vLawnTone;
${LAWN_SCALAR_GLSL}`)
      .replace('#include <project_vertex>', `
highp vec2 tuftAt = instanceMatrix[3].xz;
vec2 lawnAt = vec2(tuftAt.x, -tuftAt.y);
float tuftAway = distance(tuftAt, uLawnViewer);
transformed.xz += across * (1.0 + tuftAway * ${glsl(L.widen)});
transformed.x += transformed.y * ${glsl(L.sway)} * sin(uLawnSeconds * ${glsl(L.swayRate)} + dot(tuftAt, ${vector(L.swayDrift)}));
float tuftLast = mix(${glsl(L.reach)}, ${glsl(L.thinFrom)}, rank);
transformed *= 1.0 - smoothstep(tuftLast - ${glsl(L.shrinkMetres)}, tuftLast, tuftAway);
vLawnRoot = lawnAt / ${glsl(LAWN_GROUND.metres)};
vLawnTurned = vec3(${turnedTurfGlsl('vLawnRoot')}, ${turnedShareGlsl('lawnAt')});
vLawnTone = ${vector(L.fresh)} * mix(${vector(LAWN_GROUND.dry)}, ${vector(LAWN_GROUND.green)}, lawnLush(lawnAt.x, lawnAt.y, 0.0, mow.w))
  * (1.0 + ${glsl(LAWN_GROUND.stripeDepth)} * mow.z * lawnStripe(dot(lawnAt, mow.xy), 0.0));
#include <project_vertex>`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uLawnTurf;\nvarying highp vec2 vLawnRoot;\nvarying highp vec3 vLawnTurned;\nvarying vec3 vLawnTone;')
      .replace('#include <map_fragment>', `vec3 lawnTurf = mix(textureLod(uLawnTurf, vLawnRoot, ${glsl(L.blur)}).rgb, textureLod(uLawnTurf, vLawnTurned.xy, ${glsl(L.blur)}).rgb, vLawnTurned.z);
diffuseColor.rgb *= lawnTurf * vLawnTone;`)
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);\nnonPerturbedNormal = normal;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
reflectedLight.directSpecular *= ${glsl(L.shine)};
reflectedLight.indirectSpecular *= ${glsl(L.shine)};`);
  };
  return material;
}

export interface Lawn {
  readonly lot: Pick<HouseLot, 'yaw' | 'tone'>;
  readonly pieces: readonly (readonly Spot[])[];
  readonly tint: THREE.Color;
}

export interface LawnBlades {
  readonly mesh: THREE.InstancedMesh;
  update(x: number, z: number, density?: number): void;
}

export const lastMetres = (rank: number): number => L.reach + (L.thinFrom - L.reach) * rank;

const distanceTo = ({ minX, maxX, minZ, maxZ }: Bounds, x: number, z: number): number =>
  Math.hypot(Math.max(minX - x, 0, x - maxX), Math.max(minZ - z, 0, z - maxZ));

export function buildLawnBlades(lawns: readonly Lawn[], paved: readonly (readonly Spot[])[], time: THREE.IUniform<number>): LawnBlades {
  const holes = paved.map(ringed), grown = new Map<Square, Float32Array>(), viewer = { value: new THREE.Vector2(1e6, 1e6) };
  const squares = lawns.flatMap(({ lot, pieces, tint }) => {
    const mow = mowing(lot);
    return pieces.flatMap((piece) => lawnSquares(ringed(piece))).map((square) => ({ square, tint, mow }));
  });
  const geometry = tuftGeometry(), mows = new THREE.InstancedBufferAttribute(new Float32Array(L.most * 4), 4);
  const ranks = new THREE.InstancedBufferAttribute(new Float32Array(L.most), 1);
  geometry.setAttribute('mow', mows);
  geometry.setAttribute('rank', ranks);
  const mesh = new THREE.InstancedMesh(geometry, bladeMaterial(time, viewer), L.most);
  const tints = new THREE.InstancedBufferAttribute(new Float32Array(L.most * 3), 3), poses = mesh.instanceMatrix;
  mesh.name = 'Mown lawn blades';
  mesh.instanceColor = tints;
  for (const attribute of [poses, tints, mows, ranks]) attribute.setUsage(THREE.DynamicDrawUsage);
  mesh.receiveShadow = true;
  receiveBuildingSun(mesh);
  mesh.layers.set(UNREFLECTED_LAYER);
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0);
  mesh.count = 0;
  mesh.visible = false;
  const seat = groundLift('verge') - L.sink;
  let atX = Infinity, atZ = Infinity, share = -1, near: typeof squares = [], bare: Square[] = [];
  const grow = (): boolean => {
    const next = bare.splice(0, L.squaresPerFrame);
    for (const square of next) grown.set(square, lawnTufts(square, holes));
    return next.length > 0;
  };
  const look = (x: number, z: number): void => {
    for (const square of grown.keys()) if (distanceTo(square.bounds, x, z) > L.forgetMetres) grown.delete(square);
    const around = squares.map((plot) => ({ plot, away: distanceTo(plot.square.bounds, x, z) })).filter(({ away }) => away < L.growMetres).sort((a, b) => a.away - b.away);
    near = around.filter(({ away }) => away < L.reach + L.refreshMetres).map(({ plot }) => plot);
    bare = around.filter(({ plot }) => !grown.has(plot.square)).map(({ plot }) => plot.square);
  };
  const show = (x: number, z: number, density: number): void => {
    let count = 0;
    for (const { square, tint, mow } of near) {
      const tufts = grown.get(square);
      for (let at = 0; tufts && at < tufts.length && count < L.most; at += L.stride) {
        const px = tufts[at] ?? 0, pz = tufts[at + 1] ?? 0, rank = tufts[at + 5] ?? 0;
        if ((px - x) ** 2 + (pz - z) ** 2 > (lastMetres(rank) + L.refreshMetres) ** 2 || (rank * L.qualitySpread) % 1 >= density) continue;
        const turn = tufts[at + 2] ?? 0, size = tufts[at + 3] ?? 1, tone = tufts[at + 4] ?? 1, c = Math.cos(turn), s = Math.sin(turn);
        poses.array.set([c, 0, -s, 0, 0, size, 0, 0, s, 0, c, 0, px, seat, pz, 1], count * 16);
        tints.array.set([tint.r * tone, tint.g * tone, tint.b * tone], count * 3);
        mows.array.set(mow, count * 4);
        ranks.array[count] = rank;
        count++;
      }
    }
    mesh.count = count;
    mesh.visible = count > 0;
    mesh.boundingSphere?.set(new THREE.Vector3(x, 0, z), L.reach * 2);
    for (const [attribute, size] of [[poses, 16], [tints, 3], [mows, 4], [ranks, 1]] as const) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, count * size);
      attribute.needsUpdate = count > 0;
    }
  };
  return {
    mesh,
    update(x, z, density = 1) {
      viewer.value.set(x, z);
      if (density <= 0) {
        share = density;
        mesh.visible = false;
        return;
      }
      const moved = Math.hypot(x - atX, z - atZ) >= L.refreshMetres;
      if (moved) {
        atX = x;
        atZ = z;
        look(x, z);
      }
      const sprouted = grow();
      if (!moved && !sprouted && density === share) return;
      share = density;
      show(atX, atZ, density);
    },
  };
}
