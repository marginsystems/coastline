import * as THREE from 'three';
import type { GardenStrip, HouseLot } from '../../../sim/world/neighborhoods.ts';
import { receiveBuildingSun } from '../../render/building-sun.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { between, seededRandom } from '../random.ts';

export const HEDGE_LEAVES = {
  perSquareMetre: 46,
  perEdgeMetre: 13,
  most: 14000,
  reach: 27,
  thinFrom: 15,
  refreshMetres: 4,
  seat: 0.025,
  soil: 0.07,
  lean: 0.55,
  lift: 0.8,
  size: [0.8, 1.3],
  leaves: 8,
  sprigRadius: 0.1,
  leafLength: [0.075, 0.125],
  leafWidth: 0.5,
  widest: 0.45,
  leafRise: [0.12, 0.85],
  tones: [0x44622a, 0x527231, 0x5f7f39, 0x6b8842, 0x4c6a2f],
  shade: [0.4, 1.12],
  toneSpread: [0.85, 1.25],
  roughness: 0.78,
  under: 0.5,
  afar: 0.78,
  sway: 0.09,
  swayRate: [1.7, 2.3],
  swayDrift: [2.9, 3.7],
  seed: 4409,
} as const;

export const HEDGE_VIEWER: THREE.IUniform<THREE.Vector2> = { value: new THREE.Vector2(1e6, 1e6) };

const glsl = ([a, b]: readonly [number, number]): string => `vec2(${a.toFixed(2)}, ${b.toFixed(2)})`;

export const HEDGE_BARE_GLSL = `
uniform highp vec2 uHedgeViewer;
float hedgeBare(highp vec2 at) {
  return smoothstep(${HEDGE_LEAVES.thinFrom.toFixed(1)}, ${(HEDGE_LEAVES.reach - HEDGE_LEAVES.refreshMetres).toFixed(1)}, distance(at, uHedgeViewer));
}`;

interface Side {
  readonly sprigs: number;
  readonly out: THREE.Vector3;
  at(u: number, v: number): readonly [number, number, number];
}

function sidesOf({ minX, maxX, minZ, maxZ, height }: GardenStrip): readonly Side[] {
  const { soil, seat, perSquareMetre, perEdgeMetre } = HEDGE_LEAVES, wide = maxX - minX, deep = maxZ - minZ, tall = height - soil, top = height - seat;
  const west = minX + seat, east = maxX - seat, north = minZ + seat, south = maxZ - seat;
  const facing = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z).normalize();
  return [
    { sprigs: wide * deep * perSquareMetre, out: facing(0, 1, 0), at: (u, v) => [minX + u * wide, top, minZ + v * deep] },
    { sprigs: wide * tall * perSquareMetre, out: facing(0, 0, 1), at: (u, v) => [minX + u * wide, soil + v * tall, south] },
    { sprigs: wide * tall * perSquareMetre, out: facing(0, 0, -1), at: (u, v) => [minX + u * wide, soil + v * tall, north] },
    { sprigs: deep * tall * perSquareMetre, out: facing(1, 0, 0), at: (u, v) => [east, soil + v * tall, minZ + u * deep] },
    { sprigs: deep * tall * perSquareMetre, out: facing(-1, 0, 0), at: (u, v) => [west, soil + v * tall, minZ + u * deep] },
    { sprigs: wide * perEdgeMetre, out: facing(0, 1, 1), at: (u) => [minX + u * wide, top, south] },
    { sprigs: wide * perEdgeMetre, out: facing(0, 1, -1), at: (u) => [minX + u * wide, top, north] },
    { sprigs: deep * perEdgeMetre, out: facing(1, 1, 0), at: (u) => [east, top, minZ + u * deep] },
    { sprigs: deep * perEdgeMetre, out: facing(-1, 1, 0), at: (u) => [west, top, minZ + u * deep] },
    { sprigs: tall * perEdgeMetre, out: facing(1, 0, 1), at: (u) => [east, soil + u * tall, south] },
    { sprigs: tall * perEdgeMetre, out: facing(1, 0, -1), at: (u) => [east, soil + u * tall, north] },
    { sprigs: tall * perEdgeMetre, out: facing(-1, 0, 1), at: (u) => [west, soil + u * tall, south] },
    { sprigs: tall * perEdgeMetre, out: facing(-1, 0, -1), at: (u) => [west, soil + u * tall, north] },
  ];
}

export interface HedgeSprigs {
  readonly count: number;
  readonly poses: Float32Array;
  readonly tints: Float32Array;
}

export function hedgeSprigs(strip: GardenStrip): HedgeSprigs {
  const look = HEDGE_LEAVES, random = seededRandom(look.seed ^ Math.round(strip.minX * 977 + strip.minZ * 6151));
  const poses: number[] = [], tints: number[] = [];
  const up = new THREE.Vector3(0, 1, 0), out = new THREE.Vector3(), turn = new THREE.Quaternion(), spin = new THREE.Quaternion();
  const pose = new THREE.Matrix4(), size = new THREE.Vector3(), place = new THREE.Vector3(), tint = new THREE.Color();
  const places = sidesOf(strip).flatMap((side) => Array.from({ length: Math.round(side.sprigs) }, () => ({ side, order: random() }))).sort((a, b) => a.order - b.order);
  for (const { side } of places) {
    out.set(random() - 0.5, random() * look.lift, random() - 0.5).multiplyScalar(look.lean).add(side.out).normalize();
    turn.setFromUnitVectors(up, out).multiply(spin.setFromAxisAngle(up, random() * Math.PI * 2));
    pose.compose(place.set(...side.at(random(), random())), turn, size.setScalar(between(random, ...look.size)));
    tint.set(look.tones[Math.floor(random() * look.tones.length)] ?? look.tones[0]).multiplyScalar(between(random, ...look.toneSpread));
    poses.push(...pose.elements);
    tints.push(tint.r, tint.g, tint.b);
  }
  return { count: tints.length / 3, poses: new Float32Array(poses), tints: new Float32Array(tints) };
}

export function sprigGeometry(): THREE.BufferGeometry {
  const look = HEDGE_LEAVES, random = seededRandom(look.seed), [dark, light] = look.shade, half = (dark + light) / 2;
  const positions: number[] = [], normals: number[] = [], colours: number[] = [];
  const along = new THREE.Vector3(), across = new THREE.Vector3(), root = new THREE.Vector3(), face = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  for (let leaf = 0; leaf < look.leaves; leaf++) {
    const angle = (leaf + random() * 0.7) / look.leaves * Math.PI * 2, rise = between(random, ...look.leafRise), length = between(random, ...look.leafLength);
    along.set(Math.cos(angle) * Math.cos(rise), Math.sin(rise), Math.sin(angle) * Math.cos(rise));
    across.crossVectors(along, up).normalize();
    face.crossVectors(across, along).normalize().add(up).normalize();
    root.set(Math.cos(angle), 0, Math.sin(angle)).multiplyScalar(look.sprigRadius * random());
    const wide = length * look.leafWidth / 2, middle = root.clone().addScaledVector(along, length * look.widest), tip = root.clone().addScaledVector(along, length);
    const left = middle.clone().addScaledVector(across, -wide), right = middle.clone().addScaledVector(across, wide);
    for (const [corner, tone] of [[root, dark], [right, half], [left, half], [left, half], [right, half], [tip, light]] as const) {
      positions.push(corner.x, corner.y, corner.z);
      normals.push(face.x, face.y, face.z);
      colours.push(tone, tone, tone);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  return geometry;
}

function sprigMaterial(time: THREE.IUniform<number>): THREE.MeshStandardMaterial {
  const look = HEDGE_LEAVES, material = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: look.roughness });
  material.customProgramCacheKey = () => 'hedge-leaves';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uHedgeSeconds: time, uHedgeViewer: HEDGE_VIEWER });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uHedgeSeconds;\n${HEDGE_BARE_GLSL}`)
      .replace('#include <project_vertex>', `
vec2 sprigAt = instanceMatrix[3].xz;
transformed.xz += ${look.sway.toFixed(2)} * transformed.y * sin(uHedgeSeconds * ${glsl(look.swayRate)} + dot(sprigAt, ${glsl(look.swayDrift)}));
transformed *= 1.0 - hedgeBare(sprigAt);
#include <project_vertex>`);
  };
  return material;
}

export interface HedgeLeaves {
  readonly mesh: THREE.InstancedMesh;
  update(x: number, z: number, density?: number): void;
}

const distanceTo = ({ minX, maxX, minZ, maxZ }: GardenStrip, x: number, z: number): number =>
  Math.hypot(Math.max(minX - x, 0, x - maxX), Math.max(minZ - z, 0, z - maxZ));

export function buildHedgeLeaves(lots: readonly Pick<HouseLot, 'hedges'>[], time: THREE.IUniform<number>): HedgeLeaves {
  const look = HEDGE_LEAVES, hedges = lots.flatMap((lot) => lot.hedges), grown = new Map<GardenStrip, HedgeSprigs>();
  const mesh = new THREE.InstancedMesh(sprigGeometry(), sprigMaterial(time), look.most);
  const tints = new THREE.InstancedBufferAttribute(new Float32Array(look.most * 3), 3);
  mesh.name = 'Hedge leaves';
  mesh.instanceColor = tints;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  tints.setUsage(THREE.DynamicDrawUsage);
  mesh.receiveShadow = true;
  receiveBuildingSun(mesh);
  mesh.layers.set(UNREFLECTED_LAYER);
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0);
  mesh.count = 0;
  mesh.visible = false;
  let atX = Infinity, atZ = Infinity, share = 1;
  return {
    mesh,
    update(x, z, density = 1) {
      HEDGE_VIEWER.value.set(x, z);
      if (density === share && Math.hypot(x - atX, z - atZ) < look.refreshMetres) return;
      share = density;
      atX = x;
      atZ = z;
      const near = hedges.map((hedge) => ({ hedge, away: distanceTo(hedge, x, z) })).filter(({ away }) => away < look.reach).sort((a, b) => a.away - b.away);
      let count = 0;
      for (const { hedge } of near) {
        const sprigs = grown.get(hedge) ?? hedgeSprigs(hedge), room = Math.min(Math.round(sprigs.count * density), look.most - count);
        grown.set(hedge, sprigs);
        mesh.instanceMatrix.array.set(sprigs.poses.subarray(0, room * 16), count * 16);
        tints.array.set(sprigs.tints.subarray(0, room * 3), count * 3);
        count += room;
      }
      mesh.count = count;
      mesh.visible = count > 0;
      mesh.boundingSphere?.set(new THREE.Vector3(x, 0, z), look.reach * 2);
      for (const [attribute, size] of [[mesh.instanceMatrix, 16], [tints, 3]] as const) {
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, count * size);
        attribute.needsUpdate = count > 0;
      }
    },
  };
}
