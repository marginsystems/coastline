import * as THREE from 'three';
import type { DoorPanelBounds } from './open-world/fleet-doors.ts';

interface ClipVertex {
  readonly px: number;
  readonly py: number;
  readonly pz: number;
  readonly data: readonly number[];
}

interface ClipPlane {
  readonly evalDist: (v: ClipVertex) => number;
}

interface CarriedAttribute {
  readonly name: string;
  readonly source: THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
  readonly offset: number;
  readonly itemSize: number;
  readonly unit: boolean;
}

type TriBuf = number[][];

function carriedAttributes(geometry: THREE.BufferGeometry): CarriedAttribute[] {
  const carried: CarriedAttribute[] = [];
  let offset = 0;
  for (const [name, source] of Object.entries(geometry.attributes)) {
    if (name === 'position') continue;
    carried.push({ name, source, offset, itemSize: source.itemSize, unit: name === 'normal' });
    offset += source.itemSize;
  }
  return carried;
}

function lerpVertex(a: ClipVertex, b: ClipVertex, t: number, carried: readonly CarriedAttribute[]): ClipVertex {
  const data = a.data.map((value, i) => value + ((b.data[i] ?? value) - value) * t);
  for (const attribute of carried) {
    if (!attribute.unit) continue;
    const o = attribute.offset;
    const len = Math.hypot(data[o] ?? 0, data[o + 1] ?? 0, data[o + 2] ?? 0);
    if (len <= 1e-6) continue;
    for (let k = 0; k < 3; k++) data[o + k] = (data[o + k] ?? 0) / len;
  }
  return {
    px: a.px + (b.px - a.px) * t,
    py: a.py + (b.py - a.py) * t,
    pz: a.pz + (b.pz - a.pz) * t,
    data,
  };
}

function pushPoly(buf: TriBuf, poly: readonly ClipVertex[]): void {
  const v0 = poly[0];
  if (!v0 || poly.length < 3) return;
  for (let i = 1; i + 1 < poly.length; i++) {
    const v1 = poly[i];
    const v2 = poly[i + 1];
    if (!v1 || !v2) continue;
    buf.push([v0.px, v0.py, v0.pz, ...v0.data], [v1.px, v1.py, v1.pz, ...v1.data], [v2.px, v2.py, v2.pz, ...v2.data]);
  }
}

function splitPolygonByPlane(
  poly: readonly ClipVertex[],
  plane: ClipPlane,
  carried: readonly CarriedAttribute[],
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
      const mid = lerpVertex(a, b, Math.max(0, Math.min(1, t)), carried);
      inside.push(mid);
      outside.push(mid);
    }
  }
  return { inside, outside };
}

function buildGeometry(buf: TriBuf, carried: readonly CarriedAttribute[]): THREE.BufferGeometry | null {
  if (buf.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  const position = new Float32Array(buf.length * 3);
  buf.forEach((vertex, i) => position.set([vertex[0] ?? 0, vertex[1] ?? 0, vertex[2] ?? 0], i * 3));
  geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  for (const attribute of carried) {
    const values = new Float32Array(buf.length * attribute.itemSize);
    buf.forEach((vertex, i) => {
      for (let k = 0; k < attribute.itemSize; k++) values[i * attribute.itemSize + k] = vertex[3 + attribute.offset + k] ?? 0;
    });
    geo.setAttribute(attribute.name, new THREE.Float32BufferAttribute(values, attribute.itemSize));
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
  const index = geometry.index;
  const carried = carriedAttributes(geometry);

  const planes: readonly ClipPlane[] = [
    { evalDist: (v) => v.px - bounds.side },
    { evalDist: (v) => v.py - bounds.sill },
    { evalDist: (v) => bounds.roof - v.py },
    { evalDist: (v) => v.pz - bounds.rear },
    { evalDist: (v) => bounds.front - v.pz },
  ];

  const readVert = (idx: number): ClipVertex => {
    const data: number[] = [];
    for (const attribute of carried) {
      for (let k = 0; k < attribute.itemSize; k++) data.push(attribute.source.getComponent(idx, k));
    }
    return { px: pos.getX(idx), py: pos.getY(idx), pz: pos.getZ(idx), data };
  };

  const doorBuf: TriBuf = [];
  const restBuf: TriBuf = [];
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
      pushPoly(restBuf, [va, vb, vc]);
      continue;
    }
    if (allIn) {
      pushPoly(doorBuf, [va, vb, vc]);
      continue;
    }

    let current: ClipVertex[] = [va, vb, vc];
    for (const plane of planes) {
      if (current.length < 3) break;
      const split = splitPolygonByPlane(current, plane, carried);
      if (split.outside.length >= 3) pushPoly(restBuf, split.outside);
      current = split.inside;
    }
    if (current.length >= 3) pushPoly(doorBuf, current);
  }

  if (doorBuf.length === 0) return { door: null, rest: geometry };
  return {
    door: buildGeometry(doorBuf, carried),
    rest: buildGeometry(restBuf, carried),
  };
}
