import * as THREE from 'three';
import { CITY_LOT, type CityLot, type LotModule } from '../../../sim/world/city-lots.ts';
import type { Rect } from '../../../sim/world/grocery-store.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { groundLift, onGround } from '../ground-layers.ts';
import { surfaceMaps } from '../surfaces.ts';
import { canvasTexture, decals, flatRects, spanMesh, type Quad, type Span } from './grocery-mesh.ts';
import { rigidFixture } from './instance-views.ts';

export const CITY_LOT_LOOK = {
  asphalt: [0x6c6d70, 0x77756f, 0x5f6166],
  paving: [0xb9b2a6, 0xb1ada6, 0xbdb3a2],
  dryRoughness: [0.86, 0.98],
  glint: 0.3,
  lineFeather: 0.3,
  normal: { asphalt: 0.8, paving: 0.35 },
  slab: { metres: 1.5, joint: 0.012, shade: 0.42, variety: 0.09 },
  asphaltTile: 6,
  pavingTile: 2.8,
  line: 0xe4e1d6,
  lineWidth: 0.11,
  lineEnd: 0.25,
  stripe: 0.5,
  kerb: { width: 0.16, height: 0.09, tint: 0xc9c4ba },
  stain: { width: 1.3, length: 1.9, offset: 0.9, opacity: 0.5 },
  patch: { scale: 0.11, fine: 0.47, depth: 0.2 },
} as const;

const L = CITY_LOT_LOOK;

const lotRect = (axis: CityLot['axis'], acrossFrom: number, acrossTo: number, alongFrom: number, alongTo: number): Rect => axis === 'z'
  ? { minX: acrossFrom, maxX: acrossTo, minZ: alongFrom, maxZ: alongTo }
  : { minX: alongFrom, maxX: alongTo, minZ: acrossFrom, maxZ: acrossTo };

const bankSpan = (module: LotModule, side: 1 | -1): readonly [number, number] => {
  const near = module.aisle + side * CITY_LOT.aisle / 2, far = near + side * CITY_LOT.stall.depth;
  return side > 0 ? [near, far] : [far, near];
};

export function stallLines(lot: CityLot): Rect[] {
  const half = L.lineWidth / 2, lines: Rect[] = [];
  for (const module of lot.modules) {
    for (const side of module.sides) {
      const [from, to] = bankSpan(module, side);
      const [open, shut] = side > 0 ? [from + L.lineEnd, to] : [from, to - L.lineEnd];
      for (let i = 0; i <= module.count; i++) {
        const along = Math.min(Math.max(module.from + i * CITY_LOT.stall.width, module.from + half), module.from + module.count * CITY_LOT.stall.width - half);
        lines.push(lotRect(lot.axis, open, shut, along - half, along + half));
      }
    }
  }
  return lines;
}

export function crossingStripes(lot: CityLot): Rect[] {
  return lot.crossings.flatMap((rect) => {
    const wide = lot.axis === 'z' ? rect.maxX - rect.minX : rect.maxZ - rect.minZ, start = lot.axis === 'z' ? rect.minX : rect.minZ;
    const count = Math.floor(wide / (L.stripe * 2));
    const pad = (wide - (count * 2 - 1) * L.stripe) / 2;
    return Array.from({ length: count }, (_, i) => {
      const from = start + pad + i * L.stripe * 2;
      return lot.axis === 'z' ? { ...rect, minX: from, maxX: from + L.stripe } : { ...rect, minZ: from, maxZ: from + L.stripe };
    });
  });
}

function kerbs(lot: CityLot): Span[] {
  const { width: w, height } = L.kerb, spans: Span[] = [];
  const put = ({ minX, maxX, minZ, maxZ }: Rect): void => { spans.push([minX, maxX, groundLift('terrain'), height, minZ, maxZ]); };
  for (const module of lot.modules) {
    const to = module.from + module.count * CITY_LOT.stall.width;
    for (const side of [1, -1] as const) {
      const banked = module.sides.includes(side), edge = module.aisle + side * (CITY_LOT.aisle / 2 + (banked ? CITY_LOT.stall.depth : 0));
      put(side > 0 ? lotRect(lot.axis, edge, edge + w, module.from - w, to + w) : lotRect(lot.axis, edge - w, edge, module.from - w, to + w));
      if (!banked) continue;
      const [from, until] = bankSpan(module, side);
      put(lotRect(lot.axis, from, until, module.from - w, module.from));
      put(lotRect(lot.axis, from, until, to, to + w));
    }
  }
  for (const { minX, maxX, minZ, maxZ } of lot.beds) {
    put({ minX, maxX, minZ, maxZ: minZ + w });
    put({ minX, maxX, minZ: maxZ - w, maxZ });
    put({ minX, maxX: minX + w, minZ: minZ + w, maxZ: maxZ - w });
    put({ minX: maxX - w, maxX, minZ: minZ + w, maxZ: maxZ - w });
  }
  return spans;
}

export function withoutBeds(rect: Rect, beds: readonly Rect[]): Rect[] {
  let pieces: Rect[] = [rect];
  for (const bed of beds) {
    pieces = pieces.flatMap((piece) => {
      if (bed.minX >= piece.maxX || bed.maxX <= piece.minX || bed.minZ >= piece.maxZ || bed.maxZ <= piece.minZ) return [piece];
      const minZ = Math.max(piece.minZ, bed.minZ), maxZ = Math.min(piece.maxZ, bed.maxZ);
      return [
        { ...piece, maxZ: minZ }, { ...piece, minZ: maxZ },
        { ...piece, minZ, maxZ, maxX: bed.minX }, { ...piece, minZ, maxZ, minX: bed.maxX },
      ].filter((part) => part.maxX - part.minX > 1e-6 && part.maxZ - part.minZ > 1e-6);
    });
  }
  return pieces;
}

function tinted(rects: readonly (readonly [Rect, number])[], tile: number): THREE.BufferGeometry {
  const geometry = flatRects(rects.map(([rect]) => rect), groundLift('lot'), tile);
  const colours: number[] = [], colour = new THREE.Color();
  for (const [, tint] of rects) {
    colour.setHex(tint);
    for (let i = 0; i < 4; i++) colours.push(colour.r, colour.g, colour.b);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  return geometry;
}

function groundMaterial(kind: 'asphalt' | 'paving'): THREE.MeshStandardMaterial {
  const { scale, fine, depth } = L.patch, { metres, joint, shade, variety } = L.slab, [low, high] = L.dryRoughness;
  const strength = L.normal[kind];
  const material = new THREE.MeshStandardMaterial({
    ...surfaceMaps(kind === 'asphalt' ? 'asphalt' : 'sidewalk', 1, 1), vertexColors: true, roughness: 1, normalScale: new THREE.Vector2(strength, strength),
  });
  const slabs = kind === 'asphalt' ? '' : `
vec2 slabAt = vLotPoint / ${metres.toFixed(2)};
vec2 slabEdge = abs(fract(slabAt + 0.5) - 0.5) * ${metres.toFixed(2)};
vec2 slabPixel = max(fwidth(vLotPoint), vec2(0.001));
vec2 slabJoint = (1.0 - smoothstep(vec2(${joint.toFixed(3)}), vec2(${joint.toFixed(3)}) + slabPixel, slabEdge)) * (1.0 - smoothstep(vec2(0.06), vec2(0.28), slabPixel));
diffuseColor.rgb *= (1.0 + (lotHash(floor(slabAt)) - 0.5) * ${(variety * 2).toFixed(2)}) * (1.0 - max(slabJoint.x, slabJoint.y) * ${shade.toFixed(2)});`;
  material.customProgramCacheKey = () => `city-lot-${kind}`;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vLotPoint;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLotPoint = position.xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vLotPoint;
float lotHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float lotNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(lotHash(i), lotHash(i + vec2(1.0, 0.0)), f.x), mix(lotHash(i + vec2(0.0, 1.0)), lotHash(i + vec2(1.0, 1.0)), f.x), f.y);
}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
float lotPatch = lotNoise(vLotPoint * ${scale.toFixed(2)}) * 0.65 + lotNoise(vLotPoint * ${fine.toFixed(2)}) * 0.35;
diffuseColor.rgb *= 1.0 + (lotPatch - 0.5) * ${(depth * 2).toFixed(2)};${slabs}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = clamp(mix(${low.toFixed(2)}, ${high.toFixed(2)}, roughnessFactor), ${low.toFixed(2)}, 1.0);`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
reflectedLight.directSpecular *= ${L.glint.toFixed(2)};
reflectedLight.indirectSpecular *= ${L.glint.toFixed(2)};`);
  };
  return material;
}

export function markingGeometry(rects: readonly Rect[]): THREE.BufferGeometry {
  const reach = L.lineFeather;
  const geometry = flatRects(rects.map(({ minX, maxX, minZ, maxZ }) => ({ minX: minX - reach, maxX: maxX + reach, minZ: minZ - reach, maxZ: maxZ + reach })), groundLift('paint'), 1);
  const position = geometry.getAttribute('position'), spans = new Float32Array(position.count * 4), corners = position.count / Math.max(1, rects.length);
  for (let i = 0; i < position.count; i++) {
    const rect = rects[Math.floor(i / corners)];
    if (!rect) continue;
    spans.set([position.getX(i) - (rect.minX + rect.maxX) / 2, position.getZ(i) - (rect.minZ + rect.maxZ) / 2, (rect.maxX - rect.minX) / 2, (rect.maxZ - rect.minZ) / 2], i * 4);
  }
  geometry.setAttribute('aSpan', new THREE.BufferAttribute(spans, 4));
  return geometry;
}

function markingMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ color: L.line, roughness: 0.75, transparent: true, depthWrite: false });
  material.customProgramCacheKey = () => 'city-lot-markings';
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aSpan;\nvarying vec4 vSpan;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSpan = aSpan;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vSpan;')
      .replace('#include <map_fragment>', `#include <map_fragment>
vec2 spanPixel = max(fwidth(vSpan.xy), vec2(0.0005));
vec2 spanCover = clamp((vSpan.zw - vSpan.xy) / spanPixel + 0.5, 0.0, 1.0) - clamp((-vSpan.zw - vSpan.xy) / spanPixel + 0.5, 0.0, 1.0);
diffuseColor.a *= spanCover.x * spanCover.y;`);
  };
  return material;
}

const stainTexture = (): THREE.CanvasTexture => canvasTexture(64, 64, (paint) => {
  const fade = paint.createRadialGradient(32, 32, 2, 32, 32, 31);
  fade.addColorStop(0, 'rgba(18,17,16,0.95)');
  fade.addColorStop(0.45, 'rgba(24,22,20,0.5)');
  fade.addColorStop(1, 'rgba(24,22,20,0)');
  paint.fillStyle = fade;
  paint.fillRect(0, 0, 64, 64);
});

export function lotKerbs(lots: readonly CityLot[]): THREE.InstancedMesh {
  const edging = onGround(spanMesh(lots.flatMap(kerbs), new THREE.MeshStandardMaterial({ ...surfaceMaps('kerb', 0.5, 0.5), color: L.kerb.tint, roughness: 0.92 }), 'City lot kerbs'), 'pavement');
  edging.castShadow = false;
  edging.layers.set(UNREFLECTED_LAYER);
  return rigidFixture(edging);
}

export function buildCityLots(lots: readonly CityLot[]): { readonly group: THREE.Group; readonly overlays: readonly THREE.Object3D[] } {
  const group = new THREE.Group();
  group.name = 'City parking lots and courts';
  if (lots.length === 0) return { group, overlays: [] };
  const surface = (kind: 'asphalt' | 'paving') => lots.flatMap((lot) => {
    const tint = L[kind][lot.form] ?? L[kind][0];
    return lot.paved.filter((piece) => piece.surface === kind).flatMap(({ rect }) => withoutBeds(rect, lot.beds)).map((rect) => [rect, tint] as const);
  });
  const ground = (mesh: THREE.Mesh, layer: 'lot' | 'wear' | 'paint', name: string): THREE.Mesh => {
    onGround(mesh, layer);
    mesh.name = name;
    mesh.receiveShadow = true;
    mesh.layers.set(UNREFLECTED_LAYER);
    group.add(mesh);
    return mesh;
  };
  ground(new THREE.Mesh(tinted(surface('asphalt'), L.asphaltTile), groundMaterial('asphalt')), 'lot', 'City lot asphalt');
  ground(new THREE.Mesh(tinted(surface('paving'), L.pavingTile), groundMaterial('paving')), 'lot', 'City court paving');
  const stains: Quad[] = lots.flatMap((lot) => lot.stalls.filter((stall) => stall.stained).map(({ x, z, yaw }) => (
    { x: x + Math.sin(yaw) * L.stain.offset, z: z + Math.cos(yaw) * L.stain.offset, yaw, width: L.stain.width, length: L.stain.length })));
  const oil = ground(new THREE.Mesh(decals(stains, groundLift('wear')), new THREE.MeshStandardMaterial({ map: stainTexture(), transparent: true, opacity: L.stain.opacity, depthWrite: false, roughness: 0.55 })), 'wear', 'City lot oil stains');
  const paint = ground(new THREE.Mesh(markingGeometry(lots.flatMap((lot) => [...stallLines(lot), ...crossingStripes(lot)])), markingMaterial()), 'paint', 'City lot markings');
  group.add(lotKerbs(lots));
  return { group, overlays: [oil, paint] };
}
