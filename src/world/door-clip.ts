import * as THREE from 'three';
import type { DoorPanelBounds } from './open-world/fleet-doors.ts';

interface ClipVertex {
  readonly px: number;
  readonly py: number;
  readonly pz: number;
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly u: number;
  readonly v: number;
}

interface ClipPlane {
  readonly evalDist: (v: ClipVertex) => number;
}

interface TriBuf {
  readonly pos: number[];
  readonly norm: number[];
  readonly uv: number[];
}

function lerpVertex(a: ClipVertex, b: ClipVertex, t: number): ClipVertex {
  let nx = a.nx + (b.nx - a.nx) * t;
  let ny = a.ny + (b.ny - a.ny) * t;
  let nz = a.nz + (b.nz - a.nz) * t;
  const len = Math.hypot(nx, ny, nz);
  if (len > 1e-6) {
    nx /= len;
    ny /= len;
    nz /= len;
  }
  return {
    px: a.px + (b.px - a.px) * t,
    py: a.py + (b.py - a.py) * t,
    pz: a.pz + (b.pz - a.pz) * t,
    nx,
    ny,
    nz,
    u: a.u + (b.u - a.u) * t,
    v: a.v + (b.v - a.v) * t,
  };
}

function pushPoly(buf: TriBuf, poly: readonly ClipVertex[], hasNorm: boolean, hasUv: boolean): void {
  const v0 = poly[0];
  if (!v0 || poly.length < 3) return;
  for (let i = 1; i + 1 < poly.length; i++) {
    const v1 = poly[i];
    const v2 = poly[i + 1];
    if (!v1 || !v2) continue;
    buf.pos.push(v0.px, v0.py, v0.pz, v1.px, v1.py, v1.pz, v2.px, v2.py, v2.pz);
    if (hasNorm) buf.norm.push(v0.nx, v0.ny, v0.nz, v1.nx, v1.ny, v1.nz, v2.nx, v2.ny, v2.nz);
    if (hasUv) buf.uv.push(v0.u, v0.v, v1.u, v1.v, v2.u, v2.v);
  }
}

function splitPolygonByPlane(
  poly: readonly ClipVertex[],
  plane: ClipPlane,
): { readonly inside: ClipVertex[]; readonly outside: ClipVertex[] } {
  const inside: ClipVertex[] = [];
  const outside: ClipVertex[] = [];
  const count = poly.length;
  for (let i = 0; i < count; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % count];
    if (!a || !b) continue;
    const da = plane.evalDist(a);
    const db = plane.evalDist(b);
    const aIn = da >= 0;
    const bIn = db >= 0;
    if (aIn) inside.push(a);
    else outside.push(a);
    if (aIn !== bIn) {
      const denom = da - db;
      const t = Math.abs(denom) > 1e-8 ? da / denom : 0.5;
      const mid = lerpVertex(a, b, Math.max(0, Math.min(1, t)));
      inside.push(mid);
      outside.push(mid);
    }
  }
  return { inside, outside };
}

function buildGeometry(buf: TriBuf, hasNorm: boolean, hasUv: boolean): THREE.BufferGeometry | null {
  if (buf.pos.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(buf.pos, 3));
  if (hasNorm && buf.norm.length === buf.pos.length) {
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(buf.norm, 3));
  }
  if (hasUv && buf.uv.length * 3 === buf.pos.length * 2) {
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uv, 2));
  }
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

export function clipDriverDoorGeometry(
  geometry: THREE.BufferGeometry,
  bounds: DoorPanelBounds,
): { readonly door: THREE.BufferGeometry | null; readonly rest: THREE.BufferGeometry | null } {
  const pos = geometry.getAttribute('position');
  if (!pos) return { door: null, rest: geometry };
  const norm = geometry.getAttribute('normal');
  const uv = geometry.getAttribute('uv');
  const index = geometry.index;
  const hasNorm = Boolean(norm);
  const hasUv = Boolean(uv);

  const planes: readonly ClipPlane[] = [
    { evalDist: (v) => v.px - bounds.side },
    { evalDist: (v) => v.py - bounds.sill },
    { evalDist: (v) => bounds.roof - v.py },
    { evalDist: (v) => v.pz - bounds.rear },
    { evalDist: (v) => bounds.front - v.pz },
  ];

  const readVert = (idx: number): ClipVertex => ({
    px: pos.getX(idx),
    py: pos.getY(idx),
    pz: pos.getZ(idx),
    nx: norm ? norm.getX(idx) : 0,
    ny: norm ? norm.getY(idx) : 1,
    nz: norm ? norm.getZ(idx) : 0,
    u: uv ? uv.getX(idx) : 0,
    v: uv ? uv.getY(idx) : 0,
  });

  const doorBuf: TriBuf = { pos: [], norm: [], uv: [] };
  const restBuf: TriBuf = { pos: [], norm: [], uv: [] };
  const triCount = index ? index.count : pos.count;

  for (let i = 0; i + 2 < triCount; i += 3) {
    const ia = index ? index.getX(i) : i;
    const ib = index ? index.getX(i + 1) : i + 1;
    const ic = index ? index.getX(i + 2) : i + 2;
    const va = readVert(ia);
    const vb = readVert(ib);
    const vc = readVert(ic);

    let allOut = false;
    let allIn = true;
    for (const plane of planes) {
      const da = plane.evalDist(va);
      const db = plane.evalDist(vb);
      const dc = plane.evalDist(vc);
      if (da <= 0 && db <= 0 && dc <= 0) {
        allOut = true;
        break;
      }
      if (da < 0 || db < 0 || dc < 0) allIn = false;
    }

    if (allOut) {
      pushPoly(restBuf, [va, vb, vc], hasNorm, hasUv);
      continue;
    }
    if (allIn) {
      pushPoly(doorBuf, [va, vb, vc], hasNorm, hasUv);
      continue;
    }

    let current: ClipVertex[] = [va, vb, vc];
    for (const plane of planes) {
      if (current.length < 3) break;
      const split = splitPolygonByPlane(current, plane);
      if (split.outside.length >= 3) pushPoly(restBuf, split.outside, hasNorm, hasUv);
      current = split.inside;
    }
    if (current.length >= 3) pushPoly(doorBuf, current, hasNorm, hasUv);
  }

  if (doorBuf.pos.length === 0) return { door: null, rest: geometry };
  return {
    door: buildGeometry(doorBuf, hasNorm, hasUv),
    rest: buildGeometry(restBuf, hasNorm, hasUv),
  };
}
