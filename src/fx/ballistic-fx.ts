import * as THREE from 'three';
import { clamp } from '../../sim/math.ts';
import type { WeaponId } from '../../sim/weapons.ts';
import { UNREFLECTED_LAYER } from '../render/reflection.ts';
import { radialGlowTexture, smokeTexture } from '../world/textures.ts';
import {
  BALLISTIC_FX,
  classifyBulletImpact,
  EXPLOSION_BURST,
  IMPACT_PROFILES,
  MUZZLE_FLASH_SCALE,
  MUZZLE_LIGHT_PEAK,
  SHELL_SCALE,
  tracerSegment,
  tracerStyle,
  waterSurfaceHit,
  type BulletImpactQuery,
  type BulletSurface,
  type TracerSegment,
  type TracerStyle,
} from './ballistic-profiles.ts';
import { PARTICLE, Particles } from './particles.ts';
import { VAPOUR, VAPOUR_TILE } from './vehicle-vapour.ts';

export {
  BALLISTIC_FX,
  classifyBulletImpact,
  MUZZLE_FLASH_SCALE,
  MUZZLE_LIGHT_PEAK,
  tracerSegment,
  tracerStyle,
  waterSurfaceHit,
  type BulletImpactQuery,
  type BulletSurface,
  type TracerSegment,
  type TracerStyle,
};

function makeCrossedTracerGeometry(): THREE.BufferGeometry {
  const positions = new Float32Array([
    -0.5, 0, 0,  0.5, 0, 0,  0.5, 0, 1,
    -0.5, 0, 0,  0.5, 0, 1, -0.5, 0, 1,
    0, -0.5, 0,  0,  0.5, 0,  0,  0.5, 1,
    0, -0.5, 0,  0,  0.5, 1,  0, -0.5, 1,
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  return geo;
}

function makeFallbackTexture(): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  tex.needsUpdate = true;
  return tex;
}

interface PooledTracer {
  active: boolean;
  age: number;
  duration: number;
  ox: number;
  oy: number;
  oz: number;
  dx: number;
  dy: number;
  dz: number;
  length: number;
  width: number;
  trailLength: number;
  baseOpacity: number;
  color: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
}

interface ShellCasing {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  avx: number;
  avy: number;
  avz: number;
  groundY: number;
  age: number;
  scale: number;
  shotgun: boolean;
  onBounce: ((x: number, z: number) => void) | null;
}

interface WaterRipple {
  active: boolean;
  age: number;
  x: number;
  y: number;
  z: number;
}

export interface BallisticFxStats {
  readonly activeTracers: number;
  readonly activeShells: number;
  readonly activeRipples: number;
  readonly muzzleLightIntensity: number;
}

export interface BallisticFx {
  readonly group: THREE.Group;
  readonly overlays: readonly THREE.Object3D[];
  spawnTracer(ox: number, oy: number, oz: number, tx: number, ty: number, tz: number, headshot: boolean, weapon?: WeaponId): void;
  flashMuzzleLight(x: number, y: number, z: number, weapon?: WeaponId): void;
  spawnShellCasing(x: number, y: number, z: number, dirX: number, dirZ: number, groundY: number, weapon?: WeaponId, onBounce?: (x: number, z: number) => void): void;
  spawnSurfaceImpact(x: number, y: number, z: number, dirX: number, dirY: number, dirZ: number, surface: BulletSurface, intense?: boolean, floorY?: number): void;
  spawnSparks(x: number, y: number, z: number, count: number, colorHex: number): void;
  spawnExplosionBurst(x: number, y: number, z: number): void;
  update(dt: number): void;
  stats(): BallisticFxStats;
}

const FORWARD_Z = new THREE.Vector3(0, 0, 1);
const TEMP_DIR = new THREE.Vector3();
const TEMP_QUAT = new THREE.Quaternion();
const IDENTITY_QUAT = new THREE.Quaternion();
const TEMP_EULER = new THREE.Euler();
const TEMP_POS = new THREE.Vector3();
const TEMP_SCALE = new THREE.Vector3();
const TEMP_MAT = new THREE.Matrix4();
const TEMP_COLOR = new THREE.Color();
const BRASS_COLOR = new THREE.Color(BALLISTIC_FX.shellBrassColor);
const SHOTGUN_COLOR = new THREE.Color(BALLISTIC_FX.shellShotgunColor);
const RIPPLE_BASE_COLOR = new THREE.Color(0xe6f7ff);
const MUZZLE_BLOOM_COLOUR: readonly [number, number, number] = [1.0, 0.84, 0.48];

export function createBallisticFx(): BallisticFx {
  const group = new THREE.Group();
  const hasDom = typeof document !== 'undefined';
  const glowTex = hasDom ? radialGlowTexture() : makeFallbackTexture();
  const vapourTex = hasDom ? smokeTexture() : makeFallbackTexture();

  const dust = new Particles({
    capacity: BALLISTIC_FX.dustCapacity,
    map: vapourTex,
    atlasColumns: VAPOUR.tileColumns,
    additive: false,
    gravity: BALLISTIC_FX.dustGravity,
    drag: BALLISTIC_FX.dustDrag,
  });
  const sparks = new Particles({
    capacity: BALLISTIC_FX.sparkCapacity,
    map: glowTex,
    additive: true,
    gravity: BALLISTIC_FX.sparkGravity,
    drag: BALLISTIC_FX.sparkDrag,
  });
  dust.object.layers.set(UNREFLECTED_LAYER);
  sparks.object.layers.set(UNREFLECTED_LAYER);
  group.add(dust.object, sparks.object);

  let muzzleGlowTimer = 0;
  let muzzleGlowPeak = 0;
  let muzzleGlowNow = 0;

  const tracerGeo = makeCrossedTracerGeometry();
  const tracerMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 1,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
  });
  const tracerMesh = new THREE.InstancedMesh(tracerGeo, tracerMat, BALLISTIC_FX.maxTracers);
  tracerMesh.count = 0;
  tracerMesh.frustumCulled = false;
  tracerMesh.layers.set(UNREFLECTED_LAYER);
  for (let i = 0; i < BALLISTIC_FX.maxTracers; i++) tracerMesh.setColorAt(i, TEMP_COLOR.setHex(0xfef08a));
  if (tracerMesh.instanceColor) tracerMesh.instanceColor.needsUpdate = true;
  group.add(tracerMesh);

  const tracers: PooledTracer[] = Array.from({ length: BALLISTIC_FX.maxTracers }, () => ({
    active: false, age: 0, duration: 0.1,
    ox: 0, oy: 0, oz: 0, dx: 0, dy: 0, dz: 1,
    length: 1, width: 0.035, trailLength: 6, baseOpacity: 0.9, color: 0xfef08a,
    qx: 0, qy: 0, qz: 0, qw: 1,
  }));
  let nextTracer = 0;
  let tracersDirty = false;

  const shellGeo = new THREE.CylinderGeometry(
    BALLISTIC_FX.shellRadius,
    BALLISTIC_FX.shellRadius,
    BALLISTIC_FX.shellLength,
    BALLISTIC_FX.shellSegments,
  );
  const shellMat = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.82, roughness: 0.28 });
  const shellMesh = new THREE.InstancedMesh(shellGeo, shellMat, BALLISTIC_FX.maxShells);
  shellMesh.count = 0;
  shellMesh.frustumCulled = false;
  shellMesh.layers.set(UNREFLECTED_LAYER);
  for (let i = 0; i < BALLISTIC_FX.maxShells; i++) shellMesh.setColorAt(i, BRASS_COLOR);
  if (shellMesh.instanceColor) shellMesh.instanceColor.needsUpdate = true;
  group.add(shellMesh);

  const shells: ShellCasing[] = Array.from({ length: BALLISTIC_FX.maxShells }, () => ({
    active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
    rx: 0, ry: 0, rz: 0, avx: 0, avy: 0, avz: 0, groundY: 0, age: 0, scale: 1, shotgun: false, onBounce: null,
  }));
  let nextShell = 0;

  const rippleGeo = new THREE.RingGeometry(
    BALLISTIC_FX.rippleInner,
    BALLISTIC_FX.rippleOuter,
    BALLISTIC_FX.rippleSegments,
  ).rotateX(-Math.PI / 2);
  const rippleMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: BALLISTIC_FX.rippleOpacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
  });
  const rippleMesh = new THREE.InstancedMesh(rippleGeo, rippleMat, BALLISTIC_FX.maxRipples);
  rippleMesh.count = 0;
  rippleMesh.frustumCulled = false;
  rippleMesh.layers.set(UNREFLECTED_LAYER);
  for (let i = 0; i < BALLISTIC_FX.maxRipples; i++) rippleMesh.setColorAt(i, RIPPLE_BASE_COLOR);
  if (rippleMesh.instanceColor) rippleMesh.instanceColor.needsUpdate = true;
  group.add(rippleMesh);

  const ripples: WaterRipple[] = Array.from({ length: BALLISTIC_FX.maxRipples }, () => ({
    active: false, age: 0, x: 0, y: 0, z: 0,
  }));
  let nextRipple = 0;
  let ripplesDirty = false;

  const overlays: THREE.Object3D[] = [dust.object, sparks.object, tracerMesh, rippleMesh];

  const syncTracers = (): void => {
    let live = 0;
    for (const slot of tracers) {
      if (!slot.active) continue;
      const seg = tracerSegment(slot.age, slot.duration, slot.length, slot.trailLength, slot.baseOpacity);
      const segLen = Math.max(BALLISTIC_FX.tracerMinSegLength, seg.head - seg.tail);
      TEMP_POS.set(slot.ox + slot.dx * seg.tail, slot.oy + slot.dy * seg.tail, slot.oz + slot.dz * seg.tail);
      TEMP_QUAT.set(slot.qx, slot.qy, slot.qz, slot.qw);
      TEMP_SCALE.set(slot.width, slot.width, segLen);
      TEMP_MAT.compose(TEMP_POS, TEMP_QUAT, TEMP_SCALE);
      tracerMesh.setMatrixAt(live, TEMP_MAT);
      TEMP_COLOR.setHex(slot.color).multiplyScalar(seg.opacity);
      tracerMesh.setColorAt(live, TEMP_COLOR);
      live++;
    }
    if (live > 0 || tracerMesh.count > 0 || tracersDirty) {
      tracerMesh.count = live;
      tracerMesh.instanceMatrix.needsUpdate = true;
      if (tracerMesh.instanceColor) tracerMesh.instanceColor.needsUpdate = true;
      tracersDirty = false;
    }
  };

  const spawnRipple = (x: number, y: number, z: number): void => {
    const slot = ripples[nextRipple];
    nextRipple = (nextRipple + 1) % ripples.length;
    if (!slot) return;
    slot.active = true;
    slot.age = 0;
    slot.x = x;
    slot.y = y + BALLISTIC_FX.rippleLift;
    slot.z = z;
    ripplesDirty = true;
  };

  return {
    group,
    overlays,
    spawnTracer(ox, oy, oz, tx, ty, tz, headshot, weapon = 'ar') {
      const dx = tx - ox;
      const dy = ty - oy;
      const dz = tz - oz;
      const length = Math.hypot(dx, dy, dz);
      if (length < 0.05) return;
      const style = tracerStyle(weapon, headshot);
      const slot = tracers[nextTracer];
      nextTracer = (nextTracer + 1) % tracers.length;
      if (!slot) return;
      slot.active = true;
      slot.age = 0;
      slot.duration = clamp(length / style.speed, style.minDuration, style.maxDuration);
      slot.ox = ox;
      slot.oy = oy;
      slot.oz = oz;
      slot.dx = dx / length;
      slot.dy = dy / length;
      slot.dz = dz / length;
      slot.length = length;
      slot.width = style.width;
      slot.trailLength = style.trailLength;
      slot.baseOpacity = style.opacity;
      slot.color = style.color;
      TEMP_DIR.set(slot.dx, slot.dy, slot.dz);
      if (TEMP_DIR.z < -0.9999) TEMP_QUAT.set(0, 1, 0, 0);
      else TEMP_QUAT.setFromUnitVectors(FORWARD_Z, TEMP_DIR);
      slot.qx = TEMP_QUAT.x;
      slot.qy = TEMP_QUAT.y;
      slot.qz = TEMP_QUAT.z;
      slot.qw = TEMP_QUAT.w;
      tracersDirty = true;
      syncTracers();
    },
    flashMuzzleLight(x, y, z, weapon = 'ar') {
      muzzleGlowPeak = MUZZLE_LIGHT_PEAK[weapon];
      muzzleGlowTimer = BALLISTIC_FX.muzzleLightDuration;
      muzzleGlowNow = muzzleGlowPeak;
      const scale = MUZZLE_FLASH_SCALE[weapon];
      sparks.spawn({
        x, y, z, vx: 0, vy: BALLISTIC_FX.muzzleBloomRise, vz: 0,
        life: BALLISTIC_FX.muzzleLightDuration,
        startSize: BALLISTIC_FX.muzzleBloomStartSize * scale,
        endSize: BALLISTIC_FX.muzzleBloomEndSize * scale,
        colour: MUZZLE_BLOOM_COLOUR,
        alpha: BALLISTIC_FX.muzzleBloomAlpha,
      });
    },
    spawnShellCasing(x, y, z, dirX, dirZ, groundY, weapon = 'ar', onBounce) {
      const len = Math.hypot(dirX, dirZ) || 1;
      const fx = dirX / len;
      const fz = dirZ / len;
      const rx = -fz;
      const rz = fx;
      const slot = shells[nextShell];
      nextShell = (nextShell + 1) % shells.length;
      if (!slot) return;
      const rightSpeed = BALLISTIC_FX.shellRightSpeedMin + Math.random() * BALLISTIC_FX.shellRightSpeedSpan;
      const fwdJitter = (Math.random() - 0.6) * BALLISTIC_FX.shellForwardJitter;
      slot.active = true;
      slot.x = x + rx * BALLISTIC_FX.shellEjectRightOffset - fx * BALLISTIC_FX.shellEjectBackOffset;
      slot.y = y + BALLISTIC_FX.shellEjectUpOffset;
      slot.z = z + rz * BALLISTIC_FX.shellEjectRightOffset - fz * BALLISTIC_FX.shellEjectBackOffset;
      slot.vx = rx * rightSpeed + fx * fwdJitter;
      slot.vy = BALLISTIC_FX.shellUpSpeedMin + Math.random() * BALLISTIC_FX.shellUpSpeedSpan;
      slot.vz = rz * rightSpeed + fz * fwdJitter;
      slot.rx = Math.random() * Math.PI;
      slot.ry = Math.random() * Math.PI;
      slot.rz = Math.random() * Math.PI;
      slot.avx = (Math.random() - 0.5) * 2 * BALLISTIC_FX.shellSpinRate;
      slot.avy = (Math.random() - 0.5) * 2 * BALLISTIC_FX.shellSpinRate;
      slot.avz = (Math.random() - 0.5) * 2 * BALLISTIC_FX.shellSpinRate;
      slot.groundY = groundY;
      slot.age = 0;
      slot.shotgun = weapon === 'shotgun';
      slot.scale = SHELL_SCALE[weapon];
      slot.onBounce = onBounce ?? null;
    },
    spawnSurfaceImpact(x, y, z, dirX, dirY, dirZ, surface, intense = false, floorY) {
      const profile = IMPACT_PROFILES[surface];
      const bounceY = floorY !== undefined ? floorY : surface === 'water' ? y : PARTICLE.floorY;
      const len = Math.hypot(dirX, dirY, dirZ);
      const bx = len > 0.001 ? -dirX / len : 0;
      const by = len > 0.001 ? -dirY / len : 1;
      const bz = len > 0.001 ? -dirZ / len : 0;
      const mult = intense ? BALLISTIC_FX.impactIntenseCountMult : 1;
      const dustCount = Math.round(profile.dustCount * mult);
      const sparkCount = Math.round(profile.sparkCount * mult);
      for (let i = 0; i < dustCount; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spread = 0.4 + Math.random() * 0.9;
        const spd = profile.dustSpeed * (0.55 + Math.random() * 0.75);
        dust.spawn({
          x: x + bx * BALLISTIC_FX.impactDustBackOffset, y: y + BALLISTIC_FX.impactDustUpOffset, z: z + bz * BALLISTIC_FX.impactDustBackOffset,
          vx: bx * spd * 0.65 + Math.cos(ang) * spread * spd * 0.5,
          vy: Math.max(0.2, by * spd * 0.35 + profile.dustLift * (0.45 + Math.random() * 0.7)),
          vz: bz * spd * 0.65 + Math.sin(ang) * spread * spd * 0.5,
          life: profile.dustLife * (0.75 + Math.random() * 0.5),
          startSize: profile.dustStartSize * (intense ? BALLISTIC_FX.impactIntenseDustStartMult : 1),
          endSize: profile.dustEndSize * (intense ? BALLISTIC_FX.impactIntenseDustEndMult : 1),
          colour: profile.dustColour, alpha: profile.dustAlpha, tile: profile.dustTile, floorY: bounceY,
        });
      }
      for (let i = 0; i < sparkCount; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spread = 0.35 + Math.random() * 0.85;
        const spd = profile.sparkSpeed * (0.5 + Math.random() * 0.8);
        sparks.spawn({
          x: x + bx * BALLISTIC_FX.impactSparkBackOffset, y: y + BALLISTIC_FX.impactSparkUpOffset, z: z + bz * BALLISTIC_FX.impactSparkBackOffset,
          vx: bx * spd * 0.72 + Math.cos(ang) * spread * spd * 0.55,
          vy: by * spd * 0.3 + profile.sparkLift * (0.35 + Math.random() * 0.95),
          vz: bz * spd * 0.72 + Math.sin(ang) * spread * spd * 0.55,
          life: profile.sparkLife * (0.65 + Math.random() * 0.65),
          startSize: profile.sparkStartSize * (intense ? BALLISTIC_FX.impactIntenseSparkStartMult : 1),
          endSize: profile.sparkEndSize,
          colour: i % 2 === 0 ? profile.sparkColour : profile.sparkAltColour, alpha: 1, floorY: bounceY,
        });
      }
      if (profile.ripple) spawnRipple(x, y, z);
    },
    spawnSparks(x, y, z, count, colorHex) {
      TEMP_COLOR.setHex(colorHex);
      const colour: readonly [number, number, number] = [TEMP_COLOR.r, TEMP_COLOR.g, TEMP_COLOR.b];
      for (let i = 0; i < count; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = BALLISTIC_FX.sparkMinSpeed + Math.random() * BALLISTIC_FX.sparkSpeedSpan;
        sparks.spawn({
          x, y, z, vx: Math.cos(ang) * spd, vy: BALLISTIC_FX.sparkMinLift + Math.random() * BALLISTIC_FX.sparkLiftSpan, vz: Math.sin(ang) * spd,
          life: BALLISTIC_FX.sparkMinLife + Math.random() * BALLISTIC_FX.sparkLifeSpan,
          startSize: BALLISTIC_FX.sparkStartSize, endSize: BALLISTIC_FX.sparkEndSize, colour, alpha: BALLISTIC_FX.sparkAlpha,
        });
      }
    },
    spawnExplosionBurst(x, y, z) {
      for (let i = 0; i < EXPLOSION_BURST.dustCount; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = EXPLOSION_BURST.dustMinSpeed + Math.random() * EXPLOSION_BURST.dustSpeedSpan;
        dust.spawn({
          x, y: y + EXPLOSION_BURST.dustLiftOffset, z,
          vx: Math.cos(ang) * spd, vy: EXPLOSION_BURST.dustMinRise + Math.random() * EXPLOSION_BURST.dustRiseSpan, vz: Math.sin(ang) * spd,
          life: EXPLOSION_BURST.dustMinLife + Math.random() * EXPLOSION_BURST.dustLifeSpan,
          startSize: EXPLOSION_BURST.dustStartSize, endSize: EXPLOSION_BURST.dustEndSize,
          colour: EXPLOSION_BURST.dustColour, alpha: EXPLOSION_BURST.dustAlpha, tile: VAPOUR_TILE.exhaust,
        });
      }
      for (let i = 0; i < EXPLOSION_BURST.sparkCount; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = EXPLOSION_BURST.sparkMinSpeed + Math.random() * EXPLOSION_BURST.sparkSpeedSpan;
        sparks.spawn({
          x, y: y + EXPLOSION_BURST.sparkLiftOffset, z,
          vx: Math.cos(ang) * spd, vy: EXPLOSION_BURST.sparkMinRise + Math.random() * EXPLOSION_BURST.sparkRiseSpan, vz: Math.sin(ang) * spd,
          life: EXPLOSION_BURST.sparkMinLife + Math.random() * EXPLOSION_BURST.sparkLifeSpan,
          startSize: EXPLOSION_BURST.sparkStartSize, endSize: EXPLOSION_BURST.sparkEndSize,
          colour: i % 2 === 0 ? EXPLOSION_BURST.sparkColourA : EXPLOSION_BURST.sparkColourB, alpha: 1,
        });
      }
    },
    update(dt) {
      if (muzzleGlowTimer > 0) {
        muzzleGlowTimer = Math.max(0, muzzleGlowTimer - dt);
        const share = muzzleGlowTimer / BALLISTIC_FX.muzzleLightDuration;
        muzzleGlowNow = muzzleGlowPeak * share * share;
      } else {
        muzzleGlowNow = 0;
      }

      for (const slot of tracers) {
        if (!slot.active) continue;
        slot.age += dt;
        if (slot.age >= slot.duration) slot.active = false;
      }
      syncTracers();

      let liveShells = 0;
      for (const s of shells) {
        if (!s.active) continue;
        s.age += dt;
        if (s.age >= BALLISTIC_FX.shellLife) {
          s.active = false;
          s.onBounce = null;
          continue;
        }
        s.vy -= BALLISTIC_FX.shellGravity * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.z += s.vz * dt;
        const floor = s.groundY + BALLISTIC_FX.shellFloorOffset;
        if (s.y <= floor) {
          s.y = floor;
          if (s.onBounce) {
            const cb = s.onBounce;
            s.onBounce = null;
            cb(s.x, s.z);
          }
          if (s.vy < -BALLISTIC_FX.shellBounceMinSpeed) {
            s.vy = -s.vy * BALLISTIC_FX.shellBounce;
            s.vx *= BALLISTIC_FX.shellFriction;
            s.vz *= BALLISTIC_FX.shellFriction;
            s.avx *= BALLISTIC_FX.shellFriction;
            s.avy *= BALLISTIC_FX.shellFriction;
            s.avz *= BALLISTIC_FX.shellFriction;
          } else {
            s.vy = 0;
            s.vx *= BALLISTIC_FX.shellSettleLinearDamp;
            s.vz *= BALLISTIC_FX.shellSettleLinearDamp;
            s.avx *= BALLISTIC_FX.shellSettleSpinDamp;
            s.avy *= BALLISTIC_FX.shellSettleSpinDamp;
            s.avz *= BALLISTIC_FX.shellSettleSpinDamp;
          }
        }
        s.rx += s.avx * dt;
        s.ry += s.avy * dt;
        s.rz += s.avz * dt;
        const fadeOut = clamp((BALLISTIC_FX.shellLife - s.age) / BALLISTIC_FX.shellFadeOutSeconds, 0, 1);
        TEMP_POS.set(s.x, s.y, s.z);
        TEMP_EULER.set(s.rx, s.ry, s.rz);
        TEMP_QUAT.setFromEuler(TEMP_EULER);
        TEMP_SCALE.setScalar(s.scale * fadeOut);
        TEMP_MAT.compose(TEMP_POS, TEMP_QUAT, TEMP_SCALE);
        shellMesh.setMatrixAt(liveShells, TEMP_MAT);
        shellMesh.setColorAt(liveShells, s.shotgun ? SHOTGUN_COLOR : BRASS_COLOR);
        liveShells++;
      }
      if (liveShells > 0 || shellMesh.count > 0) {
        shellMesh.count = liveShells;
        shellMesh.instanceMatrix.needsUpdate = true;
        if (shellMesh.instanceColor) shellMesh.instanceColor.needsUpdate = true;
      }

      let liveRipples = 0;
      for (const r of ripples) {
        if (!r.active) continue;
        r.age += dt;
        if (r.age >= BALLISTIC_FX.rippleDuration) {
          r.active = false;
          continue;
        }
        const t = r.age / BALLISTIC_FX.rippleDuration;
        const eased = 1 - (1 - t) * (1 - t);
        const scale = BALLISTIC_FX.rippleStartScale + (BALLISTIC_FX.rippleEndScale - BALLISTIC_FX.rippleStartScale) * eased;
        TEMP_POS.set(r.x, r.y, r.z);
        TEMP_SCALE.setScalar(scale);
        TEMP_MAT.compose(TEMP_POS, IDENTITY_QUAT, TEMP_SCALE);
        rippleMesh.setMatrixAt(liveRipples, TEMP_MAT);
        TEMP_COLOR.copy(RIPPLE_BASE_COLOR).multiplyScalar(1 - t);
        rippleMesh.setColorAt(liveRipples, TEMP_COLOR);
        liveRipples++;
      }
      if (liveRipples > 0 || rippleMesh.count > 0 || ripplesDirty) {
        rippleMesh.count = liveRipples;
        rippleMesh.instanceMatrix.needsUpdate = true;
        if (rippleMesh.instanceColor) rippleMesh.instanceColor.needsUpdate = true;
        ripplesDirty = false;
      }

      dust.update(dt);
      sparks.update(dt);
    },
    stats() {
      let activeTracers = 0;
      for (const t of tracers) if (t.active) activeTracers++;
      let activeShells = 0;
      for (const s of shells) if (s.active) activeShells++;
      let activeRipples = 0;
      for (const r of ripples) if (r.active) activeRipples++;
      return { activeTracers, activeShells, activeRipples, muzzleLightIntensity: muzzleGlowNow };
    },
  };
}
