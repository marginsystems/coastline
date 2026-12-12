import * as THREE from 'three';
import { GUIDE } from '../../../sim/world/highway-rails.ts';
import { seededRandom } from '../random.ts';

const PANEL = {
  width: 1000, corner: 0.123, fade: 0.09, inset: 14, fixing: 0.5,
  divisions: 6, marks: 152, speckle: 2800, main: 94, detail: 49,
} as const;

export function guidePanels() {
  const w = GUIDE.width / 2, h = GUIDE.height / 2, r = PANEL.corner;
  const outline = new THREE.Shape();
  outline.moveTo(-w + r, -h);
  outline.lineTo(w - r, -h);
  outline.quadraticCurveTo(w, -h, w, -h + r);
  outline.lineTo(w, h - r);
  outline.quadraticCurveTo(w, h, w - r, h);
  outline.lineTo(-w + r, h);
  outline.quadraticCurveTo(-w, h, -w, h - r);
  outline.lineTo(-w, -h + r);
  outline.quadraticCurveTo(-w, -h, -w + r, -h);
  const face = new THREE.ShapeGeometry(outline, 6);
  const p = face.getAttribute('position'), uv = face.getAttribute('uv');
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / GUIDE.width + 0.5, p.getY(i) / GUIDE.height + 0.5);
  const shell = new THREE.ExtrudeGeometry(outline, { depth: 1, bevelEnabled: false, curveSegments: 6 });
  shell.translate(0, 0, -0.5).scale(1 / GUIDE.width, 1 / GUIDE.height, 1);
  return { face, shell };
}

export function guidePaint(top: string, bottom: string, green: boolean, seed: number) {
  const canvas = document.createElement('canvas');
  const w = canvas.width = PANEL.width, h = canvas.height = Math.round(w * GUIDE.height / GUIDE.width);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Street signs require a canvas');
  const random = seededRandom(seed);
  ctx.fillStyle = green ? '#075540' : '#dcaa42';
  ctx.fillRect(0, 0, w, h);
  const fade = ctx.createLinearGradient(random() * w, 0, w / 2, h);
  fade.addColorStop(0, 'rgba(248,244,209,' + random() * PANEL.fade + ')');
  fade.addColorStop(0.6, 'rgba(16,24,24,0.02)');
  fade.addColorStop(1, 'rgba(22,19,11,0.19)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, w, h);
  const ink = green ? '#f0f1de' : '#222320', d = PANEL.inset;
  ctx.strokeStyle = ctx.fillStyle = ink;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.roundRect(d, d, w - 2 * d, h - 2 * d, 13);
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  function label(c: CanvasRenderingContext2D, line: string, cap: number, y: number) {
    c.font = 'bold ' + cap + 'px Arial';
    const fit = Math.min(1, (w - 8 * d) / c.measureText(line).width);
    c.font = 'bold ' + Math.floor(fit * cap) + 'px Arial';
    c.fillText(line, w / 2, y);
  }
  label(ctx, top, PANEL.main, h * 0.37);
  label(ctx, bottom, PANEL.detail, h * 0.72);
  for (let i = 1; i < PANEL.divisions; i++) {
    const x = Math.round(i * w / PANEL.divisions);
    ctx.fillStyle = 'rgba(11,21,19,.21)';
    ctx.fillRect(x, 0, 1, h);
    ctx.fillStyle = 'rgba(182,188,164,.13)';
    ctx.fillRect(x + 1, 0, 1, h);
    for (const s of [-1, 1]) {
      const y = Math.round((0.5 + s * PANEL.fixing / GUIDE.height) * h);
      ctx.fillStyle = 'rgba(25,20,12,.52)';
      ctx.fillRect(x - 2, y - 1, 6, 5);
      ctx.fillStyle = '#a8aca3';
      ctx.fillRect(x - 2, y - 2, 4, 4);
    }
  }
  ctx.fillStyle = 'rgba(65,46,26,.24)';
  for (let i = 0; i < PANEL.marks; i++) {
    ctx.fillRect(random() * w, (random() < 0.7 ? h : 16) - random() * 17, random() * 5, 0.5 + random() * 3);
  }
  ctx.fillStyle = 'rgba(210,209,171,.15)';
  for (let i = 0; i < PANEL.speckle; i++) ctx.fillRect(random() * w, random() * h, 1.3, 1);
  const paint = new THREE.CanvasTexture(canvas);
  paint.colorSpace = THREE.SRGBColorSpace;
  paint.anisotropy = 4;
  return paint;
}
