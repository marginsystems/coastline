import * as THREE from 'three';
import { buildingFrontage, isProceduralBuilding, loadingBays, loadingHalfWidth } from '../../../sim/world/building-facade.ts';
import { onAnyRoad, ROADS } from '../../../sim/world/roads.ts';
import { TOWN } from '../../../sim/world/town.ts';
import type { Block, World } from '../../../sim/world/world.ts';
import type { ArchitecturePart } from './town-architecture.ts';

export const APRON = {
  threshold: 0.93, stripe: 0.003, reach: 10, step: 0.25, kerbLap: 0.35, shoulder: 0.3, panel: 1.48,
  height: -0.026, thickness: 0.18, poured: [0xb5aca1, 0xb3aca4, 0xb8b3ab, 0xb2aba0],
  painted: 0xbba463, width: 0.081, end: 1.9, asphalt: [0x797773, 0x807e78, 0x888580],
} as const;

interface Pad {
  x: number; z: number; yaw: number; width: number; length: number; lateral: boolean; shop: boolean; form: number;
}

const aprons = new WeakMap<Block, Pad>();

export function harborApron(world: World, block: Block): Pad | null {
  const business = block.streetBuilding;
  if (business?.model !== 'brick-shop' && !(block.kind === 'warehouse' && isProceduralBuilding(block))) return null;
  const known = aprons.get(block);
  if (known) return known;
  const shop = Boolean(business);
  const { x, z, yaw, width, depth, form } = buildingFrontage(world, block);
  const face = business?.yaw ?? yaw, nx = Math.sin(face), nz = Math.cos(face);
  const lateral = Math.abs(nx) > 0.5;
  const across = lateral ? depth : width, setback = (lateral ? width : depth) / 2;
  const ax = x + nx * setback, az = z + nz * setback;
  const blocked = (u: number, v: number) => onAnyRoad(world.index, ax + nx * v + nz * u, az + nz * v - nx * u, TOWN.sidewalkWidth - ROADS.kerbWidth);
  let reach: number = APRON.reach;
  for (const u of [-across / 2, 0, across / 2]) {
    for (let v = 0; v < reach; v += APRON.step) {
      if (blocked(u, v)) {
        reach = v;
        break;
      }
    }
  }
  const overlap = shop ? APRON.threshold : 0;
  const length = reach + APRON.kerbLap + overlap;
  const pad = { x: ax + nx * (length / 2 - overlap), z: az + nz * (length / 2 - overlap), yaw: face, width: across, length, lateral, shop, form };
  aprons.set(block, pad);
  return pad;
}

export function onApron(pad: Pad, x: number, z: number) {
  return Math.abs(x - pad.x) <= (pad.lateral ? pad.length : pad.width) / 2 + APRON.shoulder &&
    Math.abs(z - pad.z) <= (pad.lateral ? pad.width : pad.length) / 2 + APRON.shoulder;
}

export function paveHarbor(pad: Pad, slabs: ArchitecturePart[], marks: ArchitecturePart[]) {
  const { x, z, yaw, width, length, shop, form } = pad;
  const nx = Math.sin(yaw), nz = Math.cos(yaw);
  const place = (paint: boolean, u: number, v: number, w: number, d: number, tint: number) => {
    const h = paint ? APRON.stripe : APRON.thickness;
    (paint ? marks : slabs).push({
      kind: paint ? 'metal' : 'paving', x: x + nx * v + nz * u, z: z + nz * v - nx * u,
      y: APRON.height + (paint ? h / 2 : -h / 2), yaw, size: [w, h, d], tint,
    });
  };
  const tiles = shop ? APRON.poured : APRON.asphalt;
  const cols = shop ? Math.ceil(width / APRON.panel) : 1;
  const rows = shop ? Math.ceil(length / APRON.panel) : 1;
  const w = width / cols, d = length / rows;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const tone = tiles[(col * 7 + row * 3 + form) % tiles.length] ?? tiles[0];
      place(false, (col + 0.5) * w - width / 2, (row + 0.5) * d - length / 2, w, d, tone);
    }
  }
  if (shop) return;
  const stripe = length - APRON.end * 2;
  if (stripe <= 0) return;
  for (const bay of loadingBays(width, form)) {
    for (const sign of [-1, 1]) {
      const inset = loadingHalfWidth(bay.width);
      place(true, bay.u + sign * inset, 0, APRON.width, stripe, APRON.painted);
    }
  }
}

export function paintLoadingZones(marks: ArchitecturePart[]) {
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ roughness: 0.89 }), marks.length);
  mesh.name = 'Faded loading stripes';
  mesh.receiveShadow = true;
  const matrix = new THREE.Matrix4(), colour = new THREE.Color(), scale = new THREE.Vector3();
  marks.forEach(({ x, y, z, yaw, size, tint }, i) => {
    mesh.setMatrixAt(i, matrix.makeRotationY(yaw).scale(scale.set(...size)).setPosition(x, y, z));
    mesh.setColorAt(i, colour.setHex(tint));
  });
  return mesh;
}
