import * as THREE from 'three';
import { seededRandom } from '../random.ts';
import { canvasTexture } from './grocery-mesh.ts';

export const HOSPITAL_ART = {
  size: 2048,
  inset: 6,
  ink: { deep: '#123f47', cream: '#fbf6e8', coral: '#cf6a4b', red: '#b7352b', blue: '#1f5f96', sage: '#5d7d70' },
  font: '"Helvetica Neue", Arial, sans-serif',
  cells: {
    'Point Dume': [0, 0, 2048, 200], 'Pacific Heights': [0, 200, 2048, 200], 'Malibu Beach': [0, 400, 2048, 200],
    mural: [0, 600, 2048, 640], emergency: [0, 1240, 1400, 84], recovery: [0, 1324, 700, 110], lobby: [700, 1324, 700, 110], exit: [1400, 1324, 460, 110],
    reception: [0, 1434, 1024, 240], elevator: [1400, 1240, 460, 84], pulse: [0, 1674, 512, 340], care: [512, 1674, 300, 374], hands: [812, 1674, 300, 374], heart: [1112, 1674, 300, 374], board: [1412, 1674, 400, 300], clock: [1812, 1674, 236, 236],
  },
  names: { weight: 700, size: 118, x: 300, room: 1700, line: 0.55, badge: { x: 40, y: 20, size: 160, letter: 132 } },
  signs: {
    emergency: { text: 'EMERGENCY   ·   OPEN 24 HOURS', field: 'red', size: 54 }, recovery: { text: 'RECOVERY  01', field: 'deep', size: 70 },
    lobby: { text: '↑  LOBBY  /  EXIT', field: 'deep', size: 66 }, exit: { text: 'EXIT  ↑', field: 'deep', size: 70 }, elevator: { text: 'ELEVATOR  TO  ROOF', field: 'sage', size: 44 },
  },
  signLine: 0.54, signRoom: 0.9,
  reception: { title: 'Welcome', titleSize: 118, titleY: 88, line: 'RECEPTION  &  ADMISSIONS', lineSize: 50, lineY: 188 },
  mural: {
    sky: [[0, '#f3d9a8'], [0.45, '#f0b98a'], [0.75, '#e79a7a']], sun: { x: 0.68, y: 0.44, radius: 0.19, colour: '#fbeecb' }, seed: 611,
    ridges: [{ level: 0.52, swell: 46, long: 260, phase: 0.4, colour: '#c58e86' }, { level: 0.6, swell: 38, long: 190, phase: 2.2, colour: '#9b7f86' }],
    waves: [{ level: 0.67, colour: '#7fb2ad' }, { level: 0.75, colour: '#4f918f' }, { level: 0.85, colour: '#2f6f76' }], wave: { swell: 9, long: 95, step: 16 },
    sand: { level: 0.94, colour: '#ead4a6' }, birds: { count: 9, from: 0.12, reach: 0.42, high: 0.14, deep: 0.22, wing: 22, width: 5, colour: '#6d5a63' },
  },
  pulse: {
    field: '#10191c', grid: '#1d3a3a', gridStep: 34, left: 26, right: 356, width: 5,
    traces: [{ y: 84, colour: '#58f0b4', beat: [0, 0, 0, 6, 0, -8, 46, -20, 0, 0, 10, 12, 0, 0], step: 12 }, { y: 180, colour: '#f0cf58', beat: [0, 8, 20, 28, 24, 15, 9, 6, 3, 1], step: 12 }, { y: 274, colour: '#62c4f2', beat: [0, 4, 9, 13, 15, 13, 9, 4, 0, -2], step: 24 }],
    readings: [{ text: '72', y: 104, colour: '#58f0b4' }, { text: '98', y: 200, colour: '#f0cf58' }, { text: '16', y: 296, colour: '#62c4f2' }], readingSize: 76, readingX: 426,
  },
  posters: {
    care: { field: '#d9e6df', ink: '#2f6f76', title: 'WE ARE HERE', line: 'day and night' }, hands: { field: '#f1dfc2', ink: '#b35a3c', title: 'CLEAN HANDS', line: 'twenty seconds, every time' }, heart: { field: '#efd5cb', ink: '#8c3b3a', title: 'WALK A LITTLE', line: 'your heart will notice' },
    titleY: 292, titleSize: 38, lineY: 330, lineSize: 20, middle: 150, mark: 138, margin: 24,
  },
  heart: { lobe: 38, drop: 74, wide: 76 }, sun: { rays: 12, inner: 62, outer: 88, core: 44, width: 9 }, drop: { wide: 44, high: 84 },
  board: { field: '#f6f5ef', ink: '#24506b', lines: ['TODAY', 'Doctor on duty: on the ward', 'Visiting hours: 9 to 9', 'Quiet, please. Someone is healing.'], sizes: [34, 24, 24, 21], from: 52, step: 62, left: 26 },
  clock: { face: '#faf7ee', rim: '#2e3639', ticks: 12, radius: 105, rimWidth: 12, tick: [79, 92], hands: [[-0.9, 50, 10], [0.52, 76, 6]] },
} as const;

const A = HOSPITAL_ART;
const FULL = Math.PI * 2;
export type HospitalCell = keyof typeof A.cells;
type Pen = CanvasRenderingContext2D;

const font = (weight: number, size: number): string => `${weight} ${size}px ${A.font}`;

function wash(ctx: Pen, field: string, width: number, height: number): void {
  ctx.fillStyle = field;
  ctx.fillRect(0, 0, width, height);
}

function paintName(ctx: Pen, name: string, height: number): void {
  const { badge, weight, size, x, room, line } = A.names;
  ctx.fillStyle = A.ink.blue;
  ctx.fillRect(badge.x, badge.y, badge.size, badge.size);
  ctx.fillStyle = A.ink.cream;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.font = font(weight, badge.letter);
  ctx.fillText('H', badge.x + badge.size / 2, badge.y + badge.size * line);
  ctx.textAlign = 'left';
  ctx.font = font(weight, size);
  ctx.fillText(`${name.toUpperCase()} HOSPITAL`, x, height * line, room);
}

function paintMural(ctx: Pen, w: number, h: number): void {
  const { sky, sun, ridges, waves, wave, sand, birds, seed } = A.mural, random = seededRandom(seed);
  const air = ctx.createLinearGradient(0, 0, 0, h);
  for (const [at, colour] of sky) air.addColorStop(at, colour);
  ctx.fillStyle = air;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = sun.colour;
  ctx.beginPath();
  ctx.arc(w * sun.x, h * sun.y, h * sun.radius, 0, FULL);
  ctx.fill();
  const layer = (level: number, colour: string, rise: (x: number) => number): void => {
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let x = 0; x <= w; x += wave.step) ctx.lineTo(x, h * level - rise(x));
    ctx.lineTo(w, h);
    ctx.fill();
  };
  for (const { level, swell, long, phase, colour } of ridges) layer(level, colour, (x) => swell * (1 + Math.sin(x / long + phase)) * Math.max(0, 1 - x / w));
  waves.forEach(({ level, colour }, i) => layer(level, colour, (x) => wave.swell * Math.sin(x / wave.long + i * 2)));
  layer(sand.level, sand.colour, (x) => wave.swell * Math.sin(x / (wave.long * 3)));
  ctx.strokeStyle = birds.colour;
  ctx.lineWidth = birds.width;
  ctx.lineCap = 'round';
  for (let i = 0; i < birds.count; i++) {
    const x = w * (birds.from + random() * birds.reach), y = h * (birds.high + random() * birds.deep), wing = birds.wing * (0.6 + random() * 0.6);
    ctx.beginPath();
    ctx.moveTo(x - wing, y - wing * 0.4);
    ctx.quadraticCurveTo(x - wing * 0.4, y - wing * 0.6, x, y);
    ctx.quadraticCurveTo(x + wing * 0.4, y - wing * 0.6, x + wing, y - wing * 0.4);
    ctx.stroke();
  }
}

function paintPulse(ctx: Pen, w: number, h: number): void {
  const { field, grid, gridStep, traces, readings, readingSize, readingX, left, right, width } = A.pulse;
  wash(ctx, field, w, h);
  ctx.fillStyle = grid;
  for (let x = 0; x < w; x += gridStep) ctx.fillRect(x, 0, 1, h);
  for (let y = 0; y < h; y += gridStep) ctx.fillRect(0, y, w, 1);
  ctx.lineWidth = width;
  ctx.lineJoin = 'round';
  for (const { y, colour, beat, step } of traces) {
    ctx.strokeStyle = colour;
    ctx.beginPath();
    ctx.moveTo(left, y);
    for (let x = left, i = 0; x < right; x += step, i++) ctx.lineTo(x, y - (beat[i % beat.length] ?? 0));
    ctx.stroke();
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.font = font(700, readingSize);
  for (const { text, y, colour } of readings) {
    ctx.fillStyle = colour;
    ctx.fillText(text, readingX, y);
  }
}

function paintMark(ctx: Pen, kind: keyof typeof MARKS, x: number, y: number): void {
  ctx.save();
  ctx.translate(x, y);
  MARKS[kind](ctx);
  ctx.restore();
}

const MARKS = {
  care(ctx: Pen) {
    const { rays, inner, outer, core, width } = A.sun;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, core, 0, FULL);
    ctx.fill();
    for (let i = 0; i < rays; i++) {
      const turn = i / rays * FULL;
      ctx.beginPath();
      ctx.moveTo(Math.cos(turn) * inner, Math.sin(turn) * inner);
      ctx.lineTo(Math.cos(turn) * outer, Math.sin(turn) * outer);
      ctx.stroke();
    }
  },
  hands(ctx: Pen) {
    const { wide, high } = A.drop;
    ctx.beginPath();
    ctx.moveTo(0, -high);
    ctx.bezierCurveTo(wide * 0.5, -high * 0.3, wide, 0, wide, high * 0.35);
    ctx.arc(0, high * 0.35, wide, 0, Math.PI);
    ctx.bezierCurveTo(-wide, 0, -wide * 0.5, -high * 0.3, 0, -high);
    ctx.fill();
  },
  heart(ctx: Pen) {
    const { lobe, drop, wide } = A.heart;
    ctx.beginPath();
    ctx.arc(-lobe, -lobe / 2, lobe, Math.PI, FULL);
    ctx.arc(lobe, -lobe / 2, lobe, Math.PI, FULL);
    ctx.bezierCurveTo(wide, lobe * 0.6, lobe * 0.5, drop * 0.8, 0, drop);
    ctx.bezierCurveTo(-lobe * 0.5, drop * 0.8, -wide, lobe * 0.6, -wide, -lobe / 2);
    ctx.fill();
  },
};

function paintPoster(ctx: Pen, kind: keyof typeof MARKS, w: number, h: number): void {
  const { titleY, titleSize, lineY, lineSize, middle, mark, margin } = A.posters, { field, ink, title, line } = A.posters[kind];
  wash(ctx, field, w, h);
  ctx.fillStyle = ink;
  ctx.strokeStyle = ink;
  paintMark(ctx, kind, middle, mark);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.font = font(800, titleSize);
  ctx.fillText(title, middle, titleY, w - margin);
  ctx.font = font(500, lineSize);
  ctx.fillText(line, middle, lineY, w - margin);
}

function paintClock(ctx: Pen, size: number): void {
  const { face, rim, ticks, radius, rimWidth, tick, hands } = A.clock;
  ctx.translate(size / 2, size / 2);
  ctx.fillStyle = face;
  ctx.strokeStyle = rim;
  ctx.lineCap = 'round';
  ctx.lineWidth = rimWidth;
  ctx.beginPath();
  ctx.arc(0, 0, radius - rimWidth / 2, 0, FULL);
  ctx.fill();
  ctx.stroke();
  const ray = (turn: number, from: number, to: number, width: number): void => {
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(Math.sin(turn) * from, -Math.cos(turn) * from);
    ctx.lineTo(Math.sin(turn) * to, -Math.cos(turn) * to);
    ctx.stroke();
  };
  for (let i = 0; i < ticks; i++) ray(i / ticks * FULL, tick[0], tick[1], rimWidth / 3);
  for (const [turn, long, width] of hands) ray(turn, 0, long, width);
}

function paintSign(ctx: Pen, kind: keyof typeof A.signs, w: number, h: number): void {
  const { text, field, size } = A.signs[kind];
  wash(ctx, A.ink[field], w, h);
  ctx.fillStyle = A.ink.cream;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = font(700, size);
  ctx.fillText(text, w / 2, h * A.signLine, w * A.signRoom);
}

function paintReception(ctx: Pen, w: number, h: number): void {
  const { title, titleSize, titleY, line, lineSize, lineY } = A.reception;
  wash(ctx, A.ink.cream, w, h);
  ctx.fillStyle = A.ink.deep;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = font(600, titleSize);
  ctx.fillText(title, w / 2, titleY, w * A.signRoom);
  ctx.font = font(600, lineSize);
  ctx.fillText(line, w / 2, lineY, w * A.signRoom);
}

function paintBoard(ctx: Pen, w: number, h: number): void {
  const { field, ink, lines, sizes, from, step, left } = A.board;
  wash(ctx, field, w, h);
  ctx.fillStyle = ink;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  lines.forEach((line, i) => {
    ctx.font = font(600, sizes[i] ?? sizes[0]);
    ctx.fillText(line, left, from + i * step, w - 2 * left);
  });
}

function paintCell(ctx: Pen, cell: HospitalCell, w: number, h: number): void {
  switch (cell) {
    case 'Point Dume': case 'Pacific Heights': case 'Malibu Beach': return paintName(ctx, cell, h);
    case 'mural': return paintMural(ctx, w, h);
    case 'emergency': case 'recovery': case 'lobby': case 'exit': case 'elevator': return paintSign(ctx, cell, w, h);
    case 'reception': return paintReception(ctx, w, h);
    case 'pulse': return paintPulse(ctx, w, h);
    case 'care': case 'hands': case 'heart': return paintPoster(ctx, cell, w, h);
    case 'board': return paintBoard(ctx, w, h);
    case 'clock': return paintClock(ctx, w);
  }
}

export const hospitalCells = (): readonly HospitalCell[] => Object.keys(A.cells).filter((name): name is HospitalCell => name in A.cells);

let sheet: THREE.Texture | null = null;

export function hospitalArt(): THREE.Texture {
  sheet ??= typeof document === 'undefined' ? new THREE.Texture() : paintSheet();
  return sheet;
}

function paintSheet(): THREE.Texture {
  return canvasTexture(A.size, A.size, (ctx) => {
    ctx.clearRect(0, 0, A.size, A.size);
    for (const cell of hospitalCells()) {
      const [x, y, w, h] = A.cells[cell];
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      ctx.clip();
      ctx.translate(x, y);
      paintCell(ctx, cell, w, h);
      ctx.restore();
    }
  });
}

export interface Print {
  readonly cell: HospitalCell;
  readonly at: readonly [u: number, y: number, v: number];
  readonly width: number;
  readonly yaw?: number;
}

export function printHeight(cell: HospitalCell, width: number): number {
  const [, , w, h] = A.cells[cell];
  return width * h / w;
}

export function hospitalPrints(prints: readonly Print[]): THREE.BufferGeometry {
  const positions: number[] = [], normals: number[] = [], uvs: number[] = [], indices: number[] = [];
  for (const { cell, at: [u, y, v], width, yaw = 0 } of prints) {
    const [x0, y0, w, h] = A.cells[cell], tall = printHeight(cell, width), first = positions.length / 3, cos = Math.cos(yaw), sin = Math.sin(yaw);
    for (const [s, t] of [[0, 0], [1, 0], [1, 1], [0, 1]] as const) {
      const across = (s - 0.5) * width;
      positions.push(u + across * cos, y + (t - 0.5) * tall, v - across * sin);
      normals.push(sin, 0, cos);
      uvs.push((x0 + A.inset + s * (w - 2 * A.inset)) / A.size, 1 - (y0 + A.inset + (1 - t) * (h - 2 * A.inset)) / A.size);
    }
    indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  return geometry;
}
