import type { BlockKind } from '../../../sim/world/world.ts';
import { between, type Random } from '../random.ts';
import type { ArchitecturePart as Piece } from './town-architecture.ts';

export const ROOFLINE = {
  parapet: [0.45, 1.5],
  parapetThickness: 0.32,
  capOverhang: 0.12,
  capHeight: 0.14,
  falseFrontShare: 0.55,
  falseFrontRise: [0.8, 2.1],
  falseFrontSpan: [0.38, 0.62],
  penthouseShare: { office: 0.5, tower: 0.25, shop: 0.2, warehouse: 0 },
  penthouseHeight: 3.1,
  penthouseInset: 1.6,
  penthouseCapOverhang: 0.5,
  penthouseDepth: [0.4, 0.62],
  minPenthouseSpan: 14,
  hvac: [1, 4],
  hvacSize: [[1.6, 2.8], [0.9, 1.5], [1.3, 2.2]],
  areaPerFitting: 170,
  mostFittings: 22,
  fittingMix: [0.42, 0.64, 0.84],
  duct: { long: [5, 13], wide: 0.55, tall: 0.42, lift: 0.5, box: 1.15 },
  hatch: { size: [1.5, 0.42, 2.4], tint: 0xa9b4b8 },
  pipe: { size: 0.16, tall: [0.5, 1.3], gap: 0.7, count: 3 },
  bulkheadShare: 0.55,
  bulkhead: [2.8, 2.9, 3.3],
  tankShare: 0.3,
  tank: [2.3, 2.1],
  tankLegs: 1.5,
  mastShare: 0.28,
  mastHeight: [3.5, 7],
  warehouseFans: [2, 5],
  roofTint: 0x6c7274,
  unitTint: 0x9da3a6,
  darkTint: 0x4a4f52,
  tankTint: 0x6e5a47,
  glassTint: 0x3b586e,
  rimClearance: 0.6,
  axisThreshold: 0.5,
  wallShade: 0.92,
  capShade: 0.78,
  penthouseJitter: 0.3,
  penthouseCapHeight: 0.3,
  penthouseCapLift: 0.15,
  penthouseGlassLift: 0.03,
  penthouseGlassCenter: 0.52,
  penthouseGlassHeight: 0.5,
  penthouseGlassWidth: 0.82,
  penthouseGlassDepth: 0.06,
  fanFootprint: 1.5,
  fanBody: [1.3, 0.7, 1.3],
  fanBodyLift: 0.35,
  fanGrille: [1.5, 0.12, 1.5],
  fanGrilleLift: 0.74,
  hvacLidScale: 0.55,
  hvacLidHeight: 0.08,
  hvacLidLift: 0.04,
  ventSize: [1, 2.1, 0.06],
  ventLift: 1.05,
  ventOffset: 0.02,
  tankCapScale: 0.8,
  tankCapHeight: 0.5,
  tankCapLift: 0.25,
  tankLegSpread: 0.38,
  tankLegSize: 0.12,
  mastFootprint: [1.2, 0.3],
  mastSize: 0.1,
  mastArmHeight: 0.8,
  mastArmSize: [1.2, 0.06, 0.06],
} as const;

export interface RooflineBlock {
  readonly kind: BlockKind;
  readonly x: number; readonly z: number;
  readonly width: number; readonly depth: number;
  readonly height: number;
  readonly face: number;
  readonly tint: number;
  readonly reserved?: { readonly x: number; readonly z: number; readonly width: number; readonly depth: number } | undefined;
}

const darker = (tint: number, by: number): number => {
  const r = ((tint >> 16) & 0xff) * by, g = ((tint >> 8) & 0xff) * by, b = (tint & 0xff) * by;
  return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b);
};

export function roofline(random: Random, block: RooflineBlock): Piece[] {
  const parts: Piece[] = [];
  const { kind, x, z, width: w, depth: d, height, face, tint } = block;
  const sin = Math.sin(face), cos = Math.cos(face);
  const swapAxes = Math.abs(sin) > ROOFLINE.axisThreshold;
  const along = swapAxes ? d : w, deep = swapAxes ? w : d;
  const at = (u: number, v: number): { x: number; z: number } => ({ x: x + u * cos + v * sin, z: z - u * sin + v * cos });
  const put = (kind: Piece['kind'], u: number, v: number, y: number, size: Piece['size'], partTint: number): void => {
    const p = at(u, v);
    parts.push({ kind, x: p.x, y, z: p.z, yaw: face, size, tint: partTint });
  };
  const wallTint = darker(tint, ROOFLINE.wallShade), capTint = darker(tint, ROOFLINE.capShade);
  const parapet = between(random, ...ROOFLINE.parapet);
  const t = ROOFLINE.parapetThickness;
  const rim = (u: number, v: number, sizeU: number, sizeV: number, rise: number, base = height): void => {
    put('wall', u, v, base + rise / 2, [sizeU, rise, sizeV], wallTint);
    put('wall', u, v, base + rise + ROOFLINE.capHeight / 2, [sizeU + ROOFLINE.capOverhang, ROOFLINE.capHeight, sizeV + ROOFLINE.capOverhang], capTint);
  };
  rim(0, deep / 2 - t / 2, along, t, parapet);
  rim(0, -deep / 2 + t / 2, along, t, parapet);
  rim(-along / 2 + t / 2, 0, t, deep - t * 2, parapet);
  rim(along / 2 - t / 2, 0, t, deep - t * 2, parapet);
  if ((kind === 'shop' || kind === 'office') && random() < ROOFLINE.falseFrontShare) {
    const rise = between(random, ...ROOFLINE.falseFrontRise), span = along * between(random, ...ROOFLINE.falseFrontSpan);
    rim(0, deep / 2 - t / 2, span, t, rise, height + parapet + ROOFLINE.capHeight);
  }
  const share = kind in ROOFLINE.penthouseShare ? ROOFLINE.penthouseShare[kind as keyof typeof ROOFLINE.penthouseShare] : 0;
  let floor = { u: 0, v: 0, along: along - ROOFLINE.rimClearance * 2, deep: deep - ROOFLINE.rimClearance * 2 };
  if (!block.reserved && along >= ROOFLINE.minPenthouseSpan && deep >= ROOFLINE.minPenthouseSpan && random() < share) {
    const pAlong = along - ROOFLINE.penthouseInset * 2 - between(random, 0, along * ROOFLINE.penthouseJitter);
    const pDeep = deep * between(random, ...ROOFLINE.penthouseDepth);
    const pU = (random() - 0.5) * (along - ROOFLINE.penthouseInset * 2 - pAlong);
    const pV = -deep / 2 + ROOFLINE.penthouseInset + pDeep / 2;
    const top = ROOFLINE.penthouseHeight;
    put('wall', pU, pV, height + top / 2, [pAlong, top, pDeep], tint);
    put('wall', pU, pV, height + top + ROOFLINE.penthouseCapLift, [pAlong + ROOFLINE.penthouseCapOverhang, ROOFLINE.penthouseCapHeight, pDeep + ROOFLINE.penthouseCapOverhang], capTint);
    put('glass', pU, pV + pDeep / 2 + ROOFLINE.penthouseGlassLift, height + top * ROOFLINE.penthouseGlassCenter, [pAlong * ROOFLINE.penthouseGlassWidth, top * ROOFLINE.penthouseGlassHeight, ROOFLINE.penthouseGlassDepth], ROOFLINE.glassTint);
    const front = pV + pDeep / 2 + ROOFLINE.penthouseCapOverhang / 2;
    floor = { u: 0, v: front + (deep / 2 - ROOFLINE.rimClearance - front) / 2, along: along - ROOFLINE.rimClearance * 2, deep: deep / 2 - ROOFLINE.rimClearance - front };
  }
  const placed: { u: number; v: number; sizeU: number; sizeV: number }[] = [];
  if (block.reserved) {
    const r = block.reserved;
    const dx = r.x - x, dz = r.z - z;
    placed.push({
      u: dx * cos - dz * sin,
      v: dx * sin + dz * cos,
      sizeU: Math.abs(cos) * r.width + Math.abs(sin) * r.depth,
      sizeV: Math.abs(sin) * r.width + Math.abs(cos) * r.depth,
    });
  }
  const spot = (sizeU: number, sizeV: number): { u: number; v: number } | null => {
    const roomU = floor.along - sizeU, roomV = floor.deep - sizeV;
    if (roomU <= 0 || roomV <= 0) return null;
    const u = floor.u + (random() - 0.5) * roomU, v = floor.v + (random() - 0.5) * roomV;
    const clashes = placed.some((p) => Math.abs(p.u - u) < (p.sizeU + sizeU) / 2 && Math.abs(p.v - v) < (p.sizeV + sizeV) / 2);
    if (clashes) return null;
    placed.push({ u, v, sizeU, sizeV });
    return { u, v };
  };
  if (kind === 'warehouse') {
    const fans = Math.floor(between(random, ROOFLINE.warehouseFans[0], ROOFLINE.warehouseFans[1] + 1));
    for (let i = 0; i < fans; i++) {
      const s = spot(ROOFLINE.fanFootprint, ROOFLINE.fanFootprint);
      if (!s) break;
      put('metal', s.u, s.v, height + ROOFLINE.fanBodyLift, ROOFLINE.fanBody, ROOFLINE.unitTint);
      put('metal', s.u, s.v, height + ROOFLINE.fanGrilleLift, ROOFLINE.fanGrille, ROOFLINE.darkTint);
    }
    return parts;
  }
  const units = Math.floor(between(random, ROOFLINE.hvac[0], ROOFLINE.hvac[1] + 1));
  for (let i = 0; i < units; i++) {
    const [lu, lh, ld] = ROOFLINE.hvacSize.map(([low, high]) => between(random, low, high)) as [number, number, number];
    const s = spot(lu, ld);
    if (!s) break;
    put('metal', s.u, s.v, height + lh / 2, [lu, lh, ld], ROOFLINE.unitTint);
    put('metal', s.u, s.v, height + lh + ROOFLINE.hvacLidLift, [lu * ROOFLINE.hvacLidScale, ROOFLINE.hvacLidHeight, ld * ROOFLINE.hvacLidScale], ROOFLINE.darkTint);
  }
  if (random() < ROOFLINE.bulkheadShare) {
    const [bu, bh, bd] = ROOFLINE.bulkhead;
    const s = spot(bu, bd);
    if (s) {
      put('wall', s.u, s.v, height + bh / 2, [bu, bh, bd], wallTint);
      put('metal', s.u, s.v + bd / 2 + ROOFLINE.ventOffset, height + ROOFLINE.ventLift, ROOFLINE.ventSize, ROOFLINE.darkTint);
    }
  }
  if (kind !== 'tower' && random() < ROOFLINE.tankShare) {
    const [size, rise] = ROOFLINE.tank;
    const s = spot(size, size);
    if (s) {
      put('metal', s.u, s.v, height + ROOFLINE.tankLegs + rise / 2, [size, rise, size], ROOFLINE.tankTint);
      put('metal', s.u, s.v, height + ROOFLINE.tankLegs + rise + ROOFLINE.tankCapLift, [size * ROOFLINE.tankCapScale, ROOFLINE.tankCapHeight, size * ROOFLINE.tankCapScale], ROOFLINE.darkTint);
      for (const lu of [-1, 1]) for (const lv of [-1, 1]) put('metal', s.u + lu * size * ROOFLINE.tankLegSpread, s.v + lv * size * ROOFLINE.tankLegSpread, height + ROOFLINE.tankLegs / 2, [ROOFLINE.tankLegSize, ROOFLINE.tankLegs, ROOFLINE.tankLegSize], ROOFLINE.darkTint);
    }
  }
  if (random() < ROOFLINE.mastShare) {
    const s = spot(ROOFLINE.mastFootprint[0], ROOFLINE.mastFootprint[1]);
    if (s) {
      const tall = between(random, ...ROOFLINE.mastHeight);
      put('metal', s.u, s.v, height + tall / 2, [ROOFLINE.mastSize, tall, ROOFLINE.mastSize], ROOFLINE.darkTint);
      put('metal', s.u, s.v, height + tall * ROOFLINE.mastArmHeight, ROOFLINE.mastArmSize, ROOFLINE.darkTint);
    }
  }
  const fittings = Math.min(ROOFLINE.mostFittings, Math.floor(Math.max(0, floor.along) * Math.max(0, floor.deep) / ROOFLINE.areaPerFitting));
  for (let i = 0; i < fittings; i++) fitRoof(random, spot, put, height);
  return parts;
}

type Spot = (sizeU: number, sizeV: number) => { u: number; v: number } | null;
type Put = (kind: Piece['kind'], u: number, v: number, y: number, size: Piece['size'], partTint: number) => void;

function fitRoof(random: Random, spot: Spot, put: Put, height: number): void {
  const { fittingMix: [unit, duct, hatch], duct: run, hatch: light, pipe } = ROOFLINE, pick = random();
  if (pick < unit) {
    const [lu, lh, ld] = ROOFLINE.hvacSize.map(([low, high]) => between(random, low, high)) as [number, number, number], s = spot(lu, ld);
    if (!s) return;
    put('metal', s.u, s.v, height + lh / 2, [lu, lh, ld], ROOFLINE.unitTint);
    put('metal', s.u, s.v, height + lh + ROOFLINE.hvacLidLift, [lu * ROOFLINE.hvacLidScale, ROOFLINE.hvacLidHeight, ld * ROOFLINE.hvacLidScale], ROOFLINE.darkTint);
  } else if (pick < duct) {
    const long = between(random, ...run.long), across = random() < 0.5, reach = long + run.box, s = spot(across ? reach : run.box, across ? run.box : reach);
    if (!s) return;
    put('metal', s.u, s.v, height + run.lift, across ? [long, run.tall, run.wide] : [run.wide, run.tall, long], ROOFLINE.unitTint);
    for (const end of [-0.5, 0.5]) put('metal', s.u + (across ? end * long : 0), s.v + (across ? 0 : end * long), height + run.box / 2, [run.box, run.box, run.box], ROOFLINE.roofTint);
  } else if (pick < hatch) {
    const s = spot(light.size[0], light.size[2]);
    if (s) put('metal', s.u, s.v, height + light.size[1] / 2, light.size, light.tint);
  } else {
    const s = spot(pipe.gap * pipe.count, pipe.gap);
    if (!s) return;
    for (let i = 0; i < pipe.count; i++) {
      const tall = between(random, ...pipe.tall);
      put('metal', s.u + (i - (pipe.count - 1) / 2) * pipe.gap, s.v, height + tall / 2, [pipe.size, tall, pipe.size], ROOFLINE.darkTint);
    }
  }
}
