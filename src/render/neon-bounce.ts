import * as THREE from 'three';
import { faceToWorld, type ShopUnit } from '../../sim/world/shopfronts.ts';
import { buildBlockGrid, cellHash, isInsideBlock, type Mass, raycastOppositeBlock, segmentVisible } from './neon-bounce-occlusion.ts';
import { fasciaTop, NEON_STREET, neonTone, planNeonBlades } from '../world/open-world/neon-street.ts';

export const NEON_BOUNCE = {
  sliceMs: 7, pageMetres: 20, innerCells: 10, dirInnerCells: 5,
  maxMemoryBytes: 4 * 1024 * 1024,
  heights: [0.5, 2.0, 4.5, 8.0], topFade: [7.5, 13.5], wallFade: [4.5, 11],
  reach: 45, bounceReach: 28, multiVisDist: 14, softening: 2.5,
  tubeSampleOffsets: [-1 / 3, 0, 1 / 3], bladeSampleOffsets: [-1 / 3, 0, 1 / 3],
  tubePowerPerMetre: 1.45, bladePowerPerMetre: 1.25, tubeFrontBias: 0.52,
  streetBounceOutsets: [2.8, 7.2], streetBounceY: 0.12, streetPatchArea: 14, wetAsphaltAlbedo: 0.36,
  facadeBounceOutset: 0.22, facadeBounceDrop: 1.0, facadePatchArea: 7.5,
  oppositeBounceReach: 38, oppositeBounceMinDist: 2.5, oppositePatchArea: 16, plasterAlbedo: 0.42,
  maxIrradiance: 10.0, pageThreshold: 0.005, emitterCell: 40,
  sampleOffset: 1.0, groundSampleOffset: 0.35,
  diffuseGain: 1, ambientFloor: 0.14, bounceWrap: 0.52,
  specularGain: 0.76, wetSpecularBoost: 1.45, clearcoatGain: 0.88, wetRoadSheen: 0.68,
  lumaWeights: [0.2126, 0.7152, 0.0722],
} as const;

export type { Mass } from './neon-bounce-occlusion.ts';
export interface NeonBounceOptions { readonly includeBounce?: boolean }
export interface NeonBounceStats {
  readonly pageCount: number; readonly textureBytes: number; readonly bakeMs: number;
  readonly innerCells: number; readonly dirInnerCells: number;
}
export interface NeonBounceBake {
  readonly irradiance: THREE.Data3DTexture; readonly direction: THREE.Data3DTexture; readonly pages: THREE.DataTexture;
  readonly pageGrid: THREE.Vector4; readonly atlasInfo: THREE.Vector4; readonly params: THREE.Vector4;
  readonly stats: NeonBounceStats;
  readonly irradianceData: Uint8Array; readonly directionData: Uint8Array; readonly pageData: Uint8Array;
  dispose(): void;
}
export interface NeonSample {
  readonly irradiance: readonly [number, number, number]; readonly bounceShare: number;
  readonly direction: readonly [number, number, number]; readonly diffuse: readonly [number, number, number];
}
interface EmitterPoint { readonly x: number; readonly y: number; readonly z: number }
interface NeonEmitter {
  readonly x: number; readonly y: number; readonly z: number;
  readonly nx: number; readonly ny: number; readonly nz: number;
  readonly r: number; readonly g: number; readonly b: number;
  readonly power: number; readonly luma: number;
  readonly kind: 'tube' | 'blade' | 'street-bounce' | 'facade-bounce';
  readonly bounce: boolean;
  readonly points: readonly EmitterPoint[];
}
interface BakedPage { readonly tx: number; readonly tz: number; readonly irrad: Float32Array; readonly dir: Float32Array }

const lumaOf = (r: number, g: number, b: number): number =>
  r * NEON_BOUNCE.lumaWeights[0] + g * NEON_BOUNCE.lumaWeights[1] + b * NEON_BOUNCE.lumaWeights[2];
const encodeIrrad = (v: number): number => Math.round(Math.sqrt(Math.max(0, Math.min(1, v / NEON_BOUNCE.maxIrradiance))) * 255);
const encodeDir = (v: number): number => Math.round(Math.max(-1, Math.min(1, v)) * 127 + 128);


function buildEmitters(blocksGrid: ReadonlyMap<number, Float32Array>, units: readonly ShopUnit[], includeBounce: boolean): NeonEmitter[] {
  const emitters: NeonEmitter[] = [];
  const r0Sq = NEON_BOUNCE.softening * NEON_BOUNCE.softening;
  for (const unit of units) {
    const [r, g, b] = neonTone(unit);
    const luma = lumaOf(r, g, b);
    const lit = Math.max(0.5, unit.width - NEON_STREET.tube.inset);
    const y = fasciaTop(unit) + NEON_STREET.tube.lift;
    const centre = faceToWorld(unit.face, unit.u, NEON_STREET.tube.outset);
    const nx = Math.sin(unit.face.yaw), nz = Math.cos(unit.face.yaw);
    const tx = Math.cos(unit.face.yaw), tz = -Math.sin(unit.face.yaw);
    const tubePoints: EmitterPoint[] = NEON_BOUNCE.tubeSampleOffsets.map((o) => ({ x: centre.x + tx * lit * o, y, z: centre.z + tz * lit * o }));
    const tubePower = lit * NEON_BOUNCE.tubePowerPerMetre;
    emitters.push({
      x: centre.x, y, z: centre.z, nx, ny: 0, nz, r, g, b,
      power: tubePower / tubePoints.length, luma, kind: 'tube', bounce: false, points: tubePoints,
    });
    if (!includeBounce) continue;
    for (const outset of NEON_BOUNCE.streetBounceOutsets) {
      const spot = faceToWorld(unit.face, unit.u, outset);
      if (isInsideBlock(blocksGrid, spot.x, NEON_BOUNCE.streetBounceY, spot.z)) continue;
      if (!segmentVisible(blocksGrid, spot.x, NEON_BOUNCE.streetBounceY, spot.z, centre.x, y, centre.z)) continue;
      const dx = centre.x - spot.x, dy = y - NEON_BOUNCE.streetBounceY, dz = centre.z - spot.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      const incident = tubePower * (dy / Math.max(0.5, Math.sqrt(d2))) / (d2 + r0Sq);
      emitters.push({
        x: spot.x, y: NEON_BOUNCE.streetBounceY, z: spot.z, nx: 0, ny: 1, nz: 0, r, g, b,
        power: incident * NEON_BOUNCE.streetPatchArea * NEON_BOUNCE.wetAsphaltAlbedo,
        luma, kind: 'street-bounce', bounce: true, points: [{ x: spot.x, y: NEON_BOUNCE.streetBounceY, z: spot.z }],
      });
    }
    const wallSpot = faceToWorld(unit.face, unit.u, NEON_BOUNCE.facadeBounceOutset);
    const wallY = Math.max(1.0, y - NEON_BOUNCE.facadeBounceDrop);
    if (!isInsideBlock(blocksGrid, wallSpot.x, wallY, wallSpot.z)) {
      const wallD2 = NEON_BOUNCE.facadeBounceDrop ** 2 + (NEON_STREET.tube.outset - NEON_BOUNCE.facadeBounceOutset) ** 2;
      emitters.push({
        x: wallSpot.x, y: wallY, z: wallSpot.z, nx, ny: 0, nz, r, g, b,
        power: (tubePower / (wallD2 + r0Sq)) * NEON_BOUNCE.facadePatchArea * NEON_BOUNCE.plasterAlbedo,
        luma, kind: 'facade-bounce', bounce: true, points: [{ x: wallSpot.x, y: wallY, z: wallSpot.z }],
      });
    }
    const opp = raycastOppositeBlock(blocksGrid, centre.x, y, centre.z, nx, nz, NEON_BOUNCE.oppositeBounceReach, NEON_BOUNCE.oppositeBounceMinDist);
    if (opp) {
      const hitX = centre.x + nx * opp.dist + opp.nx * NEON_BOUNCE.facadeBounceOutset;
      const hitZ = centre.z + nz * opp.dist + opp.nz * NEON_BOUNCE.facadeBounceOutset;
      const hitY = Math.min(opp.height - 0.5, y);
      if (hitY > 0.5 && !isInsideBlock(blocksGrid, hitX, hitY, hitZ)) {
        emitters.push({
          x: hitX, y: hitY, z: hitZ, nx: opp.nx, ny: 0, nz: opp.nz, r, g, b,
          power: (tubePower / (opp.dist * opp.dist + r0Sq)) * NEON_BOUNCE.oppositePatchArea * NEON_BOUNCE.plasterAlbedo,
          luma, kind: 'facade-bounce', bounce: true, points: [{ x: hitX, y: hitY, z: hitZ }],
        });
      }
    }
  }
  for (const blade of planNeonBlades(units)) {
    const [r, g, b] = neonTone(blade.unit);
    const luma = lumaOf(r, g, b), nx = Math.sin(blade.unit.face.yaw), nz = Math.cos(blade.unit.face.yaw);
    const bladePoints: EmitterPoint[] = NEON_BOUNCE.bladeSampleOffsets.map((o) => ({ x: blade.x, y: blade.y + blade.height * o, z: blade.z }));
    const bladePower = blade.height * NEON_BOUNCE.bladePowerPerMetre;
    emitters.push({
      x: blade.x, y: blade.y, z: blade.z, nx, ny: 0, nz, r, g, b,
      power: bladePower / bladePoints.length, luma, kind: 'blade', bounce: false, points: bladePoints,
    });
    if (includeBounce) {
      const backDist = NEON_STREET.blade.outset - NEON_BOUNCE.facadeBounceOutset;
      const backX = blade.x - nx * backDist, backZ = blade.z - nz * backDist;
      if (!isInsideBlock(blocksGrid, backX, blade.y, backZ)) {
        emitters.push({
          x: backX, y: blade.y, z: backZ, nx, ny: 0, nz, r, g, b,
          power: (bladePower / (backDist * backDist + r0Sq)) * (NEON_BOUNCE.facadePatchArea * 0.65) * NEON_BOUNCE.plasterAlbedo,
          luma, kind: 'facade-bounce', bounce: true, points: [{ x: backX, y: blade.y, z: backZ }],
        });
      }
    }
  }
  return emitters;
}

function buildEmitterGrid(emitters: readonly NeonEmitter[]): Map<number, NeonEmitter[]> {
  const grid = new Map<number, NeonEmitter[]>();
  const size = NEON_BOUNCE.emitterCell;
  for (const e of emitters) {
    const key = cellHash(Math.floor(e.x / size), Math.floor(e.z / size));
    const list = grid.get(key);
    if (list) list.push(e);
    else grid.set(key, [e]);
  }
  return grid;
}

function collectCandidatePages(emitters: readonly NeonEmitter[]): readonly (readonly [number, number])[] {
  const seen = new Set<number>();
  const pages: [number, number][] = [];
  const pm = NEON_BOUNCE.pageMetres;
  for (const e of emitters) {
    const r = e.bounce ? NEON_BOUNCE.bounceReach : NEON_BOUNCE.reach;
    const x0 = Math.floor((e.x - r) / pm), x1 = Math.floor((e.x + r) / pm);
    const z0 = Math.floor((e.z - r) / pm), z1 = Math.floor((e.z + r) / pm);
    for (let tz = z0; tz <= z1; tz++) {
      for (let tx = x0; tx <= x1; tx++) {
        const key = cellHash(tx, tz);
        if (seen.has(key)) continue;
        seen.add(key);
        pages.push([tx, tz]);
      }
    }
  }
  pages.sort((a, b) => (a[1] - b[1]) || (a[0] - b[0]));
  return pages;
}

function make3DTexture(data: Uint8Array, w: number, h: number, d: number, name: string): THREE.Data3DTexture {
  const tex = new THREE.Data3DTexture(data, w, h, d);
  tex.name = name;
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

function makePageTexture(data: Uint8Array, w: number, h: number): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.name = 'Malibu neon bounce page table';
  tex.minFilter = tex.magFilter = THREE.NearestFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

function chooseAtlasResolution(pageCount: number, pageTableBytes: number): { readonly innerCells: number; readonly dirInnerCells: number } {
  let inner: number = NEON_BOUNCE.innerCells;
  let dirInner: number = NEON_BOUNCE.dirInnerCells;
  const layers = NEON_BOUNCE.heights.length;
  const cols = Math.max(1, Math.ceil(Math.sqrt(pageCount))), rows = Math.max(1, Math.ceil(pageCount / cols));
  const bytes = (ic: number, dc: number): number => pageTableBytes + (cols * (ic + 1) * rows * (ic + 1) + cols * (dc + 1) * rows * (dc + 1)) * layers * 4;
  while (inner > 4 && bytes(inner, dirInner) > NEON_BOUNCE.maxMemoryBytes) {
    inner -= 2;
    dirInner = Math.max(2, Math.floor(inner / 2));
  }
  return { innerCells: inner, dirInnerCells: dirInner };
}

function samplePageFloat(src: Float32Array, stride: number, layer: number, u: number, v: number, out: [number, number, number, number]): void {
  const x = u * (stride - 1), z = v * (stride - 1);
  const x0 = Math.floor(x), z0 = Math.floor(z), x1 = Math.min(stride - 1, x0 + 1), z1 = Math.min(stride - 1, z0 + 1);
  const fx = x - x0, fz = z - z0, base = layer * stride * stride;
  const i00 = (base + z0 * stride + x0) * 4, i10 = (base + z0 * stride + x1) * 4;
  const i01 = (base + z1 * stride + x0) * 4, i11 = (base + z1 * stride + x1) * 4;
  const w00 = (1 - fx) * (1 - fz), w10 = fx * (1 - fz), w01 = (1 - fx) * fz, w11 = fx * fz;
  for (let c = 0; c < 4; c++) out[c] = (src[i00 + c] ?? 0) * w00 + (src[i10 + c] ?? 0) * w10 + (src[i01 + c] ?? 0) * w01 + (src[i11 + c] ?? 0) * w11;
}

function packLayerVolume(
  pages: readonly BakedPage[],
  pick: (page: BakedPage) => Float32Array,
  srcStride: number,
  outInner: number,
  atlasCols: number,
  atlasRows: number,
  encodeRgb: (v: number) => number,
  fillDefault: number,
): Uint8Array {
  const outStride = outInner + 1, layerCount = NEON_BOUNCE.heights.length;
  const w = atlasCols * outStride, h = atlasRows * outStride;
  const data = new Uint8Array(w * h * layerCount * 4);
  if (fillDefault !== 0) {
    for (let i = 0; i < data.length; i += 4) data[i] = data[i + 1] = data[i + 2] = fillDefault;
  }
  const tmp: [number, number, number, number] = [0, 0, 0, 0];
  for (let slot = 0; slot < pages.length; slot++) {
    const page = pages[slot];
    if (!page) continue;
    const src = pick(page), col = slot % atlasCols, row = Math.floor(slot / atlasCols);
    for (let ly = 0; ly < layerCount; ly++) {
      const layerBase = ly * w * h;
      for (let z = 0; z < outStride; z++) {
        const dstY = row * outStride + z, v = z / outInner;
        for (let x = 0; x < outStride; x++) {
          const dstX = col * outStride + x, u = x / outInner;
          if (outStride === srcStride) {
            const s = ((ly * srcStride + z) * srcStride + x) * 4;
            tmp[0] = src[s] ?? 0; tmp[1] = src[s + 1] ?? 0; tmp[2] = src[s + 2] ?? 0; tmp[3] = src[s + 3] ?? 0;
          } else {
            samplePageFloat(src, srcStride, ly, u, v, tmp);
          }
          const d = (layerBase + dstY * w + dstX) * 4;
          data[d] = encodeRgb(tmp[0]);
          data[d + 1] = encodeRgb(tmp[1]);
          data[d + 2] = encodeRgb(tmp[2]);
          data[d + 3] = Math.round(Math.max(0, Math.min(1, tmp[3])) * 255);
        }
      }
    }
  }
  return data;
}

function createEmptyBake(bakeMs: number): NeonBounceBake {
  const irradData = new Uint8Array(4), dirData = new Uint8Array([128, 128, 128, 0]), pageData = new Uint8Array(4);
  const irradiance = make3DTexture(irradData, 1, 1, 1, 'Malibu neon bounce irradiance');
  const direction = make3DTexture(dirData, 1, 1, 1, 'Malibu neon bounce direction');
  const pages = makePageTexture(pageData, 1, 1);
  return {
    irradiance, direction, pages,
    pageGrid: new THREE.Vector4(0, 0, 0, 0),
    atlasInfo: new THREE.Vector4(1, 1, 1, 1),
    params: new THREE.Vector4(NEON_BOUNCE.pageMetres, NEON_BOUNCE.maxIrradiance, 1, 1),
    stats: { pageCount: 0, textureBytes: 12, bakeMs, innerCells: NEON_BOUNCE.innerCells, dirInnerCells: NEON_BOUNCE.dirInnerCells },
    irradianceData: irradData, directionData: dirData, pageData,
    dispose() { irradiance.dispose(); direction.dispose(); pages.dispose(); },
  };
}

function packLitPages(litPages: readonly BakedPage[], stride: number, dirStride: number, bakeMs: number): NeonBounceBake {
  let minPageX = Infinity, maxPageX = -Infinity, minPageZ = Infinity, maxPageZ = -Infinity;
  for (const p of litPages) {
    if (p.tx < minPageX) minPageX = p.tx;
    if (p.tx > maxPageX) maxPageX = p.tx;
    if (p.tz < minPageZ) minPageZ = p.tz;
    if (p.tz > maxPageZ) maxPageZ = p.tz;
  }
  const pageCols = maxPageX - minPageX + 1, pageRows = maxPageZ - minPageZ + 1;
  const pageTableBytes = pageCols * pageRows * 4;
  const { innerCells: outInner, dirInnerCells: outDirInner } = chooseAtlasResolution(litPages.length, pageTableBytes);
  const atlasCols = Math.max(1, Math.ceil(Math.sqrt(litPages.length)));
  const atlasRows = Math.max(1, Math.ceil(litPages.length / atlasCols));
  const pageData = new Uint8Array(pageTableBytes);
  for (let slot = 0; slot < litPages.length; slot++) {
    const p = litPages[slot];
    if (!p) continue;
    const off = ((p.tz - minPageZ) * pageCols + (p.tx - minPageX)) * 4;
    pageData[off] = slot % atlasCols;
    pageData[off + 1] = Math.floor(slot / atlasCols);
    pageData[off + 2] = pageData[off + 3] = 255;
  }
  const irradianceData = packLayerVolume(litPages, (p) => p.irrad, stride, outInner, atlasCols, atlasRows, encodeIrrad, 0);
  const directionData = packLayerVolume(litPages, (p) => p.dir, dirStride, outDirInner, atlasCols, atlasRows, encodeDir, 128);
  const layerCount = NEON_BOUNCE.heights.length;
  const outIrradStride = outInner + 1, outDirStride = outDirInner + 1;
  const irradiance = make3DTexture(irradianceData, atlasCols * outIrradStride, atlasRows * outIrradStride, layerCount, 'Malibu neon bounce irradiance');
  const direction = make3DTexture(directionData, atlasCols * outDirStride, atlasRows * outDirStride, layerCount, 'Malibu neon bounce direction');
  const pages = makePageTexture(pageData, pageCols, pageRows);
  const textureBytes = pageData.byteLength + irradianceData.byteLength + directionData.byteLength;
  return {
    irradiance, direction, pages,
    pageGrid: new THREE.Vector4(minPageX, minPageZ, pageCols, pageRows),
    atlasInfo: new THREE.Vector4(atlasCols, atlasRows, outIrradStride, outDirStride),
    params: new THREE.Vector4(NEON_BOUNCE.pageMetres, NEON_BOUNCE.maxIrradiance, outInner, outDirInner),
    stats: { pageCount: litPages.length, textureBytes, bakeMs, innerCells: outInner, dirInnerCells: outDirInner },
    irradianceData, directionData, pageData,
    dispose() { irradiance.dispose(); direction.dispose(); pages.dispose(); },
  };
}

function* bakeNeonVolume(blocks: readonly Mass[], units: readonly ShopUnit[], options?: NeonBounceOptions): Generator<void, NeonBounceBake, void> {
  const startMs = performance.now();
  if (units.length === 0) return createEmptyBake(performance.now() - startMs);
  const blocksGrid = buildBlockGrid(blocks);
  const emitters = buildEmitters(blocksGrid, units, options?.includeBounce ?? true);
  if (emitters.length === 0) return createEmptyBake(performance.now() - startMs);
  const emitterGrid = buildEmitterGrid(emitters);
  const candidates = collectCandidatePages(emitters);

  const pm = NEON_BOUNCE.pageMetres, inner = NEON_BOUNCE.innerCells, stride = inner + 1;
  const dirStep = Math.max(1, Math.round(inner / NEON_BOUNCE.dirInnerCells));
  const dirStride = Math.floor(inner / dirStep) + 1, step = pm / inner;
  const layers = NEON_BOUNCE.heights, layerCount = layers.length;
  const directR = NEON_BOUNCE.reach, directR2 = directR * directR;
  const bounceR = NEON_BOUNCE.bounceReach, bounceR2 = bounceR * bounceR;
  const multiVisR2 = NEON_BOUNCE.multiVisDist * NEON_BOUNCE.multiVisDist;
  const r0Sq = NEON_BOUNCE.softening * NEON_BOUNCE.softening, eCell = NEON_BOUNCE.emitterCell;
  const litPages: BakedPage[] = [];

  for (let pIdx = 0; pIdx < candidates.length; pIdx++) {
    const candidate = candidates[pIdx];
    if (!candidate) continue;
    const [tx, tz] = candidate;
    const px0 = tx * pm, pz0 = tz * pm, px1 = px0 + pm, pz1 = pz0 + pm;
    const gx0 = Math.floor((px0 - directR) / eCell), gx1 = Math.floor((px1 + directR) / eCell);
    const gz0 = Math.floor((pz0 - directR) / eCell), gz1 = Math.floor((pz1 + directR) / eCell);
    const near: NeonEmitter[] = [];
    for (let gz = gz0; gz <= gz1; gz++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        const bucket = emitterGrid.get(cellHash(gx, gz));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const e = bucket[i];
          if (!e) continue;
          const lim = (e.bounce ? bounceR : directR) + (e.points.length > 1 ? 8 : 0);
          const dx = e.x < px0 ? px0 - e.x : e.x > px1 ? e.x - px1 : 0;
          const dz = e.z < pz0 ? pz0 - e.z : e.z > pz1 ? e.z - pz1 : 0;
          if (dx * dx + dz * dz < lim * lim) near.push(e);
        }
      }
    }
    if (near.length === 0) { yield; continue; }

    const irrad = new Float32Array(layerCount * stride * stride * 4);
    const dir = new Float32Array(layerCount * dirStride * dirStride * 4);
    let pageMax = 0;

    for (let lz = 0; lz < stride; lz++) {
      const wz = pz0 + lz * step, storeDirZ = lz % dirStep === 0, dzIdx = Math.floor(lz / dirStep);
      for (let lx = 0; lx < stride; lx++) {
        const wx = px0 + lx * step, storeDir = storeDirZ && lx % dirStep === 0, dxIdx = Math.floor(lx / dirStep);
        for (let ly = 0; ly < layerCount; ly++) {
          const wy = layers[ly] ?? 0.5;
          if (isInsideBlock(blocksGrid, wx, wy, wz)) continue;
          let sumR = 0, sumG = 0, sumB = 0, totalLuma = 0, bounceLuma = 0, dirX = 0, dirY = 0, dirZ = 0;

          for (let i = 0; i < near.length; i++) {
            const e = near[i];
            if (!e) continue;
            const cdx = wx - e.x, cdy = wy - e.y, cdz = wz - e.z;
            if (e.kind === 'street-bounce') { if (cdy <= 0.02) continue; }
            else if (e.kind === 'facade-bounce') { if (cdx * e.nx + cdz * e.nz <= 0.01) continue; }
            else if (e.kind === 'tube') { if (cdx * e.nx + cdz * e.nz < -0.55) continue; }
            else if (cdx * e.nx + cdz * e.nz < -0.95) continue;

            const maxR = e.bounce ? bounceR : directR, maxR2 = e.bounce ? bounceR2 : directR2;
            const roughR = maxR + (e.points.length > 1 ? 8 : 0);
            const cd2 = cdx * cdx + cdy * cdy + cdz * cdz;
            if (cd2 >= roughR * roughR) continue;
            const testEachSample = e.points.length === 1 || cd2 < multiVisR2;
            if (!testEachSample && !segmentVisible(blocksGrid, wx, wy, wz, e.x, e.y, e.z)) continue;

            const points = e.points;
            for (let s = 0; s < points.length; s++) {
              const pt = points[s];
              if (!pt) continue;
              const toEx = pt.x - wx, toEy = pt.y - wy, toEz = pt.z - wz;
              const d2 = toEx * toEx + toEy * toEy + toEz * toEz;
              if (d2 >= maxR2) continue;
              const d = Math.sqrt(d2), invD = d > 1e-5 ? 1 / d : 0;
              let emitWeight = 1;
              if (e.kind === 'street-bounce') { emitWeight = Math.max(0, -toEy * invD); if (emitWeight <= 0) continue; }
              else if (e.kind === 'facade-bounce') { emitWeight = Math.max(0, -(toEx * e.nx + toEz * e.nz) * invD); if (emitWeight <= 0) continue; }
              else if (e.kind === 'tube') emitWeight = NEON_BOUNCE.tubeFrontBias + (1 - NEON_BOUNCE.tubeFrontBias) * Math.max(0, -(toEx * e.nx + toEz * e.nz) * invD);
              if (testEachSample && !segmentVisible(blocksGrid, wx, wy, wz, pt.x, pt.y, pt.z)) continue;
              const cutoff = 1 - d2 / maxR2;
              const weight = e.power * emitWeight * (cutoff * cutoff) / (d2 + r0Sq);
              sumR += e.r * weight; sumG += e.g * weight; sumB += e.b * weight;
              const wLuma = e.luma * weight;
              totalLuma += wLuma;
              if (e.bounce) bounceLuma += wLuma;
              dirX += toEx * invD * wLuma; dirY += toEy * invD * wLuma; dirZ += toEz * invD * wLuma;
            }
          }

          if (totalLuma > 0) {
            const peak = Math.max(sumR, sumG, sumB);
            if (peak > pageMax) pageMax = peak;
            const outIdx = ((ly * stride + lz) * stride + lx) * 4;
            irrad[outIdx] = sumR; irrad[outIdx + 1] = sumG; irrad[outIdx + 2] = sumB;
            irrad[outIdx + 3] = Math.min(1, bounceLuma / totalLuma);
            if (storeDir) {
              const dIdx = ((ly * dirStride + dzIdx) * dirStride + dxIdx) * 4;
              dir[dIdx] = dirX / totalLuma; dir[dIdx + 1] = dirY / totalLuma; dir[dIdx + 2] = dirZ / totalLuma; dir[dIdx + 3] = 1;
            }
          }
        }
      }
    }
    if (pageMax > NEON_BOUNCE.pageThreshold) litPages.push({ tx, tz, irrad, dir });
    yield;
  }
  return litPages.length === 0 ? createEmptyBake(performance.now() - startMs) : packLitPages(litPages, stride, dirStride, performance.now() - startMs);
}

export function neonIrradiance(blocks: readonly Mass[], units: readonly ShopUnit[], options?: NeonBounceOptions): NeonBounceBake {
  const bake = bakeNeonVolume(blocks, units, options);
  let next = bake.next();
  while (!next.done) next = bake.next();
  return next.value;
}

function layerCoord(y: number): number {
  const [h0, h1, h2, h3] = NEON_BOUNCE.heights;
  if (y <= h0) return 0;
  if (y <= h1) return (y - h0) / (h1 - h0);
  if (y <= h2) return 1 + (y - h1) / (h2 - h1);
  if (y <= h3) return 2 + (y - h2) / (h3 - h2);
  return 3;
}

function trilinearSample(data: Uint8Array, w: number, h: number, d: number, px: number, py: number, pz: number): [number, number, number, number] {
  const x0 = Math.max(0, Math.min(w - 1, Math.floor(px))), y0 = Math.max(0, Math.min(h - 1, Math.floor(py)));
  const z0 = Math.max(0, Math.min(d - 1, Math.floor(pz)));
  const x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1), z1 = Math.min(d - 1, z0 + 1);
  const fx = Math.max(0, Math.min(1, px - x0)), fy = Math.max(0, Math.min(1, py - y0)), fz = Math.max(0, Math.min(1, pz - z0));
  const out: [number, number, number, number] = [0, 0, 0, 0];
  for (let c = 0; c < 4; c++) {
    const at = (x: number, y: number, z: number): number => (data[((z * h + y) * w + x) * 4 + c] ?? 0) / 255;
    const c0 = (at(x0, y0, z0) * (1 - fx) + at(x1, y0, z0) * fx) * (1 - fy) + (at(x0, y1, z0) * (1 - fx) + at(x1, y1, z0) * fx) * fy;
    const c1 = (at(x0, y0, z1) * (1 - fx) + at(x1, y0, z1) * fx) * (1 - fy) + (at(x0, y1, z1) * (1 - fx) + at(x1, y1, z1) * fx) * fy;
    out[c] = c0 * (1 - fz) + c1 * fz;
  }
  return out;
}

export function sampleNeonBounce(bake: NeonBounceBake, x: number, y: number, z: number, nx = 0, ny = 1, nz = 0): NeonSample {
  const zero: NeonSample = { irradiance: [0, 0, 0], bounceShare: 0, direction: [0, 0, 0], diffuse: [0, 0, 0] };
  const cols = bake.pageGrid.z, rows = bake.pageGrid.w;
  if (cols <= 0 || rows <= 0) return zero;
  const pm = bake.params.x, tx = Math.floor(x / pm), tz = Math.floor(z / pm);
  const px = tx - bake.pageGrid.x, pz = tz - bake.pageGrid.y;
  if (px < 0 || pz < 0 || px >= cols || pz >= rows) return zero;
  const pIdx = (pz * cols + px) * 4;
  if ((bake.pageData[pIdx + 2] ?? 0) < 128) return zero;
  const slotCol = bake.pageData[pIdx] ?? 0, slotRow = bake.pageData[pIdx + 1] ?? 0;
  const fx = (x - tx * pm) / pm, fz = (z - tz * pm) / pm, layer = layerCoord(y);
  const topAtten = 1 - THREE.MathUtils.smoothstep(y, NEON_BOUNCE.topFade[0], NEON_BOUNCE.topFade[1]);
  if (topAtten <= 0) return zero;

  const iStride = bake.atlasInfo.z, dStride = bake.atlasInfo.w;
  const irradTap = trilinearSample(
    bake.irradianceData, bake.atlasInfo.x * iStride, bake.atlasInfo.y * iStride, NEON_BOUNCE.heights.length,
    slotCol * iStride + fx * bake.params.z, slotRow * iStride + fz * bake.params.z, layer,
  );
  const dirTap = trilinearSample(
    bake.directionData, bake.atlasInfo.x * dStride, bake.atlasInfo.y * dStride, NEON_BOUNCE.heights.length,
    slotCol * dStride + fx * bake.params.w, slotRow * dStride + fz * bake.params.w, layer,
  );
  const scale = bake.params.y * topAtten;
  const ir: [number, number, number] = [irradTap[0] ** 2 * scale, irradTap[1] ** 2 * scale, irradTap[2] ** 2 * scale];
  const dx = Math.max(-1, Math.min(1, (dirTap[0] * 255 - 128) / 127));
  const dy = Math.max(-1, Math.min(1, (dirTap[1] * 255 - 128) / 127));
  const dz = Math.max(-1, Math.min(1, (dirTap[2] * 255 - 128) / 127));
  const dirLen = Math.min(1, Math.hypot(dx, dy, dz));
  const domX = dirLen > 0.001 ? dx / dirLen : 0, domY = dirLen > 0.001 ? dy / dirLen : 1, domZ = dirLen > 0.001 ? dz / dirLen : 0;
  const nLen = Math.hypot(nx, ny, nz);
  const ux = nLen > 1e-5 ? nx / nLen : 0, uy = nLen > 1e-5 ? ny / nLen : 1, uz = nLen > 1e-5 ? nz / nLen : 0;
  const facing = Math.max(0, ux * domX + uy * domY + uz * domZ);
  const wrap = Math.max(NEON_BOUNCE.ambientFloor, irradTap[3] * NEON_BOUNCE.bounceWrap);
  const weight = THREE.MathUtils.lerp(wrap, 1, THREE.MathUtils.lerp(1 - dirLen, facing, dirLen));
  return { irradiance: ir, bounceShare: irradTap[3], direction: [dx, dy, dz], diffuse: [ir[0] * weight, ir[1] * weight, ir[2] * weight] };
}

const DUMMY_IRRADIANCE = make3DTexture(new Uint8Array(4), 1, 1, 1, 'Neon bounce placeholder irradiance');
const DUMMY_DIRECTION = make3DTexture(new Uint8Array([128, 128, 128, 0]), 1, 1, 1, 'Neon bounce placeholder direction');
const DUMMY_PAGES = makePageTexture(new Uint8Array(4), 1, 1);

export const neonBounceUniforms = {
  uNeonIrradiance: { value: DUMMY_IRRADIANCE as THREE.Data3DTexture },
  uNeonDirection: { value: DUMMY_DIRECTION as THREE.Data3DTexture },
  uNeonPages: { value: DUMMY_PAGES as THREE.DataTexture },
  uNeonPageGrid: { value: new THREE.Vector4(0, 0, 0, 0) },
  uNeonAtlas: { value: new THREE.Vector4(1, 1, 1, 1) },
  uNeonParams: { value: new THREE.Vector4(NEON_BOUNCE.pageMetres, NEON_BOUNCE.maxIrradiance, 1, 1) },
  uNeonBounce: { value: 0 },
  uNeonWetness: { value: 0 },
};

let installedBake: NeonBounceBake | null = null;
let lastStats: NeonBounceStats | null = null;
export const getNeonBounceStats = (): NeonBounceStats | null => lastStats;

export function installNeonBounce(bake: NeonBounceBake): void {
  installedBake?.dispose();
  installedBake = bake;
  lastStats = bake.stats;
  neonBounceUniforms.uNeonBounce.value = 0;
  neonBounceUniforms.uNeonIrradiance.value = bake.irradiance;
  neonBounceUniforms.uNeonDirection.value = bake.direction;
  neonBounceUniforms.uNeonPages.value = bake.pages;
  neonBounceUniforms.uNeonPageGrid.value.copy(bake.pageGrid);
  neonBounceUniforms.uNeonAtlas.value.copy(bake.atlasInfo);
  neonBounceUniforms.uNeonParams.value.copy(bake.params);
}

export function clearNeonBounce(): void {
  installedBake?.dispose();
  installedBake = null;
  lastStats = null;
  neonBounceUniforms.uNeonIrradiance.value = DUMMY_IRRADIANCE;
  neonBounceUniforms.uNeonDirection.value = DUMMY_DIRECTION;
  neonBounceUniforms.uNeonPages.value = DUMMY_PAGES;
  neonBounceUniforms.uNeonPageGrid.value.set(0, 0, 0, 0);
  neonBounceUniforms.uNeonAtlas.value.set(1, 1, 1, 1);
  neonBounceUniforms.uNeonParams.value.set(NEON_BOUNCE.pageMetres, NEON_BOUNCE.maxIrradiance, 1, 1);
  neonBounceUniforms.uNeonBounce.value = 0;
}

export function setNeonBounceStrength(amount: number): void {
  neonBounceUniforms.uNeonBounce.value = Math.max(0, Math.min(1, amount));
}

export function setNeonBounceWetness(amount: number): void {
  neonBounceUniforms.uNeonWetness.value = Math.max(0, Math.min(1, amount));
}

export function bakeNeonBounce(blocks: readonly Mass[], units: readonly ShopUnit[], options?: NeonBounceOptions): NeonBounceBake {
  const baked = neonIrradiance(blocks, units, options);
  installNeonBounce(baked);
  return baked;
}

export async function bakeNeonBounceInSlices(
  blocks: readonly Mass[],
  units: readonly ShopUnit[],
  shouldContinue?: () => boolean,
  options?: NeonBounceOptions,
): Promise<NeonBounceBake | null> {
  await new Promise<void>((resume) => setTimeout(resume, 0));
  if (shouldContinue && !shouldContinue()) return null;
  const bake = bakeNeonVolume(blocks, units, options);
  let next = bake.next();
  while (!next.done) {
    if (shouldContinue && !shouldContinue()) return null;
    const end = performance.now() + NEON_BOUNCE.sliceMs;
    do next = bake.next(); while (!next.done && performance.now() < end);
    if (!next.done) await new Promise<void>((resume) => setTimeout(resume, 0));
  }
  if (shouldContinue && !shouldContinue()) {
    next.value.dispose();
    return null;
  }
  installNeonBounce(next.value);
  return next.value;
}
