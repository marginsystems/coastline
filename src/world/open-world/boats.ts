import * as THREE from 'three';
import { lerp, smoothstep } from '../../../sim/math.ts';
import { box, combine, type Panel, type Point } from './coastal-models.ts';

export const BOAT = {
  paint: { gelcoat: 0xe9e6dc, bottom: 0x2b3a44, deck: 0xcfc6b4, teak: 0x9a7650, glass: 0x1d2b35, frame: 0xdedacf, steel: 0xaab1b4, engine: 0x23282c, cushion: 0xb9c2c1, sails: 0xe4e0d2, sailSeam: 0xdedaca, cover: 0x2d4a66 },
  stations: 15,
  roughness: 0.36,
  cruiser: { length: 9.2, beam: 3.1, stern: 0.74, bow: 1.22, rake: 0.72, stripe: 0x2f5a74, cockpit: 0.36, fullness: 2.2 },
  sloop: { length: 9.8, beam: 2.9, stern: 0.72, bow: 1.02, rake: 0.85, stripe: 0x7d3a31, cockpit: 0.3, fullness: 1.8 },
  widest: 0.46,
  sternShare: 0.82,
  waterline: 0.09,
  stripeBand: [0.16, 0.07],
  draught: 0.42,
  gunwale: 0.15,
  cockpitFloor: 0.24,
  tube: 0.022,
  sail: { rows: 9, columns: 8, draft: 0.1, sheet: 0.16, twist: 0.2 },
} as const;

type Hull = { readonly length: number; readonly beam: number; readonly stern: number; readonly bow: number; readonly rake: number; readonly stripe: number; readonly cockpit: number; readonly fullness: number };
type Section = { readonly z: number; readonly half: number; readonly sheer: number; readonly keel: number; readonly chine: number; readonly lean: number };

const paint = BOAT.paint;

function section(hull: Hull, along: number): Section {
  const past = Math.max(0, (along - BOAT.widest) / (1 - BOAT.widest)), before = Math.min(1, along / BOAT.widest);
  const half = hull.beam / 2 * (along < BOAT.widest ? lerp(BOAT.sternShare, 1, smoothstep(0, 1, before)) : Math.max(0.012, 1 - past ** hull.fullness));
  return { z: (along - 0.5) * hull.length, half, sheer: lerp(hull.stern, hull.bow, along ** 2.2), keel: -BOAT.draught * (1 - past ** 3), chine: half * lerp(0.9, 0.5, past), lean: hull.rake * past ** 4 };
}

function grid(rows: readonly (readonly Point[])[]): THREE.BufferGeometry {
  const wide = rows[0]?.length ?? 0, positions = rows.flatMap((row) => row.flatMap((at) => [...at])), index: number[] = [];
  for (let r = 0; r + 1 < rows.length; r++) for (let c = 0; c + 1 < wide; c++) {
    const k = r * wide + c;
    index.push(k, k + 1, k + wide, k + 1, k + wide + 1, k + wide);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

function skin(at: Section, height: number): number {
  if (height <= BOAT.waterline) return at.chine * smoothstep(0, 1, (height - at.keel) / (BOAT.waterline - at.keel)) ** 0.5;
  return lerp(at.chine, at.half, ((height - BOAT.waterline) / (at.sheer - BOAT.waterline)) ** 0.75);
}

export function boatHull(hull: Hull): Panel[] {
  const sections = Array.from({ length: BOAT.stations }, (_, i) => section(hull, i / (BOAT.stations - 1)));
  const point = (at: Section, side: number, height: number): Point => [side * skin(at, height), height, at.z + at.lean * smoothstep(at.keel, at.sheer, height)];
  const levels = (at: Section): readonly number[] => [at.keel, lerp(at.keel, BOAT.waterline, 0.5), BOAT.waterline, lerp(BOAT.waterline, at.sheer, 0.45), at.sheer - BOAT.stripeBand[0], at.sheer - BOAT.stripeBand[1], at.sheer];
  const bands: readonly (readonly [number, number, number])[] = [[0, 2, paint.bottom], [2, 4, paint.gelcoat], [4, 5, hull.stripe], [5, 6, paint.gelcoat]];
  const panels: Panel[] = [], stern = sections[0], cockpitEnd = Math.round(hull.cockpit * (BOAT.stations - 1));
  for (const side of [-1, 1]) for (const [from, to, tint] of bands) {
    panels.push([grid(sections.map((at) => levels(at).slice(from, to + 1).map((height) => point(at, side, height)))), tint]);
  }
  if (stern) for (const [from, to, tint] of bands) {
    panels.push([grid(levels(stern).slice(from, to + 1).map((height) => [-1, -0.5, 0, 0.5, 1].map((side) => point(stern, side, height)))), tint]);
  }
  const rim = (at: Section, side: number, inset: number): Point => [side * Math.max(0, at.half - inset), at.sheer, at.z + at.lean];
  const well = sections.slice(0, cockpitEnd + 1), fore = sections.slice(cockpitEnd);
  for (const side of [-1, 1]) {
    panels.push([grid(well.map((at) => [rim(at, side, 0), rim(at, side, BOAT.gunwale)])), paint.gelcoat]);
    panels.push([grid(well.map((at) => { const [x, y, z] = rim(at, side, BOAT.gunwale); return [[x, y, z], [x, BOAT.cockpitFloor, z]]; })), paint.frame]);
  }
  panels.push([grid(well.map((at) => [-1, 1].map((side): Point => [side * (at.half - BOAT.gunwale), BOAT.cockpitFloor, at.z]))), paint.teak]);
  panels.push([grid(fore.map((at) => [-1, -0.5, 0, 0.5, 1].map((side): Point => [side * at.half, at.sheer + 0.06 * (1 - side * side) * Math.min(1, at.half), at.z + at.lean]))), paint.deck]);
  const step = fore[0];
  if (step) panels.push([box([0, (step.sheer + BOAT.cockpitFloor) / 2, step.z], [(step.half - BOAT.gunwale) * 2, step.sheer - BOAT.cockpitFloor, 0.05]), paint.gelcoat]);
  if (stern) panels.push([box([0, (stern.sheer + BOAT.cockpitFloor) / 2, stern.z + 0.09], [stern.half * 1.9, stern.sheer - BOAT.cockpitFloor, 0.16]), paint.gelcoat]);
  return panels;
}

type House = { readonly y: readonly [number, number]; readonly half: readonly [number, number]; readonly back: readonly [number, number]; readonly front: readonly [number, number]; readonly nose: number };

function house({ y, half, back, front, nose }: House, tint: number): Panel[] {
  const outline = (top: 0 | 1): readonly Point[] => {
    const w = half[top], h = y[top], b = back[top], f = front[top];
    return [[-w, h, b], [-w, h, f - nose], [-w * 0.72, h, f - nose * 0.3], [0, h, f], [w * 0.72, h, f - nose * 0.3], [w, h, f - nose], [w, h, b], [-w, h, b]];
  };
  const low = outline(0), high = outline(1), panels: Panel[] = [];
  for (let i = 0; i + 1 < low.length; i++) {
    const a = low[i], b = low[i + 1], c = high[i], d = high[i + 1];
    if (a && b && c && d) panels.push([grid([[a, b], [c, d]]), tint]);
  }
  const middle: Point = [0, y[1], (back[1] + front[1]) / 2];
  panels.push([grid([high, high.map(() => middle)]), tint]);
  return panels;
}

function pipe(points: readonly Point[], radius: number = BOAT.tube): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points.map((at) => new THREE.Vector3(...at)), false, 'centripetal');
  const tube = new THREE.TubeGeometry(curve, (points.length - 1) * 3, radius, 5);
  return tube;
}

function bowRail(hull: Hull, from: number, height: number): Panel[] {
  const spots = Array.from({ length: 6 }, (_, i) => section(hull, lerp(from, 0.985, i / 5)));
  const foot = (at: Section, side: number): Point => [side * Math.max(0.03, at.half - 0.09), at.sheer, at.z + at.lean - 0.05];
  const top = (at: Section, side: number, lift: number): Point => { const [x, y, z] = foot(at, side); return [x, y + lift, z]; };
  const loop = [...spots.map((at, i) => top(at, -1, i === 0 ? 0.02 : height)), ...spots.map((at, i) => top(at, 1, i === 0 ? 0.02 : height)).reverse()];
  return [[pipe(loop), paint.steel], ...spots.slice(1).flatMap((at) => [-1, 1].map((side): Panel => [pipe([foot(at, side), top(at, side, height)], BOAT.tube * 0.8), paint.steel]))];
}

export function cabinCruiser(): THREE.BufferGeometry {
  const hull = BOAT.cruiser, engines: Panel[] = [-0.42, 0.42].flatMap((x): Panel[] => [
    ...house({ y: [0.82, 1.34], half: [0.2, 0.15], back: [-5.3, -5.16], front: [-4.72, -4.8], nose: 0.12 }, paint.engine).map(([part, tint]): Panel => [part.translate(x, 0, 0), tint]),
    [box([x, 0.3, -4.98], [0.14, 1.1, 0.3]), paint.engine],
  ]);
  const mullions: Panel[] = [-1, 1].flatMap((side) => [-0.95, 0.05, 1.0].map((z): Panel => [box([side * 1.09, 1.66, z], [0.05, 0.56, 0.07]), paint.frame]));
  return combine([
    ...boatHull(hull),
    ...house({ y: [0.8, 1.4], half: [1.17, 1.13], back: [-1.2, -1.2], front: [2.75, 2.3], nose: 0.6 }, paint.gelcoat),
    ...house({ y: [1.4, 1.94], half: [1.11, 0.98], back: [-1.12, -1.05], front: [2.22, 1.3], nose: 0.52 }, paint.glass),
    ...mullions,
    ...house({ y: [1.92, 2.04], half: [1.2, 1.12], back: [-2.75, -2.68], front: [1.62, 1.46], nose: 0.5 }, paint.gelcoat),
    ...[-1, 1].map((side): Panel => [pipe([[side * 1.18, 0.8, -2.72], [side * 1.08, 1.95, -2.5]], 0.034), paint.steel]),
    ...house({ y: [1.05, 1.17], half: [0.7, 0.66], back: [2.7, 2.74], front: [3.5, 3.44], nose: 0.2 }, paint.glass),
    [box([0, 0.5, -3.95], [2.05, 0.46, 0.52]), paint.cushion],
    [box([0, 0.86, -4.16], [2.05, 0.4, 0.12]), paint.cushion],
    [box([0, 0.12, -4.86], [2.3, 0.07, 0.6]), paint.teak],
    [pipe([[0.5, 2.0, -0.9], [0.5, 3.6, -1.35]], 0.014), paint.steel],
    [pipe([[-0.3, 2.02, -0.4], [-0.3, 2.35, -0.4]], 0.05), paint.gelcoat],
    ...house({ y: [2.35, 2.52], half: [0.27, 0.24], back: [-0.66, -0.63], front: [-0.14, -0.17], nose: 0.1 }, paint.gelcoat).map(([part, tint]): Panel => [part.translate(-0.3, 0, 0), tint]),
    ...bowRail(hull, 0.62, 0.55),
    ...engines,
  ]);
}

export function sailPanels(foot: readonly [Point, Point], head: Point, roach: number): Panel[] {
  const look = BOAT.sail, [tack, clew] = foot, chord = Math.hypot(clew[0] - tack[0], clew[2] - tack[2]), aft = Math.sign(clew[2] - tack[2]);
  const at = (across: number, up: number): Point => {
    const reach = chord * (1 - up) + roach * Math.sin(Math.PI * up) + 0.05, along = across * reach;
    const belly = look.draft * reach * Math.sin(Math.PI * across ** 0.8), off = along * (look.sheet + look.twist * up);
    return [lerp(tack[0], head[0], up) - belly - off, lerp(tack[1], head[1], up) + across * (clew[1] - tack[1]) * (1 - up), lerp(tack[2], head[2], up) + aft * along];
  };
  return Array.from({ length: look.rows }, (_, row): Panel => [grid([row, row + 0.5, row + 1].map((up) =>
    Array.from({ length: look.columns + 1 }, (_, column) => at(column / look.columns, up / look.rows)))), row % 3 === 1 ? paint.sailSeam : paint.sails]);
}

export function sailingSloop(): THREE.BufferGeometry {
  const hull = BOAT.sloop, mast = 0.7, top = 11.4;
  return combine([
    ...boatHull(hull),
    ...house({ y: [0.72, 1.16], half: [0.9, 0.76], back: [-1.25, -1.2], front: [2.6, 2.1], nose: 0.7 }, paint.gelcoat),
    ...[-1, 1].map((side): Panel => [box([0, 0, 0], [0.03, 0.17, 1.9]).rotateZ(side * 0.3).translate(side * 0.845, 0.97, 0.35), paint.glass]),
    ...house({ y: [1.14, 1.62], half: [0.72, 0.58], back: [-1.55, -1.5], front: [-0.45, -0.95], nose: 0.2 }, paint.cover),
    [new THREE.CylinderGeometry(0.045, 0.075, top - 0.75, 8).translate(0, (top + 0.75) / 2, mast), paint.steel],
    [pipe([[0, 1.95, mast], [-0.66, 1.98, -3.2]], 0.055), paint.steel],
    ...sailPanels([[0, 2.05, mast - 0.08], [0, 2.08, -3.1]], [0, top - 0.3, mast - 0.05], 0.42),
    ...sailPanels([[0, 1.35, 4.95], [0, 1.7, 1.35]], [0, top - 1.5, mast + 0.2], -0.12),
    [pipe([[0, 1.05, 5.3], [0, top - 0.4, mast]], 0.012), paint.steel],
    [pipe([[0, 0.8, -4.7], [0, top - 0.1, mast]], 0.012), paint.steel],
    ...[-1, 1].map((side): Panel => [pipe([[side * 1.3, 0.78, 0.5], [side * 0.62, 6.3, mast], [0, top - 0.6, mast]], 0.012), paint.steel]),
    [box([0, 6.3, mast], [1.24, 0.05, 0.07]), paint.steel],
    [new THREE.TorusGeometry(0.42, 0.022, 5, 18).translate(0, 0.98, -3.25), paint.steel],
    [box([0, 0.62, -3.2], [0.14, 0.76, 0.16]), paint.gelcoat],
    ...[-1, 1].map((side): Panel => [box([side * 0.72, 0.44, -2.6], [0.42, 0.36, 2.0]), paint.gelcoat]),
    ...bowRail(hull, 0.72, 0.5),
  ]);
}
