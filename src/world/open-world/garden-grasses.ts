import * as THREE from 'three';
import { seededRandom } from '../random.ts';

const SPROUT = {
  size: 256, types: 4, seed: 81371, blades: 152, spikes: 19,
  leaves: [['#565d2c', '#a29d51', '#d5ba72', '#79803a'], ['#40594c', '#7d9882', '#9da981', '#57715e'],
    ['#565f32', '#a19d52', '#8b9741', '#748347'], ['#586543', '#879467', '#5b763c', '#a9b483']],
  flower: ['#d9be82', '#e8dab1', '#ff9218', '#936eaf'],
  highlight: ['#eee2bf', '#f2e8d9', '#ffcc49', '#c3accf'],
} as const;

export function grassHeads() {
  if (typeof document === 'undefined') return null;
  const { size } = SPROUT;
  const sheet = document.createElement('canvas');
  sheet.width = size * SPROUT.types;
  sheet.height = size;
  const c = sheet.getContext('2d');
  if (!c) return null;
  const rand = seededRandom(SPROUT.seed);
  for (const [kind, shades] of SPROUT.leaves.entries()) {
    c.save();
    c.translate(size * (kind + 0.5), size - 1);
    c.beginPath();
    c.rect(3 - size / 2, 4 - size, size - 6, size);
    c.clip();
    for (let i = 0; i < SPROUT.blades; i++) {
      const root = (rand() - 0.5) * 99;
      const lean = (rand() - 0.5) * 193 + root * 0.58;
      const reach = 1 - Math.abs(lean) / size;
      const shoulder = -(93 + rand() * 124) * reach;
      const tip = shoulder * (0.46 + rand() * 0.49);
      const w = 1.1 + rand() * 3.2;
      c.fillStyle = shades[Math.floor(rand() * shades.length)] ?? shades[0];
      c.beginPath();
      c.moveTo(root - w, 1);
      c.quadraticCurveTo(lean * 0.53 - w, shoulder, lean, tip);
      c.quadraticCurveTo(lean * 0.53 + w, shoulder, root + w, 1);
      c.fill();
    }
    for (let i = 0; i < SPROUT.spikes; i++) {
      const x = (rand() - 0.5) * 206, y = -123 - rand() * 98 + Math.abs(x) * 0.38;
      c.beginPath();
      c.moveTo((rand() - 0.5) * 68, 1);
      c.quadraticCurveTo(x * 0.48, y * 0.76, x, y);
      c.strokeStyle = shades[i % shades.length] ?? shades[0];
      c.lineWidth = 1.75;
      c.stroke();
      c.save();
      c.translate(x, y);
      c.rotate(x * 0.006 + rand() * 0.35 - 0.18);
      const head = SPROUT.flower[kind] ?? SPROUT.flower[0];
      const lit = SPROUT.highlight[kind] ?? SPROUT.highlight[0];
      if (kind === 2) {
        c.fillStyle = head;
        c.beginPath();
        c.ellipse(0, -4, 6, 5, 0, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = lit;
        c.beginPath();
        c.ellipse(-1, -7, 6.5, 2.8, 0, 0, Math.PI * 2);
        c.fill();
      } else for (let j = 0; j < 10; j++) {
        const s = j % 2 ? 1 : -1;
        c.beginPath();
        c.ellipse(s * 1.25, 5 - j * 2.51, kind === 3 ? 2.15 : 1.16, 3.44, s * 0.66, 0, Math.PI * 2);
        c.fillStyle = rand() < 0.67 ? head : lit;
        c.fill();
      }
      c.restore();
    }
    c.restore();
  }
  const texture = new THREE.CanvasTexture(sheet);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
