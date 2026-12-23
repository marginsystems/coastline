import { addressCell } from './shop-signs.ts';
import type { AddPart } from './town-architecture.ts';

const LOADING = {
  light: 0xf5c483, edge: 0x98a4a3, dark: 0x272b2b, trim: 0x586664,
  caution: 0xcf9743, paint: 0xd2bb83, hinge: 0x858780, glass: 0x233944, lip: 0x685d52,
  width: 0.81, spacing: 1.27, paneHeight: 0.306, rust: 0x704535, bolt: 0x949082,
  openSign: 4.05, scuff: 0x55534a, sill: 2.343, latch: 1.157, curtain: 0.282,
} as const;

export function dockHardware(add: AddPart, near: AddPart, u: number, width: number, variant: number, bay: number, open = false) {
  const span = width / 2;
  near('sign', u, open ? LOADING.openSign : 3.625, open ? 0.02 : 0.307, [0.84, 0.36, addressCell(bay)], 0xffffff);
  const panes = Math.max(2, Math.floor(width / LOADING.spacing));
  const different = variant % 3;
  const centre = LOADING.sill + (different === 2 ? 0.43 : 0);
  const draw = (du: number, y: number, z: number, w: number, h: number, d: number, tint: number) =>
    near('metal', u + du, y, z, [w, h, d], tint);
  add('metal', u, 4.47, 1.577, [width + 0.53, 0.202, 0.066], LOADING.trim);
  add('metal', u, 4.345, 1.46, [width + 0.49, 0.051, 0.095], LOADING.dark);
  add('metal', u, 4.333, 0.702, [1.35, 0.168, 0.35], LOADING.dark);
  add('lit', u, 4.24, 0.717, [1.18, 0.031, 0.299], LOADING.light);
  if (different !== 1 && !open) {
    for (let j = 0; j < panes; j++) {
      const x = (j - (panes - 1) / 2) * width / (panes + 0.24);
      add('metal', u + x, centre, LOADING.curtain, [LOADING.width, LOADING.paneHeight, 0.056], LOADING.dark);
      add('metal', u + x, centre, 0.316, [LOADING.width - 0.079, LOADING.paneHeight - 0.081, 0.014], LOADING.glass);
      draw(x, centre + 0.092, 0.326, LOADING.width - 0.083, 0.017, 0.01, LOADING.edge);
    }
  }
  for (const side of [-1, 1]) {
    const upright = side * span;
    near('metal', u + upright, 4.029, 0.856, [0.089, 0.075, 1.395], LOADING.trim, -0.55);
    if (open) continue;
    draw(upright, 2.381, 0.363, 0.041, 3.75, 0.028, LOADING.hinge);
    draw(upright - side * 0.485, LOADING.latch, 0.315, 0.317, 0.084, 0.068, LOADING.dark);
    for (const sign of [-1, 1]) {
      draw(upright - side * 0.485 + sign * 0.124, LOADING.latch, 0.305, 0.034, 0.136, 0.08, LOADING.hinge);
      draw(upright, 2.4 + sign * 1.565, 0.389, 0.055, 0.052, 0.025, LOADING.bolt);
    }
    for (let j = 0; j < 3; j++) draw(upright, 0.65 + 0.28 * j, 0.389, 0.14, 0.161, 0.012, LOADING.caution);
    draw(upright, 0.491, 0.388, 0.149, 0.051, 0.013, LOADING.rust);
    const shoe = side * width * 0.37;
    for (let j = 0; j < 3; j++) draw(shoe, 0.166 + j * 0.076, 1.844, 0.254, 0.021, 0.009, LOADING.scuff);
    for (const pin of [-1, 1]) draw(shoe, 0.241 + pin * 0.149, 1.85, 0.041, 0.036, 0.012, LOADING.bolt);
  }
  const strip = width * 0.68;
  add('metal', u, 0.312, 1.704, [strip, 0.105, 0.038], LOADING.lip);
  for (let i = 0; i < panes; i++) {
    const x = strip * ((i + 0.5) / panes - 0.5);
    draw(x, 0.319, 1.729, strip / panes * 0.79, 0.061, 0.011, LOADING.paint);
  }
}
