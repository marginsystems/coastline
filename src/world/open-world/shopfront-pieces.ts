import * as THREE from 'three';
import { DISPLAY_GLASS, displayCaseFrame } from '../../../sim/world/building-facade.ts';
import { SHOP_CATALOG } from '../../../sim/world/shop-catalog.ts';
import { SHOPFRONT, type ShopBay, type ShopUnit, type Span } from '../../../sim/world/shopfronts.ts';
import { glassLettering } from './shop-glass.ts';
import { SHOP_SIGN, storefrontSign, signCentre, signStyle, tradeTile } from './shop-signs.ts';
import { awningFrameShape } from './shop-awnings.ts';
import { interiorCode } from './shop-interiors.ts';
import type { AddPart, ArchitecturePart } from './town-architecture.ts';
import { doorSill } from './town-commercial-shell.ts';

export const SHOPFRONT_LOOK = {
  paneOutset: 0.065,
  jamb: { clearance: 0.016, header: 0.064, reveal: 0.042 },
  sliderSill: 0.027,
  glazing: 0xa8b7b5,
  frame: 0x2c2f31,
  brass: 0xb08d57,
  lamp: 0xffd9a5,
  riserShade: 0.36,
  capShade: 0.62,
  enamel: 0.97,
  enamelLimit: 0.34,
  band: 0.265,
  caseDepth: 0.062, caseRim: 0.03, caseTone: 0.58, letterLift: 0.009,
  joint: 0.022, panel: 2.8, shortEnd: 0.62,
  pilaster: [0.18, 0.16],
  lampEvery: 2.4,
  lampArm: [0.04, 0.04, 0.42],
  lampShade: [0.2, 0.09, 0.16],
  doorLeaf: 2.2,
  stile: 0.075,
  frameDepth: 0.12,
  sliderHousing: [0.18, 0.22],
  armSize: 0.035,
  beamSize: 0.08,
} as const;

export interface ShopfrontSink {
  readonly add: AddPart;
  readonly last: () => ArchitecturePart | undefined;
  readonly link: (pane: ArchitecturePart, glass: ArchitecturePart) => void;
}

export interface VitrineGlassHook {
  readonly idFor: (column: number, part?: -1 | 0 | 1) => number | undefined;
  readonly link: (part: ArchitecturePart, glassId: number) => void;
}

const shade = (hex: number, amount: number): number => new THREE.Color(hex).multiplyScalar(amount).getHex();

function vitrine(
  sink: ShopfrontSink,
  unit: ShopUnit,
  span: Span,
  trim: number,
  accessible: boolean,
  glassId?: number,
  linkGlass?: (part: ArchitecturePart, id: number) => void,
): void {
  const { add } = sink;
  const spec = SHOP_CATALOG[unit.type];
  const { depth, thickness, frame } = DISPLAY_GLASS;
  const height = unit.head - unit.sill, y = unit.sill + height / 2, reach = depth + thickness / 2;
  add('metal', span.u, unit.sill / 2, reach / 2, [span.width + 0.08, unit.sill, reach + 0.02], shade(spec.fascia, SHOPFRONT_LOOK.riserShade));
  add('metal', span.u, unit.head + 0.045, reach / 2, [span.width + 0.08, 0.09, reach + 0.03], shade(spec.fascia, SHOPFRONT_LOOK.capShade));
  add('metal', span.u, unit.sill + 0.02, reach / 2, [span.width - 0.06, 0.04, reach - 0.06], shade(spec.wall, 0.8));
  let pane: ArchitecturePart | undefined;
  if (!accessible) {
    add('interior', span.u, y, SHOPFRONT_LOOK.paneOutset, [span.width, height, interiorCode(unit.type)], 0xffffff);
    pane = sink.last();
  }
  add('window', span.u, y, depth, [span.width - frame, height - frame, thickness], SHOPFRONT_LOOK.glazing);
  const glass = sink.last();
  if (glass && unit.bays.find((bay) => bay.vitrine)?.vitrine === span && unit.type !== 'gallery') {
    glassLettering.set(glass, 1 + unit.signIndex);
  }
  if (glass && glassId !== undefined && linkGlass) linkGlass(glass, glassId);
  if (pane && glass) sink.link(pane, glass);
  for (const side of [-1, 1]) {
    add('window', span.u + side * (span.width / 2 - frame / 2), y, reach / 2 + 0.03, [thickness, height - frame, reach - 0.1], SHOPFRONT_LOOK.glazing);
    const sideGlass = sink.last();
    if (sideGlass && glassId !== undefined && linkGlass) linkGlass(sideGlass, glassId);
  }
  for (const part of displayCaseFrame(span.u, y, span.width, height)) add('metal', part.u, part.y, part.outset, part.size, trim);
  add('lit', span.u, unit.head - 0.05, reach * 0.55, [span.width * 0.82, 0.03, 0.06], SHOPFRONT_LOOK.lamp);
}

export function entryMount(unit: ShopUnit): number {
  return Math.max(0, unit.entryDepth + SHOPFRONT_LOOK.jamb.clearance - SHOPFRONT_LOOK.paneOutset);
}

function door(sink: ShopfrontSink, unit: ShopUnit, span: Span, trim: number, accessible: boolean): ArchitecturePart | undefined {
  const { stile, frameDepth, doorLeaf } = SHOPFRONT_LOOK;
  const base = entryMount(unit);
  const add: AddPart = (kind, u, y, z, size, tint) => sink.add(kind, u, y, z + base, size, tint);
  const top = unit.head;
  const depth = base + frameDepth;
  for (const side of [-1, 1]) sink.add('metal', span.u + side * (span.width / 2 + stile / 2), top / 2, depth / 2, [stile, top, depth], trim);
  if (unit.sliding) {
    const [height, reach] = SHOPFRONT_LOOK.sliderHousing;
    add('metal', span.u, top - height / 2, reach / 2 + 0.06, [span.width + 0.2, height, reach], trim);
    add('metal', span.u, SHOPFRONT.apronTop + SHOPFRONT_LOOK.sliderSill / 2, 0.16, [span.width, SHOPFRONT_LOOK.sliderSill, 0.08], SHOPFRONT_LOOK.frame);
    return undefined;
  }
  const leaf = Math.min(doorLeaf, top - 0.3);
  add('metal', span.u, leaf + 0.04, frameDepth / 2, [span.width, 0.08, frameDepth], trim);
  add('window', span.u, (leaf + 0.08 + top) / 2, frameDepth / 2, [span.width - 0.04, top - leaf - 0.1, DISPLAY_GLASS.thickness], SHOPFRONT_LOOK.glazing);
  if (accessible) return sink.last();
  const inner = span.width - stile * 2;
  for (const side of [-1, 1]) add('metal', span.u + side * (span.width / 2 - stile / 2), leaf / 2, 0.11, [stile, leaf, 0.05], trim);
  add('metal', span.u, leaf - stile / 2, 0.11, [inner, stile, 0.05], trim);
  add('metal', span.u, 0.14, 0.11, [inner, 0.28, 0.05], SHOPFRONT_LOOK.brass);
  add('window', span.u, (leaf + 0.28 - stile) / 2, 0.11, [inner, leaf - 0.28 - stile, DISPLAY_GLASS.thickness], SHOPFRONT_LOOK.glazing);
  return sink.last();
}

function entryBay(sink: ShopfrontSink, unit: ShopUnit, bay: ShopBay, trim: number, accessible: boolean, vitrineGlass?: VitrineGlassHook): void {
  const base = entryMount(unit);
  const add: AddPart = (kind, u, y, z, size, tint) => sink.add(kind, u, y, base + z, size, tint);
  const spec = SHOP_CATALOG[unit.type];
  const entrance = bay.door;
  if (!entrance) return;
  const full = bay.role === 'entry';
  const glazed = full ? { u: bay.u, width: bay.width } : entrance;
  const { header, reveal } = SHOPFRONT_LOOK.jamb;
  const depth = base + SHOPFRONT_LOOK.frameDepth;
  sink.add('metal', glazed.u, unit.head + header / 2, depth / 2, [glazed.width, header, depth], trim);
  let pane: ArchitecturePart | undefined;
  if (!accessible) {
    add('interior', glazed.u, unit.head / 2 + 0.01, SHOPFRONT_LOOK.paneOutset, [glazed.width, unit.head - 0.02, interiorCode(unit.type)], 0xffffff);
    pane = sink.last();
  }
  const glass = door(sink, unit, entrance, trim, accessible);
  if (glass) glassLettering.set(glass, -1);
  if (pane && glass) sink.link(pane, glass);
  if (!full) return;
  const side = (bay.width - entrance.width) / 2 - SHOPFRONT_LOOK.stile;
  if (side < 0.2) return;
  for (const direction of [-1, 1] as const) {
    const u = bay.u + direction * (entrance.width / 2 + SHOPFRONT_LOOK.stile + side / 2);
    const sideGlassId = vitrineGlass?.idFor(bay.column, direction);
    let sidePane: ArchitecturePart | undefined;
    if (accessible && vitrineGlass && sideGlassId === undefined) {
      add('interior', u, (unit.sill + unit.head) / 2, SHOPFRONT_LOOK.paneOutset, [side, unit.head - unit.sill, interiorCode(unit.type)], 0xffffff);
      sidePane = sink.last();
    }
    add('metal', u, unit.sill / 2, 0.09, [side, unit.sill, 0.14], shade(spec.fascia, SHOPFRONT_LOOK.riserShade));
    add('window', u, (unit.sill + unit.head) / 2, 0.1, [side, unit.head - unit.sill, DISPLAY_GLASS.thickness], SHOPFRONT_LOOK.glazing);
    const sideWindow = sink.last();
    if (sideWindow && sideGlassId !== undefined && vitrineGlass) vitrineGlass.link(sideWindow, sideGlassId);
    if (sidePane && sideWindow) sink.link(sidePane, sideWindow);
    sink.add('metal', u + direction * side / 2, unit.head / 2, depth / 2, [SHOPFRONT_LOOK.stile, unit.head, depth], trim);
    add('metal', u, unit.sill + reveal / 2, SHOPFRONT_LOOK.frameDepth, [side, reveal, SHOPFRONT_LOOK.frameDepth], trim);
  }
}

function fascia(sink: ShopfrontSink, unit: ShopUnit): void {
  const { add } = sink;
  const spec = SHOP_CATALOG[unit.type];
  const { fasciaGap } = SHOPFRONT;
  const { setback: fasciaDepth } = awningFrameShape(unit);
  const fasciaHeight = SHOP_SIGN.fasciaHeight;
  const y = unit.head + fasciaGap + fasciaHeight / 2;
  const style = signStyle(unit.type, unit.signIndex);
  const paper = new THREE.Color(spec.fascia);
  const gain = Math.min(SHOPFRONT_LOOK.enamel, SHOPFRONT_LOOK.enamelLimit / Math.max(0.01, paper.r, paper.g, paper.b));
  const paint = paper.multiplyScalar(gain).getHex();
  add('metal', unit.u, y, fasciaDepth / 2, [unit.width, fasciaHeight, fasciaDepth], paint);
  const [width, height] = storefrontSign(unit.width);
  const { caseDepth, caseRim, caseTone, letterLift, joint, panel, shortEnd } = SHOPFRONT_LOOK;
  const mark = signCentre(unit, width);
  const casing = unit.width >= SHOP_SIGN.minimumSpan ? caseDepth : 0;
  if (casing) {
    add('metal', mark, y, fasciaDepth + casing / 2, [width + caseRim, height + caseRim, casing], shade(paint, caseTone));
  }
  add('sign', mark, y, fasciaDepth + casing + letterLift, [width, height, 1 + unit.signIndex], shade(0xffffff, gain));
  if (style !== 'plain' && style !== 'crest') {
    for (const side of [-1, 1]) {
      const wing = (unit.width - width) / 2 - side * (mark - unit.u);
      if (wing < shortEnd) continue;
      const centre = mark + side * (width + wing) / 2;
      if (style === 'badge') {
        const seam = Math.max(1, Math.round(wing / panel));
        for (let i = 0; i < seam; i++) {
          const u = centre + wing * ((i + 0.5) / seam - 0.5);
          add('metal', u, y, fasciaDepth + 0.008, [joint, fasciaHeight, 0.016], shade(paint, 0.47));
        }
      } else if (style === 'band') {
        add('metal', centre, y - 0.32 * height, fasciaDepth + 0.008, [wing, height * SHOPFRONT_LOOK.band, 0.016], shade(spec.ink, gain));
      } else {
        for (const offset of [-0.052, 0.052]) {
          add('metal', centre, y + offset, fasciaDepth + 0.008, [wing - 0.36, 0.018, 0.016], shade(spec.ink, gain));
        }
      }
    }
  }
  add('metal', unit.u, y + fasciaHeight / 2 + 0.035, fasciaDepth / 2 + 0.03, [unit.width + 0.12, 0.07, fasciaDepth + 0.08], shade(spec.fascia, SHOPFRONT_LOOK.capShade));
  const [pilasterWidth, pilasterDepth] = SHOPFRONT_LOOK.pilaster;
  for (const side of [-1, 1]) {
    add('metal', unit.u + side * (unit.width / 2 + pilasterWidth / 2), (y + fasciaHeight / 2) / 2, pilasterDepth / 2, [pilasterWidth, y + fasciaHeight / 2, pilasterDepth], shade(spec.fascia, SHOPFRONT_LOOK.capShade));
  }
  const lamps = Math.max(2, Math.round(unit.width / SHOPFRONT_LOOK.lampEvery));
  const [armWidth, armHeight, armReach] = SHOPFRONT_LOOK.lampArm;
  for (let i = 0; i < lamps; i++) {
    const u = unit.u + ((i + 0.5) / lamps - 0.5) * unit.width;
    add('metal', u, y + fasciaHeight / 2 + 0.12, fasciaDepth + armReach / 2, [armWidth, armHeight, armReach], SHOPFRONT_LOOK.frame);
    add('lit', u, y + fasciaHeight / 2 + 0.08, fasciaDepth + armReach, SHOPFRONT_LOOK.lampShade, SHOPFRONT_LOOK.lamp);
  }
}

function awningFrame(sink: ShopfrontSink, unit: ShopUnit): void {
  const { add } = sink;
  const { mount, reach, fall, overhang, width, setback } = awningFrameShape(unit);
  const arm = overhang ? SHOPFRONT_LOOK.beamSize : SHOPFRONT_LOOK.armSize;
  const slope = Math.atan2(fall, reach);
  add('metal', unit.u, mount - fall - arm / 2, setback + reach - arm, [width, arm, arm], SHOPFRONT_LOOK.frame);
  add('metal', unit.u, mount - 0.035, setback / 2, [width, 0.07, setback], SHOPFRONT_LOOK.frame);
  for (const side of [-1, 1]) {
    add('metal', unit.u + side * (width / 2 - arm / 2), mount - fall / 2 - arm, setback + reach / 2, [arm, arm, Math.hypot(reach, fall)], SHOPFRONT_LOOK.frame, slope);
  }
}

function blade(sink: ShopfrontSink, unit: ShopUnit): void {
  if (unit.blade === 0) return;
  const u = unit.u + unit.blade * (unit.width / 2 - 0.25);
  const y = unit.head + SHOPFRONT.fasciaGap + SHOPFRONT.fasciaHeight + 0.62;
  sink.add('metal', u, y + 0.38, SHOPFRONT.bladeOut / 2, [0.04, 0.04, SHOPFRONT.bladeOut + 0.1], SHOPFRONT_LOOK.frame);
  sink.add('metal', u, y + 0.38, 0.03, [0.16, 0.2, 0.06], SHOPFRONT_LOOK.frame);
}

export const bladePosition = (unit: ShopUnit) => ({
  u: unit.u + unit.blade * (unit.width / 2 - 0.25),
  y: unit.head + SHOPFRONT.fasciaGap + SHOPFRONT.fasciaHeight + 0.62,
  outset: SHOPFRONT.bladeOut * 0.55,
});

export function shopfrontPieces(sink: ShopfrontSink, unit: ShopUnit, accessible = false, vitrineGlass?: VitrineGlassHook): void {
  const spec = SHOP_CATALOG[unit.type];
  const trim = spec.fascia === 0xf4f6f3 || spec.fascia === 0xf5f4f0 ? SHOPFRONT_LOOK.frame : shade(spec.fascia, 0.55);
  for (const bay of unit.bays) {
    if (bay.vitrine) {
      const glassId = vitrineGlass?.idFor(bay.column);
      const openVitrine = vitrineGlass ? glassId !== undefined : accessible;
      vitrine(sink, unit, bay.vitrine, trim, openVitrine, glassId, vitrineGlass?.link);
    }
    if (bay.door) entryBay(sink, unit, bay, trim, accessible, vitrineGlass);
    if (bay.door && accessible) doorSill(sink.add, bay.door.u, bay.door.width);
  }
  fascia(sink, unit);
  awningFrame(sink, unit);
  blade(sink, unit);
  const panel = unit.bays.find(bay => bay.vitrine)?.vitrine;
  if (panel && panel.width > 1.5 && (unit.type === 'surf' || unit.id % 3 === 0)) {
    const offset = DISPLAY_GLASS.depth + DISPLAY_GLASS.thickness / 2 + 0.016;
    sink.add('sign', panel.u + panel.width / 2 - 0.58, unit.sill * 0.52, offset, [0.56, 0.24, tradeTile(unit.type)], 0xffffff);
  }
}
