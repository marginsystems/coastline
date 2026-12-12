import type { HomeLayout } from '../../../sim/world/home-layout.ts';
import { PORCH, porchLayout } from '../../../sim/world/porches.ts';
import type { AddPart, CoastalHome } from './town-architecture.ts';

const PAINT = {
  mat: 0x745641, zinc: 0x837868, patina: 0x523c27, iron: 0x393a33, slats: 0xc1baa2,
  plank: [0x998576, 0x92725b, 0x7d796e, 0x817769], gutter: 0x675f53, shade: 0x4f4940,
  siding: [0xbaa68e, 0xb3b69f, 0x9cabb0, 0xd7cbb2], casing: 0xf0e9d6,
  slatPitch: 0.132, boardPitch: 0.151, eaveSpacing: 0.52, stepReveal: 0.037, deckReveal: 0.034,
} as const;

export function homePorch(solid: AddPart, add: AddPart, near: AddPart, plan: HomeLayout, home: CoastalHome, form: number) {
  const { decking, tread, supports, beam, canopy, entry, width, depth, top, stand, floor, opening } = porchLayout(plan, form);
  const { trim, door, roofing } = home;
  const plank = PAINT.plank[form] ?? PAINT.plank[0];
  const piece = (part: typeof decking, key: 'timber' | 'stucco' | 'metal', tint: number) =>
    solid(key, part.u, part.y, part.outset, part.size, tint);
  piece(decking, 'stucco', home.walls);
  piece(tread, 'stucco', home.walls);
  piece(beam, 'timber', trim);
  piece(canopy, 'metal', roofing);
  const boards = Math.ceil(depth / PAINT.boardPitch);
  for (let i = 0; i < boards; i++) {
    near('timber', entry, floor, depth * (i + 0.5) / boards, [width, 0.019, depth / boards - 0.004], plank);
  }
  add('timber', entry, floor - 0.04, depth, [width + 0.04, 0.098, PAINT.deckReveal], trim);
  add('timber', entry, PORCH.step - 0.017, tread.outset, [opening + 0.036, PAINT.stepReveal, PORCH.tread + 0.032], plank);
  add('timber', entry, floor + 0.017, depth * 0.43, [1.02, 0.014, 0.49], PAINT.mat);
  const edge = depth + PORCH.overhang;
  add('timber', entry, top + 0.021, edge, [canopy.size[0], 0.136, 0.064], trim);
  add('metal', entry, top + PORCH.roof, edge + 0.023, [canopy.size[0] + 0.035, 0.049, 0.07], PAINT.gutter);
  const count = Math.ceil(width / PAINT.eaveSpacing);
  for (let i = 0; i <= count; i++) {
    const x = entry + width * (i / count - 0.5);
    add('timber', x, top - 0.043, edge / 2, [0.082, 0.086, edge], form === 1 ? door : trim);
  }
  for (const { foot, post, rail, side } of supports) {
    piece(foot, 'stucco', home.walls);
    piece(post, 'timber', trim);
    const x = foot.u, cap = foot.size[0] + 0.056;
    add('timber', x, PORCH.plinth, stand, [cap, 0.082, cap], trim);
    add('timber', x, top - PORCH.beam, stand, [cap, 0.112, cap], trim);
    add('metal', x, floor + 0.039, stand, [cap, 0.074, cap], PAINT.zinc);
    const bracket = post.size[0] * 0.5;
    near('metal', x, top - 0.23, stand + bracket, [0.104, 0.28, 0.018], PAINT.iron);
    for (const h of [0.132, 0.282]) near('metal', x, top - h, stand + bracket + 0.014, [0.035, 0.033, 0.022], PAINT.zinc);
    if (rail) {
      const span = rail.size[0], n = Math.ceil(span / PAINT.slatPitch);
      const y0 = floor + 0.102, y1 = PORCH.handrail - PORCH.cap;
      add('timber', rail.u, y0, stand, [span, 0.08, 0.087], trim);
      add('timber', rail.u, y1 + PORCH.cap / 2, stand, [span + 0.02, PORCH.cap, PORCH.railDepth], trim);
      add('timber', entry + side * opening / 2, (floor + y1) / 2, stand, [0.094, y1 - floor, 0.098], trim);
      for (let k = 0; k < n; k++) {
        add('timber', rail.u + ((k + 0.5) / n - 0.5) * span, (y0 + y1) / 2, stand,
          [form === 1 ? 0.068 : 0.045, y1 - y0, 0.05], trim);
      }
    }
  }
}

export function entryJoinery(add: AddPart, near: AddPart, plan: HomeLayout, home: CoastalHome, form: number) {
  const x = plan.entry.x, w = plan.entry.width;
  const { door, trim } = home;
  const glazing = plan.window;
  const wall = PAINT.siding[form] ?? PAINT.siding[0];
  for (const side of [-1, 1]) {
    const jamb = x + side * (w / 2 + 0.065);
    add('timber', jamb, 1.261, 0.381, [0.119, 1.99, 0.039], trim);
    add('timber', x + side * w * 0.419, 1.234, 0.225, [0.093, 1.92, 0.03], door);
    add('timber', x + side * w * 0.274, 1.482, 0.251, [0.038, 0.411, 0.029], trim);
    near('timber', x + side * w * 0.09, 1.482, 0.251, [0.018, 0.37, 0.024], trim);
    add('timber', x, 1.482 + side * 0.19, 0.251, [w * 0.548, 0.038, 0.028], trim);
    const centre = x + side * 0.221;
    near('timber', centre, 0.565, 0.23, [0.374, 0.352, 0.021], door);
    const around = x + side * 1.788;
    const wide = form === 2 ? 1.53 : 1.35;
    const panel = form === 0 || form === 2;
    add('timber', around, 1.513, 0.039, [wide, 1.544, 0.073], panel ? PAINT.shade : wall);
    add('timber', around, 0.721, 0.113, [wide + 0.11, 0.075, 0.245], trim);
    for (const s of [-1, 1]) {
      add('timber', around + s * (wide / 2 - 0.022), 1.513, 0.085, [0.07, 1.557, 0.078], trim);
      add('timber', around, 1.513 + s * 0.744, 0.095, [wide, 0.058, 0.065], trim);
    }
    const count = panel ? 16 : 10;
    for (let n = 0; n < count; n++) {
      const y = 0.796 + (n + 0.5) * 1.433 / count;
      add('timber', around, y, 0.104, [wide - 0.096, 1.414 / count, 0.052], panel ? home.door : wall, panel ? -0.44 : -0.085);
    }
    add('metal', around, 1.504, 0.156, [0.043, 1.46, 0.038], trim);
    const edge = glazing.x + side * (glazing.width * 0.5 + 0.078);
    add('timber', edge, 1.515, 0.084, [0.106, 2.07, 0.16], trim);
    add('timber', glazing.x + side * glazing.width * 0.374, 1.52, -0.203, [glazing.width * 0.245, 1.92, 0.058], PAINT.casing);
    for (let n = 0; n < 7; n++) {
      const u = glazing.x + side * glazing.width * (0.265 + 0.034 * n);
      near('timber', u, 1.52, -0.159, [0.047, 1.91, 0.054], PAINT.slats);
    }
  }
  add('timber', glazing.x, 2.566, 0.08, [glazing.width + 0.4, 0.159, 0.24], trim);
  add('timber', glazing.x, 0.496, 0.111, [glazing.width + 0.38, 0.096, 0.328], trim);
  add('timber', glazing.x, 2.067, 0.055, [glazing.width, 0.055, 0.107], trim);
  add('timber', x, 2.365, 0.297, [w + 0.413, 0.105, 0.264], trim);
  add('timber', x, 0.329, 0.23, [w - 0.06, 0.102, 0.027], door);
  add('metal', x + w * 0.32, 1.072, 0.257, [0.09, 0.244, 0.041], PAINT.patina);
  for (const u of [-0.205, 0.205]) near('metal', x + u, 1.988, 0.26, [0.012, 0.012, 0.01], PAINT.zinc);
}
