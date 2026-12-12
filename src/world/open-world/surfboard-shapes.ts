import * as THREE from 'three';
import { seededRandom } from '../random.ts';

const GLASS = {
  scale: 2 / 3, around: 16, rings: 36, gap: 0.56, width: 0.237, root: 0.069, depth: 0.039,
  lengths: [2.01, 1.935, 1.79], rows: 4, tile: 192, height: 768, seed: 40271,
  shades: ['#e7ce8d', '#798f9d', '#e09373', '#8cbcb7', '#f4e9cb', '#b6755f', '#b0b98c', '#e4d6c0', '#627c83', '#eee0ad', '#dcaf83', '#b0cad5'],
  ink: ['#213b45', '#ba4a31', '#205462', '#604439'],
} as const;

function glasswork() {
  const canvas = document.createElement('canvas');
  const { tile, height, lengths, rows, shades, ink } = GLASS;
  canvas.width = tile * lengths.length * GLASS.scale;
  canvas.height = height * rows * GLASS.scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Board laminate needs a 2D surface');
  ctx.scale(GLASS.scale, GLASS.scale);
  const rand = seededRandom(GLASS.seed);
  shades.forEach((base, i) => {
    ctx.save();
    ctx.translate(i % lengths.length * tile, Math.floor(i / lengths.length) * height);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, tile, height);
    const paint = ink[i % ink.length] ?? '#29352e';
    if (i % 3 === 0 || i === 5) {
      ctx.fillStyle = '#f0e5ca';
      ctx.fillRect(tile / 2 - 30, 0, 60, height);
      ctx.fillStyle = paint;
      for (const x of [-25, 23]) ctx.fillRect(tile / 2 + x, 0, 2, height);
    } else if (i % 3 === 1) {
      ctx.fillStyle = paint;
      ctx.fillRect(0, 550, tile, 180);
      ctx.fillRect(0, 530, tile, 9);
      ctx.fillStyle = '#ece3cc';
      ctx.fillRect(0, 553, tile, 16);
    }
    ctx.fillStyle = '#744f30ae';
    ctx.fillRect(tile / 2 - 1.3, 0, 2.6, height);
    const grad = ctx.createLinearGradient(0, 0, tile, 0);
    grad.addColorStop(0, '#32281e88');
    grad.addColorStop(0.11, '#fff9e632');
    grad.addColorStop(0.4, '#ffffff00');
    grad.addColorStop(0.86, '#f6ede22c');
    grad.addColorStop(1, '#3d271b88');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, tile, height);
    for (let j = 0; j < 720; j++) {
      ctx.fillStyle = rand() < 0.5 ? '#fff6d539' : '#55382217';
      ctx.fillRect(rand() * tile, rand() * height, 0.7, rand() * 6);
    }
    ctx.translate(tile / 2, i % 2 ? 138 : 211);
    ctx.fillStyle = paint;
    ctx.beginPath();
    ctx.ellipse(0, 0, 20, 30, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#fff3d4';
    ctx.stroke();
    ctx.fillStyle = '#fff3d4';
    ctx.textAlign = 'center';
    ctx.font = 'bold italic 19px Georgia';
    ctx.fillText(i % 2 ? 'LT' : 'KL', 0, 6);
    ctx.restore();
  });
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

export function surfboardGeometry() {
  const { lengths, rings, around, rows } = GLASS;
  const p: number[] = [], uv: number[] = [], index: number[] = [];
  lengths.forEach((length, board) => {
    const x = (board - 1) * GLASS.gap;
    for (let j = 0; j <= rings; j++) {
      const t = 0.5 - Math.cos(Math.PI * j / rings) * 0.5;
      const end = Math.sin(Math.PI * t);
      const rocker = 0.085 - 0.17 * t + 0.084 * t ** 9 + 0.025 * (1 - t) ** 6;
      const curve = end ** (0.26 + board * 0.073 + t * t * board * 0.09);
      const w = GLASS.width * curve * (1 - 0.05 * board);
      for (let k = 0; k < around; k++) {
        const a = Math.PI * 2 * k / around;
        const i = p.length / 3, b = k === around - 1 ? i + 1 - around : i + 1;
        const side = Math.cos(a);
        p.push(x + w * side, GLASS.root + length * t, rocker + GLASS.depth * Math.sin(a) * end ** 0.37);
        uv.push((board + 0.5 + 0.485 * side) / lengths.length, (0.01 + 0.98 * t) / rows);
        if (j < rings) index.push(i, i + around, b, b, i + around, b + around);
      }
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

export function boardFinish() {
  const material = new THREE.MeshStandardMaterial({ map: glasswork(), roughness: 0.29, metalness: 0.01 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float panelRow;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv.y += panelRow;');
  };
  return material;
}

export function boardRow(x: number, z: number) {
  const row = Math.floor(x / 4.8) + Math.floor(z / 4.8);
  return ((row % GLASS.rows + GLASS.rows) % GLASS.rows) / GLASS.rows;
}
