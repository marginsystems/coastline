import * as THREE from 'three';
import { insideRect } from '../../../sim/world/grocery.ts';
import { onAnyRoad, roadSample, ROADS, type Road } from '../../../sim/world/roads.ts';
import { planShopStreet } from '../../../sim/world/shopfronts.ts';
import { arcDistance, streetEdgeCuts } from '../../../sim/world/street-edge.ts';
import { TOWN } from '../../../sim/world/town.ts';
import { blocksNear, groundHeight, type World } from '../../../sim/world/world.ts';
import { receiveBuildingSun } from '../../render/building-sun.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { between, seededRandom } from '../random.ts';

export const STREET_REALISM = {
  signSpacing: 34,
  drainSpacing: 26,
  benchSpacing: 38,
  flagSpacing: 32,
  maxTiltRad: 0.068,
  minTiltRad: 0.022,
  poleRadius: 0.028,
  signHeight: 2.38,
  flagPoleHeight: 5.8,
  flagWidth: 1.38,
  flagHeight: 0.84,
  fenceSpacing: 3,
  seed: 4131,
} as const;

export interface PedSignSpec {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly tiltX: number;
  readonly tiltZ: number;
}

export interface CrookedSignSpec extends PedSignSpec {
  readonly kind: 'stop' | 'speed' | 'nopark' | 'coastal';
}

export interface DrainInletSpec {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
}

export interface FlagSpec {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly variant: number;
}

export interface StreetRealismPlan {
  readonly signs: readonly CrookedSignSpec[];
  readonly drains: readonly DrainInletSpec[];
  readonly flags: readonly FlagSpec[];
  readonly benches: readonly DrainInletSpec[];
  readonly utilities: readonly DrainInletSpec[];
  readonly newsboxes: readonly DrainInletSpec[];
  readonly umbrellas: readonly { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number; readonly tint: number }[];
  readonly aFrames: readonly DrainInletSpec[];
  readonly meters: readonly DrainInletSpec[];
  readonly mailboxes: readonly DrainInletSpec[];
  readonly pedSigns: readonly PedSignSpec[];
  readonly treeWells: readonly { readonly x: number; readonly y: number; readonly z: number }[];
  readonly fencePosts: readonly { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number; readonly span: number }[];
}

function nearCut(road: Road, s: number, cuts: readonly (readonly [number, number])[], pad: number): boolean {
  return cuts.some(([at, half]) => arcDistance(road, at, s) < half + pad);
}

function insideBuilding(world: World, x: number, z: number, margin: number): boolean {
  for (const idx of blocksNear(world, x, z, margin + 1)) {
    const block = world.blocks[idx];
    if (block && x >= block.minX - margin && x <= block.maxX + margin && z >= block.minZ - margin && z <= block.maxZ + margin) return true;
  }
  return false;
}

function nearGarageOrGrocery(world: World, x: number, z: number, garageRadius = 11.5): boolean {
  for (const garage of world.garages) {
    if ((garage.x - x) ** 2 + (garage.z - z) ** 2 < garageRadius * garageRadius) return true;
  }
  if (world.grocery && insideRect(world.grocery.lot, x, z, 1.5)) return true;
  return false;
}

export function planStreetRealism(world: World): StreetRealismPlan {
  const random = seededRandom(world.map.seed ^ STREET_REALISM.seed);
  const edgeCuts = streetEdgeCuts(world);
  const signs: CrookedSignSpec[] = [];
  const drains: DrainInletSpec[] = [];
  const flags: FlagSpec[] = [];
  const benches: DrainInletSpec[] = [];
  const utilities: DrainInletSpec[] = [];
  const newsboxes: DrainInletSpec[] = [];
  const umbrellas: { x: number; y: number; z: number; yaw: number; tint: number }[] = [];
  const aFrames: DrainInletSpec[] = [];
  const meters: DrainInletSpec[] = [];
  const mailboxes: DrainInletSpec[] = [];
  const pedSigns: PedSignSpec[] = [];
  const treeWells: { x: number; y: number; z: number }[] = [];
  const fencePosts: { x: number; y: number; z: number; yaw: number; span: number }[] = [];

  const kinds: readonly CrookedSignSpec['kind'][] = ['stop', 'speed', 'nopark', 'coastal'];
  const umbrellaTints = [0x9e3b2e, 0x265a6e, 0x3b6346, 0xc98a2e, 0x2d3540];
  let furnitureSlot = 0;

  for (const road of world.roads) {
    if (road.kind !== 'street') continue;
    const cuts = edgeCuts.get(road);
    if (!cuts) continue;
    const stepSign = Math.max(1, Math.round(STREET_REALISM.signSpacing / road.spacing));
    const stepDrain = Math.max(1, Math.round(STREET_REALISM.drainSpacing / road.spacing));
    const stepBench = Math.max(1, Math.round(STREET_REALISM.benchSpacing / road.spacing));
    const stepFlag = Math.max(1, Math.round(STREET_REALISM.flagSpacing / road.spacing));
    const stepFence = Math.max(1, Math.round(STREET_REALISM.fenceSpacing / road.spacing));

    for (let i = 4; i < road.samples.length - 4; i++) {
      const sample = roadSample(road, i);
      const roadYaw = Math.atan2(sample.tx, sample.tz);
      for (const side of [-1, 1] as const) {
        const sideDrives = cuts.drives[side] ?? [];
        const blockedCut = nearCut(road, sample.s, cuts.junctions, 3.2)
          || nearCut(road, sample.s, cuts.crossings, 2.2)
          || nearCut(road, sample.s, sideDrives, 2.4);
        if (blockedCut) continue;

        if (i % stepDrain === (side > 0 ? 1 : Math.floor(stepDrain / 2))) {
          const lat = side * (road.halfWidth - 0.14);
          const x = sample.x + sample.nx * lat;
          const z = sample.z + sample.nz * lat;
          drains.push({ x, y: 0.008, z, yaw: roadYaw + (side > 0 ? 0 : Math.PI) });
        }

        if (i % stepSign === (side > 0 ? 2 : Math.floor(stepSign / 2) + 1) && !nearCut(road, sample.s, cuts.crossings, 4.8) && !nearCut(road, sample.s, cuts.junctions, 5.2)) {
          const lat = side * (road.halfWidth + 0.68);
          const x = sample.x + sample.nx * lat;
          const z = sample.z + sample.nz * lat;
          if (!onAnyRoad(world.index, x, z, -ROADS.kerbWidth + 0.25) && !insideBuilding(world, x, z, 0.85) && !nearGarageOrGrocery(world, x, z, 9.5)) {
            const signTiltMag = between(random, STREET_REALISM.minTiltRad, STREET_REALISM.maxTiltRad);
            const signAngle = random() * Math.PI * 2;
            const kind = kinds[(signs.length + (side > 0 ? 0 : 2)) % kinds.length] ?? 'stop';
            signs.push({
              x, y: TOWN.curbHeight, z,
              yaw: roadYaw + (side > 0 ? 0 : Math.PI) + between(random, -0.09, 0.09),
              tiltX: Math.cos(signAngle) * signTiltMag,
              tiltZ: Math.sin(signAngle) * signTiltMag,
              kind,
            });
          }
        }

        if (i % stepFlag === (side > 0 ? 3 : Math.floor(stepFlag / 2))) {
          const lat = side * (road.halfWidth + TOWN.sidewalkWidth - 0.55);
          const x = sample.x + sample.nx * lat;
          const z = sample.z + sample.nz * lat;
          if (!onAnyRoad(world.index, x, z, -ROADS.kerbWidth + 0.25) && !insideBuilding(world, x, z, 1.1) && !nearGarageOrGrocery(world, x, z, 10)) {
            flags.push({
              x, y: TOWN.curbHeight, z,
              yaw: roadYaw + (side > 0 ? -Math.PI * 0.35 : Math.PI * 0.65),
              variant: flags.length % 4,
            });
          }
        }

        if (i % stepBench === (side > 0 ? 4 : Math.floor(stepBench / 2) + 2)) {
          const lat = side * (road.halfWidth + TOWN.sidewalkWidth - 0.72);
          const x = sample.x + sample.nx * lat;
          const z = sample.z + sample.nz * lat;
          if (!onAnyRoad(world.index, x, z, -ROADS.kerbWidth + 0.25) && !insideBuilding(world, x, z, 1.1) && !nearGarageOrGrocery(world, x, z, 10)) {
            const faceRoad = roadYaw + (side > 0 ? -Math.PI / 2 : Math.PI / 2);
            const slot = furnitureSlot++;
            if (slot % 3 === 0) {
              utilities.push({ x, y: TOWN.curbHeight, z, yaw: faceRoad });
            } else if (slot % 3 === 1) {
              newsboxes.push({ x, y: TOWN.curbHeight, z, yaw: faceRoad });
            }
            const bx = x + sample.tx * 2.1;
            const bz = z + sample.tz * 2.1;
            const bs = sample.s + 2.1;
            const benchBlocked = nearCut(road, bs, cuts.junctions, 3.2)
              || nearCut(road, bs, cuts.crossings, 2.2)
              || nearCut(road, bs, sideDrives, 2.4)
              || onAnyRoad(world.index, bx, bz, -ROADS.kerbWidth + 0.25)
              || insideBuilding(world, bx, bz, 1.35)
              || nearGarageOrGrocery(world, bx, bz, 10);
            if (!benchBlocked) benches.push({ x: bx, y: TOWN.curbHeight, z: bz, yaw: faceRoad });
          }
        }

        if (i % stepFence === 0 && !nearCut(road, sample.s, cuts.junctions, 5.5) && !nearCut(road, sample.s, sideDrives, 3.8)) {
          const vergeLat = side * (road.halfWidth + TOWN.sidewalkWidth + 0.48);
          const x = sample.x + sample.nx * vergeLat;
          const z = sample.z + sample.nz * vergeLat;
          if (!onAnyRoad(world.index, x, z, TOWN.sidewalkWidth - ROADS.kerbWidth + 0.15) && !insideBuilding(world, x, z, 5.4) && !nearGarageOrGrocery(world, x, z, 8.8)) {
            const y = groundHeight(world, x, z);
            if (y >= -0.05 && y <= 0.6) {
              fencePosts.push({ x, y, z, yaw: roadYaw, span: road.spacing * stepFence });
            }
          }
        }

        if (i % 8 === 3 && !nearCut(road, sample.s, cuts.crossings, 3.6) && !nearCut(road, sample.s, cuts.junctions, 4.5) && !nearCut(road, sample.s, sideDrives, 2.8)) {
          const mLat = side * (road.halfWidth + 0.54);
          const mx = sample.x + sample.nx * mLat;
          const mz = sample.z + sample.nz * mLat;
          const bLat = side * (road.halfWidth + TOWN.sidewalkWidth + 4.8);
          const bx = sample.x + sample.nx * bLat;
          const bz = sample.z + sample.nz * bLat;
          const tooCloseSign = signs.some((s) => (s.x - mx) ** 2 + (s.z - mz) ** 2 < 2.2 * 2.2);
          if (!tooCloseSign && insideBuilding(world, bx, bz, 2.8) && !onAnyRoad(world.index, mx, mz, -ROADS.kerbWidth + 0.25) && !nearGarageOrGrocery(world, mx, mz, 9.5)) {
            const faceRoad = roadYaw + (side > 0 ? -Math.PI / 2 : Math.PI / 2);
            meters.push({ x: mx, y: TOWN.curbHeight, z: mz, yaw: faceRoad });
          }
        }

        if (i % stepBench === (side > 0 ? Math.floor(stepBench * 0.72) : Math.floor(stepBench * 0.22)) && !nearCut(road, sample.s, cuts.crossings, 4.0) && !nearCut(road, sample.s, sideDrives, 2.6)) {
          const boxLat = side * (road.halfWidth + TOWN.sidewalkWidth - 0.68);
          const bx = sample.x + sample.nx * boxLat;
          const bz = sample.z + sample.nz * boxLat;
          const crowded = benches.some((b) => (b.x - bx) ** 2 + (b.z - bz) ** 2 < 3.4 * 3.4)
            || utilities.some((u) => (u.x - bx) ** 2 + (u.z - bz) ** 2 < 2.6 * 2.6)
            || newsboxes.some((n) => (n.x - bx) ** 2 + (n.z - bz) ** 2 < 2.6 * 2.6);
          if (!crowded && !onAnyRoad(world.index, bx, bz, -ROADS.kerbWidth + 0.25) && !insideBuilding(world, bx, bz, 1.1) && !nearGarageOrGrocery(world, bx, bz, 10)) {
            mailboxes.push({ x: bx, y: TOWN.curbHeight, z: bz, yaw: roadYaw + (side > 0 ? -Math.PI / 2 : Math.PI / 2) });
          }
        }

        for (const [crossS] of cuts.crossings) {
          const ahead = side > 0 ? crossS + 14 : crossS - 14;
          if (Math.abs(sample.s - ahead) < road.spacing * 0.52) {
            const pLat = side * (road.halfWidth + 0.70);
            const px = sample.x + sample.nx * pLat;
            const pz = sample.z + sample.nz * pLat;
            const nearSign = signs.some((s) => (s.x - px) ** 2 + (s.z - pz) ** 2 < 2.6 * 2.6)
              || pedSigns.some((s) => (s.x - px) ** 2 + (s.z - pz) ** 2 < 2.6 * 2.6);
            if (!nearSign && !onAnyRoad(world.index, px, pz, -ROADS.kerbWidth + 0.25) && !insideBuilding(world, px, pz, 0.8) && !nearGarageOrGrocery(world, px, pz, 8.5)) {
              const tiltMag = between(random, STREET_REALISM.minTiltRad, STREET_REALISM.maxTiltRad * 0.85);
              const tiltAng = random() * Math.PI * 2;
              pedSigns.push({
                x: px, y: TOWN.curbHeight, z: pz,
                yaw: roadYaw + (side > 0 ? 0 : Math.PI) + between(random, -0.07, 0.07),
                tiltX: Math.cos(tiltAng) * tiltMag,
                tiltZ: Math.sin(tiltAng) * tiltMag,
              });
            }
          }
        }
      }
    }
  }

  for (const tree of world.scenery.trees) {
    if (tree.y < -0.18 || tree.y > TOWN.curbHeight + 0.25) continue;
    if (onAnyRoad(world.index, tree.x, tree.z, -ROADS.kerbWidth + 0.35)) continue;
    if (insideBuilding(world, tree.x, tree.z, 0.85)) continue;
    if (onAnyRoad(world.index, tree.x, tree.z, 5.5)) {
      const onWalk = Boolean(onAnyRoad(world.index, tree.x, tree.z, TOWN.sidewalkWidth - ROADS.kerbWidth + 0.1));
      const baseY = onWalk ? TOWN.curbHeight : Math.max(0.055, groundHeight(world, tree.x, tree.z));
      treeWells.push({ x: tree.x, y: baseY, z: tree.z });
    }
  }

  let tableCount = 0;
  for (const item of planShopStreet(world).patio) {
    if (item.kind !== 'table') continue;
    tableCount += 1;
    if (tableCount % 2 === 0) {
      umbrellas.push({
        x: item.part.x,
        y: TOWN.curbHeight,
        z: item.part.z,
        yaw: item.yaw + (item.unit.variant % 5) * 0.24,
        tint: umbrellaTints[item.unit.variant % umbrellaTints.length] ?? 0x9e3b2e,
      });
    } else {
      const fx = Math.sin(item.yaw), fz = Math.cos(item.yaw);
      const sx = fz, sz = -fx;
      const ax = item.part.x + fx * 0.85 + sx * 0.72;
      const az = item.part.z + fz * 0.85 + sz * 0.72;
      if (!onAnyRoad(world.index, ax, az, -ROADS.kerbWidth + 0.35)) {
        aFrames.push({ x: ax, y: TOWN.curbHeight, z: az, yaw: item.yaw + 0.22 });
      }
    }
  }

  return { signs, drains, flags, benches, utilities, newsboxes, umbrellas, aFrames, meters, mailboxes, pedSigns, treeWells, fencePosts };
}

function makeSignTexture(kind: CrookedSignSpec['kind']): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = kind === 'coastal' ? 156 : 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new THREE.CanvasTexture(canvas);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (kind === 'stop') {
    const r = 114, cx = 128, cy = 128;
    const drawOct = (rad: number): void => {
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i + 0.5) * Math.PI / 4;
        const px = cx + Math.cos(a) * rad, py = cy + Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
    };
    drawOct(r);
    ctx.fillStyle = '#eef0ea';
    ctx.fill();
    drawOct(r - 9);
    ctx.fillStyle = '#b91f1c';
    ctx.fill();
    ctx.fillStyle = '#f4f3ec';
    ctx.font = '900 72px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('STOP', 128, 134);
  } else if (kind === 'speed') {
    ctx.fillStyle = '#edece4';
    ctx.fillRect(28, 16, 200, 224);
    ctx.strokeStyle = '#181a1c';
    ctx.lineWidth = 8;
    ctx.strokeRect(38, 26, 180, 204);
    ctx.fillStyle = '#181a1c';
    ctx.textAlign = 'center';
    ctx.font = '800 32px Arial, sans-serif';
    ctx.fillText('SPEED', 128, 66);
    ctx.fillText('LIMIT', 128, 102);
    ctx.font = '900 94px Arial, sans-serif';
    ctx.fillText('35', 128, 192);
  } else if (kind === 'nopark') {
    ctx.fillStyle = '#f0efe8';
    ctx.fillRect(36, 16, 184, 224);
    ctx.strokeStyle = '#b62420';
    ctx.lineWidth = 7;
    ctx.strokeRect(45, 25, 166, 206);
    ctx.fillStyle = '#b62420';
    ctx.textAlign = 'center';
    ctx.font = '900 40px Arial, sans-serif';
    ctx.fillText('NO', 128, 74);
    ctx.font = '900 30px Arial, sans-serif';
    ctx.fillText('PARKING', 128, 118);
    ctx.font = '800 24px Arial, sans-serif';
    ctx.fillText('ANY TIME', 128, 162);
    ctx.fillRect(72, 194, 112, 10);
  } else {
    ctx.fillStyle = '#1f5a44';
    ctx.fillRect(6, 6, 244, 144);
    ctx.strokeStyle = '#ecebe2';
    ctx.lineWidth = 6;
    ctx.strokeRect(14, 14, 228, 128);
    ctx.fillStyle = '#f1f0e6';
    ctx.textAlign = 'center';
    ctx.font = '900 36px Arial, sans-serif';
    ctx.fillText('MALIBU', 128, 66);
    ctx.font = '700 22px Arial, sans-serif';
    ctx.fillText('COASTAL ACCESS', 128, 110);
  }
  ctx.fillStyle = 'rgba(84,72,56,0.16)';
  for (let i = 0; i < 24; i++) ctx.fillRect((i * 47) % (canvas.width - 16), (i * 83) % (canvas.height - 16), 8 + (i % 7) * 3, 2);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeFlagTexture(variant: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new THREE.CanvasTexture(canvas);
  if (variant === 0) {
    ctx.fillStyle = '#f2ead6';
    ctx.fillRect(0, 0, 256, 160);
    ctx.fillStyle = '#b42e28';
    ctx.fillRect(0, 124, 256, 36);
    ctx.fillStyle = '#c43e2a';
    ctx.beginPath();
    ctx.arc(128, 62, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#245842';
    ctx.fillRect(58, 102, 140, 12);
  } else if (variant === 1) {
    ctx.fillStyle = '#1c4d68';
    ctx.fillRect(0, 0, 256, 160);
    ctx.fillStyle = '#e8a246';
    ctx.fillRect(0, 96, 256, 18);
    ctx.fillStyle = '#f4ead2';
    ctx.fillRect(0, 120, 256, 12);
    ctx.beginPath();
    ctx.arc(128, 56, 28, 0, Math.PI * 2);
    ctx.fill();
  } else if (variant === 2) {
    ctx.fillStyle = '#9c3b2c';
    ctx.fillRect(0, 0, 256, 160);
    ctx.fillStyle = '#f2e5cb';
    ctx.fillRect(0, 0, 256, 24);
    ctx.fillRect(0, 136, 256, 24);
    ctx.fillStyle = '#e6b44c';
    ctx.beginPath();
    ctx.moveTo(128, 40);
    ctx.lineTo(166, 80);
    ctx.lineTo(128, 120);
    ctx.lineTo(90, 80);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.fillStyle = '#22594a';
    ctx.fillRect(0, 0, 256, 160);
    ctx.fillStyle = '#e9b95a';
    ctx.fillRect(14, 14, 228, 132);
    ctx.fillStyle = '#22594a';
    ctx.fillRect(24, 24, 208, 112);
    ctx.fillStyle = '#f6eedc';
    ctx.beginPath();
    ctx.arc(128, 76, 30, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = '#e9b95a';
    ctx.fillRect(56, 84, 144, 10);
    ctx.fillRect(72, 102, 112, 8);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makePedXingTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new THREE.CanvasTexture(canvas);
  ctx.clearRect(0, 0, 256, 256);
  ctx.save();
  ctx.translate(128, 128);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = '#ebb61e';
  ctx.fillRect(-82, -82, 164, 164);
  ctx.strokeStyle = '#181816';
  ctx.lineWidth = 8;
  ctx.strokeRect(-72, -72, 144, 144);
  ctx.restore();
  ctx.fillStyle = '#181816';
  ctx.strokeStyle = '#181816';
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(132, 74, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(128, 88); ctx.lineTo(122, 134); ctx.lineTo(100, 178);
  ctx.moveTo(122, 134); ctx.lineTo(148, 150); ctx.lineTo(156, 180);
  ctx.moveTo(126, 102); ctx.lineTo(102, 124);
  ctx.moveTo(126, 102); ctx.lineTo(152, 118);
  ctx.stroke();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeChalkboardTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 320;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new THREE.CanvasTexture(canvas);
  ctx.fillStyle = '#1f2326';
  ctx.fillRect(0, 0, 256, 320);
  ctx.strokeStyle = '#d6c8a8';
  ctx.lineWidth = 5;
  ctx.strokeRect(14, 14, 228, 292);
  ctx.fillStyle = '#f2ebdc';
  ctx.textAlign = 'center';
  ctx.font = '800 32px Georgia, serif';
  ctx.fillText('DAILY', 128, 72);
  ctx.font = '700 24px Georgia, serif';
  ctx.fillStyle = '#e2b56e';
  ctx.fillText('ESPRESSO', 128, 126);
  ctx.fillStyle = '#e8e2d4';
  ctx.font = '600 21px Arial, sans-serif';
  ctx.fillText('COLD BREW', 128, 174);
  ctx.fillText('PASTRIES', 128, 214);
  ctx.fillStyle = '#8ec0a4';
  ctx.font = '700 22px Arial, sans-serif';
  ctx.fillText('OPEN NOW', 128, 268);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeFlagMaterial(variant: number, timeUniform: THREE.IUniform<number>): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    map: makeFlagTexture(variant),
    roughness: 0.86,
    side: THREE.DoubleSide,
  });
  mat.customProgramCacheKey = () => `malibu-waving-flag-${variant}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uFlagTime = timeUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uFlagTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vec3 flagAnchor = vec3(0.0);
#ifdef USE_INSTANCING
  flagAnchor = instanceMatrix[3].xyz;
#endif
float pin = clamp(uv.x, 0.0, 1.0);
float phase = dot(flagAnchor.xz, vec2(0.19, 0.13));
float w1 = sin(pin * 6.4 - uFlagTime * 5.2 + phase) * 0.14;
float w2 = sin(pin * 12.5 - uFlagTime * 8.6 + uv.y * 3.1 + phase * 1.4) * 0.045;
float flutter = (w1 + w2) * pin * pin;
transformed.z += flutter;
transformed.y += sin(pin * 4.5 - uFlagTime * 3.8 + phase) * 0.035 * pin;`);
  };
  return mat;
}

function instanced(geo: THREE.BufferGeometry, mat: THREE.Material, matrices: readonly THREE.Matrix4[], name: string, castShadow = true, colours?: readonly THREE.Color[], reflected = false): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, matrices.length));
  mesh.name = name;
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  if (!reflected) mesh.layers.set(UNREFLECTED_LAYER);
  mesh.count = matrices.length;
  matrices.forEach((m, i) => {
    mesh.setMatrixAt(i, m);
    const col = colours?.[i];
    if (col) mesh.setColorAt(i, col);
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.visible = matrices.length > 0;
  if (mesh.visible) mesh.computeBoundingSphere();
  return mesh;
}

export function buildStreetRealism(world: World) {
  const plan = planStreetRealism(world);
  const group = new THREE.Group();
  group.name = 'Malibu hyper-realism street details';
  const timeUniform: THREE.IUniform<number> = { value: 0 };

  const galvMat = new THREE.MeshStandardMaterial({ color: 0x9aa2a4, roughness: 0.44, metalness: 0.72 });
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x26292c, roughness: 0.62, metalness: 0.68 });
  const darkVoidMat = new THREE.MeshStandardMaterial({ color: 0x0c0e10, roughness: 0.98, metalness: 0 });
  const concreteHoodMat = new THREE.MeshStandardMaterial({ color: 0xbcb8ae, roughness: 0.94 });
  const cedarMat = new THREE.MeshStandardMaterial({ color: 0x7c5434, roughness: 0.82 });
  const utilMat = new THREE.MeshStandardMaterial({ color: 0x626b66, roughness: 0.62, metalness: 0.35 });
  const newsMat = new THREE.MeshStandardMaterial({ color: 0x275786, roughness: 0.46, metalness: 0.42 });
  const fabricMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, side: THREE.DoubleSide });

  const m4 = (x: number, y: number, z: number, yaw: number, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1): THREE.Matrix4 => {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, yaw, rz, 'YXZ'));
    return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz));
  };

  const signPoles: THREE.Matrix4[] = [];
  const signByKind: Record<CrookedSignSpec['kind'], THREE.Matrix4[]> = { stop: [], speed: [], nopark: [], coastal: [] };
  const signBacks: THREE.Matrix4[] = [];
  for (const s of plan.signs) {
    const h = STREET_REALISM.signHeight;
    const base = m4(s.x, s.y, s.z, s.yaw, s.tiltX, s.tiltZ);
    signPoles.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0, h / 2, 0)));
    const plate = base.clone().multiply(new THREE.Matrix4().makeTranslation(0, h, 0.032));
    signByKind[s.kind].push(plate);
    const backScale = s.kind === 'coastal' ? [0.84, 0.50, 1] : [0.54, 0.62, 1];
    signBacks.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0, h, 0.02)).multiply(new THREE.Matrix4().makeScale(backScale[0] ?? 0.54, backScale[1] ?? 0.62, 1)));
  }
  group.add(instanced(new THREE.CylinderGeometry(STREET_REALISM.poleRadius, STREET_REALISM.poleRadius * 1.15, STREET_REALISM.signHeight, 8), galvMat, signPoles, 'Street sign poles'));
  group.add(instanced(new THREE.BoxGeometry(1, 1, 0.012), galvMat, signBacks, 'Street sign backplates'));
  for (const kind of ['stop', 'speed', 'nopark', 'coastal'] as const) {
    const list = signByKind[kind];
    if (list.length === 0) continue;
    const tex = makeSignTexture(kind);
    const mat = new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.35, roughness: 0.44, metalness: 0.14 });
    const sz = kind === 'coastal' ? [0.92, 0.56] : [0.76, 0.76];
    group.add(instanced(new THREE.PlaneGeometry(sz[0], sz[1]), mat, list, `Street signs (${kind})`, false));
  }

  const drainHoods: THREE.Matrix4[] = [];
  const drainThroats: THREE.Matrix4[] = [];
  const drainGrates: THREE.Matrix4[] = [];
  for (const d of plan.drains) {
    const base = m4(d.x, d.y, d.z, d.yaw);
    drainHoods.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0.28, TOWN.curbHeight + 0.015, 0)));
    drainThroats.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0.14, 0.068, 0)));
    drainGrates.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(-0.14, 0.014, 0)));
  }
  group.add(instanced(new THREE.BoxGeometry(0.36, 0.06, 1.48), concreteHoodMat, drainHoods, 'Storm drain curb hoods'));
  group.add(instanced(new THREE.BoxGeometry(0.08, 0.12, 1.24), darkVoidMat, drainThroats, 'Storm drain curb throats', false));
  group.add(instanced(new THREE.BoxGeometry(0.42, 0.022, 1.26), ironMat, drainGrates, 'Storm drain iron grates', false));

  const flagPoles: THREE.Matrix4[] = [];
  const flagArms: THREE.Matrix4[] = [];
  const flagsByVariant: THREE.Matrix4[][] = [[], [], [], []];
  for (const f of plan.flags) {
    const base = m4(f.x, f.y, f.z, f.yaw);
    flagPoles.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0, STREET_REALISM.flagPoleHeight / 2, 0)));
    flagArms.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0.42, STREET_REALISM.flagPoleHeight - 0.18, 0)));
    const cloth = base.clone().multiply(new THREE.Matrix4().makeTranslation(STREET_REALISM.flagWidth / 2 + 0.04, STREET_REALISM.flagPoleHeight - STREET_REALISM.flagHeight / 2 - 0.18, 0));
    flagsByVariant[f.variant % 4]?.push(cloth);
  }
  group.add(instanced(new THREE.CylinderGeometry(0.045, 0.068, STREET_REALISM.flagPoleHeight, 10), galvMat, flagPoles, 'Coastal flagpoles', true, undefined, true));
  group.add(instanced(new THREE.BoxGeometry(0.84, 0.036, 0.036), galvMat, flagArms, 'Coastal flag crossarms', false, undefined, true));
  const flagGeo = new THREE.PlaneGeometry(STREET_REALISM.flagWidth, STREET_REALISM.flagHeight, 12, 5);
  flagsByVariant.forEach((list, variant) => {
    if (list.length === 0) return;
    group.add(instanced(flagGeo, makeFlagMaterial(variant, timeUniform), list, `Malibu waving flags ${variant}`, true, undefined, true));
  });

  const benchSeats: THREE.Matrix4[] = [];
  const benchBacks: THREE.Matrix4[] = [];
  const benchLegs: THREE.Matrix4[] = [];
  for (const b of plan.benches) {
    const base = m4(b.x, b.y, b.z, b.yaw);
    benchSeats.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.45, 0)));
    benchBacks.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.74, -0.22)).multiply(new THREE.Matrix4().makeRotationX(-0.18)));
    for (const sx of [-0.72, 0.72]) benchLegs.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(sx, 0.24, 0)));
  }
  group.add(instanced(new THREE.BoxGeometry(1.74, 0.07, 0.48), cedarMat, benchSeats, 'Malibu bench seats'));
  group.add(instanced(new THREE.BoxGeometry(1.74, 0.34, 0.055), cedarMat, benchBacks, 'Malibu bench backs'));
  group.add(instanced(new THREE.BoxGeometry(0.08, 0.48, 0.44), ironMat, benchLegs, 'Malibu bench frames'));

  const utilBoxes = plan.utilities.map((u) => m4(u.x, u.y + 0.68, u.z, u.yaw));
  const utilBases = plan.utilities.map((u) => m4(u.x, u.y + 0.08, u.z, u.yaw));
  group.add(instanced(new THREE.BoxGeometry(0.76, 1.24, 0.56), utilMat, utilBoxes, 'Municipal utility cabinets'));
  group.add(instanced(new THREE.BoxGeometry(0.86, 0.16, 0.66), concreteHoodMat, utilBases, 'Utility plinths'));

  const newsBodies = plan.newsboxes.map((n) => m4(n.x, n.y + 0.52, n.z, n.yaw));
  const newsWindows = plan.newsboxes.map((n) => m4(n.x, n.y + 0.72, n.z, n.yaw).multiply(new THREE.Matrix4().makeTranslation(0, 0, 0.23)));
  group.add(instanced(new THREE.BoxGeometry(0.48, 1.04, 0.44), newsMat, newsBodies, 'Newspaper boxes'));
  group.add(instanced(new THREE.BoxGeometry(0.36, 0.34, 0.02), concreteHoodMat, newsWindows, 'Newspaper fronts', false));

  const umbPoles: THREE.Matrix4[] = [];
  const umbCanopies: THREE.Matrix4[] = [];
  const umbColors: THREE.Color[] = [];
  for (const u of plan.umbrellas) {
    umbPoles.push(m4(u.x, u.y + 1.05, u.z, u.yaw));
    umbCanopies.push(m4(u.x, u.y + 2.08, u.z, u.yaw));
    umbColors.push(new THREE.Color(u.tint));
  }
  group.add(instanced(new THREE.CylinderGeometry(0.022, 0.022, 2.1, 8), ironMat, umbPoles, 'Cafe umbrella poles', false));
  group.add(instanced(new THREE.ConeGeometry(0.96, 0.38, 8, 1, true), fabricMat, umbCanopies, 'Cafe patio umbrellas', true, umbColors));

  const afFrames: THREE.Matrix4[] = [];
  const afBoards: THREE.Matrix4[] = [];
  for (const a of plan.aFrames) {
    const base = m4(a.x, a.y, a.z, a.yaw);
    afFrames.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.48, 0.14)).multiply(new THREE.Matrix4().makeRotationX(-0.22)));
    afFrames.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.48, -0.14)).multiply(new THREE.Matrix4().makeRotationX(0.22)));
    afBoards.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.50, 0.165)).multiply(new THREE.Matrix4().makeRotationX(-0.22)));
    afBoards.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.50, -0.165)).multiply(new THREE.Matrix4().makeRotationY(Math.PI)).multiply(new THREE.Matrix4().makeRotationX(-0.22)));
  }
  const chalkMat = new THREE.MeshStandardMaterial({ map: makeChalkboardTexture(), roughness: 0.88 });
  group.add(instanced(new THREE.BoxGeometry(0.62, 0.96, 0.036), cedarMat, afFrames, 'Cafe A-frame wooden stands'));
  group.add(instanced(new THREE.PlaneGeometry(0.576, 0.72), chalkMat, afBoards, 'Cafe A-frame chalkboards', false));

  const fPosts: THREE.Matrix4[] = [];
  const fRails: THREE.Matrix4[] = [];
  for (const f of plan.fencePosts) {
    const base = m4(f.x, f.y, f.z, f.yaw);
    fPosts.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.46, 0)));
    fRails.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.74, 0)).multiply(new THREE.Matrix4().makeScale(1, 1, f.span * 0.96)));
    fRails.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.40, 0)).multiply(new THREE.Matrix4().makeScale(1, 1, f.span * 0.96)));
  }
  group.add(instanced(new THREE.BoxGeometry(0.12, 0.96, 0.12), cedarMat, fPosts, 'Coastal lot fence posts', false));
  group.add(instanced(new THREE.BoxGeometry(0.055, 0.10, 1.0), cedarMat, fRails, 'Coastal lot fence rails', false));

  const meterPosts: THREE.Matrix4[] = [];
  const meterHeads: THREE.Matrix4[] = [];
  const meterFaces: THREE.Matrix4[] = [];
  for (const mt of plan.meters) {
    const base = m4(mt.x, mt.y, mt.z, mt.yaw);
    meterPosts.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.56, 0)));
    meterHeads.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0, 1.24, 0)));
    meterFaces.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0, 1.26, 0.068)));
  }
  const meterHeadMat = new THREE.MeshStandardMaterial({ color: 0x3b4248, roughness: 0.46, metalness: 0.62 });
  const meterFaceMat = new THREE.MeshStandardMaterial({ color: 0x98c2b8, roughness: 0.22, metalness: 0.15 });
  group.add(instanced(new THREE.CylinderGeometry(0.024, 0.028, 1.12, 8), galvMat, meterPosts, 'Parking meter posts', false));
  group.add(instanced(new THREE.BoxGeometry(0.16, 0.30, 0.12), meterHeadMat, meterHeads, 'Parking meter heads', false));
  group.add(instanced(new THREE.BoxGeometry(0.10, 0.10, 0.02), meterFaceMat, meterFaces, 'Parking meter windows', false));

  const mailBodies: THREE.Matrix4[] = [];
  const mailTops: THREE.Matrix4[] = [];
  const mailChutes: THREE.Matrix4[] = [], mailInsets: THREE.Matrix4[] = [];
  for (const mb of plan.mailboxes) {
    const base = m4(mb.x, mb.y, mb.z, mb.yaw);
    mailTops.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0, 1.06, 0)).multiply(new THREE.Matrix4().makeRotationZ(Math.PI / 2)));
    const part = (x: number, y: number, z: number, w: number, h: number, d: number) =>
      base.clone().multiply(new THREE.Matrix4().makeScale(w, h, d).setPosition(x, y, z));
    mailBodies.push(part(0, 0.58, 0, 0.52, 0.96, 0.48));
    for (const side of [-1, 1]) {
      for (const end of [-1, 1]) mailBodies.push(part(side * 0.194, 0.055, end * 0.176, 0.115, 0.118, 0.14));
      mailChutes.push(part(side * 0.144, 0.957, 0.295, 0.019, 0.018, 0.08));
    }
    mailChutes.push(part(0, 0.956, 0.331, 0.304, 0.024, 0.019), part(0, 0.897, 0.249, 0.414, 0.18, 0.028));
    mailInsets.push(part(0, 0.901, 0.268, 0.369, 0.075, 0.014), part(0, 0.72, 0.242, 0.461, 0.008, 0.01));
    mailChutes.push(part(0, 0.528, 0.243, 0.224, 0.147, 0.009));
    for (let row = 0; row < 4; row++) mailInsets.push(part(0, 0.567 - row * 0.025, 0.25, row === 0 ? 0.13 : 0.177, 0.01, 0.007));
  }
  const uspsMat = new THREE.MeshStandardMaterial({ color: 0x163a6e, roughness: 0.44, metalness: 0.48 });
  group.add(instanced(new THREE.BoxGeometry(), uspsMat, mailBodies, 'USPS mailbox bodies'));
  group.add(instanced(new THREE.CylinderGeometry(0.24, 0.24, 0.52, 10, 1, false, 0, Math.PI), uspsMat, mailTops, 'USPS mailbox hoods', false));
  group.add(instanced(new THREE.BoxGeometry(), galvMat, mailChutes, 'USPS mailbox chutes', false));
  group.add(instanced(new THREE.BoxGeometry(), darkVoidMat, mailInsets, 'Collection slots and pickup times', false));

  const pedPoles: THREE.Matrix4[] = [];
  const pedPlates: THREE.Matrix4[] = [];
  for (const ps of plan.pedSigns) {
    const h = STREET_REALISM.signHeight;
    const base = m4(ps.x, ps.y, ps.z, ps.yaw, ps.tiltX, ps.tiltZ);
    pedPoles.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0, h / 2, 0)));
    pedPlates.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0, h, 0.032)));
  }
  const pedMat = new THREE.MeshStandardMaterial({ map: makePedXingTexture(), alphaTest: 0.35, roughness: 0.42, metalness: 0.12, side: THREE.DoubleSide });
  group.add(instanced(new THREE.CylinderGeometry(STREET_REALISM.poleRadius, STREET_REALISM.poleRadius * 1.12, STREET_REALISM.signHeight, 8), galvMat, pedPoles, 'PED XING poles'));
  group.add(instanced(new THREE.PlaneGeometry(0.78, 0.78), pedMat, pedPlates, 'PED XING warning signs', false));

  const wellCurbs: THREE.Matrix4[] = [];
  const wellMulch: THREE.Matrix4[] = [];
  for (const tw of plan.treeWells) {
    const base = m4(tw.x, tw.y, tw.z, 0);
    wellMulch.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.025, 0)));
    wellCurbs.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.045, 0.66)));
    wellCurbs.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.045, -0.66)));
    wellCurbs.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0.66, 0.045, 0)).multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2)));
    wellCurbs.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(-0.66, 0.045, 0)).multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2)));
  }
  const mulchMat = new THREE.MeshStandardMaterial({ color: 0x3b2c20, roughness: 0.96, metalness: 0 });
  group.add(instanced(new THREE.BoxGeometry(1.42, 0.09, 0.11), concreteHoodMat, wellCurbs, 'Sidewalk tree well curbs', false));
  group.add(instanced(new THREE.BoxGeometry(1.24, 0.05, 1.24), mulchMat, wellMulch, 'Sidewalk tree well mulch', false));

  receiveBuildingSun(group);

  return {
    group,
    plan,
    update(seconds: number): void {
      timeUniform.value = seconds;
    },
  };
}
