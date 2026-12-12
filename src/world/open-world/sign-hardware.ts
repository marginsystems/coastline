import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { STREET_REALISM } from '../../../sim/world/street-dimensions.ts';
import type { CrookedSignSpec } from '../../../sim/world/street-realism.ts';
import { seededRandom } from '../random.ts';

type Kind = CrookedSignSpec['kind'] | 'pedestrian';
const SIGN = {
  speed: [0.61, 0.762], nopark: [0.457, 0.61], coastal: [0.915, 0.548], stop: [0.762, 0.762], pedestrian: [0.816, 0.816],
  corner: 0.042, depth: 0.006, boltOffset: 0.218, post: 0.052, holeSpacing: 0.037, seed: 821,
} as const;

export function signPlate(kind: Kind) {
  const [width, height] = SIGN[kind], w = width / 2, h = height / 2, r = SIGN.corner;
  const shape = new THREE.Shape();
  if (kind === 'stop' || kind === 'pedestrian') {
    const octagon = kind === 'stop';
    const n = octagon ? 8 : 4;
    for (let j = 0; j < n; j++) {
      const a = (j + (octagon ? 0.5 : 0)) * Math.PI * 2 / n;
      const radius = octagon ? w / Math.cos(Math.PI / 8) : w;
      const x = Math.cos(a) * radius, y = Math.sin(a) * radius;
      if (j === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }
    shape.closePath();
  } else {
    shape.moveTo(-w + r, -h);
    shape.lineTo(w - r, -h);
    shape.quadraticCurveTo(w, -h, w, -h + r);
    shape.lineTo(w, h - r);
    shape.quadraticCurveTo(w, h, w - r, h);
    shape.lineTo(-w + r, h);
    shape.quadraticCurveTo(-w, h, -w, h - r);
    shape.lineTo(-w, -h + r);
    shape.quadraticCurveTo(-w, -h, -w + r, -h);
  }
  const face = new THREE.ShapeGeometry(shape, 5);
  const pos = face.getAttribute('position'), uv = face.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / width + 0.5, pos.getY(i) / height + 0.5);
  face.translate(0, 0, 0.043);
  const plate = new THREE.ExtrudeGeometry(shape, { bevelEnabled: false, depth: SIGN.depth, curveSegments: 5 }).translate(0, 0, 0.036);
  return { plate, face };
}

export function signHardware() {
  const parts: THREE.BufferGeometry[] = [];
  const h = STREET_REALISM.signHeight, w = SIGN.post;
  const add = (geo: THREE.BufferGeometry, colour: number) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const tint = new THREE.Color(colour), v = new Float32Array(g.getAttribute('position').count * 3);
    for (let i = 0; i < v.length; i += 3) tint.toArray(v, i);
    g.setAttribute('color', new THREE.BufferAttribute(v, 3));
    parts.push(g);
  };
  const steel = 0x9da6a7;
  add(new THREE.BoxGeometry(w, h + 0.25, w).translate(0, (h + 0.25) / 2, 0), steel);
  add(new THREE.BoxGeometry(0.071, 0.17, 0.071).translate(0, 0.085, 0), 0x686a63);
  add(new THREE.BoxGeometry(0.078, 0.02, 0.078).translate(0, 0.166, 0), 0x807566);
  for (const s of [-1, 1]) {
    const y = h + s * SIGN.boltOffset;
    add(new THREE.BoxGeometry(0.165, 0.026, 0.012).translate(0, y, 0.03), 0x5e6769);
    add(new THREE.CylinderGeometry(0.013, 0.013, 0.0025, 10).rotateX(Math.PI / 2).translate(0, y, 0.044), 0x58514b);
    add(new THREE.CylinderGeometry(0.008, 0.009, 0.006, 6).rotateX(Math.PI / 2).translate(0, y, 0.048), 0xbeb9ab);
    add(new THREE.CylinderGeometry(0.01, 0.01, 0.013, 6).rotateX(Math.PI / 2).translate(0, y, -0.032), 0x6a6256);
  }
  for (let y = 0.204; y < h - 0.34; y += SIGN.holeSpacing) {
    for (const side of [-1, 1]) add(new THREE.CircleGeometry(0.0065, 6).rotateY(side > 0 ? 0 : Math.PI).translate(0, y, side * 0.0265), 0x313334);
  }
  const merged = mergeGeometries(parts);
  if (!merged) throw new Error('Cannot assemble sign post');
  return merged;
}

export function agePanel(ctx: CanvasRenderingContext2D, kind: Kind) {
  const random = seededRandom(SIGN.seed + kind.charCodeAt(0) * kind.length);
  const w = ctx.canvas.width, h = ctx.canvas.height;
  const stain = ctx.createLinearGradient(0, 0, 0, h);
  stain.addColorStop(0, '#8371524a');
  stain.addColorStop(0.06, '#fff3cd20');
  stain.addColorStop(0.58, '#e5daad04');
  stain.addColorStop(0.91, '#956b422b');
  stain.addColorStop(1, '#694b2c85');
  ctx.fillStyle = stain;
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 4600; i++) {
    ctx.fillStyle = random() > 0.21 ? 'rgba(63,47,24,0.13)' : 'rgba(246,245,234,0.34)';
    const x = random() * w, y = h * (i % 3 ? random() : 1 - random() ** 4);
    const length = random() ** 3 * 3.5;
    ctx.fillRect(x, y, 1 + length, 1 + random() * 2.6);
    if (i % 23 === 0) ctx.fillRect(random() > 0.5 ? w - random() ** 2 * 12 : random() ** 2 * 12, y, 4, 1 + random() * 12);
  }
  for (const side of [-1, 1]) {
    const y = h * (0.5 + side * SIGN.boltOffset / SIGN[kind][1]);
    const rust = ctx.createRadialGradient(w / 2, y, 3, w / 2, y + 4, 22);
    rust.addColorStop(0, '#5c331a8f');
    rust.addColorStop(1, '#ae785100');
    ctx.fillStyle = rust;
    ctx.fillRect(w / 2 - 25, y - 24, 50, 55);
    for (let i = 0; i < 9; i++) {
      ctx.fillStyle = '#77361110';
      ctx.fillRect(w / 2 - 7 + random() * 14, y + 3, 2, 15 + 55 * random());
    }
  }
}
