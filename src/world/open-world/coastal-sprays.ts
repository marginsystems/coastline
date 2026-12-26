import * as THREE from 'three';
import { seededRandom, type Random } from '../random.ts';

const SPRAY = {
  width: 320, height: 384, seed: 29198, stems: 10, flowerPetals: 5,
  blade: { length: 13, range: 22, narrow: 0.11, width: 0.18, spread: 0.13, dark: 0.45, sun: 0.74, foot: 0.7, tip: 0.55,
    left: 1.62, centre: 0.51, right: 1.92, apex: 0.53, highlight: 1.21, vein: 'rgba(241,228,149,0.4)', stroke: 0.78, reach: 0.93 },
  bloom: { pale: 0.31, pink: 0.66, radius: 6, lift: 0.68, aspect: 0.63, roll: 0.28, pollen: '#fff9c6',
    start: 0.54, odds: 0.34, cluster: 10, buds: 4, scatter: [32, 27], bias: [16, 18] },
  stem: { drift: 0.59, spread: 0.17, bend: 15, inset: 30, fall: 0.48, scale: 0.77, range: 0.24, swing: 134,
    segments: 12, width: 4.8, taper: 3.9, lower: 0.22, wobble: 5, margin: 4 },
  twig: { angle: 0.51, turn: 0.64, short: 23, span: 45, reach: 1.16, taper: 0.55, stroke: 1.6, blades: 6, tilt: 0.48, roll: 0.68, twist: 0.31 },
  ink: ['#60462c', '#927655', '#96804e', '#565533'],
  bracts: [['#cb315d', '#f66579', '#9f1937'], ['#e1bd7c', '#ffead4', '#dbc2a1']],
  greens: [[89, 116, 47], [107, 126, 83], [87, 113, 54], [96, 120, 48]],
} as const;

type Ctx = CanvasRenderingContext2D;

function leaf(c: Ctx, rand: Random, type: number, angle: number, height: number) {
  const { blade } = SPRAY;
  const length = blade.length + rand() * blade.range;
  const width = length * (type === 1 ? blade.narrow : blade.width + rand() * blade.spread);
  const [r, g, b] = SPRAY.greens[type] ?? SPRAY.greens[0];
  const tone = (blade.dark + rand() * blade.sun) * (blade.foot + blade.tip * height);
  const colour = (k: number) => 'rgb(' + Math.round(r * k) + ',' + Math.round(g * k) + ',' + Math.round(b * k) + ')';
  c.save();
  c.rotate(angle);
  c.beginPath();
  c.moveTo(0, 0);
  c.quadraticCurveTo(-width * blade.left, -length * blade.centre, 0, -length);
  c.quadraticCurveTo(width * 2, -length * blade.apex, 0, 0);
  c.fillStyle = colour(tone);
  c.fill();
  c.beginPath();
  c.moveTo(0, 0);
  c.quadraticCurveTo(width * blade.right, -length * blade.apex, 0, -length);
  c.fillStyle = colour(tone * blade.highlight);
  c.fill();
  c.strokeStyle = blade.vein;
  c.lineWidth = blade.stroke;
  c.beginPath();
  c.moveTo(0, 0);
  c.lineTo(0, -length * blade.reach);
  c.stroke();
  c.restore();
}

function flower(c: Ctx, rand: Random, pale: boolean) {
  const palette = SPRAY.bracts[pale ? 1 : 0];
  const { bloom } = SPRAY;
  const scale = pale ? bloom.pale : bloom.pink;
  c.save();
  for (let j = 0; j < SPRAY.flowerPetals; j++) {
    const r = scale * bloom.radius * (1 + rand());
    c.rotate(Math.PI * 2 / SPRAY.flowerPetals);
    c.beginPath();
    c.ellipse(0, -r * bloom.lift, r * bloom.aspect, r, bloom.roll, 0, 2 * Math.PI);
    c.fillStyle = palette[Math.floor(rand() * palette.length)] ?? palette[0];
    c.fill();
  }
  c.fillStyle = bloom.pollen;
  c.fillRect(-1, -1, 2, 2);
  c.restore();
}

function spray(c: Ctx, type: number, rand: Random) {
  const { width, height, stems, stem, bloom, twig: shoot } = SPRAY;
  c.save();
  c.beginPath();
  c.rect(stem.margin, stem.margin, width - 2 * stem.margin, height - 2 * stem.margin);
  c.clip();
  for (let i = 0; i < stems; i++) {
    const offset = (i + rand()) / stems * 2 - 1;
    const drift = stem.drift * offset;
    const root = width * (0.5 + offset * stem.spread), bend = stem.bend * (rand() - 0.5);
    const length = (height - stem.inset) * (1 - Math.abs(offset) * stem.fall) * (stem.scale + rand() * stem.range);
    const dx = drift * stem.swing;
    const px = (t: number) => root + dx * t + bend * Math.sin(t * stem.wobble);
    const py = (t: number) => height - stem.margin - 1 - length * t;
    for (let j = 0; j < stem.segments; j++) {
      const t = (j + 1) / stem.segments;
      c.beginPath();
      c.moveTo(px(t - 1 / stem.segments), py(t - 1 / stem.segments));
      c.lineTo(px(t), py(t));
      c.strokeStyle = SPRAY.ink[i % SPRAY.ink.length] ?? SPRAY.ink[0];
      c.lineWidth = stem.width - stem.taper * t;
      c.stroke();
      if (t < stem.lower) continue;
      const sign = j % 2 ? -1 : 1;
      c.save();
      c.translate(px(t), py(t));
      c.rotate(drift + sign * (shoot.angle + rand() * shoot.turn));
      const twig = (shoot.short + rand() * shoot.span) * (shoot.reach - t * shoot.taper);
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(0, -twig);
      c.lineWidth = shoot.stroke;
      c.stroke();
      for (let n = 0; n < shoot.blades; n++) {
        c.translate(0, -twig / shoot.blades);
        leaf(c, rand, type, (n % 2 ? 1 : -1) * (shoot.tilt + rand() * shoot.roll) - shoot.twist * sign, t);
      }
      if (type >= 2 && t > bloom.start && rand() < bloom.odds) {
        for (let k = 0; k < (type === 3 ? bloom.cluster : bloom.buds); k++) {
          c.save();
          c.translate(rand() * bloom.scatter[0] - bloom.bias[0], rand() * bloom.scatter[1] - bloom.bias[1]);
          flower(c, rand, type === 3);
          c.restore();
        }
      }
      c.restore();
    }
  }
  c.restore();
}

let made: THREE.CanvasTexture | undefined;

export function sprayAtlas(): THREE.CanvasTexture | null {
  if (made) return made;
  if (typeof document === 'undefined') return null;
  const sheet = document.createElement('canvas');
  sheet.width = SPRAY.width * 4;
  sheet.height = SPRAY.height * 2;
  const c = sheet.getContext('2d');
  if (!c) return null;
  const random = seededRandom(SPRAY.seed);
  for (let i = 0; i < 8; i++) {
    c.save();
    c.translate(i % 4 * SPRAY.width, Math.floor(i / 4) * SPRAY.height);
    spray(c, i % 4, random);
    c.restore();
  }
  made = new THREE.CanvasTexture(sheet);
  made.colorSpace = THREE.SRGBColorSpace;
  return made;
}
