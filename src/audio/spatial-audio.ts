import { clamp } from '../../sim/math.ts';
import type { WeaponId } from '../../sim/weapons.ts';

export const SPATIAL_AUDIO = {
  panMax: 0.92,
  panNearFadeMetres: 2.5,
  distantCutoffNearHz: 14500,
  distantCutoffFarHz: 1150,
  distantFilterStartMetres: 18,
  distantFilterMaxMetres: 185,
  tailStartMetres: 22,
  tailMaxMetres: 185,
  tailMinDelaySeconds: 0.045,
  tailMaxDelaySeconds: 0.22,
  tailDurNearSeconds: 0.14,
  tailDurFarSeconds: 0.42,
  tailCutoffNearHz: 880,
  tailCutoffFarHz: 360,
  tailMaxVol: 0.16,
  whizMaxRadiusMetres: 4.5,
  whizMinRayLenMetres: 4.0,
  whizMinShooterDistMetres: 3.5,
  whizMinSegmentT: 0.04,
  whizMaxSegmentT: 0.96,
  whizHeadHeightMetres: 1.55,
  surfShoreFullMetres: 24,
  surfShoreFadeMetres: 230,
  surfMaxVol: 0.15,
  surfDrivingScale: 0.35,
  surfWaveHz: 0.115,
  surfWaveDepth: 0.42,
  surfCutoffBaseHz: 290,
  surfCutoffCrestHz: 620,
  surfShelterKeep: 0.25,
  breezeHeightBaseMetres: 4,
  breezeHeightFullMetres: 28,
  breezeBaseVol: 0.024,
  breezeBluffBonusVol: 0.045,
  breezeDrivingScale: 0.15,
  breezeShelterKeep: 0.16,
  townCentreZ: 210,
  townFadeRadiusMetres: 280,
  townMaxVol: 0.022,
  townDrivingScale: 0.2,
  townShelterKeep: 0.3,
  indoorCutoffHz: 2300,
  openCutoffHz: 18000,
  duckCutoffHz: 720,
  duckGainShare: 0.5,
  duckRecoverSeconds: 1.35,
} as const;

export interface ListenerAxes {
  readonly rightX: number;
  readonly rightZ: number;
}

export function computeStereoPan(
  sourceX: number,
  sourceZ: number,
  listenerX: number,
  listenerZ: number,
  rightX: number,
  rightZ: number,
): number {
  const dx = sourceX - listenerX;
  const dz = sourceZ - listenerZ;
  const dist = Math.hypot(dx, dz);
  const rightLen = Math.hypot(rightX, rightZ);
  if (!Number.isFinite(dist) || dist < 1e-4 || !Number.isFinite(rightLen) || rightLen < 1e-4) return 0;
  const dot = (dx * rightX + dz * rightZ) / (dist * rightLen);
  const nearScale = Math.min(1, dist / SPATIAL_AUDIO.panNearFadeMetres);
  return clamp(dot * nearScale * SPATIAL_AUDIO.panMax, -SPATIAL_AUDIO.panMax, SPATIAL_AUDIO.panMax);
}

export interface DistanceFilterSample {
  readonly cutoffHz: number;
  readonly tailVol: number;
  readonly tailDelay: number;
  readonly tailDur: number;
  readonly tailCutoffHz: number;
}

export function computeDistanceFilter(distance: number): DistanceFilterSample {
  if (!Number.isFinite(distance) || distance <= SPATIAL_AUDIO.distantFilterStartMetres) {
    return {
      cutoffHz: SPATIAL_AUDIO.distantCutoffNearHz,
      tailVol: 0,
      tailDelay: SPATIAL_AUDIO.tailMinDelaySeconds,
      tailDur: SPATIAL_AUDIO.tailDurNearSeconds,
      tailCutoffHz: SPATIAL_AUDIO.tailCutoffNearHz,
    };
  }
  const fSpan = Math.max(1, SPATIAL_AUDIO.distantFilterMaxMetres - SPATIAL_AUDIO.distantFilterStartMetres);
  const fu = clamp((distance - SPATIAL_AUDIO.distantFilterStartMetres) / fSpan, 0, 1);
  const cutoffHz = SPATIAL_AUDIO.distantCutoffNearHz * ((SPATIAL_AUDIO.distantCutoffFarHz / SPATIAL_AUDIO.distantCutoffNearHz) ** fu);
  if (distance <= SPATIAL_AUDIO.tailStartMetres || distance >= SPATIAL_AUDIO.tailMaxMetres) {
    return {
      cutoffHz,
      tailVol: 0,
      tailDelay: SPATIAL_AUDIO.tailMinDelaySeconds,
      tailDur: SPATIAL_AUDIO.tailDurNearSeconds,
      tailCutoffHz: SPATIAL_AUDIO.tailCutoffNearHz,
    };
  }
  const tSpan = Math.max(1, SPATIAL_AUDIO.tailMaxMetres - SPATIAL_AUDIO.tailStartMetres);
  const tu = clamp((distance - SPATIAL_AUDIO.tailStartMetres) / tSpan, 0, 1);
  const envelope = Math.sin(tu * Math.PI);
  return {
    cutoffHz,
    tailVol: SPATIAL_AUDIO.tailMaxVol * envelope,
    tailDelay: SPATIAL_AUDIO.tailMinDelaySeconds + (SPATIAL_AUDIO.tailMaxDelaySeconds - SPATIAL_AUDIO.tailMinDelaySeconds) * tu,
    tailDur: SPATIAL_AUDIO.tailDurNearSeconds + (SPATIAL_AUDIO.tailDurFarSeconds - SPATIAL_AUDIO.tailDurNearSeconds) * tu,
    tailCutoffHz: SPATIAL_AUDIO.tailCutoffNearHz + (SPATIAL_AUDIO.tailCutoffFarHz - SPATIAL_AUDIO.tailCutoffNearHz) * tu,
  };
}

export interface BulletWhizSample {
  readonly proximity: number;
  readonly pan: number;
  readonly supersonic: boolean;
}

export function computeBulletWhiz(
  ox: number,
  oy: number,
  oz: number,
  tx: number,
  ty: number,
  tz: number,
  listenerX: number,
  listenerY: number,
  listenerZ: number,
  rightX: number,
  rightZ: number,
  weapon: WeaponId,
): BulletWhizSample | null {
  const vx = tx - ox;
  const vy = ty - oy;
  const vz = tz - oz;
  const lenSq = vx * vx + vy * vy + vz * vz;
  if (!Number.isFinite(lenSq) || lenSq < SPATIAL_AUDIO.whizMinRayLenMetres * SPATIAL_AUDIO.whizMinRayLenMetres) return null;
  const headY = listenerY + SPATIAL_AUDIO.whizHeadHeightMetres;
  const shooterDist = Math.hypot(ox - listenerX, oy - headY, oz - listenerZ);
  if (shooterDist < SPATIAL_AUDIO.whizMinShooterDistMetres) return null;
  const t = ((listenerX - ox) * vx + (headY - oy) * vy + (listenerZ - oz) * vz) / lenSq;
  if (t < SPATIAL_AUDIO.whizMinSegmentT || t > SPATIAL_AUDIO.whizMaxSegmentT) return null;
  const cx = ox + vx * t;
  const cy = oy + vy * t;
  const cz = oz + vz * t;
  const missDist = Math.hypot(cx - listenerX, cy - headY, cz - listenerZ);
  if (missDist >= SPATIAL_AUDIO.whizMaxRadiusMetres) return null;
  const u = 1 - missDist / SPATIAL_AUDIO.whizMaxRadiusMetres;
  const proximity = u * (0.45 + 0.55 * u);
  const pan = computeStereoPan(cx, cz, listenerX, listenerZ, rightX, rightZ);
  return {
    proximity,
    pan,
    supersonic: weapon === 'sniper' || weapon === 'ar',
  };
}

export interface MalibuAmbienceMix {
  readonly surfVol: number;
  readonly surfCutoffHz: number;
  readonly surfPan: number;
  readonly breezeVol: number;
  readonly townVol: number;
  readonly indoorCutoffHz: number;
}

export function computeMalibuAmbienceMix(
  x: number,
  y: number,
  z: number,
  shoreZ: number,
  shelter: number,
  driving: boolean,
  elapsed: number,
  rightX: number,
  rightZ: number,
): MalibuAmbienceMix {
  const safeShelter = clamp(Number.isFinite(shelter) ? shelter : 0, 0, 1);
  const shoreDist = Math.max(0, shoreZ - z);
  const surfRange = Math.max(1, SPATIAL_AUDIO.surfShoreFadeMetres - SPATIAL_AUDIO.surfShoreFullMetres);
  const surfProx = 1 - clamp((shoreDist - SPATIAL_AUDIO.surfShoreFullMetres) / surfRange, 0, 1);
  const surfCurve = surfProx * surfProx;
  const wavePhase = 0.5 + 0.5 * Math.sin(elapsed * SPATIAL_AUDIO.surfWaveHz * Math.PI * 2);
  const waveMod = 1 - SPATIAL_AUDIO.surfWaveDepth + SPATIAL_AUDIO.surfWaveDepth * wavePhase;
  const surfShelter = 1 - safeShelter * (1 - SPATIAL_AUDIO.surfShelterKeep);
  const surfDrive = driving ? SPATIAL_AUDIO.surfDrivingScale : 1;
  const surfVol = SPATIAL_AUDIO.surfMaxVol * surfCurve * waveMod * surfShelter * surfDrive;
  const surfCutoffHz = SPATIAL_AUDIO.surfCutoffBaseHz + SPATIAL_AUDIO.surfCutoffCrestHz * wavePhase * (0.45 + 0.55 * surfProx);
  const surfPan = computeStereoPan(x, shoreZ + 25, x, z, rightX, rightZ);

  const bluffShare = clamp(
    (y - SPATIAL_AUDIO.breezeHeightBaseMetres) / Math.max(1, SPATIAL_AUDIO.breezeHeightFullMetres - SPATIAL_AUDIO.breezeHeightBaseMetres),
    0,
    1,
  );
  const breezeShelter = 1 - safeShelter * (1 - SPATIAL_AUDIO.breezeShelterKeep);
  const breezeDrive = driving ? SPATIAL_AUDIO.breezeDrivingScale : 1;
  const breezeVol = (SPATIAL_AUDIO.breezeBaseVol + SPATIAL_AUDIO.breezeBluffBonusVol * bluffShare) * breezeShelter * breezeDrive;

  const townDist = Math.hypot(x, z - SPATIAL_AUDIO.townCentreZ);
  const townShare = 1 - clamp(townDist / SPATIAL_AUDIO.townFadeRadiusMetres, 0, 1);
  const townShelter = 1 - safeShelter * (1 - SPATIAL_AUDIO.townShelterKeep);
  const townDrive = driving ? SPATIAL_AUDIO.townDrivingScale : 1;
  const townVol = SPATIAL_AUDIO.townMaxVol * townShare * townShelter * townDrive;

  const indoorCutoffHz = SPATIAL_AUDIO.openCutoffHz * ((SPATIAL_AUDIO.indoorCutoffHz / SPATIAL_AUDIO.openCutoffHz) ** safeShelter);
  return { surfVol, surfCutoffHz, surfPan, breezeVol, townVol, indoorCutoffHz };
}
