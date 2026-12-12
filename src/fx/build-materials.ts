import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BUILD_GRID, type BuildKind } from '../../sim/building.ts';

export const BUILD_TIMBER = {
  texSize: 256,
  plankRows: 7,
  seamPx: 3,
  grainStrands: 28,
  frameWidth: 0.16,
  midStudWidth: 0.12,
  panelDepthShare: 0.68,
  midStudDepthShare: 0.9,
  cleatDepth: 0.14,
  bumpScale: 0.032,
  intactRoughness: 0.84,
  metalness: 0.04,
  fallbackColor: 0xb68652,
  plankBaseR: 184,
  plankBaseG: 136,
  plankBaseB: 86,
  plankToneSpan: 22,
  plankGreenToneShare: 0.85,
  plankBlueToneShare: 0.65,
  grainDeltaSpan: 28,
  grainGreenShare: 0.85,
  grainBlueShare: 0.7,
  grainAlpha: 0.46,
  grainBumpAlpha: 0.55,
  grainRoughAlpha: 0.5,
  grainMinHeight: 1,
  grainHeightSpan: 2.2,
  seamShade: 0.36,
  jointEdgeMargin: 16,
  nailRadius: 2.2,
  nailShade: 74,
  nailBlueBoost: 6,
  nailBumpBoost: 18,
  nailRowYShare: 0.52,
  nailColumns: [0.06, 0.5, 0.94] as readonly number[],
  rampCleatOffsetShare: 0.42,
  roughBase: 212,
  roughSeam: 244,
  roughGrainSpan: 24,
  bumpBase: 146,
  bumpSeam: 28,
  bumpGrainSpan: 34,
} as const;

export interface BuildTimberMaps {
  readonly map: THREE.CanvasTexture;
  readonly bumpMap: THREE.CanvasTexture;
  readonly roughnessMap: THREE.CanvasTexture;
}

function hash01(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function makeCanvas(size: number): { readonly canvas: HTMLCanvasElement; readonly ctx: CanvasRenderingContext2D } | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  return { canvas, ctx };
}

function configureRepeat(tex: THREE.CanvasTexture, srgb: boolean): THREE.CanvasTexture {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createBuildTimberMaps(): BuildTimberMaps | null {
  const size = BUILD_TIMBER.texSize;
  const diff = makeCanvas(size);
  const bump = makeCanvas(size);
  const rough = makeCanvas(size);
  if (!diff || !bump || !rough) return null;

  const plankH = size / BUILD_TIMBER.plankRows;
  for (let row = 0; row < BUILD_TIMBER.plankRows; row++) {
    const y0 = Math.floor(row * plankH);
    const h = Math.ceil(plankH);
    const tone = (hash01(row * 17 + 3) - 0.5) * BUILD_TIMBER.plankToneSpan;
    const r = Math.max(0, Math.min(255, Math.round(BUILD_TIMBER.plankBaseR + tone)));
    const g = Math.max(0, Math.min(255, Math.round(BUILD_TIMBER.plankBaseG + tone * BUILD_TIMBER.plankGreenToneShare)));
    const b = Math.max(0, Math.min(255, Math.round(BUILD_TIMBER.plankBaseB + tone * BUILD_TIMBER.plankBlueToneShare)));

    diff.ctx.fillStyle = `rgb(${r},${g},${b})`;
    diff.ctx.fillRect(0, y0, size, h);
    bump.ctx.fillStyle = `rgb(${BUILD_TIMBER.bumpBase},${BUILD_TIMBER.bumpBase},${BUILD_TIMBER.bumpBase})`;
    bump.ctx.fillRect(0, y0, size, h);
    rough.ctx.fillStyle = `rgb(${BUILD_TIMBER.roughBase},${BUILD_TIMBER.roughBase},${BUILD_TIMBER.roughBase})`;
    rough.ctx.fillRect(0, y0, size, h);

    for (let s = 0; s < BUILD_TIMBER.grainStrands; s++) {
      const sy = y0 + hash01(row * 101 + s * 13) * h;
      const sh = BUILD_TIMBER.grainMinHeight + hash01(row * 43 + s * 7) * BUILD_TIMBER.grainHeightSpan;
      const delta = (hash01(row * 71 + s * 29) - 0.5) * BUILD_TIMBER.grainDeltaSpan;
      const gr = Math.max(0, Math.min(255, Math.round(r + delta)));
      const gg = Math.max(0, Math.min(255, Math.round(g + delta * BUILD_TIMBER.grainGreenShare)));
      const gb = Math.max(0, Math.min(255, Math.round(b + delta * BUILD_TIMBER.grainBlueShare)));
      diff.ctx.fillStyle = `rgba(${gr},${gg},${gb},${BUILD_TIMBER.grainAlpha})`;
      diff.ctx.fillRect(0, sy, size, sh);

      const bv = Math.max(0, Math.min(255, Math.round(BUILD_TIMBER.bumpBase + (delta / BUILD_TIMBER.grainDeltaSpan) * BUILD_TIMBER.bumpGrainSpan)));
      bump.ctx.fillStyle = `rgba(${bv},${bv},${bv},${BUILD_TIMBER.grainBumpAlpha})`;
      bump.ctx.fillRect(0, sy, size, sh);

      const rv = Math.max(0, Math.min(255, Math.round(BUILD_TIMBER.roughBase - (delta / BUILD_TIMBER.grainDeltaSpan) * BUILD_TIMBER.roughGrainSpan)));
      rough.ctx.fillStyle = `rgba(${rv},${rv},${rv},${BUILD_TIMBER.grainRoughAlpha})`;
      rough.ctx.fillRect(0, sy, size, sh);
    }

    const sr = Math.round(r * BUILD_TIMBER.seamShade);
    const sg = Math.round(g * BUILD_TIMBER.seamShade);
    const sb = Math.round(b * BUILD_TIMBER.seamShade);
    diff.ctx.fillStyle = `rgb(${sr},${sg},${sb})`;
    diff.ctx.fillRect(0, y0, size, BUILD_TIMBER.seamPx);
    bump.ctx.fillStyle = `rgb(${BUILD_TIMBER.bumpSeam},${BUILD_TIMBER.bumpSeam},${BUILD_TIMBER.bumpSeam})`;
    bump.ctx.fillRect(0, y0, size, BUILD_TIMBER.seamPx);
    rough.ctx.fillStyle = `rgb(${BUILD_TIMBER.roughSeam},${BUILD_TIMBER.roughSeam},${BUILD_TIMBER.roughSeam})`;
    rough.ctx.fillRect(0, y0, size, BUILD_TIMBER.seamPx);

    const jointX = Math.floor(
      hash01(row * 53 + 11) * (size - BUILD_TIMBER.jointEdgeMargin * 2) + BUILD_TIMBER.jointEdgeMargin,
    );
    diff.ctx.fillRect(jointX, y0, BUILD_TIMBER.seamPx - 1, h);
    bump.ctx.fillRect(jointX, y0, BUILD_TIMBER.seamPx - 1, h);

    for (const colShare of BUILD_TIMBER.nailColumns) {
      const nx = colShare * size;
      const ny = y0 + h * BUILD_TIMBER.nailRowYShare;
      diff.ctx.fillStyle = `rgb(${BUILD_TIMBER.nailShade},${BUILD_TIMBER.nailShade},${BUILD_TIMBER.nailShade + BUILD_TIMBER.nailBlueBoost})`;
      diff.ctx.beginPath();
      diff.ctx.arc(nx, ny, BUILD_TIMBER.nailRadius, 0, Math.PI * 2);
      diff.ctx.fill();
      const nailBump = BUILD_TIMBER.bumpSeam + BUILD_TIMBER.nailBumpBoost;
      bump.ctx.fillStyle = `rgb(${nailBump},${nailBump},${nailBump})`;
      bump.ctx.beginPath();
      bump.ctx.arc(nx, ny, BUILD_TIMBER.nailRadius, 0, Math.PI * 2);
      bump.ctx.fill();
    }
  }

  return {
    map: configureRepeat(new THREE.CanvasTexture(diff.canvas), true),
    bumpMap: configureRepeat(new THREE.CanvasTexture(bump.canvas), false),
    roughnessMap: configureRepeat(new THREE.CanvasTexture(rough.canvas), false),
  };
}

export function createBuildPieceMaterial(maps: BuildTimberMaps | null): THREE.MeshStandardMaterial {
  if (!maps) {
    return new THREE.MeshStandardMaterial({
      color: BUILD_TIMBER.fallbackColor,
      roughness: BUILD_TIMBER.intactRoughness,
      metalness: BUILD_TIMBER.metalness,
    });
  }
  return new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: maps.map,
    bumpMap: maps.bumpMap,
    bumpScale: BUILD_TIMBER.bumpScale,
    roughnessMap: maps.roughnessMap,
    roughness: BUILD_TIMBER.intactRoughness,
    metalness: BUILD_TIMBER.metalness,
  });
}

function boxPart(w: number, h: number, d: number, x: number, y: number, z: number): THREE.BoxGeometry {
  const geo = new THREE.BoxGeometry(w, h, d);
  geo.translate(x, y, z);
  return geo;
}

export function makeFramedBuildGeometry(kind: BuildKind): THREE.BufferGeometry {
  const c = BUILD_GRID.cell;
  const h = BUILD_GRID.height;
  const t = BUILD_GRID.thickness;
  const fw = BUILD_TIMBER.frameWidth;
  const mw = BUILD_TIMBER.midStudWidth;
  const pt = t * BUILD_TIMBER.panelDepthShare;
  const mt = t * BUILD_TIMBER.midStudDepthShare;
  const parts: THREE.BoxGeometry[] = [];

  if (kind === 'floor') {
    parts.push(
      boxPart(c - fw * 2, pt, c - fw * 2, 0, 0, 0),
      boxPart(c, t, fw, 0, 0, c * 0.5 - fw * 0.5),
      boxPart(c, t, fw, 0, 0, -(c * 0.5 - fw * 0.5)),
      boxPart(fw, t, c - fw * 2, c * 0.5 - fw * 0.5, 0, 0),
      boxPart(fw, t, c - fw * 2, -(c * 0.5 - fw * 0.5), 0, 0),
      boxPart(c - fw * 2, mt, mw, 0, 0, 0),
    );
  } else if (kind === 'wall') {
    const innerH = h - fw * 2;
    const innerW = c - fw * 2;
    parts.push(
      boxPart(innerW, innerH, pt, 0, 0, 0),
      boxPart(c, fw, t, 0, h * 0.5 - fw * 0.5, 0),
      boxPart(c, fw, t, 0, -(h * 0.5 - fw * 0.5), 0),
      boxPart(fw, innerH, t, c * 0.5 - fw * 0.5, 0, 0),
      boxPart(fw, innerH, t, -(c * 0.5 - fw * 0.5), 0, 0),
      boxPart(mw, innerH, mt, 0, 0, 0),
    );
  } else {
    const len = Math.hypot(c, h);
    const innerW = c - fw * 2;
    parts.push(
      boxPart(innerW, pt, len, 0, -pt * 0.5, 0),
      boxPart(fw, t, len, c * 0.5 - fw * 0.5, -t * 0.5, 0),
      boxPart(fw, t, len, -(c * 0.5 - fw * 0.5), -t * 0.5, 0),
      boxPart(innerW, mt, BUILD_TIMBER.cleatDepth, 0, -mt * 0.5, len * BUILD_TIMBER.rampCleatOffsetShare),
      boxPart(innerW, mt, BUILD_TIMBER.cleatDepth, 0, -mt * 0.5, 0),
      boxPart(innerW, mt, BUILD_TIMBER.cleatDepth, 0, -mt * 0.5, -len * BUILD_TIMBER.rampCleatOffsetShare),
    );
  }

  const merged = mergeGeometries(parts, false);
  for (const part of parts) part.dispose();
  if (!merged) throw new Error(`failed to merge ${kind} build geometry`);

  if (kind === 'wall') {
    merged.translate(0, h * 0.5, c * 0.5);
  } else if (kind === 'ramp') {
    merged.rotateX(-Math.atan2(h, c));
    merged.translate(0, h * 0.5, 0);
  }
  merged.computeBoundingBox();
  return merged;
}
