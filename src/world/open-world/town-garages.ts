import * as THREE from 'three';
import { buildingSunSource } from '../../render/building-sun.ts';
import { lerp } from '../../../sim/math.ts';
import type { Garage, World } from '../../../sim/world/world.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { boxes, type BoxPlacement } from '../coast/ribbon.ts';
import { MASONRY_TILE, townMasonry } from './town-masonry.ts';
import { bannerTexture, radialGlowTexture } from '../textures.ts';
import { garageWall, STREET_EDGE } from './town-curbs.ts';
import { groundLift, onGround } from '../ground-layers.ts';

const GARAGE = {
  opening: [9, 4.15],
  recess: 0.42,
  plinth: 0.36,
  sillRise: 0.026,
  sillDepth: 0.96,
  sillThickness: 0.13,
  jambWidth: 0.18,
  jambDepth: 0.26,
  sealHeight: 0.10,
  edgeRailHeight: 0.16,
  slats: 16,
  slatPitchOverlap: 0.023,
  slatDepth: 0.09,
  slatLip: 0.035,
  canopy: [0.25, 0.88],
  roofCap: [0.22, 0.28],
  signSize: [10.7, 2.5],
  signTopGap: 1.57,
  signBackingDepth: 0.14,
  signZ: 0.157,
  claddingMetres: 3.4,
  fixtures: {
    service: [1.06, 2.24, 0.12],
    serviceRise: 1.17,
    handle: [0.19, 0.05, 0.10],
    handlePoint: [0.35, 1.03, 0.119],
    mains: [0.44, 0.63, 0.15],
    mainsY: 1.49,
    mainsZ: 0.06,
    placard: [0.25, 0.12, 0.04],
    placardY: 1.66,
    placardZ: 0.154,
    conduit: [0.08, 0.96, 0.13],
    conduitPoint: [0.39, 0.49, 0.06],
  },
  signDay: [0.76, 0.72, 0.63],
  signNight: [1.30, 1.09, 0.81],
  padColour: [0.14, 0.106, 0.058],
  padDayOpacity: 0.18,
  padNightOpacity: 0.78,
  padMetres: 14,
  finish: {
    wall: [0xc2baa8, 0xacb7b4, 0xbbb2a1, 0xaeb5b5],
    concrete: 0xa7a397,
    canopy: 0x646967,
    shutter: [0x555e60, 0x5b6466, 0x576063],
    lip: 0x474f50,
    metal: 0x363c3d,
    seal: 0x1e2020,
    service: 0x4b5351,
    placard: 0xc3bfaa,
    rust: 0x74655a,
  },
} as const;

type Batch = 'masonry' | 'concrete' | 'steel' | 'rubber';
type Part = BoxPlacement & { readonly tint: number };
type Parts = Record<Batch, Part[]>;
type GarageWall = ReturnType<typeof garageWall>;

function garageParts(garage: Garage, wall: GarageWall, index: number, parts: Parts): void {
  const [width, height] = GARAGE.opening;
  const { x, z, yaw, span, depth } = wall;
  const normalX = Math.sin(yaw), normalZ = Math.cos(yaw);
  const add = (batch: Batch, u: number, y: number, v: number, size: Part['size'], tint: number): void => {
    parts[batch].push({ x: x + u * normalZ + v * normalX, z: z - u * normalX + v * normalZ, y, yaw, size, tint });
  };
  const f = GARAGE.finish;
  const masonry = f.wall[index % f.wall.length] ?? f.wall[0];
  const sillY = STREET_EDGE.apronY + GARAGE.sillRise;
  const head = sillY + height;
  const pier = (span - width) / 2;
  const shellHeight = garage.building.height;
  const reveal = GARAGE.recess;
  const shutterZ = -reveal + GARAGE.slatDepth / 2;
  add('masonry', 0, shellHeight / 2, -(depth + reveal) / 2, [span, shellHeight, depth - reveal], masonry);
  add('masonry', 0, (shellHeight + head) / 2, -reveal / 2, [span, shellHeight - head, reveal], masonry);
  add('concrete', 0, sillY - GARAGE.sillThickness / 2, -reveal * 0.7, [width, GARAGE.sillThickness, GARAGE.sillDepth], f.concrete);
  add('steel', 0, shellHeight + GARAGE.roofCap[0] / 2, -depth / 2, [span + GARAGE.roofCap[1], GARAGE.roofCap[0], depth + GARAGE.roofCap[1]], f.canopy);
  add('steel', 0, head + GARAGE.canopy[0] / 2, GARAGE.canopy[1] / 2 - reveal, [width + GARAGE.canopy[1], ...GARAGE.canopy], f.canopy);
  add('steel', 0, shellHeight - GARAGE.signTopGap, GARAGE.signBackingDepth / 2, [GARAGE.signSize[0] + 0.26, GARAGE.signSize[1] + 0.23, GARAGE.signBackingDepth], f.metal);
  for (const side of [-1, 1]) {
    const u = side * (width + pier) / 2;
    add('masonry', u, head / 2, -reveal / 2, [pier, head, reveal], masonry);
    add('concrete', u, GARAGE.plinth / 2, 0, [pier, GARAGE.plinth, GARAGE.jambWidth], f.concrete);
    add('steel', side * (width - GARAGE.jambWidth) / 2, sillY + height / 2, -reveal + GARAGE.jambDepth / 2, [GARAGE.jambWidth, height, GARAGE.jambDepth], f.metal);
  }
  const bottom = sillY + GARAGE.sealHeight;
  add('rubber', 0, (sillY + bottom) / 2, shutterZ, [width, GARAGE.sealHeight, GARAGE.slatDepth], f.seal);
  add('steel', 0, bottom + GARAGE.edgeRailHeight / 2, shutterZ, [width, GARAGE.edgeRailHeight, GARAGE.slatDepth + GARAGE.slatLip], f.metal);
  const first = bottom + GARAGE.edgeRailHeight;
  const pitch = (head - first) / GARAGE.slats;
  for (let row = 0; row < GARAGE.slats; row++) {
    const y = first + row * pitch;
    const tint = f.shutter[(row + index) % f.shutter.length] ?? f.shutter[0];
    add('steel', 0, y + pitch / 2, shutterZ, [width, pitch - GARAGE.slatPitchOverlap, GARAGE.slatDepth], tint);
    add('steel', 0, y + GARAGE.slatLip / 2, shutterZ + GARAGE.slatLip / 2, [width, GARAGE.slatLip, GARAGE.slatDepth], f.lip);
  }
  const service = (width + pier) / 2;
  const { service: door, serviceRise, handle, handlePoint, mains, mainsY, mainsZ, placard, placardY, placardZ, conduit, conduitPoint } = GARAGE.fixtures;
  add('steel', -service, serviceRise, 0.025, door, f.service);
  add('steel', -service + handlePoint[0], handlePoint[1], handlePoint[2], handle, f.placard);
  add('steel', service, mainsY, mainsZ, mains, f.service);
  add('steel', service, placardY, placardZ, placard, f.placard);
  add('steel', service + conduitPoint[0], conduitPoint[1], conduitPoint[2], conduit, f.rust);
}

export function buildGarages(world: World) {
  const group = new THREE.Group();
  const overlays: THREE.Object3D[] = [];
  const parts: Parts = { masonry: [], concrete: [], steel: [], rubber: [] };
  const padGeometry = new THREE.PlaneGeometry(GARAGE.padMetres, GARAGE.padMetres).rotateX(-Math.PI / 2);
  const padMaterial = new THREE.MeshBasicMaterial({ map: radialGlowTexture(), color: new THREE.Color().setRGB(...GARAGE.padColour), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  const signGeometry = new THREE.PlaneGeometry(...GARAGE.signSize);
  const signMaterial = new THREE.MeshBasicMaterial({ map: bannerTexture('GARAGE'), color: new THREE.Color().setRGB(...GARAGE.signDay) });
  for (const [index, garage] of world.garages.entries()) {
    const wall = garageWall(garage);
    garageParts(garage, wall, index, parts);
    const glow = onGround(new THREE.Mesh(padGeometry, padMaterial), 'contact');
    glow.name = 'Malibu garage light pad';
    glow.position.set(garage.x, STREET_EDGE.apronY + GARAGE.sillRise + groundLift('contact'), garage.z);
    glow.layers.set(UNREFLECTED_LAYER);
    overlays.push(glow);
    const sign = new THREE.Mesh(signGeometry, signMaterial);
    sign.position.set(wall.x + Math.sin(wall.yaw) * GARAGE.signZ, garage.building.height - GARAGE.signTopGap, wall.z + Math.cos(wall.yaw) * GARAGE.signZ);
    sign.rotation.y = wall.yaw;
    group.add(glow, sign);
  }
  const materials: Record<Batch, THREE.Material> = {
    masonry: townMasonry(GARAGE.claddingMetres),
    concrete: townMasonry(MASONRY_TILE.stucco, 'stucco'),
    steel: new THREE.MeshStandardMaterial({ metalness: 0.36, roughness: 0.65 }),
    rubber: new THREE.MeshStandardMaterial({ roughness: 0.92 }),
  };
  const tint = new THREE.Color();
  for (const key of Object.keys(parts) as Batch[]) {
    const mesh = boxes(parts[key], materials[key]);
    parts[key].forEach((part, index) => mesh.setColorAt(index, tint.setHex(part.tint)));
    mesh.computeBoundingBox();
    mesh.computeBoundingSphere();
    mesh.frustumCulled = true;
    mesh.receiveShadow = true;
    mesh.name = `Malibu garage ${key}`;
    group.add(buildingSunSource(mesh));
  }
  const dayColour = new THREE.Color().setRGB(...GARAGE.signDay);
  const nightColour = new THREE.Color().setRGB(...GARAGE.signNight);
  return {
    group, overlays,
    setLight(day: number): void {
      signMaterial.color.copy(nightColour).lerp(dayColour, day);
      padMaterial.opacity = lerp(GARAGE.padNightOpacity, GARAGE.padDayOpacity, day);
    },
  };
}
