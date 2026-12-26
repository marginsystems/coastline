import * as THREE from 'three';

export const SKIN = {
  plain: 0, stucco: 1, lap: 2, shingle: 3, barrel: 4, seam: 5, brick: 6, batten: 7, panel: 8, gravel: 9, plank: 10, leaf: 11, glass: 12, glow: 13,
} as const;

export const COAT = { fixed: 0, wall: 1, roof: 2, accent: 3 } as const;

export interface Skin {
  readonly skin: keyof typeof SKIN;
  readonly coat?: keyof typeof COAT;
  readonly tint?: number;
}

export type Face = 'front' | 'back' | 'left' | 'right';

export const FACES: readonly Face[] = ['front', 'back', 'left', 'right'];

export interface WallCutout {
  readonly face: Face;
  readonly h0: number;
  readonly h1: number;
  readonly y0: number;
  readonly y1: number;
}

export interface Footprint {
  readonly u0: number;
  readonly u1: number;
  readonly back: number;
  readonly front: number;
}

export interface DraftWindow {
  readonly face: Face;
  readonly u: number;
  readonly y: number;
  readonly w: number;
  readonly width: number;
  readonly height: number;
  readonly grid: readonly [columns: number, rows: number];
}

export type Spot = readonly [u: number, y: number, w: number];
type Uv = readonly [number, number];

export interface ShellPoint {
  readonly at: Spot;
  readonly normal: readonly [number, number, number];
  readonly mark: Uv;
  readonly tint: readonly [number, number, number];
}

const DRAFT = { initialVertices: 384, white: 0xffffff, roofThickness: 0.16, foundation: -0.45, frame: 0.09, glassInset: 0.03, frameDepth: 0.08, lowPitch: 1e-4, thin: 0.02, thinFromAfar: 0.2 } as const;

const colour = new THREE.Color();

class DraftChannel {
  private values: Float32Array;
  private length = 0;
  private readonly size: 2 | 3 | 4;

  constructor(size: 2 | 3 | 4) {
    this.size = size;
    this.values = new Float32Array(size * DRAFT.initialVertices);
  }

  push(x: number, y: number, z = 0, w = 0): void {
    if (this.length === this.values.length) {
      const larger = new Float32Array(this.length * 2);
      larger.set(this.values);
      this.values = larger;
    }
    this.values[this.length++] = x;
    this.values[this.length++] = y;
    if (this.size >= 3) this.values[this.length++] = z;
    if (this.size === 4) this.values[this.length++] = w;
  }

  attribute(): THREE.Float32BufferAttribute {
    return new THREE.Float32BufferAttribute(this.values.subarray(0, this.length), this.size);
  }
}

export function createDraft(mirrored = false, afar = false, smallest: number = DRAFT.lowPitch) {
  const thin = afar ? DRAFT.thinFromAfar : DRAFT.thin;
  const positions = new DraftChannel(3), normals = new DraftChannel(3), uvs = new DraftChannel(2);
  const colours = new DraftChannel(3), skins = new DraftChannel(4);
  const flip = mirrored ? -1 : 1;
  const windows: DraftWindow[] = [];
  let panes = 0;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();

  const normal = new THREE.Vector3(), side = new THREE.Vector3();
  const second = mirrored ? 2 : 1, third = mirrored ? 1 : 2;

  const triangle = (spots: readonly [Spot, Spot, Spot], marks: readonly [Uv, Uv, Uv], style: Skin, pane: Uv = [0, 0]): void => {
    const p = spots[0], q = spots[second], r = spots[third];
    a.set(p[0] * flip, p[1], p[2]);
    b.set(q[0] * flip, q[1], q[2]);
    c.set(r[0] * flip, r[1], r[2]);
    normal.subVectors(b, a).cross(side.subVectors(c, a));
    if (normal.lengthSq() < smallest) return;
    normal.normalize();
    colour.set(style.tint ?? DRAFT.white);
    const skin = SKIN[style.skin], coat = style.skin === 'glass' ? panes : COAT[style.coat ?? 'fixed'];
    positions.push(a.x, a.y, a.z);
    positions.push(b.x, b.y, b.z);
    positions.push(c.x, c.y, c.z);
    uvs.push(marks[0][0], marks[0][1]);
    uvs.push(marks[second][0], marks[second][1]);
    uvs.push(marks[third][0], marks[third][1]);
    for (let i = 0; i < 3; i++) {
      normals.push(normal.x, normal.y, normal.z);
      colours.push(colour.r, colour.g, colour.b);
      skins.push(skin, coat, pane[0], pane[1]);
    }
  };

  const quad = (spots: readonly [Spot, Spot, Spot, Spot], marks: readonly [Uv, Uv, Uv, Uv], style: Skin, pane?: Uv): void => {
    triangle([spots[0], spots[1], spots[2]], [marks[0], marks[1], marks[2]], style, pane);
    triangle([spots[0], spots[2], spots[3]], [marks[0], marks[2], marks[3]], style, pane);
  };

  const shellVertex = ({ at, normal, mark, tint }: ShellPoint, skin: number): void => {
    positions.push(at[0], at[1], at[2]);
    normals.push(normal[0], normal[1], normal[2]);
    uvs.push(mark[0], mark[1]);
    colours.push(tint[0], tint[1], tint[2]);
    skins.push(skin, COAT.fixed, 0, 0);
  };

  const shell = (points: readonly ShellPoint[], faces: readonly (readonly [number, number, number])[], skin: keyof typeof SKIN): void => {
    for (const face of faces) {
      const p = points[face[0]], q = points[face[1]], r = points[face[2]];
      if (!p || !q || !r) continue;
      a.fromArray(p.at);
      b.fromArray(q.at).sub(a);
      c.fromArray(r.at).sub(a);
      const { x, y, z } = b.cross(c);
      const outward = p.normal[0] * x + p.normal[1] * y + p.normal[2] * z
        + q.normal[0] * x + q.normal[1] * y + q.normal[2] * z
        + r.normal[0] * x + r.normal[1] * y + r.normal[2] * z;
      shellVertex(p, SKIN[skin]);
      shellVertex(outward < 0 ? r : q, SKIN[skin]);
      shellVertex(outward < 0 ? q : r, SKIN[skin]);
    }
  };

  const frame = ({ u0, u1, back, front }: Footprint, face: Face) => {
    const at = (h: number, y: number, out: number): Spot => face === 'front' ? [(u0 + u1) / 2 + h, y, front + out]
      : face === 'back' ? [(u0 + u1) / 2 - h, y, back - out]
        : face === 'right' ? [u1 + out, y, (back + front) / 2 - h] : [u0 - out, y, (back + front) / 2 + h];
    return { at, span: face === 'front' || face === 'back' ? u1 - u0 : front - back };
  };

  const plate = (on: Footprint, face: Face, h0: number, h1: number, y0: number, y1: number, inner: number, outer: number, style: Skin): void => {
    const { at } = frame(on, face), deep = outer - inner;
    quad([at(h0, y0, outer), at(h1, y0, outer), at(h1, y1, outer), at(h0, y1, outer)], [[h0, y0], [h1, y0], [h1, y1], [h0, y1]], style);
    if (deep < thin) return;
    quad([at(h0, y1, outer), at(h1, y1, outer), at(h1, y1, inner), at(h0, y1, inner)], [[h0, 0], [h1, 0], [h1, deep], [h0, deep]], style);
    quad([at(h0, y0, inner), at(h1, y0, inner), at(h1, y0, outer), at(h0, y0, outer)], [[h0, 0], [h1, 0], [h1, deep], [h0, deep]], style);
    quad([at(h0, y0, inner), at(h0, y0, outer), at(h0, y1, outer), at(h0, y1, inner)], [[0, y0], [deep, y0], [deep, y1], [0, y1]], style);
    quad([at(h1, y0, outer), at(h1, y0, inner), at(h1, y1, inner), at(h1, y1, outer)], [[0, y0], [deep, y0], [deep, y1], [0, y1]], style);
  };

  const box = (on: Footprint, y0: number, y1: number, style: Skin, lid: Skin | null = style, faces = FACES, floor = y0 > 0.05): void => {
    for (const face of faces) {
      const half = frame(on, face).span / 2;
      plate(on, face, -half, half, y0, y1, 0, 0, style);
    }
    const { u0, u1, back, front } = on;
    if (lid) quad([[u0, y1, front], [u1, y1, front], [u1, y1, back], [u0, y1, back]], [[u0, front], [u1, front], [u1, back], [u0, back]], lid);
    if (floor) quad([[u0, y0, back], [u1, y0, back], [u1, y0, front], [u0, y0, front]], [[u0, back], [u1, back], [u1, front], [u0, front]], style);
  };

  const slab = (low0: Spot, low1: Spot, high1: Spot, high0: Spot, tiles: Skin, trim: Skin): void => {
    const run = Math.hypot(low1[0] - low0[0], low1[2] - low0[2]), rise = Math.hypot(high0[0] - low0[0], high0[1] - low0[1], high0[2] - low0[2]);
    quad([low0, low1, high1, high0], [[0, 0], [run, 0], [run, rise], [0, rise]], tiles);
    const under = (spot: Spot): Spot => [spot[0], spot[1] - DRAFT.roofThickness, spot[2]];
    const edge = (from: Spot, to: Spot): void => quad([under(from), under(to), to, from], [[0, 0], [1, 0], [1, 0.1], [0, 0.1]], trim);
    edge(low0, low1);
    edge(low1, high1);
    edge(high0, low0);
    edge(high1, high0);
    quad([under(high0), under(high1), under(low1), under(low0)], [[0, 0], [run, 0], [run, rise], [0, rise]], trim);
  };

  const gable = (on: Footprint, base: number, rise: number, ridge: 'across' | 'deep', eave: number, walls: Skin, tiles: Skin, trim: Skin, right = eave): void => {
    const { u0, u1, back, front } = on;
    const lift = DRAFT.roofThickness;
    if (ridge === 'across') {
      const mid = (back + front) / 2, pitch = rise / (front - mid), drop = eave * pitch, l = u0 - eave, r = u1 + eave;
      slab([l, base + lift - drop, front + eave], [r, base + lift - drop, front + eave], [r, base + lift + rise, mid], [l, base + lift + rise, mid], tiles, trim);
      slab([r, base + lift - drop, back - eave], [l, base + lift - drop, back - eave], [l, base + lift + rise, mid], [r, base + lift + rise, mid], tiles, trim);
      triangle([[u1, base, front], [u1, base, back], [u1, base + rise, mid]], [[0, base], [front - back, base], [(front - back) / 2, base + rise]], walls);
      triangle([[u0, base, back], [u0, base, front], [u0, base + rise, mid]], [[0, base], [front - back, base], [(front - back) / 2, base + rise]], walls);
      return;
    }
    const mid = (u0 + u1) / 2, pitch = rise / (u1 - mid), drop = eave * pitch, f = front + eave, k = back - eave;
    slab([u1 + right, base + lift - right * pitch, f], [u1 + right, base + lift - right * pitch, k], [mid, base + lift + rise, k], [mid, base + lift + rise, f], tiles, trim);
    slab([u0 - eave, base + lift - drop, k], [u0 - eave, base + lift - drop, f], [mid, base + lift + rise, f], [mid, base + lift + rise, k], tiles, trim);
    triangle([[u0, base, front], [u1, base, front], [mid, base + rise, front]], [[u0, base], [u1, base], [mid, base + rise]], walls);
    triangle([[u1, base, back], [u0, base, back], [mid, base + rise, back]], [[u0, base], [u1, base], [mid, base + rise]], walls);
  };

  const hip = (on: Footprint, base: number, rise: number, eave: number, tiles: Skin, trim: Skin): void => {
    const u0 = on.u0 - eave, u1 = on.u1 + eave, back = on.back - eave, front = on.front + eave, thick = DRAFT.roofThickness;
    const low = base + 0.02, foot = low + thick, top = foot + rise, inset = Math.min(u1 - u0, front - back) / 2;
    box({ u0, u1, back, front }, low, foot, trim);
    const wide = u1 - u0 >= front - back;
    const p: Spot = wide ? [u0 + inset, top, (back + front) / 2] : [(u0 + u1) / 2, top, back + inset];
    const q: Spot = wide ? [u1 - inset, top, (back + front) / 2] : [(u0 + u1) / 2, top, front - inset];
    const corners = { lf: [u0, foot, front] as Spot, rf: [u1, foot, front] as Spot, rb: [u1, foot, back] as Spot, lb: [u0, foot, back] as Spot };
    const slope = Math.hypot(inset, rise);
    const side = (from: Spot, to: Spot, over1: Spot, over0: Spot): void => {
      const run = Math.hypot(to[0] - from[0], to[2] - from[2]);
      quad([from, to, over1, over0], [[0, 0], [run, 0], [run - inset, slope], [inset, slope]], tiles);
    };
    if (wide) {
      side(corners.lf, corners.rf, q, p);
      side(corners.rf, corners.rb, q, q);
      side(corners.rb, corners.lb, p, q);
      side(corners.lb, corners.lf, p, p);
    } else {
      side(corners.lf, corners.rf, q, q);
      side(corners.rf, corners.rb, p, q);
      side(corners.rb, corners.lb, p, p);
      side(corners.lb, corners.lf, q, p);
    }
  };

  const shed = (on: Footprint, base: number, rise: number, high: 'left' | 'right', eave: number, walls: Skin, tiles: Skin, trim: Skin): void => {
    const { u0, u1, back, front } = on, pitch = rise / (u1 - u0), lift = DRAFT.roofThickness;
    const level = (u: number): number => base + (high === 'right' ? u - u0 : u1 - u) * pitch;
    const l = u0 - eave, r = u1 + eave, f = front + eave, k = back - eave;
    const left: readonly [Spot, Spot] = [[l, level(l) + lift, k], [l, level(l) + lift, f]], right: readonly [Spot, Spot] = [[r, level(r) + lift, f], [r, level(r) + lift, k]];
    if (high === 'right') slab(left[0], left[1], right[0], right[1], tiles, trim);
    else slab(right[0], right[1], left[0], left[1], tiles, trim);
    const tall = high === 'right' ? u1 : u0, low = high === 'right' ? u0 : u1;
    const fore: [Spot, Spot, Spot] = high === 'right' ? [[low, base, front], [tall, base, front], [tall, base + rise, front]] : [[tall, base, front], [low, base, front], [tall, base + rise, front]];
    const rear: [Spot, Spot, Spot] = high === 'right' ? [[tall, base, back], [low, base, back], [tall, base + rise, back]] : [[low, base, back], [tall, base, back], [tall, base + rise, back]];
    const mark = ([u, y]: Spot): Uv => [u, y];
    triangle(fore, [mark(fore[0]), mark(fore[1]), mark(fore[2])], walls);
    triangle(rear, [mark(rear[0]), mark(rear[1]), mark(rear[2])], walls);
    plate(on, high, -(front - back) / 2, (front - back) / 2, base, base + rise, 0, 0, walls);
  };

  const flat = (on: Footprint, base: number, parapet: number, trim: Skin, deck: Skin, frontFrom = on.u0 - 0.06): void => {
    const { u0, u1, back, front } = on, t = 0.22, out = 0.06;
    quad([[u0, base + 0.03, front], [u1, base + 0.03, front], [u1, base + 0.03, back], [u0, base + 0.03, back]], [[u0, front], [u1, front], [u1, back], [u0, back]], deck);
    box({ u0: frontFrom, u1: u1 + out, back: front - t, front: front + out }, base - 0.04, base + parapet, trim);
    box({ u0: u0 - out, u1: u1 + out, back: back - out, front: back + t }, base - 0.04, base + parapet, trim);
    box({ u0: u0 - out, u1: u0 + t, back: back + t, front: front - t }, base - 0.04, base + parapet, trim);
    box({ u0: u1 - t, u1: u1 + out, back: back + t, front: front - t }, base - 0.04, base + parapet, trim);
  };

  const pane = (on: Footprint, face: Face, h: number, y: number, width: number, height: number, trim: Skin, grid: Uv = [2, 2], shutters: Skin | null = null): void => {
    const { at } = frame(on, face), x0 = h - width / 2, x1 = h + width / 2, y0 = y - height / 2, y1 = y + height / 2;
    const { frame: f, frameDepth: out, glassInset } = DRAFT;
    panes++;
    const [u, , w] = at(h, y, glassInset);
    windows.push({ face, u, y, w, width, height, grid });
    quad([at(x0, y0, glassInset), at(x1, y0, glassInset), at(x1, y1, glassInset), at(x0, y1, glassInset)], [[0, 0], [1, 0], [1, 1], [0, 1]], { skin: 'glass', tint: trim.tint ?? DRAFT.white }, grid);
    plate(on, face, x0 - f, x0, y0 - f, y1 + f, 0, out, trim);
    plate(on, face, x1, x1 + f, y0 - f, y1 + f, 0, out, trim);
    plate(on, face, x0, x1, y1, y1 + f, 0, out, trim);
    plate(on, face, x0 - f * 1.6, x1 + f * 1.6, y0 - f * 1.4, y0, 0, out * 1.9, trim);
    if (!shutters) return;
    const leaf = Math.min(0.5, width * 0.36);
    plate(on, face, x0 - f - leaf, x0 - f, y0, y1, 0, out * 0.8, shutters);
    plate(on, face, x1 + f, x1 + f + leaf, y0, y1, 0, out * 0.8, shutters);
  };

  const door = (on: Footprint, face: Face, h: number, trim: Skin, leaf: Skin, step = 0.16, stoop = true): void => {
    const half = 0.52, top = step + 2.12;
    if (stoop) plate(on, face, h - 1.1, h + 1.1, -0.3, step, 0, 1.05, { skin: 'gravel', tint: 0xbfb8aa });
    if (afar) plate(on, face, h - half, h + half, step, top, 0, 0.06, leaf);
    plate(on, face, h - half - 0.13, h - half, step, top + 0.13, 0, 0.12, trim);
    plate(on, face, h + half, h + half + 0.13, step, top + 0.13, 0, 0.12, trim);
    plate(on, face, h - half, h + half, top, top + 0.13, 0, 0.12, trim);
    if (afar) plate(on, face, h + half - 0.16, h + half - 0.08, step + 0.95, step + 1.12, 0.06, 0.13, { skin: 'plain', tint: 0x4a4339 });
    plate(on, face, h + half + 0.3, h + half + 0.46, step + 1.6, step + 1.9, 0, 0.14, { skin: 'glow', tint: 0xffd9a0 });
  };

  const garageDoor = (on: Footprint, trim: Skin, leaf: Skin, width = 4.4, height = 2.25): void => {
    if (afar) plate(on, 'front', -width / 2, width / 2, 0.02, height, 0, 0.04, leaf);
    plate(on, 'front', -width / 2 - 0.16, -width / 2, 0, height + 0.16, 0, 0.1, trim);
    plate(on, 'front', width / 2, width / 2 + 0.16, 0, height + 0.16, 0, 0.1, trim);
    plate(on, 'front', -width / 2, width / 2, height, height + 0.16, 0, 0.1, trim);
  };

  const post = (u: number, w: number, y0: number, y1: number, size: number, style: Skin): void =>
    box({ u0: u - size / 2, u1: u + size / 2, back: w - size / 2, front: w + size / 2 }, y0, y1, style);

  const walls = (on: Footprint, height: number, style: Skin, cutouts: readonly WallCutout[] = [], skipFaces: readonly Face[] = []): void => {
    if (afar || (cutouts.length === 0 && skipFaces.length === 0)) {
      box(on, DRAFT.foundation, height, style);
      return;
    }
    const skip = new Set<Face>(skipFaces);
    for (const face of FACES) {
      if (skip.has(face)) continue;
      const half = frame(on, face).span / 2;
      const ops = cutouts.filter((c) => c.face === face).sort((a, b) => a.h0 - b.h0);
      if (ops.length === 0) {
        plate(on, face, -half, half, DRAFT.foundation, height, 0, 0, style);
        continue;
      }
      let cursor = -half;
      for (const op of ops) {
        const lo = Math.max(cursor, op.h0);
        const hi = Math.min(half, op.h1);
        if (lo > cursor + 0.02) plate(on, face, cursor, lo, DRAFT.foundation, height, 0, 0, style);
        if (hi > lo + 0.02) {
          if (op.y0 > DRAFT.foundation + 0.02) plate(on, face, lo, hi, DRAFT.foundation, op.y0, 0, 0, style);
          if (height > op.y1 + 0.02) plate(on, face, lo, hi, op.y1, height, 0, 0, style);
          const { at } = frame(on, face);
          const d = 0.24;
          quad([at(lo, op.y0, 0), at(lo, op.y0, -d), at(lo, op.y1, -d), at(lo, op.y1, 0)], [[0, op.y0], [d, op.y0], [d, op.y1], [0, op.y1]], style);
          quad([at(hi, op.y0, -d), at(hi, op.y0, 0), at(hi, op.y1, 0), at(hi, op.y1, -d)], [[0, op.y0], [d, op.y0], [d, op.y1], [0, op.y1]], style);
          quad([at(lo, op.y1, -d), at(hi, op.y1, -d), at(hi, op.y1, 0), at(lo, op.y1, 0)], [[lo, 0], [hi, 0], [hi, d], [lo, d]], style);
          cursor = hi;
        }
      }
      if (half > cursor + 0.02) plate(on, face, cursor, half, DRAFT.foundation, height, 0, 0, style);
    }
    const { u0, u1, back, front } = on;
    quad([[u0, height, front], [u1, height, front], [u1, height, back], [u0, height, back]], [[u0, front], [u1, front], [u1, back], [u0, back]], style);
  };

  const geometry = (): THREE.BufferGeometry => {
    const result = new THREE.BufferGeometry();
    result.setAttribute('position', positions.attribute());
    result.setAttribute('normal', normals.attribute());
    result.setAttribute('uv', uvs.attribute());
    result.setAttribute('color', colours.attribute());
    result.setAttribute('aSkin', skins.attribute());
    result.computeBoundingSphere();
    result.computeBoundingBox();
    return result;
  };

  return { triangle, quad, shell, plate, box, slab, gable, hip, shed, flat, pane, door, garageDoor, post, walls, geometry, windows };
}

export type Draft = ReturnType<typeof createDraft>;
