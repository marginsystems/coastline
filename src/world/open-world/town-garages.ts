import { propInstances } from './prop-instances.ts';
import * as THREE from 'three';
import { buildingSunSource } from '../../render/building-sun.ts';
import { lerp } from '../../../sim/math.ts';
import type { Garage, World } from '../../../sim/world/world.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { boxes, type BoxPlacement } from '../coast/ribbon.ts';
import { MASONRY_TILE, townMasonry } from './town-masonry.ts';
import { radialGlowTexture } from '../textures.ts';
import { garageWallPieces, type GarageBatch } from './garage-walls.ts';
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
  windowGlow: 0xffd9a0,
  windowNight: 0.34,
  signEmissiveDay: 0.14,
  signEmissiveNight: 0.88,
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
    lampShade: 0x264438,
    bollardRed: 0xb6332a,
    bollardBand: 0xeae6da,
  },
} as const;

function garageSignTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 240;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new THREE.CanvasTexture(canvas);
  const grad = ctx.createLinearGradient(0, 0, 0, 240);
  grad.addColorStop(0, '#eee6d4');
  grad.addColorStop(1, '#dfd4be');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 240);
  ctx.fillStyle = '#1c354c';
  ctx.fillRect(0, 0, 1024, 24);
  ctx.fillRect(0, 216, 1024, 24);
  ctx.fillStyle = '#b4342a';
  ctx.fillRect(0, 30, 1024, 11);
  ctx.fillRect(0, 199, 1024, 11);
  ctx.strokeStyle = '#1c354c';
  ctx.lineWidth = 5;
  ctx.strokeRect(24, 49, 976, 142);
  ctx.fillStyle = '#172738';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 90px Arial, sans-serif';
  ctx.fillText('MALIBU MOTORS', 512, 107);
  ctx.fillStyle = '#a82d24';
  ctx.font = '800 30px Arial, sans-serif';
  ctx.fillText('GARAGE  ·  TUNE  ·  BODY & PAINT', 512, 167);
  ctx.fillStyle = 'rgba(72, 58, 42, 0.16)';
  for (let i = 0; i < 60; i++) {
    ctx.fillRect((i * 89) % 1000, (i * 53) % 230, 12 + (i % 9) * 5, 2 + (i % 3));
  }
  ctx.fillStyle = '#5a5046';
  for (const rx of [36, 988]) {
    for (const ry of [60, 180]) {
      ctx.beginPath();
      ctx.arc(rx, ry, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

type Part = BoxPlacement & { readonly tint: number };
type Parts = Record<GarageBatch, Part[]>;
type GarageWall = ReturnType<typeof garageWall>;

const emptyParts = (): Parts => ({ masonry: [], concrete: [], steel: [], rubber: [], glass: [] });

function garageParts(garage: Garage, wall: GarageWall, index: number, parts: Parts, dressing: Parts): void {
  const [width, height] = GARAGE.opening;
  const { x, z, yaw, span, depth } = wall;
  const normalX = Math.sin(yaw), normalZ = Math.cos(yaw);
  const add = (batch: GarageBatch, u: number, y: number, v: number, size: Part['size'], tint: number, into: Parts = parts): void => {
    into[batch].push({ x: x + u * normalZ + v * normalX, z: z - u * normalX + v * normalZ, y, yaw, size, tint });
  };
  const f = GARAGE.finish;
  const masonry = f.wall[index % f.wall.length] ?? f.wall[0];
  const sillY = STREET_EDGE.apronY + GARAGE.sillRise;
  const head = sillY + height;
  const pier = (span - width) / 2;
  const shellHeight = garage.building.height;
  const reveal = GARAGE.recess;
  const wallT = 0.34;
  add('masonry', 0, shellHeight / 2, -depth + wallT / 2, [span, shellHeight, wallT], masonry);
  add('masonry', -(span - wallT) / 2, shellHeight / 2, -(depth + reveal) / 2, [wallT, shellHeight, depth - reveal], masonry);
  add('masonry', (span - wallT) / 2, shellHeight / 2, -(depth + reveal) / 2, [wallT, shellHeight, depth - reveal], masonry);
  add('masonry', 0, shellHeight - 0.15, -(depth + reveal) / 2, [span, 0.3, depth - reveal], masonry);
  add('masonry', 0, (shellHeight + head) / 2, -reveal / 2, [span, shellHeight - head, reveal], masonry);
  add('concrete', 0, sillY - GARAGE.sillThickness / 2, -reveal * 0.7, [width, GARAGE.sillThickness, GARAGE.sillDepth], f.concrete);
  add('steel', 0, shellHeight + GARAGE.roofCap[0] / 2, -depth / 2, [span + GARAGE.roofCap[1], GARAGE.roofCap[0], depth + GARAGE.roofCap[1]], f.canopy);
  add('steel', 0, head + GARAGE.canopy[0] / 2, GARAGE.canopy[1] / 2 - reveal, [width + GARAGE.canopy[1], ...GARAGE.canopy], f.canopy);
  add('steel', 0, shellHeight - GARAGE.signTopGap, GARAGE.signBackingDepth / 2, [GARAGE.signSize[0] + 0.26, GARAGE.signSize[1] + 0.23, GARAGE.signBackingDepth], f.metal);
  const service = (width + pier) / 2;
  const sHalf = GARAGE.fixtures.service[0] / 2;
  const sTop = sillY + GARAGE.fixtures.service[1];
  const leftSpan = (span / 2) - (service + sHalf);
  const rightSpan = (service - sHalf) - (width / 2);
  if (leftSpan > 0.05) {
    add('masonry', -(span / 2) + leftSpan / 2, head / 2, -reveal / 2, [leftSpan, head, reveal], masonry);
    add('concrete', -(span / 2) + leftSpan / 2, GARAGE.plinth / 2, 0, [leftSpan, GARAGE.plinth, GARAGE.jambWidth], f.concrete);
  }
  if (rightSpan > 0.05) {
    add('masonry', -(width / 2) - rightSpan / 2, head / 2, -reveal / 2, [rightSpan, head, reveal], masonry);
    add('concrete', -(width / 2) - rightSpan / 2, GARAGE.plinth / 2, 0, [rightSpan, GARAGE.plinth, GARAGE.jambWidth], f.concrete);
  }
  add('concrete', -service, sillY * 0.5, 0, [sHalf * 2, sillY, GARAGE.jambWidth], f.concrete);
  add('masonry', -service, (sTop + head) / 2, -reveal / 2, [sHalf * 2, head - sTop, reveal], masonry);
  add('masonry', service, head / 2, -reveal / 2, [pier, head, reveal], masonry);
  add('concrete', service, GARAGE.plinth / 2, 0, [pier, GARAGE.plinth, GARAGE.jambWidth], f.concrete);
  for (const side of [-1, 1]) {
    add('steel', side * (width - GARAGE.jambWidth) / 2, sillY + height / 2, -reveal + GARAGE.jambDepth / 2, [GARAGE.jambWidth, height, GARAGE.jambDepth], f.metal);
  }
  const { mains, mainsY, mainsZ, placard, placardY, placardZ, conduit, conduitPoint } = GARAGE.fixtures;
  add('steel', service, mainsY, mainsZ, mains, f.service);
  add('steel', service, placardY, placardZ, placard, f.placard);
  add('steel', service + conduitPoint[0], conduitPoint[1], conduitPoint[2], conduit, f.rust);
  for (const { batch, u, y, v, size, tint } of garageWallPieces(span, depth, shellHeight)) add(batch, u, y, v, size, tint === 'wall' ? masonry : tint, dressing);
  const lampY = shellHeight - GARAGE.signTopGap + GARAGE.signSize[1] / 2 + 0.34;
  for (const lu of [-3.4, 0, 3.4]) {
    add('steel', lu, lampY, 0.28, [0.06, 0.06, 0.56], f.metal);
    add('steel', lu, lampY - 0.10, 0.54, [0.34, 0.12, 0.34], f.lampShade);
  }
}

export function buildGarages(world: World) {
  const group = new THREE.Group();
  const overlays: THREE.Object3D[] = [];
  const parts = emptyParts(), dressing = emptyParts();
  const padGeometry = new THREE.PlaneGeometry(GARAGE.padMetres, GARAGE.padMetres).rotateX(-Math.PI / 2);
  const padMaterial = new THREE.MeshBasicMaterial({ map: radialGlowTexture(), color: new THREE.Color().setRGB(...GARAGE.padColour), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  const signGeometry = new THREE.PlaneGeometry(...GARAGE.signSize);
  const signTex = garageSignTexture();
  const signMaterial = new THREE.MeshStandardMaterial({
    map: signTex,
    roughness: 0.54,
    metalness: 0.18,
    emissive: 0xffe8c2,
    emissiveMap: signTex,
    emissiveIntensity: 0.16,
  });
  const bulbGeo = new THREE.SphereGeometry(0.068, 8, 6);
  const bulbMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.85, 1.15) });
  for (const [index, garage] of world.garages.entries()) {
    const wall = garageWall(garage);
    garageParts(garage, wall, index, parts, dressing);
    const glow = onGround(new THREE.Mesh(padGeometry, padMaterial), 'contact');
    glow.name = 'Malibu garage light pad';
    glow.position.set(garage.x, STREET_EDGE.apronY + GARAGE.sillRise + groundLift('contact'), garage.z);
    glow.layers.set(UNREFLECTED_LAYER);
    overlays.push(glow);
    const sign = new THREE.Mesh(signGeometry, signMaterial);
    sign.position.set(wall.x + Math.sin(wall.yaw) * GARAGE.signZ, garage.building.height - GARAGE.signTopGap, wall.z + Math.cos(wall.yaw) * GARAGE.signZ);
    sign.rotation.y = wall.yaw;
    sign.receiveShadow = true;
    const lampY = garage.building.height - GARAGE.signTopGap + GARAGE.signSize[1] / 2 + 0.16;
    const nx = Math.sin(wall.yaw), nz = Math.cos(wall.yaw);
    for (const lu of [-3.4, 0, 3.4]) {
      const bulb = new THREE.Mesh(bulbGeo, bulbMat);
      bulb.position.set(wall.x + lu * nz + nx * 0.54, lampY, wall.z - lu * nx + nz * 0.54);
      overlays.push(bulb);
      group.add(bulb);
    }
    group.add(glow, sign);
  }
  const moving = propInstances(world);
  const guards = world.scenery.sidewalk.bollards;
  for (const band of [false, true]) {
    const shape = new THREE.CylinderGeometry(band ? 0.086 : 0.08, band ? 0.086 : 0.08, band ? 0.14 : 0.92, 12);
    const paint = new THREE.MeshStandardMaterial({ color: band ? GARAGE.finish.bollardBand : GARAGE.finish.bollardRed, roughness: 0.54 });
    const posts = new THREE.InstancedMesh(shape, paint, guards.length);
    posts.castShadow = posts.receiveShadow = true;
    guards.forEach((guard, i) => {
      posts.setMatrixAt(i, new THREE.Matrix4().makeTranslation(guard.x, guard.y + (band ? 0.72 : 0.46), guard.z));
      moving.bind(guard, posts, i);
    });
    group.add(posts);
  }
  const glass = new THREE.MeshStandardMaterial({ roughness: 0.16, metalness: 0.42, emissive: GARAGE.windowGlow });
  const materials: Record<GarageBatch, THREE.Material> = {
    masonry: townMasonry(MASONRY_TILE.brick, 'brick'),
    concrete: townMasonry(MASONRY_TILE.stucco, 'stucco'),
    steel: new THREE.MeshStandardMaterial({ metalness: 0.36, roughness: 0.65 }),
    rubber: new THREE.MeshStandardMaterial({ roughness: 0.92 }),
    glass,
  };
  const tint = new THREE.Color();
  const place = (from: Parts, key: GarageBatch): THREE.InstancedMesh => {
    const mesh = boxes(from[key], materials[key]);
    from[key].forEach((part, index) => mesh.setColorAt(index, tint.setHex(part.tint)));
    mesh.computeBoundingBox();
    mesh.computeBoundingSphere();
    mesh.frustumCulled = true;
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  for (const key of Object.keys(parts) as GarageBatch[]) {
    if (parts[key].length > 0) buildingSunSource(place(parts, key)).name = `Malibu garage ${key}`;
    if (dressing[key].length > 0) place(dressing, key).name = `Malibu garage dressing ${key}`;
  }
  return {
    group, overlays,
    setLight(day: number): void {
      moving.update();
      signMaterial.emissiveIntensity = lerp(GARAGE.signEmissiveNight, GARAGE.signEmissiveDay, day);
      glass.emissiveIntensity = lerp(GARAGE.windowNight, 0, day);
      bulbMat.color.setRGB(lerp(2.8, 1.5, day), lerp(2.1, 1.25, day), lerp(1.25, 0.85, day));
      padMaterial.opacity = lerp(GARAGE.padNightOpacity, GARAGE.padDayOpacity, day);
    },
  };
}
