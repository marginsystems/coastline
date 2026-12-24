import type { FurniturePut } from './interior-put.ts';

export type Facing = 1 | -1;

export interface Spot {
  readonly u: number;
  readonly w: number;
  readonly floor: number;
  readonly facing: Facing;
}

export const PIECE = {
  gap: 0.014,
  foot: 0.11,
  oak: 0xba956b,
  walnut: 0x4b3526,
  linen: 0xe9e3d6,
  steel: 0x9aa4ac,
  iron: 0x33383d,
  screen: 0x1c2128,
  marble: 0xe3dfd4,
  pot: 0x946a4d,
  soil: 0x2f241c,
  leaves: [0x3e6e48, 0x4c7f4f, 0x356141],
  kitchens: [0x4b3526, 0xd9d3c5, 0x5f7268, 0x7d593d],
  seat: 0.74,
  door: 0.5,
  blades: 13,
  brass: 0xc8a464,
  lampWarm: 0xffe4b8,
  books: { shelf: 0.36, depth: 0.32, runs: [0.21, 0.12, 0.27, 0.16, 0.09, 0.23], heights: [0.25, 0.2, 0.27, 0.22, 0.24], tints: [0x9e3b33, 0x2f5f7a, 0x4b7752, 0xc9963a, 0xd8cfbd, 0x5b4a63, 0x39434c] },
} as const;

function cabinetDoors(put: FurniturePut, { u, w, facing }: Spot, y: number, width: number, height: number, tint: number): void {
  const doors = Math.max(1, Math.round(width / PIECE.door)), each = width / doors;
  for (let i = 0; i < doors; i++) {
    const x = u - width / 2 + each * (i + 0.5), handle = (i % 2 ? -1 : 1) * (each / 2 - 0.06);
    put('joinery', x, y, w + facing * 0.012, each - PIECE.gap, height - PIECE.gap, 0.03, tint);
    put('metal', x + handle, y, w + facing * 0.042, 0.018, Math.min(0.2, height * 0.4), 0.02, PIECE.steel);
  }
}

export function sofa(put: FurniturePut, spot: Spot, width: number, depth: number, tint: number, accent: number): void {
  const { u, w, floor, facing } = spot, arm = 0.2, inner = width - arm * 2;
  const seats = Math.max(1, Math.round(inner / PIECE.seat)), each = inner / seats;
  put('fabric', u, floor + 0.24, w, width - 0.04, 0.26, depth - 0.03, tint);
  put('fabric', u, floor + 0.55, w - facing * (depth / 2 - 0.1), inner + 0.08, 0.58, 0.2, tint);
  for (let i = 0; i < seats; i++) {
    const x = u - inner / 2 + each * (i + 0.5);
    put('fabric', x, floor + 0.43, w + facing * 0.09, each - PIECE.gap, 0.19, depth - 0.2, tint);
    put('fabric', x, floor + 0.7, w - facing * (depth / 2 - 0.25), each - PIECE.gap * 2, 0.42, 0.19, tint, { pitch: -facing * 0.17 });
  }
  for (const side of [-1, 1]) {
    put('fabric', u + side * (width - arm) / 2, floor + 0.38, w, arm, 0.52, depth, tint);
    put('fabric', u + side * (inner / 2 - 0.2), floor + 0.68, w - facing * (depth / 2 - 0.4), 0.4, 0.38, 0.15, side > 0 ? PIECE.linen : accent, { pitch: -facing * 0.36, yaw: side * 0.2 });
    for (const end of [-1, 1]) put('joinery', u + side * (width / 2 - 0.12), floor + PIECE.foot / 2, w + end * (depth / 2 - 0.1), 0.05, PIECE.foot, 0.05, PIECE.walnut);
  }
}

export function table(put: FurniturePut, { u, w, floor }: Spot, width: number, depth: number, height: number, tint: number): void {
  put('joinery', u, floor + height - 0.022, w, width, 0.044, depth, tint);
  put('joinery', u, floor + height - 0.08, w, width - 0.16, 0.07, depth - 0.16, tint);
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    put('joinery', u + x * (width / 2 - 0.08), floor + (height - 0.044) / 2, w + z * (depth / 2 - 0.08), 0.06, height - 0.044, 0.06, tint);
  }
}

export function chair(put: FurniturePut, { u, w, floor, facing }: Spot, tint: number, cushion: number): void {
  put('joinery', u, floor + 0.43, w, 0.44, 0.04, 0.42, tint);
  put('fabric', u, floor + 0.47, w, 0.4, 0.06, 0.38, cushion);
  for (const side of [-1, 1]) {
    put('joinery', u + side * 0.19, floor + 0.47, w - facing * 0.19, 0.04, 0.94, 0.04, tint);
    put('joinery', u + side * 0.19, floor + 0.21, w + facing * 0.18, 0.04, 0.42, 0.04, tint);
  }
  for (const y of [0.64, 0.76, 0.88]) put('joinery', u, floor + y, w - facing * 0.19, 0.36, 0.07, 0.022, tint);
}

export function bed(put: FurniturePut, { u, w, floor, facing }: Spot, width: number, length: number, tint: number, throwTint: number): void {
  const head = w - facing * length / 2;
  put('joinery', u, floor + 0.22, w, width, 0.2, length, PIECE.walnut);
  put('fabric', u, floor + 0.42, w + facing * 0.02, width - 0.1, 0.24, length - 0.08, PIECE.linen);
  put('fabric', u, floor + 0.48, w + facing * length * 0.14, width + 0.02, 0.22, length * 0.7, tint);
  put('fabric', u, floor + 0.55, w - facing * length * 0.17, width + 0.03, 0.12, 0.3, PIECE.linen);
  put('fabric', u, floor + 0.575, w + facing * length * 0.33, width + 0.04, 0.05, length * 0.2, throwTint);
  put('joinery', u, floor + 0.62, head - facing * 0.02, width + 0.06, 1.1, 0.08, PIECE.walnut);
  for (const side of [-1, 1]) {
    put('fabric', u + side * width * 0.24, floor + 0.86, head + facing * 0.05, width * 0.44, 0.48, 0.09, throwTint);
    put('fabric', u + side * width * 0.24, floor + 0.65, head + facing * 0.3, width * 0.4, 0.17, 0.42, PIECE.linen, { pitch: facing * 0.24 });
    for (const end of [-1, 1]) put('joinery', u + side * (width / 2 - 0.1), floor + 0.06, w + end * (length / 2 - 0.12), 0.07, 0.12, 0.07, PIECE.walnut);
  }
}

export function cabinet(put: FurniturePut, spot: Spot, width: number, depth: number, height: number, tint: number): void {
  const { u, w, floor, facing } = spot, front = w + facing * depth / 2;
  put('joinery', u, floor + 0.05, w - facing * 0.03, width - 0.08, 0.1, depth - 0.08, PIECE.walnut);
  put('joinery', u, floor + 0.1 + (height - 0.1) / 2, w - facing * 0.015, width, height - 0.1, depth - 0.03, tint);
  cabinetDoors(put, { ...spot, w: front - facing * 0.03 }, floor + 0.1 + (height - 0.1) / 2, width - 0.04, height - 0.14, tint);
}

export function television(put: FurniturePut, spot: Spot, width: number, standWidth: number, tint: number): void {
  const { u, w, floor } = spot;
  cabinet(put, spot, standWidth, 0.44, 0.52, tint);
  put('metal', u, floor + 0.53, w, width * 0.3, 0.02, 0.2, PIECE.iron);
  put('metal', u, floor + 0.57, w, 0.08, 0.08, 0.03, PIECE.iron);
  put('metal', u, floor + 0.61 + width * 0.28, w, width, width * 0.56, 0.04, PIECE.screen);
}

export function kitchen(put: FurniturePut, spot: Spot, width: number, tint: number, wallUnits: boolean): void {
  const { u, w, floor, facing } = spot, depth = 0.68, front = w + facing * depth / 2, hob = u + width / 2 - 0.5;
  cabinet(put, spot, width, depth, 0.89, tint);
  put('joinery', u, floor + 0.915, w + facing * 0.02, width + 0.06, 0.05, depth + 0.06, PIECE.marble);
  put('metal', hob, floor + 0.947, w, 0.6, 0.018, 0.5, PIECE.iron);
  put('metal', hob, floor + 0.47, front + facing * 0.012, 0.58, 0.6, 0.03, PIECE.iron);
  put('metal', hob, floor + 0.72, front + facing * 0.05, 0.48, 0.022, 0.022, PIECE.steel);
  for (const x of [-0.14, 0.14]) for (const z of [-0.12, 0.12]) put('metal', hob + x, floor + 0.965, w + z, 0.17, 0.018, 0.17, PIECE.steel);
  const sink = u - width / 2 + 0.55;
  put('metal', sink, floor + 0.944, w, 0.52, 0.018, 0.4, PIECE.steel);
  put('metal', sink, floor + 1.06, w - facing * 0.24, 0.026, 0.24, 0.026, PIECE.steel);
  put('metal', sink, floor + 1.17, w - facing * 0.16, 0.026, 0.026, 0.18, PIECE.steel);
  if (!wallUnits) return;
  const shelf = width - 1.1, wall = w - facing * (depth / 2 - 0.18);
  put('joinery', u - 0.55, floor + 1.92, wall, shelf, 0.7, 0.34, tint);
  cabinetDoors(put, { ...spot, u: u - 0.55, w: wall + facing * 0.17 }, floor + 1.92, shelf - 0.02, 0.68, tint);
  put('metal', hob, floor + 1.7, wall + facing * 0.05, 0.62, 0.1, 0.44, PIECE.steel);
  put('metal', hob, floor + 2.0, wall - facing * 0.04, 0.26, 0.5, 0.24, PIECE.steel);
}

export function fridge(put: FurniturePut, { u, w, floor, facing }: Spot, width: number, depth: number, height: number): void {
  const split = height * 0.36, front = w + facing * depth / 2;
  put('metal', u, floor + height / 2, w - facing * 0.03, width, height, depth - 0.06, PIECE.iron);
  put('metal', u, floor + split / 2 + 0.03, front - facing * 0.03, width - 0.01, split - 0.05, 0.06, PIECE.steel);
  put('metal', u, floor + (split + height) / 2 + 0.005, front - facing * 0.03, width - 0.01, height - split - 0.02, 0.06, PIECE.steel);
  put('metal', u - width / 2 + 0.08, floor + split - 0.2, front + facing * 0.025, 0.024, 0.26, 0.03, PIECE.iron);
  put('metal', u - width / 2 + 0.08, floor + split + 0.32, front + facing * 0.025, 0.024, 0.5, 0.03, PIECE.iron);
}

export function plant(put: FurniturePut, { u, w, floor }: Spot): void {
  put('joinery', u, floor + 0.19, w, 0.34, 0.38, 0.34, PIECE.pot);
  put('joinery', u, floor + 0.375, w, 0.29, 0.02, 0.29, PIECE.soil);
  for (let i = 0; i < PIECE.blades; i++) {
    const yaw = i * 2.39996, lean = 0.12 + 0.62 * i / PIECE.blades, length = 0.92 - 0.3 * i / PIECE.blades;
    const out = Math.sin(lean) * length / 2 + 0.03;
    put('fabric', u + Math.sin(yaw) * out, floor + 0.37 + Math.cos(lean) * length / 2, w + Math.cos(yaw) * out,
      0.085, length, 0.018, PIECE.leaves[i % PIECE.leaves.length] ?? PIECE.leaves[0], { yaw, pitch: lean });
  }
}

export function drawers(put: FurniturePut, { u, w, floor, facing }: Spot, width: number, depth: number, height: number, rows: number, tint: number, bucket: 'joinery' | 'metal' = 'joinery'): void {
  const each = (height - 0.08) / rows, front = w + facing * depth / 2;
  put(bucket, u, floor + height / 2, w - facing * 0.02, width, height, depth - 0.04, tint);
  for (let i = 0; i < rows; i++) {
    const y = floor + 0.06 + each * (i + 0.5);
    put(bucket, u, y, front - facing * 0.012, width - 0.05, each - PIECE.gap, 0.028, tint);
    put('metal', u, y + each * 0.2, front + facing * 0.018, width * 0.34, 0.02, 0.022, PIECE.steel);
  }
}

export function armchair(put: FurniturePut, { u, w, floor, facing }: Spot, tint: number, accent: number): void {
  put('fabric', u, floor + 0.24, w, 0.84, 0.26, 0.8, tint);
  put('fabric', u, floor + 0.56, w - facing * 0.32, 0.66, 0.6, 0.2, tint);
  put('fabric', u, floor + 0.43, w + facing * 0.08, 0.56, 0.18, 0.64, tint);
  put('fabric', u, floor + 0.67, w - facing * 0.09, 0.4, 0.36, 0.15, accent, { pitch: -facing * 0.32 });
  for (const side of [-1, 1]) {
    put('fabric', u + side * 0.36, floor + 0.38, w, 0.18, 0.5, 0.82, tint);
    for (const end of [-1, 1]) put('joinery', u + side * 0.34, floor + PIECE.foot / 2, w + end * 0.32, 0.05, PIECE.foot, 0.05, PIECE.walnut);
  }
}

export function bench(put: FurniturePut, { u, w, floor }: Spot, width: number, tint: number): void {
  put('fabric', u, floor + 0.4, w, width, 0.13, 0.42, tint);
  put('joinery', u, floor + 0.31, w, width - 0.06, 0.06, 0.36, PIECE.walnut);
  for (const side of [-1, 1]) for (const end of [-1, 1]) put('joinery', u + side * (width / 2 - 0.09), floor + 0.14, w + end * 0.14, 0.05, 0.28, 0.05, PIECE.walnut);
}

export function bedside(put: FurniturePut, spot: Spot, tint: number): void {
  const { u, w, floor } = spot;
  drawers(put, spot, 0.48, 0.44, 0.58, 2, tint);
  put('metal', u, floor + 0.605, w, 0.08, 0.05, 0.08, PIECE.brass);
  put('lamps', u, floor + 0.74, w, 0.22, 0.24, 0.22, PIECE.lampWarm, floor);
}

export function floorLamp(put: FurniturePut, { u, w, floor }: Spot): void {
  put('metal', u, floor + 0.045, w, 0.28, 0.04, 0.28, PIECE.brass);
  put('metal', u, floor + 0.755, w, 0.04, 1.38, 0.04, PIECE.brass);
  put('lamps', u, floor + 1.56, w, 0.34, 0.24, 0.34, PIECE.lampWarm, floor);
}

export function desk(put: FurniturePut, spot: Spot, width: number, tint: number, cushion: number): void {
  const { u, w, floor, facing } = spot, top = 0.74, away: Facing = facing === 1 ? -1 : 1;
  table(put, spot, width, 0.6, top, tint);
  drawers(put, { ...spot, u: u - width / 2 + 0.3 }, 0.36, 0.48, 0.62, 3, tint);
  put('metal', u + 0.1, floor + top + 0.012, w + facing * 0.06, 0.34, 0.02, 0.24, PIECE.steel);
  put('metal', u + 0.1, floor + top + 0.125, w - facing * 0.085, 0.34, 0.22, 0.018, PIECE.screen, { pitch: -facing * 0.24 });
  put('metal', u + width / 2 - 0.2, floor + top + 0.012, w - facing * 0.12, 0.15, 0.024, 0.15, PIECE.brass);
  put('metal', u + width / 2 - 0.2, floor + top + 0.15, w - facing * 0.12, 0.022, 0.28, 0.022, PIECE.brass);
  put('lamps', u + width / 2 - 0.2, floor + top + 0.34, w - facing * 0.12, 0.2, 0.16, 0.2, PIECE.lampWarm, floor);
  chair(put, { u: u + 0.1, w: w + facing * 0.56, floor, facing: away }, tint, cushion);
}

export function bookcase(put: FurniturePut, { u, w, floor, facing }: Spot, width: number, height: number, tint: number, pick: number): void {
  const { shelf, depth, runs, heights, tints } = PIECE.books, shelves = Math.max(2, Math.round((height - 0.08) / shelf)), gap = (height - 0.08) / shelves;
  for (const side of [-1, 1]) put('joinery', u + side * (width / 2 - 0.016), floor + height / 2, w, 0.032, height, depth, tint);
  put('joinery', u, floor + height / 2, w - facing * (depth / 2 - 0.012), width - 0.04, height - 0.04, 0.02, tint);
  for (let i = 0; i <= shelves; i++) put('joinery', u, floor + 0.06 + gap * i, w, width - 0.05, 0.03, depth - 0.02, tint);
  for (let i = 0; i < shelves; i++) {
    let from = u - width / 2 + 0.05;
    for (let k = 0; from < u + width / 2 - 0.14; k++) {
      const run = Math.min(runs[(i * 5 + k + pick) % runs.length] ?? runs[0], u + width / 2 - 0.05 - from), tall = Math.min(heights[(i * 3 + k * 2 + pick) % heights.length] ?? heights[0], gap - 0.06);
      if ((i * 4 + k + pick) % 6 !== 5) put('matte', from + run / 2, floor + 0.075 + gap * i + tall / 2, w - facing * 0.02, run - 0.008, tall, 0.2, tints[(i * 2 + k * 3 + pick) % tints.length] ?? tints[0]);
      from += run;
    }
  }
}
