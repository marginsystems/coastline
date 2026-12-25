import * as THREE from 'three';
import type { AddPart } from './town-architecture.ts';

const FIT = {
  relief: {
    width: 1.25, height: 2.50, depth: 0.185, heightAt: 6.05, gap: 0.12, levels: 3,
    columns: [-0.30, 0.22, -0.10, 0.39], limit: 2, spacing: 4.25, minSpan: 14,
    stone: [0xd7c6a0, 0x985644, 0xe4e3d4, 0x59777b, 0xb88051, 0xdfd7b9],
  },
  margin: 0.22, separation: 0.096, reveal: 0.15, line: 0.012,
  graphic: [4.1, 1.48], graphicHeight: 1.59, graphicScale: [1, 0.78, 0.63],
  unit: [1.04, 0.74, 0.43], unitHeight: 3.21, saddle: [1.25, 0.98],
  porcelain: 0xccc9b9, bracket: 0x4d5152, slot: 0x272624, zinc: 0x8e9087,
  cleat: [0.061, 0.057, 0.50], leg: [0.061, 0.67, 0.056],
  box: [0.58, 0.76, 0.189], door: [0.53, 0.68, 0.019], boxY: 1.57,
  nameplate: [0.21, 0.069, 0.009], latch: [0.037, 0.083, 0.018],
  labelY: 0.22, catchX: 0.172, caseMetal: 0x686c6b, doorMetal: 0xb4b8b3,
  eaves: 0.56, minUnit: 2.82, foot: 0.37, footDrop: 0.3985,
  ventCover: [0.89, 0.52, 0.072], ventMouth: [0.78, 0.41, 0.048], ventStrip: [0.82, 0.033, 0.091],
  ventBase: 0.036, ventInset: 0.073, ventFace: 0.119, ventGap: 0.084,
  coat: [0x3d5757, 0x76503a, 0x405167, 0x828579, 0x85472f], bright: 0xe3d6b5,
  seed: 79, choose: 11, style: 4, minLevel: 4.8, fascia: 0.22, overrun: 0.46, curb: 0.22,
  hood: [0.52, 0.70], cap: 0.081, lip: [0.085, 0.049], spacing: 0.39,
  cantilever: [0.065, 0.155], fin: [0.092, 0.47], finOffset: 0.167,
  batten: [0.165, 0.042], trim: 0.024, run: 0.14, battens: 3, band: 0.105, steel: 0x444944,
} as const;

export const LOUVRE = {
  backing: { outset: 0.045, depth: 0.05, shade: 0.34 },
  frame: { width: 0.1, depth: 0.21 },
  mullion: { width: 0.07, depth: 0.17, every: 1.55 },
  slat: { pitch: 0.23, height: 0.2, thickness: 0.022, outset: 0.12, tilt: -0.72 },
} as const;

interface FaceBox {
  u: number;
  y: number;
  width: number;
  height: number;
}

export function openWall(span: number, boxes: readonly FaceBox[], start: number, y: number, size: readonly [number, number]): number | null {
  const [width, height] = size;
  const limit = (span - width) / 2 - FIT.margin;
  if (limit < 0) return null;
  const busy: [number, number][] = [];
  for (const box of boxes) {
    if (Math.abs(y - box.y) >= (height + box.height) / 2 + FIT.separation) continue;
    const radius = (box.width + width) / 2 + FIT.separation;
    busy.push([box.u - radius, box.u + radius]);
  }
  let left = -limit;
  let best: number | null = null;
  const gap = (right: number) => {
    if (right < left) return;
    const choice = Math.min(right, Math.max(left, start));
    if (best === null || Math.abs(start - choice) < Math.abs(start - best)) best = choice;
  };
  for (const [low, high] of busy.sort(([a], [b]) => a - b)) {
    if (low > limit) break;
    gap(low);
    left = Math.max(left, high);
    if (left > limit) return best;
  }
  gap(limit);
  return best;
}

export function wallFittings(span: number, top: number, entrance: number, mainSink: AddPart, nearSink: AddPart) {
  const boxes: FaceBox[] = [];
  if (entrance > 0) boxes.push({ u: 0, y: top / 2, width: entrance, height: top });
  const vents: { u: number; y: number }[] = [];
  let cabinet: number | undefined, tag: number | undefined, unit: number | undefined;
  const reserved = (sink: AddPart): AddPart => (...part) => {
    const [kind, u, y, , size] = part;
    const trim = kind === 'glass' || kind === 'lit' || kind === 'interior' ? FIT.reveal : 0;
    boxes.push({ u, y, width: size[0] + 2 * trim, height: size[1] + 2 * trim });
    sink(...part);
  };
  const add = reserved(mainSink), near = reserved(nearSink);
  return {
    add, near,
    panel(u: number) { cabinet = u; },
    graphic(u: number) { tag = u; },
    condenser(u: number) { unit = u; },
    vent(u: number, y: number) { vents.push({ u, y }); },
    finish(reliefTone?: number) {
      const y = Math.min(FIT.unitHeight, top - FIT.eaves - FIT.saddle[1] / 2);
      if (unit !== undefined && y >= FIT.minUnit) {
        const centre = openWall(span, boxes, unit, y, FIT.saddle);
        if (centre !== null) {
          near('condenser', centre, y, FIT.leg[2] + FIT.unit[2] / 2, FIT.unit, FIT.porcelain);
          for (const sign of [-1, 1]) {
            const u = centre + sign * FIT.foot;
            near('metal', u, y - FIT.footDrop, FIT.cleat[2] / 2, FIT.cleat, FIT.bracket);
            near('metal', u, y - FIT.footDrop + FIT.leg[1] / 2, FIT.leg[2] / 2, FIT.leg, FIT.zinc);
          }
        }
      }
      if (cabinet !== undefined && FIT.boxY + FIT.box[1] / 2 < top) {
        const [w, h, d] = FIT.box;
        const u = openWall(span, boxes, cabinet, FIT.boxY, [w, h]);
        if (u !== null) {
          const face = d + FIT.door[2];
          near('metal', u, FIT.boxY, d / 2, FIT.box, FIT.caseMetal);
          near('metal', u, FIT.boxY, d + FIT.door[2] / 2, FIT.door, FIT.doorMetal);
          near('metal', u, FIT.boxY + FIT.labelY, face + FIT.nameplate[2] / 2, FIT.nameplate, FIT.bracket);
          near('metal', u + FIT.catchX, FIT.boxY, face + FIT.latch[2] / 2, FIT.latch, FIT.slot);
        }
      }
      if (tag !== undefined) {
        for (const scale of FIT.graphicScale) {
          const width = FIT.graphic[0] * scale, height = FIT.graphic[1] * scale;
          if (FIT.graphicHeight + height / 2 + FIT.margin > top) continue;
          const u = openWall(span, boxes, tag, FIT.graphicHeight, [width, height]);
          if (u === null) continue;
          near('mark', u, FIT.graphicHeight, FIT.line, [width, height, 1], 0xffffff);
          break;
        }
      }
      for (const vent of vents) {
        const [w, h] = FIT.ventCover;
        if (vent.y + h / 2 + FIT.margin >= top) continue;
        const u = openWall(span, boxes, vent.u, vent.y, [w, h]);
        if (u === null) continue;
        add('metal', u, vent.y, FIT.ventBase, FIT.ventCover, FIT.zinc);
        add('metal', u, vent.y, FIT.ventInset, FIT.ventMouth, FIT.slot);
        for (let i = -2; i <= 2; i++) near('metal', u, vent.y + i * FIT.ventGap, FIT.ventFace, FIT.ventStrip, FIT.zinc);
      }
      const screen = FIT.relief;
      if (reliefTone === undefined || span < screen.minSpan) return;
      const tint = screen.stone[Math.floor(reliefTone * screen.stone.length)] ?? screen.stone[0];
      const used: number[] = [];
      const { width, height, depth } = screen;
      for (const bias of screen.columns) {
        const u = openWall(span, boxes, span * bias, screen.heightAt, [width, height]);
        if (u === null || used.some(other => Math.abs(other - u) < screen.spacing)) continue;
        if (Math.abs(u - span * bias) > screen.spacing) continue;
        for (let i = 0; i < screen.levels; i++) {
          const y = screen.heightAt + (height + screen.gap) * i;
          if (y + height / 2 > top - FIT.eaves || openWall(span, boxes, u, y, [width, height]) !== u) break;
          near('relief', u, y, depth / 2, [width, height, depth], tint);
        }
        used.push(u);
        if (used.length >= screen.limit) break;
      }
    },
  };
}

export function louvreBank(add: AddPart, near: AddPart, u: number, y: number, w: number, h: number, tint: number, trim: number) {
  const { backing, frame, mullion, slat } = LOUVRE;
  add('metal', u, y, backing.outset, [w, h, backing.depth], new THREE.Color(tint).multiplyScalar(backing.shade).getHex());
  for (const side of [-1, 1]) add('metal', u + side * (w - frame.width) / 2, y, frame.depth / 2, [frame.width, h, frame.depth], trim);
  add('metal', u, y + (h - frame.width) / 2, frame.depth / 2, [w - frame.width * 2, frame.width, frame.depth], trim);
  const inner = w - frame.width * 2, sections = Math.max(1, Math.round(inner / mullion.every)), section = inner / sections;
  for (let i = 1; i < sections; i++) add('metal', u - inner / 2 + i * section, y, mullion.depth / 2, [mullion.width, h - frame.width, mullion.depth], trim);
  const foot = y - h / 2, clear = h - frame.width, slats = Math.max(1, Math.round(clear / slat.pitch));
  for (let i = 0; i < slats; i++) near('metal', u, foot + (i + 0.5) * clear / slats, slat.outset, [inner, slat.height, slat.thickness], tint, slat.tilt);
}

export function solarShade(add: AddPart, near: AddPart, tone: number, bay: number, column: number, u: number, y: number, w: number, h: number, top: number) {
  const head = y + h / 2 + FIT.fascia;
  const plan = Math.floor(tone * FIT.seed);
  const style = plan % FIT.style;
  const width = Math.min(w + FIT.overrun, bay - FIT.curb);
  if (style === 0 || head > top - FIT.curb || y - h / 2 < FIT.minLevel || width < w) return;
  const colour = FIT.coat[Math.floor(tone * FIT.choose) % FIT.coat.length] ?? FIT.coat[0];
  const reach = style === 1 ? FIT.hood[0] : FIT.hood[1];
  const lacquer = style === 2 ? FIT.bright : colour;
  if (style === 3 && width >= w + 2 * FIT.finOffset) {
    const sign = plan % 3 === 0 && column % 2 === 0 ? -1 : 1;
    const centre = u + sign * (w / 2 + FIT.finOffset);
    add('metal', centre, y, FIT.fin[1] / 2, [FIT.fin[0], h, FIT.fin[1]], colour);
    for (let i = 0; i < FIT.battens; i++) {
      near('metal', centre, y, FIT.fin[1] - i * FIT.run, [FIT.batten[0], h - FIT.trim, FIT.batten[1]], lacquer);
    }
    return;
  }
  add('metal', u, head, reach / 2, [width, FIT.cap, reach], lacquer);
  near('metal', u, head - (FIT.cap + FIT.lip[0]) / 2, reach - FIT.lip[1] / 2, [width - FIT.trim, FIT.lip[0], FIT.lip[1]], colour);
  for (const sign of [-1, 1]) {
    near('metal', u + sign * width * FIT.spacing, head - FIT.band, reach * FIT.spacing,
      [FIT.cantilever[0], FIT.cantilever[1], reach * 2 * FIT.spacing], FIT.steel);
  }
}
