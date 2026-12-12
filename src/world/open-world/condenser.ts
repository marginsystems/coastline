import * as THREE from 'three';
import { seededRandom } from '../random.ts';

const CASE = {
  width: 720, height: 512, side: [0.003, 0.89], roughness: 0.58, metal: 0.14, samples: 4,
  body: ['#f7f5ed', '#dfdeda', '#c5c3bd'], joint: '#65655f', rivet: '#454745', dust: 618, seed: 28393,
  hub: [251, 249], ring: 211, inset: 199, wire: 4, seam: 487, latch: 614, blades: 5, spokes: 8, spacing: 13,
  blade: [[-28, -47, -105, -105, -84, -160], [-18, -189, 23, -170], [11, -111, 32, -11]],
  lip: '#a49f92', rotor: '#41443f', cavity: '#242421', wirePaint: '#b4b4ae', support: '#c9cacf',
  hubEdge: 39, hubFill: '#dcddd4', hubStroke: '#8d908f', cap: 35, shadow: '#151513',
  plinth: 19, handle: [138, 24, 95], handleLip: [144, 19, 85], handlePaint: '#98988f',
  badge: '#2c5666', type: 'bold italic 27px sans-serif', letters: '#f8f3ef', text: [530, 384],
  bolt: 5, run: 19, grain: 'rgba(98,60,27,0.065)',
  label: [519, 345, 149, 61], fasteners: [24, 476, 500, 694], rows: [23, 478],
} as const;

export function condenserBox() {
  const geometry = new THREE.BoxGeometry();
  const uv = geometry.getAttribute('uv'), normal = geometry.getAttribute('normal');
  for (let i = 0; i < uv.count; i++) {
    if (normal.getZ(i) < 1) uv.setXY(i, ...CASE.side);
  }
  return geometry;
}

function fan(c: CanvasRenderingContext2D) {
  c.save();
  c.translate(...CASE.hub);
  const circle = (radius: number, colour: string, fill = true) => {
    c.beginPath();
    c.arc(0, 0, radius, 0, Math.PI * 2);
    if (fill) { c.fillStyle = colour; c.fill(); }
    else { c.strokeStyle = colour; c.stroke(); }
  };
  circle(CASE.ring, CASE.lip);
  circle(CASE.inset, CASE.cavity);
  c.fillStyle = CASE.rotor;
  for (let i = 0; i < CASE.blades; i++) {
    c.rotate(Math.PI * 2 / CASE.blades);
    c.beginPath();
    c.moveTo(0, 0);
    c.bezierCurveTo(...CASE.blade[0]);
    c.quadraticCurveTo(...CASE.blade[1]);
    c.quadraticCurveTo(...CASE.blade[2]);
    c.fill();
  }
  c.lineWidth = CASE.wire;
  c.shadowColor = CASE.shadow;
  c.shadowOffsetY = CASE.wire;
  for (let i = 0; i < CASE.spokes; i++) {
    c.rotate(Math.PI * 2 / CASE.spokes);
    c.fillStyle = CASE.support;
    c.fillRect(0, 0, CASE.ring, CASE.wire);
  }
  for (let r = CASE.inset; r > CASE.cap; r -= CASE.spacing) circle(r, CASE.wirePaint, false);
  circle(CASE.hubEdge, CASE.hubFill);
  circle(CASE.cap, CASE.hubStroke, false);
  c.restore();
}

export function condenserFinish() {
  const material = new THREE.MeshStandardMaterial({ metalness: CASE.metal, roughness: CASE.roughness });
  if (typeof document === 'undefined') return material;
  const panel = document.createElement('canvas');
  panel.width = CASE.width;
  panel.height = CASE.height;
  const c = panel.getContext('2d');
  if (!c) return material;
  const paint = c.createLinearGradient(0, 0, 0, panel.height);
  CASE.body.forEach((tint, index) => paint.addColorStop(index / (CASE.body.length - 1), tint));
  c.fillStyle = paint;
  c.fillRect(0, 0, panel.width, panel.height);
  c.fillStyle = CASE.joint;
  c.fillRect(CASE.seam, 0, CASE.wire, panel.height);
  c.fillRect(0, panel.height - CASE.plinth, panel.width, CASE.wire);
  c.fillRect(CASE.latch, ...CASE.handle);
  c.fillStyle = CASE.handlePaint;
  c.fillRect(CASE.latch + CASE.wire, ...CASE.handleLip);
  c.fillStyle = CASE.badge;
  c.fillRect(...CASE.label);
  c.fillStyle = CASE.letters;
  c.font = CASE.type;
  c.fillText('PACIFIC', ...CASE.text);
  for (const x of CASE.fasteners) for (const y of CASE.rows) {
    c.beginPath();
    c.arc(x, y, CASE.bolt, 0, Math.PI * 2);
    c.fillStyle = CASE.rivet;
    c.fill();
  }
  fan(c);
  const random = seededRandom(CASE.seed);
  c.fillStyle = CASE.grain;
  for (let i = 0; i < CASE.dust; i++) c.fillRect(random() * panel.width, random() * panel.height, random() * CASE.wire, random() * CASE.run);
  material.map = new THREE.CanvasTexture(panel);
  material.map.colorSpace = THREE.SRGBColorSpace;
  material.map.anisotropy = CASE.samples;
  return material;
}
