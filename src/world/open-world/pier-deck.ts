import * as THREE from 'three';
import { seededRandom } from '../random.ts';

const DECK = {
  seed: 81739, width: 1536, board: 40, rows: 26, slivers: 460, seam: 2.3, screw: 1.85, pitch: 128,
  stains: ['#a5917b', '#968471', '#998474', '#ac957b', '#98806a', '#887765', '#928272'],
  bump: 0.015, roughness: 0.84,
} as const;

export function pierDeckMaterial() {
  const { seed, width, rows, board, seam, pitch, stains } = DECK;
  const random = seededRandom(seed);
  const sheet = document.createElement('canvas');
  sheet.width = width;
  sheet.height = board * rows;
  const ctx = sheet.getContext('2d');
  if (!ctx) throw new Error('Pier decking requires a 2D canvas');
  ctx.fillStyle = '#312a26';
  ctx.fillRect(0, 0, width, sheet.height);
  for (let i = 0; i < rows; i++) {
    ctx.save();
    ctx.translate(0, board * i);
    const split = (4 + Math.floor(random() * 5)) * pitch;
    for (const [a, b] of [[0, split], [split, width]] as const) {
      ctx.fillStyle = stains[Math.floor(random() * stains.length)] ?? stains[0];
      ctx.fillRect(a + seam / 2, seam / 2, b - a - seam, board - seam);
    }
    const knot = random() * width, centre = 9 + 22 * random();
    for (let j = 0; j < DECK.slivers; j++) {
      const at = random() * (width + 200) - 200, len = 8 + random() ** 2 * 388;
      const y = 1 + random() * (board - 2);
      ctx.beginPath();
      for (let k = 0; k <= 10; k++) {
        const x = at + len * k / 10;
        const swell = (y - centre) * Math.exp(-(((x - knot) / 62) ** 2 + ((y - centre) / 9) ** 2));
        ctx.lineTo(x, y + Math.sin(i + x * 0.017 + y * 0.103) * 1.15 + swell);
      }
      ctx.strokeStyle = random() > 0.48 ? '#43251252' : '#fceac739';
      ctx.lineWidth = 0.25 + random();
      ctx.stroke();
    }
    for (let ring = 0; ring < 4; ring++) {
      ctx.beginPath();
      ctx.ellipse(knot, centre, 4 + ring * 5, 1 + ring * 0.9, 0.02, 0, Math.PI * 2);
      ctx.strokeStyle = '#47342875';
      ctx.stroke();
    }
    for (let j = 0; j < 4; j++) {
      const y = 3 + random() * (board - 6);
      const start = random() < 0.55 ? split : (random() < 0.5 ? 0 : width);
      const run = (0.4 + random()) * (start === 0 || (start === split && random() < 0.5) ? 1 : -1);
      ctx.fillStyle = '#35261590';
      ctx.beginPath();
      ctx.moveTo(start, y + 1.5);
      ctx.lineTo(start + 26 * run, y + 0.75);
      ctx.lineTo(start + 101 * run, y - 1);
      ctx.lineTo(start + 30 * run, y - 0.5);
      ctx.lineTo(start, y - 1.5);
      ctx.fill();
    }
    const cross = ctx.createLinearGradient(0, 0, 0, board);
    for (const [at, col] of [[0, '#2917068a'], [0.09, '#f8d7b066'], [0.41, '#eddfcb00'], [0.87, '#62492e0f'], [1, '#372918ba']] as const) cross.addColorStop(at, col);
    ctx.fillStyle = cross;
    ctx.fillRect(0, 0, width, board);
    for (let rail = 0; rail <= width; rail += pitch) {
      for (const side of [-1, 1]) {
        const joint = rail === split || !rail || rail === width;
        if (!joint && ((rail / pitch) % 2 || (side === 1 && random() < 0.4))) continue;
        const x = rail + side * (joint ? 8 : 1.1) + random() * 3;
        const y = board / 2 + side * (10 + random() * 2);
        const rust = ctx.createRadialGradient(x, y, 1, x, y, 6);
        rust.addColorStop(0, '#432b19b8');
        rust.addColorStop(1, '#552e1d00');
        ctx.fillStyle = rust;
        ctx.fillRect(x - 9, y - 9, 18, 18);
        ctx.beginPath();
        ctx.arc(x, y, DECK.screw, 0, 2 * Math.PI);
        ctx.fillStyle = '#615d54';
        ctx.fill();
        ctx.fillStyle = '#dbd5bc99';
        ctx.fillRect(x - 2, y - 1, 3, 1);
      }
    }
    ctx.restore();
  }
  const weather = ctx.createLinearGradient(0, 0, width, 0);
  for (const [at, color] of [[0, '#33231891'], [0.08, '#4025140d'], [0.29, '#ffeecb27'],
    [0.4, '#422d2040'], [0.5, '#dbc5b008'], [0.6, '#422d2037'], [0.71, '#ffeecb28'], [0.94, '#422d2011'], [1, '#33231891']] as const) weather.addColorStop(at, color);
  ctx.fillStyle = weather;
  ctx.fillRect(0, 0, width, sheet.height);
  const map = new THREE.CanvasTexture(sheet);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.offset.x = 0.5;
  map.repeat.y = width / sheet.height;
  map.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map, roughness: DECK.roughness, bumpMap: map, bumpScale: DECK.bump });
}
