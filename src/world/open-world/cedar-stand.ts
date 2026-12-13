import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { seededRandom } from '../random.ts';

const CEDAR = {
  seed: 9971, width: 192, height: 1024, knots: 8, lines: 940,
  side: 0.872, rail: 1.002, peg: 0.28, bevel: 0.006,
  zinc: 0xb5ae91, rubber: 0x292c29, cord: 0xc2a879, oil: 0xa66840,
  light: 0xd69b69, dark: 0x854b33, white: 0.99,
} as const;

function quarterSawn() {
  const random = seededRandom(CEDAR.seed);
  const canvas = document.createElement('canvas');
  canvas.width = CEDAR.width;
  canvas.height = CEDAR.height;
  const c = canvas.getContext('2d');
  if (!c) throw new Error('Cedar grain needs a canvas');
  const { width, height } = canvas;
  c.fillStyle = '#f5ede4';
  c.fillRect(0, 0, width, height);
  const knots = Array.from({ length: CEDAR.knots }, () => ({
    x: random() * width, y: random() * height, size: 4 + random() * 8,
  }));
  for (let i = 0; i < CEDAR.lines; i++) {
    const x = random() * width, start = random() * height * 1.3 - height * 0.3;
    const length = 22 + random() * 310;
    c.strokeStyle = random() < 0.47 ? '#fffcf784' : '#482c1959';
    c.lineWidth = 0.45 + random() ** 3 * 2;
    c.beginPath();
    for (let y = start; y < start + length; y += 6) {
      let bend = Math.sin(y * 0.046 + x * 0.25) + 1.6 * Math.cos(y * 0.024);
      for (const knot of knots) {
        const dx = (x - knot.x) / knot.size, dy = (y - knot.y) / (knot.size * 2.6);
        bend += Math.sign(dx) * knot.size * Math.exp(-(dx * dx * 0.3 + dy * dy));
      }
      c.lineTo(x + bend, y);
    }
    c.stroke();
  }
  for (const { x, y, size } of knots) {
    for (const r of [1, 0.75, 0.4]) {
      c.fillStyle = '#4d28196b';
      c.beginPath();
      c.ellipse(x, y, r * size, r * size * 1.8, 0.06, 0, Math.PI * 2);
      c.fill();
    }
  }
  c.fillStyle = '#fff';
  c.fillRect(0, 0, width, 24);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

export function cedarFinish() {
  const map = quarterSawn();
  const material = new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.74, envMapIntensity: 0.85 });
  material.addEventListener('dispose', () => map.dispose());
  return material;
}

export function cedarStand() {
  const parts: THREE.BufferGeometry[] = [];
  const rng = seededRandom(CEDAR.seed);
  const { zinc, rubber, cord, oil, light, dark, side, rail, peg } = CEDAR;
  const point = new THREE.Vector3(), normal = new THREE.Vector3();

  function part(source: THREE.BufferGeometry, x: number, y: number, z: number, paint: number, grain?: 'x' | 'y' | 'z') {
    const g = source.index ? source.toNonIndexed() : source;
    if (source !== g) source.dispose();
    const colour = new THREE.Color(paint);
    const pos = g.getAttribute('position'), uv = g.getAttribute('uv'), normals = g.getAttribute('normal');
    const colors = new Float32Array(pos.count * 3);
    const offset = rng() * 0.06, variation = 0.82 + rng() * 0.28;
    for (let i = 0; i < pos.count; i++) {
      point.fromBufferAttribute(pos, i);
      normal.fromBufferAttribute(normals, i);
      const wear = grain && Math.max(Math.abs(normal.x), Math.abs(normal.y), Math.abs(normal.z)) < 0.9;
      const occlusion = Math.min(1, 0.62 + Math.max(y + point.y, 0) * 6);
      const shade = occlusion * variation * (wear ? 1.37 : 0.97 + normal.y * 0.09);
      colors[3 * i] = colour.r * shade;
      colors[3 * i + 1] = colour.g * shade;
      colors[3 * i + 2] = colour.b * shade;
      if (grain) {
        const transverse = grain === 'x' ? point.z + point.y : grain === 'y' ? point.x + point.z : point.x + point.y;
        uv.setXY(i, 0.5 + transverse * 1.75 + offset, 0.45 + offset + point[grain] * 0.44);
      } else uv.setXY(i, 0.5, CEDAR.white);
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    parts.push(g.translate(x, y, z));
  }

  function beam(axis: 'x' | 'y' | 'z', x: number, y: number, z: number, length: number, w: number, h: number, paint: number) {
    const a = w / 2, b = h / 2, r = CEDAR.bevel;
    const cut = new THREE.Shape();
    cut.moveTo(a - r, b);
    cut.lineTo(-a + r, b); cut.lineTo(-a, b - r); cut.lineTo(-a, -b + r);
    cut.lineTo(-a + r, -b); cut.lineTo(a - r, -b); cut.lineTo(a, -b + r); cut.lineTo(a, b - r);
    cut.closePath();
    const plank = new THREE.ExtrudeGeometry(cut, { depth: length, bevelEnabled: false });
    plank.translate(0, 0, -length / 2);
    if (axis === 'x') plank.rotateY(Math.PI / 2);
    if (axis === 'y') plank.rotateX(-Math.PI / 2);
    part(plank, x, y, z, paint, axis);
  }

  const stud = (x: number, y: number, z: number) => {
    part(new THREE.CylinderGeometry(0.012, 0.012, 0.009, 6).rotateX(Math.PI / 2), x, y, z, zinc);
  };

  for (const x of [-side, side]) {
    beam('z', x, 0.045, 0, 0.656, 0.089, 0.068, dark);
    for (const z of [-0.25, 0.25]) part(new THREE.BoxGeometry(0.087, 0.013, 0.11), x, 0.0065, z, rubber);
    beam('y', x, 0.58, 0.119, 1.008, 0.083, 0.08, oil);
    part(new THREE.BoxGeometry(0.059, 0.716, 0.052).rotateX(0.48), x, 0.384, -0.067, dark);
    stud(x, 0.15, 0.16);
    stud(x, 0.672, 0.16);
  }
  beam('x', 0, 0.043, 0.105, 1.675, 0.15, 0.052, dark);
  beam('x', 0, 0.059, 0.006, 1.675, 0.048, 0.084, light);
  beam('x', 0, 0.282, 0.191, 1.847, 0.067, 0.078, oil);
  beam('x', 0, rail, 0.126, 1.67, 0.077, 0.106, light);
  part(new THREE.BoxGeometry(1.64, 0.057, 0.044), 0, rail, 0.066, rubber);
  for (const x of [-side, side]) {
    stud(x, 0.282, 0.225);
    stud(x, rail, 0.16);
  }
  for (const x of [-3 * peg, -peg, peg, 3 * peg]) {
    beam('z', x, rail, -0.008, 0.24, 0.044, 0.055, oil);
    part(new THREE.CylinderGeometry(0.034, 0.034, 0.145, 8).rotateX(Math.PI / 2), x, rail, -0.009, rubber);
    stud(x, rail, -0.129);
    stud(x, rail, 0.165);
  }
  const line = new THREE.CatmullRomCurve3(Array.from({ length: 7 }, (_, i) =>
    new THREE.Vector3((i - 3) * peg, i % 2 ? -0.014 : 0, i % 2 ? -0.005 : 0)));
  part(new THREE.TubeGeometry(line, 10, 0.007, 4), 0, rail, -0.102, cord);
  const geometry = mergeGeometries(parts);
  parts.forEach(part => part.dispose());
  return geometry;
}
