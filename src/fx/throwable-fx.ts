import * as THREE from 'three';
import { clamp } from '../../sim/math.ts';
import {
  THROWABLE_SIM,
  type ActiveThrowable,
  type SmokeCloud,
  type ThrowableArcSample,
  type ThrowableKind,
} from '../../sim/throwables.ts';
import { UNREFLECTED_LAYER } from '../render/reflection.ts';
import { radialGlowTexture, smokeTexture } from '../world/textures.ts';
import { Particles } from './particles.ts';
import { VAPOUR, VAPOUR_TILE } from './vehicle-vapour.ts';

export const THROWABLE_COLORS: Readonly<Record<ThrowableKind, number>> = {
  frag: 0xff6b4a,
  smoke: 0xdbe4f0,
  emp: 0x38bdf8,
} as const;

export const THROWABLE_FX = {
  arcMaxVertices: THROWABLE_SIM.arcSteps + 1,
  arcOpacity: 0.86,
  ringInnerRadius: 0.34,
  ringOuterRadius: 0.48,
  ringSegments: 28,
  ringLift: 0.04,
  ringOpacity: 0.84,
  ringAirOpacityShare: 0.45,
  ringPulseHz: 3.4,
  ringPulseMin: 0.88,
  ringPulseSpan: 0.24,
  canisterRadius: 0.11,
  canisterHeight: 0.26,
  canisterSegments: 10,
  canisterMetalness: 0.45,
  canisterRoughness: 0.36,
  canisterYawSeedStep: 1.17,
  canisterYawSpinShare: 0.55,
  canisterRollSpinShare: 0.35,
  urgentFuseSeconds: 0.7,
  urgentFlashHz: 11,
  urgentFlashColor: 0xffffff,
  urgentFlashStrength: 0.82,
  smokeCapacity: 320,
  smokeGravity: -0.25,
  smokeDrag: 1.45,
  smokeRatePerCloud: 22,
  smokeBurstRate: 64,
  smokeBurstWindow: 0.45,
  smokeFadeOutSeconds: 1.5,
  smokeMinAlphaShare: 0.25,
  smokeLifeMin: 1.6,
  smokeLifeSpan: 1.1,
  smokeStartSizeMin: 2.2,
  smokeStartSizeSpan: 0.9,
  smokeEndSizeMin: 4.5,
  smokeEndSizeSpan: 1.4,
  smokeAlpha: 0.56,
  smokeRadiusShare: 0.74,
  smokeHeightShare: 0.42,
  smokeDriftSpeed: 0.85,
  smokeRiseMin: 0.35,
  smokeRiseSpan: 0.55,
  smokeColourA: [0.84, 0.87, 0.91] as const,
  smokeColourB: [0.74, 0.78, 0.83] as const,
  maxEmpPulses: 8,
  empPulseDuration: 0.65,
  empRingInner: 0.76,
  empRingOuter: 1.0,
  empRingSegments: 36,
  empRingLift: 0.14,
  empRingOpacity: 0.92,
  empColor: 0x38bdf8,
  empCoreColor: 0xbaf2ff,
  empStartScale: 0.12,
  empMinRadius: 1.0,
  empSparkCapacity: 96,
  empSparkCount: 16,
  empSparkGravity: 4.2,
  empSparkDrag: 2.8,
  empSparkSpeedMin: 4.5,
  empSparkSpeedSpan: 7.5,
  empSparkLiftMin: 1.2,
  empSparkLiftSpan: 3.4,
  empSparkLifeMin: 0.25,
  empSparkLifeSpan: 0.3,
  empSparkStartSize: 0.34,
  empSparkEndSize: 0.04,
  empSparkColour: [0.22, 0.86, 1.0] as const,
} as const;

interface EmpPulseSlot {
  active: boolean;
  age: number;
  duration: number;
  x: number;
  y: number;
  z: number;
  radius: number;
}

export interface ThrowableFxStats {
  readonly activeCanisters: number;
  readonly activeClouds: number;
  readonly activeEmpPulses: number;
  readonly previewVisible: boolean;
  readonly previewVertices: number;
}

export interface ThrowableFx {
  readonly group: THREE.Group;
  readonly overlays: readonly THREE.Object3D[];
  sync(
    projectiles: readonly ActiveThrowable[],
    clouds: readonly SmokeCloud[],
    preview: ThrowableArcSample | null,
    previewKind: ThrowableKind,
    elapsed: number,
    dt: number,
  ): void;
  triggerEmpPulse(x: number, y: number, z: number, radius: number): void;
  stats(): ThrowableFxStats;
}

function makeFallbackTexture(): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  tex.needsUpdate = true;
  return tex;
}

const IDENTITY_QUAT = new THREE.Quaternion();
const TEMP_POS = new THREE.Vector3();
const TEMP_SCALE = new THREE.Vector3();
const TEMP_EULER = new THREE.Euler();
const TEMP_QUAT = new THREE.Quaternion();
const TEMP_MAT = new THREE.Matrix4();
const TEMP_COLOR = new THREE.Color();
const FLASH_COLOR = new THREE.Color(THROWABLE_FX.urgentFlashColor);
const EMP_COLOR = new THREE.Color(THROWABLE_FX.empColor);
const EMP_CORE_COLOR = new THREE.Color(THROWABLE_FX.empCoreColor);

export function createThrowableFx(): ThrowableFx {
  const group = new THREE.Group();
  const hasDom = typeof document !== 'undefined';
  const vapourTex = hasDom ? smokeTexture() : makeFallbackTexture();
  const glowTex = hasDom ? radialGlowTexture() : makeFallbackTexture();

  const arcPositions = new Float32Array(THROWABLE_FX.arcMaxVertices * 3);
  const arcGeo = new THREE.BufferGeometry();
  const arcPosAttr = new THREE.BufferAttribute(arcPositions, 3);
  arcPosAttr.setUsage(THREE.DynamicDrawUsage);
  arcGeo.setAttribute('position', arcPosAttr);
  arcGeo.setDrawRange(0, 0);
  const arcMat = new THREE.LineBasicMaterial({
    color: THROWABLE_COLORS.frag,
    transparent: true,
    opacity: THROWABLE_FX.arcOpacity,
    depthWrite: false,
  });
  const arcLine = new THREE.Line(arcGeo, arcMat);
  arcLine.visible = false;
  arcLine.frustumCulled = false;
  arcLine.layers.set(UNREFLECTED_LAYER);
  group.add(arcLine);

  const landingGeo = new THREE.RingGeometry(
    THROWABLE_FX.ringInnerRadius,
    THROWABLE_FX.ringOuterRadius,
    THROWABLE_FX.ringSegments,
  ).rotateX(-Math.PI / 2);
  const landingMat = new THREE.MeshBasicMaterial({
    color: THROWABLE_COLORS.frag,
    transparent: true,
    opacity: THROWABLE_FX.ringOpacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const landingRing = new THREE.Mesh(landingGeo, landingMat);
  landingRing.visible = false;
  landingRing.frustumCulled = false;
  landingRing.layers.set(UNREFLECTED_LAYER);
  group.add(landingRing);

  const canisterGeo = new THREE.CylinderGeometry(
    THROWABLE_FX.canisterRadius,
    THROWABLE_FX.canisterRadius,
    THROWABLE_FX.canisterHeight,
    THROWABLE_FX.canisterSegments,
  );
  const canisterMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    metalness: THROWABLE_FX.canisterMetalness,
    roughness: THROWABLE_FX.canisterRoughness,
  });
  const canisterMesh = new THREE.InstancedMesh(canisterGeo, canisterMat, THROWABLE_SIM.maxActive);
  canisterMesh.count = 0;
  canisterMesh.frustumCulled = false;
  canisterMesh.layers.set(UNREFLECTED_LAYER);
  for (let i = 0; i < THROWABLE_SIM.maxActive; i++) {
    canisterMesh.setColorAt(i, TEMP_COLOR.setHex(THROWABLE_COLORS.frag));
  }
  if (canisterMesh.instanceColor) canisterMesh.instanceColor.needsUpdate = true;
  group.add(canisterMesh);

  const smoke = new Particles({
    capacity: THROWABLE_FX.smokeCapacity,
    map: vapourTex,
    atlasColumns: VAPOUR.tileColumns,
    additive: false,
    gravity: THROWABLE_FX.smokeGravity,
    drag: THROWABLE_FX.smokeDrag,
  });
  smoke.object.layers.set(UNREFLECTED_LAYER);
  group.add(smoke.object);

  const empSparks = new Particles({
    capacity: THROWABLE_FX.empSparkCapacity,
    map: glowTex,
    additive: true,
    gravity: THROWABLE_FX.empSparkGravity,
    drag: THROWABLE_FX.empSparkDrag,
  });
  empSparks.object.layers.set(UNREFLECTED_LAYER);
  group.add(empSparks.object);

  const empRingGeo = new THREE.RingGeometry(
    THROWABLE_FX.empRingInner,
    THROWABLE_FX.empRingOuter,
    THROWABLE_FX.empRingSegments,
  ).rotateX(-Math.PI / 2);
  const empRingMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: THROWABLE_FX.empRingOpacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const empRingMesh = new THREE.InstancedMesh(empRingGeo, empRingMat, THROWABLE_FX.maxEmpPulses);
  empRingMesh.count = 0;
  empRingMesh.frustumCulled = false;
  empRingMesh.layers.set(UNREFLECTED_LAYER);
  for (let i = 0; i < THROWABLE_FX.maxEmpPulses; i++) {
    empRingMesh.setColorAt(i, EMP_COLOR);
  }
  if (empRingMesh.instanceColor) empRingMesh.instanceColor.needsUpdate = true;
  group.add(empRingMesh);

  const empPulses: EmpPulseSlot[] = Array.from({ length: THROWABLE_FX.maxEmpPulses }, () => ({
    active: false,
    age: 0,
    duration: THROWABLE_FX.empPulseDuration,
    x: 0,
    y: 0,
    z: 0,
    radius: 1,
  }));
  let nextEmpPulse = 0;
  let empDirty = false;

  const cloudDebt = new Float32Array(THROWABLE_SIM.maxClouds);
  let activeCloudCount = 0;
  let previewVertices = 0;
  let smokeAlternator = 0;

  const overlays: THREE.Object3D[] = [arcLine, landingRing, smoke.object, empSparks.object, empRingMesh];

  const syncEmpRings = (): void => {
    let live = 0;
    for (const slot of empPulses) {
      if (!slot.active) continue;
      const t = clamp(slot.age / slot.duration, 0, 1);
      const eased = 1 - (1 - t) * (1 - t);
      const scale = slot.radius * (THROWABLE_FX.empStartScale + (1 - THROWABLE_FX.empStartScale) * eased);
      TEMP_POS.set(slot.x, slot.y, slot.z);
      TEMP_SCALE.setScalar(scale);
      TEMP_MAT.compose(TEMP_POS, IDENTITY_QUAT, TEMP_SCALE);
      empRingMesh.setMatrixAt(live, TEMP_MAT);
      TEMP_COLOR.copy(EMP_CORE_COLOR).lerp(EMP_COLOR, t).multiplyScalar(1 - t);
      empRingMesh.setColorAt(live, TEMP_COLOR);
      live++;
    }
    if (live > 0 || empRingMesh.count > 0 || empDirty) {
      empRingMesh.count = live;
      empRingMesh.instanceMatrix.needsUpdate = true;
      if (empRingMesh.instanceColor) empRingMesh.instanceColor.needsUpdate = true;
      empDirty = false;
    }
  };

  return {
    group,
    overlays,
    sync(projectiles, clouds, preview, previewKind, elapsed, dt) {
      if (preview && preview.points.length >= 2) {
        const colorHex = THROWABLE_COLORS[previewKind];
        arcMat.color.setHex(colorHex);
        landingMat.color.setHex(colorHex);
        const count = Math.min(preview.points.length, THROWABLE_FX.arcMaxVertices);
        for (let i = 0; i < count; i++) {
          const pt = preview.points[i];
          if (!pt) continue;
          const base = i * 3;
          arcPositions[base] = pt.x;
          arcPositions[base + 1] = pt.y;
          arcPositions[base + 2] = pt.z;
        }
        arcGeo.setDrawRange(0, count);
        arcPosAttr.needsUpdate = true;
        arcLine.visible = true;
        previewVertices = count;

        landingRing.position.set(
          preview.landing.x,
          preview.landing.y + THROWABLE_FX.ringLift,
          preview.landing.z,
        );
        const pulseWave = 0.5 + 0.5 * Math.sin(elapsed * Math.PI * 2 * THROWABLE_FX.ringPulseHz);
        landingRing.scale.setScalar(THROWABLE_FX.ringPulseMin + THROWABLE_FX.ringPulseSpan * pulseWave);
        landingMat.opacity = preview.hitSurface
          ? THROWABLE_FX.ringOpacity
          : THROWABLE_FX.ringOpacity * THROWABLE_FX.ringAirOpacityShare;
        landingRing.visible = true;
      } else {
        arcLine.visible = false;
        landingRing.visible = false;
        arcGeo.setDrawRange(0, 0);
        previewVertices = 0;
      }

      const maxProj = Math.min(projectiles.length, THROWABLE_SIM.maxActive);
      let liveCanisters = 0;
      for (let i = 0; i < maxProj; i++) {
        const p = projectiles[i];
        if (!p) continue;
        TEMP_POS.set(p.x, p.y, p.z);
        TEMP_EULER.set(
          p.spin,
          p.id * THROWABLE_FX.canisterYawSeedStep + p.spin * THROWABLE_FX.canisterYawSpinShare,
          p.spin * THROWABLE_FX.canisterRollSpinShare,
        );
        TEMP_QUAT.setFromEuler(TEMP_EULER);
        TEMP_SCALE.setScalar(1);
        TEMP_MAT.compose(TEMP_POS, TEMP_QUAT, TEMP_SCALE);
        canisterMesh.setMatrixAt(liveCanisters, TEMP_MAT);

        TEMP_COLOR.setHex(THROWABLE_COLORS[p.kind]);
        if (p.fuse < THROWABLE_FX.urgentFuseSeconds) {
          const flash = 0.5 + 0.5 * Math.sin(elapsed * Math.PI * 2 * THROWABLE_FX.urgentFlashHz);
          TEMP_COLOR.lerp(FLASH_COLOR, flash * THROWABLE_FX.urgentFlashStrength);
        }
        canisterMesh.setColorAt(liveCanisters, TEMP_COLOR);
        liveCanisters++;
      }
      if (liveCanisters > 0 || canisterMesh.count > 0) {
        canisterMesh.count = liveCanisters;
        canisterMesh.instanceMatrix.needsUpdate = true;
        if (canisterMesh.instanceColor) canisterMesh.instanceColor.needsUpdate = true;
      }

      let liveClouds = 0;
      if (dt > 0) {
        for (let i = 0; i < clouds.length; i++) {
          const cloud = clouds[i];
          if (!cloud || cloud.remaining <= 0) continue;
          liveClouds++;
          const slot = i % THROWABLE_SIM.maxClouds;
          const fadeShare = clamp(cloud.remaining / THROWABLE_FX.smokeFadeOutSeconds, 0, 1);
          const rate = cloud.remaining > cloud.duration - THROWABLE_FX.smokeBurstWindow
            ? THROWABLE_FX.smokeBurstRate
            : THROWABLE_FX.smokeRatePerCloud * fadeShare;
          let debt = (cloudDebt[slot] ?? 0) + rate * dt;
          while (debt >= 1) {
            debt -= 1;
            const ang = Math.random() * Math.PI * 2;
            const rad = Math.sqrt(Math.random()) * cloud.radius * THROWABLE_FX.smokeRadiusShare;
            const height = Math.random() * cloud.radius * THROWABLE_FX.smokeHeightShare;
            const driftAng = Math.random() * Math.PI * 2;
            const driftSpd = Math.random() * THROWABLE_FX.smokeDriftSpeed;
            const alt = smokeAlternator++ & 1;
            smoke.spawn({
              x: cloud.x + Math.cos(ang) * rad,
              y: cloud.y + height,
              z: cloud.z + Math.sin(ang) * rad,
              vx: Math.cos(driftAng) * driftSpd,
              vy: THROWABLE_FX.smokeRiseMin + Math.random() * THROWABLE_FX.smokeRiseSpan,
              vz: Math.sin(driftAng) * driftSpd,
              life: THROWABLE_FX.smokeLifeMin + Math.random() * THROWABLE_FX.smokeLifeSpan,
              startSize: THROWABLE_FX.smokeStartSizeMin + Math.random() * THROWABLE_FX.smokeStartSizeSpan,
              endSize: THROWABLE_FX.smokeEndSizeMin + Math.random() * THROWABLE_FX.smokeEndSizeSpan,
              colour: alt === 0 ? THROWABLE_FX.smokeColourA : THROWABLE_FX.smokeColourB,
              alpha: THROWABLE_FX.smokeAlpha * Math.max(THROWABLE_FX.smokeMinAlphaShare, fadeShare),
              tile: alt === 0 ? VAPOUR_TILE.rubber : VAPOUR_TILE.exhaust,
              floorY: cloud.y,
            });
          }
          cloudDebt[slot] = debt;
        }
        if (liveClouds === 0) cloudDebt.fill(0);
        smoke.update(dt);
      } else {
        for (const cloud of clouds) {
          if (cloud.remaining > 0) liveClouds++;
        }
      }
      activeCloudCount = liveClouds;

      if (dt > 0) {
        for (const slot of empPulses) {
          if (!slot.active) continue;
          slot.age += dt;
          if (slot.age >= slot.duration) slot.active = false;
        }
        empSparks.update(dt);
      }
      syncEmpRings();
    },
    triggerEmpPulse(x, y, z, radius) {
      const slot = empPulses[nextEmpPulse];
      nextEmpPulse = (nextEmpPulse + 1) % empPulses.length;
      if (!slot) return;
      slot.active = true;
      slot.age = 0;
      slot.duration = THROWABLE_FX.empPulseDuration;
      slot.x = x;
      slot.y = y + THROWABLE_FX.empRingLift;
      slot.z = z;
      slot.radius = Math.max(THROWABLE_FX.empMinRadius, radius);
      empDirty = true;

      for (let i = 0; i < THROWABLE_FX.empSparkCount; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = THROWABLE_FX.empSparkSpeedMin + Math.random() * THROWABLE_FX.empSparkSpeedSpan;
        empSparks.spawn({
          x,
          y: y + THROWABLE_FX.empRingLift,
          z,
          vx: Math.cos(ang) * spd,
          vy: THROWABLE_FX.empSparkLiftMin + Math.random() * THROWABLE_FX.empSparkLiftSpan,
          vz: Math.sin(ang) * spd,
          life: THROWABLE_FX.empSparkLifeMin + Math.random() * THROWABLE_FX.empSparkLifeSpan,
          startSize: THROWABLE_FX.empSparkStartSize,
          endSize: THROWABLE_FX.empSparkEndSize,
          colour: THROWABLE_FX.empSparkColour,
          alpha: 1,
          floorY: y,
        });
      }
      syncEmpRings();
    },
    stats() {
      let activeEmpPulses = 0;
      for (const slot of empPulses) if (slot.active) activeEmpPulses++;
      return {
        activeCanisters: canisterMesh.count,
        activeClouds: activeCloudCount,
        activeEmpPulses,
        previewVisible: arcLine.visible,
        previewVertices,
      };
    },
  };
}
