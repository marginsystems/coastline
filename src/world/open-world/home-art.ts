import * as THREE from 'three';
import { canvasTexture } from './grocery-mesh.ts';
import { sheetGeometry, type SheetPrint, type SheetRect } from './print-sheet.ts';

type Mark =
  | readonly ['fill', colour: string]
  | readonly ['fade', top: string, bottom: string, until: number]
  | readonly ['rect', x: number, y: number, width: number, height: number, colour: string]
  | readonly ['disc', x: number, y: number, radius: number, colour: string]
  | readonly ['half', x: number, y: number, radius: number, turn: number, colour: string]
  | readonly ['wave', level: number, swell: number, long: number, phase: number, colour: string]
  | readonly ['leaf', x: number, y: number, long: number, wide: number, turn: number, colour: string]
  | readonly ['line', x0: number, y0: number, x1: number, y1: number, width: number, colour: string]
  | readonly ['frame', inset: number, width: number, colour: string]
  | readonly ['stripes', count: number, share: number, colour: string]
  | readonly ['diamonds', across: number, down: number, size: number, colour: string]
  | readonly ['thread', every: number, colour: string];

export const HOME_ART = {
  size: [2048, 1024],
  inset: 4,
  edge: 4,
  cells: {
    rugCoast: [0, 0, 512, 340], rugTerra: [512, 0, 512, 340], rugSage: [1024, 0, 512, 340], rugIndigo: [1536, 0, 512, 340],
    botanical: [0, 340, 300, 400], shapes: [300, 340, 300, 400], palm: [600, 340, 300, 400], sea: [900, 340, 400, 300], surf: [1300, 340, 400, 300], clock: [1700, 340, 280, 280],
    coast: [0, 740, 860, 280], photos: [860, 740, 400, 280], hills: [1260, 740, 400, 280],
  },
  marks: {
    rugCoast: [['fill', '#d8cfbb'], ['frame', 0.03, 0.02, '#33636e'], ['frame', 0.08, 0.008, '#33636e'], ['stripes', 9, 0.16, '#7fa3a1'], ['diamonds', 9, 1, 0.09, '#33636e'], ['thread', 5, '#00000012']],
    rugTerra: [['fill', '#a9583a'], ['frame', 0.035, 0.03, '#e2c79b'], ['diamonds', 6, 3, 0.13, '#e2c79b'], ['diamonds', 6, 3, 0.07, '#6d3226'], ['frame', 0.1, 0.008, '#6d3226'], ['thread', 5, '#00000014']],
    rugSage: [['fill', '#8b9a7f'], ['frame', 0.04, 0.016, '#ece4cf'], ['diamonds', 8, 5, 0.05, '#ece4cf'], ['frame', 0.1, 0.02, '#55664f'], ['thread', 5, '#00000012']],
    rugIndigo: [['fill', '#33425c'], ['frame', 0.03, 0.012, '#d9c9a4'], ['stripes', 5, 0.3, '#4d6184'], ['diamonds', 5, 1, 0.2, '#d9c9a4'], ['diamonds', 5, 1, 0.12, '#a5553d'], ['thread', 5, '#ffffff0e']],
    botanical: [['fill', '#efe7d6'], ['line', 0.5, 0.94, 0.5, 0.2, 0.008, '#4f6b4a'], ['leaf', 0.5, 0.3, 0.3, 0.11, -0.5, '#55784f'], ['leaf', 0.5, 0.3, 0.3, 0.11, 0.5, '#6b8c5d'], ['leaf', 0.5, 0.48, 0.36, 0.13, -0.95, '#48693f'], ['leaf', 0.5, 0.48, 0.36, 0.13, 0.95, '#5f8354'], ['leaf', 0.5, 0.67, 0.38, 0.14, -1.2, '#6b8c5d'], ['leaf', 0.5, 0.67, 0.38, 0.14, 1.2, '#48693f'], ['leaf', 0.5, 0.22, 0.2, 0.09, 0, '#7d9b68']],
    shapes: [['fill', '#e9dcc6'], ['disc', 0.62, 0.3, 0.2, '#c8663f'], ['half', 0.38, 0.62, 0.27, 0, '#2f5f68'], ['half', 0.62, 0.62, 0.2, Math.PI, '#d9a441'], ['rect', 0.2, 0.74, 0.6, 0.035, '#3a3733'], ['rect', 0.2, 0.8, 0.42, 0.035, '#c8663f'], ['disc', 0.27, 0.24, 0.07, '#3a3733']],
    palm: [['fade', '#f6c58a', '#e58a6d', 0.8], ['disc', 0.68, 0.56, 0.15, '#fbe6b5'], ['wave', 0.8, 0.01, 0.2, 0, '#2f5b68'], ['wave', 0.9, 0.016, 0.3, 1, '#23434f'], ['line', 0.34, 0.92, 0.42, 0.34, 0.022, '#2a2f33'], ['leaf', 0.42, 0.34, 0.3, 0.07, -1.35, '#2a2f33'], ['leaf', 0.42, 0.34, 0.3, 0.07, -0.6, '#2a2f33'], ['leaf', 0.42, 0.34, 0.3, 0.07, 0.3, '#2a2f33'], ['leaf', 0.42, 0.34, 0.32, 0.07, 1.05, '#2a2f33'], ['leaf', 0.42, 0.34, 0.28, 0.07, 1.8, '#2a2f33'], ['leaf', 0.42, 0.34, 0.26, 0.07, -2.1, '#2a2f33']],
    sea: [['fade', '#cfe0e2', '#f2dfc0', 0.55], ['disc', 0.3, 0.38, 0.07, '#fff3d2'], ['wave', 0.52, 0.006, 0.3, 0, '#7fb0b4'], ['wave', 0.62, 0.012, 0.22, 2, '#4d8a94'], ['wave', 0.72, 0.016, 0.28, 0.6, '#2f6a78'], ['wave', 0.82, 0.02, 0.35, 3, '#e8eee6'], ['wave', 0.85, 0.02, 0.35, 3, '#dcc49a']],
    surf: [['fill', '#f3ead8'], ['leaf', 0.24, 0.92, 0.84, 0.13, 0, '#c8573b'], ['line', 0.24, 0.9, 0.24, 0.1, 0.006, '#f3ead8'], ['leaf', 0.5, 0.92, 0.84, 0.13, 0, '#e2b04a'], ['line', 0.5, 0.9, 0.5, 0.1, 0.006, '#3a5f66'], ['leaf', 0.76, 0.92, 0.84, 0.13, 0, '#2f6f78'], ['line', 0.76, 0.9, 0.76, 0.1, 0.006, '#f3ead8']],
    clock: [['disc', 0.5, 0.5, 0.48, '#2f3335'], ['disc', 0.5, 0.5, 0.43, '#f8f4ea'], ['line', 0.5, 0.1, 0.5, 0.17, 0.016, '#2f3335'], ['line', 0.5, 0.83, 0.5, 0.9, 0.016, '#2f3335'], ['line', 0.1, 0.5, 0.17, 0.5, 0.016, '#2f3335'], ['line', 0.83, 0.5, 0.9, 0.5, 0.016, '#2f3335'], ['line', 0.5, 0.5, 0.34, 0.34, 0.026, '#2f3335'], ['line', 0.5, 0.5, 0.66, 0.24, 0.016, '#2f3335'], ['disc', 0.5, 0.5, 0.025, '#c8573b']],
    coast: [['fade', '#f1d5ab', '#e9a583', 0.62], ['disc', 0.7, 0.42, 0.07, '#fdf0cc'], ['wave', 0.5, 0.1, 0.42, 0.4, '#b98d8b'], ['wave', 0.6, 0.06, 0.3, 2.4, '#8d7680'], ['wave', 0.68, 0.008, 0.16, 0, '#7badae'], ['wave', 0.77, 0.012, 0.2, 2, '#4a8890'], ['wave', 0.87, 0.012, 0.26, 1, '#2c6471'], ['wave', 0.95, 0.016, 0.4, 0, '#e6cfa2']],
    photos: [['fill', '#f7f3ea'], ['rect', 0.05, 0.08, 0.27, 0.38, '#7fa8b4'], ['disc', 0.18, 0.3, 0.05, '#e7c49a'], ['rect', 0.365, 0.08, 0.27, 0.38, '#d79a6a'], ['disc', 0.5, 0.26, 0.05, '#5a4436'], ['rect', 0.68, 0.08, 0.27, 0.38, '#8ea37d'], ['disc', 0.78, 0.3, 0.045, '#e7c49a'], ['disc', 0.86, 0.32, 0.04, '#5a4436'], ['rect', 0.05, 0.54, 0.27, 0.38, '#c9b48f'], ['rect', 0.05, 0.75, 0.27, 0.17, '#4d8a94'], ['rect', 0.365, 0.54, 0.27, 0.38, '#46606e'], ['disc', 0.5, 0.68, 0.045, '#f3dfb0'], ['rect', 0.68, 0.54, 0.27, 0.38, '#b9674b'], ['rect', 0.68, 0.8, 0.27, 0.12, '#7a3f31']],
    hills: [['fade', '#e4e6da', '#f3e2bf', 0.6], ['wave', 0.42, 0.09, 0.5, 1, '#b8c0a4'], ['wave', 0.56, 0.08, 0.36, 3, '#8fa07c'], ['wave', 0.7, 0.07, 0.44, 0.2, '#687f5c'], ['wave', 0.86, 0.05, 0.3, 2, '#465b45']],
  },
} as const satisfies { readonly cells: Record<string, SheetRect>; readonly marks: Record<string, readonly Mark[]>; readonly [key: string]: unknown };

const A = HOME_ART;
const FULL = Math.PI * 2;
export type HomeCell = keyof typeof A.cells;
type Pen = CanvasRenderingContext2D;

function paintMark(ctx: Pen, mark: Mark, w: number, h: number): void {
  const short = Math.min(w, h);
  switch (mark[0]) {
    case 'fill': case 'fade': {
      const fade = ctx.createLinearGradient(0, 0, 0, h * (mark[0] === 'fade' ? mark[3] : 1));
      fade.addColorStop(0, mark[1]);
      fade.addColorStop(1, mark[0] === 'fade' ? mark[2] : mark[1]);
      ctx.fillStyle = fade;
      return ctx.fillRect(0, 0, w, h);
    }
    case 'rect': {
      const [, x, y, width, height, colour] = mark;
      ctx.fillStyle = colour;
      return ctx.fillRect(x * w, y * h, width * w, height * h);
    }
    case 'disc': case 'half': {
      const half = mark[0] === 'half', [, x, y, radius] = mark, turn = half ? mark[4] : 0;
      ctx.fillStyle = half ? mark[5] : mark[4];
      ctx.beginPath();
      ctx.arc(x * w, y * h, radius * short, turn, turn + (half ? Math.PI : FULL));
      return ctx.fill();
    }
    case 'wave': {
      const [, level, swell, long, phase, colour] = mark;
      ctx.fillStyle = colour;
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w + A.edge; x += A.edge) ctx.lineTo(x, h * (level - swell * Math.sin(x / (long * short) + phase)));
      ctx.lineTo(w, h);
      return ctx.fill();
    }
    case 'leaf': {
      const [, x, y, long, wide, turn, colour] = mark;
      ctx.save();
      ctx.translate(x * w, y * h);
      ctx.rotate(turn);
      ctx.fillStyle = colour;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(wide * w, -long * h / 2, 0, -long * h);
      ctx.quadraticCurveTo(-wide * w, -long * h / 2, 0, 0);
      ctx.fill();
      return ctx.restore();
    }
    case 'line': {
      const [, x0, y0, x1, y1, width, colour] = mark;
      ctx.strokeStyle = colour;
      ctx.lineWidth = width * short;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x0 * w, y0 * h);
      ctx.lineTo(x1 * w, y1 * h);
      return ctx.stroke();
    }
    case 'frame': {
      const [, inset, width, colour] = mark, gap = inset * w;
      ctx.strokeStyle = colour;
      ctx.lineWidth = width * w;
      return ctx.strokeRect(gap, gap, w - gap * 2, h - gap * 2);
    }
    case 'stripes': {
      const [, count, share, colour] = mark, each = w / count;
      ctx.fillStyle = colour;
      for (let i = 0; i < count; i++) ctx.fillRect((i + 0.5 - share / 2) * each, 0, share * each, h);
      return;
    }
    case 'diamonds': {
      const [, across, down, size, colour] = mark, reach = size * h;
      ctx.fillStyle = colour;
      ctx.beginPath();
      for (let i = 0; i < across; i++) for (let k = 0; k < down; k++) {
        const x = (i + 0.5) * w / across, y = (k + 0.5) * h / down;
        ctx.moveTo(x, y - reach);
        ctx.lineTo(x + reach, y);
        ctx.lineTo(x, y + reach);
        ctx.lineTo(x - reach, y);
        ctx.closePath();
      }
      return ctx.fill();
    }
    case 'thread': {
      const [, every, colour] = mark;
      ctx.fillStyle = colour;
      for (let y = 0; y < h; y += every) ctx.fillRect(0, y, w, every / 2);
    }
  }
}

export const homeCells = (): readonly HomeCell[] => Object.keys(A.cells).filter((name): name is HomeCell => name in A.cells);

let sheet: THREE.Texture | null = null;

export function homeArt(): THREE.Texture {
  sheet ??= typeof document === 'undefined' ? new THREE.Texture() : canvasTexture(A.size[0], A.size[1], (ctx) => {
    ctx.clearRect(0, 0, A.size[0], A.size[1]);
    for (const cell of homeCells()) {
      const [x, y, w, h] = A.cells[cell];
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      ctx.clip();
      ctx.translate(x, y);
      for (const mark of A.marks[cell]) paintMark(ctx, mark, w, h);
      ctx.restore();
    }
  });
  return sheet;
}

export interface HomePrint extends Omit<SheetPrint, 'rect'> {
  readonly cell: HomeCell;
}

export const cellShape = (cell: HomeCell): number => A.cells[cell][3] / A.cells[cell][2];

export function homePrints(prints: readonly HomePrint[]): THREE.BufferGeometry {
  return sheetGeometry(A.size, A.inset, prints.map(({ cell, ...print }) => ({ ...print, rect: A.cells[cell] })));
}
