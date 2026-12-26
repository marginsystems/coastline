import { seededRandom } from '../random.ts';

export const GROCERY_ART = {
  vines: {
    pixels: [512, 640], seed: 4417, plants: 2, greens: ['#2c4a26', '#3a5f2e', '#4c7437', '#638a44', '#7d9c52'], spare: '#3a5f2e',
    crown: { base: 0.3, swell: 0.2, pitch: 9, turn: 2, ripple: 0.13, ripplePitch: 23, rippleTurn: 5 },
    stems: { count: 7, colour: '#5b4630', width: 4, sway: 40, low: 0.75, high: 0.55, under: 0.08 },
    leaves: { count: 1500, gather: 0.8, margin: 16, size: 9, spread: 11, slim: 0.55, layers: 3.4, mix: 1.8, vein: '#ffffff22', veinWidth: 1.5 },
  },
  mural: {
    pixels: [2048, 616], sky: [[0, '#e9b872'], [0.62, '#e98f62'], [1, '#d2654c']], sun: { colour: '#f6e3b4', x: 0.77, y: 0.5, radius: 0.29 },
    waves: [{ level: 0.56, swell: 13, phase: 0.4, colour: '#4f8f8c' }, { level: 0.68, swell: 17, phase: 2.1, colour: '#34706f' }, { level: 0.81, swell: 15, phase: 4.2, colour: '#23524f' }],
    water: { step: 16, long: 150, short: 61, chop: 0.3, double: 2 },
    grass: { count: 260, seed: 8121, colours: ['#2f5a3f', '#5b7f42', '#8c9d4e', '#c0ab5c'], spare: '#2f5a3f', rightShare: 0.4, rightFrom: 0.86, rightReach: 0.16, leftReach: 0.2, low: 0.26, tall: 0.5, upright: 0.4, lean: 110, width: 4, widen: 7, root: 8, bend: 0.2, knee: 0.6 },
    ink: '#fbf1d8', x: 0.45,
    lines: [{ text: 'Saltgrass', font: 'bold 190px Georgia, serif', y: 0.4, room: 0.5 }, { text: 'GROWN HERE   ·   CAUGHT HERE   ·   EATEN HERE', font: 'bold 50px Helvetica, Arial, sans-serif', y: 0.64, room: 0.52 }],
  },
  posters: {
    pixels: [384, 384], margin: 40, title: { font: 'bold 52px Georgia, serif', y: 324 }, line: { font: 'italic 25px Georgia, serif', y: 358 },
    cards: [
      { kind: 'round', title: 'PEACHES', line: 'ripe this week', field: '#f0c27a', ink: '#8c3b22', fruit: '#e8824a', leaf: '#5b7f42' },
      { kind: 'loaf', title: 'BAKERY', line: 'out of the oven at 6', field: '#e9dcc0', ink: '#6b4226', fruit: '#c98a4b', leaf: '#a4693a' },
      { kind: 'lettuce', title: 'GREENS', line: 'cut this morning', field: '#cfd8ad', ink: '#2f5a3f', fruit: '#6f9a45', leaf: '#3f6f3a' },
      { kind: 'lemon', title: 'LEMONS', line: 'from the valley', field: '#b9d3cf', ink: '#21493f', fruit: '#f0cd3f', leaf: '#4c7a3e' },
      { kind: 'round', title: 'TOMATOES', line: 'on the vine', field: '#f2dfc2', ink: '#7c2a1e', fruit: '#cf4030', leaf: '#4c7a3e' },
      { kind: 'round', title: 'PLUMS', line: 'sweet and dark', field: '#e3cfd0', ink: '#4b2440', fruit: '#6d3560', leaf: '#5b7f42' },
    ],
  },
  fruit: {
    spots: [[128, 150, 62], [252, 146, 66], [190, 196, 70]], squat: { round: 1, lemon: 0.76 }, middle: 190, turn: 260, wide: 1.06,
    light: { x: 0.3, y: 0.4, from: 0.1, to: 1.15 }, shine: '#fff3cf', body: [0.3, 0.75], leaf: { x: 16, y: 4, long: 26, thin: 10, turn: -0.45 },
  },
  loaf: {
    spots: [[150, 110, -0.5], [236, 150, -0.35], [176, 208, -0.12]], long: 112, thick: 36, top: '#eac07e', middle: 0.5,
    slash: { colour: '#f6e0b0', width: 8, at: [-60, -20, 20, 60], from: [-14, 14], bend: [-2, -6], to: [16, -20] },
  },
  lettuce: {
    rings: [{ radius: 112, leaves: 13, colour: 'deep' }, { radius: 88, leaves: 11, colour: 'bright' }, { radius: 62, leaves: 9, colour: '#93b75a' }, { radius: 36, leaves: 7, colour: '#bcd17f' }, { radius: 15, leaves: 5, colour: '#dbe5ab' }],
    x: 192, y: 156, across: 0.62, down: 0.52, twist: 0.4, long: 0.42, thin: 0.3, least: 6, edge: '#1f3d2433', edgeWidth: 3,
  },
  names: {
    pixels: [1024, 128], ink: '#f6ecd4', font: 'bold 92px Georgia, serif', line: 0.52, margin: 24,
    names: [
      { text: 'Fresh Produce', wall: 'left', at: 33, width: 7.4 }, { text: 'Dairy  &  Eggs', wall: 'back', at: 38, width: 7.4 },
      { text: 'Meat  &  Seafood', wall: 'back', at: 66, width: 7.4 }, { text: 'Bakery', wall: 'right', at: 37, width: 7.4 },
      { text: 'Thank you, see you soon', wall: 'front', at: 52.5, width: 7.4 },
    ],
  },
  aisles: {
    pixels: [256, 116], sharp: 2, paper: '#f6ecd4', tab: { colour: '#2f5a4f', width: 78 }, rule: { colour: '#d2502c', width: 5 },
    number: { font: 'bold 62px Georgia, serif', x: 39, y: 0.52, room: 68 }, word: { colour: '#21493f', font: 'bold 25px Helvetica, Arial, sans-serif', x: 170, y: 0.5, room: 158 },
    goods: ['OATS · FLAKES', 'RICE · ORZO', 'SEA SALT', 'COCOA', 'GRANOLA', 'CRISPS', 'PASTA', 'BAKING', 'TEA · COFFEE', 'SNACKS', 'JUICE', 'HOME'],
  },
  vinyl: {
    pixels: 1024, across: 8, shades: ['#d9ccb0', '#d3c5a7', '#ddd1b8', '#d6c9ad'], inlay: '#8fa08c', step: 2, seed: 5113,
    flecks: { count: 70, light: '#ffffff2e', dark: '#5a4a3426', lightShare: 0.5, size: 1, spread: 3 }, joint: { colour: '#6e634f55', width: 1.5 },
  },
} as const;

const ART = GROCERY_ART;
const FULL_TURN = Math.PI * 2;

export function paintVines(ctx: CanvasRenderingContext2D): void {
  const { pixels: [w, h], seed, plants, greens, spare, crown: c, stems, leaves } = ART.vines, random = seededRandom(seed);
  ctx.clearRect(0, 0, plants * w, h);
  for (let plant = 0; plant < plants; plant++) {
    const crown = (x: number): number => c.base + c.swell * Math.sin(x * c.pitch + plant * c.turn) + c.ripple * Math.sin(x * c.ripplePitch + plant * c.rippleTurn);
    ctx.lineCap = 'round';
    ctx.strokeStyle = stems.colour;
    for (let stem = 0; stem < stems.count; stem++) {
      const across = (stem + 0.5) / stems.count, x = plant * w + (stem + 0.5) * w / stems.count;
      ctx.lineWidth = stems.width;
      ctx.beginPath();
      ctx.moveTo(x, h);
      ctx.bezierCurveTo(x + stems.sway, h * stems.low, x - stems.sway, h * stems.high, x + (random() - 0.5) * stems.sway, h * (crown(across) + stems.under));
      ctx.stroke();
    }
    for (let i = 0; i < leaves.count; i++) {
      const across = random(), top = crown(across), depth = random() ** leaves.gather;
      const x = plant * w + leaves.margin + across * (w - 2 * leaves.margin), y = h * (top + (1 - top) * depth);
      const size = leaves.size + random() * leaves.spread, turn = random() * FULL_TURN;
      ctx.fillStyle = greens[Math.min(greens.length - 1, Math.floor(i / leaves.count * leaves.layers + random() * leaves.mix))] ?? spare;
      ctx.beginPath();
      ctx.ellipse(x, y, size, size * leaves.slim, turn, 0, FULL_TURN);
      ctx.fill();
      ctx.strokeStyle = leaves.vein;
      ctx.lineWidth = leaves.veinWidth;
      ctx.beginPath();
      ctx.moveTo(x - Math.cos(turn) * size, y - Math.sin(turn) * size);
      ctx.lineTo(x + Math.cos(turn) * size, y + Math.sin(turn) * size);
      ctx.stroke();
    }
  }
}

function paintGrass(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const g = ART.mural.grass, random = seededRandom(g.seed);
  ctx.lineCap = 'round';
  for (let i = 0; i < g.count; i++) {
    const right = random() < g.rightShare, x = right ? w * (g.rightFrom + random() * g.rightReach) : w * random() * g.leftReach;
    const tall = h * (g.low + random() * g.tall), lean = (random() - g.upright) * g.lean;
    ctx.strokeStyle = g.colours[Math.floor(random() * g.colours.length)] ?? g.spare;
    ctx.lineWidth = g.width + random() * g.widen;
    ctx.beginPath();
    ctx.moveTo(x, h + g.root);
    ctx.quadraticCurveTo(x + lean * g.bend, h - tall * g.knee, x + lean, h - tall);
    ctx.stroke();
  }
}

export function paintMural(ctx: CanvasRenderingContext2D): void {
  const { pixels: [w, h], sky, sun, waves, water, ink, x: middle, lines } = ART.mural;
  const air = ctx.createLinearGradient(0, 0, 0, h);
  for (const [at, colour] of sky) air.addColorStop(at, colour);
  ctx.fillStyle = air;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = sun.colour;
  ctx.beginPath();
  ctx.arc(w * sun.x, h * sun.y, h * sun.radius, 0, FULL_TURN);
  ctx.fill();
  for (const { level, swell, phase, colour } of waves) {
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let x = 0; x <= w; x += water.step) ctx.lineTo(x, h * level + Math.sin(x / water.long + phase) * swell + Math.sin(x / water.short + phase * water.double) * swell * water.chop);
    ctx.lineTo(w, h);
    ctx.fill();
  }
  paintGrass(ctx, w, h);
  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const { text, font, y, room } of lines) {
    ctx.font = font;
    ctx.fillText(text, w * middle, h * y, w * room);
  }
}

function paintFruit(ctx: CanvasRenderingContext2D, squat: number, fruit: string, shade: string, green: string): void {
  const { spots, middle, turn, wide, light, shine, body, leaf } = ART.fruit;
  for (const [x, y, r] of spots) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate((x - middle) / turn);
    ctx.scale(wide, squat);
    const ball = ctx.createRadialGradient(-r * light.x, -r * light.y, r * light.from, 0, 0, r * light.to);
    ball.addColorStop(0, shine);
    for (const at of body) ball.addColorStop(at, fruit);
    ball.addColorStop(1, shade);
    ctx.fillStyle = ball;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, FULL_TURN);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = green;
    ctx.beginPath();
    ctx.ellipse(x + leaf.x, y - r * squat - leaf.y, leaf.long, leaf.thin, leaf.turn, 0, FULL_TURN);
    ctx.fill();
  }
}

function paintLoaves(ctx: CanvasRenderingContext2D, crust: string, shade: string): void {
  const { spots, long, thick, top, middle, slash } = ART.loaf;
  for (const [x, y, turn] of spots) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(turn);
    const bake = ctx.createLinearGradient(0, -thick, 0, thick);
    bake.addColorStop(0, top);
    bake.addColorStop(middle, crust);
    bake.addColorStop(1, shade);
    ctx.fillStyle = bake;
    ctx.beginPath();
    ctx.ellipse(0, 0, long, thick, 0, 0, FULL_TURN);
    ctx.fill();
    ctx.strokeStyle = slash.colour;
    ctx.lineWidth = slash.width;
    ctx.lineCap = 'round';
    for (const at of slash.at) {
      ctx.beginPath();
      ctx.moveTo(at + slash.from[0], slash.from[1]);
      ctx.quadraticCurveTo(at + slash.bend[0], slash.bend[1], at + slash.to[0], slash.to[1]);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function paintLettuce(ctx: CanvasRenderingContext2D, bright: string, deep: string): void {
  const l = ART.lettuce;
  l.rings.forEach(({ radius, leaves, colour }, ring) => {
    for (let i = 0; i < leaves; i++) {
      const turn = i / leaves * FULL_TURN + ring * l.twist;
      ctx.fillStyle = colour === 'deep' ? deep : colour === 'bright' ? bright : colour;
      ctx.strokeStyle = l.edge;
      ctx.lineWidth = l.edgeWidth;
      ctx.beginPath();
      ctx.ellipse(l.x + Math.cos(turn) * radius * l.across, l.y + Math.sin(turn) * radius * l.down, radius * l.long + l.least, radius * l.thin + l.least, turn, 0, FULL_TURN);
      ctx.fill();
      ctx.stroke();
    }
  });
}

export function paintPosters(ctx: CanvasRenderingContext2D): void {
  const { pixels: [w, h], margin, title: head, line: foot, cards } = ART.posters;
  cards.forEach(({ kind, title, line, field, ink, fruit, leaf }, i) => {
    ctx.save();
    ctx.translate(i * w, 0);
    ctx.fillStyle = field;
    ctx.fillRect(0, 0, w, h);
    if (kind === 'loaf') paintLoaves(ctx, fruit, ink);
    else if (kind === 'lettuce') paintLettuce(ctx, fruit, leaf);
    else paintFruit(ctx, ART.fruit.squat[kind], fruit, ink, leaf);
    ctx.fillStyle = ink;
    ctx.textAlign = 'center';
    for (const { text, font, y } of [{ text: title, ...head }, { text: line, ...foot }]) {
      ctx.font = font;
      ctx.fillText(text, w / 2, y, w - margin);
    }
    ctx.restore();
  });
}

export function paintNames(ctx: CanvasRenderingContext2D): void {
  const { pixels: [w, h], ink, font, line, margin, names } = ART.names;
  ctx.clearRect(0, 0, w, h * names.length);
  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = font;
  names.forEach(({ text }, i) => ctx.fillText(text, w / 2, h * (i + line), w - margin));
}

export function paintAisles(ctx: CanvasRenderingContext2D): void {
  const { pixels: [w, h], sharp, paper, tab, rule, number, word, goods } = ART.aisles;
  ctx.scale(sharp, sharp);
  goods.forEach((text, i) => {
    ctx.fillStyle = paper;
    ctx.fillRect(0, i * h, w, h);
    ctx.fillStyle = tab.colour;
    ctx.fillRect(0, i * h, tab.width, h);
    ctx.fillStyle = rule.colour;
    ctx.fillRect(tab.width, i * h, rule.width, h);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillStyle = paper;
    ctx.font = number.font;
    ctx.fillText(String(i + 1), number.x, (i + number.y) * h, number.room);
    ctx.fillStyle = word.colour;
    ctx.font = word.font;
    ctx.fillText(text, word.x, (i + word.y) * h, word.room);
  });
}

export function paintVinyl(ctx: CanvasRenderingContext2D): void {
  const { pixels, across, shades, inlay, step, seed, flecks, joint } = ART.vinyl, size = pixels / across, random = seededRandom(seed);
  for (let row = 0; row < across; row++) for (let column = 0; column < across; column++) {
    const x = column * size, y = row * size;
    ctx.fillStyle = (row + step * column) % across === 0 ? inlay : shades[Math.floor(random() * shades.length)] ?? inlay;
    ctx.fillRect(x, y, size, size);
    for (let fleck = 0; fleck < flecks.count; fleck++) {
      ctx.fillStyle = random() < flecks.lightShare ? flecks.light : flecks.dark;
      ctx.fillRect(x + random() * size, y + random() * size, flecks.size + random() * flecks.spread, flecks.size + random() * flecks.spread);
    }
    ctx.fillStyle = joint.colour;
    ctx.fillRect(x, y, size, joint.width);
    ctx.fillRect(x, y, joint.width, size);
  }
}
