import * as THREE from 'three';
import type { HouseLot } from '../../../sim/world/neighborhoods.ts';
import { YARD_SHAPES, type YardKind, type YardPiece } from '../../../sim/world/yard-life.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { groundLift, onGround } from '../ground-layers.ts';
import { matteGround } from '../ground-shine.ts';
import { surfaceMaps } from '../surfaces.ts';
import { SHADOW_TAIL, limitShadowTail, shadowDistance } from './canopy-shadows.ts';
import { layFlat, padCorners, plane, sheet } from './ground-sheets.ts';
import { rigidFixture } from './instance-views.ts';
import { residenceMaterial } from './residence-material.ts';
import type { CornerBed } from './corner-beds.ts';
import { tiledBeds } from './yard-borders.ts';
import { outdoorForm } from './park-forms.ts';

export const YARD_LOOK = {
  refresh: 8,
  reach: { patio: 230, grill: 90, loungers: 110, shed: 420, swings: 230, trampoline: 150, beds: 110, line: 170, firepit: 130, playground: 320, picnic: 170 },
  coats: {
    patio: [0xb9583f, 0xe5dcc6, 0x3f6f7d, 0x7d8a55, 0xd6a24a, 0x54637a],
    grill: [0x2f3235, 0x8d9295, 0x7a2f27, 0x30332f],
    loungers: [0xe8e0cf, 0x5f8c98, 0xc98f5a, 0x8a9a6c],
    shed: [0xa9b7a4, 0xc9b89a, 0x8397a3, 0x9c6b4c, 0xd9d3c4, 0x7c5a48],
    swings: [0x9b6e48, 0x3e7a86, 0xb5452f, 0x7d5a40],
    trampoline: [0x2b5d8a, 0x2f7a58, 0x34393d, 0x7a3a6a],
    beds: [0xffffff],
    line: [0xb9bdbd, 0xe6e2d8, 0x7f8a8c],
    firepit: [0xe9e4d8, 0x4d7f86, 0x9c6b46, 0xa8432f, 0x6d7a5a],
    playground: [0x2d5f80, 0x96382a],
    picnic: [0xffffff],
  },
  roofs: [0x5b5550, 0x6d4a3a, 0x4a5257, 0x77695a],
  accents: [0xb5472f, 0x3f6f7d, 0xd6a24a, 0x55704a],
  slab: { tint: 0xf2ebdf, metres: 2.6, tone: [0.82, 0.24] },
  loose: { metres: 1.7, sand: 0.24, stones: 4, pebble: 0xe0d0b4, mulch: 0x946840, worn: 0xa4865a },
  round: 18,
} as const satisfies {
  readonly reach: Readonly<Record<YardKind, number>>;
  readonly coats: Readonly<Record<YardKind, readonly number[]>>;
  readonly [key: string]: unknown;
};

const L = YARD_LOOK;
const KINDS = ['patio', 'grill', 'loungers', 'shed', 'swings', 'trampoline', 'beds', 'line', 'firepit', 'playground', 'picnic'] as const satisfies readonly YardKind[];

export function yardCoat({ kind, tone }: Pick<YardPiece, 'kind' | 'tone'>): number {
  const coats = L.coats[kind];
  return coats[Math.floor(tone * coats.length) % coats.length] ?? coats[0];
}

export function nearestPieces(pieces: readonly YardPiece[], x: number, z: number, reach: number): YardPiece[] {
  return pieces.filter((piece) => Math.hypot(piece.x - x, piece.z - z) < reach)
    .map((piece) => ({ piece, key: shadowDistance(piece.x - x, 0, piece.z - z) })).sort((a, b) => a.key - b.key).map(({ piece }) => piece);
}

interface Patch {
  readonly ground: 'slab' | 'pebble' | 'mulch' | 'worn';
  readonly corners: readonly (readonly [number, number])[];
}

function ringOf({ x, z }: YardPiece, radius: number): readonly (readonly [number, number])[] {
  return Array.from({ length: L.round }, (_, i) => {
    const turn = -i / L.round * Math.PI * 2;
    return [x + Math.cos(turn) * radius, z + Math.sin(turn) * radius];
  });
}

export function yardPatches(piece: YardPiece): Patch[] {
  const { kind, x, z, yaw } = piece, [width, length] = YARD_SHAPES[kind].plot;
  const pad = (ground: Patch['ground'], wide: number, long: number): Patch => ({ ground, corners: padCorners({ x, z, yaw, width: wide, length: long }) });
  switch (kind) {
    case 'patio': return [pad('slab', width, length)];
    case 'grill': return [pad('slab', width, length)];
    case 'loungers': return [pad('slab', width, length)];
    case 'shed': return [pad('pebble', width, length)];
    case 'swings': return [pad('mulch', width - 0.5, length - 0.4)];
    case 'beds': return [pad('pebble', width, length)];
    case 'trampoline': return [{ ground: 'worn', corners: ringOf(piece, width * 0.44) }];
    case 'firepit': return [{ ground: 'pebble', corners: ringOf(piece, width / 2) }];
    case 'playground': return [pad('mulch', width, length)];
    case 'picnic': return [pad('slab', width, length)];
    case 'line': return [];
  }
}

function beddedStones(material: THREE.MeshStandardMaterial): void {
  material.customProgramCacheKey = () => 'yard-gravel';
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `diffuseColor.rgb *= ${L.loose.sand.toFixed(2)} + texture2D(map, vMapUv).rgb * ${L.loose.stones.toFixed(2)};`);
  };
}

function layGround(pieces: readonly YardPiece[], lots: readonly HouseLot[], corner: readonly CornerBed[], place: string): { readonly meshes: THREE.Mesh[]; readonly laid: readonly Patch['corners'][] } {
  const slabs = plane(), loose = plane(), tint = new THREE.Color();
  const spread = (ground: Exclude<Patch['ground'], 'slab'>, corners: Patch['corners']): void => layFlat(loose, corners, tint.set(L.loose[ground]), L.loose.metres);
  const patches = pieces.flatMap((piece) => yardPatches(piece).map((patch) => ({ ...patch, tone: piece.tone })));
  const beds = tiledBeds(lots, patches.map(({ corners }) => corners), corner);
  for (const bed of beds) spread('mulch', bed);
  for (const { ground, corners, tone } of patches) {
    if (ground === 'slab') layFlat(slabs, corners, tint.set(L.slab.tint).multiplyScalar(L.slab.tone[0] + L.slab.tone[1] * tone), L.slab.metres);
    else spread(ground, corners);
  }
  const meshes = ([[slabs, 'sidewalk', `${place} patios`], [loose, 'gravel', `${place} gravel and mulch`]] as const).map(([ground, surface, name]) => {
    const material = new THREE.MeshStandardMaterial({ ...surfaceMaps(surface, 1, 1), vertexColors: true, roughness: 0.94 });
    if (surface === 'gravel') beddedStones(material);
    const mesh = onGround(sheet(ground, matteGround(material), groundLift('lot')), 'lot');
    mesh.name = name;
    return mesh;
  });
  return { meshes, laid: [...patches.map(({ corners }) => corners), ...beds] };
}

export function buildYardLife(yards: readonly YardPiece[], lots: readonly HouseLot[], corner: readonly CornerBed[] = [], place = 'Back yard'): { readonly ground: readonly THREE.Mesh[]; readonly laid: readonly Patch['corners'][]; readonly pieces: THREE.Group; update(x: number, z: number): void } {
  const ground = layGround(yards, lots, corner, place), pieces = new THREE.Group(), material = residenceMaterial({ roofs: L.roofs, accents: L.accents });
  pieces.name = `${place} furniture`;
  const pose = new THREE.Matrix4(), paint = new THREE.Color();
  const fills = KINDS.flatMap((kind) => {
    const all = yards.filter((piece) => piece.kind === kind);
    if (all.length === 0) return [];
    const mesh = rigidFixture(new THREE.InstancedMesh(outdoorForm(kind), material, all.length));
    mesh.name = `${place} ${kind}`;
    mesh.count = 0;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.layers.set(UNREFLECTED_LAYER);
    limitShadowTail(mesh, SHADOW_TAIL.prop);
    pieces.add(mesh);
    return [(x: number, z: number): void => {
      const shown = nearestPieces(all, x, z, L.reach[kind]);
      shown.forEach((piece, i) => {
        mesh.setMatrixAt(i, pose.makeRotationY(piece.yaw).setPosition(piece.x, 0, piece.z));
        mesh.setColorAt(i, paint.setHex(yardCoat(piece)));
      });
      mesh.count = shown.length;
      mesh.visible = shown.length > 0;
      for (const [attribute, size] of [[mesh.instanceMatrix, 16], [mesh.instanceColor, 3]] as const) {
        if (!attribute) continue;
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, shown.length * size);
        attribute.needsUpdate = true;
      }
    }];
  });
  let atX = Infinity, atZ = Infinity;
  return {
    ground: ground.meshes, laid: ground.laid, pieces,
    update(x, z) {
      if (Math.hypot(x - atX, z - atZ) < L.refresh) return;
      atX = x;
      atZ = z;
      for (const fill of fills) fill(x, z);
    },
  };
}
