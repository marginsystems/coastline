import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { LifeguardSpot } from '../../../sim/world/lifeguard.ts';
import { seededRandom } from '../random.ts';
import { beachTimber } from './beach-timber.ts';

const PAINT = {
  columns: 4, width: 512, height: 256, seed: 724, marks: 1900, runs: 55,
  panel: { w: 1.72, h: 0.92, centre: 2.311, face: -0.606, side: 1.037, depth: 0.32 },
  plank: 0.21, board: 2.18, sandStain: 0.42,
} as const;

export function timberFinish(geometry: THREE.BufferGeometry, material: THREE.MeshStandardMaterial) {
  const timber = beachTimber();
  const map = timber.map;
  if (!map) throw new Error('Missing stand wood grain');
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  material.map = map;
  material.bumpMap = map;
  material.bumpScale = timber.bumpScale;
  timber.dispose();
  const pos = geometry.getAttribute('position'), normal = geometry.getAttribute('normal'), color = geometry.getAttribute('color');
  const uv = new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const side = Math.abs(normal.getX(i)) > Math.abs(normal.getZ(i));
    const horizontal = Math.abs(normal.getY(i)) > 0.6;
    const length = horizontal ? x : y, across = horizontal ? z : side ? z : x;
    uv.setXY(i, length / PAINT.board, across / PAINT.plank);
    if (!color) continue;
    const dust = Math.max(0, 1 - y / PAINT.sandStain);
    const dark = 1 - dust * 0.45;
    color.setXYZ(i, color.getX(i) * dark, color.getY(i) * dark, color.getZ(i) * dark);
  }
  geometry.setAttribute('uv', uv);
}

function panelMap(count: number) {
  const { columns, width, height, seed, marks, runs } = PAINT;
  const random = seededRandom(seed);
  const canvas = document.createElement('canvas');
  canvas.width = columns * width;
  canvas.height = Math.ceil(count / columns) * height;
  const c = canvas.getContext('2d');
  if (!c) throw new Error('Missing lifeguard paint canvas');
  for (let i = 0; i < count; i++) {
    c.save();
    c.translate((i % columns) * width, Math.floor(i / columns) * height);
    c.beginPath();
    c.rect(0, 0, width, height);
    c.clip();
    const coat = c.createLinearGradient(0, 0, 0, height);
    coat.addColorStop(0, '#245274');
    coat.addColorStop(0.25, '#3f82a3');
    coat.addColorStop(0.85, '#377697');
    coat.addColorStop(1, '#244a60');
    c.fillStyle = coat;
    c.fillRect(0, 0, width, height);
    c.fillStyle = '#f0ebd7';
    c.textAlign = 'center';
    c.font = 'bold 156px Arial';
    c.fillText(String(i + 1).padStart(2, '0'), 153, 181);
    c.font = 'bold 34px Arial';
    c.fillText('LIFEGUARD', 359, 137);
    c.fillRect(264, 149, 190, 3);
    c.font = 'bold 20px Arial';
    c.fillText('M A L I B U', 359, 179);
    c.fillStyle = '#e98b50';
    c.fillRect(349, 37, 21, 58);
    c.fillRect(330, 56, 59, 20);
    for (let x = 48; x < width; x += 53) {
      c.fillStyle = '#14293260';
      c.fillRect(x, 0, 2, height);
      c.fillStyle = '#feeacc40';
      c.fillRect(x + 2, 0, 1, height);
      for (const y of [15, height - 15]) {
        c.fillStyle = '#8e4c2d85';
        c.fillRect(x + 6, y, 3, 4 + random() ** 2 * 31);
        c.fillStyle = '#142938';
        c.beginPath();
        c.arc(x + 7, y, 2.7, 0, 2 * Math.PI);
        c.fill();
        c.fillStyle = '#e2e2cd';
        c.fillRect(x + 5, y - 2, 3, 2);
      }
    }
    for (let n = 0; n < runs; n++) {
      c.fillStyle = n % 2 ? '#032a4417' : '#ffffee16';
      c.fillRect(random() * width, 0, 1 + random() * 5, random() * height);
    }
    for (let n = 0; n < marks; n++) {
      c.fillStyle = n % 3 ? '#ffffff26' : '#381e0d3e';
      c.fillRect(random() * width, random() * height, random() * 2, 1 + random() * 3);
    }
    c.restore();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

export function guardPaint(spots: readonly LifeguardSpot[]) {
  const { columns, panel: p } = PAINT;
  const rows = Math.ceil(spots.length / columns);
  const order = [...spots].sort((a, b) => a.x - b.x);
  const map = panelMap(spots.length);
  const material = new THREE.MeshStandardMaterial({ map, bumpMap: map, bumpScale: 0.002, roughness: 0.72 });
  const plane = new THREE.PlaneGeometry(p.w, p.h);
  const panels = mergeGeometries([
    plane.clone().rotateY(Math.PI).translate(0, p.centre, p.face),
    ...[-1, 1].map((side) => plane.clone().rotateY(side * Math.PI / 2).translate(side * p.side, p.centre, p.depth)),
  ]);
  const meshes = spots.map((spot) => {
    const geometry = panels.clone();
    const i = order.indexOf(spot);
    const uv = geometry.getAttribute('uv');
    for (let j = 0; j < uv.count; j++) {
      uv.setXY(j, (i % columns + 0.01 + 0.98 * uv.getX(j)) / columns, 1 - (Math.floor(i / columns) + 0.01 + 0.98 * (1 - uv.getY(j))) / rows);
    }
    const mesh = new THREE.Mesh(geometry, material);
    mesh.matrixAutoUpdate = false;
    mesh.name = 'Malibu lifeguard station ' + (i + 1);
    mesh.receiveShadow = true;
    return mesh;
  });
  return { meshes, dispose() {
    map.dispose();
    material.dispose();
    for (const m of meshes) m.geometry.dispose();
  } };
}
