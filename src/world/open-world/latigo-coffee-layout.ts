import { LATIGO_FRONTAGE, LATIGO_LOTS } from '../../../sim/world/latigo-opening.ts';

export type CoffeeBox = readonly [x: number, y: number, z: number, width: number, height: number, depth: number];

const lot = LATIGO_LOTS[0];
const { apron, overhang } = LATIGO_FRONTAGE.lots.coffee;
const slabY = LATIGO_FRONTAGE.slabY;
const apronBack = -0.08;
const wall: readonly CoffeeBox[] = [
  [-5.42, 1.51, -0.11, 2.06, 2.87, 0.22], [0.84, 1.51, -0.11, 1.12, 2.87, 0.22],
  [5.52, 1.51, -0.11, 1.86, 2.87, 0.22], [2.13, 1.51, -0.11, 1.48, 2.87, 0.22],
  [-1.98, 0.42, -0.11, 4.95, 0.69, 0.22], [-0.02, 3.3, -0.11, lot.width - 0.04, 0.76, 0.22],
];
const canopy: readonly CoffeeBox[] = [
  [-0.48, 2.93, overhang / 2 - 0.04, 10.3, 0.24, overhang],
  [-0.48, 2.80, overhang - 0.1, 10.3, 0.16, 0.12],
];
const frame: readonly CoffeeBox[] = [
  [-4.43, 1.78, 0.035, 0.12, 2.05, 0.18], [0.47, 1.78, 0.035, 0.12, 2.05, 0.18],
  [-1.98, 2.77, 0.04, 4.97, 0.14, 0.18], [-1.98, 0.78, 0.06, 4.97, 0.14, 0.23],
  [2.93, 1.46, -0.14, 0.14, 2.77, 0.49], [4.57, 1.46, -0.14, 0.14, 2.77, 0.49],
  [3.75, 2.76, -0.16, 1.73, 0.18, 0.49], [3.75, 1.45, -0.69, 1.52, 2.68, 0.14],
];

const tables: CoffeeBox[] = [], chairs: CoffeeBox[] = [];
for (const [x, z] of [[-3.77, 2.01], [-0.32, 1.89]] as const) {
  tables.push([x, 0.82, z, 0.79, 0.084, 0.67], [x, 0.443, z, 0.105, 0.734, 0.105], [x, 0.128, z, 0.52, 0.096, 0.46]);
  for (const side of [-1, 1]) {
    const seat = x + side * 0.73;
    chairs.push([seat, 0.51, z, 0.47, 0.083, 0.46], [seat + side * 0.2, 0.79, z, 0.09, 0.51, 0.45]);
    for (const a of [-1, 1]) for (const b of [-1, 1]) {
      chairs.push([seat + a * 0.16, 0.30, z + b * 0.16, 0.067, 0.44, 0.067]);
    }
  }
}

export const COFFEE_LIGHT_LAYOUT = {
  atlasSize: 512,
  tilePadding: 5,
  y: [slabY, 3.68],
  z: [apronBack, apron],
  width: lot.width,
  wall,
  canopy,
  frame,
  tables,
  chairs,
  slab: [0, slabY / 2, (apron + apronBack) / 2, lot.width, slabY, apron - apronBack] as const satisfies CoffeeBox,
} as const;

export const COFFEE_PARKING = {
  pad: [-8.65, 0.023, -1.55, 4.2, 0.046, 4.9] as const satisfies CoffeeBox,
  car: { x: -8.61, y: 0.046, z: -1.51, yaw: 0, length: 4.43 },
  stops: [[-9.18, 0.12, -3.65, 0.42, 0.15, 0.23], [-8.05, 0.12, -3.65, 0.42, 0.15, 0.23]] as const satisfies readonly CoffeeBox[],
  access: { apron: 0.88, entry: -8.65, accessWidth: 3.4, startY: 0.045 },
} as const;
