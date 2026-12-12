import * as THREE from 'three';
import type { ArchitecturePart as Part } from './town-architecture.ts';
import { townMasonry } from './town-masonry.ts';

const BAKE = {
  side: 2048, scales: [8, 6, 5, 4, 3, 2, 1], border: 1, minSpan: 0.28,
  near: 0.055, maxReach: 1.25, minReach: 0.11, softness: 0.14,
  above: 0.22, lateral: 0.81, reach: 1.36, contact: 0.76,
  fade: [70, 125], stain: 0.23, metres: 4.25,
} as const;

interface Page {
  base: Part;
  parts: readonly Part[];
  index: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

type Surfaces = ReadonlyMap<Part, readonly Part[]>;

function layout(walls: readonly Part[], trim: Surfaces, scale: number) {
  const pages: Page[] = [];
  const span = (length: number) => Math.ceil(length * scale) + BAKE.border * 2;
  let x = 0, y = 0, row = 0;
  for (const [index, base] of walls.entries()) {
    const parts = trim.get(base);
    if (!parts || base.yaw || base.pitch) continue;
    const width = span(base.size[0]), length = width + span(base.size[2]), height = span(base.size[1]);
    if (length > BAKE.side) return null;
    if (x + length > BAKE.side) { x = 0; y += row; row = 0; }
    if (y + 2 * height > BAKE.side) return null;
    pages.push({ base, index, x, y, width, height, parts });
    row = Math.max(row, height * 2);
    x += length;
  }
  return pages;
}

function contact(data: Uint8Array, page: Page, trim: Part, scale: number) {
  if (trim.kind !== 'wall' || trim.pitch || trim.planted || Math.max(trim.size[0], trim.size[1]) < BAKE.minSpan) return;
  const { base, width, height } = page;
  const nx = Math.round(Math.sin(trim.yaw)), nz = Math.round(Math.cos(trim.yaw));
  if (Math.abs(nx) + Math.abs(nz) !== 1 || Math.abs(nx * Math.cos(trim.yaw) - nz * Math.sin(trim.yaw)) > 0.001) return;
  const dx = trim.x - base.x, dz = trim.z - base.z;
  const length = nx ? base.size[2] : base.size[0], depth = nx ? base.size[0] : base.size[2];
  const front = dx * nx + dz * nz - depth * 0.5 + trim.size[2] * 0.5;
  if (front - trim.size[2] > BAKE.near || front < BAKE.minReach || front > BAKE.maxReach) return;
  const u = length * 0.5 + dx * nz - dz * nx, v = trim.y - base.y + base.size[1] * 0.5;
  const left = u - trim.size[0] * 0.5, right = u + trim.size[0] * 0.5;
  const bottom = v - trim.size[1] * 0.5, top = v + trim.size[1] * 0.5;
  const radius = BAKE.softness + front * BAKE.reach;
  const lo = Math.max(0, Math.floor((left - radius) * scale));
  const hi = Math.min(Math.ceil(length * scale), Math.ceil((right + radius) * scale));
  const end = Math.min(Math.ceil(base.size[1] * scale), Math.ceil((top + radius) * scale));
  const originX = page.x + (nx ? width : 0) + BAKE.border;
  const originY = page.y + (nx + nz < 0 ? height : 0) + BAKE.border;
  const strength = Math.min(1, 0.44 + front) * 255;
  for (let y = Math.max(0, Math.floor((bottom - radius) * scale)); y < end; y++) {
    const point = (y + 0.5) / scale;
    const drop = Math.max(bottom - point, (point - top) / BAKE.above, 0) / radius;
    if (drop >= 1) continue;
    const start = (originY + y) * BAKE.side + originX;
    for (let x = lo; x < hi; x++) {
      const pixel = (x + 0.5) / scale;
      const edge = Math.max(left - pixel, pixel - right, 0) / (radius * BAKE.lateral);
      const influence = Math.max(0, 1 - Math.sqrt(drop * drop + edge * edge));
      const i = start + x;
      data[i] = Math.max(data[i] ?? 0, Math.round(strength * influence * influence));
    }
  }
}

export function bakeWallContacts(walls: readonly Part[], trim: Surfaces) {
  for (const scale of BAKE.scales) {
    const pages = layout(walls, trim, scale);
    if (!pages) continue;
    if (!pages.length) return null;
    const data = new Uint8Array(BAKE.side * BAKE.side);
    const rects = new Float32Array(walls.length * 4);
    for (const page of pages) {
      rects.set([page.x, page.y, page.width, page.height], page.index * 4);
      for (const part of page.parts) contact(data, page, part, scale);
    }
    return { data, rects, scale, side: BAKE.side };
  }
  return null;
}

export function shadeWallContacts(mesh: THREE.InstancedMesh, walls: readonly Part[], trim: Surfaces) {
  const bake = bakeWallContacts(walls, trim);
  if (!bake) return;
  const { data, rects, side, scale } = bake;
  const texture = new THREE.DataTexture(data, side, side, THREE.RedFormat);
  texture.name = 'Exterior ledge contacts';
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  mesh.geometry = mesh.geometry.clone();
  mesh.geometry.setAttribute('aWallPage', new THREE.InstancedBufferAttribute(rects, 4));
  const wall = townMasonry(BAKE.metres, 'cast');
  wall.addEventListener('dispose', () => texture.dispose());
  const prepare = wall.onBeforeCompile;
  wall.customProgramCacheKey = () => 'coastal-ledge-contact-' + scale;
  wall.onBeforeCompile = (shader, renderer) => {
    prepare.call(wall, shader, renderer);
    shader.uniforms.uWallContact = { value: texture };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec4 aWallPage;
varying vec3 vWallContact;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vWallContact = vec3(0.0);
#ifdef USE_INSTANCING
  vec2 pageCorner = aWallPage.xy + vec2(abs(normal.x) * aWallPage.z, step(normal.x + normal.z, -0.5) * aWallPage.w);
  float pageLength = abs(normal.x) > 0.5 ? length(instanceMatrix[2].xyz) : length(instanceMatrix[0].xyz);
  vec2 pageSize = vec2(pageLength, length(instanceMatrix[1].xyz)) * ${scale.toFixed(1)};
  vWallContact = vec3((pageCorner + ${BAKE.border.toFixed(1)} + uv * pageSize) / ${side.toFixed(1)}, step(1.0, aWallPage.w) * (1.0 - abs(normal.y)));
#endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D uWallContact;
varying vec3 vWallContact;`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
float ledgeWeight = 1.0 - smoothstep(${BAKE.fade[0].toFixed(1)}, ${BAKE.fade[1].toFixed(1)}, length(vViewPosition));
float ledge = texture2D(uWallContact, vWallContact.xy).r * vWallContact.z * ledgeWeight;
reflectedLight.indirectDiffuse *= 1.0 - ledge * ${BAKE.contact};
reflectedLight.directDiffuse *= 1.0 - ledge * ${BAKE.stain} * (0.64 + dripBand);`);
  };
  mesh.material = wall;
}
