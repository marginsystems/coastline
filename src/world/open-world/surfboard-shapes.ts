import * as THREE from 'three';
import { seededRandom } from '../random.ts';

const GLASS = {
  scale: 2 / 3, around: 16, rings: 26, gap: 0.56, width: 0.237, root: 0.069, depth: 0.039,
  lengths: [2.01, 1.935, 1.79], rows: 4, tile: 192, height: 768, seed: 40271,
  shades: ['#e7ce8d', '#798f9d', '#e09373', '#8cbcb7', '#f4e9cb', '#b6755f', '#b0b98c', '#e4d6c0', '#627c83', '#eee0ad', '#dcaf83', '#b0cad5'],
  ink: ['#213b45', '#ba4a31', '#205462', '#604439'],
} as const;

function finishDeck(ctx: CanvasRenderingContext2D, board: number) {
  const r = seededRandom(GLASS.seed + board * 113);
  const { tile, height } = GLASS;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, tile, height);
  ctx.clip();
  const fade = ctx.createLinearGradient(0, height - 85, 0, height);
  fade.addColorStop(0, '#251d1500');
  fade.addColorStop(0.78, '#251d151c');
  fade.addColorStop(1, '#251d1588');
  ctx.fillStyle = fade;
  ctx.fillRect(0, height - 85, tile, 85);
  const stripe = ctx.createLinearGradient(0, 0, tile, 0);
  stripe.addColorStop(0, '#ffffff00');
  stripe.addColorStop(0.155, '#fff3cd62');
  stripe.addColorStop(0.21, '#ffffff00');
  stripe.addColorStop(0.85, '#ffffff00');
  stripe.addColorStop(0.925, '#fff6df4b');
  stripe.addColorStop(1, '#ffffff00');
  ctx.fillStyle = stripe;
  ctx.fillRect(0, 0, tile, height);
  const marks = new Path2D();
  for (let i = 0; i < 190; i++) {
    const x = tile * (0.1 + r() * 0.8), y = 285 + r() * 405;
    const span = r() * 38;
    marks.moveTo(x, y);
    marks.lineTo(x + span * (r() < 0.5 ? 1 : -1), y + span * (0.62 + r() * 0.64));
  }
  ctx.lineWidth = 1.7;
  ctx.strokeStyle = '#fffceb30';
  ctx.stroke(marks);
  ctx.globalCompositeOperation = 'destination-out';
  ctx.strokeStyle = '#0004';
  ctx.lineWidth = 3.4;
  ctx.stroke(marks);
  for (const mid of [376, 565]) {
    const at = mid + 33 * r();
    const wax = ctx.createRadialGradient(89, at, 3, 89, at, 110);
    wax.addColorStop(0, '#0009');
    wax.addColorStop(1, '#0000');
    ctx.fillStyle = wax;
    ctx.fillRect(0, at - 110, tile, 220);
  }
  ctx.restore();
}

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
    if ([0, 4, 5, 9].includes(i)) {
      ctx.fillStyle = '#f0e5ca';
      ctx.fillRect(tile / 2 - 30, 0, 60, height);
      ctx.fillStyle = paint;
      for (const x of [-25, 23]) ctx.fillRect(tile / 2 + x, 0, 2, height);
    } else if ([1, 3, 7, 11].includes(i)) {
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
    finishDeck(ctx, i);
    ctx.fillStyle = '#352a1f78';
    ctx.font = 'italic 10px serif';
    ctx.fillText('Nº ' + (185 + i * 37) + '   /   ' + (lengths[i % 3] ?? 2).toFixed(2) + ' m', tile / 2 + 4, 495);
    ctx.fillStyle = '#352f29';
    ctx.beginPath(); ctx.arc(99, 703, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#dfcfac'; ctx.fillRect(95, 702, 8, 2);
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
  const seams: [number, number][] = [];
  const half = around / 2, stride = 2 * (half + 1);
  lengths.forEach((length, board) => {
    const x = (board - 1) * GLASS.gap;
    for (let j = 0; j <= rings; j++) {
      const t = 0.5 - Math.cos(Math.PI * j / rings) * 0.5;
      const end = j === rings ? 0 : Math.sin(Math.PI * t);
      const rocker = 0.085 - 0.17 * t + 0.084 * t ** 9 + 0.025 * (1 - t) ** 6;
      const curve = end ** (0.26 + board * 0.073 + t * t * board * 0.09);
      const w = GLASS.width * curve * (1 - 0.05 * board);
      const start = p.length / 3;
      seams.push([start, start + stride - 1], [start + half, start + half + 1]);
      for (const face of [1, -1]) {
        for (let k = 0; k <= half; k++) {
          const a = Math.PI * k / half, side = Math.cos(a);
          const i = p.length / 3;
          const thickness = k === half ? 0 : GLASS.depth * Math.sin(a) * end ** 0.37;
          p.push(x + w * side * face, GLASS.root + length * t, rocker + thickness * face);
          uv.push((board + 0.5 + 0.485 * side) / lengths.length, (0.01 + 0.98 * t) / rows);
          if (k === half || j === rings) continue;
          if (j > 0) index.push(i, i + stride, i + 1);
          if (j < rings - 1) index.push(i + 1, i + stride, i + stride + 1);
        }
      }
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const normal = geometry.getAttribute('normal');
  const n = new THREE.Vector3(), other = new THREE.Vector3();
  for (const [a, b] of seams) {
    n.fromBufferAttribute(normal, a).add(other.fromBufferAttribute(normal, b)).normalize();
    normal.setXYZ(a, n.x, n.y, n.z);
    normal.setXYZ(b, n.x, n.y, n.z);
  }
  for (let i = 0; i < normal.count; i += (rings + 1) * stride) {
    for (let k = 0; k < stride; k++) {
      normal.setXYZ(i + k, 0, -1, 0);
      normal.setXYZ(i + rings * stride + k, 0, 1, 0);
    }
  }
  return geometry;
}

export function boardFinish() {
  const material = new THREE.MeshStandardMaterial({ map: glasswork(), roughness: 0.29, metalness: 0.01 });
  material.addEventListener('dispose', () => material.map?.dispose());
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
#ifdef USE_MAP
  float wax = 1.0 - sampledDiffuseColor.a;
  roughnessFactor = mix(roughnessFactor, 0.81, wax);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.85, 0.81, 0.7), wax * 0.15);
  diffuseColor.a = 1.0;
#endif`);
    shader.vertexShader = shader.vertexShader
      .replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_INSTANCING_COLOR\n vMapUv.y += instanceColor.g;\n#endif')
      .replace('#include <color_vertex>', '#include <color_vertex>\n#ifdef USE_INSTANCING_COLOR\n vColor.rgb = vec3(instanceColor.r);\n#endif');
  };
  return material;
}

export function boardRow(x: number, z: number) {
  const row = Math.floor(x / 4.8) + Math.floor(z / 4.8);
  return ((row % GLASS.rows + GLASS.rows) % GLASS.rows) / GLASS.rows;
}
