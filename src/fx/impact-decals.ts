import * as THREE from 'three';
import { clamp } from '../../sim/math.ts';
import { UNREFLECTED_LAYER } from '../render/reflection.ts';
import type { BulletSurface } from './ballistic-profiles.ts';

export const IMPACT_DECALS = {
  maxBulletHoles: 96,
  maxScorches: 16,
  bulletLifeSeconds: 26,
  bulletFadeSeconds: 4.5,
  scorchLifeSeconds: 48,
  scorchFadeSeconds: 8,
  groundSnapMetres: 0.16,
  steepVerticalDirY: 0.72,
  surfaceOffsetMetres: 0.024,
  scorchLiftMetres: 0.032,
  bulletSizeConcrete: 0.15,
  bulletSizeMetal: 0.13,
  bulletSizeWood: 0.17,
  bulletSizeSoft: 0.21,
  intenseSizeMult: 1.45,
  defaultScorchRadius: 4.4,
  scorchMinRadius: 2.2,
  scorchMaxRadius: 7.5,
  bulletTexSize: 128,
  scorchTexSize: 256,
} as const;

export interface DecalPlacement {
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly size: number;
  readonly colourHex: number;
  readonly offset: number;
}

export interface ImpactDecalsStats {
  readonly activeBulletHoles: number;
  readonly activeScorches: number;
}

export interface ImpactDecals {
  readonly group: THREE.Group;
  readonly overlays: readonly THREE.Object3D[];
  spawnBulletHole(
    x: number,
    y: number,
    z: number,
    dirX: number,
    dirY: number,
    dirZ: number,
    surface: BulletSurface,
    heightAboveGround: number,
    intense?: boolean,
  ): void;
  spawnScorch(x: number, groundY: number, z: number, radius?: number): void;
  update(dt: number): void;
  stats(): ImpactDecalsStats;
}

export function classifyImpactDecal(
  surface: BulletSurface,
  heightAboveGround: number,
  dirX: number,
  dirY: number,
  dirZ: number,
  intense = false,
): DecalPlacement | null {
  if (surface === 'water' || surface === 'flesh' || surface === 'shield') return null;
  const len = Math.hypot(dirX, dirY, dirZ);
  const ndx = len > 1e-4 ? dirX / len : 0;
  const ndy = len > 1e-4 ? dirY / len : -1;
  const ndz = len > 1e-4 ? dirZ / len : 0;

  let nx = 0;
  let ny = 1;
  let nz = 0;
  if (heightAboveGround > IMPACT_DECALS.groundSnapMetres) {
    if (Math.abs(ndy) >= IMPACT_DECALS.steepVerticalDirY) {
      ny = ndy <= 0 ? 1 : -1;
    } else if (Math.abs(ndx) >= Math.abs(ndz)) {
      nx = ndx <= 0 ? 1 : -1;
      ny = 0;
    } else {
      nz = ndz <= 0 ? 1 : -1;
      ny = 0;
    }
  }

  const baseSize = surface === 'metal'
    ? IMPACT_DECALS.bulletSizeMetal
    : surface === 'wood'
      ? IMPACT_DECALS.bulletSizeWood
      : surface === 'sand' || surface === 'grass'
        ? IMPACT_DECALS.bulletSizeSoft
        : IMPACT_DECALS.bulletSizeConcrete;
  const colourHex = surface === 'metal'
    ? 0x2a313c
    : surface === 'wood'
      ? 0x3a2617
      : surface === 'sand'
        ? 0x5c4c36
        : surface === 'grass'
          ? 0x2f3b24
          : 0x25282e;

  return {
    nx,
    ny,
    nz,
    size: baseSize * (intense ? IMPACT_DECALS.intenseSizeMult : 1),
    colourHex,
    offset: IMPACT_DECALS.surfaceOffsetMetres,
  };
}

export function decalFadeFactor(age: number, fadeWindow: number, lifetime: number): number {
  if (!Number.isFinite(age) || age < 0 || lifetime <= 0) return 0;
  if (age >= lifetime) return 0;
  const remaining = lifetime - age;
  if (fadeWindow <= 0 || remaining >= fadeWindow) return 1;
  return clamp(remaining / fadeWindow, 0, 1);
}

function makeFallbackTex(): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  tex.needsUpdate = true;
  return tex;
}

function makeBulletHoleTexture(): THREE.Texture {
  if (typeof document === 'undefined') return makeFallbackTex();
  const s = IMPACT_DECALS.bulletTexSize;
  const canvas = document.createElement('canvas');
  canvas.width = s;
  canvas.height = s;
  const ctx = canvas.getContext('2d');
  if (!ctx) return makeFallbackTex();
  const c = s * 0.5;

  const halo = ctx.createRadialGradient(c, c, s * 0.08, c, c, s * 0.46);
  halo.addColorStop(0, 'rgba(18, 18, 22, 0.96)');
  halo.addColorStop(0.28, 'rgba(34, 36, 42, 0.88)');
  halo.addColorStop(0.54, 'rgba(165, 168, 174, 0.44)');
  halo.addColorStop(0.82, 'rgba(95, 98, 106, 0.16)');
  halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(c, c, s * 0.46, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(20, 22, 26, 0.72)';
  ctx.lineWidth = 2.2;
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + (i % 2) * 0.28;
    const r0 = s * 0.11;
    const r1 = s * (0.28 + (i % 3) * 0.055);
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * r0, c + Math.sin(a) * r0);
    ctx.lineTo(c + Math.cos(a + 0.08) * r1, c + Math.sin(a + 0.08) * r1);
    ctx.stroke();
  }

  const core = ctx.createRadialGradient(c, c, 0, c, c, s * 0.17);
  core.addColorStop(0, 'rgba(4, 5, 8, 1)');
  core.addColorStop(0.75, 'rgba(14, 15, 19, 0.94)');
  core.addColorStop(1, 'rgba(14, 15, 19, 0)');
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(c, c, s * 0.17, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeScorchTexture(): THREE.Texture {
  if (typeof document === 'undefined') return makeFallbackTex();
  const s = IMPACT_DECALS.scorchTexSize;
  const canvas = document.createElement('canvas');
  canvas.width = s;
  canvas.height = s;
  const ctx = canvas.getContext('2d');
  if (!ctx) return makeFallbackTex();
  const c = s * 0.5;

  const soot = ctx.createRadialGradient(c, c, s * 0.06, c, c, s * 0.48);
  soot.addColorStop(0, 'rgba(8, 8, 10, 0.94)');
  soot.addColorStop(0.32, 'rgba(16, 15, 14, 0.84)');
  soot.addColorStop(0.62, 'rgba(28, 25, 22, 0.46)');
  soot.addColorStop(0.86, 'rgba(34, 30, 26, 0.14)');
  soot.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = soot;
  ctx.beginPath();
  ctx.arc(c, c, s * 0.48, 0, Math.PI * 2);
  ctx.fill();

  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2 + (i % 3) * 0.11;
    const len = s * (0.28 + (i % 4) * 0.045);
    ctx.strokeStyle = 'rgba(12, 11, 10, 0.32)';
    ctx.lineWidth = 4 + (i % 3) * 2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * s * 0.08, c + Math.sin(a) * s * 0.08);
    ctx.lineTo(c + Math.cos(a) * len, c + Math.sin(a) * len);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

interface BulletSlot {
  active: boolean;
  age: number;
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  size: number;
  colourHex: number;
}

interface ScorchSlot {
  active: boolean;
  age: number;
  x: number;
  y: number;
  z: number;
  spin: number;
  radius: number;
}

const PLANE_NORMAL = new THREE.Vector3(0, 0, 1);
const UP_AXIS = new THREE.Vector3(0, 1, 0);
const TMP_NORMAL = new THREE.Vector3();
const TMP_POS = new THREE.Vector3();
const TMP_SCALE = new THREE.Vector3();
const TMP_QUAT = new THREE.Quaternion();
const TMP_SPIN = new THREE.Quaternion();
const TMP_MAT = new THREE.Matrix4();
const TMP_COLOR = new THREE.Color();
const SCORCH_COLOR = new THREE.Color(0xffffff);

export function createImpactDecals(): ImpactDecals {
  const group = new THREE.Group();

  const bulletGeo = new THREE.PlaneGeometry(1, 1);
  const bulletMat = new THREE.MeshBasicMaterial({
    map: makeBulletHoleTexture(),
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const bulletMesh = new THREE.InstancedMesh(bulletGeo, bulletMat, IMPACT_DECALS.maxBulletHoles);
  bulletMesh.count = 0;
  bulletMesh.frustumCulled = false;
  bulletMesh.layers.set(UNREFLECTED_LAYER);
  for (let i = 0; i < IMPACT_DECALS.maxBulletHoles; i++) bulletMesh.setColorAt(i, TMP_COLOR.setHex(0xffffff));
  if (bulletMesh.instanceColor) bulletMesh.instanceColor.needsUpdate = true;
  group.add(bulletMesh);

  const scorchGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const scorchMat = new THREE.MeshBasicMaterial({
    map: makeScorchTexture(),
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const scorchMesh = new THREE.InstancedMesh(scorchGeo, scorchMat, IMPACT_DECALS.maxScorches);
  scorchMesh.count = 0;
  scorchMesh.frustumCulled = false;
  scorchMesh.layers.set(UNREFLECTED_LAYER);
  for (let i = 0; i < IMPACT_DECALS.maxScorches; i++) scorchMesh.setColorAt(i, SCORCH_COLOR);
  if (scorchMesh.instanceColor) scorchMesh.instanceColor.needsUpdate = true;
  group.add(scorchMesh);

  const bullets: BulletSlot[] = Array.from({ length: IMPACT_DECALS.maxBulletHoles }, () => ({
    active: false, age: 0, x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1, size: 0.15, colourHex: 0x25282e,
  }));
  const scorches: ScorchSlot[] = Array.from({ length: IMPACT_DECALS.maxScorches }, () => ({
    active: false, age: 0, x: 0, y: 0, z: 0, spin: 0, radius: IMPACT_DECALS.defaultScorchRadius,
  }));
  let nextBullet = 0;
  let nextScorch = 0;
  let dirtyBullets = false;
  let dirtyScorches = false;
  let spinSeed = 0;

  const syncMeshes = (): void => {
    if (dirtyBullets) {
      let live = 0;
      for (const slot of bullets) {
        if (!slot.active) continue;
        const fade = decalFadeFactor(slot.age, IMPACT_DECALS.bulletFadeSeconds, IMPACT_DECALS.bulletLifeSeconds);
        if (fade <= 0) {
          slot.active = false;
          continue;
        }
        TMP_POS.set(slot.x, slot.y, slot.z);
        TMP_QUAT.set(slot.qx, slot.qy, slot.qz, slot.qw);
        TMP_SCALE.setScalar(slot.size * (0.4 + 0.6 * fade));
        TMP_MAT.compose(TMP_POS, TMP_QUAT, TMP_SCALE);
        bulletMesh.setMatrixAt(live, TMP_MAT);
        bulletMesh.setColorAt(live, TMP_COLOR.setHex(slot.colourHex));
        live++;
      }
      bulletMesh.count = live;
      bulletMesh.instanceMatrix.needsUpdate = true;
      if (bulletMesh.instanceColor) bulletMesh.instanceColor.needsUpdate = true;
      dirtyBullets = false;
    }

    if (dirtyScorches) {
      let live = 0;
      for (const slot of scorches) {
        if (!slot.active) continue;
        const fade = decalFadeFactor(slot.age, IMPACT_DECALS.scorchFadeSeconds, IMPACT_DECALS.scorchLifeSeconds);
        if (fade <= 0) {
          slot.active = false;
          continue;
        }
        TMP_POS.set(slot.x, slot.y, slot.z);
        TMP_QUAT.setFromAxisAngle(UP_AXIS, slot.spin);
        TMP_SCALE.setScalar(slot.radius * 2 * (0.55 + 0.45 * fade));
        TMP_MAT.compose(TMP_POS, TMP_QUAT, TMP_SCALE);
        scorchMesh.setMatrixAt(live, TMP_MAT);
        scorchMesh.setColorAt(live, SCORCH_COLOR);
        live++;
      }
      scorchMesh.count = live;
      scorchMesh.instanceMatrix.needsUpdate = true;
      if (scorchMesh.instanceColor) scorchMesh.instanceColor.needsUpdate = true;
      dirtyScorches = false;
    }
  };

  return {
    group,
    overlays: [bulletMesh, scorchMesh],
    spawnBulletHole(x, y, z, dirX, dirY, dirZ, surface, heightAboveGround, intense = false) {
      const placement = classifyImpactDecal(surface, heightAboveGround, dirX, dirY, dirZ, intense);
      if (!placement) return;
      const slot = bullets[nextBullet];
      nextBullet = (nextBullet + 1) % bullets.length;
      if (!slot) return;
      TMP_NORMAL.set(placement.nx, placement.ny, placement.nz);
      if (TMP_NORMAL.z < -0.999) TMP_QUAT.set(0, 1, 0, 0);
      else TMP_QUAT.setFromUnitVectors(PLANE_NORMAL, TMP_NORMAL);
      spinSeed += 2.399963;
      TMP_SPIN.setFromAxisAngle(PLANE_NORMAL, spinSeed % (Math.PI * 2));
      TMP_QUAT.multiply(TMP_SPIN);
      slot.active = true;
      slot.age = 0;
      slot.x = x + placement.nx * placement.offset;
      slot.y = y + placement.ny * placement.offset;
      slot.z = z + placement.nz * placement.offset;
      slot.qx = TMP_QUAT.x;
      slot.qy = TMP_QUAT.y;
      slot.qz = TMP_QUAT.z;
      slot.qw = TMP_QUAT.w;
      slot.size = placement.size;
      slot.colourHex = placement.colourHex;
      dirtyBullets = true;
      syncMeshes();
    },
    spawnScorch(x, groundY, z, radius = IMPACT_DECALS.defaultScorchRadius) {
      const slot = scorches[nextScorch];
      nextScorch = (nextScorch + 1) % scorches.length;
      if (!slot) return;
      spinSeed += 1.618034;
      slot.active = true;
      slot.age = 0;
      slot.x = x;
      slot.y = groundY + IMPACT_DECALS.scorchLiftMetres;
      slot.z = z;
      slot.spin = spinSeed % (Math.PI * 2);
      slot.radius = clamp(radius, IMPACT_DECALS.scorchMinRadius, IMPACT_DECALS.scorchMaxRadius);
      dirtyScorches = true;
      syncMeshes();
    },
    update(dt) {
      const safeDt = Math.max(0, dt);
      for (const slot of bullets) {
        if (!slot.active) continue;
        slot.age += safeDt;
        if (slot.age >= IMPACT_DECALS.bulletLifeSeconds - IMPACT_DECALS.bulletFadeSeconds) dirtyBullets = true;
      }
      for (const slot of scorches) {
        if (!slot.active) continue;
        slot.age += safeDt;
        if (slot.age >= IMPACT_DECALS.scorchLifeSeconds - IMPACT_DECALS.scorchFadeSeconds) dirtyScorches = true;
      }
      syncMeshes();
    },
    stats() {
      let activeBulletHoles = 0;
      for (const s of bullets) if (s.active) activeBulletHoles++;
      let activeScorches = 0;
      for (const s of scorches) if (s.active) activeScorches++;
      return { activeBulletHoles, activeScorches };
    },
  };
}
