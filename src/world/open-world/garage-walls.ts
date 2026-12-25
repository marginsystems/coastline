export type GarageBatch = 'masonry' | 'concrete' | 'steel' | 'rubber' | 'glass';

export interface GaragePiece {
  readonly batch: GarageBatch;
  readonly u: number;
  readonly y: number;
  readonly v: number;
  readonly size: readonly [across: number, tall: number, deep: number];
  readonly tint: number | 'wall';
}

export const GARAGE_WALLS = {
  bays: 4,
  corner: 0.64,
  skin: 0.04,
  pier: { width: 0.62, proud: 0.1 },
  plinth: { height: 0.52, proud: 0.13 },
  band: { drop: 0.62, height: 0.2, proud: 0.15 },
  window: { width: 2.5, height: 1.7, y: 4.35, columns: 4, rows: 2, bar: 0.05, frame: 0.09, proud: 0.06, glass: 0.02 },
  sill: { height: 0.11, extra: 0.24, proud: 0.16 },
  lintel: { height: 0.24, extra: 0.36, proud: 0.05 },
  door: { width: 1.06, height: 2.2, frame: 0.11, proud: 0.06, step: 0.16, canopy: [1.7, 0.09, 0.8], lamp: 0.42 },
  pipe: { width: 0.11, proud: 0.12, gap: 0.5, head: [0.3, 0.26, 0.15] },
  louvre: { width: 1.5, height: 1, slats: 6, y: 4.3 },
  roof: { cap: 0.22, unit: [2.2, 1.15, 1.6], curb: 0.18, vents: [-3.6, 3.4], vent: [0.5, 0.85, 0.5], hood: [0.72, 0.12, 0.72] },
  tint: { concrete: 0xa7a397, frame: 0x363c3d, glass: 0x4f5f66, door: 0x4b5351, pipe: 0x74655a, unit: 0x9ea4a3, lamp: 0x264438 },
} as const;

const W = GARAGE_WALLS;

interface Wall {
  readonly length: number;
  at(along: number, out: number): { readonly u: number; readonly v: number };
  readonly turned: boolean;
}

type Fill = 'window' | 'door' | 'louvre' | 'plain';

const FILLS: Record<'left' | 'right' | 'back', readonly Fill[]> = {
  left: ['window', 'window', 'window', 'louvre'],
  right: ['louvre', 'window', 'window', 'window'],
  back: ['window', 'door', 'window', 'window'],
};

function face(wall: Wall, fills: readonly Fill[], height: number): GaragePiece[] {
  const pieces: GaragePiece[] = [], { tint } = W, pitch = wall.length / W.bays;
  const add = (batch: GarageBatch, along: number, y: number, across: number, tall: number, proud: number, colour: GaragePiece['tint'], sunk: number = W.skin): void => {
    const deep = proud + sunk;
    pieces.push({ batch, ...wall.at(along, proud - deep / 2), y, size: wall.turned ? [deep, tall, across] : [across, tall, deep], tint: colour });
  };
  const bandY = height - W.band.drop, run = wall.length - W.corner * 2;
  add('concrete', 0, bandY, run, W.band.height, W.band.proud, tint.concrete);
  for (let i = 1; i < W.bays; i++) add('masonry', i * pitch - wall.length / 2, bandY / 2, W.pier.width, bandY, W.pier.proud, 'wall');
  const doorAt = fills.indexOf('door'), half = W.door.width / 2 + W.door.frame;
  const gaps = doorAt < 0 ? [] : [(doorAt + 0.5) * pitch - wall.length / 2];
  let from = -run / 2;
  for (const gap of [...gaps.map((at) => [at - half, at + half] as const), [run / 2, run / 2] as const]) {
    add('concrete', (from + gap[0]) / 2, W.plinth.height / 2, gap[0] - from, W.plinth.height, W.plinth.proud, tint.concrete);
    from = gap[1];
  }
  for (const [i, fill] of fills.entries()) {
    const middle = (i + 0.5) * pitch - wall.length / 2;
    if (fill === 'window') {
      const { width, height: tall, y, columns, rows, bar, frame, proud, glass } = W.window;
      add('glass', middle, y, width, tall, glass, tint.glass);
      for (const side of [-1, 1]) {
        add('steel', middle + side * (width / 2), y, frame, tall + frame, proud, tint.frame);
        add('steel', middle, y + side * (tall / 2), width - frame, frame, proud, tint.frame);
      }
      for (let c = 1; c < columns; c++) add('steel', middle + (c / columns - 0.5) * width, y, bar, tall, proud * 0.7, tint.frame);
      for (let r = 1; r < rows; r++) add('steel', middle, y + (r / rows - 0.5) * tall, width, bar, proud * 0.8, tint.frame);
      add('concrete', middle, y - tall / 2 - (frame + W.sill.height) / 2, width + W.sill.extra, W.sill.height, W.sill.proud, tint.concrete);
      add('concrete', middle, y + tall / 2 + (frame + W.lintel.height) / 2, width + W.lintel.extra, W.lintel.height, W.lintel.proud, tint.concrete);
    } else if (fill === 'louvre') {
      const { width, height: tall, slats, y } = W.louvre;
      add('steel', middle, y, width, tall, 0.03, tint.frame);
      for (let s = 0; s < slats; s++) add('steel', middle, y + ((s + 0.5) / slats - 0.5) * tall, width - 0.1, tall / slats * 0.55, 0.075, tint.unit);
      for (const side of [-1, 1]) add('steel', middle + side * width / 2, y, 0.07, tall + 0.07, 0.08, tint.unit);
    } else if (fill === 'door') {
      const { width, height: tall, frame, proud, step, canopy, lamp } = W.door, top = step + tall;
      add('steel', middle, step + tall / 2, width, tall, proud * 0.5, tint.door);
      for (const side of [-1, 1]) add('steel', middle + side * (width + frame) / 2, top / 2, frame, top, proud, tint.frame);
      add('steel', middle, top + frame / 2, width + frame * 2, frame, proud, tint.frame);
      add('steel', middle + width * 0.36, step + 1.02, 0.05, 0.22, proud + 0.05, tint.unit);
      add('concrete', middle, step / 2, width, step, W.plinth.proud, tint.concrete);
      add('steel', middle, top + 0.42, canopy[0], canopy[1], canopy[2], tint.frame);
      add('steel', middle, top + 0.42 + lamp, 0.3, 0.16, 0.16, tint.lamp);
    }
  }
  const pipeAt = pitch * (W.bays / 2 - 1) + W.pipe.gap, pipeTop = bandY - W.band.height / 2;
  add('steel', pipeAt, pipeTop / 2, W.pipe.width, pipeTop, W.pipe.proud, tint.pipe, 0);
  add('steel', pipeAt, pipeTop - W.pipe.head[1] / 2, W.pipe.head[0], W.pipe.head[1], W.pipe.head[2], tint.pipe);
  return pieces;
}

export function garageWallPieces(span: number, depth: number, height: number): GaragePiece[] {
  const side = (sign: 1 | -1): Wall => ({ length: depth, turned: true, at: (along, out) => ({ u: sign * (span / 2 + out), v: -depth / 2 + along }) });
  const back: Wall = { length: span, turned: false, at: (along, out) => ({ u: along, v: -depth - out }) };
  const { cap, unit, curb, vents, vent, hood } = W.roof, top = height + cap, { tint } = W, bandY = height - W.band.drop;
  const corner = (batch: GarageBatch, proud: number, y: number, tall: number, colour: GaragePiece['tint']): GaragePiece[] => [-1, 1].flatMap((across) => [-1, 1].flatMap((along): GaragePiece[] => {
    const deep = proud + W.skin, edgeU = span / 2 + proud, edgeV = depth / 2 + proud, reach = W.corner + proud;
    return [
      { batch, u: across * (edgeU - deep / 2), v: -depth / 2 + along * (edgeV - reach / 2), y, size: [deep, tall, reach], tint: colour },
      { batch, u: across * (edgeU - (reach + deep) / 2), v: -depth / 2 + along * (edgeV - deep / 2), y, size: [reach - deep, tall, deep], tint: colour },
    ];
  }));
  const corners = [
    ...corner('masonry', W.pier.proud, height / 2, height, 'wall'), ...corner('concrete', W.plinth.proud, W.plinth.height / 2, W.plinth.height, tint.concrete),
    ...corner('concrete', W.band.proud, bandY, W.band.height, tint.concrete),
  ];
  const roof: GaragePiece[] = [
    { batch: 'concrete', u: 1.8, v: -depth * 0.62, y: top + curb / 2, size: [unit[0] + 0.3, curb, unit[2] + 0.3], tint: tint.concrete },
    { batch: 'steel', u: 1.8, v: -depth * 0.62, y: top + curb + unit[1] / 2, size: unit, tint: tint.unit },
    ...vents.flatMap((u): GaragePiece[] => [
      { batch: 'steel', u, v: -depth * 0.35, y: top + vent[1] / 2, size: vent, tint: tint.unit },
      { batch: 'steel', u, v: -depth * 0.35, y: top + vent[1] + hood[1] / 2, size: hood, tint: tint.frame },
    ]),
  ];
  return [...corners, ...face(side(-1), FILLS.left, height), ...face(side(1), FILLS.right, height), ...face(back, FILLS.back, height), ...roof];
}
