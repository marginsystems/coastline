import * as THREE from 'three';
import type { ShopStreet } from '../../sim/world/shopfronts.ts';
import { TOWN_SUN } from '../../sim/world/town-weather.ts';
import { installStreetReflections } from './street-reflections.ts';
import { releaseAfterUpload } from './texture-release.ts';
import type { Block } from '../../sim/world/world.ts';

const SKY = {
  sliceMs: 7, cell: 2, padding: 68, reach: 60, maxHeight: 62, corner: 0.6, bounceReach: 17,
  albedo: 0.62, darkening: 0.95, wall: 0.34, packed: 255, mapHeight: 20,
} as const;

const SHADE = {
  occlusion: [0.86, 0.79, 0.67],
  dayOcclusion: [0.42, 0.42, 0.44],
  dayBounce: [0.42, 0.35, 0.26],
} as const;

const glsl = (rgb: readonly number[]): string => `vec3(${rgb.map((value) => value.toFixed(3)).join(', ')})`;

type Mass = Pick<Block, 'minX' | 'maxX' | 'minZ' | 'maxZ' | 'height'>;

function* shadeStreets(blocks: readonly Mass[]) {
  const cell = SKY.cell;
  let left = 0, right = 0, top = 0, bottom = 0;
  for (const b of blocks) {
    left = Math.min(left, b.minX);
    right = Math.max(right, b.maxX);
    top = Math.min(top, b.minZ);
    bottom = Math.max(bottom, b.maxZ);
  }
  left -= SKY.padding;
  top -= SKY.padding;
  const width = Math.ceil((right + SKY.padding - left) / cell), height = Math.ceil((bottom + SKY.padding - top) / cell);
  const data = new Uint8Array(width * height * 4);
  for (const b of blocks) {
    const x0 = Math.floor((b.minX - SKY.reach - left) / cell);
    const z0 = Math.floor((b.minZ - SKY.reach - top) / cell);
    const x1 = Math.ceil((b.maxX + SKY.reach - left) / cell);
    const z1 = Math.ceil((b.maxZ + SKY.reach - top) / cell);
    const h = Math.max(0, Math.min(SKY.maxHeight, b.height));
    const sx = b.maxX - b.minX, sz = b.maxZ - b.minZ;
    for (let j = z0; j < z1; j++) {
      const pz = top + (j + 0.5) * cell;
      const dz = pz - THREE.MathUtils.clamp(pz, b.minZ, b.maxZ);
      for (let i = x0; i < x1; i++) {
        const px = left + (i + 0.5) * cell;
        const dx = px - THREE.MathUtils.clamp(px, b.minX, b.maxX);
        const d2 = dx * dx + dz * dz;
        if (d2 >= SKY.reach ** 2) continue;
        const d = Math.sqrt(d2), base = (j * width + i) * 4;
        const aperture = d < SKY.corner ? Math.min(sx, sz) : (sx * Math.abs(dz) + sz * Math.abs(dx)) / d;
        const area = Math.atan2(aperture, 2 * d + cell) / Math.PI;
        const angle = h * h / (h * h + d2 + 1);
        const covered = area * angle * (1 - THREE.MathUtils.smoothstep(d, SKY.reach * 0.62, SKY.reach));
        const wall = 1 - THREE.MathUtils.smoothstep(d, 0, cell * 2.5);
        const sky = covered * SKY.darkening + SKY.wall * wall;
        const bounce = (1 - d / (d + SKY.bounceReach)) * covered * SKY.albedo;
        const bias = (dx * TOWN_SUN[0] + dz * TOWN_SUN[2]) / Math.max(cell, d);
        data[base] = Math.round(SKY.packed - (SKY.packed - (data[base] ?? 0)) * (1 - sky));
        data[base + 1] = Math.min(SKY.packed, (data[base + 1] ?? 0) + Math.round(SKY.packed * bounce * Math.max(0, bias)));
        data[base + 2] = Math.min(SKY.packed, (data[base + 2] ?? 0) + Math.round(SKY.packed * bounce * Math.max(0, -bias)));
        data[base + 3] = Math.max(data[base + 3] ?? 0, Math.round(SKY.packed * Math.min(1, h / SKY.mapHeight) * angle));
      }
    }
    yield;
  }
  const texture = new THREE.DataTexture(data, width, height);
  texture.name = 'Malibu sky obstruction and street bounce';
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return { texture: releaseAfterUpload(texture), bounds: new THREE.Vector4(left, top, width * cell, height * cell) };
}

export function streetIrradiance(blocks: readonly Mass[]) {
  const bake = shadeStreets(blocks);
  let next = bake.next();
  while (!next.done) next = bake.next();
  return next.value;
}

export const streetLight = {
  uStreetSky: { value: null as THREE.DataTexture | null },
  uStreetExtent: { value: new THREE.Vector4(0, 0, 1, 1) },
  uStreetDay: { value: 0 },
};

function install(map: ReturnType<typeof streetIrradiance>) {
  streetLight.uStreetSky.value?.dispose();
  streetLight.uStreetSky.value = map.texture;
  streetLight.uStreetExtent.value.copy(map.bounds);
}

export function bakeStreetLight(blocks: readonly Mass[], shops?: ShopStreet) {
  install(streetIrradiance(blocks));
  installStreetReflections(blocks, shops);
}

export async function bakeStreetLightInSlices(blocks: readonly Mass[], shops?: ShopStreet) {
  const bake = shadeStreets(blocks);
  let next = bake.next();
  while (!next.done) {
    const end = performance.now() + SKY.sliceMs;
    do next = bake.next(); while (!next.done && performance.now() < end);
    if (!next.done) await new Promise<void>(resume => setTimeout(resume, 0));
  }
  install(next.value);
  installStreetReflections(blocks, shops);
}

export const STREET_BOUNCE = `
vec2 streetUv = (vBuildingSunWorld.xz + streetNormal.xz * 1.55 - uStreetExtent.xy) / uStreetExtent.zw;
vec4 horizon = texture2D(uStreetSky, streetUv);
float streetHeight = max(0.0, vBuildingSunWorld.y);
float streetFalloff = 1.0 - smoothstep(0.0, 3.0 + horizon.a * ${SKY.mapHeight.toFixed(1)}, streetHeight);
float occluded = horizon.r * streetFalloff;
float wallFacing = dot(streetNormal.xz, buildingSunDirection.xz);
float pavement = clamp(1.0 - streetNormal.y, 0.0, 1.0);
vec3 warmFacade = vec3(1.74, 1.08, 0.49) * horizon.g * (1.0 - wallFacing);
vec3 coolFacade = vec3(0.28, 0.35, 0.43) * horizon.b * (1.0 + wallFacing);
vec3 bouncedSky = vec3(1.0) - occluded * mix(${glsl(SHADE.occlusion)}, ${glsl(SHADE.dayOcclusion)}, uStreetDay);
bouncedSky += ${glsl(SHADE.dayBounce)} * uStreetDay * occluded;
bouncedSky += (warmFacade + coolFacade + vec3(0.11, 0.075, 0.045) * pavement) * streetFalloff;
vec3 liveStreetSky = reflectedLight.indirectDiffuse;
reflectedLight.indirectDiffuse *= bouncedSky;
sampleStreetProbes(vBuildingSunWorld, inverseTransformDirection(geometryNormal, viewMatrix), streetNormal, uStreetDay,
  liveStreetSky, reflectedLight.indirectDiffuse, occluded, material.diffuseContribution);
reflectedLight.indirectDiffuse *= 1.0 - streetContact * 0.18;
reflectedLight.indirectSpecular *= 1.0 - occluded * (0.16 + 0.28 * roughnessFactor) - streetContact * 0.12;
#include <aomap_fragment>`;
