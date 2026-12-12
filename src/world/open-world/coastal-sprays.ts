import * as THREE from 'three';
import { seededRandom, type Random } from '../random.ts';

const SPRAY = {
  width: 320, height: 384, seed: 29198, stems: 10, flowerPetals: 5,
  ink: ['#60462c', '#927655', '#96804e', '#565533'],
  bracts: [['#cb315d', '#f66579', '#9f1937'], ['#e1bd7c', '#ffead4', '#dbc2a1']],
  greens: [[89, 116, 47], [107, 126, 83], [87, 113, 54], [96, 120, 48]],
} as const;

type Ctx = CanvasRenderingContext2D;

function leaf(c: Ctx, rand: Random, type: number, angle: number, height: number) {
  const length = 13 + rand() * 22;
  const width = length * (type === 1 ? 0.11 : 0.18 + rand() * 0.13);
  const [r, g, b] = SPRAY.greens[type] ?? SPRAY.greens[0];
  const tone = (0.45 + rand() * 0.74) * (0.7 + 0.55 * height);
  const colour = (k: number) => 'rgb(' + Math.round(r * k) + ',' + Math.round(g * k) + ',' + Math.round(b * k) + ')';
  c.save();
  c.rotate(angle);
  c.beginPath();
  c.moveTo(0, 0);
  c.quadraticCurveTo(-width * 1.62, -length * 0.51, 0, -length);
  c.quadraticCurveTo(width * 2, -length * 0.53, 0, 0);
  c.fillStyle = colour(tone);
  c.fill();
  c.beginPath();
  c.moveTo(0, 0);
  c.quadraticCurveTo(width * 1.92, -length * 0.53, 0, -length);
  c.fillStyle = colour(tone * 1.21);
  c.fill();
  c.strokeStyle = 'rgba(241,228,149,0.4)';
  c.lineWidth = 0.78;
  c.beginPath();
  c.moveTo(0, 0);
  c.lineTo(0, -length * 0.93);
  c.stroke();
  c.restore();
}

function flower(c: Ctx, rand: Random, pale: boolean) {
  const palette = SPRAY.bracts[pale ? 1 : 0];
  const scale = pale ? 0.31 : 0.66;
  c.save();
  for (let j = 0; j < SPRAY.flowerPetals; j++) {
    const r = scale * (6 + rand() * 6);
    c.rotate(Math.PI * 2 / SPRAY.flowerPetals);
    c.beginPath();
    c.ellipse(0, -r * 0.68, r * 0.63, r, 0.28, 0, 2 * Math.PI);
    c.fillStyle = palette[Math.floor(rand() * palette.length)] ?? palette[0];
    c.fill();
  }
  c.fillStyle = '#fff9c6';
  c.fillRect(-1, -1, 2, 2);
  c.restore();
}

function spray(c: Ctx, type: number, rand: Random) {
  const { width, height, stems } = SPRAY;
  c.save();
  c.beginPath();
  c.rect(4, 4, width - 8, height - 8);
  c.clip();
  for (let i = 0; i < stems; i++) {
    const offset = (i + rand()) / stems * 2 - 1;
    const drift = 0.59 * offset;
    const root = width * (0.5 + offset * 0.17), bend = 15 * (rand() - 0.5);
    const length = (height - 30) * (1 - Math.abs(offset) * 0.48) * (0.77 + rand() * 0.24);
    const dx = drift * 134;
    const px = (t: number) => root + dx * t + bend * Math.sin(t * 5);
    const py = (t: number) => height - 5 - length * t;
    for (let j = 0; j < 12; j++) {
      const t = (j + 1) / 12;
      c.beginPath();
      c.moveTo(px(t - 1 / 12), py(t - 1 / 12));
      c.lineTo(px(t), py(t));
      c.strokeStyle = SPRAY.ink[i % SPRAY.ink.length] ?? SPRAY.ink[0];
      c.lineWidth = 4.8 - 3.9 * t;
      c.stroke();
      if (t < 0.22) continue;
      const sign = j % 2 ? -1 : 1;
      c.save();
      c.translate(px(t), py(t));
      c.rotate(drift + sign * (0.51 + rand() * 0.64));
      const twig = (23 + rand() * 45) * (1.16 - t * 0.55);
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(0, -twig);
      c.lineWidth = 1.6;
      c.stroke();
      for (let n = 0; n < 6; n++) {
        c.translate(0, -twig / 6);
        leaf(c, rand, type, (n % 2 ? 1 : -1) * (0.48 + rand() * 0.68) - 0.31 * sign, t);
      }
      if (type >= 2 && t > 0.54 && rand() < 0.34) {
        for (let k = 0; k < (type === 3 ? 10 : 4); k++) {
          c.save();
          c.translate(rand() * 32 - 16, rand() * 27 - 18);
          flower(c, rand, type === 3);
          c.restore();
        }
      }
      c.restore();
    }
  }
  c.restore();
}

export function sprayAtlas() {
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
  const texture = new THREE.CanvasTexture(sheet);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
